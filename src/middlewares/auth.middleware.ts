import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { User } from '@supabase/supabase-js';
import { supabase } from '../config/supabase';
import { UserCounter, UserProfile } from '../modules/users/user.interface';
import { AppError } from './error.middleware';

export interface AuthRequest extends Request {
  user?: User;
  userProfile?: UserProfile;
}

type SupportedAsymmetricAlg = 'ES256' | 'RS256';

interface JwtParts {
  header: { alg?: string; kid?: string };
  payload: Record<string, unknown>;
  signingInput: string;
  signature: Buffer;
}

const JWKS_TTL_MS = 10 * 60 * 1000;
const JWKS_MIN_REFRESH_GAP_MS = 30 * 1000;
const PROFILE_CACHE_TTL_MS = 15 * 1000;
const PROFILE_CACHE_MAX_ENTRIES = 500;

let jwksKeys = new Map<string, crypto.KeyObject>();
let jwksFetchedAt = 0;
let jwksInFlight: Promise<Map<string, crypto.KeyObject>> | null = null;

const userProfileCache = new Map<string, { profile: UserProfile; expiresAt: number }>();

export function invalidateUserProfileCache(userId?: string): void {
  if (userId) {
    userProfileCache.delete(userId);
    return;
  }
  userProfileCache.clear();
}

export function clearAuthCaches(): void {
  jwksKeys = new Map();
  jwksFetchedAt = 0;
  jwksInFlight = null;
  userProfileCache.clear();
}

function getCachedUserProfile(userId: string): UserProfile | null {
  if (process.env.NODE_ENV === 'test') return null;
  const entry = userProfileCache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    userProfileCache.delete(userId);
    return null;
  }
  return entry.profile;
}

function setCachedUserProfile(userId: string, profile: UserProfile): void {
  if (process.env.NODE_ENV === 'test') return;
  if (userProfileCache.size >= PROFILE_CACHE_MAX_ENTRIES && !userProfileCache.has(userId)) {
    const oldestKey = userProfileCache.keys().next().value;
    if (oldestKey) userProfileCache.delete(oldestKey);
  }
  userProfileCache.set(userId, {
    profile,
    expiresAt: Date.now() + PROFILE_CACHE_TTL_MS,
  });
}

function decodeJwtParts(token: string): JwtParts | null {
  const segments = token.split('.');
  if (segments.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = segments;
  if (!headerB64 || !payloadB64 || !signatureB64) return null;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const signature = Buffer.from(signatureB64, 'base64url');
    return { header, payload, signingInput: `${headerB64}.${payloadB64}`, signature };
  } catch {
    return null;
  }
}

function assertValidSupabaseClaims(payload: Record<string, unknown>, expectedIssuer: string): void {
  const nowSec = Math.floor(Date.now() / 1000);
  const iss = payload.iss;
  const sub = payload.sub;
  const aud = payload.aud;
  const exp = payload.exp;
  const nbf = payload.nbf;

  const audValid = aud === 'authenticated' || (Array.isArray(aud) && aud.includes('authenticated'));

  if (
    typeof sub !== 'string' ||
    sub.length === 0 ||
    iss !== expectedIssuer ||
    !audValid ||
    typeof exp !== 'number' ||
    exp <= nowSec ||
    (nbf !== undefined && (typeof nbf !== 'number' || nbf > nowSec + 5))
  ) {
    throw new AppError(401, 'Unauthorized: Invalid token');
  }
}

function toSupabaseUser(payload: Record<string, unknown>): User {
  return {
    id: payload.sub as string,
    email: typeof payload.email === 'string' ? payload.email : '',
    app_metadata:
      payload.app_metadata && typeof payload.app_metadata === 'object'
        ? (payload.app_metadata as Record<string, unknown>)
        : {},
    user_metadata:
      payload.user_metadata && typeof payload.user_metadata === 'object'
        ? (payload.user_metadata as Record<string, unknown>)
        : {},
    aud: 'authenticated',
    created_at: '',
  } as User;
}

