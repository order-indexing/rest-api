import { z } from 'zod';

export const createCounterSchema = z.object({
  type: z.enum(['WAREHOUSE', 'PDC'], { message: 'type harus WAREHOUSE atau PDC' }),
  code: z.string().trim().min(1, 'code wajib diisi').max(30),
  name: z.string().trim().min(1, 'name wajib diisi').max(150),
  location_id: z.string().uuid('location_id harus berupa UUID valid'),
  is_active: z.boolean().optional().default(true),
});

export const updateCounterSchema = z
  .object({
    type: z.enum(['WAREHOUSE', 'PDC'], { message: 'type harus WAREHOUSE atau PDC' }).optional(),
    code: z.string().trim().min(1, 'code tidak boleh kosong').max(30).optional(),
    name: z.string().trim().min(1, 'name tidak boleh kosong').max(150).optional(),
    location_id: z.string().uuid('location_id harus berupa UUID valid').optional(),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export type CreateCounterDTO = z.infer<typeof createCounterSchema>;
export type UpdateCounterDTO = z.infer<typeof updateCounterSchema>;
