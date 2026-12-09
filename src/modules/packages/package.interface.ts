export interface PackagePosition {
  id: string;
  package_id?: string;
  position_name: string;
  quantity_per_unit: number;
  film_product_id?: string;
  sort_order: number;
  is_active: boolean;
  deleted_at?: string | null;
  film_product?: {
    id: string;
    brand: string;
    type_code: string;
    name?: string | null;
  };
}

export interface Package {
  id: string;
  counter_id: string;
  vehicle_id: string;
  name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  vehicle?: {
    id: string;
    code: string;
    name: string;
    img_url?: string | null;
  };
  positions?: PackagePosition[];
}
