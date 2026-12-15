import { supabase } from '../../config/supabase';
import { invalidateUserProfileCache } from '../../middlewares/auth.middleware';
import { AppError } from '../../middlewares/error.middleware';
import { buildPagination } from '../../utils/pagination';
import { sanitizePostgrestSearch } from '../../utils/validate';
import { sendNotification } from '../notifications/notifications.service';
import { ApproveUserDTO, ListUsersQueryDTO, UpdateMeDTO } from './user.schema';
import { UserProfile } from './user.interface';

const USER_DETAIL_SELECT = `
  id, username, email, full_name, phone_number, avatar_url, is_active, role_id,
  approved_by, approved_at, created_at, updated_at, deleted_at,
  role:roles(id, code, name, description),
  counters:user_counters(
    id,
    is_primary,
    created_at,
    counter:counters(id, type, code, name, location_id, is_active)
  )
`;

export async function getMyCounters(userId: string) {
  const { data, error } = await supabase
    .from('user_counters')
    .select(
      `
      id,
      is_primary,
      created_at,
      counter:counters(id, type, code, name, location_id, is_active)
    `,
    )
    .eq('user_id', userId)
    .order('is_primary', { ascending: false });

  if (error) {
    throw new AppError(500, 'Gagal mengambil data counter user');
  }
  return data || [];
}

export async function updateMyProfile(userId: string, payload: UpdateMeDTO) {
  const updateData: Record<string, string | null> = {};
  if (payload.username !== undefined) updateData.username = payload.username;
  if (payload.phone_number !== undefined) updateData.phone_number = payload.phone_number;
  if (payload.full_name !== undefined) updateData.full_name = payload.full_name;
  if (payload.avatar_url !== undefined) updateData.avatar_url = payload.avatar_url;

  const { data, error } = await supabase
    .from('users')
    .update(updateData)
    .eq('id', userId)
    .is('deleted_at', null)
    .select('*, role:roles(id, code, name, description)')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal mengupdate profil');
  }
  invalidateUserProfileCache(userId);
  return data;
}

export async function getAllUsers(filters: ListUsersQueryDTO) {
  const selectFields = filters.counter_id
    ? `
      id, username, email, full_name, phone_number, avatar_url, is_active, role_id,
      approved_by, approved_at, created_at, updated_at, deleted_at,
      role:roles(id, code, name, description),
      counters:user_counters!inner(
        id, counter_id, is_primary, created_at,
        counter:counters(id, type, code, name, location_id, is_active)
      )
    `
    : USER_DETAIL_SELECT;

  let query = supabase
    .from('users')
    .select(selectFields, { count: 'exact' })
    .is('deleted_at', null);

  if (filters.is_active !== undefined) {
    query = query.eq('is_active', filters.is_active === 'true' || filters.is_active === '1');
  }

  if (filters.pending_approval === 'true' || filters.pending_approval === '1') {
    query = query.eq('is_active', false).is('role_id', null);
  }

  if (filters.counter_id) {
    query = query.eq('counters.counter_id', filters.counter_id);
  }

  if (filters.role_code) {
    const { data: roleRow } = await supabase
      .from('roles')
      .select('id')
      .eq('code', filters.role_code.toUpperCase())
      .maybeSingle();

    if (!roleRow) {
      return {
        data: [],
        pagination: buildPagination(0, filters.page, filters.limit),
      };
    }
    query = query.eq('role_id', roleRow.id);
  }

  if (filters.search) {
    const kw = sanitizePostgrestSearch(filters.search);
    if (kw) {
      query = query.or(`username.ilike.%${kw}%,email.ilike.%${kw}%,full_name.ilike.%${kw}%`);
    }
  }

  const from = (filters.page - 1) * filters.limit;
  const to = from + filters.limit - 1;

  const { data, count, error } = await query
    .order('created_at', { ascending: false })
    .range(from, to);

  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    data: data || [],
    pagination: buildPagination(count || 0, filters.page, filters.limit),
  };
}

export async function getUserById(userId: string) {
  const { data, error } = await supabase
    .from('users')
    .select(USER_DETAIL_SELECT)
    .eq('id', userId)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'User tidak ditemukan');
  }
  return data;
}

export async function approveUser(userId: string, payload: ApproveUserDTO, adminId: string) {
  const { data: userRow, error: userErr } = await supabase
    .from('users')
    .select('id, full_name, is_active, role_id')
    .eq('id', userId)
    .is('deleted_at', null)
    .maybeSingle();

  if (userErr || !userRow) {
    throw new AppError(404, 'User tidak ditemukan');
  }

  const { data: roleRow, error: roleErr } = await supabase
    .from('roles')
    .select('id, code, name')
    .eq('id', payload.role_id)
    .eq('is_active', true)
    .maybeSingle();

  if (roleErr || !roleRow) {
    throw new AppError(404, 'Role tidak ditemukan atau tidak aktif');
  }

  const { error: updateErr } = await supabase
    .from('users')
    .update({
      role_id: payload.role_id,
      is_active: true,
      approved_by: adminId,
      approved_at: new Date().toISOString(),
    })
    .eq('id', userId)
    .is('deleted_at', null);

  if (updateErr) {
    throw new AppError(400, updateErr.message);
  }

  if (payload.counter_ids && payload.counter_ids.length > 0) {
    for (const counterId of payload.counter_ids) {
      await assignCounter(userId, counterId);
    }
  }

  try {
    await sendNotification(
      userId,
      'Akun Anda Telah Disetujui',
      `Akun Anda diaktifkan dengan role ${roleRow.name}. Silakan masuk kembali ke aplikasi.`,
      { role_code: roleRow.code, type: 'USER_APPROVED' },
    );
  } catch {
    // Non-blocking
  }

  invalidateUserProfileCache(userId);
  return await getUserById(userId);
}

