import { z } from 'zod';
import { STORAGE_CONFIG } from '../../config/storage';

export const attachmentModuleEnum = z.enum([
  'order_receivings',
  'material_returns',
  'inventory_complaints',
]);

export const attachmentInputItemSchema = z.object({
  path: z.string().trim().min(1, 'path attachment wajib diisi'),
  file_name: z.string().trim().max(255).optional(),
});

export const requestAttachmentUploadUrlSchema = z.object({
  module_name: attachmentModuleEnum,
  file_name: z.string().trim().max(255).optional(),
  content_type: z.enum(STORAGE_CONFIG.ALLOWED_MIME_TYPES, {
    message: 'Tipe file tidak valid. Hanya gambar JPG, PNG, atau WEBP yang diperbolehkan.',
  }),
  file_size: z
    .number()
    .int()
    .positive('Ukuran file harus lebih dari 0 bytes')
    .max(
      STORAGE_CONFIG.MAX_ATTACHMENT_SIZE_BYTES,
      `Ukuran file maksimal adalah ${STORAGE_CONFIG.MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024)} MB`,
    ),
});

export const confirmAttachmentSchema = z.object({
  module_name: attachmentModuleEnum,
  record_id: z.string().uuid('record_id tidak valid'),
  path: z.string().trim().min(1, 'path attachment wajib diisi'),
  file_name: z.string().trim().max(255).optional(),
});

export const attachmentFilterSchema = z
  .object({
    module_name: attachmentModuleEnum.optional(),
    record_id: z.string().uuid('record_id tidak valid').optional(),
  })
  .refine((data) => !data.record_id || Boolean(data.module_name), {
    message: 'module_name wajib diisi jika record_id disertakan',
    path: ['module_name'],
  });

export type RequestAttachmentUploadUrlDTO = z.infer<typeof requestAttachmentUploadUrlSchema>;
export type ConfirmAttachmentDTO = z.infer<typeof confirmAttachmentSchema>;
export type AttachmentFilterDTO = z.infer<typeof attachmentFilterSchema>;
