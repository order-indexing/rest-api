import crypto from 'crypto';
import { supabase } from '../../config/supabase';
import { AllowedMimeType, STORAGE_CONFIG } from '../../config/storage';
import { AppError } from '../../middlewares/error.middleware';
import {
  Attachment,
  AttachmentInputItem,
  AttachmentModule,
  AttachmentUploadUrlResponse,
  VerifiedStorageAttachment,
} from './attachment.interface';
import {
  AttachmentFilterDTO,
  ConfirmAttachmentDTO,
  RequestAttachmentUploadUrlDTO,
} from './attachment.schema';

export interface AttachmentActorContext {
  userId: string;
  roleCode: string;
  scopedCounterIds?: string[];
}

async function resolveRecordContext(
  moduleName: AttachmentModule,
  recordId: string,
): Promise<{ counterId: string | null; requiresMandatoryPhoto: boolean }> {
  if (moduleName === 'order_receivings') {
    const { data, error } = await supabase
      .from('order_receivings')
      .select('id, status, order:orders(counter_id)')
      .eq('id', recordId)
      .single();

    if (error || !data) {
      throw new AppError(404, 'Record order_receivings tidak ditemukan');
    }

    const orderRel = Array.isArray(data.order) ? data.order[0] : data.order;
    return {
      counterId: (orderRel as { counter_id?: string } | null)?.counter_id || null,
      requiresMandatoryPhoto: data.status === 'PARTIAL_DELIVERED',
    };
  }

  if (moduleName === 'material_returns') {
    const { data, error } = await supabase
      .from('material_returns')
      .select('id, counter_id')
      .eq('id', recordId)
      .single();

    if (error || !data) {
      throw new AppError(404, 'Record material_returns tidak ditemukan');
    }

    return { counterId: data.counter_id, requiresMandatoryPhoto: true };
  }

  const { data, error } = await supabase
    .from('inventory_complaints')
    .select('id, counter_id')
    .eq('id', recordId)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Record inventory_complaints tidak ditemukan');
  }

  return { counterId: data.counter_id, requiresMandatoryPhoto: true };
}

async function assertUserCanAccessRecord(
  actor: AttachmentActorContext,
  moduleName: AttachmentModule,
  recordId: string,
): Promise<void> {
  const ctx = await resolveRecordContext(moduleName, recordId);
  if (actor.scopedCounterIds !== undefined) {
    if (!ctx.counterId || !actor.scopedCounterIds.includes(ctx.counterId)) {
      throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter record ini');
    }
  }
}

