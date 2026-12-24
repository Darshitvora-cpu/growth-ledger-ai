import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import {
  CANONICAL_COA_CODES,
  ensureAccountByCode,
  postBalancedJournal,
  reverseJournalEntry,
  type JournalLineInput,
} from '@/lib/accounting';
import { paiseToRupeesInput, rupeesToPaise } from '@/lib/format';

export class ExpenseError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type ExpenseClassification =
  | 'OPERATING_EXPENSE'
  | 'FINANCE_COST'
  | 'CAPEX'
  | 'OWNER_DRAWINGS'
  | 'LOAN_PRINCIPAL';

export const DEFAULT_EXPENSE_CATEGORIES: ReadonlyArray<{
  name: string;
  classification: ExpenseClassification;
}> = [
  { name: 'Rent', classification: 'OPERATING_EXPENSE' },
  { name: 'Salaries & Wages', classification: 'OPERATING_EXPENSE' },
  { name: 'Electricity & Water', classification: 'OPERATING_EXPENSE' },
  { name: 'Transport & Delivery', classification: 'OPERATING_EXPENSE' },
  { name: 'Internet & Phone', classification: 'OPERATING_EXPENSE' },
  { name: 'Packaging & Supplies', classification: 'OPERATING_EXPENSE' },
  { name: 'Repairs & Maintenance', classification: 'OPERATING_EXPENSE' },
  { name: 'Staff Welfare', classification: 'OPERATING_EXPENSE' },
  { name: 'Miscellaneous', classification: 'OPERATING_EXPENSE' },
  { name: 'Bank Charges', classification: 'FINANCE_COST' },
  { name: 'Loan Interest', classification: 'FINANCE_COST' },
  { name: 'Equipment / Fixed Asset', classification: 'CAPEX' },
  { name: 'Owner Drawings', classification: 'OWNER_DRAWINGS' },
  { name: 'Loan Principal Repayment', classification: 'LOAN_PRINCIPAL' },
];

export const EXPENSE_DEBIT_CODE: Record<ExpenseClassification, string> = {
  OPERATING_EXPENSE: CANONICAL_COA_CODES.OPERATING_EXPENSES, // 5100 (P&L)
  FINANCE_COST: CANONICAL_COA_CODES.FINANCE_COST, // 5300 (P&L)
  CAPEX: CANONICAL_COA_CODES.FIXED_ASSETS, // 1400 (Balance Sheet)
  OWNER_DRAWINGS: CANONICAL_COA_CODES.OWNERS_DRAWINGS, // 3100 (Equity)
  LOAN_PRINCIPAL: CANONICAL_COA_CODES.LOANS_PAYABLE, // 2200 (Liability — NEVER P&L expense)
};

function parseDateOrDefault(input: string | undefined, label: string, fallback?: Date): Date {
  const trimmed = input?.trim();
  if (!trimmed) return fallback ?? new Date();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    throw new ExpenseError(`Invalid ${label}.`);
  }
  return d;
}

export interface CreateExpenseInput {
  shopId: string;
  actorUserId: string;
  classification: ExpenseClassification;
  category: string;
  vendorName?: string;
  referenceNo?: string;
  description?: string;
  expenseDate?: string;
  amount: string | number;
  gstAmount?: string | number;
  paymentMethod: 'CASH' | 'BANK' | 'PAYABLE';
  idempotencyKey?: string;
}

export interface UpdateExpenseInput {
  shopId: string;
  expenseId: string;
  actorUserId: string;
  classification?: ExpenseClassification;
  category?: string;
  vendorName?: string;
  referenceNo?: string;
  description?: string;
  expenseDate?: string;
  amount?: string | number;
  gstAmount?: string | number;
  paymentMethod?: 'CASH' | 'BANK' | 'PAYABLE';
  reason?: string;
}

