export type ComplaintStatus = 'PENDING' | 'WILL_REPLACE' | 'STOCK_ADJUSTMENT' | 'REJECTED';

export interface InventoryComplaint {
  id: string;
  complaint_number: string;
  order_id: string;
  order_inventory_detail_id: string;
  counter_id: string;
  requested_by: string;
  quantity_affected: number;
  reason: string;
  notes: string | null;
  status: ComplaintStatus;
  resolution_notes: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  replacement_order_id: string | null;
  created_at: string;
  updated_at: string;
  counter?: { id: string; code: string; name: string; type: string };
  requester?: { id: string; full_name: string; email: string };
  order?: { id: string; order_number: string; status: string };
  order_inventory_detail?: {
    id: string;
    quantity: number;
    inventory_item?: { id: string; name: string; unit: string };
  };
  replacement_order?: { id: string; order_number: string; status: string } | null;
  attachments?: unknown[];
}
