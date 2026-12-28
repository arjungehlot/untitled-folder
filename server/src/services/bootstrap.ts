import bcrypt from 'bcryptjs';
import { DEFAULT_ROLES } from '../config/permissions.js';
import { Account, Role, User, Warehouse } from '../models/index.js';

const A = (code: string, name: string, type: string, group: string, x: any = {}) => ({ code, name, type, group, isActive: true, ...x });
const S = { isSystem: true };
export const CHART = [
  A('1000', 'Cash in Hand', 'asset', 'Cash & bank', { isCash: true, ...S }), A('1020', 'Bank - Current Account', 'asset', 'Cash & bank', { isBank: true, ...S }), A('1030', 'Bank - Collection Account', 'asset', 'Cash & bank', { isBank: true }),
  A('1100', 'Accounts Receivable', 'asset', 'Receivables', S), A('1200', 'VAT Receivable (Input)', 'asset', 'Tax', S), A('1210', 'TDS Receivable', 'asset', 'Tax', S),
  A('1300', 'Inventory - Raw Material', 'asset', 'Inventory', S), A('1310', 'Inventory - Packaging Material', 'asset', 'Inventory', S), A('1320', 'Inventory - Bulk Oil', 'asset', 'Inventory', S), A('1330', 'Inventory - Mustard Cake', 'asset', 'Inventory', S), A('1340', 'Inventory - Finished Goods', 'asset', 'Inventory', S), A('1350', 'Work in Progress', 'asset', 'Inventory', S),
  A('1500', 'Plant & Machinery', 'asset', 'Fixed assets'), A('1510', 'Building', 'asset', 'Fixed assets'), A('1520', 'Vehicles', 'asset', 'Fixed assets'), A('1590', 'Accumulated Depreciation', 'asset', 'Fixed assets'),
  A('2000', 'Accounts Payable', 'liability', 'Payables', S), A('2010', 'Goods Received Not Invoiced', 'liability', 'Payables', S), A('2100', 'VAT Payable (Output)', 'liability', 'Tax', S), A('2110', 'TDS Payable', 'liability', 'Tax', S), A('2120', 'Salaries Payable', 'liability', 'Payroll', S), A('2130', 'SSF Payable', 'liability', 'Payroll', S), A('2200', 'Bank Loan', 'liability', 'Loans'),
  A('3000', 'Share Capital', 'equity', 'Capital'), A('3100', 'Retained Earnings', 'equity', 'Capital', S),
  A('4000', 'Sales - Mustard Oil', 'income', 'Sales', S), A('4010', 'Sales - Mustard Cake', 'income', 'Sales', S), A('4020', 'Sales - Other', 'income', 'Sales', S), A('4100', 'Other Income', 'income', 'Other income'),
  A('5000', 'Cost of Sales - Mustard Oil', 'expense', 'Cost of sales', S), A('5010', 'Cost of Sales - Mustard Cake', 'expense', 'Cost of sales', S), A('5020', 'Cost of Sales - Other', 'expense', 'Cost of sales', S), A('5050', 'Purchase Price Variance', 'expense', 'Cost of sales', S), A('5060', 'Stock Adjustments', 'expense', 'Cost of sales', S), A('5090', 'Production Costs Absorbed', 'expense', 'Cost of sales', S),
  A('6000', 'Electricity', 'expense', 'Factory'), A('6010', 'Salaries & Wages', 'expense', 'Payroll', S), A('6020', 'SSF Employer Contribution', 'expense', 'Payroll', S), A('6100', 'Repairs & Maintenance', 'expense', 'Factory'), A('6110', 'Fuel & Transport', 'expense', 'Distribution'), A('6120', 'Rent', 'expense', 'Administration'),
  A('6130', 'Marketing & Advertising', 'expense', 'Marketing'), A('6140', 'Office Supplies', 'expense', 'Administration'), A('6150', 'Telephone & Internet', 'expense', 'Administration'), A('6160', 'Professional Fees', 'expense', 'Administration'), A('6170', 'Bank Charges & Interest', 'expense', 'Finance cost'), A('6180', 'Depreciation', 'expense', 'Factory'), A('6900', 'Miscellaneous', 'expense', 'Administration'),
];
/** Safe to run repeatedly: adds only what is missing. */
export async function bootstrap() {
  for (const r of DEFAULT_ROLES) await Role.updateOne({ key: r.key }, { $setOnInsert: { ...r, isSystem: true } }, { upsert: true });
  for (const a of CHART) await Account.updateOne({ code: a.code }, { $setOnInsert: a }, { upsert: true });
  for (const w of [{ code: 'WH-RAW', name: 'Raw Material Store', location: 'Janakpur factory, gate side' }, { code: 'WH-MAIN', name: 'Main Factory Store', location: 'Janakpur factory' }]) await Warehouse.updateOne({ code: w.code }, { $setOnInsert: { ...w, isActive: true } }, { upsert: true });
}
export async function createUser(name: string, email: string, roleKey: string, password: string, extra: any = {}) {
  const role = await Role.findOne({ key: roleKey });
  return User.create({ name, email, role: role._id, passwordHash: await bcrypt.hash(password, 12), isActive: true, ...extra });
}
