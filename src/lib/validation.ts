import { z } from 'zod';
import { SHOP_ROLES } from './permissions';

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
export const MOBILE_REGEX = /^(\+91[\s-]?)?[6-9]\d{9}$/;

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required.').max(120),
  mobile: z
    .string()
    .trim()
    .refine((v) => MOBILE_REGEX.test(v.replace(/\s+/g, '')), 'Enter a valid 10-digit Indian mobile number.'),
  email: z.string().trim().email('Enter a valid email address.').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').toLowerCase(),
  password: z.string().min(1, 'Password is required.'),
});

export const createShopSchema = z.object({
  name: z.string().trim().min(2, 'Shop name is required.').max(150),
  category: z.string().trim().min(2).max(80).default('Grocery & Kirana'),
  state: z.string().trim().min(2, 'State is required.').max(80),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .default('')
    .refine((v) => !v || GSTIN_REGEX.test(v), 'Enter a valid 15-character GSTIN or leave blank.'),
  costingMethod: z.enum(['FIFO', 'WEIGHTED_AVERAGE']).default('FIFO'),
  language: z.enum(['en', 'hi', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'ml', 'pa']).default('hi'),
});

export const addStaffSchema = z.object({
  fullName: z.string().trim().min(2, 'Staff name is required.').max(120),
  mobile: z
    .string()
    .trim()
    .refine((v) => MOBILE_REGEX.test(v.replace(/\s+/g, '')), 'Enter a valid 10-digit mobile number.'),
  email: z.string().trim().email('Enter a valid email address.').toLowerCase(),
  password: z.string().min(8, 'Temporary password must be at least 8 characters.').max(128),
  role: z.enum(SHOP_ROLES).refine((r) => r !== 'OWNER', 'Select Manager, Cashier, Inventory Staff, or Accountant.'),
});

export const PRODUCT_UNITS = [
  'pcs',
  'kg',
  'g',
  'L',
  'ml',
  'pkt',
  'box',
  'strips',
  'btl',
  'dozen',
  'pair',
] as const;

export const GST_RATES = [0, 5, 12, 18, 28] as const;

const moneySchema = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.replace(/[₹,\s]/g, '').trim() || '0'))
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), 'Enter a valid non-negative rupee amount.');

const qtySchema = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim() || '0'))
  .refine((v) => /^\d+(\.\d{1,3})?$/.test(v), 'Enter a valid non-negative quantity.');

export const createProductCategorySchema = z.object({
  name: z.string().trim().min(2, 'Category name is required.').max(60),
});

export const createProductSchema = z.object({
  name: z.string().trim().min(2, 'Product name is required.').max(150),
  categoryName: z.string().trim().min(2, 'Category is required.').max(60).default('General'),
  sku: z.string().trim().max(60).optional().default(''),
  barcode: z.string().trim().max(64).optional().default(''),
  unit: z.enum(PRODUCT_UNITS).default('pcs'),
  purchasePrice: moneySchema.optional().default('0'),
  sellingPrice: moneySchema.refine((v) => Number(v) > 0, 'Selling price must be greater than zero.'),
  gstRatePercent: z.coerce
    .number()
    .int()
    .refine((n) => (GST_RATES as readonly number[]).includes(n), 'GST rate must be 0, 5, 12, 18, or 28%.'),
  hsnCode: z
    .string()
    .trim()
    .regex(/^(\d{4,8})?$/, 'HSN code must be 4 to 8 digits.')
    .optional()
    .default(''),
  taxInclusive: z.boolean().default(true),
  openingStock: qtySchema.optional().default('0'),
  minStock: qtySchema.optional().default('0'),
});

export const updateProductSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  categoryName: z.string().trim().min(2).max(60).optional(),
  barcode: z.string().trim().max(64).optional(),
  unit: z.enum(PRODUCT_UNITS).optional(),
  purchasePrice: moneySchema.optional(),
  sellingPrice: moneySchema.refine((v) => Number(v) > 0, 'Selling price must be greater than zero.').optional(),
  gstRatePercent: z.coerce
    .number()
    .int()
    .refine((n) => (GST_RATES as readonly number[]).includes(n), 'GST rate must be 0, 5, 12, 18, or 28%.')
    .optional(),
  hsnCode: z.string().trim().regex(/^(\d{4,8})?$/, 'HSN code must be 4 to 8 digits.').optional(),
  taxInclusive: z.boolean().optional(),
  minStock: qtySchema.optional(),
  isActive: z.boolean().optional(),
});

