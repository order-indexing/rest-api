export type ReturnStatus = 'PENDING' | 'IN_TRANSIT' | 'RECEIVED_AT_WAREHOUSE';
export type ReturnReason =
  | 'DAMAGED'
  | 'WRONG_ITEM'
  | 'EXCESS_QUANTITY'
  | 'DEFECT_FOUND_LATER'
  | 'OTHER';
export type ReturnResolutionStatus = 'PENDING_DECISION' | 'WILL_REPLACE' | 'NO_REPLACE';

export interface MaterialReturnDetail {
  id: string;
  material_return_id: string;
  order_film_detail_id: string;
  order_receiving_film_detail_id: string | null;
  quantity: number;
  reason: ReturnReason;
  resolution_status: ReturnResolutionStatus;
  replacement_order_id: string | null;
  replacement_order?: {
    id: string;
    order_number: string;
    status: string;
  } | null;
}

export interface MaterialReturnBox {
  id: string;
  material_return_id: string;
  container_box_id: string;
  container_box?: { id: string; box_code: string; status: string } | null;
}

export interface MaterialReturn {
  id: string;
  return_number: string;
  counter_id: string;
  requested_by: string;
  status: ReturnStatus;
  notes: string | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  created_at: string;
  updated_at: string;
  counter?: { id: string; code: string; name: string; type: string };
  requester?: { id: string; full_name: string; email: string };
  material_return_details?: MaterialReturnDetail[];
  material_return_boxes?: MaterialReturnBox[];
  attachments?: unknown[];
}