export async function verifyAndResolveStorageAttachments(
  moduleName: AttachmentModule,
  items: AttachmentInputItem[],
): Promise<VerifiedStorageAttachment[]> {
  if (!items || items.length === 0) {
    return [];
  }

  const pathRegex = new RegExp(`^${moduleName}\\/[a-zA-Z0-9._-]+\\.(jpg|png|webp)$`);

  return Promise.all(
    items.map(async (item) => {
      if (!pathRegex.test(item.path) || item.path.includes('..')) {
        throw new AppError(
          400,
          `path tidak valid. Format harus ${moduleName}/{filename}.{jpg|png|webp}`,
        );
      }

      const fileName = item.path.slice(moduleName.length + 1);
      const { data: fileList, error: listError } = await supabase.storage
        .from(STORAGE_CONFIG.ATTACHMENTS_BUCKET_NAME)
        .list(moduleName, { search: fileName });

      if (listError) {
        throw new AppError(500, `Gagal memverifikasi file di storage: ${listError.message}`);
      }

      const uploadedFile = fileList?.find((f) => f.name === fileName);
      if (!uploadedFile) {
        throw new AppError(
          400,
          `File '${item.path}' belum ditemukan di storage. Pastikan upload binary ke Supabase Storage sudah selesai.`,
        );
      }

      const uploadedMime = uploadedFile.metadata?.mimetype as string | undefined;
      if (
        uploadedMime &&
        !STORAGE_CONFIG.ALLOWED_MIME_TYPES.includes(uploadedMime as AllowedMimeType)
      ) {
        await supabase.storage.from(STORAGE_CONFIG.ATTACHMENTS_BUCKET_NAME).remove([item.path]);
        throw new AppError(
          400,
          'Tipe file tidak valid. Hanya gambar JPEG, PNG, atau WebP yang diizinkan',
        );
      }

      if (
        uploadedFile.metadata?.size &&
        uploadedFile.metadata.size > STORAGE_CONFIG.MAX_ATTACHMENT_SIZE_BYTES
      ) {
        await supabase.storage.from(STORAGE_CONFIG.ATTACHMENTS_BUCKET_NAME).remove([item.path]);
        throw new AppError(400, `Ukuran file '${fileName}' melebihi batas maksimal 5 MB`);
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from(STORAGE_CONFIG.ATTACHMENTS_BUCKET_NAME).getPublicUrl(item.path);

      return {
        path: item.path,
        file_url: publicUrl,
        file_name: item.file_name || fileName,
      };
    }),
  );
}

export async function requestAttachmentUploadUrl(
  payload: RequestAttachmentUploadUrlDTO,
): Promise<AttachmentUploadUrlResponse> {
  const ext = STORAGE_CONFIG.MIME_TO_EXT[payload.content_type as AllowedMimeType];
  const fileId = crypto.randomUUID();
  const path = `${payload.module_name}/${fileId}.${ext}`;

  const { data: signedData, error } = await supabase.storage
    .from(STORAGE_CONFIG.ATTACHMENTS_BUCKET_NAME)
    .createSignedUploadUrl(path, { upsert: true });

  if (error || !signedData) {
    throw new AppError(
      500,
      error?.message || 'Gagal membuat signed upload URL di Supabase Storage',
    );
  }

  return {
    module_name: payload.module_name,
    fileName: payload.file_name || `${fileId}.${ext}`,
    path,
    uploadUrl: signedData.signedUrl,
    token: signedData.token,
  };
}

export async function confirmAttachment(
  payload: ConfirmAttachmentDTO,
  actor: AttachmentActorContext,
): Promise<Attachment> {
  await assertUserCanAccessRecord(actor, payload.module_name, payload.record_id);

  const [verified] = await verifyAndResolveStorageAttachments(payload.module_name, [
    { path: payload.path, file_name: payload.file_name },
  ]);

  const { data, error } = await supabase
    .from('attachments')
    .insert({
      module_name: payload.module_name,
      record_id: payload.record_id,
      storage_path: verified.path,
      file_url: verified.file_url,
      file_name: verified.file_name,
      uploaded_by: actor.userId,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(500, error?.message || 'Gagal menyimpan attachment ke database');
  }

  return data as Attachment;
}

export async function listAttachments(
  filters: AttachmentFilterDTO,
  actor: AttachmentActorContext,
): Promise<Attachment[]> {
  if (filters.record_id && !filters.module_name) {
    throw new AppError(400, 'module_name wajib diisi jika record_id disertakan');
  }

  if (filters.module_name && filters.record_id) {
    await assertUserCanAccessRecord(actor, filters.module_name, filters.record_id);
  }

  let query = supabase
    .from('attachments')
    .select('*')
    .order('uploaded_at', { ascending: false })
    .limit(100);

  if (filters.module_name) {
    query = query.eq('module_name', filters.module_name);
  }
  if (filters.record_id) {
    query = query.eq('record_id', filters.record_id);
  } else if (actor.scopedCounterIds !== undefined) {
    query = query.eq('uploaded_by', actor.userId);
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return (data as Attachment[]) || [];
}

export async function deleteAttachment(id: string, actor: AttachmentActorContext): Promise<void> {
  const { data: existing, error: findError } = await supabase
    .from('attachments')
    .select('*')
    .eq('id', id)
    .single();

  if (findError || !existing) {
    throw new AppError(404, 'Attachment tidak ditemukan');
  }

  const att = existing as Attachment;

  if (
    (actor.roleCode === 'PDC_STAFF' || actor.roleCode === 'CHECKER') &&
    att.uploaded_by !== actor.userId
  ) {
    throw new AppError(403, 'Anda hanya dapat menghapus attachment yang Anda upload sendiri');
  }

  const ctx = await resolveRecordContext(att.module_name, att.record_id);
  if (ctx.requiresMandatoryPhoto) {
    const { count, error: countError } = await supabase
      .from('attachments')
      .select('id', { count: 'exact', head: true })
      .eq('module_name', att.module_name)
      .eq('record_id', att.record_id);

    if (countError) {
      throw new AppError(500, countError.message);
    }

    if ((count ?? 0) <= 1) {
      throw new AppError(422, 'Tidak dapat menghapus foto terakhir pada record wajib-foto');
    }
  }

  if (att.storage_path) {
    await supabase.storage.from(STORAGE_CONFIG.ATTACHMENTS_BUCKET_NAME).remove([att.storage_path]);
  }

  const { error: deleteError } = await supabase.from('attachments').delete().eq('id', id);
  if (deleteError) {
    throw new AppError(500, deleteError.message);
  }
}
