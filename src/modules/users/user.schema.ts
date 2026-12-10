import { z } from 'zod';
import { isSafeHttpUrl } from '../../utils/validate';

export const updateMeSchema = z
  .object({
    username: z.string().trim().min(3, 'username minimal 3 karakter').max(50).optional(),
    phone_number: z.string().trim().max(30).optional().nullable(),
    full_name: z.string().trim().min(2, 'full_name minimal 2 karakter').max(150).optional(),
    avatar_url: z
      .string()
      .trim()
      .url('avatar_url harus berupa URL yang valid')
      .refine(isSafeHttpUrl, 'avatar_url harus menggunakan protokol http atau https')
      .optional()
      .nullable(),
  })
  .refine((d) => Object.keys(d).length > 0, {
    message:
      'Tidak ada data untuk diupdate. Sediakan username, phone_number, avatar_url, atau full_name.',
  });

export const listUsersQuerySchema = z.object({
  role_code: z.string().trim().optional(),
  is_active: z.enum(['true', 'false', '1', '0']).optional(),
  pending_approval: z.enum(['true', 'false', '1', '0']).optional(),
  counter_id: z.string().uuid('counter_id harus berupa UUID valid').optional(),
  search: z.string().trim().optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
});

export const approveUserSchema = z.object({
  role_id: z.string().uuid('role_id harus berupa UUID valid'),
  counter_ids: z.array(z.string().uuid('counter_id harus berupa UUID valid')).optional(),
});

export const assignRoleSchema = z.object({
  role_id: z.string().uuid('role_id harus berupa UUID valid'),
});

export const updateUserStatusSchema = z.object({
  is_active: z.boolean({ message: 'Field is_active (boolean) wajib diisi' }),
});

export const assignCounterSchema = z.object({
  counter_id: z.string().uuid('counter_id harus berupa UUID valid'),
});

export type UpdateMeDTO = z.infer<typeof updateMeSchema>;
export type ListUsersQueryDTO = z.infer<typeof listUsersQuerySchema>;
export type ApproveUserDTO = z.infer<typeof approveUserSchema>;
