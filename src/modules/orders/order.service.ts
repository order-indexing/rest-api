import { supabase } from '../../config/supabase';
import { AppError, mapRpcError } from '../../middlewares/error.middleware';
import { buildPagination, parsePagination } from '../../utils/pagination';
import { sanitizePostgrestSearch } from '../../utils/validate';
import { sendNotification, sendNotificationToRole } from '../notifications/notifications.service';
import { Order, PackingSummaryItem, PackingSummaryResponse } from './order.interface';
import {
  ApproveOrderDTO,
  AssignBoxToOrderDTO,
  CreateOrderDTO,
  OrderFilterDTO,
  RejectOrderDTO,
  UpdateOrderDTO,
  UpsertBoxContentsDTO,
} from './order.schema';

const ORDER_DETAIL_SELECT = `
  *,
  counter:counters(id, code, name, type),
  requester:users!orders_requester_id_fkey(id, full_name, email, role:roles(code)),
  approver:users!orders_approved_by_fkey(id, full_name, email, role:roles(code)),
  processor:users!orders_processed_by_fkey(id, full_name, email, role:roles(code)),
  verifier:users!orders_verified_by_fkey(id, full_name, email, role:roles(code)),
  rejecter:users!orders_rejected_by_fkey(id, full_name, email, role:roles(code)),
  order_film_requests(
    id, order_id, package_id, unit_quantity,
    package:packages(id, name, vehicle:vehicles(id, code, name, img_url)),
    order_film_details(
      id, order_film_request_id, package_position_id, film_product_id, total_quantity, adjustment_notes,
      package_position:package_positions(id, position_name),
      film_product:film_products(id, brand, type_code)
    )
  ),
  order_inventory_details(
    id, order_id, inventory_item_id, quantity, adjustment_notes,
    inventory_item:inventory_items(id, name, unit)
  ),
  order_box_usages(
    id, order_id, container_box_id, created_at,
    container_box:container_boxes(id, box_code, status),
    order_box_contents(id, order_film_detail_id, quantity)
  )
`;

async function validateAndExpandFilmRequests(
  counterId: string,
  filmRequests: Array<{ package_id: string; unit_quantity: number }>,
) {
  const pkgIds = [...new Set(filmRequests.map((r) => r.package_id))];
  const { data: packages, error } = await supabase
    .from('packages')
    .select(
      'id, counter_id, is_active, package_positions(id, film_product_id, quantity_per_unit, is_active, deleted_at)',
    )
    .in('id', pkgIds)
    .is('deleted_at', null);

  if (error) {
    throw new AppError(500, error.message);
  }

  type PackagePositionRow = {
    id: string;
    film_product_id: string;
    quantity_per_unit: number;
    is_active: boolean;
    deleted_at: string | null;
  };

  const pkgMap = new Map(
    (packages || []).map((p) => {
      const activePositions = ((p.package_positions as PackagePositionRow[]) || []).filter(
        (pp) => pp.is_active && !pp.deleted_at,
      );
      return [
        p.id,
        {
          id: p.id as string,
          counter_id: p.counter_id as string,
          is_active: p.is_active as boolean,
          activePositions,
        },
      ];
    }),
  );

  for (const reqItem of filmRequests) {
    const pkg = pkgMap.get(reqItem.package_id);
    if (!pkg) {
      throw new AppError(400, `Paket ${reqItem.package_id} tidak ditemukan`);
    }
    if (!pkg.is_active) {
      throw new AppError(400, `Paket ${reqItem.package_id} sedang non-aktif`);
    }
    if (pkg.counter_id !== counterId) {
      throw new AppError(403, `Paket ${reqItem.package_id} bukan milik counter PDC tujuan`);
    }
    if (pkg.activePositions.length === 0) {
      throw new AppError(400, `Paket ${reqItem.package_id} belum memiliki posisi film aktif`);
    }
  }

  return pkgMap;
}

