import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { getPackages, getPackageById, deletePackage } from './package.controller';
import { supabase } from '../../config/supabase';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe('Packages Module', () => {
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

  it('GET /api/packages should scope PDC_STAFF to assigned counters and strip deleted positions', async () => {
    const pkgRow = {
      id: 'pkg-1',
      counter_id: 'pdc-1',
      name: 'Paket Avanza',
      positions: [
        { id: 'pos-1', sort_order: 2, deleted_at: null },
        { id: 'pos-2', sort_order: 1, deleted_at: '2026-12-01T00:00:00Z' },
      ],
    };

    const inMock = vi.fn().mockResolvedValue({ data: [pkgRow], error: null });
    const orderMock = vi.fn().mockReturnValue({ in: inMock });
    const isMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ is: isMock });
    (supabase.from as Mock).mockReturnValue({ select: selectMock });

    const req = {
      query: {},
      userProfile: {
        id: 'u1',
        role: { code: 'PDC_STAFF', name: 'PDC Staff' },
        counters: [
          {
            id: 'uc1',
            is_primary: true,
            counter: { id: 'pdc-1', type: 'PDC', code: 'PDC1', name: 'PDC 1' },
          },
        ],
      },
    } as unknown as AuthRequest;

    await getPackages(req, mockRes as Response, nextMock);

    expect(inMock).toHaveBeenCalledWith('counter_id', ['pdc-1']);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [expect.objectContaining({ positions: [expect.objectContaining({ id: 'pos-1' })] })],
      }),
    );
  });

  it('GET /api/packages/:id should return 403 for PDC_STAFF accessing another counter package', async () => {
    const pkgId = '11111111-1111-4111-8111-111111111111';
    const singleMock = vi.fn().mockResolvedValue({
      data: { id: pkgId, counter_id: 'pdc-other', positions: [] },
      error: null,
    });
    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({ single: singleMock }),
        }),
      }),
    });

    const req = {
      params: { id: pkgId },
      userProfile: {
        id: 'u1',
        role: { code: 'PDC_STAFF', name: 'PDC Staff' },
        counters: [
          {
            id: 'uc1',
            is_primary: true,
            counter: { id: 'pdc-1', type: 'PDC', code: 'PDC1', name: 'PDC 1' },
          },
        ],
      },
    } as unknown as AuthRequest;

    await getPackageById(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('DELETE /api/packages/:id should soft-delete child positions before package', async () => {
    const pkgId = '11111111-1111-4111-8111-111111111111';
    const callOrder: string[] = [];

    (supabase.from as Mock).mockImplementation((table: string) => {
      callOrder.push(table);
      if (table === 'package_positions') {
        return {
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockResolvedValue({ error: null }),
            }),
          }),
        };
      }
      if (table === 'packages') {
        return {
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                select: vi.fn().mockReturnValue({
                  single: vi.fn().mockResolvedValue({ data: { id: pkgId }, error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    await deletePackage(
      { params: { id: pkgId } } as unknown as AuthRequest,
      mockRes as Response,
      nextMock,
    );
    expect(callOrder).toEqual(['package_positions', 'packages']);
    expect(jsonMock).toHaveBeenCalledWith(expect.objectContaining({ data: { id: pkgId } }));
  });

  it('GET /api/v1/packages rejects CHECKER @ WAREHOUSE (403) and scopes CHECKER @ PDC', async () => {
    const whCheckerReq = {
      query: {},
      userProfile: {
        id: 'u-wh',
        role: { code: 'CHECKER', name: 'Checker' },
        counters: [
          {
            id: 'uc1',
            is_primary: true,
            counter: { id: 'wh-1', type: 'WAREHOUSE', code: 'WH', name: 'WH' },
          },
        ],
      },
    } as unknown as AuthRequest;

    await getPackages(whCheckerReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    const inMock = vi.fn().mockResolvedValue({ data: [], error: null });
    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        is: vi.fn().mockReturnValue({
          order: vi.fn().mockReturnValue({ in: inMock }),
        }),
      }),
    });

    const pdcCheckerReq = {
      query: {},
      userProfile: {
        id: 'u-pdc',
        role: { code: 'CHECKER', name: 'Checker' },
        counters: [
          {
            id: 'uc2',
            is_primary: true,
            counter: { id: 'pdc-2', type: 'PDC', code: 'PDC2', name: 'PDC 2' },
          },
        ],
      },
    } as unknown as AuthRequest;

    await getPackages(pdcCheckerReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    expect(inMock).toHaveBeenCalledWith('counter_id', ['pdc-2']);
  });
});
