export type ReceivingStatus = 'DELIVERED' | 'PARTIAL_DELIVERED';

export interface OrderReceivingFilmDetail {
  id: string;
  order_receiving_id: string;
  order_film_detail_id: string;
  quantity_received: number;
  notes: string | null;
}

export interface OrderReceivingInventoryDetail {
  id: string;
  order_receiving_id: string;
  order_inventory_detail_id: string;
  quantity_received: number;
}

export interface OrderReceiving {
  id: string;
  order_id: string;
  receiver_id: string;
  status: ReceivingStatus;
  notes: string | null;
  received_at: string;
  created_at: string;
  order?: {
    id: string;
    order_number: string;
    counter_id: string;
    status: string;
  };
  receiver?: {
    id: string;
    full_name: string;
    email: string;
    role?: { code: string } | null;
  };
  order_receiving_film_details?: OrderReceivingFilmDetail[];
  order_receiving_inventory_details?: OrderReceivingInventoryDetail[];
  attachments?: unknown[];
}

export interface CreateReceivingResult {
  receiving_id: string;
  order_id: string;
  status: ReceivingStatus;
}
