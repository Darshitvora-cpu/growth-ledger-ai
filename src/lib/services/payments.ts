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
      include: {
        allocations: {
          include: {
            salesInvoice: { select: { invoiceNumber: true } },
            purchaseBill: { select: { billNumber: true } },
          },
        },
      },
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
      include: {
        allocations: {
          include: {
            salesInvoice: { select: { invoiceNumber: true } },
            purchaseBill: { select: { billNumber: true } },
          },
        },
      },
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
      include: {
        allocations: {
          include: {
            salesInvoice: { select: { invoiceNumber: true } },
            purchaseBill: { select: { billNumber: true } },
          },
        },
      },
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
        documentNumber: a.salesInvoice?.invoiceNumber ?? a.purchaseBill?.billNumber ?? '—',
        amountPaise: a.amountPaise.toString(),
      })),
    })),
  };
}

export async function allocateAdvancePaymentForShop(params: {
  shopId: string;
  actorUserId: string;
  paymentId: string;
  idempotencyKey?: string;
  allocations: AllocationInput[];
}) {
  const { shopId, actorUserId, paymentId, idempotencyKey, allocations } = params;
  if (!allocations || allocations.length === 0) {
    throw new PaymentError('At least one allocation is required.', 400);
  }

  return prisma.$transaction(async (tx) => {
    const payment = await tx.partyPayment.findFirst({
      where: { id: paymentId, shopId },
      include: { party: { select: { id: true, name: true } } },
    });
    if (!payment) {
      throw new PaymentError('Payment not found.', 404);
    }
    if (payment.status !== 'POSTED') {
      throw new PaymentError('Only POSTED payments can be allocated.', 400);
    }
    if (payment.unallocatedPaise <= 0n) {
      throw new PaymentError('No unallocated advance balance remaining on this payment.', 400);
    }

    // Duplicate / idempotency guard via AuditLog
    if (idempotencyKey) {
      const existing = await tx.auditLog.findFirst({
        where: {
          shopId,
          action: 'PAYMENT_ADVANCE_ALLOCATED',
          entityId: payment.id,
          detailsJson: { contains: `"idempotencyKey":"${idempotencyKey}"` },
        },
      });
      if (existing) {
        return {
          paymentId: payment.id,
          voucherNumber: payment.voucherNumber,
          allocatedPaise: '0',
          remainingUnallocatedPaise: payment.unallocatedPaise.toString(),
          idempotentReplay: true,
        };
      }
    }

    const parsedAllocs: Array<{
      salesInvoiceId: string | null;
      purchaseBillId: string | null;
      amountPaise: bigint;
    }> = [];
    let totalAllocPaise = 0n;
    const seenTargets = new Set<string>();

    for (const a of allocations) {
      const amtPaise = rupeesToPaise(a.amount);
      if (amtPaise <= 0n) {
        throw new PaymentError('Allocation amount must be greater than zero.', 400);
      }
      if (payment.direction === 'RECEIPT') {
        if (!a.salesInvoiceId || a.purchaseBillId) {
          throw new PaymentError('Customer receipt advances can only be allocated to sales invoices.', 400);
        }
        if (seenTargets.has(a.salesInvoiceId)) {
          throw new PaymentError('Duplicate invoice in allocation request.', 400);
        }
        seenTargets.add(a.salesInvoiceId);
        parsedAllocs.push({
          salesInvoiceId: a.salesInvoiceId,
          purchaseBillId: null,
          amountPaise: amtPaise,
        });
      } else {
        if (!a.purchaseBillId || a.salesInvoiceId) {
          throw new PaymentError('Supplier payment advances can only be allocated to purchase bills.', 400);
        }
        if (seenTargets.has(a.purchaseBillId)) {
          throw new PaymentError('Duplicate purchase bill in allocation request.', 400);
        }
        seenTargets.add(a.purchaseBillId);
        parsedAllocs.push({
          salesInvoiceId: null,
          purchaseBillId: a.purchaseBillId,
          amountPaise: amtPaise,
        });
      }
      totalAllocPaise += amtPaise;
    }

    if (totalAllocPaise > payment.unallocatedPaise) {
      throw new PaymentError(
        `Total allocation (${totalAllocPaise.toString()} paise) exceeds remaining advance (${payment.unallocatedPaise.toString()} paise).`,
        400
      );
    }

    if (payment.direction === 'RECEIPT') {
      const invIds = parsedAllocs.map((x) => x.salesInvoiceId!);
      const openMap = await getSalesInvoiceOpenBalances(tx, shopId, invIds);
      const invDocs = await tx.salesInvoice.findMany({
        where: { shopId, id: { in: invIds }, status: 'POSTED' },
        select: { id: true, customerId: true, invoiceNumber: true },
      });
      const docMap = new Map(invDocs.map((d) => [d.id, d]));
      for (const a of parsedAllocs) {
        const doc = docMap.get(a.salesInvoiceId!);
        const openPaise = openMap.get(a.salesInvoiceId!) ?? 0n;
        if (!doc || doc.customerId !== payment.partyId) {
          throw new PaymentError('Sales invoice not found for this customer.', 404);
        }
        if (a.amountPaise > openPaise) {
          throw new PaymentError(
            `Allocation exceeds open balance on invoice ${doc.invoiceNumber}.`,
            400
          );
        }
      }
    } else {
      const billIds = parsedAllocs.map((x) => x.purchaseBillId!);
      const openMap = await getPurchaseBillOpenBalances(tx, shopId, billIds);
      const billDocs = await tx.purchaseBill.findMany({
        where: { shopId, id: { in: billIds }, status: 'POSTED' },
        select: { id: true, supplierId: true, billNumber: true },
      });
      const docMap = new Map(billDocs.map((d) => [d.id, d]));
      for (const a of parsedAllocs) {
        const doc = docMap.get(a.purchaseBillId!);
        const openPaise = openMap.get(a.purchaseBillId!) ?? 0n;
        if (!doc || doc.supplierId !== payment.partyId) {
          throw new PaymentError('Purchase bill not found for this supplier.', 404);
        }
        if (a.amountPaise > openPaise) {
          throw new PaymentError(
            `Allocation exceeds open balance on bill ${doc.billNumber}.`,
            400
          );
        }
      }
    }

    for (const a of parsedAllocs) {
      await tx.paymentAllocation.create({
        data: {
          shopId,
          paymentId: payment.id,
          salesInvoiceId: a.salesInvoiceId,
          purchaseBillId: a.purchaseBillId,
          amountPaise: a.amountPaise,
        },
      });
    }

    const updatedPayment = await tx.partyPayment.update({
      where: { id: payment.id },
      data: { unallocatedPaise: payment.unallocatedPaise - totalAllocPaise },
    });

    await recordAuditLog({
      shopId,
      actorUserId,
      action: 'PAYMENT_ADVANCE_ALLOCATED',
      entityType: 'PartyPayment',
      entityId: payment.id,
      details: {
        voucherNumber: payment.voucherNumber,
        allocatedPaise: totalAllocPaise.toString(),
        remainingUnallocatedPaise: updatedPayment.unallocatedPaise.toString(),
        count: parsedAllocs.length,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      },
    }, tx);

    return {
      paymentId: payment.id,
      voucherNumber: payment.voucherNumber,
      allocatedPaise: totalAllocPaise.toString(),
      remainingUnallocatedPaise: updatedPayment.unallocatedPaise.toString(),
      idempotentReplay: false,
    };
  });
}

