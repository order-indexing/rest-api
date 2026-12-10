import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as complaintController from './inventory-complaint.controller';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const INV_DETAIL_ID = '33333333-3333-4333-8333-333333333333';
const COUNTER_ID = '44444444-4444-4444-8444-444444444444';
const COMPLAINT_ID = '55555555-5555-4555-8555-555555555555';
const REP_ORDER_ID = '66666666-6666-4666-8666-666666666666';

const { mockFrom, mockRpc, mockListStorage, mockGetPublicUrl, mockSend, mockSendToRole } =
  vi.hoisted(() => ({
    mockFrom: vi.fn(),
    mockRpc: vi.fn(),
    mockListStorage: vi.fn(),
    mockGetPublicUrl: vi.fn(),
    mockSend: vi.fn(),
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
  sendNotification: mockSend.mockResolvedValue(undefined),
  sendNotificationToUsers: vi.fn().mockResolvedValue(undefined),
  sendNotificationToRole: mockSendToRole.mockResolvedValue(undefined),
}));

function makeQuery(result: unknown) {
  const q: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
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

describe('Inventory Complaints Module', () => {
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
      data: { publicUrl: 'https://cdn.example.com/attachments/cmp1.jpg' },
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

  it('create calls fn_create_inventory_complaint and notifies ONLY SUPERVISOR and WAREHOUSE_STAFF (never CHECKER)', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'orders')
        return makeQuery({ data: { id: ORDER_ID, counter_id: COUNTER_ID }, error: null });
      return makeQuery({ data: [], error: null });
    });

    mockListStorage.mockResolvedValue({
      data: [{ name: 'cmp1.jpg', metadata: { size: 3500 } }],
      error: null,
    });
    mockRpc.mockResolvedValue({
      data: {
        id: COMPLAINT_ID,
        complaint_number: 'CMP/PDC1/20260420/0001',
        counter_id: COUNTER_ID,
        status: 'PENDING',
      },
      error: null,
    });

    const req = makeReq({
      body: {
        order_id: ORDER_ID,
        order_inventory_detail_id: INV_DETAIL_ID,
        quantity_affected: 2,
        reason: 'Botol bocor',
        attachments: [{ path: 'inventory_complaints/cmp1.jpg', file_name: 'cmp1.jpg' }],
      },
    });
    await complaintController.create(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_create_inventory_complaint', {
      p_order_id: ORDER_ID,
      p_detail_id: INV_DETAIL_ID,
      p_user_id: USER_ID,
      p_qty: 2,
      p_reason: 'Botol bocor',
      p_notes: null,
      p_attachments: [
        {
          path: 'inventory_complaints/cmp1.jpg',
          file_url: 'https://cdn.example.com/attachments/cmp1.jpg',
          file_name: 'cmp1.jpg',
        },
      ],
    });
    expect(mockSendToRole).toHaveBeenCalledWith(
      'SUPERVISOR',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'INVENTORY_COMPLAINT_CREATED' }),
    );
    expect(mockSendToRole).toHaveBeenCalledWith(
      'WAREHOUSE_STAFF',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'INVENTORY_COMPLAINT_CREATED' }),
    );
    expect(mockSendToRole).not.toHaveBeenCalledWith(
      'CHECKER',
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.anything(),
    );
  });

  it('resolve calls fn_resolve_inventory_complaint and notifies requester + WH on WILL_REPLACE', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'inventory_complaints') {
        return makeQuery({
          data: { id: COMPLAINT_ID, counter_id: COUNTER_ID, requested_by: 'pdc-user-1' },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    mockRpc.mockResolvedValue({
      data: {
        id: COMPLAINT_ID,
        complaint_number: 'CMP/PDC1/20260420/0001',
        status: 'WILL_REPLACE',
        replacement_order_id: REP_ORDER_ID,
      },
      error: null,
    });

    const req = makeReq(
      {
        params: { id: COMPLAINT_ID },
        body: { status: 'WILL_REPLACE', resolution_notes: 'Kirim ulang pengganti 2 unit' },
      },
      'SUPERVISOR',
    );
    await complaintController.resolve(req, mockRes as Response, nextMock);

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
