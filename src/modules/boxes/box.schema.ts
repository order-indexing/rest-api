import { z } from 'zod';

export const boxStatusEnum = z.enum([
  'AVAILABLE',
  'TRANSIT',
  'AT_PDC',
  'MAINTENANCE',
  'UNAVAILABLE',
]);

export const boxReturnStatusEnum = z.enum(['PENDING', 'RETURNED', 'CANCELLED']);

export const boxFilterSchema = z.object({
  status: boxStatusEnum.optional(),
  counter_id: z.string().uuid('counter_id tidak valid').optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const pdcReturnableQuerySchema = z.object({
  counter_id: z.string().uuid('counter_id wajib berupa UUID valid'),
});

export const createBoxSchema = z.object({
  box_code: z.string().trim().min(1, 'box_code wajib diisi').max(50),
  status: boxStatusEnum.optional(),
  current_counter_id: z.string().uuid('current_counter_id tidak valid').nullable().optional(),
});

export const updateBoxSchema = z
  .object({
    box_code: z.string().trim().min(1).max(50).optional(),
    status: boxStatusEnum.optional(),
    current_counter_id: z.string().uuid('current_counter_id tidak valid').nullable().optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Minimal satu field harus diisi untuk update',
  });

export const registerBoxReturnsBatchSchema = z.object({
  counter_id: z.string().uuid('counter_id wajib berupa UUID valid'),
  container_box_ids: z
    .array(z.string().uuid('container_box_id tidak valid'))
    .min(1, 'Minimal 1 container_box_id harus disertakan'),
});

export const boxReturnFilterSchema = z.object({
  counter_id: z.string().uuid('counter_id tidak valid').optional(),
  status: boxReturnStatusEnum.optional(),
  container_box_id: z.string().uuid('container_box_id tidak valid').optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const boxHistoryFilterSchema = z.object({
  container_box_id: z.string().uuid('container_box_id tidak valid').optional(),
  order_id: z.string().uuid('order_id tidak valid').optional(),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type BoxFilterDTO = z.infer<typeof boxFilterSchema>;
export type CreateBoxDTO = z.infer<typeof createBoxSchema>;
export type UpdateBoxDTO = z.infer<typeof updateBoxSchema>;
export type RegisterBoxReturnsBatchDTO = z.infer<typeof registerBoxReturnsBatchSchema>;
export type BoxReturnFilterDTO = z.infer<typeof boxReturnFilterSchema>;
export type BoxHistoryFilterDTO = z.infer<typeof boxHistoryFilterSchema>;
