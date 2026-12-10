import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { createLocation, deleteLocation } from './delivery-location.controller';
import { supabase } from '../../config/supabase';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe('Delivery Locations Module', () => {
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

  it('POST /api/delivery-locations should reject missing name with Zod issues', async () => {
    const req = { body: { address: 'Jl Sudirman' } } as unknown as AuthRequest;
    await createLocation(req, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(400);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Validasi gagal', details: expect.any(Array) }),
    );
  });

  it('DELETE /api/delivery-locations/:id should block soft-delete when active orders exist (422)', async () => {
    const locId = '11111111-1111-4111-8111-111111111111';

    (supabase.from as Mock).mockImplementation((table: string) => {
      if (table === 'counters') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockResolvedValue({ data: [{ id: 'c1' }], error: null }),
            }),
          }),
        };
      }
      if (table === 'orders') {
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                not: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({ data: [{ id: 'o1' }], error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const req = { params: { id: locId } } as unknown as AuthRequest;
    await deleteLocation(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 422 }));
  });
});
