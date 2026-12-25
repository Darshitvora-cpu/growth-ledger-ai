import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppCustomerReminderPreview,
  buildWhatsAppInvoicePreview,
  buildWhatsAppSupplierReminderPreview,
  buildWhatsAppUrl,
  normalizeWhatsAppPhone,
} from '../whatsapp';

describe('Stage 5A: WhatsApp Sharing Unit Tests', () => {
  it('normalizes Indian mobile numbers to 91XXXXXXXXXX', () => {
    expect(normalizeWhatsAppPhone('9876543210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('+91 98765-43210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('09876543210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('919876543210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('')).toBeNull();
    expect(normalizeWhatsAppPhone(null)).toBeNull();
    expect(normalizeWhatsAppPhone('123')).toBeNull();
  });

  it('builds encoded wa.me URL with phone or fallback without phone', () => {
    const withPhone = buildWhatsAppUrl('Hello & Welcome ₹100', '9876543210');
    expect(withPhone.missingPhone).toBe(false);
    expect(withPhone.recipientPhone).toBe('919876543210');
    expect(withPhone.url).toBe(
      `https://wa.me/919876543210?text=${encodeURIComponent('Hello & Welcome ₹100')}`
    );

    const noPhone = buildWhatsAppUrl('Hello ₹100', null);
    expect(noPhone.missingPhone).toBe(true);
    expect(noPhone.recipientPhone).toBeNull();
    expect(noPhone.url).toBe(`https://wa.me/?text=${encodeURIComponent('Hello ₹100')}`);
  });

  it('formats sales invoice preview without exposing COGS or profit', () => {
    const preview = buildWhatsAppInvoicePreview({
      shopName: 'Sharma Kirana',
      invoiceNumber: 'INV-2026-0001',
      invoiceDate: '2026-12-25',
      customerName: 'Ramesh',
      customerMobile: '9876543210',
      paymentMethod: 'CREDIT',
      taxablePaise: '15000',
      totalGstPaise: '0',
      grandTotalPaise: '15000',
      creditDuePaise: '5000',
      items: [
        { productName: 'Maggi', qtyMilli: '2000', unit: 'pcs', lineTotalPaise: '15000' },
      ],
    });

    expect(preview.missingPhone).toBe(false);
    expect(preview.recipientPhone).toBe('919876543210');
    expect(preview.messageText).toContain('INV-2026-0001');
    expect(preview.messageText).toContain('Sharma Kirana');
    expect(preview.messageText).toContain('150.00');
    expect(preview.messageText).toContain('50.00');
    expect(preview.messageText.toLowerCase()).not.toContain('cogs');
    expect(preview.messageText.toLowerCase()).not.toContain('profit');
  });

  it('formats customer and supplier reminder previews with exact amounts', () => {
    const cust = buildWhatsAppCustomerReminderPreview({
      shopName: 'Sharma Kirana',
      partyName: 'Amit',
      partyMobile: null,
      outstandingPaise: '250000',
    });
    expect(cust.missingPhone).toBe(true);
    expect(cust.messageText).toContain('Amit');
    expect(cust.messageText).toContain('2,500.00');
    expect(cust.url.startsWith('https://wa.me/?text=')).toBe(true);

    const supp = buildWhatsAppSupplierReminderPreview({
      shopName: 'Sharma Kirana',
      partyName: 'Metro Wholesale',
      partyMobile: '+91 9123456789',
      outstandingPaise: '120050',
    });
    expect(supp.missingPhone).toBe(false);
    expect(supp.recipientPhone).toBe('919123456789');
    expect(supp.messageText).toContain('Metro Wholesale');
    expect(supp.messageText).toContain('1,200.50');
  });
});
