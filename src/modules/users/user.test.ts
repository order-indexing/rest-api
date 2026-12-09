import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '@/middlewares/auth.middleware';
import { getAllUsers, approveUser } from './user.controller';
import { supabase } from '@/config/supabase';
import { sendNotification } from '@/modules/notifications/notifications.service';

vi.mock('@/config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

vi.mock('@/modules/notifications/notifications.service', () => ({
  sendNotification: vi.fn().mockResolvedValue({ successCount: 1, failureCount: 0 }),
}));

describe('Users Module', () => {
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

  describe('GET /api/users', () => {
    it('should return paginated users list with pending_approval filter', async () => {
      const rangeMock = vi.fn().mockResolvedValue({
        data: [{ id: 'u1', username: 'pending_user', is_active: false, role_id: null }],
        count: 1,
        error: null,
      });
      const orderMock = vi.fn().mockReturnValue({ range: rangeMock });
      const isRoleNull = vi.fn().mockReturnValue({ order: orderMock });
      const eqActive = vi.fn().mockReturnValue({ is: isRoleNull });
      const isDeleted = vi.fn().mockReturnValue({ eq: eqActive });
      const selectMock = vi.fn().mockReturnValue({ is: isDeleted });

      (supabase.from as Mock).mockReturnValue({ select: selectMock });

      const req = {
        query: { pending_approval: 'true', page: '1', limit: '10' },
      } as unknown as AuthRequest;

      await getAllUsers(req, mockRes as Response, nextMock);

      expect(eqActive).toHaveBeenCalledWith('is_active', false);
      expect(isRoleNull).toHaveBeenCalledWith('role_id', null);
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({
          pagination: { total: 1, page: 1, limit: 10, total_pages: 1 },
        }),
      );
    });
  });

  describe('PATCH /api/users/:id/approve', () => {
    it('should reject invalid UUID param with 400 AppError via next', async () => {
      const req = {
        params: { id: 'not-a-uuid' },
        body: { role_id: '11111111-1111-4111-8111-111111111111' },
        user: { id: 'admin-1' },
      } as unknown as AuthRequest;

      await approveUser(req, mockRes as Response, nextMock);
      expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('should approve user, assign role & counter, and send FCM notification', async () => {
      const userId = '11111111-1111-4111-8111-111111111111';
      const roleId = '22222222-2222-4222-8222-222222222222';
      const counterId = '33333333-3333-4333-8333-333333333333';

      const approvedProfile = {
        id: userId,
        is_active: true,
        role_id: roleId,
        role: { id: roleId, code: 'PDC_STAFF', name: 'PDC Staff' },
      };

      let usersSelectCalls = 0;
      (supabase.from as Mock).mockImplementation((table: string) => {
        if (table === 'users') {
          return {
            select: vi.fn().mockImplementation(() => {
              usersSelectCalls += 1;
              if (usersSelectCalls === 1) {
                return {
                  eq: vi.fn().mockReturnValue({
                    is: vi.fn().mockReturnValue({
                      maybeSingle: vi.fn().mockResolvedValue({
                        data: { id: userId, full_name: 'Budi', is_active: false, role_id: null },
                        error: null,
                      }),
                    }),
                  }),
                };
              }
              if (usersSelectCalls === 2) {
                return {
                  eq: vi.fn().mockReturnValue({
                    is: vi.fn().mockReturnValue({
                      single: vi.fn().mockResolvedValue({ data: { id: userId }, error: null }),
                    }),
                  }),
                };
              }
              return {
                eq: vi.fn().mockReturnValue({
                  is: vi.fn().mockReturnValue({
                    single: vi.fn().mockResolvedValue({ data: approvedProfile, error: null }),
                  }),
                }),
              };
            }),
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                is: vi.fn().mockResolvedValue({ error: null }),
              }),
            }),
          };
        }
        if (table === 'roles') {
          return {
            select: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: roleId, code: 'PDC_STAFF', name: 'PDC Staff' },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === 'user_counters') {
          return {
            select: vi.fn().mockImplementation((_cols, opts) => {
              if (opts?.head) {
                return { eq: vi.fn().mockResolvedValue({ count: 0, error: null }) };
              }
              return {
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockReturnValue({
                    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
                  }),
                }),
              };
            }),
            insert: vi.fn().mockReturnValue({
              select: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: { id: 'uc-1', is_primary: true },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      });

      const req = {
        params: { id: userId },
        body: { role_id: roleId, counter_ids: [counterId] },
        user: { id: 'admin-1' },
      } as unknown as AuthRequest;

      await approveUser(req, mockRes as Response, nextMock);

      expect(sendNotification).toHaveBeenCalledWith(
        userId,
        expect.any(String),
        expect.any(String),
        { role_code: 'PDC_STAFF', type: 'USER_APPROVED' },
      );
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'User berhasil disetujui dan diaktifkan',
          data: approvedProfile,
        }),
      );
    });
  });
});
