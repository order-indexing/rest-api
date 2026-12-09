import dotenv from 'dotenv';

dotenv.config();

export const STORAGE_CONFIG = {
  BUCKET_NAME: process.env.SUPABASE_STORAGE_BUCKET_INVENTORY || 'inventory-images',
  PACKAGE_BUCKET_NAME: process.env.SUPABASE_STORAGE_BUCKET_PACKAGES || 'package-images',
  ATTACHMENTS_BUCKET_NAME: process.env.SUPABASE_STORAGE_BUCKET_ATTACHMENTS || 'wms-attachments',
  MAX_FILE_SIZE_BYTES: Number(process.env.MAX_INVENTORY_IMAGE_SIZE_BYTES) || 5 * 1024 * 1024, // 5MB
  MAX_ATTACHMENT_SIZE_BYTES: Number(process.env.MAX_ATTACHMENT_SIZE_BYTES) || 5 * 1024 * 1024, // 5MB
  ALLOWED_MIME_TYPES: ['image/jpeg', 'image/png', 'image/webp'] as const,
  MIME_TO_EXT: {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  } as Record<string, string>,
};

export type AllowedMimeType = (typeof STORAGE_CONFIG.ALLOWED_MIME_TYPES)[number];