async function postExpenseInsideTx(
  tx: Prisma.TransactionClient,
  input: CreateExpenseInput & { replacesExpenseId?: string | null }
) {
  const cleanKey = input.idempotencyKey?.trim() || null;
  if (cleanKey) {
    const dup = await tx.expense.findUnique({
      where: { shopId_idempotencyKey: { shopId: input.shopId, idempotencyKey: cleanKey } },
      select: { voucherNumber: true },
    });
    if (dup) {
      throw new ExpenseError(
        `Duplicate expense submission detected (already posted as ${dup.voucherNumber}).`,
        409
      );
    }
  }

  const shop = await tx.shop.findUniqueOrThrow({
    where: { id: input.shopId },
    select: { id: true, gstRegistrationType: true },
  });

  const amountPaise = rupeesToPaise(input.amount);
  const gstInputPaise = rupeesToPaise(input.gstAmount ?? '0');
  if (amountPaise <= 0n) {
    throw new ExpenseError('Expense amount must be greater than zero.');
  }

  const expenseDate = parseDateOrDefault(input.expenseDate, 'expense date');
  const totalPaise = amountPaise + gstInputPaise;
  const itcRecoverable =
    shop.gstRegistrationType === 'REGULAR' &&
    gstInputPaise > 0n &&
    (input.classification === 'OPERATING_EXPENSE' || input.classification === 'CAPEX');

  const count = await tx.expense.count({ where: { shopId: input.shopId } });
  const voucherNumber = `EXP-${String(count + 1).padStart(5, '0')}`;

  const debitCode = EXPENSE_DEBIT_CODE[input.classification];
  const creditCode =
    input.paymentMethod === 'CASH'
      ? CANONICAL_COA_CODES.CASH
      : input.paymentMethod === 'BANK'
      ? CANONICAL_COA_CODES.BANK
      : CANONICAL_COA_CODES.ACCOUNTS_PAYABLE;

  const [debitAcc, creditAcc] = await Promise.all([
    ensureAccountByCode(tx, input.shopId, debitCode),
    ensureAccountByCode(tx, input.shopId, creditCode),
  ]);

  const lines: JournalLineInput[] = [];
  if (itcRecoverable) {
    const inputGstAcc = await ensureAccountByCode(tx, input.shopId, CANONICAL_COA_CODES.INPUT_GST);
    lines.push({
      accountId: debitAcc.id,
      debitPaise: amountPaise,
      creditPaise: 0n,
      narration: `${input.category} (${voucherNumber})`,
    });
    lines.push({
      accountId: inputGstAcc.id,
      debitPaise: gstInputPaise,
      creditPaise: 0n,
      narration: `Input GST credit (${voucherNumber})`,
    });
  } else {
    lines.push({
      accountId: debitAcc.id,
      debitPaise: totalPaise,
      creditPaise: 0n,
      narration: `${input.category} (${voucherNumber})`,
    });
  }

  lines.push({
    accountId: creditAcc.id,
    debitPaise: 0n,
    creditPaise: totalPaise,
    narration: `${input.paymentMethod} (${voucherNumber})`,
  });

  const je = await postBalancedJournal(tx, {
    shopId: input.shopId,
    entryDate: expenseDate,
    sourceType: 'EXPENSE',
    description: `${input.classification}: ${input.category} (${voucherNumber})`,
    createdByUserId: input.actorUserId,
    lines,
  });

  // Upsert category so custom categories appear in filters going forward
  const cleanCategory = input.category.trim();
  await tx.expenseCategory.upsert({
    where: { shopId_name: { shopId: input.shopId, name: cleanCategory } },
    update: {},
    create: { shopId: input.shopId, name: cleanCategory, classification: input.classification },
  });

  const expense = await tx.expense.create({
    data: {
      shopId: input.shopId,
      voucherNumber,
      expenseDate,
      classification: input.classification,
      category: cleanCategory,
      vendorName: input.vendorName?.trim() || null,
      referenceNo: input.referenceNo?.trim() || null,
      description: input.description?.trim() || null,
      amountPaise,
      gstPaise: gstInputPaise,
      itcRecoverable,
      totalPaise,
      paymentMethod: input.paymentMethod,
      status: 'POSTED',
      journalEntryId: je.id,
      replacesExpenseId: input.replacesExpenseId ?? null,
      idempotencyKey: cleanKey,
      createdByUserId: input.actorUserId,
    },
  });

  await recordAuditLog(
    {
      shopId: input.shopId,
      actorUserId: input.actorUserId,
      action: 'EXPENSE_POSTED',
      entityType: 'Expense',
      entityId: expense.id,
      details: {
        voucherNumber,
        classification: expense.classification,
        category: expense.category,
        amountPaise: amountPaise.toString(),
        gstPaise: gstInputPaise.toString(),
        totalPaise: totalPaise.toString(),
        paymentMethod: expense.paymentMethod,
        itcRecoverable,
        journalEntryId: je.id,
      },
    },
    tx
  );

  return expense;
}

