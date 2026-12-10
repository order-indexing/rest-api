import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { getRoles } from './role.controller';
import { supabase } from '../../config/supabase';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe('Roles Module', () => {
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

  it('GET /api/roles should return active roles', async () => {
    const rolesList = [
      { id: 'r1', code: 'CHECKER', name: 'Checker', is_active: true },
      { id: 'r2', code: 'PDC_STAFF', name: 'PDC Staff', is_active: true },
    ];
    const orderMock = vi.fn().mockResolvedValue({ data: rolesList, error: null });
    const eqMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ eq: eqMock });

    (supabase.from as Mock).mockReturnValue({ select: selectMock });

    await getRoles({} as AuthRequest, mockRes as Response, nextMock);

    expect(supabase.from).toHaveBeenCalledWith('roles');
    expect(eqMock).toHaveBeenCalledWith('is_active', true);
    expect(jsonMock).toHaveBeenCalledWith({
      message: 'Berhasil mengambil daftar role',
      data: rolesList,
    });
  });

  it('should forward 500 AppError on database failure', async () => {
    const orderMock = vi.fn().mockResolvedValue({ data: null, error: { message: 'DB fail' } });
    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({ order: orderMock }),
      }),
    });

    await getRoles({} as AuthRequest, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 500 }));
  });
});