export const PARTY_TYPES = ['CUSTOMER', 'SUPPLIER', 'BOTH'] as const;
export const OPENING_DIRECTIONS = ['NONE', 'RECEIVABLE', 'PAYABLE'] as const;

export function normalizeIndianMobile(input: string): string {
  const compact = input.replace(/[\s-]/g, '').trim();
  if (!compact) return '';
  if (compact.startsWith('+91')) return compact.slice(3);
  if (compact.length === 12 && compact.startsWith('91')) return compact.slice(2);
  return compact;
}

const optionalMobileSchema = z
  .string()
  .trim()
  .optional()
  .default('')
  .transform((v) => normalizeIndianMobile(v))
  .refine((v) => !v || /^[6-9]\d{9}$/.test(v), 'Enter a valid 10-digit Indian mobile number.');

const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .optional()
  .default('')
  .refine((v) => !v || z.string().email().safeParse(v).success, 'Enter a valid email address.');

const optionalGstinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .optional()
  .default('')
  .refine((v) => !v || GSTIN_REGEX.test(v), 'Enter a valid 15-character GSTIN or leave blank.');

const optionalDateSchema = z
  .string()
  .trim()
  .optional()
  .default('')
  .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Opening balance date must be YYYY-MM-DD.');

export const createPartySchema = z
  .object({
    partyType: z.enum(PARTY_TYPES),
    name: z.string().trim().min(2, 'Contact name is required.').max(120),
    businessName: z.string().trim().max(150).optional().default(''),
    mobile: optionalMobileSchema,
    email: optionalEmailSchema,
    address: z.string().trim().max(300).optional().default(''),
    state: z.string().trim().max(80).optional().default(''),
    gstin: optionalGstinSchema,
    creditLimit: moneySchema.optional().default('0'),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional().default(0),
    notes: z.string().trim().max(400).optional().default(''),
    openingBalanceAmount: moneySchema.optional().default('0'),
    openingBalanceDirection: z.enum(OPENING_DIRECTIONS).optional().default('NONE'),
    openingBalanceDate: optionalDateSchema,
  })
  .refine(
    (d) => !(Number(d.openingBalanceAmount) > 0 && d.openingBalanceDirection === 'NONE'),
    'Select Receivable (To Receive) or Payable (To Pay) for a non-zero opening balance.'
  );

export const updatePartySchema = z
  .object({
    partyType: z.enum(PARTY_TYPES).optional(),
    name: z.string().trim().min(2, 'Contact name is required.').max(120).optional(),
    businessName: z.string().trim().max(150).optional(),
    mobile: optionalMobileSchema.optional(),
    email: optionalEmailSchema.optional(),
    address: z.string().trim().max(300).optional(),
    state: z.string().trim().max(80).optional(),
    gstin: optionalGstinSchema.optional(),
    creditLimit: moneySchema.optional(),
    paymentTermsDays: z.coerce.number().int().min(0).max(365).optional(),
    notes: z.string().trim().max(400).optional(),
    openingBalanceAmount: moneySchema.optional(),
    openingBalanceDirection: z.enum(OPENING_DIRECTIONS).optional(),
    openingBalanceDate: optionalDateSchema.optional(),
  })
  .refine(
    (d) =>
      !(
        d.openingBalanceAmount !== undefined &&
        Number(d.openingBalanceAmount) > 0 &&
        d.openingBalanceDirection === 'NONE'
      ),
    'Select Receivable (To Receive) or Payable (To Pay) for a non-zero opening balance.'
  );

export const PURCHASE_PAYMENT_METHODS = ['CASH', 'BANK', 'CREDIT', 'PARTIAL'] as const;
export const PURCHASE_RETURN_SETTLEMENTS = ['PAYABLE_ADJUSTMENT', 'CASH', 'BANK'] as const;

export const purchaseItemInputSchema = z.object({
  productId: z.string().trim().min(1, 'Select a product.'),
  quantity: qtySchema.refine((v) => !/^0+(\.0+)?$/.test(v), 'Quantity must be greater than zero.'),
  unitCostExGst: moneySchema.refine(
    (v) => !/^0+(\.0+)?$/.test(v),
    'Unit purchase price must be greater than zero.'
  ),
  batchNumber: z.string().trim().max(60).optional().default(''),
  expiryDate: optionalDateSchema,
});

