import { supabase } from '../../config/supabase';
import { AppError, mapRpcError } from '../../middlewares/error.middleware';
import { buildPagination, parsePagination } from '../../utils/pagination';
import { sanitizePostgrestSearch, UUID_REGEX } from '../../utils/validate';
import {
  sendNotificationToRole,
  sendNotificationToUsers,
} from '../notifications/notifications.service';
import {
  BoxHistoryEntry,
  BoxReturnUsageHistoryEntry,
  BoxTrackingResponse,
  BoxUsageHistoryEntry,
  ContainerBox,
  OrderBoxReturn,
} from './box.interface';
import {
  BoxFilterDTO,
  BoxHistoryFilterDTO,
  BoxReturnFilterDTO,
  CreateBoxDTO,
  RegisterBoxReturnsBatchDTO,
  UpdateBoxDTO,
} from './box.schema';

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

export async function getDriverBoxContext(
  driverId: string,
): Promise<{ boxIds: string[]; counterIds: string[] }> {
  const { data: trips, error: tripErr } = await supabase
    .from('delivery_trips')
    .select(
      `id,
      trip_stops(
        location_id,
        trip_stop_orders(order_id, deleted_at),
        trip_stop_box_pickups(
          deleted_at,
          order_box_return:order_box_returns(container_box_id)
        ),
        trip_stop_material_returns(
          deleted_at,
          material_return:material_returns(material_return_boxes(container_box_id))
        )
      )`,
    )
    .eq('driver_id', driverId)
    .in('status', ['PLANNED', 'ONGOING'])
    .is('deleted_at', null);

  if (tripErr) {
    throw new AppError(500, tripErr.message);
  }

  const locationIds = new Set<string>();
  const orderIds = new Set<string>();
  const boxIds = new Set<string>();

  for (const trip of trips || []) {
    const stops =
      (trip.trip_stops as Array<{
        location_id: string;
        trip_stop_orders?: Array<{ order_id: string; deleted_at?: string | null }>;
        trip_stop_box_pickups?: Array<{
          deleted_at?: string | null;
          order_box_return?: { container_box_id?: string } | Array<{ container_box_id?: string }>;
        }>;
        trip_stop_material_returns?: Array<{
          deleted_at?: string | null;
          material_return?:
            | { material_return_boxes?: Array<{ container_box_id?: string }> }
            | Array<{ material_return_boxes?: Array<{ container_box_id?: string }> }>;
        }>;
      }>) || [];

    for (const stop of stops) {
      if (stop.location_id) locationIds.add(stop.location_id);
      for (const tso of stop.trip_stop_orders || []) {
        if (!tso.deleted_at && tso.order_id) orderIds.add(tso.order_id);
      }
      for (const p of stop.trip_stop_box_pickups || []) {
        if (p.deleted_at) continue;
        const retRel = Array.isArray(p.order_box_return)
          ? p.order_box_return[0]
          : p.order_box_return;
        if (retRel?.container_box_id) boxIds.add(retRel.container_box_id);
      }
      for (const m of stop.trip_stop_material_returns || []) {
        if (m.deleted_at) continue;
        const matRel = Array.isArray(m.material_return) ? m.material_return[0] : m.material_return;
        for (const mb of matRel?.material_return_boxes || []) {
          if (mb.container_box_id) boxIds.add(mb.container_box_id);
        }
      }
    }
  }

  let counterIds: string[] = [];
  if (locationIds.size > 0) {
    const { data: counters } = await supabase
      .from('counters')
      .select('id')
      .in('location_id', Array.from(locationIds))
      .eq('type', 'PDC')
      .is('deleted_at', null);
    counterIds = (counters || []).map((c) => c.id);
  }

  if (orderIds.size > 0) {
    const { data: usages } = await supabase
      .from('order_box_usages')
      .select('container_box_id')
      .in('order_id', Array.from(orderIds));
    for (const u of usages || []) {
      if (u.container_box_id) boxIds.add(u.container_box_id);
    }
  }

  if (counterIds.length > 0) {
    const [{ data: pendingBoxReturns }, { data: pendingMatReturns }] = await Promise.all([
      supabase
        .from('order_box_returns')
        .select('container_box_id')
        .in('counter_id', counterIds)
        .is('returned_at', null)
        .is('cancelled_at', null),
      supabase
        .from('material_returns')
        .select('material_return_boxes(container_box_id)')
        .in('counter_id', counterIds)
        .eq('status', 'PENDING'),
    ]);

    for (const r of pendingBoxReturns || []) {
      if (r.container_box_id) boxIds.add(r.container_box_id);
    }
    for (const mr of pendingMatReturns || []) {
      const mrb = (mr.material_return_boxes as Array<{ container_box_id?: string }>) || [];
      for (const b of mrb) {
        if (b.container_box_id) boxIds.add(b.container_box_id);
      }
    }
  }

  return {
    boxIds: Array.from(boxIds),
    counterIds,
  };
}

