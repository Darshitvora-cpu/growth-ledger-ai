import { describe, expect, it } from 'vitest';
import { formatPartyBalance, paiseToRupeesInput } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import { assertBalancedPartyEntry, signedOpeningFromInput } from '@/lib/services/parties';
import { createPartySchema, normalizeIndianMobile, updatePartySchema } from '@/lib/validation';

describe('Milestone 2B Unit Tests — Contacts, Validation, Opening Balance Math & RBAC', () => {
  it('normalizes Indian mobile numbers and formats signed party balances', () => {
    expect(normalizeIndianMobile('+91 98765 43210')).toBe('9876543210');
    expect(normalizeIndianMobile('919876543210')).toBe('9876543210');

    expect(formatPartyBalance(250000n)).toEqual({ text: '₹2,500.00 DR', direction: 'RECEIVABLE' });
    expect(formatPartyBalance(-400000n)).toEqual({ text: '₹4,000.00 CR', direction: 'PAYABLE' });
    expect(formatPartyBalance(0n)).toEqual({ text: '₹0.00', direction: 'SETTLED' });

    expect(paiseToRupeesInput(250050n)).toBe('2500.50');
    expect(paiseToRupeesInput('-400005')).toBe('4000.05');
    expect(paiseToRupeesInput(900719925474099305n)).toBe('9007199254740993.05');
  });

  it('computes signed opening balances and rejects unbalanced double-entry rows', () => {
    expect(signedOpeningFromInput('1500.50', 'RECEIVABLE')).toBe(150050n);
    expect(signedOpeningFromInput('3000', 'PAYABLE')).toBe(-300000n);
    expect(signedOpeningFromInput('500', 'NONE')).toBe(0n);

    expect(() =>
      assertBalancedPartyEntry({
        partyAccountCode: '1100',
        offsetAccountCode: '3001',
        partyDebitPaise: 10000n,
        partyCreditPaise: 0n,
        offsetDebitPaise: 0n,
        offsetCreditPaise: 10000n,
      })
    ).not.toThrow();

    expect(() =>
      assertBalancedPartyEntry({
        partyAccountCode: '1100',
        offsetAccountCode: '3001',
        partyDebitPaise: 10000n,
        partyCreditPaise: 0n,
        offsetDebitPaise: 0n,
        offsetCreditPaise: 5000n,
      })
    ).toThrow(/does not balance/i);
  });

  it('validates mobile, GSTIN, required fields, and opening balance direction', () => {
    const valid = createPartySchema.safeParse({
      partyType: 'SUPPLIER',
      name: 'Patil Distributors',
      businessName: 'Patil Wholesale LLP',
      mobile: '+91 9822011223',
      email: 'sales@patil.in',
      gstin: '27ABCDE1234F1Z5',
      openingBalanceAmount: '5000',
      openingBalanceDirection: 'PAYABLE',
      openingBalanceDate: '2026-04-01',
    });
    expect(valid.success).toBe(true);

    expect(
      createPartySchema.safeParse({
        partyType: 'CUSTOMER',
        name: 'Bad Mobile',
        mobile: '12345',
      }).success
    ).toBe(false);

    expect(
      createPartySchema.safeParse({
        partyType: 'SUPPLIER',
        name: 'Bad GSTIN',
        gstin: 'INVALID123',
      }).success
    ).toBe(false);

    expect(
      createPartySchema.safeParse({
        partyType: 'CUSTOMER',
        name: 'Missing Direction',
        openingBalanceAmount: '100',
        openingBalanceDirection: 'NONE',
      }).success
    ).toBe(false);

    expect(
      updatePartySchema.safeParse({
        name: 'Updated Name',
        openingBalanceAmount: '0',
        openingBalanceDirection: 'NONE',
      }).success
    ).toBe(true);
  });

  it('enforces RBAC for party management and financial ledger visibility', () => {
    expect(hasPermission('CASHIER', 'PARTY_READ')).toBe(true);
    expect(hasPermission('CASHIER', 'PARTY_MANAGE')).toBe(false);
    expect(hasPermission('CASHIER', 'PARTY_LEDGER_READ')).toBe(false);

    expect(hasPermission('INVENTORY_STAFF', 'PARTY_MANAGE')).toBe(true);
    expect(hasPermission('INVENTORY_STAFF', 'PARTY_LEDGER_READ')).toBe(false);

    expect(hasPermission('ACCOUNTANT', 'PARTY_MANAGE')).toBe(true);
    expect(hasPermission('ACCOUNTANT', 'PARTY_LEDGER_READ')).toBe(true);
    expect(hasPermission('OWNER', 'PARTY_LEDGER_READ')).toBe(true);
  });
});
