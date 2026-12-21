import { z } from 'zod';

export const orderStatusEnum = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'PROCESSING',
  'READY_TO_SHIP',
  'SCHEDULED',
  'DELIVERY',
  'DELIVERED',
  'PARTIAL_DELIVERED',
]);

export const orderTypeEnum = z.enum(['REGULAR', 'BACKORDER', 'REPLACEMENT']);

export const filmRequestItemSchema = z.object({
  package_id: z.string().uuid('package_id tidak valid'),
  unit_quantity: z.number().int().positive('unit_quantity harus > 0'),
});

export const inventoryOrderItemSchema = z.object({
  inventory_item_id: z.string().uuid('inventory_item_id tidak valid'),
  quantity: z.number().positive('quantity harus > 0'),
});

const hasNoDuplicateInventoryItems = (items?: Array<{ inventory_item_id: string }>) => {
  if (!items) return true;
  const ids = items.map((item) => item.inventory_item_id);
  return new Set(ids).size === ids.length;
};

export const createOrderSchema = z.object({
  counter_id: z.string().uuid('counter_id wajib berupa UUID valid'),
  notes: z.string().trim().max(1000).nullable().optional(),
  film_requests: z
    .array(filmRequestItemSchema)
    .min(1, 'Order wajib menyertakan minimal 1 item paket kaca film'),
  inventory_items: z
    .array(inventoryOrderItemSchema)
    .refine(hasNoDuplicateInventoryItems, {
      message: 'Duplikat inventory_item_id tidak diperbolehkan',
    })
    .optional(),
});

export const updateOrderSchema = z
  .object({
    notes: z.string().trim().max(1000).nullable().optional(),
    film_requests: z
      .array(filmRequestItemSchema)
      .min(1, 'Minimal 1 item paket kaca film wajib diisi')
      .optional(),
    inventory_items: z
      .array(inventoryOrderItemSchema)
      .refine(hasNoDuplicateInventoryItems, {
        message: 'Duplikat inventory_item_id tidak diperbolehkan',
      })
      .optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Minimal satu field harus diisi untuk update order',
  });

export const approveOrderSchema = z.object({
  notes: z.string().trim().max(1000).optional(),
  film_adjustments: z
    .array(
      z.object({
        order_film_detail_id: z.string().uuid('order_film_detail_id tidak valid'),
        total_quantity: z.number().int().positive('total_quantity harus > 0'),
        adjustment_notes: z
          .string()
          .trim()
          .min(2, 'adjustment_notes wajib diisi minimal 2 karakter'),
      }),
    )
    .optional(),
  inventory_adjustments: z
    .array(
      z.object({
        order_inventory_detail_id: z.string().uuid('order_inventory_detail_id tidak valid'),
        quantity: z.number().positive('quantity harus > 0'),
        adjustment_notes: z
          .string()
          .trim()
          .min(2, 'adjustment_notes wajib diisi minimal 2 karakter'),
      }),
    )
    .optional(),
});

export const rejectOrderSchema = z.object({
  reject_reason: z.string().trim().min(3, 'reject_reason wajib diisi minimal 3 karakter'),
});

export const assignBoxToOrderSchema = z.object({
  container_box_id: z.string().uuid('container_box_id tidak valid'),
});

export const upsertBoxContentsSchema = z.object({
  items: z
    .array(
      z.object({
        order_film_detail_id: z.string().uuid('order_film_detail_id tidak valid'),
        quantity: z.number().int().positive('quantity harus > 0'),
      }),
    )
    .min(1, 'Minimal 1 item film harus diisi ke box'),
});

export const orderFilterSchema = z.object({
  status: orderStatusEnum.optional(),
  counter_id: z.string().uuid('counter_id tidak valid').optional(),
  order_type: orderTypeEnum.optional(),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type CreateOrderDTO = z.infer<typeof createOrderSchema>;
export type UpdateOrderDTO = z.infer<typeof updateOrderSchema>;
export type ApproveOrderDTO = z.infer<typeof approveOrderSchema>;
export type RejectOrderDTO = z.infer<typeof rejectOrderSchema>;
export type AssignBoxToOrderDTO = z.infer<typeof assignBoxToOrderSchema>;
export type UpsertBoxContentsDTO = z.infer<typeof upsertBoxContentsSchema>;
export type OrderFilterDTO = z.infer<typeof orderFilterSchema>;