export async function listBoxes(
  filters: BoxFilterDTO,
  scopedCounterIds?: string[],
  scopedBoxIds?: string[],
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

  if (scopedBoxIds !== undefined && scopedBoxIds.length === 0) {
    return { items: [], pagination: buildPagination(0, page, limit) };
  }

  let query = supabase
    .from('container_boxes')
    .select('*, current_counter:counters(id, code, name, type)', { count: 'exact' })
    .is('deleted_at', null)
    .order('box_code', { ascending: true })
    .range(from, to);

  if (filters.status) {
    query = query.eq('status', filters.status);
  }
  if (filters.counter_id) {
    query = query.eq('current_counter_id', filters.counter_id);
  } else if (scopedCounterIds) {
    query = query.in('current_counter_id', scopedCounterIds);
  }
  if (scopedBoxIds) {
    query = query.in('id', scopedBoxIds);
  }
  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.ilike('box_code', `%${kw}%`);
    }
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as ContainerBox[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function getPdcReturnableBoxes(counterId: string): Promise<ContainerBox[]> {
  const { data: boxes, error: boxErr } = await supabase
    .from('container_boxes')
    .select('*, current_counter:counters(id, code, name, type)')
    .eq('status', 'AT_PDC')
    .eq('current_counter_id', counterId)
    .is('deleted_at', null)
    .order('box_code', { ascending: true });

  if (boxErr) {
    throw new AppError(500, boxErr.message);
  }

  if (!boxes || boxes.length === 0) {
    return [];
  }

  const boxIds = (boxes as ContainerBox[]).map((b) => b.id);
  const [{ data: pendingBoxReturns }, { data: activeMaterialReturnBoxes }] = await Promise.all([
    supabase
      .from('order_box_returns')
      .select('container_box_id')
      .in('container_box_id', boxIds)
      .is('returned_at', null)
      .is('cancelled_at', null),
    supabase
      .from('material_return_boxes')
      .select('container_box_id, material_return:material_returns!inner(status)')
      .in('container_box_id', boxIds)
      .in('material_return.status', ['PENDING', 'IN_TRANSIT']),
  ]);

  const blockedIds = new Set<string>([
    ...((pendingBoxReturns || []).map((r) => r.container_box_id) as string[]),
    ...((activeMaterialReturnBoxes || []).map((r) => r.container_box_id) as string[]),
  ]);

  return (boxes as ContainerBox[]).filter((b) => !blockedIds.has(b.id));
}

export async function getBoxById(
  id: string,
  scopedCounterIds?: string[],
  scopedBoxIds?: string[],
): Promise<ContainerBox> {
  const { data, error } = await supabase
    .from('container_boxes')
    .select('*, current_counter:counters(id, code, name, type)')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Container Box tidak ditemukan');
  }

  if (
    scopedCounterIds !== undefined &&
    (!data.current_counter_id || !scopedCounterIds.includes(data.current_counter_id))
  ) {
    throw new AppError(403, 'Akses ditolak: Container Box ini tidak berada di counter PDC Anda');
  }

  if (scopedBoxIds !== undefined && !scopedBoxIds.includes(data.id)) {
    throw new AppError(403, 'Akses ditolak: Container Box ini tidak termasuk dalam trip Anda');
  }

  return data as ContainerBox;
}

async function assertBoxAccessibleByCounters(
  boxId: string,
  scopedCounterIds: string[],
): Promise<ContainerBox> {
  const box = await getBoxById(boxId);
  if (box.current_counter_id && scopedCounterIds.includes(box.current_counter_id)) {
    return box;
  }

  if (scopedCounterIds.length > 0) {
    const [{ data: usages }, { data: returns }] = await Promise.all([
      supabase
        .from('order_box_usages')
        .select('id, order:orders!inner(counter_id)')
        .eq('container_box_id', boxId)
        .in('order.counter_id', scopedCounterIds)
        .limit(1),
      supabase
        .from('order_box_returns')
        .select('id')
        .eq('container_box_id', boxId)
        .in('counter_id', scopedCounterIds)
        .limit(1),
    ]);

    if ((usages && usages.length > 0) || (returns && returns.length > 0)) {
      return box;
    }
  }

  throw new AppError(
    403,
    'Akses ditolak: Container Box ini tidak berada atau digunakan pada counter PDC Anda',
  );
}

