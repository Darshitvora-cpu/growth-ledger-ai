import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import {
  CANONICAL_COA_CODES,
  ensureAccountByCode,
  postBalancedJournal,
  reverseJournalEntry,
} from '@/lib/accounting';
import { rupeesToPaise } from '@/lib/format';

export class PaymentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface AllocationInput {
  salesInvoiceId?: string;
  purchaseBillId?: string;
  amount: string | number;
}

export interface CreatePartyPaymentInput {
  shopId: string;
  actorUserId: string;
  partyId: string;
  direction: 'RECEIPT' | 'PAYMENT';
  paymentMethod: 'CASH' | 'BANK';
  paymentDate?: string;
  referenceNo?: string;
  amount: string | number;
  notes?: string;
  idempotencyKey?: string;
  allocations?: AllocationInput[];
}

function parseDateOrDefault(input: string | undefined, label: string): Date {
  const trimmed = input?.trim();
  if (!trimmed) return new Date();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);
  if (Number.isNaN(d.getTime())) {
    throw new PaymentError(`Invalid ${label}.`);
  }
  return d;
}

async function recomputePartyBalance(tx: Prisma.TransactionClient, shopId: string, partyId: string) {
  const entries = await tx.partyLedgerEntry.findMany({
    where: { shopId, partyId },
    select: { partyDebitPaise: true, partyCreditPaise: true },
  });
  let net = 0n;
  for (const e of entries) {
    net += e.partyDebitPaise - e.partyCreditPaise;
  }
  await tx.party.update({
    where: { id: partyId },
    data: { currentBalancePaise: net },
  });
  return net;
}

type DbLike = Prisma.TransactionClient | typeof prisma;

/**
 * Compute actual remaining open receivable per POSTED SalesInvoice
 * (creditDuePaise - CREDIT_ADJUSTMENT returns - POSTED payment allocations).
 */
export async function getSalesInvoiceOpenBalances(db: DbLike, shopId: string, invoiceIds?: string[]) {
  const invoices = await db.salesInvoice.findMany({
    where: {
      shopId,
      status: 'POSTED',
      ...(invoiceIds ? { id: { in: invoiceIds } } : {}),
    },
    select: {
      id: true,
      invoiceNumber: true,
      customerId: true,
      creditDuePaise: true,
      returns: {
        where: { settlementMethod: 'CREDIT_ADJUSTMENT' },
        select: { grandTotalPaise: true },
      },
      paymentAllocations: {
        where: { payment: { status: 'POSTED' } },
        select: { amountPaise: true },
      },
    },
  });

  const map = new Map<string, bigint>();
  for (const inv of invoices) {
    const retAdj = inv.returns.reduce((s, r) => s + r.grandTotalPaise, 0n);
    const paidAlloc = inv.paymentAllocations.reduce((s, a) => s + a.amountPaise, 0n);
    const open = inv.creditDuePaise - retAdj - paidAlloc;
    map.set(inv.id, open > 0n ? open : 0n);
  }
  return map;
}

/**
 * Compute actual remaining open payable per POSTED PurchaseBill
 * (payableDuePaise - PAYABLE_ADJUSTMENT returns - POSTED payment allocations).
 */
export async function getPurchaseBillOpenBalances(db: DbLike, shopId: string, billIds?: string[]) {
  const bills = await db.purchaseBill.findMany({
    where: {
      shopId,
      status: 'POSTED',
      ...(billIds ? { id: { in: billIds } } : {}),
    },
    select: {
      id: true,
      billNumber: true,
      supplierId: true,
      payableDuePaise: true,
      returns: {
        where: { settlementMethod: 'PAYABLE_ADJUSTMENT' },
        select: { grandTotalPaise: true },
      },
      paymentAllocations: {
        where: { payment: { status: 'POSTED' } },
        select: { amountPaise: true },
      },
    },
  });

  const map = new Map<string, bigint>();
  for (const bill of bills) {
    const retAdj = bill.returns.reduce((s, r) => s + r.grandTotalPaise, 0n);
    const paidAlloc = bill.paymentAllocations.reduce((s, a) => s + a.amountPaise, 0n);
    const open = bill.payableDuePaise - retAdj - paidAlloc;
    map.set(bill.id, open > 0n ? open : 0n);
  }
  return map;
}

