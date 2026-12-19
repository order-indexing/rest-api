export type OrderStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'PROCESSING'
  | 'READY_TO_SHIP'
  | 'SCHEDULED'
  | 'DELIVERY'
  | 'DELIVERED'
  | 'PARTIAL_DELIVERED';

export type OrderType = 'REGULAR' | 'BACKORDER' | 'REPLACEMENT';

export interface OrderFilmDetail {
  id: string;
  order_film_request_id: string;
  package_position_id: string;
  film_product_id: string;
  total_quantity: number;
  adjustment_notes?: string | null;
  package_position?: { id: string; position_name: string };
  film_product?: { id: string; brand: string; type_code: string };
}

export interface OrderFilmRequest {
  id: string;
  order_id: string;
  package_id: string;
  unit_quantity: number;
  package?: {
    id: string;
    name: string;
    vehicle?: { id: string; code: string; name: string };
  };
  order_film_details?: OrderFilmDetail[];
}

export interface OrderInventoryDetail {
  id: string;
  order_id: string;
  inventory_item_id: string;
  quantity: number;
  adjustment_notes?: string | null;
  inventory_item?: { id: string; name: string; unit: string };
}

export interface OrderBoxUsage {
  id: string;
  order_id: string;
  container_box_id: string;
  created_at: string;
  container_box?: { id: string; box_code: string; status: string };
  order_box_contents?: Array<{
    id: string;
    order_film_detail_id: string;
    quantity: number;
  }>;
}

export interface OrderActorUser {
  id: string;
  full_name: string;
  email: string;
  role?: { code: string } | null;
}

export interface Order {
  id: string;
  order_number: string;
  counter_id: string;
  requester_id: string;
  order_type: OrderType;
  status: OrderStatus;
  notes: string | null;
  parent_order_id: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  reject_reason: string | null;
  processed_by: string | null;
  processed_at: string | null;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  counter?: { id: string; code: string; name: string; type: string };
  requester?: OrderActorUser | null;
  approver?: OrderActorUser | null;
  processor?: OrderActorUser | null;
  verifier?: OrderActorUser | null;
  rejecter?: OrderActorUser | null;
  order_film_requests?: OrderFilmRequest[];
  order_inventory_details?: OrderInventoryDetail[];
  order_box_usages?: OrderBoxUsage[];
}

export interface PackingSummaryItem {
  order_film_detail_id: string;
  package_position_id: string;
  position_name: string;
  film_product_id: string;
  film_brand: string;
  film_type_code: string;
  total_quantity: number;
  packed_quantity: number;
  remaining_quantity: number;
  is_packed_complete: boolean;
}

export interface PackingSummaryResponse {
  order_id: string;
  order_number: string;
  status: OrderStatus;
  is_fully_packed: boolean;
  items: PackingSummaryItem[];
}
