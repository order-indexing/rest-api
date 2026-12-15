import { supabase } from '../../config/supabase';
import { STORAGE_CONFIG, AllowedMimeType } from '../../config/storage';
import { AppError, mapRpcError } from '../../middlewares/error.middleware';
import { buildPagination } from '../../utils/pagination';
import { sanitizePostgrestSearch } from '../../utils/validate';
import {
  AdjustmentStockDTO,
  ConfirmImageUploadDTO,
  CreateInventoryItemDTO,
  InventoryItemFilterDTO,
  MovementsQueryDTO,
  RequestImageUploadUrlDTO,
  RestockWarehouseDTO,
  StockFilterDTO,
  UpdateInventoryItemDTO,
  UsageOutDTO,
} from './inventory-item.schema';
import {
  CounterInventoryStock,
  InventoryItem,
  InventoryStockMovement,
} from './inventory-item.interface';

export async function getInventoryItems(filters: InventoryItemFilterDTO): Promise<InventoryItem[]> {
  let query = supabase
    .from('inventory_items')
    .select('*')
    .is('deleted_at', null)
    .order('name', { ascending: true });

  if (filters.is_active === 'true' || filters.is_active === '1') {
    query = query.eq('is_active', true);
  } else if (filters.is_active === 'false' || filters.is_active === '0') {
    query = query.eq('is_active', false);
  }

  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.or(`name.ilike.%${kw}%,unit.ilike.%${kw}%`);
    }
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as InventoryItem[]) || [];
}

export async function getInventoryItemById(
  id: string,
  scopedCounterIds?: string[],
): Promise<InventoryItem & { stocks?: CounterInventoryStock[] }> {
  const itemPromise = supabase
    .from('inventory_items')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (scopedCounterIds && scopedCounterIds.length === 0) {
    const { data, error } = await itemPromise;
    if (error || !data) {
      throw new AppError(404, 'Barang inventori tidak ditemukan');
    }
    return { ...(data as InventoryItem), stocks: [] };
  }

  let stockQuery = supabase
    .from('counter_inventory_stocks')
    .select('*, counter:counters(id, type, code, name)')
    .eq('inventory_item_id', id);

  if (scopedCounterIds) {
    stockQuery = stockQuery.in('counter_id', scopedCounterIds);
  }

  const [{ data, error }, { data: stocks }] = await Promise.all([itemPromise, stockQuery]);

  if (error || !data) {
    throw new AppError(404, 'Barang inventori tidak ditemukan');
  }

  return {
    ...(data as InventoryItem),
    stocks: (stocks as CounterInventoryStock[]) || [],
  };
}

export async function createInventoryItem(payload: CreateInventoryItemDTO): Promise<InventoryItem> {
  const { data, error } = await supabase
    .from('inventory_items')
    .insert({
      name: payload.name,
      unit: payload.unit,
      img_url: payload.img_url || null,
      is_active: payload.is_active ?? true,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal membuat barang inventori');
  }
  return data as InventoryItem;
}

export async function updateInventoryItem(
  id: string,
  payload: UpdateInventoryItemDTO,
): Promise<InventoryItem> {
  const { data, error } = await supabase
    .from('inventory_items')
    .update(payload)
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  if (!data) {
    throw new AppError(404, 'Barang inventori tidak ditemukan');
  }
  return data as InventoryItem;
}

export async function deleteInventoryItem(id: string): Promise<InventoryItem> {
  const { data, error } = await supabase
    .from('inventory_items')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
    })
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(
      400,
      error?.message || 'Barang inventori tidak ditemukan atau sudah dihapus',
    );
  }
  return data as InventoryItem;
}

