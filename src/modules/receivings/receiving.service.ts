import { supabase } from '../../config/supabase';
import { AppError, mapRpcError } from '../../middlewares/error.middleware';
import { verifyAndResolveStorageAttachments } from '../attachments/attachment.service';
import { sendNotificationToRole } from '../notifications/notifications.service';
import { CreateReceivingResult, OrderReceiving } from './receiving.interface';
import { CreateReceivingDTO } from './receiving.schema';

export interface OrderCounterContext {
  id: string;
  order_number: string;
  counter_id: string;
}

export async function getOrderCounterContext(orderId: string): Promise<OrderCounterContext> {
  const { data: order, error } = await supabase
    .from('orders')
    .select('id, order_number, counter_id')
    .eq('id', orderId)
    .is('deleted_at', null)
    .single();

  if (error || !order) {
    throw new AppError(404, 'Order tidak ditemukan');
  }

  return order as OrderCounterContext;
}

export async function createReceiving(
  payload: CreateReceivingDTO,
  userId: string,
  orderCtx: OrderCounterContext,
): Promise<CreateReceivingResult> {
  const verifiedAttachments =
    payload.attachments && payload.attachments.length > 0
      ? await verifyAndResolveStorageAttachments('order_receivings', payload.attachments)
      : [];

  const { data, error } = await supabase.rpc('fn_create_receiving', {
    p_order_id: payload.order_id,
    p_user_id: userId,
    p_notes: payload.notes ?? null,
    p_film_details: payload.film_details,
    p_attachments: verifiedAttachments,
  });

  if (error || !data) {
    throw mapRpcError(error, 'Gagal mencatat penerimaan barang');
  }

  const result = data as CreateReceivingResult;
  const fcmData = {
    type: 'ORDER_RECEIVED',
    order_id: result.order_id,
    status: result.status,
    receiving_id: result.receiving_id,
  };

  await Promise.allSettled([
    sendNotificationToRole(
      'SUPERVISOR',
      `Order ${result.status === 'PARTIAL_DELIVERED' ? 'Diterima Sebagian' : 'Diterima Penuh'}`,
      `Order ${orderCtx.order_number} berstatus ${result.status}`,
      fcmData,
    ),
    sendNotificationToRole(
      'WAREHOUSE_STAFF',
      `Update Penerimaan ${orderCtx.order_number}`,
      `Order ${orderCtx.order_number} berstatus ${result.status}`,
      fcmData,
    ),
    sendNotificationToRole(
      'PDC_STAFF',
      `Penerimaan Order ${orderCtx.order_number}`,
      `Order ${orderCtx.order_number} dikonfirmasi ${result.status}`,
      fcmData,
      { counterId: orderCtx.counter_id },
    ),
    ...(result.status === 'PARTIAL_DELIVERED'
      ? [
          sendNotificationToRole(
            'CHECKER',
            `Selisih Penerimaan ${orderCtx.order_number}`,
            `Order ${orderCtx.order_number} diterima PARTIAL_DELIVERED`,
            fcmData,
            { counterType: 'WAREHOUSE' as const },
          ),
        ]
      : []),
  ]);

  return result;
}

export async function getReceivingByOrderId(
  orderId: string,
  scopedCounterIds?: string[],
): Promise<OrderReceiving> {
  const { data, error } = await supabase
    .from('order_receivings')
    .select(
      `*,
      order:orders(id, order_number, counter_id, status),
      receiver:users!order_receivings_receiver_id_fkey(id, full_name, email, role:roles(code)),
      order_receiving_film_details(*),
      order_receiving_inventory_details(*)`,
    )
    .eq('order_id', orderId)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Data penerimaan untuk order ini belum tersedia');
  }

  const orderRel = Array.isArray(data.order) ? data.order[0] : data.order;
  const counterId = (orderRel as { counter_id?: string } | null)?.counter_id;
  if (scopedCounterIds !== undefined && (!counterId || !scopedCounterIds.includes(counterId))) {
    throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke counter order ini');
  }

  const { data: attachments } = await supabase
    .from('attachments')
    .select('*')
    .eq('module_name', 'order_receivings')
    .eq('record_id', data.id)
    .order('uploaded_at', { ascending: false });

  return {
    ...(data as OrderReceiving),
    attachments: attachments || [],
  };
}
