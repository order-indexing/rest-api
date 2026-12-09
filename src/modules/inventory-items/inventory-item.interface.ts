export interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  img_url?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export interface CounterInventoryStock {
  id: string;
  counter_id: string;
  inventory_item_id: string;
  stock_quantity: number;
  updated_at: string;
  counter?: {
    id: string;
    type: string;
    code: string;
    name: string;
  };
  inventory_item?: {
    id: string;
    name: string;
    unit: string;
  };
}

export type StockMovementType =
  | 'RESTOCK_IN'
  | 'ORDER_OUT'
  | 'ORDER_IN'
  | 'USAGE_OUT'
  | 'ADJUSTMENT';

export interface InventoryStockMovement {
  id: string;
  counter_id: string;
  inventory_item_id: string;
  movement_type: StockMovementType;
  quantity_delta: number;
  balance_after: number;
  order_id?: string | null;
  inventory_complaint_id?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
}
