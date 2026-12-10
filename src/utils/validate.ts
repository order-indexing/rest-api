import { z, ZodType } from 'zod';
import { AppError } from '../middlewares/error.middleware';

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertUuid(value: string | undefined, label = 'id'): string {
  if (!value || !UUID_REGEX.test(value)) {
    throw new AppError(400, `${label} harus berupa UUID yang valid`);
  }
  return value;
}

export function parseOrThrow<T>(schema: ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(400, 'Validasi gagal', parsed.error.issues);
  }
  return parsed.data;
}

export function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Optional URL schema enforcing http/https when a non-empty string is supplied. */
export function optionalSafeHttpUrlSchema(fieldName: string) {
  return z
    .string()
    .trim()
    .refine((v) => v === '' || isSafeHttpUrl(v), {
      message: `${fieldName} harus berupa URL http atau https yang valid`,
    })
    .optional()
    .nullable();
}

/** Sanitize user search text before interpolating into PostgREST `.or()` / `.ilike()` filters. */
export function sanitizePostgrestSearch(raw: string, maxLength = 100): string {
  return raw
    .trim()
    .slice(0, maxLength)
    .replace(/[,()."*]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_')
    .replace(/\s+/g, ' ')
    .trim();
}
