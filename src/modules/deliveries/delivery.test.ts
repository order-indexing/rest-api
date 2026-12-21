import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as deliveryController from './delivery.controller';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_DRIVER_ID = '11111111-1111-4111-8111-111111111199';
const VEHICLE_ID = '22222222-2222-4222-8222-222222222222';
const LOC_ID = '33333333-3333-4333-8333-333333333333';
const TRIP_ID = '44444444-4444-4444-8444-444444444444';
const STOP_ID = '55555555-5555-4555-8555-555555555555';
const ORDER_ID = '66666666-6666-4666-8666-666666666666';
const COUNTER_ID = '77777777-7777-4777-8777-777777777777';
const RETURN_ID = '88888888-8888-4888-8888-888888888888';

const { mockFrom, mockRpc, mockSend, mockSendToUsers, mockSendToRole } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockSend: vi.fn(),
  mockSendToUsers: vi.fn(),
  mockSendToRole: vi.fn(),
}));

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: mockFrom,
    rpc: mockRpc,
  },
}));

vi.mock('../notifications/notifications.service', () => ({
  sendNotification: mockSend.mockResolvedValue(undefined),
  sendNotificationToUsers: mockSendToUsers.mockResolvedValue(undefined),
  sendNotificationToRole: mockSendToRole.mockResolvedValue(undefined),
}));

function makeQuery(result: unknown) {
  const q: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return q;
}

