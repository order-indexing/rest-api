import { supabase } from '../../config/supabase';
import { AppError } from '../../middlewares/error.middleware';
import { logAudit } from '../../utils/audit-logger';
import { sendNotificationToRole } from '../notifications/notifications.service';
import { RegisterAuthDTO } from './auth.schema';
import { LoginAuditResult, RegisteredUser } from './auth.interface';

export async function registerUserProfile(
  authUserId: string,
  authEmail: string,
  payload: RegisterAuthDTO,
): Promise<RegisteredUser> {
  const { data: existing } = await supabase
    .from('users')
    .select('id')
    .eq('id', authUserId)
    .maybeSingle();

  if (existing) {
    throw new AppError(409, 'Profil pengguna sudah terdaftar');
  }

  const { data, error } = await supabase
    .from('users')
    .insert({
      id: authUserId,
      email: authEmail,
      username: payload.username,
      full_name: payload.full_name,
      phone_number: payload.phone_number ?? null,
      avatar_url: payload.avatar_url ?? null,
      role_id: null,
      is_active: false,
    })
    .select(
      'id, username, email, full_name, phone_number, avatar_url, role_id, is_active, created_at',
    )
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal mendaftarkan profil pengguna');
  }

  await sendNotificationToRole(
    'SUPER_ADMIN',
    'Pendaftaran User Baru',
    `User ${payload.full_name} (@${payload.username}) menunggu persetujuan dan assignment role.`,
    { user_id: authUserId, type: 'USER_REGISTERED' },
  );

  return data as RegisteredUser;
}

export async function recordLoginAudit(
  userId: string,
  ipAddress?: string | null,
): Promise<LoginAuditResult> {
  await logAudit({
    userId,
    action: 'LOGIN',
    moduleName: 'auth',
    recordId: userId,
    ipAddress: ipAddress || null,
  });

  return {
    recorded: true,
    user_id: userId,
    ip_address: ipAddress || null,
  };
}