async function assertOrderInScopedCounters(
  orderId: string,
  scopedCounterIds: string[],
): Promise<void> {
  const { data: order, error } = await supabase
    .from('orders')
    .select('counter_id')
    .eq('id', orderId)
    .is('deleted_at', null)
    .single();

  if (error || !order || !scopedCounterIds.includes(order.counter_id)) {
    throw new AppError(403, 'Akses ditolak: Order ini tidak berasal dari counter PDC Anda');
  }
}

function buildScopedHistoryCounterOr(scopedCounterIds: string[]): string {
  const validIds = scopedCounterIds.filter((id) => UUID_REGEX.test(id));
  const list = validIds.join(',');
  return `from_counter_id.in.(${list}),to_counter_id.in.(${list})`;
}

export async function createBox(payload: CreateBoxDTO): Promise<ContainerBox> {
  const { data, error } = await supabase
    .from('container_boxes')
    .insert({
      box_code: payload.box_code,
      status: payload.status ?? 'AVAILABLE',
      current_counter_id: payload.current_counter_id ?? null,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal membuat Container Box');
  }

  return data as ContainerBox;
}

export async function updateBox(
  id: string,
  payload: UpdateBoxDTO,
  userId: string,
  roleCode: string,
): Promise<ContainerBox> {
  const existing = await getBoxById(id);

  if (payload.box_code !== undefined && payload.box_code !== existing.box_code) {
    if (roleCode !== 'SUPER_ADMIN') {
      throw new AppError(403, 'Hanya SUPER_ADMIN yang dapat mengubah box_code');
    }

    const { error: codeErr } = await supabase
      .from('container_boxes')
      .update({ box_code: payload.box_code })
      .eq('id', id)
      .is('deleted_at', null);

    if (codeErr) {
      throw new AppError(400, codeErr.message);
    }
  }

  const targetStatus = payload.status ?? existing.status;
  const targetCounterId =
    payload.current_counter_id !== undefined
      ? payload.current_counter_id
      : existing.current_counter_id;

  const statusOrLocationChanged =
    (payload.status !== undefined && payload.status !== existing.status) ||
    (payload.current_counter_id !== undefined &&
      payload.current_counter_id !== existing.current_counter_id);

  if (statusOrLocationChanged) {
    const { error: rpcError } = await supabase.rpc('fn_admin_update_box_status', {
      p_box_id: id,
      p_new_status: targetStatus,
      p_new_counter_id: targetCounterId,
      p_notes: payload.notes || null,
      p_user_id: userId,
    });

    if (rpcError) {
      throw mapRpcError(rpcError, 'Gagal memperbarui status box');
    }
  }

  return getBoxById(id);
}

export async function deleteBox(id: string): Promise<void> {
  const box = await getBoxById(id);
  if (box.status === 'TRANSIT') {
    throw new AppError(400, 'Container Box sedang TRANSIT, tidak dapat dihapus');
  }

  const { error } = await supabase
    .from('container_boxes')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null);

  if (error) {
    throw new AppError(500, error.message);
  }
}

