import { describe, expect, it } from 'vitest';
import { hasPermission } from '@/lib/permissions';
import { createShopSchema, registerSchema } from '@/lib/validation';

describe('Stage 1 Unit: Permissions & Validation', () => {
  it('enforces strict role permissions between Owner and Cashier', () => {
    expect(hasPermission('OWNER', 'AI_EXPENSE_CONFIRM')).toBe(true);
    expect(hasPermission('OWNER', 'STAFF_MANAGE')).toBe(true);
    expect(hasPermission('CASHIER', 'AI_SALE_CONFIRM')).toBe(true);
    expect(hasPermission('CASHIER', 'REPORTS_PROFIT_READ')).toBe(false);
    expect(hasPermission('CASHIER', 'AI_EXPENSE_CONFIRM')).toBe(false);
  });

  it('validates Indian mobile, GSTIN, and shop schema', () => {
    expect(
      registerSchema.safeParse({
        fullName: 'Rajesh Sharma',
        mobile: '9820451230',
        email: 'rajesh@shop.in',
        password: 'Password123',
      }).success
    ).toBe(true);

    expect(
      createShopSchema.safeParse({
        name: 'Shree Kirana',
        state: 'Maharashtra',
        gstin: '27AABCS1429B1ZS',
        costingMethod: 'FIFO',
        language: 'hi',
      }).success
    ).toBe(true);

    expect(
      createShopSchema.safeParse({
        name: 'Shree Kirana',
        state: 'Maharashtra',
        gstin: 'BADGST',
      }).success
    ).toBe(false);
  });
});
