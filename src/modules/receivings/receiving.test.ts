import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as receivingController from './receiving.controller';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COUNTER_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_COUNTER_ID = '22222222-2222-4222-8222-222222222288';
const ORDER_ID = '33333333-3333-4333-8333-333333333333';
const FILM_DETAIL_ID = '44444444-4444-4444-8444-444444444444';
const RECEIVING_ID = '55555555-5555-4555-8555-555555555555';

const { mockFrom, mockRpc, mockListStorage, mockGetPublicUrl, mockSendToRole } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockListStorage: vi.fn(),
  mockGetPublicUrl: vi.fn(),
  mockSendToRole: vi.fn(),
}));

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: mockFrom,
    rpc: mockRpc,
    storage: {
      from: vi.fn(() => ({
        list: mockListStorage,
        remove: vi.fn(),
        getPublicUrl: mockGetPublicUrl,
      })),
    },
  },
}));

vi.mock('../notifications/notifications.service', () => ({
  sendNotification: vi.fn().mockResolvedValue(undefined),
  sendNotificationToUsers: vi.fn().mockResolvedValue(undefined),
  sendNotificationToRole: mockSendToRole.mockResolvedValue(undefined),
}));

function makeQuery(result: unknown) {
  const q: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return q;
}

describe('Receivings Module', () => {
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
    mockGetPublicUrl.mockReturnValue({
      data: { publicUrl: 'https://cdn.example.com/attachments/rec1.jpg' },
    });
  });

  function makeReq(
    overrides: Partial<AuthRequest>,
    roleCode = 'CHECKER',
    counterType: 'PDC' | 'WAREHOUSE' = 'PDC',
    cid = COUNTER_ID,
  ): AuthRequest {
    return {
      params: {},
      query: {},
      body: {},
      userProfile: {
        id: USER_ID,
        role: { id: 'role-1', code: roleCode, name: roleCode },
        counters: [
          {
            id: 'uc-1',
            counter_id: cid,
            is_primary: true,
            counter: { id: cid, type: counterType, code: 'PDC1', name: 'PDC 1' },
          },
        ],
      },
      ...overrides,
    } as unknown as AuthRequest;
  }

  it('create rejects CHECKER assigned to wrong PDC (403)', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'orders') {
        return makeQuery({
          data: { id: ORDER_ID, order_number: 'ORD/PDC1/20260420/0001', counter_id: COUNTER_ID },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq(
      {
        body: {
          order_id: ORDER_ID,
          film_details: [{ order_film_detail_id: FILM_DETAIL_ID, quantity_received: 2 }],
        },
      },
      'CHECKER',
      'PDC',
      OTHER_COUNTER_ID,
    );
    await receivingController.create(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('create verifies storage attachments, calls fn_create_receiving, and notifies WH Checker on PARTIAL_DELIVERED', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'orders') {
        return makeQuery({
          data: { id: ORDER_ID, order_number: 'ORD/PDC1/20260420/0001', counter_id: COUNTER_ID },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    mockListStorage.mockResolvedValue({
      data: [{ name: 'rec1.jpg', metadata: { size: 5000 } }],
      error: null,
    });
    mockRpc.mockResolvedValue({
      data: { receiving_id: RECEIVING_ID, order_id: ORDER_ID, status: 'PARTIAL_DELIVERED' },
      error: null,
    });

    const req = makeReq({
      body: {
        order_id: ORDER_ID,
        notes: 'Kurang 1 pcs',
        film_details: [{ order_film_detail_id: FILM_DETAIL_ID, quantity_received: 1 }],
        attachments: [{ path: 'order_receivings/rec1.jpg', file_name: 'rec1.jpg' }],
      },
    });
    await receivingController.create(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_create_receiving', {
      p_order_id: ORDER_ID,
      p_user_id: USER_ID,
      p_notes: 'Kurang 1 pcs',
      p_film_details: [{ order_film_detail_id: FILM_DETAIL_ID, quantity_received: 1 }],
      p_attachments: [
        {
          path: 'order_receivings/rec1.jpg',
          file_url: 'https://cdn.example.com/attachments/rec1.jpg',
          file_name: 'rec1.jpg',
        },
      ],
    });
    expect(mockSendToRole).toHaveBeenCalledWith(
      'CHECKER',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ status: 'PARTIAL_DELIVERED' }),
      { counterType: 'WAREHOUSE' },
    );
  });

  it('getByOrderId enforces counter scoping for PDC_STAFF (403)', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'order_receivings') {
        return makeQuery({
          data: {
            id: RECEIVING_ID,
            order_id: ORDER_ID,
            status: 'DELIVERED',
            order: { id: ORDER_ID, order_number: 'ORD/1', counter_id: OTHER_COUNTER_ID },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { orderId: ORDER_ID } }, 'PDC_STAFF', 'PDC', COUNTER_ID);
    await receivingController.getByOrderId(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('getByOrderId accepts req.params.id (/orders/:id/receiving) and blocks DRIVER outside trip (403)', async () => {
    const OTHER_ORDER_ID = '33333333-3333-4333-8333-333333333399';
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: [
            { id: 'trip-1', trip_stops: [{ trip_stop_orders: [{ order_id: OTHER_ORDER_ID }] }] },
          ],
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const driverOutsideReq = makeReq({ params: { id: ORDER_ID } }, 'DRIVER', 'WAREHOUSE');
    await receivingController.getByOrderId(driverOutsideReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: [{ id: 'trip-1', trip_stops: [{ trip_stop_orders: [{ order_id: ORDER_ID }] }] }],
          error: null,
        });
      }
      if (table === 'order_receivings') {
        return makeQuery({
          data: {
            id: RECEIVING_ID,
            order_id: ORDER_ID,
            status: 'DELIVERED',
            order: { id: ORDER_ID, order_number: 'ORD/1', counter_id: COUNTER_ID },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    await receivingController.getByOrderId(driverOutsideReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ id: RECEIVING_ID, order_id: ORDER_ID }),
      }),
    );
  });

  it('getByOrderId selects receiver relation with role:roles(code)', async () => {
    const selectMock = vi.fn().mockReturnThis();
    mockFrom.mockImplementation((table: string) => {
      if (table === 'order_receivings') {
        return {
          ...makeQuery({
            data: {
              id: RECEIVING_ID,
              order_id: ORDER_ID,
              status: 'DELIVERED',
              order: { id: ORDER_ID, order_number: 'ORD/1', counter_id: COUNTER_ID },
            },
            error: null,
          }),
          select: selectMock,
        };
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { id: ORDER_ID } }, 'SUPERVISOR', 'WAREHOUSE');
    await receivingController.getByOrderId(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(selectMock.mock.calls[0][0]).toContain(
      'receiver:users!order_receivings_receiver_id_fkey(id, full_name, email, role:roles(code))',
    );
  });
});