async function insertOrderLineItems(
  orderId: string,
  counterId: string,
  filmRequests: Array<{ package_id: string; unit_quantity: number }>,
  inventoryItems?: Array<{ inventory_item_id: string; quantity: number }>,
) {
  const pkgMap = await validateAndExpandFilmRequests(counterId, filmRequests);

  for (const reqItem of filmRequests) {
    const pkg = pkgMap.get(reqItem.package_id)!;
    const { data: filmReq, error: reqErr } = await supabase
      .from('order_film_requests')
      .insert({
        order_id: orderId,
        package_id: reqItem.package_id,
        unit_quantity: reqItem.unit_quantity,
      })
      .select('id')
      .single();

    if (reqErr || !filmReq) {
      throw new AppError(500, reqErr?.message || 'Gagal menyimpan order_film_requests');
    }

    const details = pkg.activePositions.map((pp) => {
      const qty = reqItem.unit_quantity * pp.quantity_per_unit;
      return {
        order_film_request_id: filmReq.id,
        package_position_id: pp.id,
        film_product_id: pp.film_product_id,
        requested_quantity: qty,
        total_quantity: qty,
      };
    });

    const { error: detErr } = await supabase.from('order_film_details').insert(details);
    if (detErr) {
      throw new AppError(500, detErr.message);
    }
  }

  if (inventoryItems && inventoryItems.length > 0) {
    const invIds = [...new Set(inventoryItems.map((i) => i.inventory_item_id))];
    const { data: validItems, error: invCheckErr } = await supabase
      .from('inventory_items')
      .select('id, is_active')
      .in('id', invIds)
      .is('deleted_at', null);

    if (invCheckErr) {
      throw new AppError(500, invCheckErr.message);
    }
    const validSet = new Set((validItems || []).filter((i) => i.is_active).map((i) => i.id));
    for (const inv of inventoryItems) {
      if (!validSet.has(inv.inventory_item_id)) {
        throw new AppError(
          400,
          `Inventory item ${inv.inventory_item_id} tidak ditemukan atau non-aktif`,
        );
      }
    }

    const invRows = inventoryItems.map((inv) => ({
      order_id: orderId,
      inventory_item_id: inv.inventory_item_id,
      requested_quantity: inv.quantity,
      quantity: inv.quantity,
    }));

    const { error: invInsertErr } = await supabase.from('order_inventory_details').insert(invRows);
    if (invInsertErr) {
      throw new AppError(500, invInsertErr.message);
    }
  }
}

export type OrderScope = string[] | { counterIds?: string[]; orderIds?: string[] };

function normalizeOrderScope(scope?: OrderScope): {
  counterIds?: string[];
  orderIds?: string[];
} {
  if (scope === undefined) return {};
  if (Array.isArray(scope)) return { counterIds: scope };
  return scope;
}

export async function listOrders(filters: OrderFilterDTO, scope?: OrderScope) {
  const { page, limit, from, to } = parsePagination(filters);
  const { counterIds: scopedCounterIds, orderIds: scopedOrderIds } = normalizeOrderScope(scope);

  if (scopedCounterIds !== undefined) {
    if (filters.counter_id && !scopedCounterIds.includes(filters.counter_id)) {
      throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter ini');
    }
    if (scopedCounterIds.length === 0) {
      return { items: [], pagination: buildPagination(0, page, limit) };
    }
  }

  if (scopedOrderIds !== undefined && scopedOrderIds.length === 0) {
    return { items: [], pagination: buildPagination(0, page, limit) };
  }

  let query = supabase
    .from('orders')
    .select(
      `*,
      counter:counters(id, code, name, type),
      requester:users!orders_requester_id_fkey(id, full_name, email)`,
      { count: 'exact' },
    )
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filters.status) {
    query = query.eq('status', filters.status);
  }
  if (filters.order_type) {
    query = query.eq('order_type', filters.order_type);
  }
  if (filters.counter_id) {
    query = query.eq('counter_id', filters.counter_id);
  } else if (scopedCounterIds) {
    query = query.in('counter_id', scopedCounterIds);
  }
  if (scopedOrderIds) {
    query = query.in('id', scopedOrderIds);
  }
  if (filters.from_date) {
    query = query.gte('created_at', filters.from_date);
  }
  if (filters.to_date) {
    query = query.lte('created_at', filters.to_date);
  }
  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.ilike('order_number', `%${kw}%`);
    }
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as Order[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function getOrderById(id: string, scope?: OrderScope): Promise<Order> {
  const { counterIds: scopedCounterIds, orderIds: scopedOrderIds } = normalizeOrderScope(scope);

  const { data, error } = await supabase
    .from('orders')
    .select(ORDER_DETAIL_SELECT)
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Order tidak ditemukan');
  }

  if (scopedCounterIds !== undefined && !scopedCounterIds.includes(data.counter_id)) {
    throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter order ini');
  }

  if (scopedOrderIds !== undefined && !scopedOrderIds.includes(data.id)) {
    throw new AppError(403, 'Akses ditolak: Order ini tidak termasuk dalam trip Anda');
  }

  return data as Order;
}

