import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { sanitizePostgrestSearch } from '../../utils/validate';
import {
  CreateFleetVehicleDTO,
  FleetVehicleFilterDTO,
  UpdateFleetVehicleDTO,
} from './fleet-vehicle.schema';
import { FleetVehicle } from './fleet-vehicle.interface';

async function assertNotBoundToActiveTrip(fleetVehicleId: string): Promise<void> {
  const { data: activeTrips, error } = await supabase
    .from('delivery_trips')
    .select('id, status')
    .eq('fleet_vehicle_id', fleetVehicleId)
    .in('status', ['PLANNED', 'ONGOING'])
    .is('deleted_at', null)
    .limit(1);

  if (error) {
    throw new AppError(500, error.message);
  }
  if (activeTrips && activeTrips.length > 0) {
    throw new AppError(
      422,
      'Armada sedang terikat pada Delivery Trip aktif (PLANNED/ONGOING), tidak dapat dinonaktifkan atau dihapus',
    );
  }
}

export async function getFleetVehicles(filters: FleetVehicleFilterDTO): Promise<FleetVehicle[]> {
  let query = supabase
    .from('fleet_vehicles')
    .select('*')
    .is('deleted_at', null)
    .order('plate_number', { ascending: true });

  if (filters.is_active === 'true' || filters.is_active === '1') {
    query = query.eq('is_active', true);
  } else if (filters.is_active === 'false' || filters.is_active === '0') {
    query = query.eq('is_active', false);
  }

  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.or(
        `plate_number.ilike.%${kw}%,vehicle_type.ilike.%${kw}%,capacity_description.ilike.%${kw}%`,
      );
    }
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as FleetVehicle[]) || [];
}

export async function getFleetVehicleById(
  id: string,
  scopedLocationIds?: string[],
): Promise<FleetVehicle> {
  const { data, error } = await supabase
    .from('fleet_vehicles')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Armada kendaraan tidak ditemukan');
  }

  if (scopedLocationIds !== undefined) {
    if (scopedLocationIds.length === 0) {
      throw new AppError(403, 'Akses ditolak: Anda tidak ditugaskan ke lokasi PDC mana pun');
    }

    const { data: matchedTrips, error: tripErr } = await supabase
      .from('delivery_trips')
      .select('id, trip_stops!inner(location_id)')
      .eq('fleet_vehicle_id', id)
      .is('deleted_at', null)
      .in('trip_stops.location_id', scopedLocationIds)
      .limit(1);

    if (tripErr) {
      throw new AppError(500, tripErr.message);
    }

    if (!matchedTrips || matchedTrips.length === 0) {
      throw new AppError(
        403,
        'Akses ditolak: Armada ini tidak melayani pengiriman ke lokasi PDC Anda',
      );
    }
  }

  return data as FleetVehicle;
}

export async function createFleetVehicle(payload: CreateFleetVehicleDTO): Promise<FleetVehicle> {
  const { data, error } = await supabase
    .from('fleet_vehicles')
    .insert({
      plate_number: payload.plate_number,
      vehicle_type: payload.vehicle_type,
      capacity_description: payload.capacity_description ?? null,
      is_active: payload.is_active ?? true,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal membuat armada kendaraan');
  }
  return data as FleetVehicle;
}

export async function updateFleetVehicle(
  id: string,
  payload: UpdateFleetVehicleDTO,
): Promise<FleetVehicle> {
  if (payload.is_active === false) {
    await assertNotBoundToActiveTrip(id);
  }

  const { data, error } = await supabase
    .from('fleet_vehicles')
    .update(payload)
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  if (!data) {
    throw new AppError(404, 'Armada kendaraan tidak ditemukan');
  }
  return data as FleetVehicle;
}

export async function deleteFleetVehicle(id: string): Promise<FleetVehicle> {
  await assertNotBoundToActiveTrip(id);

  const { data, error } = await supabase
    .from('fleet_vehicles')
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
      error?.message || 'Armada kendaraan tidak ditemukan atau sudah dihapus',
    );
  }
  return data as FleetVehicle;
}
