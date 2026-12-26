import type { BusinessAgentId } from './agents';
import { normalizeTranscript } from './languages';

export type AssistantIntentType =
  | 'CREATE_SALE'
  | 'CREATE_PURCHASE'
  | 'CREATE_EXPENSE'
  | 'CREATE_PAYMENT_RECEIPT'
  | 'CREATE_PAYMENT_PAID'
  | 'CREATE_CUSTOMER'
  | 'CREATE_SUPPLIER'
  | 'QUERY_STOCK_ITEM'
  | 'QUERY_LOW_STOCK'
  | 'QUERY_STOCK_VALUATION'
  | 'QUERY_PROFIT'
  | 'QUERY_ACCOUNTING_GST'
  | 'QUERY_PARTY_BALANCE'
  | 'QUERY_INVOICE'
  | 'QUERY_INSIGHTS'
  | 'WHATSAPP_DRAFT'
  | 'CLARIFY';

export interface ParsedIntent {
  agentId: BusinessAgentId;
  intent: AssistantIntentType;
  normalizedText: string;
  detectedLanguage: 'en' | 'hi' | 'gu';
  confidence: number;
  usedTier: 'TIER_A_DETERMINISTIC' | 'TIER_B_SINGLE_LLM' | 'TIER_C_CLARIFY';
  slots: {
    quantity?: string;
    unit?: string;
    productQuery?: string;
    partyName?: string;
    mobile?: string;
    amount?: string;
    unitPrice?: string;
    category?: string;
    paymentMethod?: 'CASH' | 'UPI' | 'BANK' | 'CREDIT';
    invoiceNumber?: string;
    supplierInvoiceNo?: string;
    period?: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';
  };
}

export interface SingleModelConfig {
  mode: 'deterministic' | 'single_llm';
  provider: string | null;
  model: string | null;
  configured: boolean;
}

/**
 * Single configurable model metadata (zero 13-model sprawl).
 * Defaults to deterministic zero-cost Tier A mode when AI_API_KEY/AI_MODEL are unset.
 */
export function getSingleModelConfig(): SingleModelConfig {
  const apiKey = process.env.AI_API_KEY?.trim() || '';
  const model = process.env.AI_MODEL?.trim() || '';
  const provider = process.env.AI_PROVIDER?.trim() || null;
  const configured = Boolean(apiKey && model);
  return {
    mode: configured ? 'single_llm' : 'deterministic',
    provider,
    model: model || null,
    configured,
  };
}

function detectLanguage(raw: string, fallback: 'en' | 'hi' | 'gu'): 'en' | 'hi' | 'gu' {
  if (/[\u0A80-\u0AFF]/.test(raw) || /\b(vech|vechi|kharid|malya|ketlu|nuksan|napho|aaje|no|nu|che|chhe|aapo)\b/i.test(raw)) {
    return 'gu';
  }
  if (/[\u0900-\u097F]/.test(raw) || /\b(bechi|becha|kharida|kharide|kiye|kiya|bacha|kitna|kitni|aaj|hua|mile|kaunse|hain|hai|se|ko|mera|meri|nuksan|munafa)\b/i.test(raw)) {
    return 'hi';
  }
  if (fallback === 'gu' || fallback === 'hi') {
    return fallback;
  }
  return 'en';
}

function detectPeriod(lower: string): ParsedIntent['slots']['period'] {
  if (/\b(aaj|aaje|today|daily)\b/.test(lower)) return 'daily';
  if (/\b(week|hafta|athwadiyu|weekly)\b/.test(lower)) return 'weekly';
  if (/\b(quarter|quarterly)\b/.test(lower)) return 'quarterly';
  if (/\b(year|yearly|annual|saal|varsh|fy)\b/.test(lower)) return 'yearly';
  return 'monthly';
}

