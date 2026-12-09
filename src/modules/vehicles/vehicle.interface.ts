export interface Vehicle {
  id: string;
  code: string;
  name: string;
  img_url?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}
