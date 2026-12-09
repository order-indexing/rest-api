import { supabase } from '@/config/supabase';
import { AppError, mapRpcError } from '@/middlewares/error.middleware';
import { buildPagination, parsePagination } from '@/utils/pagination';
import { verifyAndResolveStorageAttachments } from '@/modules/attachments/attachment.service';
import {
  sendNotification,
  sendNotificationToRole,
  sendNotificationToUsers,
} from '@/modules/notifications/notifications.service';
import { MaterialReturn } from './material-return.interface';
import {
  CreateMaterialReturnDTO,
  MaterialReturnFilterDTO,
  ResolveMaterialReturnDTO,
} from './material-return.schema';

async function findActiveTripDriversForCounter(counterId: string): Promise<string[]> {
  try {
    const { data: counter } = await supabase
      .from('counters')
      .select('location_id')
      .eq('id', counterId)
      .single();

    if (!counter?.location_id) return [];

    const { data: stops } = await supabase
      .from('trip_stops')
      .select('trip:delivery_trips!inner(driver_id, status)')
      .eq('location_id', counter.location_id)
      .in('trip.status', ['PLANNED', 'ONGOING'])
      .is('trip.deleted_at', null);

    const driverIds = new Set<string>();
    for (const s of stops || []) {
      const trip = Array.isArray(s.trip) ? s.trip[0] : s.trip;
      if (trip?.driver_id) {
        driverIds.add(trip.driver_id);
      }
    }
    return [...driverIds];
  } catch {
    return [];
  }
}

