import { z } from 'zod';

export const filmProductFilterSchema = z.object({
  brand: z.string().trim().optional(),
  is_active: z.enum(['true', 'false', '1', '0', 'all']).optional(),
  search: z.string().trim().optional(),
});

export const createFilmProductSchema = z.object({
  brand: z
    .string()
    .trim()
    .min(1, 'brand wajib diisi')
    .max(50)
    .transform((v) => v.toUpperCase()),
  type_code: z
    .string()
    .trim()
    .min(1, 'type_code wajib diisi')
    .max(30)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().max(100).optional().nullable(),
  is_active: z.boolean().optional().default(true),
});

export const updateFilmProductSchema = z
  .object({
    brand: z
      .string()
      .trim()
      .min(1, 'brand tidak boleh kosong')
      .max(50)
      .transform((v) => v.toUpperCase())
      .optional(),
    type_code: z
      .string()
      .trim()
      .min(1, 'type_code tidak boleh kosong')
      .max(30)
      .transform((v) => v.toUpperCase())
      .optional(),
    name: z.string().trim().max(100).optional().nullable(),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export type FilmProductFilterDTO = z.infer<typeof filmProductFilterSchema>;
export type CreateFilmProductDTO = z.infer<typeof createFilmProductSchema>;
export type UpdateFilmProductDTO = z.infer<typeof updateFilmProductSchema>;