async function assertOrderAccessLight(id: string, scope?: OrderScope): Promise<void> {
  const { counterIds: scopedCounterIds, orderIds: scopedOrderIds } = normalizeOrderScope(scope);

  const { data, error } = await supabase
    .from('orders')
    .select('id, counter_id')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Order tidak ditemukan');
  }

  if (scopedCounterIds !== undefined && !scopedCounterIds.includes(data.counter_id)) {
    throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter order ini');
  }

  if (scopedOrderIds !== undefined && !scopedOrderIds.includes(data.id)) {
    throw new AppError(403, 'Akses ditolak: Order ini tidak termasuk dalam trip Anda');
  }
}

export async function createOrder(payload: CreateOrderDTO, userId: string): Promise<Order> {
  const { data: counter, error: counterErr } = await supabase
    .from('counters')
    .select('id, code, type')
    .eq('id', payload.counter_id)
    .is('deleted_at', null)
    .single();

  if (counterErr || !counter) {
    throw new AppError(404, 'Counter tidak ditemukan');
  }
  if (counter.type !== 'PDC') {
    throw new AppError(400, 'Order hanya dapat dibuat untuk counter bertipe PDC');
  }

  const { data: orderNumber, error: numErr } = await supabase.rpc('fn_next_document_number', {
    p_doc_type: 'ORD',
    p_counter_id: counter.id,
    p_counter_code: counter.code,
  });

  if (numErr || !orderNumber) {
    throw new AppError(500, numErr?.message || 'Gagal menghasilkan nomor order');
  }

  const { data: created, error: createErr } = await supabase
    .from('orders')
    .insert({
      order_number: orderNumber as string,
      counter_id: payload.counter_id,
      requester_id: userId,
      order_type: 'REGULAR',
      status: 'PENDING',
      notes: payload.notes ?? null,
    })
    .select('id')
    .single();

  if (createErr || !created) {
    throw new AppError(400, createErr?.message || 'Gagal membuat order');
  }

  await insertOrderLineItems(
    created.id,
    payload.counter_id,
    payload.film_requests,
    payload.inventory_items,
  );

  await sendNotificationToRole(
    'SUPERVISOR',
    'Order Baru Menunggu Persetujuan',
    `Order ${orderNumber as string} menunggu approval Anda`,
    {
      type: 'ORDER_CREATED',
      order_id: created.id,
      order_number: String(orderNumber),
      counter_id: payload.counter_id,
    },
  );

  return getOrderById(created.id);
}

export interface UpdateOrderActor {
  userId: string;
  roleCode: string;
  scopedCounterIds?: string[];
}

