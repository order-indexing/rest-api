import { z } from 'zod';
import { STORAGE_CONFIG } from '../../config/storage';
import { optionalSafeHttpUrlSchema } from '../../utils/validate';

export const inventoryItemFilterSchema = z.object({
  is_active: z.enum(['true', 'false', '1', '0', 'all']).optional(),
  search: z.string().trim().optional(),
});

export const createInventoryItemSchema = z.object({
  name: z.string().trim().min(1, 'name wajib diisi').max(150),
  unit: z.string().trim().min(1, 'unit wajib diisi (contoh: pcs, roll, botol)').max(30),
  img_url: optionalSafeHttpUrlSchema('img_url'),
  is_active: z.boolean().optional().default(true),
});

export const updateInventoryItemSchema = z
  .object({
    name: z.string().trim().min(1, 'name tidak boleh kosong').max(150).optional(),
    unit: z.string().trim().min(1, 'unit tidak boleh kosong').max(30).optional(),
    img_url: optionalSafeHttpUrlSchema('img_url'),
    is_active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message: 'Tidak ada data untuk diupdate',
  });

export const requestImageUploadUrlSchema = z.object({
  inventoryId: z.string().uuid('inventoryId wajib diisi dan harus berupa format UUID yang valid'),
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

export const confirmImageUploadSchema = z.object({
  inventoryId: z.string().uuid('inventoryId wajib diisi dan harus berupa format UUID yang valid'),
  path: z.string().trim().min(1, 'path wajib diisi'),
});

export const stockFilterSchema = z.object({
  counter_id: z.string().uuid('counter_id harus berupa UUID valid').optional(),
  inventory_item_id: z.string().uuid('inventory_item_id harus berupa UUID valid').optional(),
});

export const restockWarehouseSchema = z.object({
  quantity: z.number().positive('quantity restok harus lebih besar dari 0'),
  notes: z.string().trim().optional().nullable(),
});

export const usageOutSchema = z.object({
  counter_id: z.string().uuid('counter_id harus berupa UUID valid'),
  quantity: z.number().positive('quantity pemakaian harus lebih besar dari 0'),
  notes: z.string().trim().optional().nullable(),
});

export const adjustmentStockSchema = z.object({
  counter_id: z.string().uuid('counter_id harus berupa UUID valid'),
  quantity_delta: z.number().refine((v) => v !== 0, 'quantity_delta tidak boleh 0'),
  notes: z.string().trim().min(3, 'notes alasan penyesuaian minimal 3 karakter'),
});

export const movementsQuerySchema = z.object({
  counter_id: z.string().uuid('counter_id harus berupa UUID valid').optional(),
  movement_type: z
    .enum(['RESTOCK_IN', 'ORDER_OUT', 'ORDER_IN', 'USAGE_OUT', 'ADJUSTMENT'])
    .optional(),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
});

export type InventoryItemFilterDTO = z.infer<typeof inventoryItemFilterSchema>;
export type CreateInventoryItemDTO = z.infer<typeof createInventoryItemSchema>;
export type UpdateInventoryItemDTO = z.infer<typeof updateInventoryItemSchema>;
export type RequestImageUploadUrlDTO = z.infer<typeof requestImageUploadUrlSchema>;
export type ConfirmImageUploadDTO = z.infer<typeof confirmImageUploadSchema>;
export type StockFilterDTO = z.infer<typeof stockFilterSchema>;
export type RestockWarehouseDTO = z.infer<typeof restockWarehouseSchema>;
export type UsageOutDTO = z.infer<typeof usageOutSchema>;
export type AdjustmentStockDTO = z.infer<typeof adjustmentStockSchema>;
export type MovementsQueryDTO = z.infer<typeof movementsQuerySchema>;
