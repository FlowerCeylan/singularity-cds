import { z } from 'zod';

export const createRootSchema = z.object({
  absPath: z.string().trim().min(1, 'Directory path is required'),
  label: z.string().trim().min(1).max(120).optional(),
});

export const scanRequestSchema = z.object({
  force: z.boolean().optional().default(false),
});

export const updatePressingSchema = z.object({
  vinylColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, 'Must be a valid hex color')
    .optional(),
  catalogNumber: z.string().trim().max(64).optional(),
  label: z.string().trim().max(120).optional(),
  dominantColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Must be a valid hex color')
    .optional(),
});

export const albumsQuerySchema = z.object({
  source: z.enum(['all', 'local', 'netease']).optional().default('all'),
  q: z.string().optional().default(''),
});

export const neteaseCookieLoginSchema = z.object({
  cookie: z.string().trim().min(10, '请输入有效的 MUSIC_U Cookie'),
});

export const neteaseSettingsSchema = z.object({
  preferredLevel: z.enum(['hires', 'lossless', 'exhigh', 'standard']),
});

