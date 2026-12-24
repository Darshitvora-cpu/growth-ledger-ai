export function rupeesToPaise(input: string | number): bigint {
  const cleaned = typeof input === 'number' ? String(input) : input.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return 0n;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error(`Invalid rupee amount: "${input}"`);
  }
  const [whole, frac = ''] = cleaned.split('.');
  return BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2));
}

export function paiseToRupeesInput(paise: bigint | string): string {
  const val = typeof paise === 'bigint' ? paise : BigInt(paise);
  const abs = val < 0n ? -val : val;
  const whole = abs / 100n;
  const frac = String(abs % 100n).padStart(2, '0');
  return `${whole}.${frac}`;
}

export function formatINR(paise: bigint | number): string {
  const val = typeof paise === 'bigint' ? paise : BigInt(Math.round(paise));
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const rupees = Number(abs / 100n).toLocaleString('en-IN');
  const rem = String(Number(abs % 100n)).padStart(2, '0');
  return `${neg ? '-' : ''}₹${rupees}.${rem}`;
}

export function qtyToMilli(input: string | number): bigint {
  const cleaned = typeof input === 'number' ? String(input) : input.trim();
  if (!cleaned) return 0n;
  if (!/^\d+(\.\d{1,3})?$/.test(cleaned)) {
    throw new Error(`Invalid quantity: "${input}"`);
  }
  const [whole, frac = ''] = cleaned.split('.');
  return BigInt(whole) * 1000n + BigInt((frac + '000').slice(0, 3));
}

export function formatQty(milli: bigint | number, unit?: string): string {
  const val = typeof milli === 'bigint' ? milli : BigInt(Math.round(milli));
  const whole = val / 1000n;
  const rem = Number(val % 1000n);
  const num = rem > 0 ? `${whole}.${String(rem).padStart(3, '0').replace(/0+$/, '')}` : String(whole);
  return unit ? `${num} ${unit}` : num;
}

export type StockAlertStatus = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK';

export function getStockAlertStatus(currentMilli: bigint, minMilli: bigint): StockAlertStatus {
  if (currentMilli <= 0n) return 'OUT_OF_STOCK';
  if (minMilli > 0n && currentMilli <= minMilli) return 'LOW_STOCK';
  return 'IN_STOCK';
}

export type BalanceDirection = 'RECEIVABLE' | 'PAYABLE' | 'SETTLED';

export function formatPartyBalance(signedPaise: bigint | string): {
  text: string;
  direction: BalanceDirection;
} {
  const val = typeof signedPaise === 'bigint' ? signedPaise : BigInt(signedPaise);
  if (val > 0n) return { text: `${formatINR(val)} DR`, direction: 'RECEIVABLE' };
  if (val < 0n) return { text: `${formatINR(-val)} CR`, direction: 'PAYABLE' };
  return { text: '₹0.00', direction: 'SETTLED' };
}