export async function updateOrder(
  id: string,
  payload: UpdateOrderDTO,
  actor: UpdateOrderActor,
): Promise<Order> {
  const existing = await getOrderById(id, actor.scopedCounterIds);

  if (existing.status === 'PENDING') {
    if (actor.roleCode !== 'PDC_STAFF' && actor.roleCode !== 'SUPER_ADMIN') {
      throw new AppError(
        403,
        'Hanya PDC_STAFF atau SUPER_ADMIN yang dapat mengubah order berstatus PENDING',
      );
    }

    if (payload.notes !== undefined) {
      const { error: updErr } = await supabase
        .from('orders')
        .update({ notes: payload.notes })
        .eq('id', id);

      if (updErr) {
        throw new AppError(500, updErr.message);
      }
    }

    if (payload.film_requests) {
      await supabase.from('order_film_requests').delete().eq('order_id', id);
      await insertOrderLineItems(id, existing.counter_id, payload.film_requests, undefined);
    }

    if (payload.inventory_items !== undefined) {
      const { error: invErr } = await supabase.rpc('fn_update_order_inventory_items', {
        p_order_id: id,
        p_user_id: actor.userId,
        p_inventory_items: payload.inventory_items,
      });
      if (invErr) {
        throw mapRpcError(invErr, 'Gagal memperbarui item inventory order');
      }
    }

    return getOrderById(id);
  }

  if (existing.status === 'APPROVED' || existing.status === 'PROCESSING') {
    if (payload.film_requests !== undefined || payload.notes !== undefined) {
      throw new AppError(
        400,
        'Setelah order disetujui (APPROVED/PROCESSING), hanya inventory_items yang dapat diubah',
      );
    }
    if (payload.inventory_items === undefined) {
      throw new AppError(
        400,
        'Field inventory_items wajib diisi untuk memperbarui item inventory order',
      );
    }

    const { error: invErr } = await supabase.rpc('fn_update_order_inventory_items', {
      p_order_id: id,
      p_user_id: actor.userId,
      p_inventory_items: payload.inventory_items,
    });
    if (invErr) {
      throw mapRpcError(invErr, 'Gagal memperbarui item inventory order');
    }

    const notifData = {
      type: 'ORDER_INVENTORY_UPDATED',
      order_id: existing.id,
      order_number: existing.order_number,
      counter_id: existing.counter_id,
      status: existing.status,
    };

    await Promise.allSettled([
      sendNotificationToRole(
        'WAREHOUSE_STAFF',
        'Item Inventory Order Diperbarui',
        `Daftar item inventory pada order ${existing.order_number} (${existing.status}) telah diperbarui`,
        notifData,
      ),
      sendNotificationToRole(
        'SUPERVISOR',
        'Item Inventory Order Diperbarui',
        `Daftar item inventory pada order ${existing.order_number} (${existing.status}) telah diperbarui`,
        notifData,
      ),
    ]);

    return getOrderById(id);
  }

  throw new AppError(
    400,
    'Order hanya dapat diubah saat PENDING, atau khusus inventory_items saat APPROVED/PROCESSING',
  );
}

export async function deleteOrder(id: string, scopedCounterIds?: string[]): Promise<void> {
  const existing = await getOrderById(id, scopedCounterIds);

  if (existing.status !== 'PENDING') {
    throw new AppError(400, 'Hanya order berstatus PENDING yang dapat dihapus');
  }

  const { error } = await supabase
    .from('orders')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .is('deleted_at', null);

  if (error) {
    throw new AppError(500, error.message);
  }
}