export async function postPartyPaymentForShop(input: CreatePartyPaymentInput) {
  return prisma.$transaction(async (tx) => {
    const cleanKey = input.idempotencyKey?.trim() || null;
    if (cleanKey) {
      const dup = await tx.partyPayment.findUnique({
        where: { shopId_idempotencyKey: { shopId: input.shopId, idempotencyKey: cleanKey } },
        select: { voucherNumber: true },
      });
      if (dup) {
        throw new PaymentError(
          `Duplicate payment submission detected (already posted as ${dup.voucherNumber}).`,
          409
        );
      }
    }

    const party = await tx.party.findFirst({
      where: { id: input.partyId, shopId: input.shopId, isActive: true },
    });
    if (!party) {
      throw new PaymentError('Selected customer or supplier was not found in this shop.', 404);
    }

    const amountPaise = rupeesToPaise(input.amount);
    if (amountPaise <= 0n) {
      throw new PaymentError('Payment amount must be greater than zero.');
    }
    const paymentDate = parseDateOrDefault(input.paymentDate, 'payment date');

    const rawAllocs = input.allocations ?? [];
    const preparedAllocs: Array<{
      salesInvoiceId: string | null;
      purchaseBillId: string | null;
      amountPaise: bigint;
    }> = [];
    let allocatedPaise = 0n;

    if (input.direction === 'RECEIPT') {
      if (party.partyType !== 'CUSTOMER' && party.partyType !== 'BOTH') {
        throw new PaymentError('Customer receipts require a CUSTOMER or BOTH contact.');
      }
      const grouped = new Map<string, bigint>();
      for (const a of rawAllocs) {
        if (!a.salesInvoiceId || a.purchaseBillId) {
          throw new PaymentError('Customer receipt allocations must target sales invoices only.');
        }
        const amt = rupeesToPaise(a.amount);
        if (amt <= 0n) throw new PaymentError('Allocation amount must be positive.');
        grouped.set(a.salesInvoiceId, (grouped.get(a.salesInvoiceId) ?? 0n) + amt);
      }

      if (grouped.size > 0) {
        const ids = Array.from(grouped.keys());
        const invoices = await tx.salesInvoice.findMany({
          where: { id: { in: ids }, shopId: input.shopId, status: 'POSTED' },
          select: { id: true, invoiceNumber: true, customerId: true },
        });
        const openMap = await getSalesInvoiceOpenBalances(tx, input.shopId, ids);

        for (const [invId, amt] of grouped.entries()) {
          const inv = invoices.find((i) => i.id === invId);
          if (!inv) throw new PaymentError('Allocated sales invoice not found in this shop.', 404);
          if (inv.customerId !== party.id) {
            throw new PaymentError(
              `Invoice ${inv.invoiceNumber} does not belong to "${party.name}".`
            );
          }
          const open = openMap.get(invId) ?? 0n;
          if (amt > open) {
            throw new PaymentError(
              `Allocation exceeds open balance on invoice ${inv.invoiceNumber}.`
            );
          }
          allocatedPaise += amt;
          preparedAllocs.push({ salesInvoiceId: invId, purchaseBillId: null, amountPaise: amt });
        }
      }
    } else {
      if (party.partyType !== 'SUPPLIER' && party.partyType !== 'BOTH') {
        throw new PaymentError('Supplier payments require a SUPPLIER or BOTH contact.');
      }
      const grouped = new Map<string, bigint>();
      for (const a of rawAllocs) {
        if (!a.purchaseBillId || a.salesInvoiceId) {
          throw new PaymentError('Supplier payment allocations must target purchase bills only.');
        }
        const amt = rupeesToPaise(a.amount);
        if (amt <= 0n) throw new PaymentError('Allocation amount must be positive.');
        grouped.set(a.purchaseBillId, (grouped.get(a.purchaseBillId) ?? 0n) + amt);
      }

      if (grouped.size > 0) {
        const ids = Array.from(grouped.keys());
        const bills = await tx.purchaseBill.findMany({
          where: { id: { in: ids }, shopId: input.shopId, status: 'POSTED' },
          select: { id: true, billNumber: true, supplierId: true },
        });
        const openMap = await getPurchaseBillOpenBalances(tx, input.shopId, ids);

        for (const [billId, amt] of grouped.entries()) {
          const bill = bills.find((b) => b.id === billId);
          if (!bill) throw new PaymentError('Allocated purchase bill not found in this shop.', 404);
          if (bill.supplierId !== party.id) {
            throw new PaymentError(
              `Purchase bill ${bill.billNumber} does not belong to "${party.name}".`
            );
          }
          const open = openMap.get(billId) ?? 0n;
          if (amt > open) {
            throw new PaymentError(
              `Allocation exceeds open balance on bill ${bill.billNumber}.`
            );
          }
          allocatedPaise += amt;
          preparedAllocs.push({ salesInvoiceId: null, purchaseBillId: billId, amountPaise: amt });
        }
      }
    }

    if (allocatedPaise > amountPaise) {
      throw new PaymentError('Total allocated amount cannot exceed the payment amount.');
    }
    const unallocatedPaise = amountPaise - allocatedPaise;

    const count = await tx.partyPayment.count({ where: { shopId: input.shopId } });
    const prefix = input.direction === 'RECEIPT' ? 'RCPT' : 'PAY';
    const voucherNumber = `${prefix}-${String(count + 1).padStart(5, '0')}`;

    const cashBankCode =
      input.paymentMethod === 'CASH' ? CANONICAL_COA_CODES.CASH : CANONICAL_COA_CODES.BANK;
    const partyAccCode =
      input.direction === 'RECEIPT'
        ? CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE
        : CANONICAL_COA_CODES.ACCOUNTS_PAYABLE;

    const [cashBankAcc, partyAcc] = await Promise.all([
      ensureAccountByCode(tx, input.shopId, cashBankCode),
      ensureAccountByCode(tx, input.shopId, partyAccCode),
    ]);

    const je = await postBalancedJournal(tx, {
      shopId: input.shopId,
      entryDate: paymentDate,
      sourceType: input.direction === 'RECEIPT' ? 'RECEIPT' : 'PAYMENT',
      description:
        input.direction === 'RECEIPT'
          ? `Customer Receipt ${voucherNumber} from ${party.name}`
          : `Supplier Payment ${voucherNumber} to ${party.name}`,
      createdByUserId: input.actorUserId,
      lines:
        input.direction === 'RECEIPT'
          ? [
              {
                accountId: cashBankAcc.id,
                debitPaise: amountPaise,
                creditPaise: 0n,
                narration: `${input.paymentMethod} received (${voucherNumber})`,
              },
              {
                accountId: partyAcc.id,
                debitPaise: 0n,
                creditPaise: amountPaise,
                narration: `AR settled/advance — ${party.name} (${voucherNumber})`,
              },
            ]
          : [
              {
                accountId: partyAcc.id,
                debitPaise: amountPaise,
                creditPaise: 0n,
                narration: `AP settled/advance — ${party.name} (${voucherNumber})`,
              },
              {
                accountId: cashBankAcc.id,
                debitPaise: 0n,
                creditPaise: amountPaise,
                narration: `${input.paymentMethod} paid (${voucherNumber})`,
              },
            ],
    });

    const payment = await tx.partyPayment.create({
      data: {
        shopId: input.shopId,
        voucherNumber,
        paymentDate,
        partyId: party.id,
        partyName: party.name,
        partyType: input.direction === 'RECEIPT' ? 'CUSTOMER' : 'SUPPLIER',
        direction: input.direction,
        paymentMethod: input.paymentMethod,
        referenceNo: input.referenceNo?.trim() || null,
        amountPaise,
        allocatedPaise,
        unallocatedPaise,
        notes: input.notes?.trim() || null,
        status: 'POSTED',
        journalEntryId: je.id,
        idempotencyKey: cleanKey,
        createdByUserId: input.actorUserId,
        allocations: {
          create: preparedAllocs.map((a) => ({
            shopId: input.shopId,
            salesInvoiceId: a.salesInvoiceId,
            purchaseBillId: a.purchaseBillId,
            amountPaise: a.amountPaise,
          })),
        },
      },
      include: { allocations: true },
    });

    // Update PartyLedgerEntry (+ve DR Receivable, -ve CR Payable)
    await tx.partyLedgerEntry.create({
      data: {
        shopId: input.shopId,
        partyId: party.id,
        journalEntryId: je.id,
        entryType: input.direction,
        voucherNo: voucherNumber,
        entryDate: paymentDate,
        description:
          input.direction === 'RECEIPT'
            ? `Receipt ${voucherNumber} (${input.paymentMethod})${unallocatedPaise > 0n ? ' [incl. advance]' : ''}`
            : `Payment ${voucherNumber} (${input.paymentMethod})${unallocatedPaise > 0n ? ' [incl. advance]' : ''}`,
        partyAccountCode: partyAccCode,
        offsetAccountCode: cashBankCode,
        partyDebitPaise: input.direction === 'PAYMENT' ? amountPaise : 0n,
        partyCreditPaise: input.direction === 'RECEIPT' ? amountPaise : 0n,
        offsetDebitPaise: input.direction === 'RECEIPT' ? amountPaise : 0n,
        offsetCreditPaise: input.direction === 'PAYMENT' ? amountPaise : 0n,
        isOpening: false,
        isReversed: false,
        createdByUserId: input.actorUserId,
      },
    });
    await recomputePartyBalance(tx, input.shopId, party.id);

    await recordAuditLog(
      {
        shopId: input.shopId,
        actorUserId: input.actorUserId,
        action: input.direction === 'RECEIPT' ? 'CUSTOMER_RECEIPT_POSTED' : 'SUPPLIER_PAYMENT_POSTED',
        entityType: 'PartyPayment',
        entityId: payment.id,
        details: {
          voucherNumber,
          partyName: party.name,
          amountPaise: amountPaise.toString(),
          allocatedPaise: allocatedPaise.toString(),
          unallocatedPaise: unallocatedPaise.toString(),
          paymentMethod: input.paymentMethod,
          journalEntryId: je.id,
        },
      },
      tx
    );

    return payment;
  });
}

