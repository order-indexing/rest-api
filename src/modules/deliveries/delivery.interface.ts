export type TripStatus = 'PLANNED' | 'ONGOING' | 'COMPLETED' | 'CANCELLED';
export type TripStopStatus = 'PENDING' | 'ONGOING' | 'ARRIVED' | 'COMPLETED' | 'CANCELLED';

export interface DeliveryTrip {
  id: string;
  driver_id: string;
  dispatcher_id: string;
  fleet_vehicle_id: string;
  trip_date: string;
  estimated_departure: string | null;
  status: TripStatus;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  driver?: { id: string; full_name: string; email: string; phone_number?: string | null } | null;
  dispatcher?: { id: string; full_name: string; email: string } | null;
  fleet_vehicle?: {
    id: string;
    plate_number: string;
    vehicle_type: string;
    capacity_description: string | null;
    is_active: boolean;
  } | null;
  trip_stops?: TripStop[];
}

export interface TripStopOrder {
  id: string;
  trip_stop_id: string;
  order_id: string;
  deleted_at: string | null;
  created_at: string;
  order?: {
    id: string;
    order_number: string;
    counter_id: string;
    status: string;
  } | null;
}

export interface TripStopBoxPickup {
  id: string;
  trip_stop_id: string;
  order_box_return_id: string;
  is_picked_up: boolean;
  picked_up_at: string | null;
  deleted_at: string | null;
  created_at: string;
  order_box_return?: {
    id: string;
    counter_id: string;
    container_box_id: string;
    container_box?: { id: string; box_code: string; status: string } | null;
  } | null;
}

export interface TripStopMaterialReturn {
  id: string;
  trip_stop_id: string;
  material_return_id: string;
  deleted_at: string | null;
  created_at: string;
  material_return?: {
    id: string;
    return_number: string;
    counter_id: string;
    status: string;
  } | null;
}

export interface TripStop {
  id: string;
  trip_id: string;
  location_id: string;
  sequence_number: number;
  started_at: string | null;
  arrived_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  status: TripStopStatus;
  created_at: string;
  updated_at: string;
  location?: { id: string; name: string; address: string | null } | null;
  trip_stop_orders?: TripStopOrder[];
  trip_stop_box_pickups?: TripStopBoxPickup[];
  trip_stop_material_returns?: TripStopMaterialReturn[];
}