export async function assignRole(userId: string, roleId: string) {
  const { data, error } = await supabase
    .from('users')
    .update({ role_id: roleId })
    .eq('id', userId)
    .is('deleted_at', null)
    .select('*, role:roles(id, code, name, description)')
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  if (!data) {
    throw new AppError(404, 'User tidak ditemukan atau sudah dinonaktifkan');
  }
  invalidateUserProfileCache(userId);
  return data as UserProfile;
}

export async function updateUserStatus(userId: string, isActive: boolean) {
  const { data, error } = await supabase
    .from('users')
    .update({ is_active: isActive })
    .eq('id', userId)
    .is('deleted_at', null)
    .select('*, role:roles(id, code, name, description)')
    .single();

  if (error || !data) {
    throw new AppError(404, error?.message || 'User tidak ditemukan');
  }
  invalidateUserProfileCache(userId);
  return data;
}

export async function softDeleteUser(userId: string) {
  const { data, error } = await supabase
    .from('users')
    .update({
      deleted_at: new Date().toISOString(),
      is_active: false,
    })
    .eq('id', userId)
    .is('deleted_at', null)
    .select('id, username, email, deleted_at, is_active')
    .single();

  if (error || !data) {
    throw new AppError(404, error?.message || 'User tidak ditemukan atau sudah dihapus');
  }
  invalidateUserProfileCache(userId);
  return data;
}

export async function assignCounter(userId: string, counterId: string) {
  const { data: user, error: userError } = await supabase
    .from('users')
    .select('id, role_id')
    .eq('id', userId)
    .is('deleted_at', null)
    .single();

  if (userError || !user) {
    throw new AppError(404, 'User tidak ditemukan');
  }

  const { data: existingCounter } = await supabase
    .from('user_counters')
    .select('id')
    .eq('user_id', userId)
    .eq('counter_id', counterId)
    .maybeSingle();

  if (existingCounter) {
    throw new AppError(400, 'Counter ini sudah ditugaskan ke user');
  }

  const { count, error: countError } = await supabase
    .from('user_counters')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId);

  if (countError) {
    throw new AppError(500, countError.message);
  }

  const isPrimary = (count || 0) === 0;

  const { data, error } = await supabase
    .from('user_counters')
    .insert({
      user_id: userId,
      counter_id: counterId,
      is_primary: isPrimary,
    })
    .select(
      `
      id, is_primary, created_at,
      counter:counters(id, type, code, name, location_id, is_active)
    `,
    )
    .single();

  if (error) {
    throw new AppError(400, error.message);
  }
  invalidateUserProfileCache(userId);
  return data;
}

export async function unassignCounter(userId: string, counterId: string) {
  const { data: assignment, error: findError } = await supabase
    .from('user_counters')
    .select('id, is_primary')
    .eq('user_id', userId)
    .eq('counter_id', counterId)
    .single();

  if (findError || !assignment) {
    throw new AppError(404, 'Penugasan counter tidak ditemukan pada user ini');
  }

  const { error: deleteError } = await supabase
    .from('user_counters')
    .delete()
    .eq('id', assignment.id);

  if (deleteError) {
    throw new AppError(400, deleteError.message);
  }

  if (assignment.is_primary) {
    const { data: remainingCounters } = await supabase
      .from('user_counters')
      .select('id')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(1);

    if (remainingCounters && remainingCounters.length > 0) {
      await supabase
        .from('user_counters')
        .update({ is_primary: true })
        .eq('id', remainingCounters[0].id);
    }
  }
  invalidateUserProfileCache(userId);
}

export async function setPrimaryCounter(userId: string, counterId: string) {
  const { data: targetAssignment, error: targetError } = await supabase
    .from('user_counters')
    .select('id, is_primary')
    .eq('user_id', userId)
    .eq('counter_id', counterId)
    .single();

  if (targetError || !targetAssignment) {
    throw new AppError(404, 'Counter belum ditugaskan ke user ini');
  }

  if (targetAssignment.is_primary) {
    return { alreadyPrimary: true, data: targetAssignment };
  }

  const { error: resetError } = await supabase
    .from('user_counters')
    .update({ is_primary: false })
    .eq('user_id', userId);

  if (resetError) {
    throw new AppError(500, 'Gagal mereset counter utama sebelumnya');
  }

  const { data: updated, error: updateError } = await supabase
    .from('user_counters')
    .update({ is_primary: true })
    .eq('id', targetAssignment.id)
    .select(
      `
      id, is_primary, created_at,
      counter:counters(id, type, code, name, location_id, is_active)
    `,
    )
    .single();

  if (updateError) {
    throw new AppError(400, updateError.message);
  }

  invalidateUserProfileCache(userId);
  return { alreadyPrimary: false, data: updated };
}