export async function reversePartyPaymentForShop(params: {
  shopId: string;
  paymentId: string;
  actorUserId: string;
  reason: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.partyPayment.findFirst({
      where: { id: params.paymentId, shopId: params.shopId },
    });
    if (!existing) throw new PaymentError('Payment voucher not found in this shop.', 404);
    if (existing.status !== 'POSTED') {
      throw new PaymentError(`Payment ${existing.voucherNumber} is already reversed.`, 409);
    }

    const reason = params.reason.trim();
    if (reason.length < 3) {
      throw new PaymentError('Enter a reason for reversing this payment.');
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

    const updated = await tx.partyPayment.update({
      where: { id: existing.id },
      data: {
        status: 'REVERSED',
        reversalJournalEntryId,
        reversalReason: reason,
      },
      include: { allocations: true },
    });

    const origLedger = await tx.partyLedgerEntry.findFirst({
      where: {
        shopId: params.shopId,
        partyId: existing.partyId,
        voucherNo: existing.voucherNumber,
        isReversed: false,
      },
    });
    if (origLedger) {
      await tx.partyLedgerEntry.update({
        where: { id: origLedger.id },
        data: { isReversed: true },
      });
      await tx.partyLedgerEntry.create({
        data: {
          shopId: params.shopId,
          partyId: existing.partyId,
          journalEntryId: reversalJournalEntryId,
          entryType: 'PAYMENT_REVERSAL',
          voucherNo: `REV-${existing.voucherNumber}`,
          entryDate: new Date(),
          description: `Reversal of ${existing.voucherNumber}: ${reason}`,
          partyAccountCode: origLedger.partyAccountCode,
          offsetAccountCode: origLedger.offsetAccountCode,
          partyDebitPaise: origLedger.partyCreditPaise,
          partyCreditPaise: origLedger.partyDebitPaise,
          offsetDebitPaise: origLedger.offsetCreditPaise,
          offsetCreditPaise: origLedger.offsetDebitPaise,
          isOpening: false,
          isReversed: false,
          reversedEntryId: origLedger.id,
          createdByUserId: params.actorUserId,
        },
      });
      await recomputePartyBalance(tx, params.shopId, existing.partyId);
    }

    await recordAuditLog(
      {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        action: 'PARTY_PAYMENT_REVERSED',
        entityType: 'PartyPayment',
        entityId: existing.id,
        details: { voucherNumber: existing.voucherNumber, reason, reversalJournalEntryId },
      },
      tx
    );

    return updated;
  });
}

