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