export async function approveOrder(id: string, payload: ApproveOrderDTO, userId: string) {
  const { data, error } = await supabase.rpc('fn_approve_order', {
    p_order_id: id,
    p_user_id: userId,
    p_notes: payload.notes ?? null,
    p_film_adjustments: payload.film_adjustments ?? [],
    p_inventory_adjustments: payload.inventory_adjustments ?? [],
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal menyetujui order');
  }

  const result = data as {
    id: string;
    order_number: string;
    requester_id: string;
    qty_adjusted?: boolean;
  };

  await Promise.allSettled([
    sendNotification(
      result.requester_id,
      'Order Disetujui',
      `Order ${result.order_number} telah disetujui Supervisor`,
      {
        type: 'ORDER_APPROVED',
        order_id: result.id,
        order_number: result.order_number,
        qty_adjusted: String(Boolean(result.qty_adjusted)),
      },
    ),
    sendNotificationToRole(
      'WAREHOUSE_STAFF',
      'Order Siap Diproses Warehouse',
      `Order ${result.order_number} telah disetujui dan siap di-pack`,
      {
        type: 'ORDER_APPROVED',
        order_id: result.id,
        order_number: result.order_number,
        qty_adjusted: String(Boolean(result.qty_adjusted)),
      },
    ),
  ]);

  return data;
}

export async function rejectOrder(id: string, payload: RejectOrderDTO, userId: string) {
  const { data, error } = await supabase.rpc('fn_reject_order', {
    p_order_id: id,
    p_user_id: userId,
    p_reason: payload.reject_reason,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal menolak order');
  }

  const result = data as { id: string; order_number: string; requester_id: string };

  await Promise.allSettled([
    sendNotification(
      result.requester_id,
      'Order Ditolak',
      `Order ${result.order_number} ditolak: ${payload.reject_reason}`,
      {
        type: 'ORDER_REJECTED',
        order_id: result.id,
        order_number: result.order_number,
        reject_reason: payload.reject_reason,
      },
    ),
  ]);

  return data;
}

export async function processOrder(id: string, userId: string) {
  const { data, error } = await supabase.rpc('fn_process_order', {
    p_order_id: id,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal memproses order');
  }

  return data;
}

export async function assignBoxToOrder(id: string, payload: AssignBoxToOrderDTO, userId: string) {
  const { data, error } = await supabase.rpc('fn_assign_box_to_order', {
    p_order_id: id,
    p_box_id: payload.container_box_id,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal mengalokasikan box ke order');
  }

  return data;
}

export async function unassignBoxFromOrder(id: string, boxUsageId: string, userId: string) {
  const { error } = await supabase.rpc('fn_unassign_box_from_order', {
    p_order_id: id,
    p_box_usage_id: boxUsageId,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal melepas box dari order');
  }
}

export async function getPackingSummary(id: string): Promise<PackingSummaryResponse> {
  const order = await getOrderById(id);

  const details: Array<{
    id: string;
    package_position_id: string;
    film_product_id: string;
    total_quantity: number;
    position_name: string;
    film_brand: string;
    film_type_code: string;
  }> = [];

  for (const reqItem of order.order_film_requests || []) {
    for (const det of reqItem.order_film_details || []) {
      details.push({
        id: det.id,
        package_position_id: det.package_position_id,
        film_product_id: det.film_product_id,
        total_quantity: det.total_quantity,
        position_name: det.package_position?.position_name || '',
        film_brand: det.film_product?.brand || '',
        film_type_code: det.film_product?.type_code || '',
      });
    }
  }

  const packedTotals = new Map<string, number>();
  for (const usage of order.order_box_usages || []) {
    for (const content of usage.order_box_contents || []) {
      packedTotals.set(
        content.order_film_detail_id,
        (packedTotals.get(content.order_film_detail_id) || 0) + content.quantity,
      );
    }
  }

  const items: PackingSummaryItem[] = details.map((d) => {
    const packed = packedTotals.get(d.id) || 0;
    const remaining = Math.max(0, d.total_quantity - packed);
    return {
      order_film_detail_id: d.id,
      package_position_id: d.package_position_id,
      position_name: d.position_name,
      film_product_id: d.film_product_id,
      film_brand: d.film_brand,
      film_type_code: d.film_type_code,
      total_quantity: d.total_quantity,
      packed_quantity: packed,
      remaining_quantity: remaining,
      is_packed_complete: packed >= d.total_quantity,
    };
  });

  const isFullyPacked = items.length > 0 && items.every((i) => i.is_packed_complete);

  return {
    order_id: order.id,
    order_number: order.order_number,
    status: order.status,
    is_fully_packed: isFullyPacked,
    items,
  };
}

export async function getDriverOrderIds(driverId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('delivery_trips')
    .select('id, trip_stops(id, trip_stop_orders(order_id, deleted_at))')
    .eq('driver_id', driverId)
    .is('deleted_at', null);

  if (error) {
    throw new AppError(500, error.message);
  }

  const orderIds = new Set<string>();
  for (const trip of data || []) {
    const stops =
      (trip.trip_stops as Array<{
        trip_stop_orders?: Array<{ order_id: string; deleted_at?: string | null }>;
      }>) || [];
    for (const stop of stops) {
      for (const tso of stop.trip_stop_orders || []) {
        if (!tso.deleted_at && tso.order_id) {
          orderIds.add(tso.order_id);
        }
      }
    }
  }
  return Array.from(orderIds);
}

export async function upsertBoxContents(
  orderId: string,
  boxUsageId: string,
  payload: UpsertBoxContentsDTO,
) {
  const { data: usage, error: usageErr } = await supabase
    .from('order_box_usages')
    .select('id, order_id, order:orders(id, order_number, status)')
    .eq('id', boxUsageId)
    .single();

  if (usageErr || !usage || usage.order_id !== orderId) {
    throw new AppError(404, 'Alokasi box tidak ditemukan pada order ini');
  }

  const orderRel = Array.isArray(usage.order) ? usage.order[0] : usage.order;
  const orderInfo = orderRel as { id: string; order_number: string; status: string } | null;

  if (!orderInfo || orderInfo.status !== 'PROCESSING') {
    throw new AppError(400, 'Pengisian box hanya diperbolehkan saat order berstatus PROCESSING');
  }

  const order = await getOrderById(usage.order_id);
  const detailTotalMap = new Map<string, number>();
  const otherBoxPackedMap = new Map<string, number>();

  for (const reqItem of order.order_film_requests || []) {
    for (const det of reqItem.order_film_details || []) {
      detailTotalMap.set(det.id, det.total_quantity);
    }
  }

  for (const boxUsage of order.order_box_usages || []) {
    if (boxUsage.id === boxUsageId) continue;
    for (const content of boxUsage.order_box_contents || []) {
      otherBoxPackedMap.set(
        content.order_film_detail_id,
        (otherBoxPackedMap.get(content.order_film_detail_id) || 0) + content.quantity,
      );
    }
  }

  for (const item of payload.items) {
    const maxTotal = detailTotalMap.get(item.order_film_detail_id);
    if (maxTotal === undefined) {
      throw new AppError(400, `order_film_detail_id ${item.order_film_detail_id} tidak valid`);
    }
    const packedElsewhere = otherBoxPackedMap.get(item.order_film_detail_id) || 0;
    if (packedElsewhere + item.quantity > maxTotal) {
      throw new AppError(
        400,
        `Total qty packed (${packedElsewhere + item.quantity}) melebihi total_quantity (${maxTotal})`,
      );
    }
  }

  await supabase.from('order_box_contents').delete().eq('order_box_usage_id', boxUsageId);

  const insertRows = payload.items.map((item) => ({
    order_box_usage_id: boxUsageId,
    order_film_detail_id: item.order_film_detail_id,
    quantity: item.quantity,
  }));

  const { data: inserted, error: insertErr } = await supabase
    .from('order_box_contents')
    .insert(insertRows)
    .select('*');

  if (insertErr) {
    throw new AppError(400, insertErr.message);
  }

  const summary = await getPackingSummary(order.id);
  if (summary.is_fully_packed) {
    await sendNotificationToRole(
      'CHECKER',
      'Order Siap Diverifikasi Checker Warehouse',
      `Order ${order.order_number} selesai di-pack 100% dan siap dicek`,
      {
        type: 'ORDER_PACKING_COMPLETED',
        order_id: order.id,
        order_number: order.order_number,
      },
      { counterType: 'WAREHOUSE' },
    );
  }

  return {
    box_usage_id: boxUsageId,
    items: inserted || [],
    packing_summary: summary,
  };
}

export async function verifyOrderPacking(id: string, userId: string) {
  const { data, error } = await supabase.rpc('fn_verify_order_packing', {
    p_order_id: id,
    p_user_id: userId,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal memverifikasi packing order');
  }

  const result = data as { id: string; order_number: string };

  await sendNotificationToRole(
    'WAREHOUSE_STAFF',
    'Order Siap Dijadwalkan (READY_TO_SHIP)',
    `Order ${result.order_number} lolos cek Checker dan siap dijadwalkan ke Trip`,
    {
      type: 'ORDER_READY_TO_SHIP',
      order_id: result.id,
      order_number: result.order_number,
    },
  );

  return data;
}

export async function getOrderFulfillment(id: string, scopedCounterIds?: string[]) {
  const [, { data, error }] = await Promise.all([
    assertOrderAccessLight(id, scopedCounterIds),
    supabase.from('v_order_item_fulfillment').select('*').eq('order_id', id),
  ]);

  if (error) {
    throw new AppError(500, error.message);
  }

  return data || [];
}

export async function getOrderBoxContents(id: string, scope?: OrderScope) {
  const [, { data, error }] = await Promise.all([
    assertOrderAccessLight(id, scope),
    supabase
      .from('v_box_usage_history')
      .select('*')
      .eq('order_id', id)
      .order('packed_at', { ascending: false }),
  ]);

  if (error) {
    throw new AppError(500, error.message);
  }

  return data || [];
}

export async function createBackorder(
  id: string,
  userId: string,
  scopedCounterIds?: string[],
): Promise<Order> {
  const parent = await getOrderById(id, scopedCounterIds);

  if (parent.status !== 'PARTIAL_DELIVERED') {
    throw new AppError(400, 'Backorder hanya dapat dibuat dari order berstatus PARTIAL_DELIVERED');
  }

  const { data: existingBackorder } = await supabase
    .from('orders')
    .select('id')
    .eq('parent_order_id', id)
    .eq('order_type', 'BACKORDER')
    .is('deleted_at', null)
    .maybeSingle();

  if (existingBackorder) {
    throw new AppError(409, 'Backorder untuk order ini sudah pernah dibuat sebelumnya');
  }

  const { data: receiving } = await supabase
    .from('order_receivings')
    .select('id, order_receiving_film_details(order_film_detail_id, quantity_received)')
    .eq('order_id', id)
    .maybeSingle();

  const receivedMap = new Map<string, number>();
  for (const r of (receiving?.order_receiving_film_details as Array<{
    order_film_detail_id: string;
    quantity_received: number;
  }>) || []) {
    receivedMap.set(r.order_film_detail_id, r.quantity_received);
  }

  const requestBuckets: Array<{
    package_id: string;
    unit_quantity: number;
    details: Array<{
      package_position_id: string;
      film_product_id: string;
      total_quantity: number;
    }>;
  }> = [];

  for (const reqItem of parent.order_film_requests || []) {
    const shortDetails: Array<{
      package_position_id: string;
      film_product_id: string;
      total_quantity: number;
    }> = [];

    for (const det of reqItem.order_film_details || []) {
      const recQty = receivedMap.get(det.id) || 0;
      const shortfall = det.total_quantity - recQty;
      if (shortfall > 0) {
        shortDetails.push({
          package_position_id: det.package_position_id,
          film_product_id: det.film_product_id,
          total_quantity: shortfall,
        });
      }
    }

    if (shortDetails.length > 0) {
      requestBuckets.push({
        package_id: reqItem.package_id,
        unit_quantity: 1,
        details: shortDetails,
      });
    }
  }

  if (requestBuckets.length === 0) {
    throw new AppError(400, 'Tidak ada sisa item film yang kurang untuk dibuatkan backorder');
  }

  const counterCode = parent.counter?.code || 'PDC';
  const { data: orderNumber, error: numErr } = await supabase.rpc('fn_next_document_number', {
    p_doc_type: 'ORD',
    p_counter_id: parent.counter_id,
    p_counter_code: counterCode,
  });

  if (numErr || !orderNumber) {
    throw new AppError(500, numErr?.message || 'Gagal menghasilkan nomor backorder');
  }

  const { data: backorder, error: boErr } = await supabase
    .from('orders')
    .insert({
      order_number: orderNumber as string,
      counter_id: parent.counter_id,
      requester_id: userId,
      order_type: 'BACKORDER',
      status: 'PENDING',
      parent_order_id: parent.id,
      notes: `Backorder otomatis dari ${parent.order_number}`,
    })
    .select('id')
    .single();

  if (boErr || !backorder) {
    throw new AppError(400, boErr?.message || 'Gagal membuat backorder');
  }

  for (const bucket of requestBuckets) {
    const { data: reqRow, error: reqErr } = await supabase
      .from('order_film_requests')
      .insert({
        order_id: backorder.id,
        package_id: bucket.package_id,
        unit_quantity: bucket.unit_quantity,
      })
      .select('id')
      .single();

    if (reqErr || !reqRow) {
      throw new AppError(500, reqErr?.message || 'Gagal membuat detail request backorder');
    }

    const detailRows = bucket.details.map((d) => ({
      order_film_request_id: reqRow.id,
      package_position_id: d.package_position_id,
      film_product_id: d.film_product_id,
      requested_quantity: d.total_quantity,
      total_quantity: d.total_quantity,
    }));

    const { error: detErr } = await supabase.from('order_film_details').insert(detailRows);
    if (detErr) throw new AppError(500, detErr.message);
  }

  await sendNotificationToRole(
    'SUPERVISOR',
    'Backorder Baru Menunggu Persetujuan',
    `Backorder ${orderNumber as string} dari ${parent.order_number} menunggu approval Anda`,
    {
      type: 'BACKORDER_CREATED',
      order_id: backorder.id,
      order_number: String(orderNumber),
      parent_order_id: parent.id,
    },
  );

  return getOrderById(backorder.id);
}
