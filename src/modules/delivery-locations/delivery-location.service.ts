import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { CreateDeliveryLocationDTO, UpdateDeliveryLocationDTO } from './delivery-location.schema';
import { DeliveryLocation } from './delivery-location.interface';

export async function getLocations(): Promise<DeliveryLocation[]> {
  const { data, error } = await supabase
    .from('delivery_locations')
    .select('*')
    .is('deleted_at', null)
    .order('name', { ascending: true });

  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as DeliveryLocation[]) || [];
}

export async function getLocationById(id: string): Promise<DeliveryLocation> {
  const { data, error } = await supabase
    .from('delivery_locations')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Lokasi tidak ditemukan');
  }
  return data as DeliveryLocation;
}

export async function createLocation(
  payload: CreateDeliveryLocationDTO,
): Promise<DeliveryLocation> {
  const { data, error } = await supabase
    .from('delivery_locations')
    .insert({
      name: payload.name,
      address: payload.address ?? null,
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      phone_number: payload.phone_number ?? null,
      is_active: payload.is_active ?? true,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal membuat lokasi baru');
  }
  return data as DeliveryLocation;
}

export async function updateLocation(
  id: string,
  payload: UpdateDeliveryLocationDTO,
): Promise<DeliveryLocation> {
  const { data, error } = await supabase
    .from('delivery_locations')
    .update(payload)
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Lokasi tidak ditemukan');
  }
  return data as DeliveryLocation;
}

export async function deleteLocation(id: string): Promise<DeliveryLocation> {
  const { data: counters } = await supabase
    .from('counters')
    .select('id')
    .eq('location_id', id)
    .is('deleted_at', null);

  const counterIds = (counters || []).map((c: { id: string }) => c.id);

  if (counterIds.length > 0) {
    const { data: activeOrders } = await supabase
      .from('orders')
      .select('id')
      .in('counter_id', counterIds)
      .is('deleted_at', null)
      .not('status', 'in', '("DELIVERED","PARTIAL_DELIVERED","REJECTED")')
      .limit(1);

    if (activeOrders && activeOrders.length > 0) {
      throw new AppError(
        422,
        'Lokasi tidak dapat dihapus karena masih memiliki Order aktif pada Counter terkait',
      );
    }

    const { data: activeBoxes } = await supabase
      .from('container_boxes')
      .select('id')
      .in('current_counter_id', counterIds)
      .is('deleted_at', null)
      .limit(1);

    if (activeBoxes && activeBoxes.length > 0) {
      throw new AppError(
        422,
        'Lokasi tidak dapat dihapus karena masih ada Container Box di Counter lokasi ini',
      );
    }
  }

  const { data, error } = await supabase
    .from('delivery_locations')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
    })
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Lokasi tidak ditemukan atau sudah dihapus');
  }
  return data as DeliveryLocation;
}
