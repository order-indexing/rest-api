export interface UserRole {
  id?: string;
  code: string;
  name: string;
  description?: string;
}

export interface UserCounter {
  id: string;
  counter_id?: string;
  is_primary: boolean;
  created_at?: string;
  counter: {
    id: string;
    type: string;
    code: string;
    name: string;
    location_id?: string;
    is_active?: boolean;
  };
}

export interface UserProfile {
  id: string;
  username: string;
  email: string;
  full_name: string;
  phone_number?: string | null;
  avatar_url?: string | null;
  is_active: boolean;
  role_id?: string | null;
  role?: UserRole | null;
  counters?: UserCounter[];
  approved_by?: string | null;
  approved_at?: string | null;
  created_at?: string;
  updated_at?: string;
  deleted_at?: string | null;
  [key: string]: unknown;
}

export interface ListUsersQuery {
  role_code?: string;
  is_active?: boolean;
  pending_approval?: boolean;
  counter_id?: string;
  search?: string;
  page: number;
  limit: number;
}
