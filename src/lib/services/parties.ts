import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { recordAuditLog } from '@/lib/audit';
import {
  CANONICAL_COA_CODES,
  ensureAccountByCode,
  postBalancedJournal,
  resolveLegacyPartyCodeToCanonical,
} from '@/lib/accounting';
import { formatPartyBalance, rupeesToPaise } from '@/lib/format';
import { normalizeIndianMobile } from '@/lib/validation';

export class PartyError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function signedOpeningFromInput(
  amountInput: string | number,
  direction: 'NONE' | 'RECEIVABLE' | 'PAYABLE'
): bigint {
  const abs = rupeesToPaise(amountInput);
  if (abs === 0n || direction === 'NONE') return 0n;
  return direction === 'RECEIVABLE' ? abs : -abs;
}

export function assertBalancedPartyEntry(entry: {
  partyAccountCode: string;
  offsetAccountCode: string;
  partyDebitPaise: bigint;
  partyCreditPaise: bigint;
  offsetDebitPaise: bigint;
  offsetCreditPaise: bigint;
}) {
  if (
    entry.partyDebitPaise < 0n ||
    entry.partyCreditPaise < 0n ||
    entry.offsetDebitPaise < 0n ||
    entry.offsetCreditPaise < 0n
  ) {
    throw new PartyError('Ledger amounts cannot be negative.', 400);
  }
  const totalDebit = entry.partyDebitPaise + entry.offsetDebitPaise;
  const totalCredit = entry.partyCreditPaise + entry.offsetCreditPaise;
  if (totalDebit <= 0n || totalDebit !== totalCredit) {
    throw new PartyError(
      `Accounting integrity error: entry does not balance (DR=${totalDebit}, CR=${totalCredit}).`,
      500
    );
  }
  if (!entry.partyAccountCode || !entry.offsetAccountCode) {
    throw new PartyError('Ledger entry requires both party and offset account codes.', 500);
  }
}

async function findDuplicateParty(
  tx: Prisma.TransactionClient,
  params: {
    shopId: string;
    excludeId?: string;
    name: string;
    businessName?: string | null;
    mobile?: string | null;
    gstin?: string | null;
  }
) {
  const cleanGstin = params.gstin?.trim().toUpperCase() || null;
  if (cleanGstin) {
    const dupGstin = await tx.party.findFirst({
      where: {
        shopId: params.shopId,
        gstin: cleanGstin,
        ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
      },
      select: { id: true, name: true },
    });
    if (dupGstin) {
      throw new PartyError(
        `GSTIN "${cleanGstin}" is already registered with "${dupGstin.name}". Edit that contact instead of creating a duplicate.`,
        409
      );
    }
  }

  const cleanMobile = params.mobile ? normalizeIndianMobile(params.mobile) : null;
  if (cleanMobile) {
    const sameMobile = await tx.party.findMany({
      where: {
        shopId: params.shopId,
        mobile: cleanMobile,
        isActive: true,
        ...(params.excludeId ? { id: { not: params.excludeId } } : {}),
      },
      select: { id: true, name: true, businessName: true },
    });

    const normName = params.name.trim().toLowerCase();
    const normBiz = params.businessName?.trim().toLowerCase() || '';

    const match = sameMobile.find((p) => {
      const pName = p.name.trim().toLowerCase();
      const pBiz = p.businessName?.trim().toLowerCase() || '';
      return pName === normName || (Boolean(normBiz) && pBiz === normBiz);
    });

    if (match) {
      throw new PartyError(
        `A contact "${match.name}" with mobile ${cleanMobile} already exists in this shop.`,
        409
      );
    }
  }
}

