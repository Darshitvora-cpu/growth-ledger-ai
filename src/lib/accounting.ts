import type { DbClient } from './audit';
import { recordAuditLog } from './audit';

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';

export interface DefaultAccountSpec {
  code: string;
  name: string;
  type: AccountType;
  subType: string;
}

/**
 * Canonical 17-account Chart of Accounts for Growth Ledger AI.
 *
 * Reconciliation vs early Milestone 2B PartyLedgerEntry placeholders:
 * - 1100 = Accounts Receivable (replaces M2B draft 1200)
 * - 1200 = Inventory Asset     (frees 1200 exclusively for Inventory)
 * - 2001 = Accounts Payable    (replaces M2B draft 2100)
 * - 2100 = Output GST Payable  (frees 2100 exclusively for Output GST)
 * - 3001 = Owner's Capital     (canonical opening-balance equity offset; replaces 3999 for new postings)
 */
export const CANONICAL_COA_CODES = {
  CASH: '1001',
  BANK: '1010',
  ACCOUNTS_RECEIVABLE: '1100',
  INVENTORY: '1200',
  INPUT_GST: '1300',
  FIXED_ASSETS: '1400',
  ACCOUNTS_PAYABLE: '2001',
  OUTPUT_GST: '2100',
  LOANS_PAYABLE: '2200',
  OWNERS_CAPITAL: '3001',
  OWNERS_DRAWINGS: '3100',
  SALES_REVENUE: '4001',
  SALES_RETURNS: '4100',
  COGS: '5001',
  OPERATING_EXPENSES: '5100',
  INVENTORY_ADJUSTMENT: '5200',
  FINANCE_COST: '5300',
} as const;

export const DEFAULT_CHART_OF_ACCOUNTS: readonly DefaultAccountSpec[] = [
  { code: '1001', name: 'Cash on Hand', type: 'ASSET', subType: 'CASH' },
  { code: '1010', name: 'Bank Account', type: 'ASSET', subType: 'BANK' },
  { code: '1100', name: 'Accounts Receivable', type: 'ASSET', subType: 'RECEIVABLE' },
  { code: '1200', name: 'Inventory Asset', type: 'ASSET', subType: 'INVENTORY' },
  { code: '1300', name: 'Input GST Credit', type: 'ASSET', subType: 'GST_INPUT' },
  { code: '1400', name: 'Fixed Assets', type: 'ASSET', subType: 'FIXED_ASSET' },
  { code: '2001', name: 'Accounts Payable', type: 'LIABILITY', subType: 'PAYABLE' },
  { code: '2100', name: 'Output GST Payable', type: 'LIABILITY', subType: 'GST_OUTPUT' },
  { code: '2200', name: 'Business Loans Payable', type: 'LIABILITY', subType: 'LOAN_LIABILITY' },
  { code: '3001', name: "Owner's Capital", type: 'EQUITY', subType: 'CAPITAL' },
  { code: '3100', name: "Owner's Drawings", type: 'EQUITY', subType: 'DRAWINGS' },
  { code: '4001', name: 'Sales Revenue', type: 'REVENUE', subType: 'SALES' },
  { code: '4100', name: 'Sales Returns', type: 'REVENUE', subType: 'SALES_RETURN' },
  { code: '5001', name: 'Cost of Goods Sold (COGS)', type: 'EXPENSE', subType: 'COGS' },
  { code: '5100', name: 'Operating Expenses', type: 'EXPENSE', subType: 'OPERATING_EXPENSE' },
  { code: '5200', name: 'Inventory Adjustment', type: 'EXPENSE', subType: 'INVENTORY_ADJUSTMENT' },
  { code: '5300', name: 'Finance Cost & Bank Charges', type: 'EXPENSE', subType: 'FINANCE_COST' },
];

/**
 * Legacy Milestone 2B PartyLedgerEntry code compatibility map (used strictly when
 * reversing historical rows into the canonical GL without mutating historical rows).
 */
export function resolveLegacyPartyCodeToCanonical(code: string, role: 'PARTY' | 'OFFSET'): string {
  if (role === 'OFFSET' && code === '3999') return CANONICAL_COA_CODES.OWNERS_CAPITAL;
  if (role === 'PARTY' && code === '1200') return CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE;
  if (role === 'PARTY' && code === '2100') return CANONICAL_COA_CODES.ACCOUNTS_PAYABLE;
  return code;
}

