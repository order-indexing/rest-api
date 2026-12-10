import { z } from 'zod';
import { isSafeHttpUrl } from '../../utils/validate';

export const registerAuthSchema = z.object({
  username: z.string().trim().min(3, 'username minimal 3 karakter').max(50),
  full_name: z.string().trim().min(2, 'full_name minimal 2 karakter').max(150),
  phone_number: z.string().trim().max(30).optional().nullable(),
  avatar_url: z
    .string()
    .trim()
    .url('avatar_url harus berupa URL yang valid')
    .refine(isSafeHttpUrl, 'avatar_url harus menggunakan protokol http atau https')
    .optional()
    .nullable(),
});

export type RegisterAuthDTO = z.infer<typeof registerAuthSchema>;
