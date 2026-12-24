import { describe, expect, it } from 'vitest';
import { listAllBusinessAgentProfiles } from '@/lib/assistant/agents';
import { detectIntent, getSingleModelConfig } from '@/lib/assistant/intent';
import { normalizeTranscript, VOICE_LANGUAGES } from '@/lib/assistant/languages';

describe('Milestone 4 Unit Tests — 13 Business Agents, Multilingual Intent Detection & Normalization', () => {
  it('registers all 13 business-agent profiles on a single-model config with 23-language metadata', () => {
    const profiles = listAllBusinessAgentProfiles();
    expect(profiles).toHaveLength(13);
    expect(new Set(profiles.map((p) => p.id)).size).toBe(13);
    expect(VOICE_LANGUAGES).toHaveLength(23);
    expect(VOICE_LANGUAGES.filter((l) => l.voiceUiReady).map((l) => l.code)).toEqual(['hi', 'gu', 'en']);

    const cfg = getSingleModelConfig();
    expect(['deterministic', 'single_llm']).toContain(cfg.mode);
  });

  it('normalizes Indic digits, rupee formatting, and spoken Hindi/Gujarati number words', () => {
    expect(normalizeTranscript('आज १० पैकेट Maggi बेची')).toBe('आज 10 पैकेट Maggi बेची');
    expect(normalizeTranscript('આજે ₹૨,૦૦૦ payment')).toBe('આજે ₹2000 payment');
    expect(normalizeTranscript('das packet Maggi bechi')).toBe('10 packet Maggi bechi');
    expect(normalizeTranscript('be box Sugar kharida')).toBe('2 box Sugar kharida');
  });

  it('routes Hindi/Hinglish, Gujarati/Gujlish, and English commands accurately', () => {
    const sale = detectIntent('Aaj 10 packet Maggi bechi.', 'hi');
    expect(sale.agentId).toBe('BIZ-02');
    expect(sale.intent).toBe('CREATE_SALE');
    expect(sale.slots.quantity).toBe('10');
    expect(sale.slots.productQuery).toMatch(/maggi/i);

    const purchaseIncomplete = detectIntent('Ramesh se 20 box purchase kiye.', 'hi');
    expect(purchaseIncomplete.agentId).toBe('BIZ-03');
    expect(purchaseIncomplete.intent).toBe('CREATE_PURCHASE');
    expect(purchaseIncomplete.slots.partyName).toMatch(/ramesh/i);
    expect(purchaseIncomplete.slots.quantity).toBe('20');

    const expense = detectIntent('Aaj ₹500 electricity bill pay kiya.', 'hi');
    expect(expense.agentId).toBe('BIZ-08');
    expect(expense.intent).toBe('CREATE_EXPENSE');
    expect(expense.slots.amount).toBe('500');
    expect(expense.slots.category).toBe('Electricity & Water');

    const receipt = detectIntent('Amit se ₹2,000 payment receive hua.', 'hi');
    expect(receipt.agentId).toBe('BIZ-10');
    expect(receipt.intent).toBe('CREATE_PAYMENT_RECEIPT');
    expect(receipt.slots.partyName).toMatch(/amit/i);
    expect(receipt.slots.amount).toBe('2000');

    const stock = detectIntent('Maggi ka kitna stock bacha hai?', 'hi');
    expect(stock.agentId).toBe('BIZ-04');
    expect(stock.intent).toBe('QUERY_STOCK_ITEM');
    expect(stock.slots.productQuery).toMatch(/maggi/i);

    const profit = detectIntent('Mera aaj ka gross profit aur net profit kitna hai?', 'hi');
    expect(profit.agentId).toBe('BIZ-06');
    expect(profit.intent).toBe('QUERY_PROFIT');
    expect(profit.slots.period).toBe('daily');

    const oos = detectIntent('Kaunse products out of stock hain?', 'hi');
    expect(oos.agentId).toBe('BIZ-04');
    expect(oos.intent).toBe('QUERY_LOW_STOCK');

    // Gujarati
    const guSale = detectIntent('Aaje 5 packet Maggi vechi', 'gu');
    expect(guSale.agentId).toBe('BIZ-02');
    expect(guSale.detectedLanguage).toBe('gu');
    expect(guSale.slots.quantity).toBe('5');

    // WhatsApp deferred notice
    const wa = detectIntent('Amit ko reminder whatsapp bhejo', 'hi');
    expect(wa.agentId).toBe('BIZ-13');
    expect(wa.intent).toBe('WHATSAPP_DRAFT');
  });
});
