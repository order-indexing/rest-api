import { z } from 'zod';
import { attachmentInputItemSchema } from '@/modules/attachments/attachment.schema';

export const returnStatusEnum = z.enum(['PENDING', 'IN_TRANSIT', 'RECEIVED_AT_WAREHOUSE']);

export const returnReasonEnum = z.enum([
  'DAMAGED',
  'WRONG_ITEM',
  'EXCESS_QUANTITY',
  'DEFECT_FOUND_LATER',
  'OTHER',
]);

export const returnResolutionDecisionEnum = z.enum(['WILL_REPLACE', 'NO_REPLACE']);

export const createMaterialReturnSchema = z.object({
  counter_id: z.string().uuid('counter_id wajib berupa UUID valid'),
  notes: z.string().trim().max(1000).nullable().optional(),
  details: z
    .array(
      z.object({
        order_film_detail_id: z.string().uuid('order_film_detail_id tidak valid'),
        order_receiving_film_detail_id: z
          .string()
          .uuid('order_receiving_film_detail_id tidak valid')
          .nullable()
          .optional(),
        quantity: z.number().int().positive('quantity harus > 0'),
        reason: returnReasonEnum,
      }),
    )
    .min(1, 'Minimal 1 detail item film retur wajib diisi'),
  container_box_ids: z.array(z.string().uuid('container_box_id tidak valid')).optional(),
  attachments: z
    .array(attachmentInputItemSchema)
    .min(1, 'Lampiran foto bukti wajib disertakan (minimal 1 foto)'),
});

export const materialReturnFilterSchema = z.object({
  counter_id: z.string().uuid('counter_id tidak valid').optional(),
  status: returnStatusEnum.optional(),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const resolveMaterialReturnSchema = z.object({
  decisions: z
    .array(
      z.object({
        material_return_detail_id: z.string().uuid('material_return_detail_id tidak valid'),
        resolution_status: returnResolutionDecisionEnum,
      }),
    )
    .min(1, 'Minimal 1 keputusan resolusi harus diisi'),
});

export type CreateMaterialReturnDTO = z.infer<typeof createMaterialReturnSchema>;
export type MaterialReturnFilterDTO = z.infer<typeof materialReturnFilterSchema>;
export type ResolveMaterialReturnDTO = z.infer<typeof resolveMaterialReturnSchema>;
