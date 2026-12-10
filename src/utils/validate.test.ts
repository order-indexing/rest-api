import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { assertUuid, parseOrThrow, sanitizePostgrestSearch } from './validate';
import { AppError } from '../middlewares/error.middleware';

describe('validate utilities', () => {
  it('assertUuid accepts valid v4 UUID and rejects malformed IDs', () => {
    const valid = '11111111-1111-4111-8111-111111111111';
    expect(assertUuid(valid, 'Order ID')).toBe(valid);
    expect(() => assertUuid('not-a-uuid', 'Order ID')).toThrow(AppError);
    expect(() => assertUuid(undefined, 'Order ID')).toThrow(
      'Order ID harus berupa UUID yang valid',
    );
  });

  it('parseOrThrow maps Zod v4 issues into 400 AppError', () => {
    const schema = z.object({ qty: z.number().int().positive() });
    expect(parseOrThrow(schema, { qty: 3 })).toEqual({ qty: 3 });

    try {
      parseOrThrow(schema, { qty: -1 });
      expect.unreachable('should throw');
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).statusCode).toBe(400);
      expect(Array.isArray((err as AppError).details)).toBe(true);
    }
  });

  it('sanitizePostgrestSearch strips PostgREST filter operators and escapes wildcards', () => {
    expect(sanitizePostgrestSearch('  box,status.eq.(hack)%_test\\"*  ')).toBe(
      'box status eq hack \\%\\_test\\\\',
    );
    expect(sanitizePostgrestSearch('a,b.c(d)e%f_g\\*h"i')).toBe('a b c d e\\%f\\_g\\\\ h i');
    expect(sanitizePostgrestSearch('a'.repeat(150)).length).toBeLessThanOrEqual(100);
    expect(sanitizePostgrestSearch(',()."*   ')).toBe('');
  });
});
