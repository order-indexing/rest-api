import { z } from 'zod';
import { attachmentInputItemSchema } from '@/modules/attachments/attachment.schema';

export const complaintStatusEnum = z.enum([
  'PENDING',
  'WILL_REPLACE',
  'STOCK_ADJUSTMENT',
  'REJECTED',
]);

export const complaintResolutionStatusEnum = z.enum([
  'WILL_REPLACE',
  'STOCK_ADJUSTMENT',
  'REJECTED',
]);

export const createInventoryComplaintSchema = z.object({
  order_id: z.string().uuid('order_id wajib berupa UUID valid'),
  order_inventory_detail_id: z.string().uuid('order_inventory_detail_id wajib berupa UUID valid'),
  quantity_affected: z.number().positive('quantity_affected harus > 0'),
  reason: z.string().trim().min(2, 'reason wajib diisi minimal 2 karakter').max(100),
  notes: z.string().trim().max(1000).nullable().optional(),
  attachments: z
    .array(attachmentInputItemSchema)
    .min(1, 'Lampiran foto bukti wajib disertakan (minimal 1 foto)'),
});

export const inventoryComplaintFilterSchema = z.object({
  counter_id: z.string().uuid('counter_id tidak valid').optional(),
  status: complaintStatusEnum.optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const resolveInventoryComplaintSchema = z.object({
  status: complaintResolutionStatusEnum,
  resolution_notes: z
    .string()
    .trim()
    .min(2, 'resolution_notes wajib diisi minimal 2 karakter')
    .max(1000),
});

export type CreateInventoryComplaintDTO = z.infer<typeof createInventoryComplaintSchema>;
export type InventoryComplaintFilterDTO = z.infer<typeof inventoryComplaintFilterSchema>;
export type ResolveInventoryComplaintDTO = z.infer<typeof resolveInventoryComplaintSchema>;
