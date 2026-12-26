import { prisma } from '@/lib/prisma';
import { AuthError } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';
import { formatINR, formatQty, qtyToMilli, rupeesToPaise } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import { listProductsForShop } from '@/lib/services/products';
import { createPartyForShop, listPartiesForShop } from '@/lib/services/parties';
import { postSalesInvoiceForShop, listSalesForShop } from '@/lib/services/sales';
import { postPurchaseBillForShop } from '@/lib/services/purchases';
import { postExpenseForShop } from '@/lib/services/expenses';
import { postPartyPaymentForShop } from '@/lib/services/payments';
import { getFinancialReportsForShop } from '@/lib/services/reports';
import { computeGstBreakup, isInterStateSupply } from '@/lib/gst';
import { computeLineCostPaise } from '@/lib/inventory';
import {
  BUSINESS_AGENT_PROFILES,
  getRequiredPermissionForActionKind,
  type AssistantActionKind,
  type BusinessAgentId,
} from './agents';
import { detectIntent, getSingleModelConfig } from './intent';
import { normalizeToActiveLang, resolveVoiceLanguage } from './languages';

export class AssistantError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface AssistantReplyPayload {
  agentId: BusinessAgentId;
  agentName: string;
  intent: string;
  mode: 'ANSWER' | 'PREVIEW' | 'CLARIFY' | 'DENIED';
  language: string;
  bcp47: string;
  usedTier: string;
  modelMode: 'deterministic' | 'single_llm';
  answer: string;
  spokenSummary: string;
  groundedFacts: Array<{ label: string; value: string }>;
  missingFields: string[];
  requiresConfirmation: boolean;
  draft: {
    id: string;
    actionKind: AssistantActionKind;
    summary: string;
    expiresAt: string;
  } | null;
}

const DRAFT_TTL_MS = 30 * 60 * 1000;

function pickLangText(lang: 'en' | 'hi' | 'gu', texts: { en: string; hi: string; gu: string }) {
  return texts[lang];
}

async function findActiveProductsForQuery(shopId: string, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const all = await prisma.product.findMany({
    where: { shopId, isActive: true },
    orderBy: { name: 'asc' },
    take: 500,
  });
  const exact = all.filter(
    (p) =>
      p.name.toLowerCase() === q ||
      p.sku.toLowerCase() === q ||
      (p.barcode && p.barcode.toLowerCase() === q)
  );
  if (exact.length > 0) return exact.slice(0, 5);
  return all
    .filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
    )
    .slice(0, 5);
}

function makeDeniedReply(params: {
  agentId: BusinessAgentId;
  intent: string;
  lang: 'en' | 'hi' | 'gu';
  role: string;
  permission: string;
  actionDesc: string;
}): AssistantReplyPayload {
  const profile = BUSINESS_AGENT_PROFILES[params.agentId];
  const langMeta = resolveVoiceLanguage(params.lang);
  const answer = pickLangText(params.lang, {
    en: `Your role (${params.role}) does not have permission to ${params.actionDesc} (${params.permission}).`,
    hi: `Aapke role (${params.role}) ko ${params.actionDesc} ki permission nahi hai (${params.permission}).`,
    gu: `Tamara role (${params.role}) ne ${params.actionDesc} ni manzuri nathi (${params.permission}).`,
  });
  return {
    agentId: params.agentId,
    agentName: profile.name,
    intent: params.intent,
    mode: 'DENIED',
    language: langMeta.code,
    bcp47: langMeta.bcp47,
    usedTier: 'TIER_A_DETERMINISTIC',
    modelMode: getSingleModelConfig().mode,
    answer,
    spokenSummary: answer,
    groundedFacts: [],
    missingFields: [],
    requiresConfirmation: false,
    draft: null,
  };
}

