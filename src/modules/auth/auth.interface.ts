export interface RegisteredUser {
  id: string;
  username: string;
  email: string;
  full_name: string;
  phone_number?: string | null;
  avatar_url?: string | null;
  role_id: string | null;
  is_active: boolean;
  created_at: string;
}

export interface LoginAuditResult {
  recorded: boolean;
  user_id: string;
  ip_address: string | null;
}
