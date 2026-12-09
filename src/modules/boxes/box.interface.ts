export type BoxStatus = 'AVAILABLE' | 'TRANSIT' | 'AT_PDC' | 'MAINTENANCE' | 'UNAVAILABLE';
export type BoxReturnStatus = 'PENDING' | 'RETURNED' | 'CANCELLED';

export interface ContainerBox {
  id: string;
  box_code: string;
  status: BoxStatus;
  current_counter_id: string | null;
  deleted_at?: string | null;
  created_at?: string;
  updated_at?: string;
  current_counter?: {
    id: string;
    code: string;
    name: string;
    type: 'WAREHOUSE' | 'PDC';
  } | null;
}

export interface OrderBoxReturn {
  id: string;
  counter_id: string;
  container_box_id: string;
  order_id: string | null;
  registered_by: string | null;
  returned_at: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface BoxHistoryEntry {
  movement_id: string;
  container_box_id: string;
  box_code: string;
  from_status: BoxStatus | null;
  to_status: BoxStatus;
  from_counter_name: string | null;
  to_counter_name: string | null;
  order_id: string | null;
  order_number: string | null;
  trip_id: string | null;
  trip_date: string | null;
  material_return_id: string | null;
  return_number: string | null;
  moved_by: string | null;
  moved_by_name: string | null;
  notes: string | null;
  moved_at: string;
  from_counter_id?: string | null;
  to_counter_id?: string | null;
}

export interface BoxUsageHistoryEntry {
  usage_id: string;
  container_box_id: string;
  box_code: string;
  order_id: string;
  order_number: string;
  destination_counter_id: string;
  destination_counter_name: string;
  position_name: string;
  film_brand: string;
  film_type_code: string;
  quantity: number;
  packed_at: string;
}

export interface BoxReturnUsageHistoryEntry {
  return_box_id: string;
  container_box_id: string;
  box_code: string;
  material_return_id: string;
  return_number: string;
  source_counter_id: string;
  source_counter_name: string;
  position_name: string;
  film_brand: string;
  film_type_code: string;
  quantity: number;
  reason: string;
  returned_requested_at: string;
}

export interface BoxTrackingResponse {
  box: ContainerBox;
  movements: BoxHistoryEntry[];
  outbound_usages: BoxUsageHistoryEntry[];
  return_usages: BoxReturnUsageHistoryEntry[];
}
