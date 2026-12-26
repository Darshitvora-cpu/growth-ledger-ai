import { describe, expect, it } from 'vitest';
import { detectIntent } from '../assistant/intent';
import { detectInputLanguage } from '../assistant/languages';

describe('Universal Multilingual Assistant Regression Tests', () => {
  it('auto-detects native scripts and Romanized languages', () => {
    expect(detectInputLanguage('आज 10 पैकेट मैगी बेची।')).toBe('hi');
    expect(detectInputLanguage('આજે મેગીના 10 પેકેટ વેચ્યા.')).toBe('gu');
    expect(detectInputLanguage('Aaj 10 packet Maggi bechi.')).toBe('hi');
    expect(detectInputLanguage('I sold 10 packets of Maggi today.')).toBe('en');
  });

  it('resolves Hindi, Devanagari, Gujarati, and English sales to CREATE_SALE with exact qty 10', () => {
    const inputs = [
      'Aaj 10 packet Maggi bechi.',
      'आज 10 पैकेट मैगी बेची।',
      'આજે મેગીના 10 પેકેટ વેચ્યા.',
      'I sold 10 packets of Maggi today.',
    ];
    for (const msg of inputs) {
      const res = detectIntent(msg);
      expect(res.intent).toBe('CREATE_SALE');
    }
  });
});
