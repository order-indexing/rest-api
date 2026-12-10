import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { sanitizePostgrestSearch } from '../../utils/validate';
import {
  CreateFilmProductDTO,
  FilmProductFilterDTO,
  UpdateFilmProductDTO,
} from './film-product.schema';
import { FilmProduct } from './film-product.interface';

export async function getFilmProducts(filters: FilmProductFilterDTO): Promise<FilmProduct[]> {
  let query = supabase
    .from('film_products')
    .select('*')
    .is('deleted_at', null)
    .order('brand', { ascending: true })
    .order('type_code', { ascending: true });

  if (filters.brand) {
    const brand = sanitizePostgrestSearch(filters.brand);
    if (brand) {
      query = query.ilike('brand', brand);
    }
  }
  if (filters.is_active === 'true' || filters.is_active === '1') {
    query = query.eq('is_active', true);
  } else if (filters.is_active === 'false' || filters.is_active === '0') {
    query = query.eq('is_active', false);
  }
  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.or(`brand.ilike.%${kw}%,type_code.ilike.%${kw}%,name.ilike.%${kw}%`);
    }
  }

  const { data, error } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as FilmProduct[]) || [];
}

export async function getFilmProductById(id: string): Promise<FilmProduct> {
  const { data, error } = await supabase
    .from('film_products')
    .select('*')
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Produk kaca film tidak ditemukan');
  }
  return data as FilmProduct;
}

export async function createFilmProduct(payload: CreateFilmProductDTO): Promise<FilmProduct> {
  const { data, error } = await supabase
    .from('film_products')
    .insert({
      brand: payload.brand,
      type_code: payload.type_code,
      name: payload.name || null,
      is_active: payload.is_active ?? true,
    })
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal membuat produk kaca film');
  }
  return data as FilmProduct;
}

export async function updateFilmProduct(
  id: string,
  payload: UpdateFilmProductDTO,
): Promise<FilmProduct> {
  const { data, error } = await supabase
    .from('film_products')
    .update(payload)
    .eq('id', id)
    .is('deleted_at', null)
    .select('*')
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  if (!data) {
    throw new AppError(404, 'Produk kaca film tidak ditemukan');
  }
  return data as FilmProduct;
}

export async function deleteFilmProduct(id: string): Promise<FilmProduct> {
  const { data, error } = await supabase
    .from('film_products')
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
      error?.message || 'Produk kaca film tidak ditemukan atau sudah dihapus',
    );
  }
  return data as FilmProduct;
}