export const createPurchaseSchema = z.object({
  supplierId: z.string().trim().optional().nullable(),
  supplierName: z.string().trim().max(120).optional().default(''),
  supplierInvoiceNo: z
    .string()
    .trim()
    .min(1, 'Supplier invoice number is required.')
    .max(80),
  billDate: optionalDateSchema,
  placeOfSupply: z.string().trim().max(80).optional().default(''),
  additionalCost: moneySchema.optional().default('0'),
  paymentMethod: z.enum(PURCHASE_PAYMENT_METHODS).default('CREDIT'),
  cashPaid: moneySchema.optional().default('0'),
  bankPaid: moneySchema.optional().default('0'),
  idempotencyKey: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(400).optional().default(''),
  items: z.array(purchaseItemInputSchema).min(1, 'Add at least one product line item.'),
});

export const updatePurchaseSchema = z.object({
  notes: z.string().trim().max(400).optional(),
  reason: z.string().trim().max(300).optional(),
  // Optional full financial replacement (triggers atomic reversal + repost when unconsumed/unreturned)
  supplierId: z.string().trim().optional().nullable(),
  supplierName: z.string().trim().max(120).optional(),
  supplierInvoiceNo: z.string().trim().min(1).max(80).optional(),
  billDate: optionalDateSchema.optional(),
  placeOfSupply: z.string().trim().max(80).optional(),
  additionalCost: moneySchema.optional(),
  paymentMethod: z.enum(PURCHASE_PAYMENT_METHODS).optional(),
  cashPaid: moneySchema.optional(),
  bankPaid: moneySchema.optional(),
  items: z.array(purchaseItemInputSchema).min(1).optional(),
});

export const createPurchaseReturnSchema = z.object({
  returnDate: optionalDateSchema,
  settlementMethod: z.enum(PURCHASE_RETURN_SETTLEMENTS).default('PAYABLE_ADJUSTMENT'),
  reason: z.string().trim().min(3, 'Enter a reason for the purchase return.').max(300),
  idempotencyKey: z.string().trim().max(120).optional(),
  items: z
    .array(
      z.object({
        purchaseBillItemId: z.string().trim().min(1, 'Select a purchase line item.'),
        quantity: qtySchema.refine(
          (v) => !/^0+(\.0+)?$/.test(v),
          'Return quantity must be greater than zero.'
        ),
      })
    )
    .min(1, 'Select at least one item to return.'),
});

export const SALE_PAYMENT_METHODS = [
  'CASH',
  'UPI',
  'CARD',
  'CREDIT',
  'SPLIT',
  'PARTIAL',
] as const;
export const SALES_RETURN_SETTLEMENTS = ['CASH', 'BANK', 'CREDIT_ADJUSTMENT'] as const;

export const saleItemInputSchema = z.object({
  productId: z.string().trim().min(1, 'Select a product.'),
  quantity: qtySchema.refine((v) => !/^0+(\.0+)?$/.test(v), 'Quantity must be greater than zero.'),
  unitPrice: moneySchema
    .refine((v) => !/^0+(\.0+)?$/.test(v), 'Selling price must be greater than zero.')
    .optional(),
  discountAmount: moneySchema.optional().default('0'),
});

export const createSaleSchema = z.object({
  customerId: z.string().trim().optional().nullable(),
  customerName: z.string().trim().max(120).optional().default(''),
  customerMobile: optionalMobileSchema.optional(),
  placeOfSupply: z.string().trim().max(80).optional().default(''),
  invoiceDate: optionalDateSchema,
  isTaxInclusive: z.boolean().default(true),
  paymentMethod: z.enum(SALE_PAYMENT_METHODS).default('CASH'),
  cashPaid: moneySchema.optional().default('0'),
  bankPaid: moneySchema.optional().default('0'),
  idempotencyKey: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(400).optional().default(''),
  items: z.array(saleItemInputSchema).min(1, 'Add at least one item to the invoice.'),
});

export const createSalesReturnSchema = z.object({
  returnDate: optionalDateSchema,
  settlementMethod: z.enum(SALES_RETURN_SETTLEMENTS).default('CASH'),
  reason: z.string().trim().min(3, 'Enter a reason for the sales return.').max(300),
  idempotencyKey: z.string().trim().max(120).optional(),
  items: z
    .array(
      z.object({
        salesInvoiceItemId: z.string().trim().min(1, 'Select an invoice line item.'),
        quantity: qtySchema.refine(
          (v) => !/^0+(\.0+)?$/.test(v),
          'Return quantity must be greater than zero.'
        ),
      })
    )
    .min(1, 'Select at least one item to return.'),
});

