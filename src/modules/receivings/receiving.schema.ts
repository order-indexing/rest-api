import { z } from 'zod';
import { attachmentInputItemSchema } from '@/modules/attachments/attachment.schema';

export const createReceivingSchema = z.object({
  order_id: z.string().uuid('order_id wajib berupa UUID valid'),
  notes: z.string().trim().max(1000).nullable().optional(),
  film_details: z
    .array(
      z.object({
        order_film_detail_id: z.string().uuid('order_film_detail_id tidak valid'),
        quantity_received: z.number().int().min(0, 'quantity_received tidak boleh negatif'),
        notes: z.string().trim().max(500).nullable().optional(),
      }),
    )
    .min(1, 'Minimal 1 rincian penerimaan film wajib diisi'),
  attachments: z.array(attachmentInputItemSchema).optional(),
});

export type CreateReceivingDTO = z.infer<typeof createReceivingSchema>;
