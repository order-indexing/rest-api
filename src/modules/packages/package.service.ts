import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { sanitizePostgrestSearch } from '../../utils/validate';
import {
  CreatePackageDTO,
  CreatePositionDTO,
  PackageFilterDTO,
  UpdatePackageDTO,
  UpdatePositionDTO,
} from './package.schema';
import { Package, PackagePosition } from './package.interface';

const PACKAGE_SELECT = `
  *,
  counter:counters(
    id, type, code, name,
    location:delivery_locations(id, name, address)
  ),
  vehicle:vehicles(id, code, name, img_url),
  positions:package_positions(
    id, position_name, quantity_per_unit, sort_order, is_active, deleted_at, created_at,
    film_product:film_products(id, brand, type_code, name)
  )
`;

function sanitizePackagePositions(pkg: Package): Package {
  const activePositions = (pkg.positions || [])
    .filter((pos) => !pos.deleted_at)
    .sort((a, b) => a.sort_order - b.sort_order);

  return {
    ...pkg,
    positions: activePositions,
  };
}

export async function getPackages(
  filters: PackageFilterDTO,
  scopedCounterIds?: string[],
): Promise<Package[]> {
  let query = supabase
    .from('packages')
    .select(PACKAGE_SELECT)
    .is('deleted_at', null)
    .order('name', { ascending: true });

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

  if (filters.vehicle_id) {
    query = query.eq('vehicle_id', filters.vehicle_id);
  }
  if (filters.is_active === 'true' || filters.is_active === '1') {
    query = query.eq('is_active', true);
  } else if (filters.is_active === 'false' || filters.is_active === '0') {
    query = query.eq('is_active', false);
  }
  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.ilike('name', `%${kw}%`);
    }
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return ((data as unknown as Package[]) || []).map(sanitizePackagePositions);
}

export async function getPackageById(id: string): Promise<Package> {
  const { data, error } = await supabase
    .from('packages')
    .select(PACKAGE_SELECT)
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Paket tidak ditemukan');
  }

  return sanitizePackagePositions(data as unknown as Package);
}

export async function createPackage(payload: CreatePackageDTO): Promise<Package> {
  const { data: newPackage, error: pkgError } = await supabase
    .from('packages')
    .insert({
      counter_id: payload.counter_id,
      vehicle_id: payload.vehicle_id,
      name: payload.name,
      is_active: payload.is_active ?? true,
    })
    .select('*')
    .single();

  if (pkgError || !newPackage) {
    throw new AppError(400, pkgError?.message || 'Gagal membuat paket');
  }

  if (payload.positions && payload.positions.length > 0) {
    const positionRows = payload.positions.map((pos, index) => ({
      package_id: newPackage.id,
      position_name: pos.position_name,
      quantity_per_unit: pos.quantity_per_unit,
      film_product_id: pos.film_product_id,
      sort_order: pos.sort_order !== undefined ? pos.sort_order : index + 1,
      is_active: pos.is_active ?? true,
    }));

    const { error: posError } = await supabase.from('package_positions').insert(positionRows);
    if (posError) {
      await supabase.from('packages').delete().eq('id', newPackage.id);
      throw new AppError(400, `Gagal membuat posisi paket: ${posError.message}`);
    }
  }

  return await getPackageById(newPackage.id);
}

export async function updatePackage(id: string, payload: UpdatePackageDTO): Promise<Package> {
  const { data, error } = await supabase
    .from('packages')
    .update(payload)
    .eq('id', id)
    .is('deleted_at', null)
    .select(PACKAGE_SELECT)
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  if (!data) {
    throw new AppError(404, 'Paket tidak ditemukan');
  }

  return sanitizePackagePositions(data as unknown as Package);
}

export async function deletePackage(id: string): Promise<Package> {
  const now = new Date().toISOString();

  const { error: posErr } = await supabase
    .from('package_positions')
    .update({ deleted_at: now, is_active: false })
    .eq('package_id', id)
    .is('deleted_at', null);

  if (posErr) {
    throw new AppError(400, `Gagal menghapus posisi paket: ${posErr.message}`);
  }

  const { data, error } = await supabase
    .from('packages')
    .update({ deleted_at: now, is_active: false })
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Paket tidak ditemukan atau sudah dihapus');
  }

  return data as Package;
}

export async function assertPackageAccess(id: string): Promise<{ id: string; counter_id: string }> {
  const { data, error } = await supabase
    .from('packages')
    .select('id, counter_id')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Paket tidak ditemukan');
  }

  return data as { id: string; counter_id: string };
}

export async function getPackagePositions(packageId: string): Promise<PackagePosition[]> {
  const { data, error } = await supabase
    .from('package_positions')
    .select('*, film_product:film_products(id, brand, type_code, name)')
    .eq('package_id', packageId)
    .is('deleted_at', null)
    .order('sort_order', { ascending: true })
    .order('position_name', { ascending: true });

  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as PackagePosition[]) || [];
}

export async function createPackagePosition(
  packageId: string,
  payload: CreatePositionDTO,
): Promise<PackagePosition> {
  const { data, error } = await supabase
    .from('package_positions')
    .insert({
      package_id: packageId,
      position_name: payload.position_name,
      quantity_per_unit: payload.quantity_per_unit ?? 1,
      film_product_id: payload.film_product_id,
      sort_order: payload.sort_order ?? 0,
      is_active: payload.is_active ?? true,
    })
    .select('*, film_product:film_products(id, brand, type_code, name)')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal menambahkan posisi paket');
  }
  return data as PackagePosition;
}

export async function updatePackagePosition(
  packageId: string,
  positionId: string,
  payload: UpdatePositionDTO,
): Promise<PackagePosition> {
  const { data, error } = await supabase
    .from('package_positions')
    .update(payload)
    .eq('id', positionId)
    .eq('package_id', packageId)
    .is('deleted_at', null)
    .select('*, film_product:film_products(id, brand, type_code, name)')
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  if (!data) {
    throw new AppError(404, 'Posisi paket tidak ditemukan');
  }
  return data as PackagePosition;
}

export async function deletePackagePosition(
  packageId: string,
  positionId: string,
): Promise<PackagePosition> {
  const { data, error } = await supabase
    .from('package_positions')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
    })
    .eq('id', positionId)
    .eq('package_id', packageId)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Posisi paket tidak ditemukan atau sudah dihapus');
  }
  return data as PackagePosition;
}
