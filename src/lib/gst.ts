export interface GstSplitResult {
  taxablePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  totalGstPaise: bigint;
  lineTotalPaise: bigint;
}

/**
 * Convert a percentage GST rate (including fractional rates like 0.25, 1.5, 3, 5, 12, 18, 28)
 * into exact integer basis points (1% = 100 bps) without floating-point drift.
 */
export function gstRateToBasisPoints(gstRatePercent: number | string): bigint {
  const cleaned = String(gstRatePercent).trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Invalid GST rate percent: "${gstRatePercent}"`);
  }
  const [whole, frac = ''] = cleaned.split('.');
  return BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2));
}

/**
 * Compute Indian GST split in exact integer paise (BigInt).
 * - Tax-inclusive (standard retail MRP/POS): extracts taxable value and GST from line total.
 * - Tax-exclusive (standard B2B/purchase): adds GST on top of taxable value.
 * - Intra-state splits GST evenly into CGST + SGST (odd 1 paise goes to CGST).
 * - Inter-state puts full GST into IGST.
 * - Supports fractional rates (e.g. 0.25%, 1.5%, 3%) via exact basis points.
 */
export function computeGstBreakup(params: {
  baseAmountPaise: bigint;
  gstRatePercent: number | string;
  isTaxInclusive: boolean;
  isInterState: boolean;
  gstEnabled: boolean;
}): GstSplitResult {
  const { baseAmountPaise, gstRatePercent, isTaxInclusive, isInterState, gstEnabled } = params;
  if (baseAmountPaise < 0n) {
    throw new Error('GST base amount cannot be negative.');
  }

  const rateBps = gstRateToBasisPoints(gstRatePercent);
  if (!gstEnabled || rateBps <= 0n || baseAmountPaise === 0n) {
    return {
      taxablePaise: baseAmountPaise,
      cgstPaise: 0n,
      sgstPaise: 0n,
      igstPaise: 0n,
      totalGstPaise: 0n,
      lineTotalPaise: baseAmountPaise,
    };
  }

  const denom = 10000n;
  let taxablePaise: bigint;
  let totalGstPaise: bigint;
  let lineTotalPaise: bigint;

  if (isTaxInclusive) {
    lineTotalPaise = baseAmountPaise;
    const totalFactor = denom + rateBps;
    taxablePaise = (baseAmountPaise * denom + totalFactor / 2n) / totalFactor;
    totalGstPaise = lineTotalPaise - taxablePaise;
  } else {
    taxablePaise = baseAmountPaise;
    totalGstPaise = (taxablePaise * rateBps + denom / 2n) / denom;
    lineTotalPaise = taxablePaise + totalGstPaise;
  }

  if (isInterState) {
    return {
      taxablePaise,
      cgstPaise: 0n,
      sgstPaise: 0n,
      igstPaise: totalGstPaise,
      totalGstPaise,
      lineTotalPaise,
    };
  }

  const sgstPaise = totalGstPaise / 2n;
  const cgstPaise = totalGstPaise - sgstPaise;
  return {
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise: 0n,
    totalGstPaise,
    lineTotalPaise,
  };
}

function extractGstinStateCode(gstin?: string | null): string | null {
  const clean = (gstin ?? '').trim().toUpperCase();
  if (/^[0-9]{2}[A-Z0-9]{13}$/.test(clean)) {
    return clean.slice(0, 2);
  }
  return null;
}

/**
 * Determine inter-state vs intra-state GST supply.
 * Prefers the authoritative 2-digit GSTIN state codes when both are present,
 * falling back to normalized state name comparison.
 */
export function isInterStateSupply(
  shopState: string,
  partyState?: string | null,
  options?: { shopGstin?: string | null; partyGstin?: string | null }
): boolean {
  const shopCode = extractGstinStateCode(options?.shopGstin);
  const partyCode = extractGstinStateCode(options?.partyGstin);
  if (shopCode && partyCode) {
    return shopCode !== partyCode;
  }

  const s = shopState.trim().toLowerCase();
  const p = (partyState ?? '').trim().toLowerCase();
  if (!s || !p) return false;
  return s !== p;
}
