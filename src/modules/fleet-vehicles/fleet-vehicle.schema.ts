import { z } from 'zod';

export const fleetVehicleFilterSchema = z.object({
  is_active: z.enum(['true', 'false', '1', '0', 'all']).optional(),
  search: z.string().trim().optional(),
});

export const createFleetVehicleSchema = z.object({
  plate_number: z
    .string()
    .trim()
    .min(1, 'plate_number wajib diisi')
    .max(20)
    .transform((v) => v.toUpperCase()),
  vehicle_type: z.string().trim().min(1, 'vehicle_type wajib diisi').max(50),
  capacity_description: z.string().trim().max(100).optional().nullable(),
  is_active: z.boolean().optional().default(true),
});

export const updateFleetVehicleSchema = z
  .object({
    plate_number: z
      .string()
      .trim()
      .min(1, 'plate_number tidak boleh kosong')
      .max(20)
      .transform((v) => v.toUpperCase())
      .optional(),
    vehicle_type: z.string().trim().min(1, 'vehicle_type tidak boleh kosong').max(50).optional(),
    capacity_description: z.string().trim().max(100).optional().nullable(),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export type FleetVehicleFilterDTO = z.infer<typeof fleetVehicleFilterSchema>;
export type CreateFleetVehicleDTO = z.infer<typeof createFleetVehicleSchema>;
export type UpdateFleetVehicleDTO = z.infer<typeof updateFleetVehicleSchema>;
