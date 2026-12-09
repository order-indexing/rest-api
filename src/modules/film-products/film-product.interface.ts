export interface FilmProduct {
  id: string;
  brand: string;
  type_code: string;
  name?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}