async function createPendingDraft(params: {
  shopId: string;
  userId: string;
  agentId: BusinessAgentId;
  intent: string;
  actionKind: AssistantActionKind;
  language: string;
  sourceMessage: string;
  summaryText: string;
  payload: Record<string, unknown>;
}) {
  const expiresAt = new Date(Date.now() + DRAFT_TTL_MS);
  const idempotencyKey = `asst-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const draft = await prisma.assistantDraft.create({
    data: {
      shopId: params.shopId,
      createdByUserId: params.userId,
      agentId: params.agentId,
      intent: params.intent,
      actionKind: params.actionKind,
      language: params.language,
      sourceMessage: params.sourceMessage,
      summaryText: params.summaryText,
      payloadJson: JSON.stringify(params.payload),
      status: 'PENDING',
      idempotencyKey,
      expiresAt,
    },
  });

  await recordAuditLog({
    shopId: params.shopId,
    actorUserId: params.userId,
    action: 'AI_DRAFT_CREATED',
    entityType: 'AssistantDraft',
    entityId: draft.id,
    details: { agentId: params.agentId, actionKind: params.actionKind, summary: params.summaryText },
  });

  return draft;
}

/**
 * Process a voice or text business command strictly through:
 * BIZ-01 Intent Detection -> Per-intent RBAC -> Deterministic DB Service / Draft Preview -> BIZ-07 Formatter.
 *
 * Guarantees:
 * - Zero fabricated financial numbers
 * - Zero LLM arithmetic
 * - Zero DB mutations without explicit confirmAssistantDraft() call
 */
export async function handleAssistantQuery(params: {
  shopId: string;
  userId: string;
  role: string;
  message: string;
  language?: string;
}): Promise<AssistantReplyPayload> {
  const shop = await prisma.shop.findUniqueOrThrow({
    where: { id: params.shopId },
    select: { id: true, name: true, state: true, gstin: true, gstRegistrationType: true, language: true },
  });
  const activeLang = normalizeToActiveLang(params.language ?? shop.language);
  const langMeta = resolveVoiceLanguage(activeLang);
  const modelConfig = getSingleModelConfig();
  const parsed = detectIntent(params.message, activeLang);
  const profile = BUSINESS_AGENT_PROFILES[parsed.agentId];

  const base = {
    agentId: parsed.agentId,
    agentName: profile.name,
    intent: parsed.intent,
    language: langMeta.code,
    bcp47: langMeta.bcp47,
    usedTier: parsed.usedTier,
    modelMode: modelConfig.mode,
  };

  // --- BIZ-02: SALES (Create Sale Draft) ---
  if (parsed.intent === 'CREATE_SALE') {
    if (!hasPermission(params.role, 'AI_SALE_CONFIRM')) {
      return makeDeniedReply({
        agentId: 'BIZ-02',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'AI_SALE_CONFIRM',
        actionDesc: 'create sales invoices',
      });
    }

    const missing: string[] = [];
    if (!parsed.slots.quantity) missing.push('quantity');
    if (!parsed.slots.productQuery) missing.push('product name');
    if (missing.length > 0) {
      const msg = pickLangText(activeLang, {
        en: `Please specify the missing sale details: ${missing.join(', ')}. Example: "Sell 10 packet Maggi cash".`,
        hi: `Sale ke liye ye jankari bataiye: ${missing.join(', ')}. Udaharan: "Aaj 10 packet Maggi bechi".`,
        gu: `Vechan mate aa mahiti aapo: ${missing.join(', ')}. Udaharan: "Aaje 10 packet Maggi vechi".`,
      });
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: missing, requiresConfirmation: false, draft: null };
    }

    const matches = await findActiveProductsForQuery(params.shopId, parsed.slots.productQuery!);
    if (matches.length === 0) {
      const msg = `No active product matched "${parsed.slots.productQuery}". Please check the product name in your catalogue.`;
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: ['valid product'], requiresConfirmation: false, draft: null };
    }
    if (matches.length > 1) {
      const names = matches.map((m) => m.name).join(', ');
      const msg = `Multiple products matched "${parsed.slots.productQuery}": ${names}. Please specify the exact product name.`;
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: ['exact product'], requiresConfirmation: false, draft: null };
    }

    const prod = matches[0];
    const qtyMilli = qtyToMilli(parsed.slots.quantity!);
    if (qtyMilli > prod.currentStockMilli) {
      const msg = `Insufficient stock for ${prod.name}. Available: ${formatQty(prod.currentStockMilli, prod.unit)}, requested: ${formatQty(qtyMilli, prod.unit)}.`;
      return {
        ...base,
        mode: 'CLARIFY',
        answer: msg,
        spokenSummary: msg,
        groundedFacts: [
          { label: 'Available Stock', value: formatQty(prod.currentStockMilli, prod.unit) },
          { label: 'Requested Qty', value: formatQty(qtyMilli, prod.unit) },
        ],
        missingFields: ['available stock'],
        requiresConfirmation: false,
        draft: null,
      };
    }

    let customerId: string | null = null;
    let customerName = 'Walk-in Customer';
    let placeOfSupply = shop.state;
    let customerGstin: string | null = null;
    if (parsed.slots.partyName) {
      const cust = await prisma.party.findFirst({
        where: {
          shopId: params.shopId,
          isActive: true,
          partyType: { in: ['CUSTOMER', 'BOTH'] },
          name: { contains: parsed.slots.partyName },
        },
      });
      if (cust) {
        customerId = cust.id;
        customerName = cust.name;
        customerGstin = cust.gstin;
        if (cust.state) placeOfSupply = cust.state;
      }
    }

    const pm: 'CASH' | 'UPI' | 'CREDIT' =
      parsed.slots.paymentMethod === 'CREDIT' && customerId
        ? 'CREDIT'
        : parsed.slots.paymentMethod === 'UPI'
        ? 'UPI'
        : 'CASH';

    const basePaise = computeLineCostPaise(qtyMilli, prod.sellingPricePaise);
    const gst = computeGstBreakup({
      baseAmountPaise: basePaise,
      gstRatePercent: prod.gstRatePercent,
      isTaxInclusive: prod.taxInclusive,
      isInterState: isInterStateSupply(shop.state, placeOfSupply, { shopGstin: shop.gstin, partyGstin: customerGstin }),
      gstEnabled: shop.gstRegistrationType === 'REGULAR',
    });

    const summary = `Sale: ${formatQty(qtyMilli, prod.unit)} × ${prod.name} = ${formatINR(gst.lineTotalPaise)} (${pm}, ${customerName})`;
    const draft = await createPendingDraft({
      shopId: params.shopId,
      userId: params.userId,
      agentId: 'BIZ-02',
      intent: parsed.intent,
      actionKind: 'CREATE_SALE',
      language: activeLang,
      sourceMessage: params.message,
      summaryText: summary,
      payload: {
        customerId,
        customerName,
        isTaxInclusive: prod.taxInclusive,
        paymentMethod: pm,
        items: [{ productId: prod.id, quantity: parsed.slots.quantity }],
      },
    });

    const answer = pickLangText(activeLang, {
      en: `Draft ready: ${summary}. Nothing is posted yet — please confirm below to save.`,
      hi: `Draft taiyar hai: ${summary}. Abhi entry post nahi hui hai — kripya niche "Confirm & Post" dabaiye.`,
      gu: `Draft taiyar che: ${summary}. Haju entry post nathi thai — krupaya niche "Confirm & Post" dabavo.`,
    });
    return {
      ...base,
      mode: 'PREVIEW',
      answer,
      spokenSummary: `${formatQty(qtyMilli, prod.unit)} ${prod.name}, total ${formatINR(gst.lineTotalPaise)}. Please confirm.`,
      groundedFacts: [
        { label: 'Item', value: prod.name },
        { label: 'Qty', value: formatQty(qtyMilli, prod.unit) },
        { label: 'Taxable', value: formatINR(gst.taxablePaise) },
        { label: 'GST', value: formatINR(gst.totalGstPaise) },
        { label: 'Grand Total', value: formatINR(gst.lineTotalPaise) },
        { label: 'Stock Left Now', value: formatQty(prod.currentStockMilli, prod.unit) },
      ],
      missingFields: [],
      requiresConfirmation: true,
      draft: { id: draft.id, actionKind: 'CREATE_SALE', summary, expiresAt: draft.expiresAt.toISOString() },
    };
  }

  // --- BIZ-03: PURCHASE (Draft or Clarify Missing Product/Cost/Invoice No) ---
  if (parsed.intent === 'CREATE_PURCHASE') {
    if (!hasPermission(params.role, 'AI_PURCHASE_CONFIRM')) {
      return makeDeniedReply({
        agentId: 'BIZ-03',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'AI_PURCHASE_CONFIRM',
        actionDesc: 'record purchases',
      });
    }

    const missing: string[] = [];
    if (!parsed.slots.quantity) missing.push('quantity');
    if (!parsed.slots.productQuery) missing.push('product name');
    if (!parsed.slots.unitPrice) missing.push('unit purchase price (ex-GST)');
    if (!parsed.slots.supplierInvoiceNo) missing.push('supplier invoice number');

    if (missing.length > 0) {
      const msg = pickLangText(activeLang, {
        en: `I understood a purchase${parsed.slots.partyName ? ` from ${parsed.slots.partyName}` : ''}${parsed.slots.quantity ? ` for ${parsed.slots.quantity}${parsed.slots.unit ? ' ' + parsed.slots.unit : ''}` : ''}. Please provide: ${missing.join(', ')}.`,
        hi: `Purchase samajh aa gaya${parsed.slots.partyName ? ` (${parsed.slots.partyName} se)` : ''}. Kripya ye details dijiye: ${missing.join(', ')}.`,
        gu: `Kharidi samjai gai${parsed.slots.partyName ? ` (${parsed.slots.partyName} pase thi)` : ''}. Krupaya aa mahiti aapo: ${missing.join(', ')}.`,
      });
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: missing, requiresConfirmation: false, draft: null };
    }

    const prod = await prisma.product.findFirst({
      where: { shopId: params.shopId, isActive: true, name: { contains: parsed.slots.productQuery } },
    });
    if (!prod) {
      const msg = `No active product matched "${parsed.slots.productQuery}". Add it to your catalogue first or check the spelling.`;
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: ['valid product'], requiresConfirmation: false, draft: null };
    }

    let supplierId: string | null = null;
    let supplierName = parsed.slots.partyName || 'General Supplier';
    let placeOfSupply = shop.state;
    let supplierGstin: string | null = null;
    if (parsed.slots.partyName) {
      const sup = await prisma.party.findFirst({
        where: {
          shopId: params.shopId,
          isActive: true,
          partyType: { in: ['SUPPLIER', 'BOTH'] },
          name: { contains: parsed.slots.partyName },
        },
      });
      if (!sup && parsed.slots.paymentMethod === 'CREDIT') {
        const msg = `Supplier "${parsed.slots.partyName}" was not found. Please add the supplier first or specify cash/bank payment.`;
        return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: ['valid supplier'], requiresConfirmation: false, draft: null };
      }
      if (sup) {
        supplierId = sup.id;
        supplierName = sup.name;
        supplierGstin = sup.gstin;
        if (sup.state) placeOfSupply = sup.state;
      }
    }

    const qtyMilli = qtyToMilli(parsed.slots.quantity!);
    const unitCostPaise = rupeesToPaise(parsed.slots.unitPrice!);
    const taxable = computeLineCostPaise(qtyMilli, unitCostPaise);
    const gst = computeGstBreakup({
      baseAmountPaise: taxable,
      gstRatePercent: prod.gstRatePercent,
      isTaxInclusive: false,
      isInterState: isInterStateSupply(shop.state, placeOfSupply, { shopGstin: shop.gstin, partyGstin: supplierGstin }),
      gstEnabled: prod.gstRatePercent > 0,
    });
    const pm: 'CASH' | 'BANK' | 'CREDIT' =
      parsed.slots.paymentMethod === 'CASH'
        ? 'CASH'
        : parsed.slots.paymentMethod === 'BANK' || parsed.slots.paymentMethod === 'UPI'
        ? 'BANK'
        : 'CREDIT';

    const summary = `Purchase: ${formatQty(qtyMilli, prod.unit)} × ${prod.name} from ${supplierName} (Inv ${parsed.slots.supplierInvoiceNo}) = ${formatINR(gst.lineTotalPaise)} (${pm})`;
    const draft = await createPendingDraft({
      shopId: params.shopId,
      userId: params.userId,
      agentId: 'BIZ-03',
      intent: parsed.intent,
      actionKind: 'CREATE_PURCHASE',
      language: activeLang,
      sourceMessage: params.message,
      summaryText: summary,
      payload: {
        supplierId,
        supplierName,
        supplierInvoiceNo: parsed.slots.supplierInvoiceNo,
        paymentMethod: pm,
        items: [
          {
            productId: prod.id,
            quantity: parsed.slots.quantity,
            unitCostExGst: parsed.slots.unitPrice,
          },
        ],
      },
    });

    const answer = `Draft ready: ${summary}. Nothing is posted yet — please confirm below.`;
    return {
      ...base,
      mode: 'PREVIEW',
      answer,
      spokenSummary: `Purchase draft for ${formatQty(qtyMilli, prod.unit)} ${prod.name}, total ${formatINR(gst.lineTotalPaise)}. Please confirm.`,
      groundedFacts: [
        { label: 'Supplier', value: supplierName },
        { label: 'Invoice No', value: parsed.slots.supplierInvoiceNo! },
        { label: 'Taxable', value: formatINR(gst.taxablePaise) },
        { label: 'GST', value: formatINR(gst.totalGstPaise) },
        { label: 'Grand Total', value: formatINR(gst.lineTotalPaise) },
      ],
      missingFields: [],
      requiresConfirmation: true,
      draft: { id: draft.id, actionKind: 'CREATE_PURCHASE', summary, expiresAt: draft.expiresAt.toISOString() },
    };
  }

  // --- BIZ-08: EXPENSE ---
  if (parsed.intent === 'CREATE_EXPENSE') {
    if (!hasPermission(params.role, 'AI_EXPENSE_CONFIRM')) {
      return makeDeniedReply({
        agentId: 'BIZ-08',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'AI_EXPENSE_CONFIRM',
        actionDesc: 'record expenses',
      });
    }

    const missing: string[] = [];
    if (!parsed.slots.amount) missing.push('amount');
    if (!parsed.slots.category) missing.push('expense category');
    if (missing.length > 0) {
      const msg = `Please specify the missing expense details: ${missing.join(', ')}. Example: "Aaj ₹500 electricity bill pay kiya".`;
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: missing, requiresConfirmation: false, draft: null };
    }

    const amountPaise = rupeesToPaise(parsed.slots.amount!);
    const isLoan = parsed.slots.category === 'Loan Principal Repayment';
    const classification = isLoan
      ? 'LOAN_PRINCIPAL'
      : parsed.slots.category === 'Bank Charges'
      ? 'FINANCE_COST'
      : 'OPERATING_EXPENSE';
    const pm: 'CASH' | 'BANK' = parsed.slots.paymentMethod === 'BANK' ? 'BANK' : 'CASH';
    const summary = `${isLoan ? 'Loan Principal Repayment' : 'Expense'}: ${parsed.slots.category} — ${formatINR(amountPaise)} (${pm})`;

    const draft = await createPendingDraft({
      shopId: params.shopId,
      userId: params.userId,
      agentId: 'BIZ-08',
      intent: parsed.intent,
      actionKind: 'CREATE_EXPENSE',
      language: activeLang,
      sourceMessage: params.message,
      summaryText: summary,
      payload: {
        classification,
        category: parsed.slots.category,
        amount: parsed.slots.amount,
        gstAmount: '0',
        paymentMethod: pm,
        description: params.message.trim(),
      },
    });

    const answer = pickLangText(activeLang, {
      en: `Draft ready: ${summary}. Nothing is posted yet — please confirm below.`,
      hi: `Draft taiyar hai: ${summary}. Abhi kharcha post nahi hua hai — kripya confirm kijiye.`,
      gu: `Draft taiyar che: ${summary}. Haju kharch post nathi thayo — krupaya confirm karo.`,
    });
    return {
      ...base,
      mode: 'PREVIEW',
      answer,
      spokenSummary: `${parsed.slots.category} ${formatINR(amountPaise)} via ${pm}. Please confirm.`,
      groundedFacts: [
        { label: 'Category', value: parsed.slots.category! },
        { label: 'Classification', value: classification },
        { label: 'Amount', value: formatINR(amountPaise) },
        { label: 'Payment', value: pm },
      ],
      missingFields: [],
      requiresConfirmation: true,
      draft: { id: draft.id, actionKind: 'CREATE_EXPENSE', summary, expiresAt: draft.expiresAt.toISOString() },
    };
  }

  // --- BIZ-10: PAYMENT (Customer Receipt / Supplier Payment) ---
  if (parsed.intent === 'CREATE_PAYMENT_RECEIPT' || parsed.intent === 'CREATE_PAYMENT_PAID') {
    if (!hasPermission(params.role, 'AI_EXPENSE_CONFIRM')) {
      return makeDeniedReply({
        agentId: 'BIZ-10',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'AI_EXPENSE_CONFIRM',
        actionDesc: 'record receipts or payments',
      });
    }

    const direction = parsed.intent === 'CREATE_PAYMENT_RECEIPT' ? 'RECEIPT' : 'PAYMENT';
    const missing: string[] = [];
    if (!parsed.slots.partyName) missing.push(direction === 'RECEIPT' ? 'customer name' : 'supplier name');
    if (!parsed.slots.amount) missing.push('amount');
    if (missing.length > 0) {
      const msg = `Please specify: ${missing.join(', ')}. Example: "Amit se ₹2,000 payment receive hua".`;
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: missing, requiresConfirmation: false, draft: null };
    }

    const party = await prisma.party.findFirst({
      where: {
        shopId: params.shopId,
        isActive: true,
        partyType: direction === 'RECEIPT' ? { in: ['CUSTOMER', 'BOTH'] } : { in: ['SUPPLIER', 'BOTH'] },
        name: { contains: parsed.slots.partyName },
      },
    });
    if (!party) {
      const msg = `No active ${direction === 'RECEIPT' ? 'customer' : 'supplier'} matched "${parsed.slots.partyName}". Please add the contact first.`;
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: ['valid contact'], requiresConfirmation: false, draft: null };
    }

    const amtPaise = rupeesToPaise(parsed.slots.amount!);
    const pm: 'CASH' | 'BANK' = parsed.slots.paymentMethod === 'CASH' ? 'CASH' : 'BANK';
    const summary = `${direction === 'RECEIPT' ? 'Customer Receipt' : 'Supplier Payment'}: ${party.name} — ${formatINR(amtPaise)} (${pm})`;
    const draft = await createPendingDraft({
      shopId: params.shopId,
      userId: params.userId,
      agentId: 'BIZ-10',
      intent: parsed.intent,
      actionKind: 'CREATE_PAYMENT',
      language: activeLang,
      sourceMessage: params.message,
      summaryText: summary,
      payload: {
        partyId: party.id,
        partyName: party.name,
        direction,
        paymentMethod: pm,
        amount: parsed.slots.amount,
        notes: params.message.trim(),
      },
    });

    const answer = pickLangText(activeLang, {
      en: `Draft ready: ${summary}. Nothing is posted yet — please confirm below.`,
      hi: `Draft taiyar hai: ${summary}. Abhi payment entry post nahi hui — kripya confirm kijiye.`,
      gu: `Draft taiyar che: ${summary}. Haju payment entry post nathi thai — krupaya confirm karo.`,
    });
    return {
      ...base,
      mode: 'PREVIEW',
      answer,
      spokenSummary: `${direction === 'RECEIPT' ? 'Received' : 'Paid'} ${formatINR(amtPaise)} ${party.name}. Please confirm.`,
      groundedFacts: [
        { label: direction === 'RECEIPT' ? 'Customer' : 'Supplier', value: party.name },
        { label: 'Amount', value: formatINR(amtPaise) },
        { label: 'Method', value: pm },
        { label: 'Current Balance', value: formatINR(party.currentBalancePaise) },
      ],
      missingFields: [],
      requiresConfirmation: true,
      draft: { id: draft.id, actionKind: 'CREATE_PAYMENT', summary, expiresAt: draft.expiresAt.toISOString() },
    };
  }

  // --- BIZ-09: CREATE CUSTOMER / SUPPLIER ---
  if (parsed.intent === 'CREATE_CUSTOMER' || parsed.intent === 'CREATE_SUPPLIER') {
    if (!hasPermission(params.role, 'PARTY_MANAGE')) {
      return makeDeniedReply({
        agentId: 'BIZ-09',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'PARTY_MANAGE',
        actionDesc: 'add customers or suppliers',
      });
    }
    const partyType = parsed.intent === 'CREATE_CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER';
    const actionKind: AssistantActionKind =
      partyType === 'CUSTOMER' ? 'CREATE_CUSTOMER' : 'CREATE_SUPPLIER';
    const summary = `Add ${partyType}: ${parsed.slots.partyName}${parsed.slots.mobile ? ` (${parsed.slots.mobile})` : ''}`;
    const draft = await createPendingDraft({
      shopId: params.shopId,
      userId: params.userId,
      agentId: 'BIZ-09',
      intent: parsed.intent,
      actionKind,
      language: activeLang,
      sourceMessage: params.message,
      summaryText: summary,
      payload: {
        partyType,
        name: parsed.slots.partyName,
        mobile: parsed.slots.mobile ?? '',
      },
    });
    const answer = `Draft ready: ${summary}. Click "Confirm & Post" to save.`;
    return {
      ...base,
      mode: 'PREVIEW',
      answer,
      spokenSummary: `${summary}. Please confirm.`,
      groundedFacts: [{ label: 'Type', value: partyType }, { label: 'Name', value: parsed.slots.partyName! }],
      missingFields: [],
      requiresConfirmation: true,
      draft: { id: draft.id, actionKind, summary, expiresAt: draft.expiresAt.toISOString() },
    };
  }

  // --- BIZ-04: INVENTORY QUERIES ---
  if (parsed.intent === 'QUERY_LOW_STOCK') {
    const res = await listProductsForShop({ shopId: params.shopId, includeCost: false });
    const outItems = res.products.filter((p) => p.alertStatus === 'OUT_OF_STOCK');
    const lowItems = res.products.filter((p) => p.alertStatus === 'LOW_STOCK');
    const listText =
      outItems.length > 0
        ? outItems.slice(0, 8).map((p) => p.name).join(', ')
        : pickLangText(activeLang, {
            en: 'None — no active products are out of stock.',
            hi: 'Koi bhi product out of stock nahi hai.',
            gu: 'Koi product out of stock nathi.',
          });
    const answer = pickLangText(activeLang, {
      en: `Out of stock (${outItems.length}): ${listText}. Low stock: ${lowItems.length} item(s).`,
      hi: `Out of stock (${outItems.length}): ${listText}. Low stock items: ${lowItems.length}.`,
      gu: `Out of stock (${outItems.length}): ${listText}. Low stock items: ${lowItems.length}.`,
    });
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: answer,
      groundedFacts: [
        { label: 'Total SKUs', value: String(res.summary.totalProducts) },
        { label: 'Out of Stock', value: String(outItems.length) },
        { label: 'Low Stock', value: String(lowItems.length) },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  if (parsed.intent === 'QUERY_STOCK_VALUATION') {
    if (!hasPermission(params.role, 'PRODUCT_COST_READ')) {
      return makeDeniedReply({
        agentId: 'BIZ-04',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'PRODUCT_COST_READ',
        actionDesc: 'view stock valuation or cost',
      });
    }
    const report = await getFinancialReportsForShop({ shopId: params.shopId, period: 'monthly' });
    const answer = `Current inventory valuation (${report.inventoryValuation.costingMethod}) is ${formatINR(BigInt(report.inventoryValuation.glValuePaise))} across ${report.inventoryValuation.skuCount} SKU(s).`;
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: answer,
      groundedFacts: [
        { label: 'Inventory Value', value: formatINR(BigInt(report.inventoryValuation.glValuePaise)) },
        { label: 'Policy', value: report.inventoryValuation.costingMethod },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  if (parsed.intent === 'QUERY_STOCK_ITEM') {
    if (!parsed.slots.productQuery) {
      const res = await listProductsForShop({ shopId: params.shopId, includeCost: false });
      const answer = `You have ${res.summary.totalProducts} active SKU(s) (${res.summary.lowStockCount} low stock, ${res.summary.outOfStockCount} out of stock). Mention a product name for exact quantity.`;
      return {
        ...base,
        mode: 'ANSWER',
        answer,
        spokenSummary: answer,
        groundedFacts: [
          { label: 'Active SKUs', value: String(res.summary.totalProducts) },
          { label: 'Out of Stock', value: String(res.summary.outOfStockCount) },
        ],
        missingFields: [],
        requiresConfirmation: false,
        draft: null,
      };
    }

    const found = await prisma.product.findMany({
      where: { shopId: params.shopId, isActive: true, name: { contains: parsed.slots.productQuery } },
      take: 3,
    });
    if (found.length === 0) {
      const msg = `No active product matched "${parsed.slots.productQuery}".`;
      return { ...base, mode: 'CLARIFY', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: ['product name'], requiresConfirmation: false, draft: null };
    }
    const p = found[0];
    const qtyStr = formatQty(p.currentStockMilli, p.unit);
    const answer = pickLangText(activeLang, {
      en: `${p.name} has ${qtyStr} in stock.`,
      hi: `${p.name} ka ${qtyStr} stock bacha hai.`,
      gu: `${p.name} no ${qtyStr} stock baki che.`,
    });
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: answer,
      groundedFacts: [
        { label: p.name, value: qtyStr },
        { label: 'Reorder Min', value: formatQty(p.minStockMilli, p.unit) },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  // --- BIZ-06: REPORTING (Gross Profit & Net Profit) ---
  if (parsed.intent === 'QUERY_PROFIT') {
    if (!hasPermission(params.role, 'REPORTS_PROFIT_READ')) {
      return makeDeniedReply({
        agentId: 'BIZ-06',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'REPORTS_PROFIT_READ',
        actionDesc: 'view gross profit, net profit, or P&L reports',
      });
    }
    const report = await getFinancialReportsForShop({
      shopId: params.shopId,
      period: parsed.slots.period ?? 'daily',
    });
    const gp = formatINR(BigInt(report.profitAndLoss.grossProfitPaise));
    const np = formatINR(BigInt(report.profitAndLoss.netProfitPaise));
    const ns = formatINR(BigInt(report.profitAndLoss.netSalesPaise));
    const answer = pickLangText(activeLang, {
      en: `${report.range.label} verified P&L — Net Sales (excl. GST): ${ns}, Gross Profit: ${gp}, Net Profit: ${np}.`,
      hi: `${report.range.label} ka verified report — Net Sales: ${ns}, Gross Profit: ${gp}, Net Profit: ${np}.`,
      gu: `${report.range.label} no verified report — Net Sales: ${ns}, Gross Profit: ${gp}, Net Profit: ${np}.`,
    });
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: answer,
      groundedFacts: [
        { label: 'Net Sales (Ex-GST)', value: ns },
        { label: 'Gross Profit', value: gp },
        { label: 'Net Profit', value: np },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  // --- BIZ-05: ACCOUNTING & GST ---
  if (parsed.intent === 'QUERY_ACCOUNTING_GST') {
    if (!hasPermission(params.role, 'REPORTS_PROFIT_READ')) {
      return makeDeniedReply({
        agentId: 'BIZ-05',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'REPORTS_PROFIT_READ',
        actionDesc: 'view GST or accounting balances',
      });
    }
    const report = await getFinancialReportsForShop({ shopId: params.shopId, period: parsed.slots.period ?? 'monthly' });
    const outG = formatINR(BigInt(report.gstSummary.cumulativeOutputGstPaise));
    const inG = formatINR(BigInt(report.gstSummary.cumulativeInputGstPaise));
    const netG = formatINR(BigInt(report.gstSummary.cumulativeNetGstPayablePaise));
    const cash = formatINR(BigInt(report.balances.cashBalancePaise));
    const bank = formatINR(BigInt(report.balances.bankBalancePaise));
    const answer = `Verified books (verify with your CA before statutory filing): Output GST ${outG}, Input GST Credit ${inG}, Net GST Payable ${netG}. Cash ${cash}, Bank ${bank}. Trial Balance: ${report.trialBalance.isBalanced ? 'Balanced' : 'Unbalanced'}.`;
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: `Net GST payable ${netG}. Cash ${cash}, Bank ${bank}.`,
      groundedFacts: [
        { label: 'Output GST (2100)', value: outG },
        { label: 'Input GST (1300)', value: inG },
        { label: 'Net GST Payable', value: netG },
        { label: 'Cash (1001)', value: cash },
        { label: 'Bank (1010)', value: bank },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  // --- BIZ-09: PARTY RECEIVABLES / PAYABLES ---
  if (parsed.intent === 'QUERY_PARTY_BALANCE') {
    if (!hasPermission(params.role, 'PARTY_LEDGER_READ')) {
      return makeDeniedReply({
        agentId: 'BIZ-09',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'PARTY_LEDGER_READ',
        actionDesc: 'view customer or supplier balances',
      });
    }
    const parties = await listPartiesForShop({ shopId: params.shopId, includeLedgerSummary: true });
    const rec = formatINR(BigInt(parties.summary.totalReceivablePaise ?? '0'));
    const pay = formatINR(BigInt(parties.summary.totalPayablePaise ?? '0'));
    const answer = `Customer receivables (to receive): ${rec}. Supplier payables (to pay): ${pay}.`;
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: answer,
      groundedFacts: [
        { label: 'To Receive (AR 1100)', value: rec },
        { label: 'To Pay (AP 2001)', value: pay },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  // --- BIZ-11: INVOICE LOOKUP ---
  if (parsed.intent === 'QUERY_INVOICE') {
    if (!hasPermission(params.role, 'AI_SALE_CONFIRM') && !hasPermission(params.role, 'REPORTS_PROFIT_READ')) {
      return makeDeniedReply({
        agentId: 'BIZ-11',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'AI_SALE_CONFIRM',
        actionDesc: 'view invoices',
      });
    }
    const canProfit = hasPermission(params.role, 'REPORTS_PROFIT_READ');
    const list = await listSalesForShop({
      shopId: params.shopId,
      search: parsed.slots.invoiceNumber,
      includeCostAndProfit: canProfit,
    });
    const inv = list.invoices[0];
    if (!inv) {
      const msg = parsed.slots.invoiceNumber
        ? `Invoice ${parsed.slots.invoiceNumber} was not found.`
        : 'No sales invoices have been posted yet.';
      return { ...base, mode: 'ANSWER', answer: msg, spokenSummary: msg, groundedFacts: [], missingFields: [], requiresConfirmation: false, draft: null };
    }
    const answer = `Invoice ${inv.invoiceNumber} (${inv.invoiceDate}) for ${inv.customerName}: Total ${formatINR(BigInt(inv.grandTotalPaise))} (${inv.paymentMethod}).`;
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: answer,
      groundedFacts: [
        { label: 'Invoice', value: inv.invoiceNumber },
        { label: 'Total', value: formatINR(BigInt(inv.grandTotalPaise)) },
        { label: 'Customer', value: inv.customerName },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  // --- BIZ-12: BUSINESS INSIGHTS ---
  if (parsed.intent === 'QUERY_INSIGHTS') {
    if (!hasPermission(params.role, 'REPORTS_PROFIT_READ')) {
      return makeDeniedReply({
        agentId: 'BIZ-12',
        intent: parsed.intent,
        lang: activeLang,
        role: params.role,
        permission: 'REPORTS_PROFIT_READ',
        actionDesc: 'view business insights',
      });
    }
    const [report, prods] = await Promise.all([
      getFinancialReportsForShop({ shopId: params.shopId, period: 'monthly' }),
      listProductsForShop({ shopId: params.shopId, includeCost: true }),
    ]);
    const netProfit = formatINR(BigInt(report.profitAndLoss.netProfitPaise));
    const rec = formatINR(BigInt(report.balances.customerReceivablesSubledgerPaise));
    const answer = `This month: Net Profit ${netProfit}, Receivables ${rec}, Out of Stock ${prods.summary.outOfStockCount} item(s), Low Stock ${prods.summary.lowStockCount} item(s).`;
    return {
      ...base,
      mode: 'ANSWER',
      answer,
      spokenSummary: answer,
      groundedFacts: [
        { label: 'Net Profit', value: netProfit },
        { label: 'Receivables', value: rec },
        { label: 'Out of Stock', value: String(prods.summary.outOfStockCount) },
      ],
      missingFields: [],
      requiresConfirmation: false,
      draft: null,
    };
  }

  // --- BIZ-13: WHATSAPP DRAFT (Preview only — transport deferred) ---
  if (parsed.intent === 'WHATSAPP_DRAFT') {
    const answer = 'WhatsApp integration is intentionally deferred until the next milestone. No message was sent.';
    return {
      ...base,
      mode: 'CLARIFY',
      answer,
      spokenSummary: answer,
      groundedFacts: [],
      missingFields: ['whatsapp transport (upcoming milestone)'],
      requiresConfirmation: false,
      draft: null,
    };
  }

  // --- BIZ-07: CLARIFY / HELP ---
  const help = pickLangText(activeLang, {
    en: 'I did not understand that clearly. Try: "Aaj 10 packet Maggi bechi", "Aaj ₹500 electricity bill pay kiya", "Maggi ka kitna stock bacha hai?", or "Mera aaj ka gross profit aur net profit kitna hai?".',
    hi: 'Main samajh nahi paaya. Try karein: "Aaj 10 packet Maggi bechi", "Aaj ₹500 electricity bill pay kiya", "Maggi ka kitna stock bacha hai?", ya "Mera aaj ka gross profit aur net profit kitna hai?".',
    gu: 'Mane barabar samjayu nathi. Try karo: "Aaje 10 packet Maggi vechi", "Aaje ₹500 bijli bill pay karyu", "Maggi no ketlo stock baki che?".',
  });
  return {
    ...base,
    mode: 'CLARIFY',
    answer: help,
    spokenSummary: help,
    groundedFacts: [],
    missingFields: ['clear command'],
    requiresConfirmation: false,
    draft: null,
  };
}

export async function confirmAssistantDraft(params: {
  shopId: string;
  userId: string;
  role: string;
  draftId: string;
}) {
  const draft = await prisma.assistantDraft.findFirst({
    where: { id: params.draftId, shopId: params.shopId },
  });
  if (!draft) {
    throw new AssistantError('Assistant draft not found in this shop.', 404);
  }
  if (draft.status === 'CONFIRMED') {
    throw new AssistantError(`This draft was already confirmed (${draft.resultMessage ?? draft.id}).`, 409);
  }
  if (draft.status === 'CANCELLED') {
    throw new AssistantError('This draft was cancelled and cannot be executed.', 409);
  }
  if (draft.expiresAt.getTime() < Date.now()) {
    await prisma.assistantDraft.update({
      where: { id: draft.id },
      data: { status: 'EXPIRED' },
    });
    throw new AssistantError('This draft has expired. Please repeat your command.', 410);
  }

  const requiredPermission = getRequiredPermissionForActionKind(
    draft.actionKind as AssistantActionKind
  );
  if (!hasPermission(params.role, requiredPermission)) {
    await recordAuditLog({
      shopId: params.shopId,
      actorUserId: params.userId,
      action: 'ACCESS_DENIED_PERMISSION',
      entityType: 'AssistantDraft',
      entityId: draft.id,
      details: { role: params.role, requiredPermission, actionKind: draft.actionKind },
    });
    throw new AuthError(
      `Your role (${params.role}) does not have permission to confirm ${draft.actionKind}.`,
      403
    );
  }

  const payload = JSON.parse(draft.payloadJson) as Record<string, unknown>;
  let resultEntityType = '';
  let resultEntityId = '';
  let resultMessage = '';

  if (draft.actionKind === 'CREATE_SALE') {
    const inv = await postSalesInvoiceForShop({
      shopId: params.shopId,
      actorUserId: params.userId,
      customerId: (payload.customerId as string | null) ?? null,
      customerName: (payload.customerName as string) ?? 'Walk-in Customer',
      isTaxInclusive: Boolean(payload.isTaxInclusive),
      paymentMethod: (payload.paymentMethod as 'CASH' | 'UPI' | 'CREDIT') ?? 'CASH',
      idempotencyKey: draft.idempotencyKey,
      notes: 'Confirmed via AI Voice Assistant',
      items: payload.items as Array<{ productId: string; quantity: string }>,
    });
    resultEntityType = 'SalesInvoice';
    resultEntityId = inv.id;
    resultMessage = `Posted ${inv.invoiceNumber} (${formatINR(inv.grandTotalPaise)}, ${inv.paymentMethod}).`;
  } else if (draft.actionKind === 'CREATE_PURCHASE') {
    const bill = await postPurchaseBillForShop({
      shopId: params.shopId,
      actorUserId: params.userId,
      supplierId: (payload.supplierId as string | null) ?? null,
      supplierName: (payload.supplierName as string) ?? 'General Supplier',
      supplierInvoiceNo: payload.supplierInvoiceNo as string,
      paymentMethod: (payload.paymentMethod as 'CASH' | 'BANK' | 'CREDIT') ?? 'CREDIT',
      idempotencyKey: draft.idempotencyKey,
      notes: 'Confirmed via AI Voice Assistant',
      items: payload.items as Array<{ productId: string; quantity: string; unitCostExGst: string }>,
    });
    resultEntityType = 'PurchaseBill';
    resultEntityId = bill.id;
    resultMessage = `Posted ${bill.billNumber} (${formatINR(bill.grandTotalPaise)}, ${bill.paymentMethod}).`;
  } else if (draft.actionKind === 'CREATE_EXPENSE') {
    const exp = await postExpenseForShop({
      shopId: params.shopId,
      actorUserId: params.userId,
      classification: payload.classification as 'OPERATING_EXPENSE' | 'FINANCE_COST' | 'LOAN_PRINCIPAL',
      category: payload.category as string,
      amount: payload.amount as string,
      gstAmount: (payload.gstAmount as string) ?? '0',
      paymentMethod: (payload.paymentMethod as 'CASH' | 'BANK') ?? 'CASH',
      description: payload.description as string,
      idempotencyKey: draft.idempotencyKey,
    });
    resultEntityType = 'Expense';
    resultEntityId = exp.id;
    resultMessage = `Posted ${exp.voucherNumber} (${formatINR(exp.totalPaise)}, ${exp.category}).`;
  } else if (draft.actionKind === 'CREATE_PAYMENT') {
    const pay = await postPartyPaymentForShop({
      shopId: params.shopId,
      actorUserId: params.userId,
      partyId: payload.partyId as string,
      direction: payload.direction as 'RECEIPT' | 'PAYMENT',
      paymentMethod: payload.paymentMethod as 'CASH' | 'BANK',
      amount: payload.amount as string,
      notes: payload.notes as string,
      idempotencyKey: draft.idempotencyKey,
    });
    resultEntityType = 'PartyPayment';
    resultEntityId = pay.id;
    resultMessage = `Posted ${pay.voucherNumber} (${formatINR(pay.amountPaise)}, ${pay.partyName}).`;
  } else if (draft.actionKind === 'CREATE_CUSTOMER' || draft.actionKind === 'CREATE_SUPPLIER') {
    const party = await createPartyForShop({
      shopId: params.shopId,
      actorUserId: params.userId,
      partyType: draft.actionKind === 'CREATE_CUSTOMER' ? 'CUSTOMER' : 'SUPPLIER',
      name: payload.name as string,
      mobile: (payload.mobile as string) ?? '',
      creditLimit: '0',
      paymentTermsDays: 0,
      openingBalanceAmount: '0',
      openingBalanceDirection: 'NONE',
    });
    resultEntityType = 'Party';
    resultEntityId = party.id;
    resultMessage = `Added ${party.partyType.toLowerCase()} "${party.name}".`;
  } else {
    throw new AssistantError(`Unsupported action kind: ${draft.actionKind}.`, 400);
  }

  // Only mark CONFIRMED after underlying DB commit succeeds
  await prisma.assistantDraft.update({
    where: { id: draft.id },
    data: {
      status: 'CONFIRMED',
      confirmedAt: new Date(),
      resultEntityType,
      resultEntityId,
      resultMessage,
    },
  });

  await recordAuditLog({
    shopId: params.shopId,
    actorUserId: params.userId,
    action: 'AI_ASSISTANT_ACTION_CONFIRMED',
    entityType: resultEntityType,
    entityId: resultEntityId,
    details: { draftId: draft.id, agentId: draft.agentId, actionKind: draft.actionKind, resultMessage },
  });

  return { draftId: draft.id, resultEntityType, resultEntityId, message: resultMessage };
}

export async function cancelAssistantDraft(params: {
  shopId: string;
  userId: string;
  draftId: string;
}) {
  const draft = await prisma.assistantDraft.findFirst({
    where: { id: params.draftId, shopId: params.shopId },
  });
  if (!draft) {
    throw new AssistantError('Assistant draft not found in this shop.', 404);
  }
  if (draft.status !== 'PENDING') {
    throw new AssistantError(`Draft is already ${draft.status}.`, 409);
  }

  await prisma.assistantDraft.update({
    where: { id: draft.id },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
  });

  await recordAuditLog({
    shopId: params.shopId,
    actorUserId: params.userId,
    action: 'AI_ASSISTANT_DRAFT_CANCELLED',
    entityType: 'AssistantDraft',
    entityId: draft.id,
    details: { agentId: draft.agentId, actionKind: draft.actionKind },
  });

  return { draftId: draft.id, status: 'CANCELLED' };
}
