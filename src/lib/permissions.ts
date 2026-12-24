export const SHOP_ROLES = [
  'OWNER',
  'MANAGER',
  'CASHIER',
  'INVENTORY_STAFF',
  'ACCOUNTANT',
] as const;

export type ShopRole = (typeof SHOP_ROLES)[number];

export type Permission =
  | 'SHOP_READ'
  | 'STAFF_MANAGE'
  | 'AUDIT_READ'
  | 'PRODUCT_READ'
  | 'PRODUCT_MANAGE'
  | 'PRODUCT_COST_READ'
  | 'PARTY_READ'
  | 'PARTY_MANAGE'
  | 'PARTY_LEDGER_READ'
  | 'AI_SALE_CONFIRM'
  | 'AI_PURCHASE_CONFIRM'
  | 'AI_EXPENSE_CONFIRM'
  | 'REPORTS_PROFIT_READ';

const ROLE_PERMS: Record<ShopRole, readonly Permission[]> = {
  OWNER: [
    'SHOP_READ',
    'STAFF_MANAGE',
    'AUDIT_READ',
    'PRODUCT_READ',
    'PRODUCT_MANAGE',
    'PRODUCT_COST_READ',
    'PARTY_READ',
    'PARTY_MANAGE',
    'PARTY_LEDGER_READ',
    'AI_SALE_CONFIRM',
    'AI_PURCHASE_CONFIRM',
    'AI_EXPENSE_CONFIRM',
    'REPORTS_PROFIT_READ',
  ],
  MANAGER: [
    'SHOP_READ',
    'STAFF_MANAGE',
    'AUDIT_READ',
    'PRODUCT_READ',
    'PRODUCT_MANAGE',
    'PRODUCT_COST_READ',
    'PARTY_READ',
    'PARTY_MANAGE',
    'PARTY_LEDGER_READ',
    'AI_SALE_CONFIRM',
    'AI_PURCHASE_CONFIRM',
    'AI_EXPENSE_CONFIRM',
    'REPORTS_PROFIT_READ',
  ],
  CASHIER: ['SHOP_READ', 'PRODUCT_READ', 'PARTY_READ', 'AI_SALE_CONFIRM'],
  INVENTORY_STAFF: ['SHOP_READ', 'PRODUCT_READ', 'PRODUCT_MANAGE', 'PRODUCT_COST_READ', 'PARTY_READ', 'PARTY_MANAGE', 'AI_PURCHASE_CONFIRM'],
  ACCOUNTANT: ['SHOP_READ', 'AUDIT_READ', 'PRODUCT_READ', 'PRODUCT_COST_READ', 'PARTY_READ', 'PARTY_MANAGE', 'PARTY_LEDGER_READ', 'REPORTS_PROFIT_READ'],
};

export function hasPermission(role: string, permission: Permission): boolean {
  const perms = ROLE_PERMS[role as ShopRole];
  return perms ? perms.includes(permission) : false;
}

export function getRoleDescription(role: string): string {
  switch (role) {
    case 'OWNER':
      return 'Full access: Sales, Purchases, Expenses, Profit, Staff & Audit Trail';
    case 'MANAGER':
      return 'Operations: Sales, Purchases, Expenses, Profit & Staff';
    case 'CASHIER':
      return 'POS & Voice Sales only (No Profit or Cost access)';
    case 'INVENTORY_STAFF':
      return 'Purchases & Stock Checks only';
    case 'ACCOUNTANT':
      return 'Read-only Reports, Profit & Audit Trail';
    default:
      return role;
  }
}
