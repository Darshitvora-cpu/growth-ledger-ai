import { formatINR, formatQty } from './format';

/**
 * Normalize an Indian mobile number for wa.me links.
 * - Strips spaces, hyphens, and leading zeros
 * - Prepends '91' for 10-digit Indian numbers (6-9 start)
 * - Returns null if empty or invalid
 */
export function normalizeWhatsAppPhone(raw?: string | null): string | null {
  if (!raw) return null;
  let digits = raw.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^91[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  return null;
}

export function buildWhatsAppUrl(messageText: string, rawPhone?: string | null): {
  url: string;
  recipientPhone: string | null;
  missingPhone: boolean;
} {
  const phone = normalizeWhatsAppPhone(rawPhone);
  const encoded = encodeURIComponent(messageText);
  return {
    url: phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`,
    recipientPhone: phone,
    missingPhone: !phone,
  };
}

export interface WhatsAppInvoiceInput {
  shopName: string;
  gstin?: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerMobile?: string | null;
  taxablePaise: string;
  totalGstPaise: string;
  grandTotalPaise: string;
  creditDuePaise: string;
  paymentMethod: string;
  items: Array<{
    productName: string;
    qtyMilli: string;
    unit: string;
    lineTotalPaise: string;
  }>;
}

/**
 * Build a user-initiated WhatsApp invoice summary (never includes COGS or profit).
 */
export function buildWhatsAppInvoicePreview(input: WhatsAppInvoiceInput) {
  const itemLines = input.items
    .map(
      (i) =>
        `• ${i.productName} (${formatQty(BigInt(i.qtyMilli), i.unit)}) — ${formatINR(
          BigInt(i.lineTotalPaise)
        )}`
    )
    .join('\n');

  const due = BigInt(input.creditDuePaise);
  const lines = [
    `*${input.shopName}*`,
    input.gstin ? `GSTIN: ${input.gstin}` : null,
    `Invoice: *${input.invoiceNumber}* (${input.invoiceDate})`,
    `Customer: ${input.customerName}`,
    '',
    itemLines,
    '',
    `Taxable Value: ${formatINR(BigInt(input.taxablePaise))}`,
    `GST: ${formatINR(BigInt(input.totalGstPaise))}`,
    `*Grand Total: ${formatINR(BigInt(input.grandTotalPaise))}* (${input.paymentMethod})`,
    due > 0n ? `Balance Due: ${formatINR(due)}` : null,
    '',
    'Thank you for your business! — Growth Ledger AI',
  ].filter((l): l is string => l !== null);

  const messageText = lines.join('\n');
  return {
    messageText,
    recipientName: input.customerName,
    ...buildWhatsAppUrl(messageText, input.customerMobile),
  };
}

export interface WhatsAppReminderInput {
  shopName: string;
  partyName: string;
  partyMobile?: string | null;
  outstandingPaise: string;
}

export function buildWhatsAppCustomerReminderPreview(input: WhatsAppReminderInput) {
  const amt = formatINR(BigInt(input.outstandingPaise));
  const messageText = [
    `*${input.shopName}* — Payment Reminder`,
    `Namaste ${input.partyName},`,
    `Your current outstanding balance is *${amt}*.`,
    'Kindly arrange payment at your convenience. Please ignore if already paid.',
    'Thank you! — Growth Ledger AI',
  ].join('\n');

  return {
    messageText,
    recipientName: input.partyName,
    ...buildWhatsAppUrl(messageText, input.partyMobile),
  };
}

export function buildWhatsAppSupplierReminderPreview(input: WhatsAppReminderInput) {
  const amt = formatINR(BigInt(input.outstandingPaise));
  const messageText = [
    `*${input.shopName}* — Supplier Payment Update`,
    `Namaste ${input.partyName},`,
    `As per our books, our payable balance to you is *${amt}*.`,
    'We will process the settlement shortly. Please let us know if you need any details.',
    'Thank you! — Growth Ledger AI',
  ].join('\n');

  return {
    messageText,
    recipientName: input.partyName,
    ...buildWhatsAppUrl(messageText, input.partyMobile),
  };
}
