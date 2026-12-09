export interface DeviceToken {
  id: string;
  user_id: string;
  fcm_token: string;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  device_id: string | null;
  is_active: boolean;
  last_used_at: string;
  created_at: string;
  updated_at: string;
}

export interface RegisterTokenPayload {
  fcm_token: string;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  device_id: string;
}

export interface UnregisterTokenPayload {
  device_id: string;
}