export const EXPENSE_CLASSIFICATIONS = [
  'OPERATING_EXPENSE',
  'FINANCE_COST',
  'CAPEX',
  'OWNER_DRAWINGS',
  'LOAN_PRINCIPAL',
] as const;
export const EXPENSE_PAYMENT_METHODS = ['CASH', 'BANK', 'PAYABLE'] as const;

export const createExpenseSchema = z.object({
  classification: z.enum(EXPENSE_CLASSIFICATIONS).default('OPERATING_EXPENSE'),
  category: z.string().trim().min(2, 'Expense category is required.').max(80),
  vendorName: z.string().trim().max(120).optional().default(''),
  referenceNo: z.string().trim().max(80).optional().default(''),
  description: z.string().trim().max(400).optional().default(''),
  expenseDate: optionalDateSchema,
  amount: moneySchema.refine((v) => !/^0+(\.0+)?$/.test(v), 'Amount must be greater than zero.'),
  gstAmount: moneySchema.optional().default('0'),
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS).default('CASH'),
  idempotencyKey: z.string().trim().max(120).optional(),
});

export const updateExpenseSchema = z.object({
  classification: z.enum(EXPENSE_CLASSIFICATIONS).optional(),
  category: z.string().trim().min(2).max(80).optional(),
  vendorName: z.string().trim().max(120).optional(),
  referenceNo: z.string().trim().max(80).optional(),
  description: z.string().trim().max(400).optional(),
  expenseDate: optionalDateSchema.optional(),
  amount: moneySchema.refine((v) => !/^0+(\.0+)?$/.test(v), 'Amount must be greater than zero.').optional(),
  gstAmount: moneySchema.optional(),
  paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS).optional(),
  reason: z.string().trim().max(300).optional(),
});

export const createPartyPaymentSchema = z.object({
  partyId: z.string().trim().min(1, 'Select a customer or supplier.'),
  direction: z.enum(['RECEIPT', 'PAYMENT']),
  paymentMethod: z.enum(['CASH', 'BANK']),
  paymentDate: optionalDateSchema,
  referenceNo: z.string().trim().max(80).optional().default(''),
  amount: moneySchema.refine((v) => !/^0+(\.0+)?$/.test(v), 'Payment amount must be greater than zero.'),
  notes: z.string().trim().max(400).optional().default(''),
  idempotencyKey: z.string().trim().max(120).optional(),
  allocations: z
    .array(
      z.object({
        salesInvoiceId: z.string().trim().optional(),
        purchaseBillId: z.string().trim().optional(),
        amount: moneySchema.refine((v) => !/^0+(\.0+)?$/.test(v), 'Allocation amount must be positive.'),
      })
    )
    .optional()
    .default([]),
});

export const reverseVoucherSchema = z.object({
  reason: z.string().trim().min(3, 'Enter a reason for reversal.').max(300),
});

export const assistantQuerySchema = z.object({
  message: z.string().trim().min(1, 'Enter or speak a business command.').max(500),
  language: z.string().trim().min(2).max(10).optional(),
  inputMode: z.enum(['TEXT', 'VOICE']).default('TEXT'),
});

export const whatsappPreviewSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('INVOICE'),
    invoiceId: z.string().trim().min(1, 'Invoice ID is required.'),
  }),
  z.object({
    kind: z.literal('CUSTOMER_REMINDER'),
    partyId: z.string().trim().min(1, 'Customer ID is required.'),
  }),
  z.object({
    kind: z.literal('SUPPLIER_REMINDER'),
    partyId: z.string().trim().min(1, 'Supplier ID is required.'),
  }),
]);

export const allocateAdvanceSchema = z.object({
  idempotencyKey: z.string().trim().max(120).optional(),
  allocations: z
    .array(
      z.object({
        salesInvoiceId: z.string().trim().min(1).optional(),
        purchaseBillId: z.string().trim().min(1).optional(),
        amount: z.union([z.string().trim().min(1), z.number().positive()]),
      })
    )
    .min(1, 'At least one invoice allocation is required'),
});

export const reverseAdvanceAllocationSchema = z.object({
  reason: z.string().trim().min(2, 'Reversal reason is required').max(300),
});