export async function createMaterialReturn(payload: CreateMaterialReturnDTO, userId: string) {
  const verifiedAttachments = await verifyAndResolveStorageAttachments(
    'material_returns',
    payload.attachments,
  );

  const { data, error } = await supabase.rpc('fn_create_material_return', {
    p_counter_id: payload.counter_id,
    p_user_id: userId,
    p_notes: payload.notes ?? null,
    p_details: payload.details,
    p_box_ids: payload.container_box_ids ?? [],
    p_attachments: verifiedAttachments,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal mengajukan Material Return');
  }

  const created = data as { id: string; return_number: string; status: string };
  const fcmData = {
    type: 'MATERIAL_RETURN_CREATED',
    material_return_id: created.id,
    return_number: created.return_number,
  };

  const driverIds = await findActiveTripDriversForCounter(payload.counter_id);
  await Promise.allSettled([
    sendNotificationToRole(
      'SUPERVISOR',
      'Pengajuan Material Return Baru',
      `Retur material ${created.return_number} diajukan dari PDC`,
      fcmData,
    ),
    sendNotificationToRole(
      'WAREHOUSE_STAFF',
      'Pengajuan Material Return Baru',
      `Retur material ${created.return_number} menunggu pickup/penerimaan`,
      fcmData,
    ),
    ...(driverIds.length > 0
      ? [
          sendNotificationToUsers(
            driverIds,
            'Material Return Siap Pickup',
            `Retur material ${created.return_number} siap diangkut dari PDC`,
            fcmData,
          ),
        ]
      : []),
  ]);

  return data;
}

export async function listMaterialReturns(
  filters: MaterialReturnFilterDTO,
  scopedCounterIds?: string[],
) {
  const { page, limit, from, to } = parsePagination(filters);

  if (scopedCounterIds !== undefined) {
    if (filters.counter_id && !scopedCounterIds.includes(filters.counter_id)) {
      throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter ini');
    }
    if (scopedCounterIds.length === 0) {
      return { items: [], pagination: buildPagination(0, page, limit) };
    }
  }

  let query = supabase
    .from('material_returns')
    .select(
      `*,
      counter:counters(id, code, name, type),
      requester:users!material_returns_requested_by_fkey(id, full_name, email)`,
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filters.counter_id) {
    query = query.eq('counter_id', filters.counter_id);
  } else if (scopedCounterIds) {
    query = query.in('counter_id', scopedCounterIds);
  }

  if (filters.status) {
    query = query.eq('status', filters.status);
  }
  if (filters.from_date) {
    query = query.gte('created_at', filters.from_date);
  }
  if (filters.to_date) {
    query = query.lte('created_at', filters.to_date);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as MaterialReturn[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function getMaterialReturnById(
  id: string,
  scopedCounterIds?: string[],
): Promise<MaterialReturn> {
  const { data, error } = await supabase
    .from('material_returns')
    .select(
      `*,
      counter:counters(id, code, name, type),
      requester:users!material_returns_requested_by_fkey(id, full_name, email),
      material_return_details(
        *,
        replacement_order:orders!material_return_details_replacement_order_id_fkey(id, order_number, status)
      ),
      material_return_boxes(
        id, material_return_id, container_box_id,
        container_box:container_boxes(id, box_code, status)
      )`,
    )
    .eq('id', id)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Material Return tidak ditemukan');
  }

  if (scopedCounterIds !== undefined && !scopedCounterIds.includes(data.counter_id)) {
    throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter retur ini');
  }

  const { data: attachments } = await supabase
    .from('attachments')
    .select('*')
    .eq('module_name', 'material_returns')
    .eq('record_id', id)
    .order('uploaded_at', { ascending: false });

  return {
    ...(data as MaterialReturn),
    attachments: attachments || [],
  };
}

export async function confirmMaterialReturnReceived(id: string, userId: string) {
  const { data, error } = await supabase.rpc('fn_confirm_material_return_received', {
    p_return_id: id,
    p_user_id: userId,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal mengonfirmasi penerimaan Material Return');
  }

  const result = data as { id: string; return_number: string };
  const fcmData = {
    type: 'MATERIAL_RETURN_RECEIVED',
    material_return_id: result.id,
    return_number: result.return_number,
  };

  await Promise.allSettled([
    sendNotificationToRole(
      'SUPERVISOR',
      'Material Return Tiba di Warehouse',
      `Retur material ${result.return_number} sudah diterima dan menunggu keputusan resolusi`,
      fcmData,
    ),
    sendNotificationToRole(
      'CHECKER',
      'Material Return Tiba di Warehouse',
      `Retur material ${result.return_number} telah tiba di Warehouse`,
      fcmData,
      { counterType: 'WAREHOUSE' },
    ),
  ]);

  return data;
}

export async function resolveMaterialReturn(
  id: string,
  payload: ResolveMaterialReturnDTO,
  userId: string,
) {
  const existing = await getMaterialReturnById(id);

  const { data, error } = await supabase.rpc('fn_resolve_material_return', {
    p_return_id: id,
    p_user_id: userId,
    p_decisions: payload.decisions,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal menyelesaikan resolusi Material Return');
  }

  const result = data as { material_return_id: string; replacement_order_id: string | null };
  const hasReplacement = Boolean(result.replacement_order_id);
  const fcmData = {
    type: 'MATERIAL_RETURN_RESOLVED',
    material_return_id: result.material_return_id,
    resolution_status: hasReplacement ? 'WILL_REPLACE' : 'NO_REPLACE',
    replacement_order_id: result.replacement_order_id || '',
  };

  await Promise.allSettled([
    sendNotification(
      existing.requested_by,
      'Keputusan Resolusi Material Return',
      `Retur ${existing.return_number} diputuskan: ${hasReplacement ? 'Akan Diganti (Replacement Order dibuat)' : 'Tidak Diganti'}`,
      fcmData,
    ),
    ...(hasReplacement
      ? [
          sendNotificationToRole(
            'WAREHOUSE_STAFF',
            'Replacement Order Baru dari Material Return',
            `Replacement order otomatis untuk retur ${existing.return_number} siap diproses`,
            fcmData,
          ),
        ]
      : []),
  ]);

  return data;
}
