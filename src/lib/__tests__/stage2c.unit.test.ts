import { describe, expect, it } from 'vitest';
import {
  AccountingError,
  assertBalancedJournalLines,
  CANONICAL_COA_CODES,
  DEFAULT_CHART_OF_ACCOUNTS,
  resolveLegacyPartyCodeToCanonical,
} from '@/lib/accounting';
import { computeGstBreakup, gstRateToBasisPoints, isInterStateSupply } from '@/lib/gst';
import { computeLineCostPaise, computeWeightedUnitCostPaise } from '@/lib/inventory';

describe('Milestone 2C Unit Tests — Canonical 17-Account CoA, GL, GST & Costing Math', () => {
  it('defines exactly 17 unique canonical accounts with zero code collisions', () => {
    expect(DEFAULT_CHART_OF_ACCOUNTS).toHaveLength(17);
    const codes = new Set(DEFAULT_CHART_OF_ACCOUNTS.map((a) => a.code));
    expect(codes.size).toBe(17);

    expect(CANONICAL_COA_CODES.ACCOUNTS_RECEIVABLE).toBe('1100');
    expect(CANONICAL_COA_CODES.INVENTORY).toBe('1200');
    expect(CANONICAL_COA_CODES.ACCOUNTS_PAYABLE).toBe('2001');
    expect(CANONICAL_COA_CODES.OUTPUT_GST).toBe('2100');
    expect(CANONICAL_COA_CODES.OWNERS_CAPITAL).toBe('3001');

    // Legacy Milestone 2B compatibility map
    expect(resolveLegacyPartyCodeToCanonical('1200', 'PARTY')).toBe('1100');
    expect(resolveLegacyPartyCodeToCanonical('2100', 'PARTY')).toBe('2001');
    expect(resolveLegacyPartyCodeToCanonical('3999', 'OFFSET')).toBe('3001');
    expect(resolveLegacyPartyCodeToCanonical('1100', 'PARTY')).toBe('1100');
  });

  it('validates balanced journal lines and rejects invalid entries', () => {
    expect(
      assertBalancedJournalLines([
        { accountId: 'a', debitPaise: 10050n, creditPaise: 0n },
        { accountId: 'b', debitPaise: 0n, creditPaise: 10050n },
      ])
    ).toEqual({ totalDebit: 10050n, totalCredit: 10050n });

    expect(() =>
      assertBalancedJournalLines([{ accountId: 'a', debitPaise: 100n, creditPaise: 0n }])
    ).toThrow(AccountingError);

    expect(() =>
      assertBalancedJournalLines([
        { accountId: 'a', debitPaise: 100n, creditPaise: 0n },
        { accountId: 'b', debitPaise: 0n, creditPaise: 99n },
      ])
    ).toThrow(/does not balance/i);

    expect(() =>
      assertBalancedJournalLines([
        { accountId: 'a', debitPaise: 50n, creditPaise: 50n },
        { accountId: 'b', debitPaise: 0n, creditPaise: 0n },
      ])
    ).toThrow(AccountingError);
  });

  it('computes exact BigInt GST including odd-paise CGST/SGST, IGST, and fractional rates', () => {
    // Exclusive 5% on ₹1.00 = 5 paise -> CGST 3 paise, SGST 2 paise
    expect(
      computeGstBreakup({
        baseAmountPaise: 100n,
        gstRatePercent: 5,
        isTaxInclusive: false,
        isInterState: false,
        gstEnabled: true,
      })
    ).toEqual({
      taxablePaise: 100n,
      cgstPaise: 3n,
      sgstPaise: 2n,
      igstPaise: 0n,
      totalGstPaise: 5n,
      lineTotalPaise: 105n,
    });

    // Tax-inclusive 18% on ₹118.00 -> taxable ₹100.00, IGST ₹18.00
    expect(
      computeGstBreakup({
        baseAmountPaise: 11800n,
        gstRatePercent: 18,
        isTaxInclusive: true,
        isInterState: true,
        gstEnabled: true,
      })
    ).toEqual({
      taxablePaise: 10000n,
      cgstPaise: 0n,
      sgstPaise: 0n,
      igstPaise: 1800n,
      totalGstPaise: 1800n,
      lineTotalPaise: 11800n,
    });

    // Fractional rate 0.25% (diamonds/rough) and 1.5%
    expect(gstRateToBasisPoints(0.25)).toBe(25n);
    const frac = computeGstBreakup({
      baseAmountPaise: 100000n,
      gstRatePercent: 0.25,
      isTaxInclusive: false,
      isInterState: true,
      gstEnabled: true,
    });
    expect(frac.igstPaise).toBe(250n);
    expect(frac.lineTotalPaise).toBe(100250n);

    // GST disabled (Composition/Unregistered)
    expect(
      computeGstBreakup({
        baseAmountPaise: 10000n,
        gstRatePercent: 18,
        isTaxInclusive: true,
        isInterState: false,
        gstEnabled: false,
      }).totalGstPaise
    ).toBe(0n);

    // Inter-state prefers GSTIN 2-digit state codes when both are valid
    expect(
      isInterStateSupply('Maharashtra', 'Maharashtra', {
        shopGstin: '27AABCS1429B1ZS',
        partyGstin: '24AABCS1429B1ZS',
      })
    ).toBe(true);
    expect(
      isInterStateSupply('MH', 'Maharashtra', {
        shopGstin: '27AABCS1429B1ZS',
        partyGstin: '27XYZAB1234C1Z9',
      })
    ).toBe(false);
    expect(isInterStateSupply('Maharashtra', 'Gujarat')).toBe(true);
  });

  it('computes exact milli-unit line and weighted-average unit costs', () => {
    expect(computeLineCostPaise(2500n, 10000n)).toBe(25000n);
    expect(computeWeightedUnitCostPaise(25000n, 2500n)).toBe(10000n);
  });
});
