import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import {
  getFleetVehicleById,
  updateFleetVehicle,
  deleteFleetVehicle,
} from './fleet-vehicle.controller';
import { supabase } from '../../config/supabase';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

describe('Fleet Vehicles Module', () => {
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

  it('PATCH /api/fleet-vehicles/:id should block deactivating vehicle bound to ONGOING trip (422)', async () => {
    const fleetId = '11111111-1111-4111-8111-111111111111';
    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          in: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue({ data: [{ id: 't1', status: 'ONGOING' }], error: null }),
            }),
          }),
        }),
      }),
    });

    const req = { params: { id: fleetId }, body: { is_active: false } } as unknown as AuthRequest;
    await updateFleetVehicle(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 422 }));
  });

  it('DELETE /api/fleet-vehicles/:id should block deleting vehicle bound to PLANNED trip (422)', async () => {
    const fleetId = '11111111-1111-4111-8111-111111111111';
    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          in: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              limit: vi
                .fn()
                .mockResolvedValue({ data: [{ id: 't1', status: 'PLANNED' }], error: null }),
            }),
          }),
        }),
      }),
    });

    const req = { params: { id: fleetId } } as unknown as AuthRequest;
    await deleteFleetVehicle(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 422 }));
  });

  it('GET /api/v1/fleet-vehicles/:id scopes PDC_STAFF & CHECKER @ PDC by trip location and blocks CHECKER @ WAREHOUSE', async () => {
    const fleetId = '11111111-1111-4111-8111-111111111111';
    const locPdc1 = '22222222-2222-4222-8222-222222222222';

    const whCheckerReq = {
      params: { id: fleetId },
      userProfile: {
        id: 'u-wh',
        role: { code: 'CHECKER', name: 'Checker' },
        counters: [
          {
            id: 'uc1',
            is_primary: true,
            counter: { id: 'wh-1', type: 'WAREHOUSE', code: 'WH', name: 'WH', location_id: 'l0' },
          },
        ],
      },
    } as unknown as AuthRequest;
    await getFleetVehicleById(whCheckerReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    (supabase.from as Mock).mockImplementation((table: string) => {
      if (table === 'fleet_vehicles') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: { id: fleetId, plate_number: 'B 1234 XY', vehicle_type: 'Blind Van' },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'delivery_trips') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                in: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const pdcStaffOutOfScopeReq = {
      params: { id: fleetId },
      userProfile: {
        id: 'u-pdc',
        role: { code: 'PDC_STAFF', name: 'PDC Staff' },
        counters: [
          {
            id: 'uc2',
            is_primary: true,
            counter: {
              id: 'pdc-1',
              type: 'PDC',
              code: 'PDC1',
              name: 'PDC 1',
              location_id: locPdc1,
            },
          },
        ],
      },
    } as unknown as AuthRequest;
    await getFleetVehicleById(pdcStaffOutOfScopeReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    (supabase.from as Mock).mockImplementation((table: string) => {
      if (table === 'fleet_vehicles') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({
                  data: { id: fleetId, plate_number: 'B 1234 XY', vehicle_type: 'Blind Van' },
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'delivery_trips') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              is: vi.fn().mockReturnValue({
                in: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue({ data: [{ id: 'trip-1' }], error: null }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const pdcCheckerInScopeReq = {
      ...pdcStaffOutOfScopeReq,
      userProfile: {
        ...pdcStaffOutOfScopeReq.userProfile,
        role: { code: 'CHECKER', name: 'Checker' },
      },
    } as unknown as AuthRequest;
    await getFleetVehicleById(pdcCheckerInScopeReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ id: fleetId, plate_number: 'B 1234 XY' }),
      }),
    );
  });
});
