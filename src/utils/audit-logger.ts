import { supabase } from '../config/supabase';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'APPROVE'
  | 'REJECT'
  | 'PROCESS'
  | 'SCHEDULE'
  | 'DELIVERY'
  | 'RECEIVING'
  | 'RETURN_BOX'
  | 'RETURN_MATERIAL'
  | 'LOGIN';

export interface LogAuditParams {
  userId?: string | null;
  action: AuditAction;
  moduleName: string;
  recordId?: string | null;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

/**
 * Mencatat aktivitas data ke tabel audit_logs.
 * Memastikan jejak audit log terisi dengan user_id yang valid.
 */
export async function logAudit(params: LogAuditParams): Promise<void> {
  try {
    const table = supabase.from('audit_logs');
    if (table && typeof table.insert === 'function') {
      const { error } = await table.insert({
        user_id: params.userId || null,
        action: params.action,
        module_name: params.moduleName,
        record_id: params.recordId || null,
        old_data: params.oldData ? JSON.parse(JSON.stringify(params.oldData)) : null,
        new_data: params.newData ? JSON.parse(JSON.stringify(params.newData)) : null,
        ip_address: params.ipAddress || null,
      });
      if (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to write audit log:', error.message);
      }
    }
  } catch (error) {
    // Non-blocking: pencatatan audit log tidak boleh menggagalkan transaksi bisnis
    // eslint-disable-next-line no-console
    console.error('Gagal mencatat audit log:', error);
  }
}
