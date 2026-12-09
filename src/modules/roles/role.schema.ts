import { z } from 'zod';

export const roleFilterSchema = z.object({
  is_active: z.enum(['true', 'false']).optional(),
});

export type RoleFilterDTO = z.infer<typeof roleFilterSchema>;
