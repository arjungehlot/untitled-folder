import { Account, Customer, JournalEntry, Supplier } from '../models/index.js';
import { fiscalYear, iso, today } from '../utils/date.js';
import { bad, conflict, notFound } from '../utils/errors.js';
import { money, r2, sum } from '../utils/num.js';
import { audit, nextNo } from './core.js';
import { getSettings } from './settings.js';

/** Control accounts that business workflows post to. */
export const ACC = {
  cash: '1000', bank: '1020', receivable: '1100', vatReceivable: '1200', tdsReceivable: '1210',
  raw_material: '1300', packaging: '1310', bulk_oil: '1320', cake: '1330', finished: '1340', wip: '1350',
  payable: '2000', grni: '2010', vatPayable: '2100', tdsPayable: '2110', salaryPayable: '2120', ssfPayable: '2130',
  retained: '3100', salesOil: '4000', salesCake: '4010', salesOther: '4020',
  cogsOil: '5000', cogsCake: '5010', cogsOther: '5020', priceVariance: '5050', stockAdjustment: '5060', absorbed: '5090',
  salaries: '6010', ssfExpense: '6020',
} as const;
export const inventoryAcc = (category: string) => (ACC as any)[category] as string;
export const salesAcc = (c: string) => (c === 'finished' || c === 'bulk_oil' ? ACC.salesOil : c === 'cake' ? ACC.salesCake : ACC.salesOther);
export const cogsAcc = (c: string) => (c === 'finished' || c === 'bulk_oil' ? ACC.cogsOil : c === 'cake' ? ACC.cogsCake : ACC.cogsOther);

export interface Line { code?: string; account?: any; debit?: number; credit?: number; partyType?: 'supplier' | 'customer'; party?: any; memo?: string }

async function assertOpen(date: Date) {
  const { finance } = await getSettings();
  if (finance.lockDate && iso(date) <= finance.lockDate) throw bad(`The books are locked up to ${finance.lockDate}. Use a later date.`);
}

async function updateParties(lines: any[], codes: Map<string, string>) {
  for (const l of lines) {
    if (!l.party) continue;
    const code = codes.get(String(l.account));
    if (l.partyType === 'supplier' && code === ACC.payable) await Supplier.updateOne({ _id: l.party }, [{ $set: { outstanding: { $round: [{ $add: ['$outstanding', l.credit - l.debit] }, 2] } } }], { updatePipeline: true });
    if (l.partyType === 'customer' && code === ACC.receivable) await Customer.updateOne({ _id: l.party }, [{ $set: { outstanding: { $round: [{ $add: ['$outstanding', l.debit - l.credit] }, 2] } } }], { updatePipeline: true });
  }
}