export async function registerBoxReturnsBatch(payload: RegisterBoxReturnsBatchDTO, userId: string) {
  const { data, error } = await supabase.rpc('fn_register_box_returns_batch', {
    p_counter_id: payload.counter_id,
    p_box_ids: payload.container_box_ids,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal mendaftarkan batch box return');
  }

  const driverIds = await findActiveTripDriversForCounter(payload.counter_id);
  await Promise.allSettled([
    ...(driverIds.length > 0
      ? [
          sendNotificationToUsers(
            driverIds,
            'Box Retur Siap Diambil',
            `${payload.container_box_ids.length} box kosong siap pickup dari PDC`,
            {
              type: 'BOX_RETURN_REGISTERED',
              counter_id: payload.counter_id,
              box_count: String(payload.container_box_ids.length),
            },
          ),
        ]
      : []),
    sendNotificationToRole(
      'WAREHOUSE_STAFF',
      'Antrean Box Retur Baru',
      `${payload.container_box_ids.length} box kosong didaftarkan untuk retur`,
      {
        type: 'BOX_RETURN_REGISTERED',
        counter_id: payload.counter_id,
        box_count: String(payload.container_box_ids.length),
      },
    ),
  ]);

  return data;
}

export async function listBoxReturns(filters: BoxReturnFilterDTO, scopedCounterIds?: string[]) {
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
    .from('order_box_returns')
    .select(
      `*,
      counter:counters(id, code, name, type),
      box:container_boxes(id, box_code, status),
      registered_by_user:users!order_box_returns_registered_by_fkey(id, full_name)`,
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filters.counter_id) {
    query = query.eq('counter_id', filters.counter_id);
  } else if (scopedCounterIds) {
    query = query.in('counter_id', scopedCounterIds);
  }

  if (filters.container_box_id) {
    query = query.eq('container_box_id', filters.container_box_id);
  }

  if (filters.status === 'PENDING') {
    query = query.is('returned_at', null).is('cancelled_at', null);
  } else if (filters.status === 'RETURNED') {
    query = query.not('returned_at', 'is', null);
  } else if (filters.status === 'CANCELLED') {
    query = query.not('cancelled_at', 'is', null);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as OrderBoxReturn[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function cancelBoxReturn(
  returnId: string,
  userId: string,
  scopedCounterIds?: string[],
) {
  const { data: existing, error: findErr } = await supabase
    .from('order_box_returns')
    .select('id, counter_id')
    .eq('id', returnId)
    .single();

  if (findErr || !existing) {
    throw new AppError(404, 'Data box return tidak ditemukan');
  }

  if (scopedCounterIds !== undefined && !scopedCounterIds.includes(existing.counter_id)) {
    throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter retur ini');
  }

  const { data, error } = await supabase.rpc('fn_cancel_box_return', {
    p_return_id: returnId,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal membatalkan box return');
  }

  return data;
}

export async function verifyBoxReturn(returnId: string, userId: string) {
  const { data: existing, error: findErr } = await supabase
    .from('order_box_returns')
    .select('id')
    .eq('id', returnId)
    .single();

  if (findErr || !existing) {
    throw new AppError(404, 'Data retur box tidak ditemukan');
  }

  const { data, error } = await supabase.rpc('fn_verify_box_return', {
    p_return_id: returnId,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal memverifikasi retur box');
  }

  return data;
}

export async function getBoxHistory(
  filters: BoxHistoryFilterDTO,
  fixedBoxId?: string,
  scopedCounterIds?: string[],
) {
  const { page, limit, from, to } = parsePagination(filters);

  if (fixedBoxId && scopedCounterIds !== undefined) {
    await assertBoxAccessibleByCounters(fixedBoxId, scopedCounterIds);
  }
  if (scopedCounterIds !== undefined) {
    if (scopedCounterIds.length === 0) {
      return { items: [], pagination: buildPagination(0, page, limit) };
    }
    if (filters.order_id) {
      await assertOrderInScopedCounters(filters.order_id, scopedCounterIds);
    }
  }

  const boxId = fixedBoxId || filters.container_box_id;

  let query = supabase
    .from('v_box_history')
    .select('*', { count: 'exact' })
    .order('moved_at', { ascending: false })
    .range(from, to);

  if (scopedCounterIds && scopedCounterIds.length > 0) {
    query = query.or(buildScopedHistoryCounterOr(scopedCounterIds));
  }
  if (boxId) {
    query = query.eq('container_box_id', boxId);
  }
  if (filters.order_id) {
    query = query.eq('order_id', filters.order_id);
  }
  if (filters.from_date) {
    query = query.gte('moved_at', filters.from_date);
  }
  if (filters.to_date) {
    query = query.lte('moved_at', filters.to_date);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as BoxHistoryEntry[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function getBoxUsageHistory(
  filters: BoxHistoryFilterDTO,
  fixedBoxId?: string,
  scopedCounterIds?: string[],
) {
  const { page, limit, from, to } = parsePagination(filters);

  if (fixedBoxId && scopedCounterIds !== undefined) {
    await assertBoxAccessibleByCounters(fixedBoxId, scopedCounterIds);
  }
  if (scopedCounterIds !== undefined) {
    if (scopedCounterIds.length === 0) {
      return { items: [], pagination: buildPagination(0, page, limit) };
    }
    if (filters.order_id) {
      await assertOrderInScopedCounters(filters.order_id, scopedCounterIds);
    }
  }

  const boxId = fixedBoxId || filters.container_box_id;

  let query = supabase
    .from('v_box_usage_history')
    .select('*', { count: 'exact' })
    .order('packed_at', { ascending: false })
    .range(from, to);

  if (scopedCounterIds && scopedCounterIds.length > 0) {
    query = query.in('destination_counter_id', scopedCounterIds);
  }
  if (boxId) {
    query = query.eq('container_box_id', boxId);
  }
  if (filters.order_id) {
    query = query.eq('order_id', filters.order_id);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as BoxUsageHistoryEntry[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function getBoxTracking(
  boxId: string,
  scopedCounterIds?: string[],
): Promise<BoxTrackingResponse> {
  let movementsQuery = supabase
    .from('v_box_history')
    .select('*')
    .eq('container_box_id', boxId)
    .order('moved_at', { ascending: false })
    .limit(100);

  let outboundQuery = supabase
    .from('v_box_usage_history')
    .select('*')
    .eq('container_box_id', boxId)
    .order('packed_at', { ascending: false })
    .limit(100);

  let returnQuery = supabase
    .from('v_box_return_usage_history')
    .select('*')
    .eq('container_box_id', boxId)
    .order('returned_requested_at', { ascending: false })
    .limit(100);

  if (scopedCounterIds && scopedCounterIds.length > 0) {
    movementsQuery = movementsQuery.or(buildScopedHistoryCounterOr(scopedCounterIds));
    outboundQuery = outboundQuery.in('destination_counter_id', scopedCounterIds);
    returnQuery = returnQuery.in('source_counter_id', scopedCounterIds);
  }

  const boxPromise =
    scopedCounterIds !== undefined
      ? assertBoxAccessibleByCounters(boxId, scopedCounterIds)
      : getBoxById(boxId);

  if (scopedCounterIds !== undefined) {
    const box = await boxPromise;
    const [movementsRes, outboundRes, returnRes] = await Promise.all([
      movementsQuery,
      outboundQuery,
      returnQuery,
    ]);

    if (movementsRes.error) throw new AppError(500, movementsRes.error.message);
    if (outboundRes.error) throw new AppError(500, outboundRes.error.message);
    if (returnRes.error) throw new AppError(500, returnRes.error.message);

    return {
      box,
      movements: (movementsRes.data as BoxHistoryEntry[]) || [],
      outbound_usages: (outboundRes.data as BoxUsageHistoryEntry[]) || [],
      return_usages: (returnRes.data as BoxReturnUsageHistoryEntry[]) || [],
    };
  }

  const [box, movementsRes, outboundRes, returnRes] = await Promise.all([
    boxPromise,
    movementsQuery,
    outboundQuery,
    returnQuery,
  ]);

  if (movementsRes.error) throw new AppError(500, movementsRes.error.message);
  if (outboundRes.error) throw new AppError(500, outboundRes.error.message);
  if (returnRes.error) throw new AppError(500, returnRes.error.message);

  return {
    box,
    movements: (movementsRes.data as BoxHistoryEntry[]) || [],
    outbound_usages: (outboundRes.data as BoxUsageHistoryEntry[]) || [],
    return_usages: (returnRes.data as BoxReturnUsageHistoryEntry[]) || [],
  };
}

export async function getBoxUsageContents(
  boxId: string,
  orderId: string,
  scopedCounterIds?: string[],
) {
  if (scopedCounterIds !== undefined) {
    await assertBoxAccessibleByCounters(boxId, scopedCounterIds);
  }

  const { data: usage, error: usageErr } = await supabase
    .from('order_box_usages')
    .select('id, container_box_id, order_id, created_at, order:orders(counter_id)')
    .eq('container_box_id', boxId)
    .eq('order_id', orderId)
    .single();

  if (usageErr || !usage) {
    throw new AppError(404, 'Pemakaian box untuk order tersebut tidak ditemukan');
  }

  if (scopedCounterIds !== undefined) {
    const orderRel = Array.isArray(usage.order) ? usage.order[0] : usage.order;
    const orderCounterId = (orderRel as { counter_id?: string } | null)?.counter_id;
    if (!orderCounterId || !scopedCounterIds.includes(orderCounterId)) {
      throw new AppError(403, 'Akses ditolak: Order ini tidak berasal dari counter PDC Anda');
    }
  }

  const { data: contents, error: contentErr } = await supabase
    .from('order_box_contents')
    .select(
      `id, quantity,
      order_film_detail:order_film_details(
        id, requested_quantity, total_quantity,
        package_position:package_positions(id, position_name),
        film_product:film_products(id, brand, type_code)
      )`,
    )
    .eq('order_box_usage_id', usage.id);

  if (contentErr) {
    throw new AppError(500, contentErr.message);
  }

  return {
    usage,
    contents: contents || [],
  };
}