export class AccountingError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function ensureAccountByCode(db: DbClient, shopId: string, code: string) {
  const existing = await db.account.findUnique({
    where: { shopId_code: { shopId, code } },
  });
  if (existing) return existing;

  const spec = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code);
  if (!spec) {
    throw new AccountingError(`Unknown canonical account code: ${code}`);
  }
  return db.account.create({
    data: {
      shopId,
      code: spec.code,
      name: spec.name,
      type: spec.type,
      subType: spec.subType,
      isSystem: true,
      isActive: true,
    },
  });
}

export async function seedChartOfAccounts(db: DbClient, shopId: string) {
  const created = [];
  for (const spec of DEFAULT_CHART_OF_ACCOUNTS) {
    const account = await db.account.upsert({
      where: { shopId_code: { shopId, code: spec.code } },
      update: {},
      create: {
        shopId,
        code: spec.code,
        name: spec.name,
        type: spec.type,
        subType: spec.subType,
        isSystem: true,
        isActive: true,
      },
    });
    created.push(account);
  }
  return created;
}

export type JournalSourceType =
  | 'OPENING_BALANCE'
  | 'SALE'
  | 'PURCHASE'
  | 'EXPENSE'
  | 'PAYMENT'
  | 'RECEIPT'
  | 'ADJUSTMENT'
  | 'REVERSAL';

export interface JournalLineInput {
  accountId: string;
  debitPaise: bigint;
  creditPaise: bigint;
  narration?: string;
}

export interface PostJournalInput {
  shopId: string;
  entryDate: Date;
  sourceType: JournalSourceType;
  sourceId?: string;
  description: string;
  createdByUserId: string;
  lines: JournalLineInput[];
}

