import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as boxController from './box.controller';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const BOX_ID_1 = '22222222-2222-4222-8222-222222222221';
const BOX_ID_2 = '22222222-2222-4222-8222-222222222222';
const COUNTER_ID = '33333333-3333-4333-8333-333333333333';
const RETURN_ID = '44444444-4444-4444-8444-444444444444';

const { mockFrom, mockRpc, mockSendToUsers, mockSendToRole } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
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
  sendNotification: vi.fn().mockResolvedValue(undefined),
  sendNotificationToUsers: mockSendToUsers.mockResolvedValue(undefined),
  sendNotificationToRole: mockSendToRole.mockResolvedValue(undefined),
}));

function makeQuery(result: unknown) {
  const q: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    ilike: vi.fn().mockReturnThis(),
    or: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return q;
}

describe('Container Boxes & Returns Module', () => {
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
        counters: [
          {
            id: 'uc-1',
            counter_id: COUNTER_ID,
            is_primary: true,
            counter: { id: COUNTER_ID, type: 'PDC', code: 'PDC1', name: 'PDC 1' },
          },
        ],
      },
      ...overrides,
    } as unknown as AuthRequest;
  }

  it('list returns paginated list of boxes', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'container_boxes') {
        return makeQuery({
          data: [{ id: BOX_ID_1, box_code: 'BOX-001', status: 'AVAILABLE' }],
          count: 1,
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ query: { page: '1', limit: '10' } });
    await boxController.list(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith({
      message: expect.any(String),
      data: [{ id: BOX_ID_1, box_code: 'BOX-001', status: 'AVAILABLE' }],
      pagination: { total: 1, page: 1, limit: 10, total_pages: 1 },
    });
  });

  it('update updates status via fn_admin_update_box_status for WAREHOUSE_STAFF', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'container_boxes') {
        return makeQuery({
          data: {
            id: BOX_ID_1,
            box_code: 'BOX-001',
            status: 'AVAILABLE',
            current_counter_id: null,
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({ error: null });

    const req = makeReq(
      { params: { id: BOX_ID_1 }, body: { status: 'MAINTENANCE', notes: 'Engsel rusak' } },
      'WAREHOUSE_STAFF',
    );
    await boxController.update(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_admin_update_box_status', {
      p_box_id: BOX_ID_1,
      p_new_status: 'MAINTENANCE',
      p_new_counter_id: null,
      p_notes: 'Engsel rusak',
      p_user_id: USER_ID,
    });
  });

  it('update forbids WAREHOUSE_STAFF from renaming box_code (403)', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'container_boxes') {
        return makeQuery({
          data: {
            id: BOX_ID_1,
            box_code: 'BOX-001',
            status: 'AVAILABLE',
            current_counter_id: null,
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq(
      { params: { id: BOX_ID_1 }, body: { box_code: 'BOX-NEW' } },
      'WAREHOUSE_STAFF',
    );
    await boxController.update(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('registerReturnBatch registers batch box returns via RPC without order_id and sends FCM', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'counters') return makeQuery({ data: { location_id: 'loc-1' }, error: null });
      if (table === 'trip_stops') {
        return makeQuery({
          data: [{ trip: { driver_id: 'drv-1', status: 'PLANNED' } }],
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({
      data: [
        { id: RETURN_ID, container_box_id: BOX_ID_1 },
        { id: '44444444-4444-4444-8444-444444444445', container_box_id: BOX_ID_2 },
      ],
      error: null,
    });

    const req = makeReq(
      { body: { counter_id: COUNTER_ID, container_box_ids: [BOX_ID_1, BOX_ID_2] } },
      'PDC_STAFF',
    );
    await boxController.registerReturnBatch(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_register_box_returns_batch', {
      p_counter_id: COUNTER_ID,
      p_box_ids: [BOX_ID_1, BOX_ID_2],
      p_user_id: USER_ID,
    });
    expect(mockSendToUsers).toHaveBeenCalledWith(
      ['drv-1'],
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'BOX_RETURN_REGISTERED', counter_id: COUNTER_ID }),
    );
    expect(mockSendToRole).toHaveBeenCalledWith(
      'WAREHOUSE_STAFF',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'BOX_RETURN_REGISTERED' }),
    );
  });

  it('cancelReturn cancels pending return for scoped PDC_STAFF', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'order_box_returns') {
        return makeQuery({ data: { id: RETURN_ID, counter_id: COUNTER_ID }, error: null });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({
      data: { id: RETURN_ID, cancelled_at: '2026-01-01T00:00:00Z' },
      error: null,
    });

    const req = makeReq({ params: { returnId: RETURN_ID } }, 'PDC_STAFF');
    await boxController.cancelReturn(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_cancel_box_return', {
      p_return_id: RETURN_ID,
      p_user_id: USER_ID,
    });
  });

  it('verifyReturn calls fn_verify_box_return for WAREHOUSE_STAFF', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'order_box_returns') return makeQuery({ data: { id: RETURN_ID }, error: null });
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({
      data: { id: RETURN_ID, returned_at: '2026-01-01T00:00:00Z' },
      error: null,
    });

    const req = makeReq({ params: { returnId: RETURN_ID } }, 'WAREHOUSE_STAFF');
    await boxController.verifyReturn(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_verify_box_return', {
      p_return_id: RETURN_ID,
      p_user_id: USER_ID,
    });
  });

  it('tracking returns 360 tracking timeline and usages', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'container_boxes') {
        return makeQuery({
          data: { id: BOX_ID_1, box_code: 'BOX-001', status: 'AT_PDC' },
          error: null,
        });
      }
      if (table === 'v_box_history') {
        return makeQuery({ data: [{ movement_id: 'm1', to_status: 'AT_PDC' }], error: null });
      }
      if (table === 'v_box_usage_history') {
        return makeQuery({
          data: [{ usage_id: 'u1', order_number: 'ORD/PDC1/20260101/0001' }],
          error: null,
        });
      }
      if (table === 'v_box_return_usage_history') {
        return makeQuery({ data: [], error: null });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { id: BOX_ID_1 } }, 'SUPERVISOR');
    await boxController.tracking(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith({
      message: expect.any(String),
      data: expect.objectContaining({
        box: expect.objectContaining({ box_code: 'BOX-001' }),
        movements: [expect.objectContaining({ movement_id: 'm1' })],
        outbound_usages: [expect.objectContaining({ usage_id: 'u1' })],
        return_usages: [],
      }),
    });
  });

  it('DRIVER is scoped to trip & return boxes on list/getById/listReturns and gets 403 outside scope', async () => {
    const locId = '55555555-5555-4555-8555-555555555555';
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: [
            {
              id: 'trip-1',
              trip_stops: [
                {
                  location_id: locId,
                  trip_stop_orders: [{ order_id: 'ord-1', deleted_at: null }],
                  trip_stop_box_pickups: [],
                  trip_stop_material_returns: [],
                },
              ],
            },
          ],
          error: null,
        });
      }
      if (table === 'counters') {
        return makeQuery({ data: [{ id: COUNTER_ID }], error: null });
      }
      if (table === 'order_box_usages') {
        return makeQuery({ data: [{ container_box_id: BOX_ID_1 }], error: null });
      }
      if (table === 'order_box_returns') {
        return makeQuery({ data: [], count: 0, error: null });
      }
      if (table === 'material_returns') {
        return makeQuery({ data: [], error: null });
      }
      if (table === 'container_boxes') {
        return makeQuery({
          data: { id: BOX_ID_2, box_code: 'BOX-OUTSIDE', status: 'AVAILABLE' },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const outOfScopeReq = makeReq({ params: { id: BOX_ID_2 } }, 'DRIVER');
    await boxController.getById(outOfScopeReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    const listRetReq = makeReq({ query: {} }, 'DRIVER');
    await boxController.listReturns(listRetReq, mockRes as Response, nextMock);
    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: [],
        pagination: expect.objectContaining({ total: 0 }),
      }),
    );
  });

  it('CHECKER @ PDC gets 403 on global history/usageHistory and 403 on tracking outside their PDC', async () => {
    const reqGlobal = makeReq({ query: {} }, 'CHECKER');
    await boxController.history(reqGlobal, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    await boxController.usageHistory(reqGlobal, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    mockFrom.mockImplementation((table: string) => {
      if (table === 'container_boxes') {
        return makeQuery({
          data: { id: BOX_ID_2, box_code: 'BOX-999', current_counter_id: 'other-pdc' },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const reqTrackOutside = makeReq({ params: { id: BOX_ID_2 } }, 'CHECKER');
    await boxController.tracking(reqTrackOutside, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('scopes v_box_history, v_box_usage_history, and tracking views to PDC counter', async () => {
    const OTHER_ORD = '55555555-5555-4555-8555-555555555555';
    const boxQuery = makeQuery({
      data: { id: BOX_ID_1, box_code: 'BOX-001', current_counter_id: COUNTER_ID },
      error: null,
    });
    const historyQuery = makeQuery({ data: [], count: 0, error: null });
    const usageQuery = makeQuery({ data: [], count: 0, error: null });
    const returnQuery = makeQuery({ data: [], error: null });

    mockFrom.mockImplementation((table: string) => {
      if (table === 'container_boxes') return boxQuery;
      if (table === 'v_box_history') return historyQuery;
      if (table === 'v_box_usage_history') return usageQuery;
      if (table === 'v_box_return_usage_history') return returnQuery;
      if (table === 'orders') {
        return makeQuery({ data: { counter_id: 'other-counter' }, error: null });
      }
      return makeQuery({ data: [], error: null });
    });

    const reqTrack = makeReq({ params: { id: BOX_ID_1 } }, 'PDC_STAFF');
    await boxController.tracking(reqTrack, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(historyQuery.or).toHaveBeenCalledWith(
      `from_counter_id.in.(${COUNTER_ID}),to_counter_id.in.(${COUNTER_ID})`,
    );
    expect(usageQuery.in).toHaveBeenCalledWith('destination_counter_id', [COUNTER_ID]);
    expect(returnQuery.in).toHaveBeenCalledWith('source_counter_id', [COUNTER_ID]);

    const reqForeignOrder = makeReq(
      { params: { id: BOX_ID_1 }, query: { order_id: OTHER_ORD } },
      'PDC_STAFF',
    );
    await boxController.history(reqForeignOrder, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });
});
