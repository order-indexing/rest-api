import crypto from 'crypto';
import { supabase } from '../../config/supabase';
import { AllowedMimeType, STORAGE_CONFIG } from '../../config/storage';
import { AppError } from '../../middlewares/error.middleware';
import { sanitizePostgrestSearch } from '../../utils/validate';
import {
  ConfirmVehicleImageUploadDTO,
  CreateVehicleDTO,
  RequestVehicleImageUploadUrlDTO,
  UpdateVehicleDTO,
  VehicleFilterDTO,
} from './vehicle.schema';
import { Vehicle } from './vehicle.interface';

function extractPackageBucketPath(imgUrl?: string | null): string | null {
  if (!imgUrl || typeof imgUrl !== 'string') return null;
  const cleanUrl = imgUrl.split('?')[0];
  const publicMarker = `/object/public/${STORAGE_CONFIG.PACKAGE_BUCKET_NAME}/`;
  const markerIdx = cleanUrl.indexOf(publicMarker);
  if (markerIdx !== -1) {
    try {
      return decodeURIComponent(cleanUrl.slice(markerIdx + publicMarker.length));
    } catch {
      return null;
    }
  }
  const match = cleanUrl.match(/vehicles\/[a-f0-9-]+(?:\/[a-f0-9-]+)?\.(jpg|png|webp)/i);
  return match ? match[0] : null;
}

async function removeStorageImageIfDifferent(
  oldImgUrl?: string | null,
  keepPath?: string,
): Promise<void> {
  const oldPath = extractPackageBucketPath(oldImgUrl);
  if (oldPath && oldPath !== keepPath) {
    await supabase.storage.from(STORAGE_CONFIG.PACKAGE_BUCKET_NAME).remove([oldPath]);
  }
}

export async function getVehicles(filters: VehicleFilterDTO): Promise<Vehicle[]> {
  let query = supabase
    .from('vehicles')
    .select('*')
    .is('deleted_at', null)
    .order('code', { ascending: true });

  if (filters.is_active === 'true' || filters.is_active === '1') {
    query = query.eq('is_active', true);
  } else if (filters.is_active === 'false' || filters.is_active === '0') {
    query = query.eq('is_active', false);
  }

  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.or(`code.ilike.%${kw}%,name.ilike.%${kw}%`);
    }
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as Vehicle[]) || [];
}

export async function getVehicleById(id: string): Promise<Vehicle> {
  const { data, error } = await supabase
    .from('vehicles')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Model kendaraan tidak ditemukan');
  }
  return data as Vehicle;
}

export async function createVehicle(payload: CreateVehicleDTO): Promise<Vehicle> {
  const { data, error } = await supabase
    .from('vehicles')
    .insert({
      code: payload.code,
      name: payload.name,
      img_url: payload.img_url ?? null,
      is_active: payload.is_active ?? true,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal membuat model kendaraan');
  }
  return data as Vehicle;
}

export async function updateVehicle(id: string, payload: UpdateVehicleDTO): Promise<Vehicle> {
  let previousImgUrl: string | null | undefined;
  if (payload.img_url !== undefined) {
    const { data: existing, error: findErr } = await supabase
      .from('vehicles')
      .select('id, img_url')
      .eq('id', id)
      .is('deleted_at', null)
      .single();

    if (findErr || !existing) {
      throw new AppError(404, 'Model kendaraan tidak ditemukan');
    }
    previousImgUrl = existing.img_url;
  }

  const { data, error } = await supabase
    .from('vehicles')
    .update(payload)
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  if (!data) {
    throw new AppError(404, 'Model kendaraan tidak ditemukan');
  }

  if (payload.img_url !== undefined && previousImgUrl && previousImgUrl !== payload.img_url) {
    await removeStorageImageIfDifferent(
      previousImgUrl,
      extractPackageBucketPath(payload.img_url) ?? undefined,
    );
  }

  return data as Vehicle;
}

export async function deleteVehicle(id: string): Promise<Vehicle> {
  const { data, error } = await supabase
    .from('vehicles')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
    })
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Model kendaraan tidak ditemukan atau sudah dihapus');
  }
  return data as Vehicle;
}

