export type AttachmentModule = 'order_receivings' | 'material_returns' | 'inventory_complaints';

export interface Attachment {
  id: string;
  module_name: AttachmentModule;
  record_id: string;
  storage_path: string;
  file_url: string;
  file_name: string | null;
  uploaded_by: string;
  uploaded_at: string;
}

export interface AttachmentInputItem {
  path: string;
  file_name?: string;
}

export interface VerifiedStorageAttachment {
  path: string;
  file_url: string;
  file_name: string;
}

export interface AttachmentUploadUrlResponse {
  module_name: AttachmentModule;
  fileName: string;
  path: string;
  uploadUrl: string;
  token: string;
}