function detectPaymentMethod(lower: string): ParsedIntent['slots']['paymentMethod'] | undefined {
  if (/\b(upi|gpay|phonepe|paytm)\b/.test(lower)) return 'UPI';
  if (/\b(bank|neft|imps|rtgs|online|transfer|cheque|card)\b/.test(lower)) return 'BANK';
  if (/\b(udhaar|udhar|credit|baki|baaki)\b/.test(lower)) return 'CREDIT';
  if (/\b(cash|nakad|rokda|rokad)\b/.test(lower)) return 'CASH';
  return undefined;
}

const EXPENSE_CATEGORY_MAP: Array<{ pattern: RegExp; category: string }> = [
  { pattern: /\b(electricity|bijli|light|power|vij)\b/i, category: 'Electricity & Water' },
  { pattern: /\b(rent|kiraya|bhada|bhadu)\b/i, category: 'Rent' },
  { pattern: /\b(salary|salaries|pagar|vetan|staff)\b/i, category: 'Salaries & Wages' },
  { pattern: /\b(internet|wifi|phone|mobile|recharge)\b/i, category: 'Internet & Phone' },
  { pattern: /\b(transport|delivery|freight|bhada|petrol|diesel)\b/i, category: 'Transport & Delivery' },
  { pattern: /\b(repair|maintenance)\b/i, category: 'Repairs & Maintenance' },
  { pattern: /\b(tea|chai|nashta|welfare)\b/i, category: 'Staff Welfare' },
  { pattern: /\b(loan\s+principal|emi\s+principal)\b/i, category: 'Loan Principal Repayment' },
  { pattern: /\b(bank\s+charge|interest)\b/i, category: 'Bank Charges' },
];

function extractExpenseCategory(lower: string): string | undefined {
  for (const entry of EXPENSE_CATEGORY_MAP) {
    if (entry.pattern.test(lower)) return entry.category;
  }
  return undefined;
}

/**
 * Strip noise suffixes from product/party tokens in Hinglish/Gujlish sentences.
 */