export function assertBalancedJournalLines(lines: JournalLineInput[]) {
  if (lines.length < 2) {
    throw new AccountingError('A journal entry must have at least two lines.');
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  for (const line of lines) {
    if (line.debitPaise < 0n || line.creditPaise < 0n) {
      throw new AccountingError('Journal line amounts cannot be negative.');
    }
    if (line.debitPaise > 0n && line.creditPaise > 0n) {
      throw new AccountingError('A single journal line cannot have both debit and credit values.');
    }
    if (line.debitPaise === 0n && line.creditPaise === 0n) {
      throw new AccountingError('Journal line must have a non-zero debit or credit.');
    }
    totalDebit += line.debitPaise;
    totalCredit += line.creditPaise;
  }

  if (totalDebit <= 0n || totalDebit !== totalCredit) {
    throw new AccountingError(
      `Journal entry does not balance: debits (${totalDebit}) must equal credits (${totalCredit}).`
    );
  }

  return { totalDebit, totalCredit };
}

export async function postBalancedJournal(db: DbClient, input: PostJournalInput) {
  const { totalDebit, totalCredit } = assertBalancedJournalLines(input.lines);
  const accountIds = Array.from(new Set(input.lines.map((l) => l.accountId)));

  const validAccounts = await db.account.findMany({
    where: {
      shopId: input.shopId,
      id: { in: accountIds },
      isActive: true,
    },
    select: { id: true },
  });
  if (validAccounts.length !== accountIds.length) {
    throw new AccountingError(
      'One or more accounts do not belong to this shop or are inactive.',
      403
    );
  }

  const existingCount = await db.journalEntry.count({
    where: { shopId: input.shopId },
  });
  const entryNumber = `JV-${String(existingCount + 1).padStart(5, '0')}`;

  const entry = await db.journalEntry.create({
    data: {
      shopId: input.shopId,
      entryNumber,
      entryDate: input.entryDate,
      sourceType: input.sourceType,
      sourceId: input.sourceId ?? null,
      description: input.description,
      status: 'POSTED',
      createdByUserId: input.createdByUserId,
      lines: {
        create: input.lines.map((line) => ({
          accountId: line.accountId,
          debitPaise: line.debitPaise,
          creditPaise: line.creditPaise,
          narration: line.narration ?? null,
        })),
      },
    },
    include: {
      lines: { include: { account: true } },
    },
  });

  await recordAuditLog(
    {
      shopId: input.shopId,
      actorUserId: input.createdByUserId,
      action: 'JOURNAL_POSTED',
      entityType: 'JournalEntry',
      entityId: entry.id,
      details: {
        entryNumber: entry.entryNumber,
        sourceType: entry.sourceType,
        totalDebitPaise: totalDebit.toString(),
        totalCreditPaise: totalCredit.toString(),
      },
    },
    db
  );

  return entry;
}

export async function reverseJournalEntry(
  db: DbClient,
  params: {
    shopId: string;
    journalEntryId: string;
    actorUserId: string;
    reason: string;
    entryDate?: Date;
  }
) {
  const reason = params.reason.trim();
  if (reason.length < 3) {
    throw new AccountingError('Please provide a brief reason for reversing this journal entry.');
  }

  const original = await db.journalEntry.findFirst({
    where: {
      id: params.journalEntryId,
      shopId: params.shopId,
    },
    include: { lines: true },
  });

  if (!original) {
    throw new AccountingError('Journal entry not found for this shop.', 404);
  }
  if (original.status === 'REVERSED') {
    throw new AccountingError(`Journal ${original.entryNumber} has already been reversed.`, 409);
  }
  if (original.sourceType === 'REVERSAL') {
    throw new AccountingError('A reversal entry cannot itself be reversed.');
  }

  await db.journalEntry.update({
    where: { id: original.id },
    data: { status: 'REVERSED' },
  });

  const existingCount = await db.journalEntry.count({
    where: { shopId: params.shopId },
  });
  const reversalNumber = `JV-${String(existingCount + 1).padStart(5, '0')}`;

  const reversal = await db.journalEntry.create({
    data: {
      shopId: params.shopId,
      entryNumber: reversalNumber,
      entryDate: params.entryDate ?? new Date(),
      sourceType: 'REVERSAL',
      sourceId: original.id,
      reversedEntryId: original.id,
      description: `Reversal of ${original.entryNumber}: ${reason}`,
      status: 'POSTED',
      createdByUserId: params.actorUserId,
      lines: {
        create: original.lines.map((line) => ({
          accountId: line.accountId,
          debitPaise: line.creditPaise,
          creditPaise: line.debitPaise,
          narration: `Reversal (${original.entryNumber}): ${line.narration ?? ''}`.trim(),
        })),
      },
    },
    include: {
      lines: { include: { account: true } },
    },
  });

  await recordAuditLog(
    {
      shopId: params.shopId,
      actorUserId: params.actorUserId,
      action: 'JOURNAL_REVERSED',
      entityType: 'JournalEntry',
      entityId: original.id,
      details: {
        originalEntryNumber: original.entryNumber,
        reversalEntryId: reversal.id,
        reversalEntryNumber: reversal.entryNumber,
        reason,
      },
    },
    db
  );

  return { originalId: original.id, reversal };
}

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: string;
  subType: string;
  debitPaise: bigint;
  creditPaise: bigint;
  netBalancePaise: bigint; // DR - CR
}

export async function getTrialBalanceForShop(db: DbClient, shopId: string) {
  const accounts = await db.account.findMany({
    where: { shopId },
    orderBy: { code: 'asc' },
    include: {
      journalLines: {
        where: { journalEntry: { shopId } },
        select: { debitPaise: true, creditPaise: true },
      },
    },
  });

  let totalDebitPaise = 0n;
  let totalCreditPaise = 0n;

  const rows: TrialBalanceRow[] = accounts.map((acc) => {
    let debitPaise = 0n;
    let creditPaise = 0n;
    for (const line of acc.journalLines) {
      debitPaise += line.debitPaise;
      creditPaise += line.creditPaise;
    }
    totalDebitPaise += debitPaise;
    totalCreditPaise += creditPaise;
    return {
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      subType: acc.subType,
      debitPaise,
      creditPaise,
      netBalancePaise: debitPaise - creditPaise,
    };
  });

  return {
    rows,
    totalDebitPaise,
    totalCreditPaise,
    isBalanced: totalDebitPaise === totalCreditPaise,
  };
}
