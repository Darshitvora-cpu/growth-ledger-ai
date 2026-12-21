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
