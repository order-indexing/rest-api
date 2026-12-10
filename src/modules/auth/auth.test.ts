import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { register, loginAudit } from './auth.controller';
import * as authService from './auth.service';
import { supabase } from '../../config/supabase';
import { logAudit } from '../../utils/audit-logger';
import { sendNotificationToRole } from '../notifications/notifications.service';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

vi.mock('../../utils/audit-logger', () => ({
  logAudit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../notifications/notifications.service', () => ({
  sendNotificationToRole: vi.fn().mockResolvedValue(undefined),
}));

describe('Auth Module', () => {
  let mockRes: Partial<Response>;
  let jsonMock: Mock;
  let statusMock: Mock;
  let nextMock: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    jsonMock = vi.fn();
    statusMock = vi.fn().mockReturnValue({ json: jsonMock });
    mockRes = { status: statusMock, json: jsonMock };
    nextMock = vi.fn();
  });

  describe('POST /api/auth/register', () => {
    it('should reject invalid payload with Zod v4 issues', async () => {
      const req = {
        user: { id: 'user-1', email: 'new@test.com' },
        body: { username: 'ab', full_name: '' },
      } as unknown as AuthRequest;

      await register(req, mockRes as Response, nextMock);

      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({
          error: 'Validasi gagal',
          details: expect.any(Array),
        }),
      );
    });

    it('should register new user as inactive with null role_id and notify SUPER_ADMIN', async () => {
      const createdUser = {
        id: 'user-1',
        username: 'budi_pdc',
        email: 'budi@test.com',
        full_name: 'Budi Santoso',
        role_id: null,
        is_active: false,
      };

      const maybeSingleMock = vi.fn().mockResolvedValue({ data: null, error: null });
      const eqMock = vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock });
      const selectExisting = vi.fn().mockReturnValue({ eq: eqMock });

      const singleInsert = vi.fn().mockResolvedValue({ data: createdUser, error: null });
      const selectInsert = vi.fn().mockReturnValue({ single: singleInsert });
      const insertMock = vi.fn().mockReturnValue({ select: selectInsert });

      (supabase.from as Mock).mockReturnValue({
        select: selectExisting,
        insert: insertMock,
      });

      const req = {
        user: { id: 'user-1', email: 'budi@test.com' },
        body: { username: 'budi_pdc', full_name: 'Budi Santoso' },
      } as unknown as AuthRequest;

      await register(req, mockRes as Response, nextMock);

      expect(insertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'user-1',
          role_id: null,
          is_active: false,
        }),
      );
      expect(sendNotificationToRole).toHaveBeenCalledWith(
        'SUPER_ADMIN',
        expect.any(String),
        expect.any(String),
        expect.objectContaining({ user_id: 'user-1', type: 'USER_REGISTERED' }),
      );
      expect(statusMock).toHaveBeenCalledWith(201);
    });

    it('should forward 409 AppError when user already exists', async () => {
      const maybeSingleMock = vi.fn().mockResolvedValue({ data: { id: 'user-1' }, error: null });
      (supabase.from as Mock).mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({ maybeSingle: maybeSingleMock }),
        }),
      });

      await expect(
        authService.registerUserProfile('user-1', 'budi@test.com', {
          username: 'budi_pdc',
          full_name: 'Budi',
        }),
      ).rejects.toMatchObject({ statusCode: 409 });
    });
  });

  describe('POST /api/auth/login-audit', () => {
    it('should record LOGIN audit using Express-resolved req.ip (ignoring spoofed headers)', async () => {
      const req = {
        user: { id: 'user-1' },
        headers: { 'x-forwarded-for': '198.51.100.99' },
        ip: '::ffff:203.0.113.10',
      } as unknown as AuthRequest;

      await loginAudit(req, mockRes as Response, nextMock);

      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          action: 'LOGIN',
          moduleName: 'auth',
          recordId: 'user-1',
          ipAddress: '203.0.113.10',
        }),
      );
      expect(statusMock).toHaveBeenCalledWith(201);
    });

    it('should pass null ipAddress when req.ip is invalid or absent', async () => {
      const req = {
        user: { id: 'user-1' },
        headers: {},
        ip: 'not-an-ip',
      } as unknown as AuthRequest;

      await loginAudit(req, mockRes as Response, nextMock);

      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          action: 'LOGIN',
          ipAddress: null,
        }),
      );
      expect(statusMock).toHaveBeenCalledWith(201);
    });
  });
});
