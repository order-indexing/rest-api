import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as materialReturnController from './material-return.controller';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COUNTER_ID = '22222222-2222-4222-8222-222222222222';
const RETURN_ID = '33333333-3333-4333-8333-333333333333';
const FILM_DETAIL_ID = '44444444-4444-4444-8444-444444444444';
const BOX_ID = '55555555-5555-4555-8555-555555555555';
const MR_DETAIL_ID = '66666666-6666-4666-8666-666666666666';
const REP_ORDER_ID = '77777777-7777-4777-8777-777777777777';

const {
  mockFrom,
  mockRpc,
  mockListStorage,
  mockGetPublicUrl,
  mockSend,
  mockSendToRole,
  mockSendToUsers,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockListStorage: vi.fn(),
  mockGetPublicUrl: vi.fn(),
  mockSend: vi.fn(),
  mockSendToRole: vi.fn(),
  mockSendToUsers: vi.fn(),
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
  sendNotification: mockSend.mockResolvedValue(undefined),
  sendNotificationToUsers: mockSendToUsers.mockResolvedValue(undefined),
  sendNotificationToRole: mockSendToRole.mockResolvedValue(undefined),
}));

function makeQuery(result: unknown) {
  const q: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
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

describe('Material Returns Module', () => {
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
      data: { publicUrl: 'https://cdn.example.com/attachments/mr1.jpg' },
    });
  });

  function makeReq(overrides: Partial<AuthRequest>, roleCode = 'PDC_STAFF'): AuthRequest {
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

  it('create rejects missing attachments (400)', async () => {
    const req = makeReq({
      body: {
        counter_id: COUNTER_ID,
        details: [{ order_film_detail_id: FILM_DETAIL_ID, quantity: 1, reason: 'DAMAGED' }],
        attachments: [],
      },
    });
    await materialReturnController.create(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it('create verifies photo, calls fn_create_material_return with optional boxes, and notifies Supervisor/WH/Driver', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'counters') return makeQuery({ data: { location_id: 'loc-1' }, error: null });
      if (table === 'trip_stops') {
        return makeQuery({
          data: [{ trip: { driver_id: 'drv-1', status: 'ONGOING' } }],
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    mockListStorage.mockResolvedValue({
      data: [{ name: 'mr1.jpg', metadata: { size: 4000 } }],
      error: null,
    });
    mockRpc.mockResolvedValue({
      data: { id: RETURN_ID, return_number: 'RET/PDC1/20260420/0001', status: 'PENDING' },
      error: null,
    });

    const req = makeReq({
      body: {
        counter_id: COUNTER_ID,
        details: [{ order_film_detail_id: FILM_DETAIL_ID, quantity: 1, reason: 'DAMAGED' }],
        container_box_ids: [BOX_ID],
        attachments: [{ path: 'material_returns/mr1.jpg', file_name: 'mr1.jpg' }],
      },
    });
    await materialReturnController.create(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_create_material_return', {
      p_counter_id: COUNTER_ID,
      p_user_id: USER_ID,
      p_notes: null,
      p_details: [{ order_film_detail_id: FILM_DETAIL_ID, quantity: 1, reason: 'DAMAGED' }],
      p_box_ids: [BOX_ID],
      p_attachments: [
        {
          path: 'material_returns/mr1.jpg',
          file_url: 'https://cdn.example.com/attachments/mr1.jpg',
          file_name: 'mr1.jpg',
        },
      ],
    });
    expect(mockSendToRole).toHaveBeenCalledWith(
      'SUPERVISOR',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'MATERIAL_RETURN_CREATED' }),
    );
    expect(mockSendToUsers).toHaveBeenCalledWith(
      ['drv-1'],
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'MATERIAL_RETURN_CREATED' }),
    );
  });

  it('confirmReceived calls RPC and notifies SUPERVISOR & WH CHECKER', async () => {
    mockRpc.mockResolvedValue({
      data: {
        id: RETURN_ID,
        return_number: 'RET/PDC1/20260420/0001',
        status: 'RECEIVED_AT_WAREHOUSE',
      },
      error: null,
    });

    const req = makeReq({ params: { id: RETURN_ID } }, 'WAREHOUSE_STAFF');
    await materialReturnController.confirmReceived(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockSendToRole).toHaveBeenCalledWith(
      'CHECKER',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'MATERIAL_RETURN_RECEIVED' }),
      { counterType: 'WAREHOUSE' },
    );
  });

  it('resolve calls fn_resolve_material_return and notifies requester + WAREHOUSE_STAFF when WILL_REPLACE', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'material_returns') {
        return makeQuery({
          data: {
            id: RETURN_ID,
            return_number: 'RET/PDC1/20260420/0001',
            counter_id: COUNTER_ID,
            requested_by: 'pdc-user-1',
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({
      data: { material_return_id: RETURN_ID, replacement_order_id: REP_ORDER_ID },
      error: null,
    });

    const req = makeReq(
      {
        params: { id: RETURN_ID },
        body: {
          decisions: [
            { material_return_detail_id: MR_DETAIL_ID, resolution_status: 'WILL_REPLACE' },
          ],
        },
      },
      'SUPERVISOR',
    );
    await materialReturnController.resolve(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockSend).toHaveBeenCalledWith(
      'pdc-user-1',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({
        resolution_status: 'WILL_REPLACE',
        replacement_order_id: REP_ORDER_ID,
      }),
    );
    expect(mockSendToRole).toHaveBeenCalledWith(
      'WAREHOUSE_STAFF',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ replacement_order_id: REP_ORDER_ID }),
    );
  });
});
