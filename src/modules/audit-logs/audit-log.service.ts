import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { buildPagination, parsePagination } from '../../utils/pagination';
import { AuditLog } from './audit-log.interface';
import { AuditLogFilterDTO } from './audit-log.schema';

export async function listAuditLogs(filters: AuditLogFilterDTO) {
  const { page, limit, from, to } = parsePagination(filters);

  let query = supabase
    .from('audit_logs')
    .select('*, user:users(id, full_name, email)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);

  if (filters.module_name) {
    query = query.eq('module_name', filters.module_name);
  }
  if (filters.record_id) {
    query = query.eq('record_id', filters.record_id);
  }
  if (filters.user_id) {
    query = query.eq('user_id', filters.user_id);
  }
  if (filters.action) {
    query = query.eq('action', filters.action);
  }
  if (filters.from_date) {
    query = query.gte('created_at', filters.from_date);
  }
  if (filters.to_date) {
    query = query.lte('created_at', filters.to_date);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as AuditLog[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}
