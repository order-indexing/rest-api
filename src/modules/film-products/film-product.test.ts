import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { createFilmProduct, getFilmProductById, getFilmProducts } from './film-product.controller';
import { supabase } from '../../config/supabase';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe('Film Products Module', () => {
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

  it('POST /api/film-products should normalize brand/type_code to uppercase', async () => {
    const created = { id: 'fp1', brand: 'LLUMAR', type_code: 'BM40', name: 'Black Mirror 40' };
    const singleMock = vi.fn().mockResolvedValue({ data: created, error: null });
    const selectMock = vi.fn().mockReturnValue({ single: singleMock });
    const insertMock = vi.fn().mockReturnValue({ select: selectMock });
    (supabase.from as Mock).mockReturnValue({ insert: insertMock });

    const req = {
      body: { brand: ' llumar ', type_code: 'bm40', name: 'Black Mirror 40' },
    } as unknown as AuthRequest;
    await createFilmProduct(req, mockRes as Response, nextMock);

    expect(insertMock).toHaveBeenCalledWith({
      brand: 'LLUMAR',
      type_code: 'BM40',
      name: 'Black Mirror 40',
      is_active: true,
    });
    expect(statusMock).toHaveBeenCalledWith(201);
  });

  it('POST /api/film-products should reject missing type_code', async () => {
    const req = { body: { brand: 'LLUMAR' } } as unknown as AuthRequest;
    await createFilmProduct(req, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(400);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Validasi gagal', details: expect.any(Array) }),
    );
  });

  it('GET /api/v1/film-products allows CHECKER @ WAREHOUSE and blocks CHECKER @ PDC (403)', async () => {
    const fpId = '11111111-1111-4111-8111-111111111111';
    const orderMock = vi.fn().mockReturnValue({
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    });
    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        is: vi.fn().mockReturnValue({
          order: orderMock,
        }),
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({ data: { id: fpId, brand: '3M' }, error: null }),
          }),
        }),
      }),
    });

    const checkerWhReq = {
      query: {},
      params: { id: fpId },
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

    await getFilmProducts(checkerWhReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith(expect.objectContaining({ data: [] }));

    await getFilmProductById(checkerWhReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();

    const checkerPdcReq = {
      query: {},
      params: { id: fpId },
      userProfile: {
        id: 'u-pdc',
        role: { code: 'CHECKER', name: 'Checker' },
        counters: [
          {
            id: 'uc2',
            is_primary: true,
            counter: { id: 'pdc-1', type: 'PDC', code: 'PDC1', name: 'PDC 1' },
          },
        ],
      },
    } as unknown as AuthRequest;

    await getFilmProducts(checkerPdcReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });
});
