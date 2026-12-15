import crypto from 'crypto';
import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import {
  AuthRequest,
  assertCheckerContext,
  assertCounterAccess,
  clearAuthCaches,
  invalidateUserProfileCache,
  requireAuth,
  requireAuthAllowUnapproved,
  requireRole,
  resolvePdcCounterScope,
  verifyJwtWithPublicKey,
} from './auth.middleware';
import { supabase } from '../config/supabase';

const { mockGetUser, mockFrom } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockFrom: vi.fn(),
}));

vi.mock('../config/supabase', () => ({
  supabase: {
    auth: {
      getUser: mockGetUser,
    },
    from: mockFrom,
  },
}));

function makeUserQuery(result: unknown) {
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
  };
}

describe('auth.middleware', () => {
  let mockRes: Partial<Response>;
  let statusMock: Mock;
  let jsonMock: Mock;
  let nextMock: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    jsonMock = vi.fn();
    statusMock = vi.fn().mockReturnValue({ json: jsonMock });
    mockRes = { status: statusMock, json: jsonMock };
    nextMock = vi.fn();
  });

  describe('requireAuth', () => {
    it('returns 401 when Bearer header is missing or invalid', async () => {
      const req = { headers: {} } as AuthRequest;
      await requireAuth(req, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(401);
      expect(nextMock).not.toHaveBeenCalled();

      mockGetUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad token' } });
      const reqBad = { headers: { authorization: 'Bearer bad' } } as AuthRequest;
      await requireAuth(reqBad, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(401);
    });

    it('returns 403 when profile is not found / soft-deleted', async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
      mockFrom.mockReturnValue(makeUserQuery({ data: null, error: { code: 'PGRST116' } }));

      const req = { headers: { authorization: 'Bearer tok' } } as AuthRequest;
      await requireAuth(req, mockRes as Response, nextMock);

      expect(statusMock).toHaveBeenCalledWith(403);
      expect(nextMock).not.toHaveBeenCalled();
    });

    it('returns 403 when user is inactive or missing role', async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
      mockFrom.mockReturnValue(
        makeUserQuery({
          data: { id: 'u1', is_active: false, role_id: 'r1', role: { id: 'r1', code: 'DRIVER' } },
          error: null,
        }),
      );

      const reqInactive = { headers: { authorization: 'Bearer tok' } } as AuthRequest;
      await requireAuth(reqInactive, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(403);
      expect(nextMock).not.toHaveBeenCalled();

      mockFrom.mockReturnValue(
        makeUserQuery({
          data: { id: 'u1', is_active: true, role_id: null, role: null },
          error: null,
        }),
      );
      const reqNoRole = { headers: { authorization: 'Bearer tok' } } as AuthRequest;
      await requireAuth(reqNoRole, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(403);
      expect(nextMock).not.toHaveBeenCalled();
    });

    it('populates req.userProfile and calls next() for active user with role', async () => {
      const profile = {
        id: 'u1',
        is_active: true,
        role_id: 'r1',
        role: { id: 'r1', code: 'PDC_STAFF', name: 'PDC Staff' },
        counters: [],
      };
      mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
      mockFrom.mockReturnValue(makeUserQuery({ data: profile, error: null }));

      const req = { headers: { authorization: 'Bearer tok' } } as AuthRequest;
      await requireAuth(req, mockRes as Response, nextMock);

      expect(nextMock).toHaveBeenCalledTimes(1);
      expect(req.userProfile).toEqual(profile);
    });
  });

  describe('requireAuthAllowUnapproved', () => {
    it('allows unapproved user with valid Bearer token without querying role', async () => {
      mockGetUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
      const req = { headers: { authorization: 'Bearer tok' } } as AuthRequest;

      await requireAuthAllowUnapproved(req, mockRes as Response, nextMock);

      expect(nextMock).toHaveBeenCalledTimes(1);
      expect(supabase.from).not.toHaveBeenCalled();
    });
  });

  describe('requireRole', () => {
    it('returns 403 when role does not match and passes when included', () => {
      const middleware = requireRole(['SUPER_ADMIN', 'SUPERVISOR']);
      const reqDenied = {
        userProfile: { role: { code: 'PDC_STAFF' } },
      } as unknown as AuthRequest;
      middleware(reqDenied, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(403);
      expect(nextMock).not.toHaveBeenCalled();

      const reqAllowed = {
        userProfile: { role: { code: 'SUPERVISOR' } },
      } as unknown as AuthRequest;
      middleware(reqAllowed, mockRes as Response, nextMock);
      expect(nextMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('resolvePdcCounterScope (fail-closed)', () => {
    it('returns assigned counterIds for PDC_STAFF and PDC CHECKER, undefined for WAREHOUSE CHECKER', async () => {
      const pdcReq = {
        userProfile: {
          role: { code: 'PDC_STAFF' },
          counters: [{ counter_id: 'c1', counter: { id: 'c1', type: 'PDC' } }],
        },
      } as unknown as AuthRequest;
      await expect(resolvePdcCounterScope(pdcReq)).resolves.toEqual(['c1']);

      const whCheckerReq = {
        userProfile: {
          role: { code: 'CHECKER' },
          counters: [{ counter_id: 'w1', counter: { id: 'w1', type: 'WAREHOUSE' } }],
        },
      } as unknown as AuthRequest;
      await expect(resolvePdcCounterScope(whCheckerReq)).resolves.toBeUndefined();

      const adminReq = {
        userProfile: { role: { code: 'SUPER_ADMIN' }, counters: [] },
      } as unknown as AuthRequest;
      await expect(resolvePdcCounterScope(adminReq)).resolves.toBeUndefined();
    });

    it('fails closed to [] for unassigned CHECKER with zero counters', async () => {
      const unassignedCheckerReq = {
        userProfile: {
          role: { code: 'CHECKER' },
          counters: [],
        },
      } as unknown as AuthRequest;

      await expect(resolvePdcCounterScope(unassignedCheckerReq)).resolves.toEqual([]);
    });
  });

  describe('assertCounterAccess & assertCheckerContext', () => {
    it('blocks PDC_STAFF accessing unassigned counter and wrong CHECKER context', async () => {
      const req = {
        userProfile: {
          role: { code: 'PDC_STAFF' },
          counters: [{ counter_id: 'c1', counter: { id: 'c1', type: 'PDC' } }],
        },
      } as unknown as AuthRequest;

      await expect(assertCounterAccess(req, 'c1')).resolves.toBeUndefined();
      await expect(assertCounterAccess(req, 'c-other')).rejects.toMatchObject({ statusCode: 403 });

      const checkerPdcReq = {
        userProfile: {
          role: { code: 'CHECKER' },
          counters: [{ counter_id: 'c1', counter: { id: 'c1', type: 'PDC' } }],
        },
      } as unknown as AuthRequest;

      await expect(assertCheckerContext(checkerPdcReq, 'WAREHOUSE')).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(assertCheckerContext(checkerPdcReq, 'PDC', 'c1')).resolves.toBeUndefined();
      await expect(assertCheckerContext(checkerPdcReq, 'PDC', 'c-other')).rejects.toMatchObject({
        statusCode: 403,
      });
    });
  });

  describe('verifyJwtWithPublicKey & cache helpers', () => {
    const ISSUER = 'https://example.supabase.co/auth/v1';

    function signEs256(
      payload: Record<string, unknown>,
      privateKey: crypto.KeyObject,
      headerOverride?: Record<string, unknown>,
    ): string {
      const header = { alg: 'ES256', kid: 'kid-1', typ: 'JWT', ...headerOverride };
      const h = Buffer.from(JSON.stringify(header)).toString('base64url');
      const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), {
        key: privateKey,
        dsaEncoding: 'ieee-p1363',
      });
      return `${h}.${p}.${sig.toString('base64url')}`;
    }

    it('verifies valid ES256 token locally and rejects expired, tampered, wrong issuer, or alg=none', () => {
      const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
      });
      const now = Math.floor(Date.now() / 1000);

      const validToken = signEs256(
        {
          sub: 'u-local-1',
          email: 'u@test.com',
          iss: ISSUER,
          aud: 'authenticated',
          exp: now + 300,
        },
        privateKey,
      );
      const user = verifyJwtWithPublicKey(validToken, publicKey, 'ES256', ISSUER);
      expect(user.id).toBe('u-local-1');
      expect(user.email).toBe('u@test.com');

      const expiredToken = signEs256(
        { sub: 'u-local-1', iss: ISSUER, aud: 'authenticated', exp: now - 10 },
        privateKey,
      );
      expect(() => verifyJwtWithPublicKey(expiredToken, publicKey, 'ES256', ISSUER)).toThrow(
        'Unauthorized: Invalid token',
      );

      const wrongIssuerToken = signEs256(
        { sub: 'u-local-1', iss: 'https://evil.example', aud: 'authenticated', exp: now + 300 },
        privateKey,
      );
      expect(() => verifyJwtWithPublicKey(wrongIssuerToken, publicKey, 'ES256', ISSUER)).toThrow(
        'Unauthorized: Invalid token',
      );

      const { privateKey: otherKey } = crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
      });
      const wrongSigToken = signEs256(
        { sub: 'u-local-1', iss: ISSUER, aud: 'authenticated', exp: now + 300 },
        otherKey,
      );
      expect(() => verifyJwtWithPublicKey(wrongSigToken, publicKey, 'ES256', ISSUER)).toThrow(
        'Unauthorized: Invalid token',
      );

      const noneAlgToken = signEs256(
        { sub: 'u-local-1', iss: ISSUER, aud: 'authenticated', exp: now + 300 },
        privateKey,
        { alg: 'none' },
      );
      expect(() => verifyJwtWithPublicKey(noneAlgToken, publicKey, 'ES256', ISSUER)).toThrow(
        'Unauthorized: Invalid token',
      );
    });

    it('supports invalidating cached user profiles and clearing auth caches', () => {
      expect(() => invalidateUserProfileCache('u-1')).not.toThrow();
      expect(() => invalidateUserProfileCache()).not.toThrow();
      expect(() => clearAuthCaches()).not.toThrow();
    });
  });
});
