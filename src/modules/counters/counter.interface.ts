export type CounterType = 'WAREHOUSE' | 'PDC';

export interface Counter {
  id: string;
  type: CounterType;
  code: string;
  name: string;
  location_id: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  location?: {
    id: string;
    name: string;
    address?: string | null;
  };
}
