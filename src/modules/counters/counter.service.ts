import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { CreateCounterDTO, UpdateCounterDTO } from './counter.schema';
import { Counter } from './counter.interface';

export async function getCounters(): Promise<Counter[]> {
  const { data, error } = await supabase
    .from('counters')
    .select('*, location:delivery_locations(*)')
    .is('deleted_at', null)
    .order('name', { ascending: true });

  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as Counter[]) || [];
}

export async function getCounterById(id: string): Promise<Counter> {
  const { data, error } = await supabase
    .from('counters')
    .select('*, location:delivery_locations(*)')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Counter tidak ditemukan');
  }
  return data as Counter;
}

export async function createCounter(payload: CreateCounterDTO): Promise<Counter> {
  const { data, error } = await supabase
    .from('counters')
    .insert({
      type: payload.type,
      code: payload.code,
      name: payload.name,
      location_id: payload.location_id,
      is_active: payload.is_active ?? true,
    })
    .select('*, location:delivery_locations(*)')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal membuat counter baru');
  }
  return data as Counter;
}

export async function updateCounter(id: string, payload: UpdateCounterDTO): Promise<Counter> {
  const { data, error } = await supabase
    .from('counters')
    .update(payload)
    .eq('id', id)
    .is('deleted_at', null)
    .select('*, location:delivery_locations(*)')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Counter tidak ditemukan');
  }
  return data as Counter;
}

export async function deleteCounter(id: string): Promise<Counter> {
  const { data: activeOrders } = await supabase
    .from('orders')
    .select('id')
    .eq('counter_id', id)
    .is('deleted_at', null)
    .not('status', 'in', '("DELIVERED","PARTIAL_DELIVERED","REJECTED")')
    .limit(1);

  if (activeOrders && activeOrders.length > 0) {
    throw new AppError(422, 'Counter tidak dapat dihapus karena masih memiliki Order aktif');
  }

  const { data: activeBoxes } = await supabase
    .from('container_boxes')
    .select('id')
    .eq('current_counter_id', id)
    .is('deleted_at', null)
    .limit(1);

  if (activeBoxes && activeBoxes.length > 0) {
    throw new AppError(
      422,
      'Counter tidak dapat dihapus karena masih memiliki Container Box di lokasi ini',
    );
  }

  const { data: activeReturns } = await supabase
    .from('material_returns')
    .select('id')
    .eq('counter_id', id)
    .in('status', ['PENDING', 'IN_TRANSIT'])
    .limit(1);

  if (activeReturns && activeReturns.length > 0) {
    throw new AppError(
      422,
      'Counter tidak dapat dihapus karena masih memiliki Material Return aktif',
    );
  }

  const { data: pendingBoxReturns } = await supabase
    .from('order_box_returns')
    .select('id')
    .eq('counter_id', id)
    .is('returned_at', null)
    .is('cancelled_at', null)
    .limit(1);

  if (pendingBoxReturns && pendingBoxReturns.length > 0) {
    throw new AppError(
      422,
      'Counter tidak dapat dihapus karena masih memiliki antrean Box Return aktif',
    );
  }

  const { data, error } = await supabase
    .from('counters')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
    })
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Counter tidak ditemukan atau sudah dihapus');
  }
  return data as Counter;
}