function buildOpeningEntryValues(params: {
  partyType: string;
  signedAmountPaise: bigint;
  entryDate: Date;
  voucherNo: string;
  description: string;
}) {
  const abs = params.signedAmountPaise >= 0n ? params.signedAmountPaise : -params.signedAmountPaise;
  const isReceivable = params.signedAmountPaise > 0n;
  // Canonical CoA: Receivables = 1100 (AR), Payables = 2001 (AP), Opening Equity Offset = 3001.
  const partyAccountCode = isReceivable
    ? CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE
    : CANONICAL_COA_CODES.ACCOUNTS_PAYABLE;

  const values = {
    entryType: 'OPENING_BALANCE',
    voucherNo: params.voucherNo,
    entryDate: params.entryDate,
    description: params.description,
    partyAccountCode,
    offsetAccountCode: CANONICAL_COA_CODES.OWNERS_CAPITAL,
    partyDebitPaise: isReceivable ? abs : 0n,
    partyCreditPaise: isReceivable ? 0n : abs,
    offsetDebitPaise: isReceivable ? 0n : abs,
    offsetCreditPaise: isReceivable ? abs : 0n,
    isOpening: true,
    isReversed: false,
  };

  assertBalancedPartyEntry(values);
  return values;
}

async function postPartyEntryJournal(
  tx: Prisma.TransactionClient,
  params: {
    shopId: string;
    actorUserId: string;
    entryDate: Date;
    sourceType: 'OPENING_BALANCE' | 'REVERSAL';
    sourceId: string;
    description: string;
    partyAccountCode: string;
    offsetAccountCode: string;
    partyDebitPaise: bigint;
    partyCreditPaise: bigint;
    offsetDebitPaise: bigint;
    offsetCreditPaise: bigint;
  }
) {
  const partyCode = resolveLegacyPartyCodeToCanonical(params.partyAccountCode, 'PARTY');
  const offsetCode = resolveLegacyPartyCodeToCanonical(params.offsetAccountCode, 'OFFSET');
  const [partyAcc, offsetAcc] = await Promise.all([
    ensureAccountByCode(tx, params.shopId, partyCode),
    ensureAccountByCode(tx, params.shopId, offsetCode),
  ]);

  return postBalancedJournal(tx, {
    shopId: params.shopId,
    entryDate: params.entryDate,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    description: params.description,
    createdByUserId: params.actorUserId,
    lines: [
      {
        accountId: partyAcc.id,
        debitPaise: params.partyDebitPaise,
        creditPaise: params.partyCreditPaise,
        narration: params.description,
      },
      {
        accountId: offsetAcc.id,
        debitPaise: params.offsetDebitPaise,
        creditPaise: params.offsetCreditPaise,
        narration: params.description,
      },
    ],
  });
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

export async function listPartiesForShop(params: {
  shopId: string;
  search?: string;
  partyType?: string;
  balanceFilter?: string;
  includeLedgerSummary: boolean;
}) {
  const q = params.search?.trim() ?? '';
  const type = params.partyType?.trim() ?? 'ALL';

  const typeWhere: Prisma.PartyWhereInput =
    type === 'CUSTOMER'
      ? { partyType: { in: ['CUSTOMER', 'BOTH'] } }
      : type === 'SUPPLIER'
      ? { partyType: { in: ['SUPPLIER', 'BOTH'] } }
      : type === 'BOTH'
      ? { partyType: 'BOTH' }
      : {};

  const activeParties = await prisma.party.findMany({
    where: {
      shopId: params.shopId,
      isActive: true,
      ...typeWhere,
      ...(q
        ? {
            OR: [
              { name: { contains: q } },
              { businessName: { contains: q } },
              { mobile: { contains: q } },
              { gstin: { contains: q } },
            ],
          }
        : {}),
    },
    orderBy: [{ name: 'asc' }, { createdAt: 'desc' }],
  });

  let customerCount = 0;
  let supplierCount = 0;
  let totalReceivablePaise = 0n;
  let totalPayablePaise = 0n;

  const enriched = activeParties.map((p) => {
    if (p.partyType === 'CUSTOMER' || p.partyType === 'BOTH') customerCount += 1;
    if (p.partyType === 'SUPPLIER' || p.partyType === 'BOTH') supplierCount += 1;

    if (p.currentBalancePaise > 0n) totalReceivablePaise += p.currentBalancePaise;
    else if (p.currentBalancePaise < 0n) totalPayablePaise += -p.currentBalancePaise;

    const balMeta = formatPartyBalance(p.currentBalancePaise);
    return {
      id: p.id,
      shopId: p.shopId,
      partyType: p.partyType,
      name: p.name,
      businessName: p.businessName,
      mobile: p.mobile,
      email: p.email,
      address: p.address,
      state: p.state,
      gstin: p.gstin,
      creditLimitPaise: params.includeLedgerSummary ? p.creditLimitPaise.toString() : null,
      paymentTermsDays: p.paymentTermsDays,
      notes: p.notes,
      openingBalancePaise: params.includeLedgerSummary ? p.openingBalancePaise.toString() : null,
      openingBalanceDate: p.openingBalanceDate ? p.openingBalanceDate.toISOString().slice(0, 10) : null,
      currentBalancePaise: params.includeLedgerSummary ? p.currentBalancePaise.toString() : null,
      balanceDirection: params.includeLedgerSummary ? balMeta.direction : null,
    };
  });

  const bf = params.balanceFilter?.trim() ?? 'ALL';
  const filtered =
    bf !== 'ALL' && params.includeLedgerSummary
      ? enriched.filter((p) => p.balanceDirection === bf)
      : enriched;

  return {
    summary: {
      totalContacts: enriched.length,
      customerCount,
      supplierCount,
      totalReceivablePaise: params.includeLedgerSummary ? totalReceivablePaise.toString() : null,
      totalPayablePaise: params.includeLedgerSummary ? totalPayablePaise.toString() : null,
    },
    parties: filtered,
  };
}

export async function createPartyForShop(params: {
  shopId: string;
  actorUserId: string;
  partyType: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  name: string;
  businessName?: string;
  mobile?: string;
  email?: string;
  address?: string;
  state?: string;
  gstin?: string;
  creditLimit: string | number;
  paymentTermsDays: number;
  notes?: string;
  openingBalanceAmount: string | number;
  openingBalanceDirection: 'NONE' | 'RECEIVABLE' | 'PAYABLE';
  openingBalanceDate?: string;
}) {
  const creditLimitPaise = rupeesToPaise(params.creditLimit);
  const signedOpening = signedOpeningFromInput(
    params.openingBalanceAmount,
    params.openingBalanceDirection
  );
  const obDate = params.openingBalanceDate
    ? new Date(`${params.openingBalanceDate}T00:00:00.000Z`)
    : signedOpening !== 0n
    ? new Date()
    : null;

  return prisma.$transaction(async (tx) => {
    await findDuplicateParty(tx, {
      shopId: params.shopId,
      name: params.name,
      businessName: params.businessName,
      mobile: params.mobile,
      gstin: params.gstin,
    });

    const cleanMobile = params.mobile ? normalizeIndianMobile(params.mobile) : null;
    const cleanGstin = params.gstin?.trim().toUpperCase() || null;

    const party = await tx.party.create({
      data: {
        shopId: params.shopId,
        partyType: params.partyType,
        name: params.name.trim(),
        businessName: params.businessName?.trim() || null,
        mobile: cleanMobile || null,
        email: params.email?.trim().toLowerCase() || null,
        address: params.address?.trim() || null,
        state: params.state?.trim() || null,
        gstin: cleanGstin,
        creditLimitPaise,
        paymentTermsDays: params.paymentTermsDays,
        notes: params.notes?.trim() || null,
        openingBalancePaise: signedOpening,
        openingBalanceDate: obDate,
        currentBalancePaise: 0n,
      },
    });

    let currentBalancePaise = 0n;
    let openingVoucherNo: string | null = null;

    if (signedOpening !== 0n && obDate) {
      openingVoucherNo = `OB-${party.id.slice(-8).toUpperCase()}-1`;
      const entryValues = buildOpeningEntryValues({
        partyType: party.partyType,
        signedAmountPaise: signedOpening,
        entryDate: obDate,
        voucherNo: openingVoucherNo,
        description:
          signedOpening > 0n
            ? 'Opening Receivable Balance (DR 1100 / CR 3001)'
            : 'Opening Payable Balance (DR 3001 / CR 2001)',
      });

      const createdEntry = await tx.partyLedgerEntry.create({
        data: {
          shopId: params.shopId,
          partyId: party.id,
          createdByUserId: params.actorUserId,
          ...entryValues,
        },
      });

      const je = await postPartyEntryJournal(tx, {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        entryDate: obDate,
        sourceType: 'OPENING_BALANCE',
        sourceId: createdEntry.id,
        description: `${party.name}: ${entryValues.description}`,
        partyAccountCode: entryValues.partyAccountCode,
        offsetAccountCode: entryValues.offsetAccountCode,
        partyDebitPaise: entryValues.partyDebitPaise,
        partyCreditPaise: entryValues.partyCreditPaise,
        offsetDebitPaise: entryValues.offsetDebitPaise,
        offsetCreditPaise: entryValues.offsetCreditPaise,
      });

      await tx.partyLedgerEntry.update({
        where: { id: createdEntry.id },
        data: { journalEntryId: je.id },
      });

      currentBalancePaise = await recomputePartyBalance(tx, params.shopId, party.id);
    }

    await recordAuditLog(
      {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        action: 'PARTY_CREATED',
        entityType: 'Party',
        entityId: party.id,
        details: {
          partyType: party.partyType,
          name: party.name,
          businessName: party.businessName,
          gstin: party.gstin,
          openingBalancePaise: signedOpening.toString(),
          openingVoucherNo,
        },
      },
      tx
    );

    return { ...party, currentBalancePaise };
  });
}

export async function updatePartyForShop(params: {
  shopId: string;
  partyId: string;
  actorUserId: string;
  data: {
    partyType?: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
    name?: string;
    businessName?: string;
    mobile?: string;
    email?: string;
    address?: string;
    state?: string;
    gstin?: string;
    creditLimit?: string | number;
    paymentTermsDays?: number;
    notes?: string;
    openingBalanceAmount?: string | number;
    openingBalanceDirection?: 'NONE' | 'RECEIVABLE' | 'PAYABLE';
    openingBalanceDate?: string;
  };
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.party.findFirst({
      where: { id: params.partyId, shopId: params.shopId },
    });
    if (!existing) {
      throw new PartyError('Contact not found in this shop.', 404);
    }

    const nextName = params.data.name !== undefined ? params.data.name.trim() : existing.name;
    const nextBiz =
      params.data.businessName !== undefined
        ? params.data.businessName.trim() || null
        : existing.businessName;
    const nextMobile =
      params.data.mobile !== undefined
        ? normalizeIndianMobile(params.data.mobile) || null
        : existing.mobile;
    const nextGstin =
      params.data.gstin !== undefined
        ? params.data.gstin.trim().toUpperCase() || null
        : existing.gstin;
    const nextType = params.data.partyType ?? existing.partyType;

    await findDuplicateParty(tx, {
      shopId: params.shopId,
      excludeId: existing.id,
      name: nextName,
      businessName: nextBiz,
      mobile: nextMobile,
      gstin: nextGstin,
    });

    const existingDirection: 'NONE' | 'RECEIVABLE' | 'PAYABLE' =
      existing.openingBalancePaise > 0n
        ? 'RECEIVABLE'
        : existing.openingBalancePaise < 0n
        ? 'PAYABLE'
        : 'NONE';
    const existingAbsPaise =
      existing.openingBalancePaise < 0n
        ? -existing.openingBalancePaise
        : existing.openingBalancePaise;

    const hasOpeningChangeInput =
      params.data.openingBalanceAmount !== undefined ||
      params.data.openingBalanceDirection !== undefined;
    let nextSignedOpening = existing.openingBalancePaise;

    if (hasOpeningChangeInput) {
      const nextDirection = params.data.openingBalanceDirection ?? existingDirection;
      const nextAbsPaise =
        params.data.openingBalanceAmount !== undefined
          ? rupeesToPaise(params.data.openingBalanceAmount)
          : existingAbsPaise;

      if (nextAbsPaise > 0n && nextDirection === 'NONE') {
        throw new PartyError(
          'Select Receivable (To Receive) or Payable (To Pay) for a non-zero opening balance.',
          400
        );
      }

      nextSignedOpening =
        nextAbsPaise === 0n || nextDirection === 'NONE'
          ? 0n
          : nextDirection === 'RECEIVABLE'
          ? nextAbsPaise
          : -nextAbsPaise;
    }

    const obChanged = nextSignedOpening !== existing.openingBalancePaise;
    const nextObDate =
      params.data.openingBalanceDate !== undefined
        ? params.data.openingBalanceDate
          ? new Date(`${params.data.openingBalanceDate}T00:00:00.000Z`)
          : null
        : existing.openingBalanceDate ?? (nextSignedOpening !== 0n ? new Date() : null);

    if (obChanged) {
      const seqCount = await tx.partyLedgerEntry.count({
        where: { shopId: params.shopId, partyId: existing.id },
      });
      const activeOpening = await tx.partyLedgerEntry.findFirst({
        where: {
          shopId: params.shopId,
          partyId: existing.id,
          isOpening: true,
          isReversed: false,
        },
      });

      if (activeOpening) {
        await tx.partyLedgerEntry.update({
          where: { id: activeOpening.id },
          data: { isReversed: true },
        });

        const revValues = {
          entryType: 'OPENING_REVERSAL',
          voucherNo: `OBR-${existing.id.slice(-8).toUpperCase()}-${seqCount + 1}`,
          entryDate: nextObDate ?? new Date(),
          description: `Reversal of ${activeOpening.voucherNo} prior to opening balance update`,
          partyAccountCode: activeOpening.partyAccountCode,
          offsetAccountCode: activeOpening.offsetAccountCode,
          partyDebitPaise: activeOpening.partyCreditPaise,
          partyCreditPaise: activeOpening.partyDebitPaise,
          offsetDebitPaise: activeOpening.offsetCreditPaise,
          offsetCreditPaise: activeOpening.offsetDebitPaise,
          isOpening: false,
          isReversed: false,
          reversedEntryId: activeOpening.id,
        };
        assertBalancedPartyEntry(revValues);

        const revEntry = await tx.partyLedgerEntry.create({
          data: {
            shopId: params.shopId,
            partyId: existing.id,
            createdByUserId: params.actorUserId,
            ...revValues,
          },
        });

        const revJe = await postPartyEntryJournal(tx, {
          shopId: params.shopId,
          actorUserId: params.actorUserId,
          entryDate: revValues.entryDate,
          sourceType: 'REVERSAL',
          sourceId: revEntry.id,
          description: `${nextName}: ${revValues.description}`,
          partyAccountCode: revValues.partyAccountCode,
          offsetAccountCode: revValues.offsetAccountCode,
          partyDebitPaise: revValues.partyDebitPaise,
          partyCreditPaise: revValues.partyCreditPaise,
          offsetDebitPaise: revValues.offsetDebitPaise,
          offsetCreditPaise: revValues.offsetCreditPaise,
        });

        await tx.partyLedgerEntry.update({
          where: { id: revEntry.id },
          data: { journalEntryId: revJe.id },
        });
      }

      if (nextSignedOpening !== 0n) {
        const entryDate = nextObDate ?? new Date();
        const newObValues = buildOpeningEntryValues({
          partyType: nextType,
          signedAmountPaise: nextSignedOpening,
          entryDate,
          voucherNo: `OB-${existing.id.slice(-8).toUpperCase()}-${seqCount + 2}`,
          description:
            nextSignedOpening > 0n
              ? 'Opening Receivable Balance (DR 1100 / CR 3001)'
              : 'Opening Payable Balance (DR 3001 / CR 2001)',
        });

        const newObEntry = await tx.partyLedgerEntry.create({
          data: {
            shopId: params.shopId,
            partyId: existing.id,
            createdByUserId: params.actorUserId,
            ...newObValues,
          },
        });

        const newObJe = await postPartyEntryJournal(tx, {
          shopId: params.shopId,
          actorUserId: params.actorUserId,
          entryDate,
          sourceType: 'OPENING_BALANCE',
          sourceId: newObEntry.id,
          description: `${nextName}: ${newObValues.description}`,
          partyAccountCode: newObValues.partyAccountCode,
          offsetAccountCode: newObValues.offsetAccountCode,
          partyDebitPaise: newObValues.partyDebitPaise,
          partyCreditPaise: newObValues.partyCreditPaise,
          offsetDebitPaise: newObValues.offsetDebitPaise,
          offsetCreditPaise: newObValues.offsetCreditPaise,
        });

        await tx.partyLedgerEntry.update({
          where: { id: newObEntry.id },
          data: { journalEntryId: newObJe.id },
        });
      }

      const activeCount = await tx.partyLedgerEntry.count({
        where: { shopId: params.shopId, partyId: existing.id, isOpening: true, isReversed: false },
      });
      if (activeCount > 1) {
        throw new PartyError('Duplicate active opening balance entry detected.', 500);
      }
    }

    await tx.party.update({
      where: { id: existing.id },
      data: {
        partyType: nextType,
        name: nextName,
        businessName: nextBiz,
        mobile: nextMobile,
        email:
          params.data.email !== undefined
            ? params.data.email.trim().toLowerCase() || null
            : existing.email,
        address:
          params.data.address !== undefined
            ? params.data.address.trim() || null
            : existing.address,
        state:
          params.data.state !== undefined ? params.data.state.trim() || null : existing.state,
        gstin: nextGstin,
        ...(params.data.creditLimit !== undefined
          ? { creditLimitPaise: rupeesToPaise(params.data.creditLimit) }
          : {}),
        ...(params.data.paymentTermsDays !== undefined
          ? { paymentTermsDays: params.data.paymentTermsDays }
          : {}),
        ...(params.data.notes !== undefined
          ? { notes: params.data.notes.trim() || null }
          : {}),
        openingBalancePaise: nextSignedOpening,
        openingBalanceDate: nextObDate,
      },
    });

    const net = await recomputePartyBalance(tx, params.shopId, existing.id);
    const updated = await tx.party.findUniqueOrThrow({ where: { id: existing.id } });

    await recordAuditLog(
      {
        shopId: params.shopId,
        actorUserId: params.actorUserId,
        action: obChanged ? 'PARTY_OPENING_BALANCE_ADJUSTED' : 'PARTY_UPDATED',
        entityType: 'Party',
        entityId: updated.id,
        details: {
          name: updated.name,
          partyType: updated.partyType,
          openingBalancePaise: updated.openingBalancePaise.toString(),
          currentBalancePaise: net.toString(),
        },
      },
      tx
    );

    return updated;
  });
}