function cleanEntity(s?: string): string | undefined {
  if (!s) return undefined;
  const cleaned = s
    .replace(/\b(aaj|aaje|today|ka|ki|ke|ko|se|ne|no|nu|bechi|becha|becho|vechi|vechya|sell|sold|bill|purchase|kharid|kharida|kharide|kharidya|kiye|kiya|karyo|karyu|cash|upi|bank|credit|udhaar|udhar|hai|hain|chhe|che|please|bhai|ji)\b/gi, ' ')
    .replace(/[₹.,।?!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned : undefined;
}

const UNIT_PATTERN = '(packet|packets|pkt|pkts|box|boxes|kg|kilo|g|gram|L|liter|litre|ltr|ml|pcs|piece|pieces|btl|bottle|dozen|pair|strip|strips)';

/**
 * BIZ-01 Intent Detection (Tier A deterministic multilingual parser).
 * Handles English, Hindi/Hinglish, and Gujarati/Gujlish naturally at ₹0 LLM cost.
 */
export function detectIntent(
  rawMessage: string,
  preferredLanguage: 'en' | 'hi' | 'gu' = 'hi'
): ParsedIntent {
  const normalizedText = normalizeTranscript(rawMessage);
  const lower = normalizedText.toLowerCase();
  const detectedLanguage = detectLanguage(rawMessage, preferredLanguage);
  const period = detectPeriod(lower);
  const paymentMethod = detectPaymentMethod(lower);

  // 1. WhatsApp draft (BIZ-13) — preview-only, never auto-sends
  if (/\b(whatsapp|wa\.me|reminder|bhejo|moklo)\b/i.test(lower)) {
    const partyMatch = normalizedText.match(/^([A-Za-z]+)\s+(?:ko|ne)\b/i);
    return {
      agentId: 'BIZ-13',
      intent: 'WHATSAPP_DRAFT',
      normalizedText,
      detectedLanguage,
      confidence: 0.9,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { partyName: cleanEntity(partyMatch?.[1]) },
    };
  }

  // 2. Payment receipt / supplier payment (BIZ-10)
  // e.g. "Amit se ₹2,000 payment receive hua" | "Ramesh ne 5000 payment aapyu" | "Paid 1000 to Sharma"
  const isReceipt =
    /\b(receive|received|mila|mile|aaya|aaye|malya|malyo|vasul|receipt|jama)\b/i.test(lower) &&
    /\d/.test(lower);
  const isSupplierPay =
    /\b(paid|pay|diya|diye|chukaya|aapyu|aapya|payment)\b/i.test(lower) &&
    /\b(to|ko|ne)\b/i.test(lower) &&
    !extractExpenseCategory(lower) &&
    /\d/.test(lower);

  if (isReceipt) {
    const partyFrom =
      normalizedText.match(/([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s]{1,30}?)\s+(?:se|paase\s+thi|pasethi|from)\b/i)?.[1] ??
      normalizedText.match(/(?:from|se)\s+([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s]{1,30})/i)?.[1];
    const amtMatch = normalizedText.match(/₹?\s*(\d+(?:\.\d{1,2})?)/);
    return {
      agentId: 'BIZ-10',
      intent: 'CREATE_PAYMENT_RECEIPT',
      normalizedText,
      detectedLanguage,
      confidence: 0.92,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: {
        partyName: cleanEntity(partyFrom),
        amount: amtMatch?.[1],
        paymentMethod: paymentMethod === 'CASH' ? 'CASH' : 'BANK',
      },
    };
  }

  if (isSupplierPay) {
    const partyTo =
      normalizedText.match(/([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s]{1,30}?)\s+(?:ko|ne)\b/i)?.[1] ??
      normalizedText.match(/(?:to|ko|ne)\s+([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s]{1,30})/i)?.[1];
    const amtMatch = normalizedText.match(/₹?\s*(\d+(?:\.\d{1,2})?)/);
    return {
      agentId: 'BIZ-10',
      intent: 'CREATE_PAYMENT_PAID',
      normalizedText,
      detectedLanguage,
      confidence: 0.88,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: {
        partyName: cleanEntity(partyTo),
        amount: amtMatch?.[1],
        paymentMethod: paymentMethod === 'CASH' ? 'CASH' : 'BANK',
      },
    };
  }

  // 3. Expense / bill payment (BIZ-08)
  // e.g. "Aaj ₹500 electricity bill pay kiya" | "Add expense Rent 15000 by bank"
  const expenseCategory = extractExpenseCategory(lower);
  const isExpensePhrase =
    /\b(expense|kharch|kharcho|bill\s+pay|loan\s+principal)\b/i.test(lower) || Boolean(expenseCategory);
  if (isExpensePhrase && !/\b(purchase|kharid|sell|bech|invoice|inv-)\b/i.test(lower)) {
    const amtMatch = normalizedText.match(/₹?\s*(\d+(?:\.\d{1,2})?)/);
    return {
      agentId: 'BIZ-08',
      intent: 'CREATE_EXPENSE',
      normalizedText,
      detectedLanguage,
      confidence: amtMatch ? 0.93 : 0.72,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: {
        category: expenseCategory,
        amount: amtMatch?.[1],
        paymentMethod: paymentMethod === 'BANK' || paymentMethod === 'UPI' ? 'BANK' : 'CASH',
      },
    };
  }

  // 4. Purchase (BIZ-03)
  // e.g. "Ramesh se 20 box purchase kiye" | "Ramesh se 20 box Maggi 120 mein kharida inv S-10"
  if (/\b(purchase|kharid|kharida|kharide|kharidya|bought|buy)\b/i.test(lower)) {
    const partyFrom =
      normalizedText.match(/([A-Za-z\u0900-\u097F\u0A80-\u0AFF][A-Za-z\u0900-\u097F\u0A80-\u0AFF\s]{1,30}?)\s+(?:se|paase\s+thi|pasethi|from)\b/i)?.[1];
    const qtyUnitMatch = normalizedText.match(new RegExp(`(\\d+(?:\\.\\d{1,3})?)\\s*${UNIT_PATTERN}?\\s*([A-Za-z0-9\\s]{0,30})`, 'i'));
    const rateMatch = normalizedText.match(/(?:@|rate|rs|₹)\s*(\d+(?:\.\d{1,2})?)/i);
    const invNoMatch = normalizedText.match(/\b(?:inv|invoice|bill)\s*(?:no\.?|#|:)?\s*([A-Za-z0-9/-]{2,30})/i);

    let productQuery = cleanEntity(qtyUnitMatch?.[3]);
    if (productQuery && rateMatch?.[1]) {
      productQuery = productQuery.replace(rateMatch[1], '').trim() || undefined;
    }
    if (productQuery && partyFrom && productQuery.toLowerCase() === partyFrom.trim().toLowerCase()) {
      productQuery = undefined;
    }
    if (productQuery && /^(rate|bill|inv|box|pkt|packet|kg|items?|maal|stock)$/i.test(productQuery)) {
      productQuery = undefined;
    }

    return {
      agentId: 'BIZ-03',
      intent: 'CREATE_PURCHASE',
      normalizedText,
      detectedLanguage,
      confidence: 0.9,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: {
        partyName: cleanEntity(partyFrom),
        quantity: qtyUnitMatch?.[1],
        unit: qtyUnitMatch?.[2]?.toLowerCase(),
        productQuery,
        unitPrice: rateMatch?.[1],
        supplierInvoiceNo: invNoMatch?.[1],
        paymentMethod: paymentMethod ?? 'CREDIT',
      },
    };
  }

  // 5. Sale (BIZ-02)
  // e.g. "Aaj 10 packet Maggi bechi" | "Sell 2 Maggi cash" | "10 pkt Maggi Ramesh ko udhaar bechi"
  if (
    /\b(bechi|becha|becho|bech|vechi|vechya|vech|sell|sold|sale\s+\d|bill\s+\d)\b/i.test(lower) ||
    /(बेची|बेचा|बेचो|बेच|વેચ્યા|વેચી|વેચ)/.test(lower)
  ) {
    const qtyUnitProd = normalizedText.match(
      new RegExp(`(\\d+(?:\\.\\d{1,3})?)\\s*${UNIT_PATTERN}?\\s+([A-Za-z0-9\\u0900-\\u097F\\u0A80-\\u0AFF\\s]{2,35})`, 'i')
    );
    const partyTo = normalizedText.match(/([A-Za-z]+)\s+(?:ko|ne)\b/i)?.[1];
    return {
      agentId: 'BIZ-02',
      intent: 'CREATE_SALE',
      normalizedText,
      detectedLanguage,
      confidence: 0.93,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: {
        quantity: qtyUnitProd?.[1],
        unit: qtyUnitProd?.[2]?.toLowerCase(),
        productQuery: cleanEntity(qtyUnitProd?.[3]),
        partyName: cleanEntity(partyTo),
        paymentMethod: paymentMethod ?? (partyTo && /\b(udhaar|udhar|credit)\b/i.test(lower) ? 'CREDIT' : 'CASH'),
      },
    };
  }

  // 6. Add Customer / Supplier (BIZ-09)
  const addCust = normalizedText.match(/(?:add|create|naya|navo)\s+customer\s+([A-Za-z\s]+?)(?:\s+(\d{10}))?$/i);
  if (addCust) {
    return {
      agentId: 'BIZ-09',
      intent: 'CREATE_CUSTOMER',
      normalizedText,
      detectedLanguage,
      confidence: 0.92,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { partyName: addCust[1].trim(), mobile: addCust[2] },
    };
  }
  const addSupp = normalizedText.match(/(?:add|create|naya|navo)\s+supplier\s+([A-Za-z\s]+?)(?:\s+(\d{10}))?$/i);
  if (addSupp) {
    return {
      agentId: 'BIZ-09',
      intent: 'CREATE_SUPPLIER',
      normalizedText,
      detectedLanguage,
      confidence: 0.92,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { partyName: addSupp[1].trim(), mobile: addSupp[2] },
    };
  }

  // 7. Out-of-stock / Low stock (BIZ-04)
  if (/\b(out\s+of\s+stock|low\s+stock|khatam|khali|kaunse\s+products|shortage|reorder)\b/i.test(lower)) {
    return {
      agentId: 'BIZ-04',
      intent: 'QUERY_LOW_STOCK',
      normalizedText,
      detectedLanguage,
      confidence: 0.94,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: {},
    };
  }

  // 8. Stock valuation vs specific item stock (BIZ-04)
  if (/\b(stock|inventory|bacha|baki|ketlu\s+stock|qty|quantity)\b/i.test(lower)) {
    if (/\b(value|valuation|worth|kimat|keemat|total\s+stock)\b/i.test(lower)) {
      return {
        agentId: 'BIZ-04',
        intent: 'QUERY_STOCK_VALUATION',
        normalizedText,
        detectedLanguage,
        confidence: 0.92,
        usedTier: 'TIER_A_DETERMINISTIC',
        slots: {},
      };
    }

    const itemMatch =
      normalizedText.match(/([A-Za-z0-9]+(?:\s+[A-Za-z0-9]+)?)\s+(?:ka|ki|ke|nu|no|stock)\b/i)?.[1] ??
      normalizedText.match(/stock\s+(?:of|for)?\s*([A-Za-z0-9]+)/i)?.[1];
    return {
      agentId: 'BIZ-04',
      intent: 'QUERY_STOCK_ITEM',
      normalizedText,
      detectedLanguage,
      confidence: 0.9,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { productQuery: cleanEntity(itemMatch) },
    };
  }

  // 9. Gross / Net profit & P&L reporting (BIZ-06)
  if (/\b(profit|loss|p\s*&\s*l|munafa|napho|nuksan|kamai|summary|report|sales\s+summary)\b/i.test(lower)) {
    return {
      agentId: 'BIZ-06',
      intent: 'QUERY_PROFIT',
      normalizedText,
      detectedLanguage,
      confidence: 0.94,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { period },
    };
  }

  // 10. GST & Trial Balance / Accounting (BIZ-05)
  if (/\b(gst|tax|itc|trial\s+balance|ledger|journal|cash\s+balance|bank\s+balance)\b/i.test(lower)) {
    return {
      agentId: 'BIZ-05',
      intent: 'QUERY_ACCOUNTING_GST',
      normalizedText,
      detectedLanguage,
      confidence: 0.92,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { period },
    };
  }

  // 11. Invoice lookup (BIZ-11)
  const invLookup = normalizedText.match(/\b(INV-\d{3,6}|PB-\d{3,6})\b/i);
  if (invLookup || /\b(invoice|bill\s+detail|last\s+invoice)\b/i.test(lower)) {
    return {
      agentId: 'BIZ-11',
      intent: 'QUERY_INVOICE',
      normalizedText,
      detectedLanguage,
      confidence: 0.88,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { invoiceNumber: invLookup?.[1]?.toUpperCase() },
    };
  }

  // 12. Party receivables / payables / Khata (BIZ-09)
  if (/\b(receivable|payable|udhaar|udhar|khata|due|owes?|baaki|len\s*den|lena|dena)\b/i.test(lower)) {
    return {
      agentId: 'BIZ-09',
      intent: 'QUERY_PARTY_BALANCE',
      normalizedText,
      detectedLanguage,
      confidence: 0.9,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: {},
    };
  }

  // 13. Business Insights (BIZ-12)
  if (/\b(insight|advice|suggest|tip|trend|health|margin|slow\s+moving)\b/i.test(lower)) {
    return {
      agentId: 'BIZ-12',
      intent: 'QUERY_INSIGHTS',
      normalizedText,
      detectedLanguage,
      confidence: 0.88,
      usedTier: 'TIER_A_DETERMINISTIC',
      slots: { period },
    };
  }

  return {
    agentId: 'BIZ-07',
    intent: 'CLARIFY',
    normalizedText,
    detectedLanguage,
    confidence: 0,
    usedTier: 'TIER_C_CLARIFY',
    slots: {},
  };
}
