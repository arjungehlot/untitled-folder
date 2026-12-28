import NepaliDateModule from 'nepali-date-converter';

const NepaliDate: any = (NepaliDateModule as any).default ?? NepaliDateModule;

// Business dates are stored as UTC midnight of the calendar day.
export const dayUtc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

/** Today's calendar date in Nepal (UTC+05:45). */
export function today() {
  const n = new Date(Date.now() + (5 * 60 + 45) * 60000);
  return dayUtc(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
}
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
export const iso = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

function toNepali(d: Date) {
  return new NepaliDate(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}
export function toBS(d: Date | string): string {
  try { return toNepali(new Date(d)).format('YYYY-MM-DD'); } catch { return ''; }
}
export function bsToAD(y: number, m: number, d: number) {
  const j: Date = new NepaliDate(y, m - 1, d).toJsDate();
  return dayUtc(j.getFullYear(), j.getMonth(), j.getDate());
}
/** Nepal's fiscal year runs from 1 Shrawan to the end of Ashadh. */
export function fiscalYear(d: Date) {
  const n = toNepali(d);
  const y: number = n.getYear();
  const start = n.getMonth() >= 3 ? y : y - 1;
  return {
    label: `${start}/${String(start + 1).slice(2)}`,
    code: `${String(start).slice(2)}${String(start + 1).slice(2)}`,
    start: bsToAD(start, 4, 1),
    end: addDays(bsToAD(start + 1, 4, 1), -1),
  };
}
