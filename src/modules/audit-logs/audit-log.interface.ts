export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'APPROVE'
  | 'REJECT'
  | 'PROCESS'
  | 'VERIFY_PACKING'
  | 'SCHEDULE'
  | 'DELIVERY'
  | 'RECEIVING'
  | 'RETURN_BOX'
  | 'RETURN_MATERIAL'
  | 'INVENTORY_COMPLAINT'
  | 'STOCK_MOVEMENT'
  | 'CANCEL'
  | 'LOGIN';

export interface AuditLog {
  id: string;
  user_id: string | null;
  action: AuditAction;
  module_name: string;
  record_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
  user?: {
    id: string;
    full_name: string;
    email: string;
  } | null;
}
