import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { createCounter, deleteCounter, getCounters, getCounterById } from './counter.controller';
import { supabase } from '../../config/supabase';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe('Counters Module', () => {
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

  it('POST /api/counters should reject invalid counter type', async () => {
    const req = {
      body: {
        type: 'INVALID',
        code: 'PDC-01',
        name: 'PDC Test',
        location_id: '11111111-1111-4111-8111-111111111111',
      },
    } as unknown as AuthRequest;

    await createCounter(req, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(400);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Validasi gagal', details: expect.any(Array) }),
    );
  });

  it('DELETE /api/counters/:id should block soft-delete when container_boxes exist (422)', async () => {
    const counterId = '11111111-1111-4111-8111-111111111111';

    (supabase.from as Mock).mockImplementation((table: string) => {
      if (table === 'orders') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                not: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'container_boxes') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: [{ id: 'box-1' }], error: null }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const req = { params: { id: counterId } } as unknown as AuthRequest;
    await deleteCounter(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 422 }));
  });

  it('GET /api/v1/counters strips location & location_id for CHECKER @ WAREHOUSE', async () => {
    const counterId = '11111111-1111-4111-8111-111111111111';
    const counterRow = {
      id: counterId,
      type: 'PDC',
      code: 'PDC-01',
      name: 'PDC Jakarta',
      location_id: 'loc-secret-1',
      location: { id: 'loc-secret-1', name: 'Secret Address', address: 'Jl. Rahasia' },
      is_active: true,
    };

    (supabase.from as Mock).mockImplementation((table: string) => {
      if (table === 'counters') {
        return {
          select: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              order: vi.fn().mockResolvedValue({ data: [counterRow], error: null }),
            }),
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: counterRow, error: null }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const checkerWhReq = {
      params: { id: counterId },
      userProfile: {
        id: 'u1',
        role: { code: 'CHECKER', name: 'Checker' },
        counters: [
          {
            id: 'uc1',
            is_primary: true,
            counter: { id: 'wh-1', type: 'WAREHOUSE', code: 'WH', name: 'Warehouse' },
          },
        ],
      },
    } as unknown as AuthRequest;

    await getCounters(checkerWhReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    const listPayload = jsonMock.mock.calls[0][0];
    expect(listPayload.data[0]).toEqual({
      id: counterId,
      type: 'PDC',
      code: 'PDC-01',
      name: 'PDC Jakarta',
      is_active: true,
    });
    expect(listPayload.data[0]).not.toHaveProperty('location');
    expect(listPayload.data[0]).not.toHaveProperty('location_id');

    jsonMock.mockClear();
    await getCounterById(checkerWhReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    const detailPayload = jsonMock.mock.calls[0][0];
    expect(detailPayload.data).not.toHaveProperty('location');
    expect(detailPayload.data).not.toHaveProperty('location_id');
  });

  it('GET /api/v1/counters rejects CHECKER @ PDC with 403', async () => {
    const checkerPdcReq = {
      params: { id: '11111111-1111-4111-8111-111111111111' },
      userProfile: {
        id: 'u2',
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

    await getCounters(checkerPdcReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });
});