export async function listPartyPaymentsForShop(params: {
  shopId: string;
  partyId?: string;
  direction?: string;
}) {
  const [payments, openSalesMap, openBillsMap, salesInvoices, purchaseBills] = await Promise.all([
    prisma.partyPayment.findMany({
      where: {
        shopId: params.shopId,
        ...(params.partyId ? { partyId: params.partyId } : {}),
        ...(params.direction && params.direction !== 'ALL' ? { direction: params.direction } : {}),
      },
      include: { allocations: true },
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    }),
    getSalesInvoiceOpenBalances(prisma, params.shopId),
    getPurchaseBillOpenBalances(prisma, params.shopId),
    prisma.salesInvoice.findMany({
      where: { shopId: params.shopId, status: 'POSTED', customerId: { not: null } },
      select: { id: true, invoiceNumber: true, invoiceDate: true, customerId: true, customerName: true, creditDuePaise: true },
      orderBy: { invoiceDate: 'asc' },
    }),
    prisma.purchaseBill.findMany({
      where: { shopId: params.shopId, status: 'POSTED', supplierId: { not: null } },
      select: { id: true, billNumber: true, billDate: true, supplierId: true, supplierName: true, payableDuePaise: true },
      orderBy: { billDate: 'asc' },
    }),
  ]);

  let totalReceiptsPaise = 0n;
  let totalPaymentsPaise = 0n;
  let totalAdvancesPaise = 0n;

  for (const p of payments) {
    if (p.status !== 'POSTED') continue;
    if (p.direction === 'RECEIPT') totalReceiptsPaise += p.amountPaise;
    else totalPaymentsPaise += p.amountPaise;
    totalAdvancesPaise += p.unallocatedPaise;
  }

  const openInvoices = salesInvoices
    .map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate.toISOString().slice(0, 10),
      customerId: inv.customerId!,
      customerName: inv.customerName,
      openBalancePaise: (openSalesMap.get(inv.id) ?? 0n).toString(),
    }))
    .filter((i) => BigInt(i.openBalancePaise) > 0n);

  const openBills = purchaseBills
    .map((b) => ({
      id: b.id,
      billNumber: b.billNumber,
      billDate: b.billDate.toISOString().slice(0, 10),
      supplierId: b.supplierId!,
      supplierName: b.supplierName,
      openBalancePaise: (openBillsMap.get(b.id) ?? 0n).toString(),
    }))
    .filter((b) => BigInt(b.openBalancePaise) > 0n);

  return {
    summary: {
      receiptCount: payments.filter((p) => p.status === 'POSTED' && p.direction === 'RECEIPT').length,
      paymentCount: payments.filter((p) => p.status === 'POSTED' && p.direction === 'PAYMENT').length,
      totalReceiptsPaise: totalReceiptsPaise.toString(),
      totalPaymentsPaise: totalPaymentsPaise.toString(),
      totalUnallocatedAdvancePaise: totalAdvancesPaise.toString(),
    },
    openInvoices,
    openBills,
    payments: payments.map((p) => ({
      id: p.id,
      voucherNumber: p.voucherNumber,
      paymentDate: p.paymentDate.toISOString().slice(0, 10),
      partyId: p.partyId,
      partyName: p.partyName,
      partyType: p.partyType,
      direction: p.direction,
      paymentMethod: p.paymentMethod,
      referenceNo: p.referenceNo,
      amountPaise: p.amountPaise.toString(),
      allocatedPaise: p.allocatedPaise.toString(),
      unallocatedPaise: p.unallocatedPaise.toString(),
      notes: p.notes,
      status: p.status,
      journalEntryId: p.journalEntryId,
      reversalReason: p.reversalReason,
      allocations: p.allocations.map((a) => ({
        id: a.id,
        salesInvoiceId: a.salesInvoiceId,
        purchaseBillId: a.purchaseBillId,
        amountPaise: a.amountPaise.toString(),
      })),
    })),
  };
}
