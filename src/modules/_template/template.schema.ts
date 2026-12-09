// Ini adalah contoh Schema validasi menggunakan Zod (jika menggunakan Zod)
// Schema berguna untuk memvalidasi req.body, req.query, atau req.params sebelum masuk ke Controller
import { z } from 'zod';

export const createTemplateSchema = z.object({
  name: z.string().min(3, 'Name must be at least 3 characters'),
  description: z.string().optional(),
});

export const updateTemplateSchema = z.object({
  name: z.string().min(3).optional(),
  description: z.string().optional(),
});

export type CreateTemplateDTO = z.infer<typeof createTemplateSchema>;
export type UpdateTemplateDTO = z.infer<typeof updateTemplateSchema>;