export function verifyJwtWithPublicKey(
  token: string,
  publicKey: crypto.KeyObject,
  alg: SupportedAsymmetricAlg,
  expectedIssuer: string,
): User {
  const parts = decodeJwtParts(token);
  if (!parts || parts.header.alg !== alg) {
    throw new AppError(401, 'Unauthorized: Invalid token');
  }

  assertValidSupabaseClaims(parts.payload, expectedIssuer);

  const verified = crypto.verify(
    'sha256',
    Buffer.from(parts.signingInput, 'utf8'),
    alg === 'ES256' ? { key: publicKey, dsaEncoding: 'ieee-p1363' } : publicKey,
    parts.signature,
  );

  if (!verified) {
    throw new AppError(401, 'Unauthorized: Invalid token');
  }

  return toSupabaseUser(parts.payload);
}

async function fetchSupabaseJwks(
  supabaseUrl: string,
  force = false,
): Promise<Map<string, crypto.KeyObject>> {
  const now = Date.now();
  if (!force && jwksKeys.size > 0 && now - jwksFetchedAt < JWKS_TTL_MS) {
    return jwksKeys;
  }
  if (jwksInFlight) {
    return jwksInFlight;
  }

  const jwksUrl = `${supabaseUrl.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`;
  jwksInFlight = (async () => {
    const res = await fetch(jwksUrl, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) {
      throw new Error(`JWKS fetch failed (${res.status})`);
    }
    const body = (await res.json()) as { keys?: Array<Record<string, unknown>> };
    const nextMap = new Map<string, crypto.KeyObject>();
    for (const jwk of body.keys || []) {
      const kid = typeof jwk.kid === 'string' ? jwk.kid : null;
      if (!kid) continue;
      try {
        nextMap.set(kid, crypto.createPublicKey({ key: jwk as crypto.JsonWebKey, format: 'jwk' }));
      } catch {
        // Ignore malformed or unsupported key entries
      }
    }
    jwksKeys = nextMap;
    jwksFetchedAt = Date.now();
    return nextMap;
  })();

  try {
    return await jwksInFlight;
  } finally {
    jwksInFlight = null;
  }
}

async function tryVerifySupabaseJwtLocally(token: string): Promise<User | null> {
  if (process.env.NODE_ENV === 'test') return null;

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  if (!supabaseUrl) return null;

  const parts = decodeJwtParts(token);
  if (!parts) {
    throw new AppError(401, 'Unauthorized: Invalid token');
  }

  const { alg, kid } = parts.header;
  if (alg === 'none') {
    throw new AppError(401, 'Unauthorized: Invalid token');
  }
  if ((alg !== 'ES256' && alg !== 'RS256') || !kid) {
    return null;
  }

  const expectedIssuer = `${supabaseUrl.replace(/\/$/, '')}/auth/v1`;
  assertValidSupabaseClaims(parts.payload, expectedIssuer);

  let keys: Map<string, crypto.KeyObject>;
  try {
    keys = await fetchSupabaseJwks(supabaseUrl);
  } catch {
    return null;
  }

  let publicKey = keys.get(kid);
  if (!publicKey && Date.now() - jwksFetchedAt > JWKS_MIN_REFRESH_GAP_MS) {
    try {
      keys = await fetchSupabaseJwks(supabaseUrl, true);
      publicKey = keys.get(kid);
    } catch {
      return null;
    }
  }

  if (!publicKey) {
    return null;
  }

  return verifyJwtWithPublicKey(token, publicKey, alg, expectedIssuer);
}

async function verifyBearerUser(req: AuthRequest): Promise<User> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError(401, 'Unauthorized: Missing or invalid token');
  }

  const token = authHeader.split(' ')[1];
  const localUser = await tryVerifySupabaseJwtLocally(token);
  if (localUser) {
    return localUser;
  }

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

    const cachedProfile = getCachedUserProfile(user.id);
    if (cachedProfile) {
      req.userProfile = cachedProfile;
      return next();
    }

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
          created_at,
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

    const typedProfile = userProfile as UserProfile;
    setCachedUserProfile(user.id, typedProfile);
    req.userProfile = typedProfile;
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