export async function postExpenseForShop(input: CreateExpenseInput) {
  return prisma.$transaction(async (tx) => postExpenseInsideTx(tx, input));
}

export async function reverseExpenseForShop(params: {
  shopId: string;
  expenseId: string;
  actorUserId: string;
  reason: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findFirst({
      where: { id: params.expenseId, shopId: params.shopId },
    });
    if (!existing) throw new ExpenseError('Expense voucher not found in this shop.', 404);
    if (existing.status !== 'POSTED') {
      throw new ExpenseError(`Expense ${existing.voucherNumber} is already reversed.`, 409);
    }

    const reason = params.reason.trim();
    if (reason.length < 3) {
      throw new ExpenseError('Enter a reason for reversing this expense.');
    }

    let reversalJournalEntryId: string | null = null;
    if (existing.journalEntryId) {
      const rev = await reverseJournalEntry(tx, {
        shopId: params.shopId,
        journalEntryId: existing.journalEntryId,
        actorUserId: params.actorUserId,
        reason,
      });
      reversalJournalEntryId = rev.reversal.id;
    }

    const updated = await tx.expense.update({
      where: { id: existing.id },
      data: {
        status: 'REVERSED',
        reversalJournalEntryId,
        reversalReason: reason,
      },
    });

    await recordAuditLog(
      {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        action: 'EXPENSE_REVERSED',
        entityType: 'Expense',
        entityId: existing.id,
        details: { voucherNumber: existing.voucherNumber, reason, reversalJournalEntryId },
      },
      tx
    );

    return updated;
  });
}

export async function updateExpenseForShop(input: UpdateExpenseInput) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findFirst({
      where: { id: input.expenseId, shopId: input.shopId },
    });
    if (!existing) throw new ExpenseError('Expense voucher not found in this shop.', 404);
    if (existing.status !== 'POSTED') {
      throw new ExpenseError(`Expense ${existing.voucherNumber} is already reversed.`, 409);
    }

    const hasFinancialChange =
      input.classification !== undefined ||
      input.category !== undefined ||
      input.expenseDate !== undefined ||
      input.amount !== undefined ||
      input.gstAmount !== undefined ||
      input.paymentMethod !== undefined;

    if (!hasFinancialChange) {
      const updated = await tx.expense.update({
        where: { id: existing.id },
        data: {
          ...(input.vendorName !== undefined ? { vendorName: input.vendorName.trim() || null } : {}),
          ...(input.referenceNo !== undefined ? { referenceNo: input.referenceNo.trim() || null } : {}),
          ...(input.description !== undefined ? { description: input.description.trim() || null } : {}),
        },
      });
      await recordAuditLog(
        {
          shopId: input.shopId,
          actorUserId: input.actorUserId,
          action: 'EXPENSE_METADATA_UPDATED',
          entityType: 'Expense',
          entityId: existing.id,
          details: { voucherNumber: existing.voucherNumber },
        },
        tx
      );
      return { replaced: false, expense: updated, reversedExpenseId: null };
    }

    const reason = input.reason?.trim() || `Edited and replaced ${existing.voucherNumber}`;
    let reversalJournalEntryId: string | null = null;
    if (existing.journalEntryId) {
      const rev = await reverseJournalEntry(tx, {
        shopId: input.shopId,
        journalEntryId: existing.journalEntryId,
        actorUserId: input.actorUserId,
        reason,
      });
      reversalJournalEntryId = rev.reversal.id;
    }

    await tx.expense.update({
      where: { id: existing.id },
      data: {
        status: 'REVERSED',
        reversalJournalEntryId,
        reversalReason: reason,
      },
    });

    const replacement = await postExpenseInsideTx(tx, {
      shopId: input.shopId,
      actorUserId: input.actorUserId,
      classification: (input.classification ?? existing.classification) as ExpenseClassification,
      category: input.category ?? existing.category,
      vendorName: input.vendorName !== undefined ? input.vendorName : existing.vendorName ?? '',
      referenceNo: input.referenceNo !== undefined ? input.referenceNo : existing.referenceNo ?? '',
      description: input.description !== undefined ? input.description : existing.description ?? '',
      expenseDate: input.expenseDate ?? existing.expenseDate.toISOString().slice(0, 10),
      amount: input.amount !== undefined ? input.amount : paiseToRupeesInput(existing.amountPaise),
      gstAmount:
        input.gstAmount !== undefined ? input.gstAmount : paiseToRupeesInput(existing.gstPaise),
      paymentMethod: (input.paymentMethod ?? existing.paymentMethod) as 'CASH' | 'BANK' | 'PAYABLE',
      replacesExpenseId: existing.id,
    });

    await tx.expense.update({
      where: { id: existing.id },
      data: { replacedByExpenseId: replacement.id },
    });

    return { replaced: true, expense: replacement, reversedExpenseId: existing.id };
  });
}

