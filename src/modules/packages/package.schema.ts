import { z } from 'zod';

export const packageFilterSchema = z.object({
  counter_id: z.string().uuid('counter_id harus berupa UUID valid').optional(),
  vehicle_id: z.string().uuid('vehicle_id harus berupa UUID valid').optional(),
  is_active: z.enum(['true', 'false', '1', '0', 'all']).optional(),
  search: z.string().trim().optional(),
});

export const createPositionInputSchema = z.object({
  position_name: z.string().trim().min(1, 'position_name wajib diisi').max(100),
  quantity_per_unit: z.number().int().positive('quantity_per_unit harus > 0').optional().default(1),
  film_product_id: z.string().uuid('film_product_id harus berupa UUID valid'),
  sort_order: z.number().int().optional(),
  is_active: z.boolean().optional().default(true),
});

export const createPackageSchema = z.object({
  counter_id: z.string().uuid('counter_id wajib diisi dan harus berupa UUID valid'),
  vehicle_id: z.string().uuid('vehicle_id wajib diisi dan harus berupa UUID valid'),
  name: z.string().trim().min(1, 'name wajib diisi').max(100),
  is_active: z.boolean().optional().default(true),
  positions: z.array(createPositionInputSchema).optional(),
});

export const updatePackageSchema = z
  .object({
    counter_id: z.string().uuid('counter_id harus berupa UUID valid').optional(),
    vehicle_id: z.string().uuid('vehicle_id harus berupa UUID valid').optional(),
    name: z.string().trim().min(1, 'name tidak boleh kosong').max(100).optional(),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export const updatePositionSchema = z
  .object({
    position_name: z.string().trim().min(1, 'position_name tidak boleh kosong').max(100).optional(),
    quantity_per_unit: z
      .number()
      .int()
      .positive('quantity_per_unit harus lebih besar dari 0')
      .optional(),
    film_product_id: z.string().uuid('film_product_id harus berupa UUID valid').optional(),
    sort_order: z.number().int().optional(),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export type PackageFilterDTO = z.infer<typeof packageFilterSchema>;
export type CreatePackageDTO = z.infer<typeof createPackageSchema>;
export type UpdatePackageDTO = z.infer<typeof updatePackageSchema>;
export type CreatePositionDTO = z.infer<typeof createPositionInputSchema>;
export type UpdatePositionDTO = z.infer<typeof updatePositionSchema>;
