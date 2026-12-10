import { Request, Response, NextFunction } from 'express';
import { User } from '@supabase/supabase-js';
import { supabase } from '../config/supabase';
import { UserCounter, UserProfile } from '../modules/users/user.interface';
import { AppError } from './error.middleware';

export interface AuthRequest extends Request {
  user?: User;
  userProfile?: UserProfile;
}

async function verifyBearerUser(req: AuthRequest): Promise<User> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError(401, 'Unauthorized: Missing or invalid token');
  }

  const token = authHeader.split(' ')[1];
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);

  if (error || !user) {
    throw new AppError(401, 'Unauthorized: Invalid token');
  }

  return user;
}

export const requireAuthAllowUnapproved = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    req.user = await verifyBearerUser(req);
    next();
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    return res.status(500).json({ error: 'Internal Server Error during authentication' });
  }
};

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const user = await verifyBearerUser(req);
    req.user = user;

    const { data: userProfile, error: dbError } = await supabase
      .from('users')
      .select(
        `
        *,
        role:roles(id, code, name),
        counters:user_counters(
          id,
          counter_id,
          is_primary,
          counter:counters(id, type, code, name, location_id, is_active)
        )
      `,
      )
      .eq('id', user.id)
      .is('deleted_at', null)
      .single();

    if (dbError || !userProfile) {
      return res.status(403).json({ error: 'Forbidden: User profile not found in database' });
    }

    if (!userProfile.is_active || !userProfile.role_id || !userProfile.role) {
      return res
        .status(403)
        .json({ error: 'Forbidden: Akun belum aktif atau menunggu persetujuan Super Admin' });
    }

    req.userProfile = userProfile as UserProfile;
    next();
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    return res.status(500).json({ error: 'Internal Server Error during authentication' });
  }
};

export const requireRole = (allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.userProfile || !req.userProfile.role) {
      return res.status(403).json({ error: 'Forbidden: User role not found' });
    }

    if (!allowedRoles.includes(req.userProfile.role.code)) {
      return res.status(403).json({ error: 'Forbidden: Access denied' });
    }

    next();
  };
};

export async function getUserCounters(req: AuthRequest): Promise<UserCounter[]> {
  if (Array.isArray(req.userProfile?.counters)) {
    return req.userProfile.counters;
  }

  const userId = req.user?.id || req.userProfile?.id;
  if (!userId) return [];

  const { data } = await supabase
    .from('user_counters')
    .select(
      `
      id,
      counter_id,
      is_primary,
      counter:counters(id, type, code, name, location_id, is_active)
    `,
    )
    .eq('user_id', userId);

  return (data as unknown as UserCounter[]) || [];
}

export async function getUserCounterIds(req: AuthRequest): Promise<string[]> {
  const counters = await getUserCounters(req);
  return counters
    .map((uc) => uc.counter?.id || uc.counter_id)
    .filter((id): id is string => Boolean(id));
}

export async function getUserLocationIds(req: AuthRequest): Promise<string[]> {
  const counters = await getUserCounters(req);
  const locationIds = new Set<string>();
  const missingCounterIds: string[] = [];

  for (const uc of counters) {
    if (uc.counter?.location_id) {
      locationIds.add(uc.counter.location_id);
    } else {
      const id = uc.counter?.id || uc.counter_id;
      if (id) missingCounterIds.push(id);
    }
  }

  if (missingCounterIds.length > 0) {
    const { data } = await supabase
      .from('counters')
      .select('location_id')
      .in('id', missingCounterIds);
    for (const row of data || []) {
      if (row.location_id) locationIds.add(row.location_id);
    }
  }

  return Array.from(locationIds);
}

export async function hasCounterType(
  req: AuthRequest,
  counterType: 'WAREHOUSE' | 'PDC',
): Promise<boolean> {
  const counters = await getUserCounters(req);
  return counters.some((uc) => uc.counter?.type === counterType);
}

/**
 * Resolves PDC counter scoping for list/read endpoints.
 * Fails closed (`[]`) for any CHECKER not explicitly assigned to a WAREHOUSE counter
 * so an unassigned CHECKER never falls through to global unscoped access.
 */
export async function resolvePdcCounterScope(req: AuthRequest): Promise<string[] | undefined> {
  const roleCode = req.userProfile?.role?.code;
  if (roleCode === 'PDC_STAFF') {
    return getUserCounterIds(req);
  }
  if (roleCode === 'CHECKER') {
    const isWarehouse = await hasCounterType(req, 'WAREHOUSE');
    return isWarehouse ? undefined : getUserCounterIds(req);
  }
  return undefined;
}

export async function assertCounterAccess(req: AuthRequest, counterId: string): Promise<void> {
  const roleCode = req.userProfile?.role?.code;
  if (roleCode === 'SUPER_ADMIN') return;

  if (roleCode === 'PDC_STAFF' || roleCode === 'CHECKER') {
    const counterIds = await getUserCounterIds(req);
    if (!counterIds.includes(counterId)) {
      throw new AppError(403, 'Forbidden: Anda tidak memiliki akses ke counter ini');
    }
  }
}

export async function assertCheckerContext(
  req: AuthRequest,
  requiredType: 'WAREHOUSE' | 'PDC',
  targetCounterId?: string,
): Promise<void> {
  const roleCode = req.userProfile?.role?.code;
  if (roleCode === 'SUPER_ADMIN') return;

  if (roleCode !== 'CHECKER') {
    throw new AppError(403, 'Forbidden: Access denied');
  }

  const counters = await getUserCounters(req);
  const matching = counters.filter((uc) => uc.counter?.type === requiredType);
  if (matching.length === 0) {
    throw new AppError(
      403,
      `Forbidden: Akun CHECKER Anda tidak ditugaskan pada counter bertipe ${requiredType}`,
    );
  }

  if (requiredType === 'PDC' && targetCounterId) {
    const hasTarget = matching.some((uc) => (uc.counter?.id || uc.counter_id) === targetCounterId);
    if (!hasTarget) {
      throw new AppError(403, 'Forbidden: Anda tidak memiliki akses ke counter PDC tujuan ini');
    }
  }
}
