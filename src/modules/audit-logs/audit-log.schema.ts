import { z } from 'zod';

export const auditActionEnum = z.enum([
  'CREATE',
  'UPDATE',
  'DELETE',
  'APPROVE',
  'REJECT',
  'PROCESS',
  'VERIFY_PACKING',
  'SCHEDULE',
  'DELIVERY',
  'RECEIVING',
  'RETURN_BOX',
  'RETURN_MATERIAL',
  'INVENTORY_COMPLAINT',
  'STOCK_MOVEMENT',
  'CANCEL',
  'LOGIN',
]);

export const auditLogFilterSchema = z.object({
  module_name: z.string().trim().max(50).optional(),
  record_id: z.string().uuid('record_id tidak valid').optional(),
  user_id: z.string().uuid('user_id tidak valid').optional(),
  action: auditActionEnum.optional(),
  from_date: z.string().trim().optional(),
  to_date: z.string().trim().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type AuditLogFilterDTO = z.infer<typeof auditLogFilterSchema>;