export async function requestVehicleImageUploadUrl(payload: RequestVehicleImageUploadUrlDTO) {
  const { vehicleId, fileName, contentType } = payload;

  const { data: vehicle, error: findError } = await supabase
    .from('vehicles')
    .select('id, name')
    .eq('id', vehicleId)
    .is('deleted_at', null)
    .single();

  if (findError || !vehicle) {
    throw new AppError(404, 'Model kendaraan tidak ditemukan atau sudah dihapus');
  }

  const ext = STORAGE_CONFIG.MIME_TO_EXT[contentType as AllowedMimeType];
  const path = `vehicles/${vehicleId}/${crypto.randomUUID()}.${ext}`;

  const { data: signedUploadData, error: storageError } = await supabase.storage
    .from(STORAGE_CONFIG.PACKAGE_BUCKET_NAME)
    .createSignedUploadUrl(path, { upsert: true });

  if (storageError || !signedUploadData) {
    throw new AppError(
      500,
      storageError?.message || 'Gagal membuat signed upload URL di Supabase Storage',
    );
  }

  return {
    vehicleId,
    fileName: fileName || `${vehicleId}.${ext}`,
    path,
    uploadUrl: signedUploadData.signedUrl,
    token: signedUploadData.token,
  };
}

export async function confirmVehicleImageUpload(
  payload: ConfirmVehicleImageUploadDTO,
): Promise<Vehicle> {
  const { vehicleId, path } = payload;

  const pathRegex = new RegExp(`^vehicles\\/${vehicleId}\\/[a-f0-9-]{36}\\.(jpg|png|webp)$`, 'i');
  if (!pathRegex.test(path)) {
    throw new AppError(
      400,
      `path tidak valid untuk vehicleId ini. Format harus: vehicles/${vehicleId}/<uuid>.{jpg|png|webp}`,
    );
  }

  const { data: vehicle, error: findError } = await supabase
    .from('vehicles')
    .select('id, name, img_url')
    .eq('id', vehicleId)
    .is('deleted_at', null)
    .single();

  if (findError || !vehicle) {
    throw new AppError(404, 'Model kendaraan tidak ditemukan atau sudah dihapus');
  }

  const folder = `vehicles/${vehicleId}`;
  const fileName = path.slice(`${folder}/`.length);
  const { data: fileList, error: listError } = await supabase.storage
    .from(STORAGE_CONFIG.PACKAGE_BUCKET_NAME)
    .list(folder, { search: fileName });

  if (listError) {
    throw new AppError(500, `Gagal memverifikasi status upload di storage: ${listError.message}`);
  }

  const uploadedFile = fileList?.find((f) => f.name === fileName);
  if (!uploadedFile) {
    throw new AppError(
      400,
      'File belum ditemukan di storage. Pastikan upload binary ke Supabase Storage sudah selesai sebelum melakukan konfirmasi.',
    );
  }

  const uploadedMime = uploadedFile.metadata?.mimetype as string | undefined;
  if (
    uploadedMime &&
    !STORAGE_CONFIG.ALLOWED_MIME_TYPES.includes(uploadedMime as AllowedMimeType)
  ) {
    await supabase.storage.from(STORAGE_CONFIG.PACKAGE_BUCKET_NAME).remove([path]);
    throw new AppError(
      400,
      'Tipe file tidak valid. Hanya gambar JPEG, PNG, atau WebP yang diizinkan',
    );
  }

  if (
    uploadedFile.metadata?.size &&
    uploadedFile.metadata.size > STORAGE_CONFIG.MAX_FILE_SIZE_BYTES
  ) {
    await supabase.storage.from(STORAGE_CONFIG.PACKAGE_BUCKET_NAME).remove([path]);
    throw new AppError(400, 'Ukuran file yang diupload melebihi batas yang diizinkan');
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(STORAGE_CONFIG.PACKAGE_BUCKET_NAME).getPublicUrl(path);

  const { data: updatedVehicle, error: updateError } = await supabase
    .from('vehicles')
    .update({ img_url: publicUrl })
    .eq('id', vehicleId)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (updateError || !updatedVehicle) {
    throw new AppError(
      500,
      updateError?.message || 'Gagal memperbarui gambar model kendaraan di database',
    );
  }

  await removeStorageImageIfDifferent(vehicle.img_url, path);

  return updatedVehicle as Vehicle;
}