describe('Deliveries & Trips Module', () => {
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

  function makeReq(overrides: Partial<AuthRequest>, roleCode = 'WAREHOUSE_STAFF'): AuthRequest {
    return {
      params: {},
      query: {},
      body: {},
      userProfile: {
        id: USER_ID,
        role: { id: 'role-1', code: roleCode, name: roleCode },
      },
      ...overrides,
    } as unknown as AuthRequest;
  }

  it('createTrip allows WAREHOUSE_STAFF and notifies assigned driver', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return makeQuery({
          data: { id: OTHER_DRIVER_ID, is_active: true, role: { code: 'DRIVER' } },
          error: null,
        });
      }
      if (table === 'fleet_vehicles') {
        return makeQuery({ data: { id: VEHICLE_ID, is_active: true }, error: null });
      }
      if (table === 'delivery_trips') {
        return makeQuery({
          data: { id: TRIP_ID, driver_id: OTHER_DRIVER_ID, status: 'PLANNED', trip_stops: [] },
          error: null,
        });
      }
      if (table === 'trip_stops') {
        return makeQuery({ data: [{ id: STOP_ID }], error: null });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq(
      {
        body: {
          driver_id: OTHER_DRIVER_ID,
          fleet_vehicle_id: VEHICLE_ID,
          trip_date: '2026-04-20',
          stops: [{ location_id: LOC_ID, sequence_number: 1 }],
        },
      },
      'WAREHOUSE_STAFF',
    );
    await deliveryController.createTrip(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockSend).toHaveBeenCalledWith(
      OTHER_DRIVER_ID,
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'TRIP_ASSIGNED', trip_id: TRIP_ID }),
    );
  });

  it('getTripById forbids DRIVER from viewing another driver trip (403)', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: { id: TRIP_ID, driver_id: OTHER_DRIVER_ID, status: 'PLANNED', trip_stops: [] },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { id: TRIP_ID } }, 'DRIVER');
    await deliveryController.getTripById(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('startTrip runs fn_start_delivery_trip and notifies PDC_STAFF & CHECKER', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: {
            id: TRIP_ID,
            driver_id: USER_ID,
            status: 'ONGOING',
            trip_stops: [
              {
                id: STOP_ID,
                sequence_number: 1,
                trip_stop_orders: [
                  {
                    id: 'tso-1',
                    deleted_at: null,
                    order: {
                      id: ORDER_ID,
                      order_number: 'ORD/PDC1/20260420/0001',
                      counter_id: COUNTER_ID,
                      status: 'DELIVERY',
                    },
                  },
                ],
                trip_stop_box_pickups: [],
                trip_stop_material_returns: [],
              },
            ],
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({ error: null });

    const req = makeReq({ params: { id: TRIP_ID } }, 'DRIVER');
    await deliveryController.startTrip(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_start_delivery_trip', {
      p_trip_id: TRIP_ID,
      p_user_id: USER_ID,
    });
    expect(mockSendToRole).toHaveBeenCalledWith(
      'PDC_STAFF',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'TRIP_STARTED', counter_id: COUNTER_ID }),
      { counterId: COUNTER_ID },
    );
    expect(mockSendToRole).toHaveBeenCalledWith(
      'CHECKER',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'TRIP_STARTED', counter_id: COUNTER_ID }),
      { counterId: COUNTER_ID },
    );
  });

  it('unassignOrderFromStop calls fn_unassign_order_from_stop RPC', async () => {
    mockRpc.mockResolvedValue({ error: null });

    const req = makeReq({ params: { stopId: STOP_ID, orderId: ORDER_ID } }, 'WAREHOUSE_STAFF');
    await deliveryController.unassignOrderFromStop(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_unassign_order_from_stop', {
      p_stop_id: STOP_ID,
      p_order_id: ORDER_ID,
      p_user_id: USER_ID,
    });
  });

  it('arriveStop and completeStop work for own trip DRIVER', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            started_at: '2026-04-20T07:00:00Z',
            arrived_at: null,
            completed_at: null,
            cancelled_at: null,
            status: 'ONGOING',
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const arriveReq = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.arriveStop(arriveReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();

    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            started_at: '2026-04-20T07:00:00Z',
            arrived_at: '2026-04-20T08:00:00Z',
            completed_at: null,
            cancelled_at: null,
            status: 'ARRIVED',
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const completeReq = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.completeStop(completeReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
  });

  it('pickupBoxReturnsBatch calls fn_pickup_box_returns_batch', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({ data: [{ id: 'pickup-1', is_picked_up: true }], error: null });

    const req = makeReq(
      { params: { stopId: STOP_ID }, body: { order_box_return_ids: [RETURN_ID] } },
      'DRIVER',
    );
    await deliveryController.pickupBoxReturnsBatch(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_pickup_box_returns_batch', {
      p_stop_id: STOP_ID,
      p_return_ids: [RETURN_ID],
      p_user_id: USER_ID,
    });
  });

  it('assignMaterialReturnsToStop calls fn_pickup_material_returns_batch', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({ data: [{ id: 'tsmr-1' }], error: null });

    const req = makeReq(
      { params: { stopId: STOP_ID }, body: { material_return_ids: [RETURN_ID] } },
      'DRIVER',
    );
    await deliveryController.assignMaterialReturnsToStop(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_pickup_material_returns_batch', {
      p_stop_id: STOP_ID,
      p_return_ids: [RETURN_ID],
      p_user_id: USER_ID,
    });
  });

  it('listDrivers returns active DRIVER users', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'users') {
        return makeQuery({
          data: [
            {
              id: OTHER_DRIVER_ID,
              full_name: 'Budi Driver',
              email: 'budi@ordinex.id',
              phone_number: '08123456789',
              role: { code: 'DRIVER' },
            },
          ],
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({}, 'WAREHOUSE_STAFF');
    await deliveryController.listDrivers(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [
          {
            id: OTHER_DRIVER_ID,
            full_name: 'Budi Driver',
            email: 'budi@ordinex.id',
            phone_number: '08123456789',
          },
        ],
      }),
    );
  });

  it('getTripById scopes PDC_STAFF by location and filters stop arrays to assigned counters', async () => {
    const OTHER_LOC_ID = '33333333-3333-4333-8333-333333333399';
    const OTHER_COUNTER_ID = '77777777-7777-4777-8777-777777777799';

    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: {
            id: TRIP_ID,
            driver_id: OTHER_DRIVER_ID,
            status: 'PLANNED',
            trip_stops: [
              {
                id: STOP_ID,
                location_id: OTHER_LOC_ID,
                sequence_number: 1,
                trip_stop_orders: [],
                trip_stop_box_pickups: [],
                trip_stop_material_returns: [],
              },
            ],
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const pdcReq = {
      ...makeReq({ params: { id: TRIP_ID } }, 'PDC_STAFF'),
      userProfile: {
        id: USER_ID,
        role: { id: 'role-pdc', code: 'PDC_STAFF', name: 'PDC Staff' },
        counters: [
          {
            id: 'uc1',
            counter_id: COUNTER_ID,
            is_primary: true,
            counter: {
              id: COUNTER_ID,
              type: 'PDC',
              code: 'PDC1',
              name: 'PDC 1',
              location_id: LOC_ID,
            },
          },
        ],
      },
    } as unknown as AuthRequest;

    await deliveryController.getTripById(pdcReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: {
            id: TRIP_ID,
            driver_id: OTHER_DRIVER_ID,
            status: 'PLANNED',
            trip_stops: [
              {
                id: STOP_ID,
                location_id: LOC_ID,
                sequence_number: 1,
                trip_stop_orders: [
                  { id: 'tso-mine', order: { id: 'o1', counter_id: COUNTER_ID } },
                  { id: 'tso-other', order: { id: 'o2', counter_id: OTHER_COUNTER_ID } },
                ],
                trip_stop_box_pickups: [
                  { id: 'bp-mine', order_box_return: { id: 'r1', counter_id: COUNTER_ID } },
                  { id: 'bp-other', order_box_return: { id: 'r2', counter_id: OTHER_COUNTER_ID } },
                ],
                trip_stop_material_returns: [
                  { id: 'mr-mine', material_return: { id: 'm1', counter_id: COUNTER_ID } },
                  { id: 'mr-other', material_return: { id: 'm2', counter_id: OTHER_COUNTER_ID } },
                ],
              },
            ],
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    await deliveryController.getTripById(pdcReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    const tripData = jsonMock.mock.calls[0][0].data;
    expect(tripData.trip_stops[0].trip_stop_orders).toHaveLength(1);
    expect(tripData.trip_stops[0].trip_stop_orders[0].id).toBe('tso-mine');
    expect(tripData.trip_stops[0].trip_stop_box_pickups).toHaveLength(1);
    expect(tripData.trip_stops[0].trip_stop_material_returns).toHaveLength(1);
  });

  it('pending-box-returns and pending-material-returns block DRIVER for another driver stop (403)', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            location_id: LOC_ID,
            trip: { id: TRIP_ID, driver_id: OTHER_DRIVER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const driverReq = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.getPendingBoxReturns(driverReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    await deliveryController.getPendingMaterialReturns(driverReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('arriveStop rejects PENDING stop (started_at is null) with 400', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            started_at: null,
            arrived_at: null,
            completed_at: null,
            cancelled_at: null,
            status: 'PENDING',
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.arriveStop(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: 'Stop harus berstatus ONGOING terlebih dahulu sebelum ARRIVED',
      }),
    );
  });

  it('arriveStop and completeStop reject CANCELLED stop with 400', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            started_at: null,
            arrived_at: null,
            completed_at: null,
            cancelled_at: '2026-04-20T07:30:00Z',
            status: 'CANCELLED',
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'CANCELLED', deleted_at: null },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const arriveReq = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.arriveStop(arriveReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: 'Trip Stop ini sudah berstatus CANCELLED',
      }),
    );

    (nextMock as Mock).mockClear();
    const completeReq = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.completeStop(completeReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: 'Trip Stop ini sudah berstatus CANCELLED',
      }),
    );
  });

  it('startTrip returns trip_stops with status ONGOING and started_at', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: {
            id: TRIP_ID,
            driver_id: USER_ID,
            status: 'ONGOING',
            trip_stops: [
              {
                id: STOP_ID,
                sequence_number: 1,
                started_at: '2026-04-20T07:00:00Z',
                arrived_at: null,
                completed_at: null,
                cancelled_at: null,
                status: 'ONGOING',
                trip_stop_orders: [],
                trip_stop_box_pickups: [],
                trip_stop_material_returns: [],
              },
              {
                id: '55555555-5555-4555-8555-555555555556',
                sequence_number: 2,
                started_at: '2026-04-20T07:00:00Z',
                arrived_at: null,
                completed_at: null,
                cancelled_at: null,
                status: 'ONGOING',
                trip_stop_orders: [],
                trip_stop_box_pickups: [],
                trip_stop_material_returns: [],
              },
            ],
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({ error: null });

    const req = makeReq({ params: { id: TRIP_ID } }, 'DRIVER');
    await deliveryController.startTrip(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    const tripData = jsonMock.mock.calls[0][0].data;
    expect(tripData.trip_stops).toHaveLength(2);
    expect(tripData.trip_stops[0]).toMatchObject({
      status: 'ONGOING',
      started_at: '2026-04-20T07:00:00Z',
    });
    expect(tripData.trip_stops[1]).toMatchObject({
      status: 'ONGOING',
      started_at: '2026-04-20T07:00:00Z',
    });
  });

  it('cancelTrip returns trip_stops with status CANCELLED and cancelled_at', async () => {
    mockRpc.mockResolvedValue({ error: null });
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: {
            id: TRIP_ID,
            driver_id: OTHER_DRIVER_ID,
            status: 'CANCELLED',
            trip_stops: [
              {
                id: STOP_ID,
                sequence_number: 1,
                started_at: null,
                arrived_at: null,
                completed_at: null,
                cancelled_at: '2026-04-20T07:30:00Z',
                status: 'CANCELLED',
                trip_stop_orders: [],
                trip_stop_box_pickups: [],
                trip_stop_material_returns: [],
              },
            ],
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { id: TRIP_ID } }, 'WAREHOUSE_STAFF');
    await deliveryController.cancelTrip(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_cancel_delivery_trip', {
      p_trip_id: TRIP_ID,
      p_user_id: USER_ID,
    });
    const tripData = jsonMock.mock.calls[0][0].data;
    expect(tripData.status).toBe('CANCELLED');
    expect(tripData.trip_stops[0]).toMatchObject({
      status: 'CANCELLED',
      cancelled_at: '2026-04-20T07:30:00Z',
    });
  });

  it('listTrips and getTripById select driver phone_number for WhatsApp contact CTA', async () => {
    const selectMock = vi.fn().mockReturnThis();
    const q: Record<string, unknown> = {
      select: selectMock,
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({
        data: {
          id: TRIP_ID,
          driver_id: OTHER_DRIVER_ID,
          status: 'ONGOING',
          driver: {
            id: OTHER_DRIVER_ID,
            full_name: 'Driver Test',
            email: 'driver@test.com',
            phone_number: '081540055068',
          },
          trip_stops: [],
        },
        error: null,
      }),
      then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
        Promise.resolve({ data: [], error: null, count: 0 }).then(resolve, reject),
    };
    mockFrom.mockImplementation(() => q);

    await deliveryController.listTrips(
      makeReq({}, 'WAREHOUSE_STAFF'),
      mockRes as Response,
      nextMock,
    );
    expect(nextMock).not.toHaveBeenCalled();
    expect(selectMock.mock.calls[0][0]).toContain(
      'driver:users!delivery_trips_driver_id_fkey(id, full_name, email, phone_number)',
    );

    selectMock.mockClear();
    await deliveryController.getTripById(
      makeReq({ params: { id: TRIP_ID } }, 'WAREHOUSE_STAFF'),
      mockRes as Response,
      nextMock,
    );
    expect(nextMock).not.toHaveBeenCalled();
    expect(selectMock.mock.calls[0][0]).toContain(
      'driver:users!delivery_trips_driver_id_fkey(id, full_name, email, phone_number)',
    );
  });

  it('arriveStop notifies deduplicated PDC_STAFF and CHECKER assigned to active PDC counters at location', async () => {
    const COUNTER_2_ID = '77777777-7777-4777-8777-777777777788';
    const PDC_USER_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
    const CHECKER_USER_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';

    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            trip_id: TRIP_ID,
            location_id: LOC_ID,
            sequence_number: 2,
            started_at: '2026-12-21T07:00:00Z',
            arrived_at: null,
            completed_at: null,
            cancelled_at: null,
            status: 'ONGOING',
            location: { id: LOC_ID, name: 'Mall Taman Anggrek' },
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      if (table === 'counters') {
        return makeQuery({
          data: [{ id: COUNTER_ID }, { id: COUNTER_2_ID }],
          error: null,
        });
      }
      if (table === 'user_counters') {
        return makeQuery({
          data: [{ user_id: PDC_USER_1 }, { user_id: PDC_USER_1 }, { user_id: CHECKER_USER_1 }],
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.arriveStop(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockSendToUsers).toHaveBeenCalledTimes(1);
    expect(mockSendToUsers).toHaveBeenCalledWith(
      [PDC_USER_1, CHECKER_USER_1],
      expect.any(String),
      expect.stringContaining('Mall Taman Anggrek'),
      {
        type: 'DRIVER_ARRIVED',
        trip_id: TRIP_ID,
        stop_id: STOP_ID,
        location_id: LOC_ID,
        location_name: 'Mall Taman Anggrek',
        sequence_number: '2',
      },
    );
  });

  it('arriveStop still succeeds when DRIVER_ARRIVED FCM dispatch throws', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockSendToUsers.mockRejectedValueOnce(new Error('FCM down'));

    mockFrom.mockImplementation((table: string) => {
      if (table === 'trip_stops') {
        return makeQuery({
          data: {
            id: STOP_ID,
            trip_id: TRIP_ID,
            location_id: LOC_ID,
            sequence_number: 1,
            started_at: '2026-12-21T07:00:00Z',
            arrived_at: null,
            completed_at: null,
            cancelled_at: null,
            status: 'ONGOING',
            location: { id: LOC_ID, name: 'PDC Bekasi' },
            trip: { id: TRIP_ID, driver_id: USER_ID, status: 'ONGOING', deleted_at: null },
          },
          error: null,
        });
      }
      if (table === 'counters') {
        return makeQuery({ data: [{ id: COUNTER_ID }], error: null });
      }
      if (table === 'user_counters') {
        return makeQuery({ data: [{ user_id: 'user-pdc-1' }], error: null });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { stopId: STOP_ID } }, 'DRIVER');
    await deliveryController.arriveStop(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Kedatangan di Trip Stop berhasil dicatat' }),
    );
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