export async function requestImageUploadUrl(payload: RequestImageUploadUrlDTO) {
  const { inventoryId, fileName, contentType } = payload;

  const { data: item, error: findError } = await supabase
    .from('inventory_items')
    .select('id, name')
    .eq('id', inventoryId)
    .is('deleted_at', null)
    .single();

  if (findError || !item) {
    throw new AppError(404, 'Barang inventori tidak ditemukan atau sudah dihapus');
  }

  const ext = STORAGE_CONFIG.MIME_TO_EXT[contentType as AllowedMimeType];
  const path = `inventory/${inventoryId}.${ext}`;

  const { data: signedUploadData, error: storageError } = await supabase.storage
    .from(STORAGE_CONFIG.BUCKET_NAME)
    .createSignedUploadUrl(path, { upsert: true });

  if (storageError || !signedUploadData) {
    throw new AppError(
      500,
      storageError?.message || 'Gagal membuat signed upload URL di Supabase Storage',
    );
  }

  return {
    inventoryId,
    fileName: fileName || `${inventoryId}.${ext}`,
    path,
    uploadUrl: signedUploadData.signedUrl,
    token: signedUploadData.token,
  };
}

export async function confirmImageUpload(payload: ConfirmImageUploadDTO): Promise<InventoryItem> {
  const { inventoryId, path } = payload;

  const pathRegex = new RegExp(`^inventory\\/${inventoryId}\\.(jpg|png|webp)$`);
  if (!pathRegex.test(path)) {
    throw new AppError(
      400,
      `path tidak valid untuk inventoryId ini. Format harus: inventory/${inventoryId}.{jpg|png|webp}`,
    );
  }

  const { data: item, error: findError } = await supabase
    .from('inventory_items')
    .select('id, name, img_url')
    .eq('id', inventoryId)
    .is('deleted_at', null)
    .single();

  if (findError || !item) {
    throw new AppError(404, 'Barang inventori tidak ditemukan atau sudah dihapus');
  }

  const fileName = path.replace('inventory/', '');
  const { data: fileList, error: listError } = await supabase.storage
    .from(STORAGE_CONFIG.BUCKET_NAME)
    .list('inventory', { search: fileName });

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
    await supabase.storage.from(STORAGE_CONFIG.BUCKET_NAME).remove([path]);
    throw new AppError(
      400,
      'Tipe file tidak valid. Hanya gambar JPEG, PNG, atau WebP yang diizinkan',
    );
  }

  if (
    uploadedFile.metadata?.size &&
    uploadedFile.metadata.size > STORAGE_CONFIG.MAX_FILE_SIZE_BYTES
  ) {
    await supabase.storage.from(STORAGE_CONFIG.BUCKET_NAME).remove([path]);
    throw new AppError(400, 'Ukuran file yang diupload melebihi batas yang diizinkan');
  }

  const oldImgUrl = item.img_url;
  if (oldImgUrl && typeof oldImgUrl === 'string') {
    const match = oldImgUrl.match(/inventory\/[a-f0-9-]+\.(jpg|png|webp)/i);
    if (match && match[0] !== path) {
      await supabase.storage.from(STORAGE_CONFIG.BUCKET_NAME).remove([match[0]]);
    }
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(STORAGE_CONFIG.BUCKET_NAME).getPublicUrl(path);

  const { data: updatedItem, error: updateError } = await supabase
    .from('inventory_items')
    .update({ img_url: publicUrl })
    .eq('id', inventoryId)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (updateError || !updatedItem) {
    throw new AppError(500, updateError?.message || 'Gagal memperbarui data inventori di database');
  }

  return updatedItem as InventoryItem;
}

export async function getCounterStocks(
  filters: StockFilterDTO,
  scopedCounterIds?: string[],
): Promise<CounterInventoryStock[]> {
  let query = supabase
    .from('counter_inventory_stocks')
    .select(
      `
      *,
      counter:counters(id, type, code, name),
      inventory_item:inventory_items(id, name, unit)
    `,
    )
    .order('updated_at', { ascending: false });

  if (scopedCounterIds) {
    if (scopedCounterIds.length === 0) return [];
    if (filters.counter_id) {
      if (!scopedCounterIds.includes(filters.counter_id)) {
        throw new AppError(403, 'Forbidden: Anda tidak memiliki akses ke counter ini');
      }
      query = query.eq('counter_id', filters.counter_id);
    } else {
      query = query.in('counter_id', scopedCounterIds);
    }
  } else if (filters.counter_id) {
    query = query.eq('counter_id', filters.counter_id);
  }

  if (filters.inventory_item_id) {
    query = query.eq('inventory_item_id', filters.inventory_item_id);
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as unknown as CounterInventoryStock[]) || [];
}

