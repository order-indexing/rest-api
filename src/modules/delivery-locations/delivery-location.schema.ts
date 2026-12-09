import { z } from 'zod';

export const createDeliveryLocationSchema = z.object({
  name: z.string().trim().min(1, 'Nama lokasi wajib diisi').max(150),
  address: z.string().trim().optional().nullable(),
  latitude: z.number().optional().nullable(),
  longitude: z.number().optional().nullable(),
  phone_number: z.string().trim().max(30).optional().nullable(),
  is_active: z.boolean().optional().default(true),
});

export const updateDeliveryLocationSchema = z
  .object({
    name: z.string().trim().min(1, 'Nama lokasi tidak boleh kosong').max(150).optional(),
    address: z.string().trim().optional().nullable(),
    latitude: z.number().optional().nullable(),
    longitude: z.number().optional().nullable(),
    phone_number: z.string().trim().max(30).optional().nullable(),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export type CreateDeliveryLocationDTO = z.infer<typeof createDeliveryLocationSchema>;
export type UpdateDeliveryLocationDTO = z.infer<typeof updateDeliveryLocationSchema>;