export async function reverseAdvanceAllocationForShop(params: {
  shopId: string;
  actorUserId: string;
  allocationId: string;
  reason: string;
}) {
  const { shopId, actorUserId, allocationId, reason } = params;
  return prisma.$transaction(async (tx) => {
    const alloc = await tx.paymentAllocation.findFirst({
      where: { id: allocationId, shopId },
      include: {
        payment: { select: { id: true, status: true, voucherNumber: true, unallocatedPaise: true } },
      },
    });
    if (!alloc) {
      throw new PaymentError('Payment allocation not found.', 404);
    }
    if (alloc.payment.status !== 'POSTED') {
      throw new PaymentError('Cannot reverse allocation on a non-POSTED payment.', 400);
    }

    await tx.paymentAllocation.delete({ where: { id: alloc.id } });
    const updatedPayment = await tx.partyPayment.update({
      where: { id: alloc.payment.id },
      data: { unallocatedPaise: alloc.payment.unallocatedPaise + alloc.amountPaise },
    });

    await recordAuditLog({
      shopId,
      actorUserId,
      action: 'PAYMENT_ADVANCE_ALLOCATION_REVERSED',
      entityType: 'PaymentAllocation',
      entityId: alloc.id,
      details: {
        paymentId: alloc.payment.id,
        voucherNumber: alloc.payment.voucherNumber,
        restoredPaise: alloc.amountPaise.toString(),
        remainingUnallocatedPaise: updatedPayment.unallocatedPaise.toString(),
        reason,
      },
    }, tx);

    return {
      allocationId: alloc.id,
      paymentId: alloc.payment.id,
      restoredPaise: alloc.amountPaise.toString(),
      remainingUnallocatedPaise: updatedPayment.unallocatedPaise.toString(),
    };
  });
}
