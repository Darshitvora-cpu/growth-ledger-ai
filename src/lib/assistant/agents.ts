import type { Permission } from '@/lib/permissions';

export type BusinessAgentId =
  | 'BIZ-01'
  | 'BIZ-02'
  | 'BIZ-03'
  | 'BIZ-04'
  | 'BIZ-05'
  | 'BIZ-06'
  | 'BIZ-07'
  | 'BIZ-08'
  | 'BIZ-09'
  | 'BIZ-10'
  | 'BIZ-11'
  | 'BIZ-12'
  | 'BIZ-13';

export type AssistantActionKind =
  | 'CREATE_SALE'
  | 'CREATE_PURCHASE'
  | 'CREATE_EXPENSE'
  | 'CREATE_PAYMENT'
  | 'CREATE_CUSTOMER'
  | 'CREATE_SUPPLIER'
  | 'WHATSAPP_DRAFT';

export interface BusinessAgentProfile {
  id: BusinessAgentId;
  name: string;
  category:
    | 'INGRESS_ROUTER'
    | 'TRANSACTIONS'
    | 'OPERATIONS'
    | 'FINANCE_CORE'
    | 'FINANCE_ANALYTICS'
    | 'PARTIES_KHATA'
    | 'CASH_TREASURY'
    | 'DOCUMENTS_BILLING'
    | 'ADVISORY_ALERTS'
    | 'EXTERNAL_CHANNEL'
    | 'EGRESS_FORMATTER';
  readPermission: Permission;
  writePermission: Permission | null;
  requiresConfirmationForWrites: boolean;
  backingService: string;
}

/**
 * All 13 Team 2 In-App AI Business Agent roles running as logical modules
 * under ONE configurable model (Tier A deterministic fast-path -> Tier B single LLM).
 */
export const BUSINESS_AGENT_PROFILES: Record<BusinessAgentId, BusinessAgentProfile> = {
  'BIZ-01': {
    id: 'BIZ-01',
    name: 'Intent Detection',
    category: 'INGRESS_ROUTER',
    readPermission: 'SHOP_READ',
    writePermission: null,
    requiresConfirmationForWrites: false,
    backingService: 'src/lib/assistant/intent.ts',
  },
  'BIZ-02': {
    id: 'BIZ-02',
    name: 'Sales',
    category: 'TRANSACTIONS',
    readPermission: 'PRODUCT_READ',
    writePermission: 'AI_SALE_CONFIRM',
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/services/sales.ts',
  },
  'BIZ-03': {
    id: 'BIZ-03',
    name: 'Purchase',
    category: 'TRANSACTIONS',
    readPermission: 'PRODUCT_COST_READ',
    writePermission: 'AI_PURCHASE_CONFIRM',
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/services/purchases.ts',
  },
  'BIZ-04': {
    id: 'BIZ-04',
    name: 'Inventory',
    category: 'OPERATIONS',
    readPermission: 'PRODUCT_READ',
    writePermission: 'PRODUCT_MANAGE',
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/services/products.ts',
  },
  'BIZ-05': {
    id: 'BIZ-05',
    name: 'Accounting',
    category: 'FINANCE_CORE',
    readPermission: 'REPORTS_PROFIT_READ',
    writePermission: null,
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/accounting.ts',
  },
  'BIZ-06': {
    id: 'BIZ-06',
    name: 'Reporting',
    category: 'FINANCE_ANALYTICS',
    readPermission: 'REPORTS_PROFIT_READ',
    writePermission: null,
    requiresConfirmationForWrites: false,
    backingService: 'src/lib/services/reports.ts',
  },
  'BIZ-07': {
    id: 'BIZ-07',
    name: 'Language & Response',
    category: 'EGRESS_FORMATTER',
    readPermission: 'SHOP_READ',
    writePermission: null,
    requiresConfirmationForWrites: false,
    backingService: 'src/lib/assistant/languages.ts',
  },
  'BIZ-08': {
    id: 'BIZ-08',
    name: 'Expense',
    category: 'TRANSACTIONS',
    readPermission: 'REPORTS_PROFIT_READ',
    writePermission: 'AI_EXPENSE_CONFIRM',
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/services/expenses.ts',
  },
  'BIZ-09': {
    id: 'BIZ-09',
    name: 'Customer & Supplier',
    category: 'PARTIES_KHATA',
    readPermission: 'PARTY_READ',
    writePermission: 'PARTY_MANAGE',
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/services/parties.ts',
  },
  'BIZ-10': {
    id: 'BIZ-10',
    name: 'Payment',
    category: 'CASH_TREASURY',
    readPermission: 'PARTY_LEDGER_READ',
    writePermission: 'AI_EXPENSE_CONFIRM',
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/services/payments.ts',
  },
  'BIZ-11': {
    id: 'BIZ-11',
    name: 'Invoice & Billing',
    category: 'DOCUMENTS_BILLING',
    readPermission: 'AI_SALE_CONFIRM',
    writePermission: 'AI_SALE_CONFIRM',
    requiresConfirmationForWrites: true,
    backingService: 'src/lib/services/sales.ts',
  },
  'BIZ-12': {
    id: 'BIZ-12',
    name: 'Business Insights',
    category: 'ADVISORY_ALERTS',
    readPermission: 'REPORTS_PROFIT_READ',
    writePermission: null,
    requiresConfirmationForWrites: false,
    backingService: 'src/lib/services/reports.ts',
  },
  'BIZ-13': {
    id: 'BIZ-13',
    name: 'WhatsApp Communication',
    category: 'EXTERNAL_CHANNEL',
    readPermission: 'PARTY_READ',
    writePermission: 'PARTY_MANAGE',
    requiresConfirmationForWrites: true,
    backingService: 'pending-whatsapp-integration',
  },
};

export function getRequiredPermissionForActionKind(kind: AssistantActionKind): Permission {
  switch (kind) {
    case 'CREATE_SALE':
      return 'AI_SALE_CONFIRM';
    case 'CREATE_PURCHASE':
      return 'AI_PURCHASE_CONFIRM';
    case 'CREATE_EXPENSE':
    case 'CREATE_PAYMENT':
      return 'AI_EXPENSE_CONFIRM';
    case 'CREATE_CUSTOMER':
    case 'CREATE_SUPPLIER':
    case 'WHATSAPP_DRAFT':
      return 'PARTY_MANAGE';
  }
}

export function listAllBusinessAgentProfiles(): BusinessAgentProfile[] {
  return Object.values(BUSINESS_AGENT_PROFILES);
}
