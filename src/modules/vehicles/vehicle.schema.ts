import { z } from 'zod';
import { STORAGE_CONFIG } from '../../config/storage';
import { optionalSafeHttpUrlSchema } from '../../utils/validate';

export const vehicleFilterSchema = z.object({
  is_active: z.enum(['true', 'false', '1', '0', 'all']).optional(),
  search: z.string().trim().optional(),
});

export const createVehicleSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'code wajib diisi')
    .max(30)
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(1, 'name wajib diisi').max(100),
  img_url: optionalSafeHttpUrlSchema('img_url'),
  is_active: z.boolean().optional().default(true),
});

export const updateVehicleSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1, 'code tidak boleh kosong')
      .max(30)
      .transform((v) => v.toUpperCase())
      .optional(),
    name: z.string().trim().min(1, 'name tidak boleh kosong').max(100).optional(),
    img_url: optionalSafeHttpUrlSchema('img_url'),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export const requestVehicleImageUploadUrlSchema = z.object({
  vehicleId: z.string().uuid('vehicleId wajib diisi dan harus berupa format UUID yang valid'),
  fileName: z.string().trim().optional(),
  contentType: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase())
    .refine(
      (v) => (STORAGE_CONFIG.ALLOWED_MIME_TYPES as readonly string[]).includes(v),
      `Tipe file tidak didukung. Tipe yang diizinkan: ${STORAGE_CONFIG.ALLOWED_MIME_TYPES.join(', ')}`,
    ),
  fileSize: z
    .number()
    .positive('fileSize wajib diisi dalam satuan bytes dan harus lebih besar dari 0')
    .max(
      STORAGE_CONFIG.MAX_FILE_SIZE_BYTES,
      `Ukuran file melebihi batas maksimum ${STORAGE_CONFIG.MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB (${STORAGE_CONFIG.MAX_FILE_SIZE_BYTES} bytes)`,
    ),
});

export const confirmVehicleImageUploadSchema = z.object({
  vehicleId: z.string().uuid('vehicleId wajib diisi dan harus berupa format UUID yang valid'),
  path: z.string().trim().min(1, 'path wajib diisi'),
});

export type VehicleFilterDTO = z.infer<typeof vehicleFilterSchema>;
export type CreateVehicleDTO = z.infer<typeof createVehicleSchema>;
export type UpdateVehicleDTO = z.infer<typeof updateVehicleSchema>;
export type RequestVehicleImageUploadUrlDTO = z.infer<typeof requestVehicleImageUploadUrlSchema>;
export type ConfirmVehicleImageUploadDTO = z.infer<typeof confirmVehicleImageUploadSchema>;