export async function restockWarehouseItem(
  itemId: string,
  payload: RestockWarehouseDTO,
  userId: string,
) {
  const { data: warehouse, error: whErr } = await supabase
    .from('counters')
    .select('id')
    .eq('type', 'WAREHOUSE')
    .is('deleted_at', null)
    .limit(1)
    .single();

  if (whErr || !warehouse) {
    throw new AppError(404, 'Counter WAREHOUSE aktif tidak ditemukan');
  }

  const { data, error } = await supabase.rpc('fn_adjust_counter_stock', {
    p_counter_id: warehouse.id,
    p_item_id: itemId,
    p_movement_type: 'RESTOCK_IN',
    p_quantity: payload.quantity,
    p_user_id: userId,
    p_notes: payload.notes || 'Restok stok Warehouse',
  });

  if (error) {
    throw mapRpcError(error, 'Gagal melakukan restok Warehouse');
  }
  return data;
}

export async function recordPdcUsageOut(itemId: string, payload: UsageOutDTO, userId: string) {
  const { data, error } = await supabase.rpc('fn_adjust_counter_stock', {
    p_counter_id: payload.counter_id,
    p_item_id: itemId,
    p_movement_type: 'USAGE_OUT',
    p_quantity: payload.quantity,
    p_user_id: userId,
    p_notes: payload.notes || 'Pemakaian operasional PDC',
  });

  if (error) {
    throw mapRpcError(error, 'Gagal mencatat pemakaian stok PDC');
  }
  return data;
}

export async function adjustCounterStock(
  itemId: string,
  payload: AdjustmentStockDTO,
  userId: string,
) {
  const { data, error } = await supabase.rpc('fn_adjust_counter_stock', {
    p_counter_id: payload.counter_id,
    p_item_id: itemId,
    p_movement_type: 'ADJUSTMENT',
    p_quantity: payload.quantity_delta,
    p_user_id: userId,
    p_notes: payload.notes,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal melakukan penyesuaian stok');
  }
  return data;
}

export async function getItemStockMovements(
  itemId: string,
  filters: MovementsQueryDTO,
  scopedCounterIds?: string[],
) {
  let query = supabase
    .from('inventory_stock_movements')
    .select('*', { count: 'exact' })
    .eq('inventory_item_id', itemId);

  if (scopedCounterIds) {
    if (scopedCounterIds.length === 0) {
      return {
        data: [] as InventoryStockMovement[],
        pagination: buildPagination(0, filters.page, filters.limit),
      };
    }
    if (filters.counter_id) {
      if (!scopedCounterIds.includes(filters.counter_id)) {
        throw new AppError(403, 'Forbidden: Anda tidak memiliki akses ke counter ini');
      }
      query = query.eq('counter_id', filters.counter_id);
    } else {
      query = query.in('counter_id', scopedCounterIds);
    }
  } else if (filters.counter_id) {
    query = query.eq('counter_id', filters.counter_id);
  }

  if (filters.movement_type) {
    query = query.eq('movement_type', filters.movement_type);
  }
  if (filters.from_date) {
    query = query.gte('created_at', filters.from_date);
  }
  if (filters.to_date) {
    query = query.lte('created_at', filters.to_date);
  }

  const from = (filters.page - 1) * filters.limit;
  const to = from + filters.limit - 1;

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    data: (data as InventoryStockMovement[]) || [],
    pagination: buildPagination(count || 0, filters.page, filters.limit),
  };
}