export function serializeExpense(e: Prisma.ExpenseGetPayload<Record<string, never>>) {
  return {
    id: e.id,
    voucherNumber: e.voucherNumber,
    expenseDate: e.expenseDate.toISOString().slice(0, 10),
    classification: e.classification,
    category: e.category,
    vendorName: e.vendorName,
    referenceNo: e.referenceNo,
    description: e.description,
    amountPaise: e.amountPaise.toString(),
    gstPaise: e.gstPaise.toString(),
    itcRecoverable: e.itcRecoverable,
    totalPaise: e.totalPaise.toString(),
    paymentMethod: e.paymentMethod,
    status: e.status,
    journalEntryId: e.journalEntryId,
    reversalReason: e.reversalReason,
    replacesExpenseId: e.replacesExpenseId,
    replacedByExpenseId: e.replacedByExpenseId,
  };
}

export async function listExpensesForShop(params: {
  shopId: string;
  classification?: string;
  category?: string;
  paymentMethod?: string;
  search?: string;
  fromDate?: string;
  toDate?: string;
}) {
  const customCategories = await prisma.expenseCategory.findMany({
    where: { shopId: params.shopId },
    orderBy: { name: 'asc' },
  });

  const q = params.search?.trim() ?? '';
  const where: Prisma.ExpenseWhereInput = {
    shopId: params.shopId,
    ...(params.classification && params.classification !== 'ALL'
      ? { classification: params.classification }
      : {}),
    ...(params.category && params.category !== 'ALL' ? { category: params.category } : {}),
    ...(params.paymentMethod && params.paymentMethod !== 'ALL'
      ? { paymentMethod: params.paymentMethod }
      : {}),
    ...(q
      ? {
          OR: [
            { voucherNumber: { contains: q } },
            { category: { contains: q } },
            { vendorName: { contains: q } },
            { referenceNo: { contains: q } },
            { description: { contains: q } },
          ],
        }
      : {}),
    ...(params.fromDate || params.toDate
      ? {
          expenseDate: {
            ...(params.fromDate ? { gte: new Date(`${params.fromDate}T00:00:00.000Z`) } : {}),
            ...(params.toDate ? { lte: new Date(`${params.toDate}T23:59:59.999Z`) } : {}),
          },
        }
      : {}),
  };

  const rows = await prisma.expense.findMany({
    where,
    orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
    take: 250,
  });

  let postedOperatingPaise = 0n;
  let postedFinancePaise = 0n;
  let postedNonPnlPaise = 0n;
  let postedGstItcPaise = 0n;

  for (const e of rows) {
    if (e.status !== 'POSTED') continue;
    const netAmount = e.itcRecoverable ? e.amountPaise : e.totalPaise;
    if (e.classification === 'OPERATING_EXPENSE') postedOperatingPaise += netAmount;
    else if (e.classification === 'FINANCE_COST') postedFinancePaise += netAmount;
    else postedNonPnlPaise += netAmount;
    if (e.itcRecoverable) postedGstItcPaise += e.gstPaise;
  }

  const catMap = new Map<string, string>();
  for (const d of DEFAULT_EXPENSE_CATEGORIES) catMap.set(d.name, d.classification);
  for (const c of customCategories) catMap.set(c.name, c.classification);

  return {
    categories: Array.from(catMap.entries()).map(([name, classification]) => ({
      name,
      classification,
    })),
    summary: {
      postedCount: rows.filter((r) => r.status === 'POSTED').length,
      operatingExpensePaise: postedOperatingPaise.toString(),
      financeCostPaise: postedFinancePaise.toString(),
      nonPnlOutflowPaise: postedNonPnlPaise.toString(),
      inputGstItcPaise: postedGstItcPaise.toString(),
    },
    expenses: rows.map(serializeExpense),
  };
}
