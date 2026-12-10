import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { Role } from './role.interface';

export async function getActiveRoles(): Promise<Role[]> {
  const { data, error } = await supabase
    .from('roles')
    .select('id, code, name, description, is_active, created_at, updated_at')
    .eq('is_active', true)
    .order('name', { ascending: true });

  if (error) {
    throw new AppError(500, error.message);
  }
  return (data as Role[]) || [];
}
