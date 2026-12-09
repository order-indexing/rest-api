import { supabase } from '@/config/supabase';
import { AppError, mapRpcError } from '@/middlewares/error.middleware';
import { buildPagination, parsePagination } from '@/utils/pagination';
import { verifyAndResolveStorageAttachments } from '@/modules/attachments/attachment.service';
import {
  sendNotification,
  sendNotificationToRole,
} from '@/modules/notifications/notifications.service';
import { InventoryComplaint } from './inventory-complaint.interface';
import {
  CreateInventoryComplaintDTO,
  InventoryComplaintFilterDTO,
  ResolveInventoryComplaintDTO,
} from './inventory-complaint.schema';

export async function getOrderCounterIdForComplaint(orderId: string): Promise<string> {
  const { data: order, error } = await supabase
    .from('orders')
    .select('id, counter_id')
    .eq('id', orderId)
    .is('deleted_at', null)
    .single();

  if (error || !order) {
    throw new AppError(404, 'Order tidak ditemukan');
  }

  return order.counter_id;
}

export async function createInventoryComplaint(
  payload: CreateInventoryComplaintDTO,
  userId: string,
) {
  const verifiedAttachments = await verifyAndResolveStorageAttachments(
    'inventory_complaints',
    payload.attachments,
  );

  const { data, error } = await supabase.rpc('fn_create_inventory_complaint', {
    p_order_id: payload.order_id,
    p_detail_id: payload.order_inventory_detail_id,
    p_user_id: userId,
    p_qty: payload.quantity_affected,
    p_reason: payload.reason,
    p_notes: payload.notes ?? null,
    p_attachments: verifiedAttachments,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal mengajukan komplain inventory');
  }

  const created = data as {
    id: string;
    complaint_number: string;
    counter_id: string;
    status: string;
  };
  const fcmData = {
    type: 'INVENTORY_COMPLAINT_CREATED',
    complaint_id: created.id,
    complaint_number: created.complaint_number,
    order_id: payload.order_id,
  };

  // FCM #15: Notify SUPERVISOR + WAREHOUSE_STAFF ONLY (not CHECKER)
  await Promise.allSettled([
    sendNotificationToRole(
      'SUPERVISOR',
      'Komplain Inventory Baru',
      `Komplain ${created.complaint_number} diajukan untuk item inventory`,
      fcmData,
    ),
    sendNotificationToRole(
      'WAREHOUSE_STAFF',
      'Komplain Inventory Baru',
      `Komplain ${created.complaint_number} memerlukan perhatian Warehouse`,
      fcmData,
    ),
  ]);

  return data;
}

export async function listInventoryComplaints(
  filters: InventoryComplaintFilterDTO,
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
    .from('inventory_complaints')
    .select(
      `*,
      counter:counters(id, code, name, type),
      requester:users!inventory_complaints_requested_by_fkey(id, full_name, email),
      order:orders!inventory_complaints_order_id_fkey(id, order_number, status)`,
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

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as InventoryComplaint[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function getInventoryComplaintById(
  id: string,
  scopedCounterIds?: string[],
): Promise<InventoryComplaint> {
  const { data, error } = await supabase
    .from('inventory_complaints')
    .select(
      `*,
      counter:counters(id, code, name, type),
      requester:users!inventory_complaints_requested_by_fkey(id, full_name, email),
      order:orders!inventory_complaints_order_id_fkey(id, order_number, status),
      order_inventory_detail:order_inventory_details(
        id, quantity,
        inventory_item:inventory_items(id, name, unit)
      ),
      replacement_order:orders!inventory_complaints_replacement_order_id_fkey(id, order_number, status)`,
    )
    .eq('id', id)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Komplain inventory tidak ditemukan');
  }

  if (scopedCounterIds !== undefined && !scopedCounterIds.includes(data.counter_id)) {
    throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter komplain ini');
  }

  const { data: attachments } = await supabase
    .from('attachments')
    .select('*')
    .eq('module_name', 'inventory_complaints')
    .eq('record_id', id)
    .order('uploaded_at', { ascending: false });

  return {
    ...(data as InventoryComplaint),
    attachments: attachments || [],
  };
}

export async function resolveInventoryComplaint(
  id: string,
  payload: ResolveInventoryComplaintDTO,
  userId: string,
) {
  const existing = await getInventoryComplaintById(id);

  const { data, error } = await supabase.rpc('fn_resolve_inventory_complaint', {
    p_complaint_id: id,
    p_user_id: userId,
    p_status: payload.status,
    p_notes: payload.resolution_notes,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal menyelesaikan komplain inventory');
  }

  const resolved = data as {
    id: string;
    complaint_number: string;
    status: string;
    replacement_order_id: string | null;
  };

  const fcmData = {
    type: 'INVENTORY_COMPLAINT_RESOLVED',
    complaint_id: resolved.id,
    resolution_status: resolved.status,
    replacement_order_id: resolved.replacement_order_id || '',
  };

  await Promise.allSettled([
    sendNotification(
      existing.requested_by,
      'Keputusan Komplain Inventory',
      `Komplain ${resolved.complaint_number} diputuskan: ${resolved.status}`,
      fcmData,
    ),
    ...(resolved.status === 'WILL_REPLACE'
      ? [
          sendNotificationToRole(
            'WAREHOUSE_STAFF',
            'Replacement Order dari Komplain Inventory',
            `Replacement order otomatis untuk komplain ${resolved.complaint_number} siap diproses`,
            fcmData,
          ),
        ]
      : []),
  ]);

  return data;
}