export async function post(e: { date: Date; sourceType: string; sourceId?: any; event?: string; refNo?: string; narration: string; lines: Line[] }) {
  await assertOpen(e.date);
  if (e.sourceId && (await JournalEntry.exists({ sourceType: e.sourceType, sourceId: e.sourceId, event: e.event ?? 'post' }))) {
    throw conflict(`${e.refNo ?? 'This transaction'} is already posted.`);
  }
  const raw = e.lines.map((l) => {
    let net = r2((l.debit ?? 0) - (l.credit ?? 0));
    if (!Number.isFinite(net)) throw bad('Journal amounts must be numbers');
    return { ...l, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
  }).filter((l) => l.debit || l.credit);
  if (!raw.length) return null;
  const accounts = await Account.find({ $or: [{ code: { $in: raw.filter((l) => l.code).map((l) => l.code) } }, { _id: { $in: raw.filter((l) => l.account).map((l) => l.account) } }] }).lean() as any[];
  const lines = raw.map((l) => {
    const a = accounts.find((x) => (l.code ? x.code === l.code : String(x._id) === String(l.account)));
    if (!a) throw bad(`Account ${l.code ?? l.account} does not exist`);
    if (!a.isActive) throw bad(`Account ${a.code} ${a.name} is inactive`);
    return { account: a._id, debit: l.debit, credit: l.credit, partyType: l.partyType, party: l.party, memo: l.memo };
  });
  const dr = r2(sum(lines, (l) => l.debit)); const cr = r2(sum(lines, (l) => l.credit));
  if (dr !== cr) throw bad(`Journal does not balance: debit ${money(dr)}, credit ${money(cr)}`);
  const [j] = await JournalEntry.create([{
    no: await nextNo('JV', e.date, 5), date: e.date, fiscalYear: fiscalYear(e.date).label, narration: e.narration, refNo: e.refNo,
    sourceType: e.sourceType, sourceId: e.sourceId, event: e.event ?? 'post', lines, total: dr,
  }]);
  await updateParties(lines, new Map(accounts.map((a) => [String(a._id), a.code])));
  return j;
}

/** Posted entries are never edited or deleted. A correction is a mirror-image entry. */
export async function reverse(journal: any, reason: string, date = today()) {
  if (!journal) throw notFound('Journal entry not found');
  if (journal.status === 'reversed') throw conflict(`${journal.no} is already reversed`);
  if (journal.reversalOf) throw conflict('A reversal entry cannot itself be reversed');
  const r = await post({
    date, sourceType: 'reversal', sourceId: journal._id, refNo: journal.refNo, narration: `Reversal of ${journal.no}: ${reason}`,
    lines: journal.lines.map((l: any) => ({ account: l.account, debit: l.credit, credit: l.debit, partyType: l.partyType, party: l.party, memo: l.memo })),
  });
  r.reversalOf = journal._id;
  await r.save();
  journal.status = 'reversed';
  journal.reversedBy = r._id;
  await journal.save();
  await audit('reverse', 'JournalEntry', journal, { summary: reason });
  return r;
}
export const reverseSource = async (sourceType: string, sourceId: any, event: string, reason: string) =>
  reverse(await JournalEntry.findOne({ sourceType, sourceId, event }), reason);

export async function manualJournal(b: any) {
  const accs = await Account.find({ _id: { $in: b.lines.map((l: any) => l.account) } }).lean() as any[];
  const controlled = new Set<string>([ACC.receivable, ACC.payable, ACC.grni, ACC.raw_material, ACC.packaging, ACC.bulk_oil, ACC.cake, ACC.finished, ACC.wip]);
  const hit = accs.find((a) => controlled.has(a.code));
  if (hit) throw bad(`${hit.code} ${hit.name} is a control account. It is posted only by its own workflow so that it always matches the sub-ledger.`);
  for (const l of b.lines) if (l.debit > 0 && l.credit > 0) throw bad('A line can have a debit or a credit, not both');
  const j = await post({ date: b.date, sourceType: 'manual', refNo: b.refNo, narration: b.narration, lines: b.lines });
  if (!j) throw bad('Enter at least one debit and one credit');
  await audit('create', 'JournalEntry', j);
  return j;
}

/** Cash and bank balances may not be overdrawn from the cash book. */
export async function accountBalance(accountId: any, upTo?: Date) {
  const [x] = await JournalEntry.aggregate([
    { $match: { 'lines.account': accountId, ...(upTo ? { date: { $lte: upTo } } : {}) } }, { $unwind: '$lines' }, { $match: { 'lines.account': accountId } },
    { $group: { _id: null, dr: { $sum: '$lines.debit' }, cr: { $sum: '$lines.credit' } } },
  ]);
  return x ? r2(x.dr - x.cr) : 0;
}
export async function assertMoneyAccount(id: any, spend = 0) {
  const a = await Account.findById(id);
  if (!a || !(a.isCash || a.isBank)) throw bad('Choose a cash or bank account');
  if (a.isCash && spend > 0) {
    const b = await accountBalance(a._id);
    if (b < spend) throw bad(`${a.name} has only NPR ${money(b)}, which does not cover NPR ${money(spend)}`);
  }
  return a;
}