export async function getPartyLedgerForShop(params: { shopId: string; partyId: string }) {
  const party = await prisma.party.findFirst({
    where: { id: params.partyId, shopId: params.shopId },
  });
  if (!party) {
    throw new PartyError('Contact not found in this shop.', 404);
  }

  const rawEntries = await prisma.partyLedgerEntry.findMany({
    where: { shopId: params.shopId, partyId: party.id },
    orderBy: [{ entryDate: 'asc' }, { createdAt: 'asc' }],
  });

  let runningBalance = 0n;
  let totalVoucherDebit = 0n;
  let totalVoucherCredit = 0n;

  const entries = rawEntries.map((e) => {
    runningBalance += e.partyDebitPaise - e.partyCreditPaise;
    totalVoucherDebit += e.partyDebitPaise + e.offsetDebitPaise;
    totalVoucherCredit += e.partyCreditPaise + e.offsetCreditPaise;

    return {
      id: e.id,
      entryType: e.entryType,
      voucherNo: e.voucherNo,
      entryDate: e.entryDate.toISOString().slice(0, 10),
      description: e.description,
      partyAccountCode: e.partyAccountCode,
      offsetAccountCode: e.offsetAccountCode,
      partyDebitPaise: e.partyDebitPaise.toString(),
      partyCreditPaise: e.partyCreditPaise.toString(),
      offsetDebitPaise: e.offsetDebitPaise.toString(),
      offsetCreditPaise: e.offsetCreditPaise.toString(),
      runningBalancePaise: runningBalance.toString(),
      isReversed: e.isReversed,
    };
  });

  const balMeta = formatPartyBalance(runningBalance);

  return {
    party: {
      id: party.id,
      shopId: party.shopId,
      partyType: party.partyType,
      name: party.name,
      businessName: party.businessName,
      mobile: party.mobile,
      email: party.email,
      address: party.address,
      state: party.state,
      gstin: party.gstin,
      openingBalancePaise: party.openingBalancePaise.toString(),
      currentBalancePaise: runningBalance.toString(),
      balanceDirection: balMeta.direction,
    },
    accountingCheck: {
      totalVoucherDebitPaise: totalVoucherDebit.toString(),
      totalVoucherCreditPaise: totalVoucherCredit.toString(),
      isBalanced: totalVoucherDebit === totalVoucherCredit,
    },
    entries,
  };
}
