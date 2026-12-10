import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest, requireRole } from '../../middlewares/auth.middleware';
import * as auditLogController from './audit-log.controller';

const USER_ID = '11111111-1111-1111-1111-111111111111';

const { mockFrom } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
}));

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: mockFrom,
  },
}));

function makeQuery(result: unknown) {
  const q: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return q;
}

describe('Audit Logs Module', () => {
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

  it('requireRole([SUPER_ADMIN]) rejects SUPERVISOR with 403', () => {
    const guard = requireRole(['SUPER_ADMIN']);
    const req = {
      userProfile: { id: USER_ID, role: { code: 'SUPERVISOR', name: 'SUPERVISOR' } },
    } as unknown as AuthRequest;

    guard(req, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(403);
    expect(nextMock).not.toHaveBeenCalled();
  });

  it('list returns filtered paginated logs for SUPER_ADMIN', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'audit_logs') {
        return makeQuery({
          data: [
            {
              id: 'log-1',
              user_id: USER_ID,
              action: 'APPROVE',
              module_name: 'orders',
              created_at: '2026-04-20T09:00:00Z',
            },
          ],
          count: 1,
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = {
      query: { module_name: 'orders', action: 'APPROVE', page: '1', limit: '20' },
      userProfile: { id: USER_ID, role: { code: 'SUPER_ADMIN', name: 'SUPER_ADMIN' } },
    } as unknown as AuthRequest;

    await auditLogController.list(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith({
      message: expect.any(String),
      data: [expect.objectContaining({ id: 'log-1', action: 'APPROVE' })],
      pagination: { total: 1, page: 1, limit: 20, total_pages: 1 },
    });
  });
});
