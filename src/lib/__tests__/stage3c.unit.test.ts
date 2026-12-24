import { describe, expect, it } from 'vitest';
import { EXPENSE_DEBIT_CODE } from '@/lib/services/expenses';
import { resolveReportDateRange } from '@/lib/services/reports';
import { createExpenseSchema, createPartyPaymentSchema } from '@/lib/validation';

describe('Milestone 3C Unit Tests — Classifications, Report Ranges & Validation', () => {
  it('maps every expense/outflow classification to its exact canonical account code', () => {
    expect(EXPENSE_DEBIT_CODE.OPERATING_EXPENSE).toBe('5100');
    expect(EXPENSE_DEBIT_CODE.FINANCE_COST).toBe('5300');
    expect(EXPENSE_DEBIT_CODE.CAPEX).toBe('1400');
    expect(EXPENSE_DEBIT_CODE.OWNER_DRAWINGS).toBe('3100');
    expect(EXPENSE_DEBIT_CODE.LOAN_PRINCIPAL).toBe('2200');
  });

  it('resolves daily, weekly, monthly, quarterly, and Indian FY yearly ranges accurately', () => {
    const anchor = new Date('2026-05-15T12:00:00.000Z');
    expect(resolveReportDateRange({ period: 'daily', anchorDate: anchor }).label).toBe('2026-05-15');
    expect(resolveReportDateRange({ period: 'monthly', anchorDate: anchor }).label).toBe('2026-05');
    expect(resolveReportDateRange({ period: 'quarterly', anchorDate: anchor }).label).toBe('Q2 2026');
    expect(resolveReportDateRange({ period: 'yearly', anchorDate: anchor }).label).toBe('FY 2026-27');

    // Jan-Mar belongs to prior Indian FY
    const jan = new Date('2027-02-10T12:00:00.000Z');
    expect(resolveReportDateRange({ period: 'yearly', anchorDate: jan }).label).toBe('FY 2026-27');
  });

  it('validates expense and payment schemas strictly', () => {
    expect(
      createExpenseSchema.safeParse({ category: 'Rent', amount: '15000', paymentMethod: 'BANK' })
        .success
    ).toBe(true);
    expect(
      createExpenseSchema.safeParse({ category: 'Rent', amount: '0', paymentMethod: 'CASH' }).success
    ).toBe(false);
    expect(
      createPartyPaymentSchema.safeParse({
        partyId: 'p1',
        direction: 'RECEIPT',
        paymentMethod: 'BANK',
        amount: '500',
        allocations: [{ salesInvoiceId: 'inv1', amount: '500' }],
      }).success
    ).toBe(true);
    expect(
      createPartyPaymentSchema.safeParse({
        partyId: 'p1',
        direction: 'RECEIPT',
        paymentMethod: 'CASH',
        amount: '0',
      }).success
    ).toBe(false);
  });
});
