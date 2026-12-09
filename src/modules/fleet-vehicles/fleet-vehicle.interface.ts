export interface FleetVehicle {
  id: string;
  plate_number: string;
  vehicle_type: string;
  capacity_description?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}
