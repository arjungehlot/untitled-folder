export const MODULES = {
  dashboard: ['view'],
  suppliers: ['view', 'create', 'edit', 'delete', 'export'],
  purchases: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  grn: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  inventory: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  production: ['view', 'create', 'edit', 'delete', 'export'],
  machines: ['view', 'create', 'edit', 'delete', 'export'],
  costing: ['view', 'edit', 'export'],
  quality: ['view', 'create', 'edit', 'delete', 'export'],
  packaging: ['view', 'create', 'edit', 'delete', 'export'],
  customers: ['view', 'create', 'edit', 'delete', 'export'],
  sales: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  invoices: ['view', 'create', 'edit', 'delete', 'export'],
  dispatch: ['view', 'create', 'edit', 'delete', 'export'],
  finance: ['view', 'create', 'edit', 'delete', 'export'],
  payments: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  expenses: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  hr: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
  payroll: ['view', 'create', 'edit', 'approve'],
  marketing: ['view', 'create', 'edit', 'delete', 'export'],
  reports: ['view', 'export'],
  audit: ['view', 'export'],
  settings: ['view', 'edit'],
  users: ['view', 'create', 'edit', 'delete'],
} as const;

export type Module = keyof typeof MODULES;
export type Permission = `${Module}:${string}`;
export const ALL_PERMISSIONS = Object.entries(MODULES).flatMap(([m, a]) => a.map((x) => `${m}:${x}`));

const all = (...mods: Module[]) => mods.flatMap((m) => MODULES[m].map((a) => `${m}:${a}`));
const only = (m: Module, ...a: string[]) => a.map((x) => `${m}:${x}`);

export const DEFAULT_ROLES = [
  { key: 'owner', name: 'Owner / Super Admin', permissions: ['*'] },
  {
    key: 'factory_manager', name: 'Factory Manager',
    permissions: [
      'dashboard:view', ...only('suppliers', 'view', 'create', 'edit'), ...only('purchases', 'view', 'create', 'edit', 'export'),
      ...all('grn', 'inventory', 'production', 'machines', 'quality', 'packaging'), 'costing:view',
      ...only('dispatch', 'view', 'create', 'edit', 'export'), 'sales:view', ...only('expenses', 'view', 'create'),
      ...only('hr', 'view', 'create', 'approve'), 'reports:view', 'reports:export',
    ],
  },
  {
    key: 'accountant', name: 'Accountant',
    permissions: [
      'dashboard:view', ...only('suppliers', 'view', 'create', 'edit', 'export'), ...only('purchases', 'view', 'create', 'edit', 'approve', 'export'),
      'grn:view', 'inventory:view', 'inventory:export', 'production:view', ...all('costing'), ...only('customers', 'view', 'create', 'edit', 'export'),
      'sales:view', 'sales:approve', ...all('invoices'), 'dispatch:view', ...all('finance', 'payments', 'expenses'),
      ...only('hr', 'view', 'create', 'edit', 'export'), ...only('payroll', 'view', 'create', 'edit'), ...all('reports'), 'audit:view', 'settings:view',
    ],
  },
  {
    key: 'sales_executive', name: 'Marketing & Sales Executive',
    permissions: [
      'dashboard:view', ...only('customers', 'view', 'create', 'edit', 'export'), ...only('sales', 'view', 'create', 'edit', 'delete', 'export'),
      ...only('invoices', 'view', 'create'), ...only('dispatch', 'view', 'create', 'edit'), 'inventory:view', ...only('marketing', 'view', 'create', 'edit'),
      'expenses:view', 'expenses:create', 'reports:view',
    ],
  },
  {
    key: 'digital_marketing', name: 'Digital Marketing Manager',
    permissions: ['dashboard:view', ...all('marketing'), 'customers:view', 'expenses:view', 'expenses:create', 'reports:view'],
  },
];
