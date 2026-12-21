import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as orderController from './order.controller';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COUNTER_ID = '22222222-2222-4222-8222-222222222222';
const WH_COUNTER_ID = '22222222-2222-4222-8222-222222222299';
const PKG_ID = '33333333-3333-4333-8333-333333333333';
const ORDER_ID = '44444444-4444-4444-8444-444444444444';
const DETAIL_ID = '55555555-5555-4555-8555-555555555555';
const BOX_ID = '66666666-6666-4666-8666-666666666666';
const USAGE_ID = '77777777-7777-4777-8777-777777777777';

const { mockFrom, mockRpc, mockSend, mockSendToRole } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockSend: vi.fn(),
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
  sendNotificationToUsers: vi.fn().mockResolvedValue(undefined),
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
    gte: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    ilike: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    maybeSingle: vi.fn().mockResolvedValue(result),
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return q;
}

describe('Orders & Packing Module', () => {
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

  function makeReq(
    overrides: Partial<AuthRequest>,
    roleCode = 'PDC_STAFF',
    counterType: 'PDC' | 'WAREHOUSE' = 'PDC',
  ): AuthRequest {
    const cid = counterType === 'WAREHOUSE' ? WH_COUNTER_ID : COUNTER_ID;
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
            counter: { id: cid, type: counterType, code: 'C1', name: 'Counter 1' },
          },
        ],
      },
      ...overrides,
    } as unknown as AuthRequest;
  }

  it('create rejects empty film_requests with 400 AppError (Zod v4)', async () => {
    const req = makeReq({ body: { counter_id: COUNTER_ID, film_requests: [] } });
    await orderController.create(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it('create creates REGULAR order via fn_next_document_number and notifies SUPERVISOR', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'counters') {
        return makeQuery({ data: { id: COUNTER_ID, code: 'PDC1', type: 'PDC' }, error: null });
      }
      if (table === 'packages') {
        return makeQuery({
          data: [
            {
              id: PKG_ID,
              counter_id: COUNTER_ID,
              is_active: true,
              package_positions: [
                {
                  id: 'pos-1',
                  film_product_id: 'fp-1',
                  quantity_per_unit: 2,
                  is_active: true,
                  deleted_at: null,
                },
              ],
            },
          ],
          error: null,
        });
      }
      if (table === 'orders') {
        return makeQuery({
          data: {
            id: ORDER_ID,
            order_number: 'ORD/PDC1/202612/0001',
            counter_id: COUNTER_ID,
            status: 'PENDING',
          },
          error: null,
        });
      }
      if (table === 'order_film_requests') {
        return makeQuery({ data: { id: 'req-1' }, error: null });
      }
      if (table === 'order_film_details') {
        return makeQuery({ data: [{ id: DETAIL_ID }], error: null });
      }
      return makeQuery({ data: [], error: null });
    });
    mockRpc.mockResolvedValue({ data: 'ORD/PDC1/202612/0001', error: null });

    const req = makeReq({
      body: {
        counter_id: COUNTER_ID,
        film_requests: [{ package_id: PKG_ID, unit_quantity: 1 }],
      },
    });
    await orderController.create(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_next_document_number', {
      p_doc_type: 'ORD',
      p_counter_id: COUNTER_ID,
      p_counter_code: 'PDC1',
    });
    expect(mockSendToRole).toHaveBeenCalledWith(
      'SUPERVISOR',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'ORDER_CREATED', order_id: ORDER_ID }),
    );
  });

  it('approve calls fn_approve_order with adjustments and notifies requester & WAREHOUSE_STAFF', async () => {
    mockRpc.mockResolvedValue({
      data: {
        id: ORDER_ID,
        order_number: 'ORD/PDC1/202612/0001',
        requester_id: 'req-user-1',
        status: 'APPROVED',
        qty_adjusted: true,
      },
      error: null,
    });

    const req = makeReq(
      {
        params: { id: ORDER_ID },
        body: {
          film_adjustments: [
            {
              order_film_detail_id: DETAIL_ID,
              total_quantity: 1,
              adjustment_notes: 'Stok hanya tersedia 1 roll',
            },
          ],
        },
      },
      'SUPERVISOR',
      'WAREHOUSE',
    );
    await orderController.approve(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_approve_order', {
      p_order_id: ORDER_ID,
      p_user_id: USER_ID,
      p_notes: null,
      p_film_adjustments: [
        {
          order_film_detail_id: DETAIL_ID,
          total_quantity: 1,
          adjustment_notes: 'Stok hanya tersedia 1 roll',
        },
      ],
      p_inventory_adjustments: [],
    });
    expect(mockSend).toHaveBeenCalledWith(
      'req-user-1',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'ORDER_APPROVED', qty_adjusted: 'true' }),
    );
    expect(mockSendToRole).toHaveBeenCalledWith(
      'WAREHOUSE_STAFF',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'ORDER_APPROVED' }),
    );
  });

  it('verifyPacking requires CHECKER @ WAREHOUSE and calls fn_verify_order_packing', async () => {
    const pdcCheckerReq = makeReq({ params: { id: ORDER_ID } }, 'CHECKER', 'PDC');
    await orderController.verifyPacking(pdcCheckerReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    (nextMock as Mock).mockClear();
    mockRpc.mockResolvedValue({
      data: { id: ORDER_ID, order_number: 'ORD/PDC1/202612/0001', status: 'READY_TO_SHIP' },
      error: null,
    });

    const whCheckerReq = makeReq({ params: { id: ORDER_ID } }, 'CHECKER', 'WAREHOUSE');
    await orderController.verifyPacking(whCheckerReq, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRpc).toHaveBeenCalledWith('fn_verify_order_packing', {
      p_order_id: ORDER_ID,
      p_user_id: USER_ID,
    });
    expect(mockSendToRole).toHaveBeenCalledWith(
      'WAREHOUSE_STAFF',
      expect.any(String),
      expect.any(String),
      expect.objectContaining({ type: 'ORDER_READY_TO_SHIP' }),
    );
  });

  it('assignBox and unassignBox call box allocation RPCs', async () => {
    mockRpc.mockResolvedValue({ data: { id: USAGE_ID }, error: null });

    const assignReq = makeReq(
      { params: { id: ORDER_ID }, body: { container_box_id: BOX_ID } },
      'WAREHOUSE_STAFF',
      'WAREHOUSE',
    );
    await orderController.assignBox(assignReq, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(mockRpc).toHaveBeenCalledWith('fn_assign_box_to_order', {
      p_order_id: ORDER_ID,
      p_box_id: BOX_ID,
      p_user_id: USER_ID,
    });

    const unassignReq = makeReq(
      { params: { id: ORDER_ID, boxUsageId: USAGE_ID } },
      'WAREHOUSE_STAFF',
      'WAREHOUSE',
    );
    await orderController.unassignBox(unassignReq, mockRes as Response, nextMock);
    expect(mockRpc).toHaveBeenCalledWith('fn_unassign_box_from_order', {
      p_order_id: ORDER_ID,
      p_box_usage_id: USAGE_ID,
      p_user_id: USER_ID,
    });
  });

  it('createBackorder prevents duplicate backorder with 409 AppError', async () => {
    let ordersCall = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'orders') {
        ordersCall += 1;
        if (ordersCall === 1) {
          return makeQuery({
            data: { id: ORDER_ID, counter_id: COUNTER_ID, status: 'PARTIAL_DELIVERED' },
            error: null,
          });
        }
        return makeQuery({ data: { id: 'existing-bo-1' }, error: null });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { id: ORDER_ID } }, 'PDC_STAFF');
    await orderController.createBackorder(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 409 }));
  });

  it('upsertBoxContents validates usage belongs to :id (404 on mismatch)', async () => {
    const OTHER_ORDER_ID = '44444444-4444-4444-8444-444444444499';
    mockFrom.mockImplementation((table: string) => {
      if (table === 'order_box_usages') {
        return makeQuery({
          data: {
            id: USAGE_ID,
            order_id: OTHER_ORDER_ID,
            order: { id: OTHER_ORDER_ID, order_number: 'ORD/2', status: 'PROCESSING' },
          },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq(
      {
        params: { id: ORDER_ID, boxUsageId: USAGE_ID },
        body: { items: [{ order_film_detail_id: DETAIL_ID, quantity: 1 }] },
      },
      'WAREHOUSE_STAFF',
      'WAREHOUSE',
    );
    await orderController.upsertBoxContents(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
  });

  it('getById rejects DRIVER for order not assigned to any of their trips (403)', async () => {
    const OTHER_ORDER_ID = '44444444-4444-4444-8444-444444444499';
    mockFrom.mockImplementation((table: string) => {
      if (table === 'delivery_trips') {
        return makeQuery({
          data: [
            { id: 'trip-1', trip_stops: [{ trip_stop_orders: [{ order_id: OTHER_ORDER_ID }] }] },
          ],
          error: null,
        });
      }
      if (table === 'orders') {
        return makeQuery({
          data: { id: ORDER_ID, counter_id: COUNTER_ID, status: 'DELIVERY' },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { id: ORDER_ID } }, 'DRIVER', 'WAREHOUSE');
    await orderController.getById(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('getById selects audit actor relations with role:roles(code)', async () => {
    const selectMock = vi.fn().mockReturnThis();
    mockFrom.mockImplementation((table: string) => {
      if (table === 'orders') {
        return {
          ...makeQuery({
            data: { id: ORDER_ID, counter_id: COUNTER_ID, status: 'APPROVED' },
            error: null,
          }),
          select: selectMock,
        };
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq({ params: { id: ORDER_ID } }, 'SUPERVISOR', 'WAREHOUSE');
    await orderController.getById(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    const selectClause = selectMock.mock.calls[0][0] as string;
    expect(selectClause).toContain(
      'requester:users!orders_requester_id_fkey(id, full_name, email, role:roles(code))',
    );
    expect(selectClause).toContain(
      'approver:users!orders_approved_by_fkey(id, full_name, email, role:roles(code))',
    );
    expect(selectClause).toContain(
      'processor:users!orders_processed_by_fkey(id, full_name, email, role:roles(code))',
    );
    expect(selectClause).toContain(
      'verifier:users!orders_verified_by_fkey(id, full_name, email, role:roles(code))',
    );
    expect(selectClause).toContain(
      'rejecter:users!orders_rejected_by_fkey(id, full_name, email, role:roles(code))',
    );
  });

  it('update allows PDC_STAFF, WAREHOUSE_STAFF, and SUPERVISOR to edit inventory_items on APPROVED/PROCESSING orders and notifies WAREHOUSE_STAFF & SUPERVISOR', async () => {
    const INV_ITEM_ID = '88888888-8888-4888-8888-888888888888';
    const roles: Array<{ role: string; status: string; counterType: 'PDC' | 'WAREHOUSE' }> = [
      { role: 'PDC_STAFF', status: 'APPROVED', counterType: 'PDC' },
      { role: 'WAREHOUSE_STAFF', status: 'PROCESSING', counterType: 'WAREHOUSE' },
      { role: 'SUPERVISOR', status: 'APPROVED', counterType: 'WAREHOUSE' },
    ];

    for (const tc of roles) {
      vi.clearAllMocks();
      mockFrom.mockImplementation((table: string) => {
        if (table === 'orders') {
          return makeQuery({
            data: {
              id: ORDER_ID,
              order_number: 'ORD/PDC1/202612/0001',
              counter_id: COUNTER_ID,
              status: tc.status,
            },
            error: null,
          });
        }
        return makeQuery({ data: [], error: null });
      });
      mockRpc.mockResolvedValue({ data: { id: ORDER_ID, status: tc.status }, error: null });

      const req = makeReq(
        {
          params: { id: ORDER_ID },
          body: { inventory_items: [{ inventory_item_id: INV_ITEM_ID, quantity: 3 }] },
        },
        tc.role,
        tc.counterType,
      );
      await orderController.update(req, mockRes as Response, nextMock);

      expect(nextMock).not.toHaveBeenCalled();
      expect(mockRpc).toHaveBeenCalledWith('fn_update_order_inventory_items', {
        p_order_id: ORDER_ID,
        p_user_id: USER_ID,
        p_inventory_items: [{ inventory_item_id: INV_ITEM_ID, quantity: 3 }],
      });
      expect(mockSendToRole).toHaveBeenCalledWith(
        'WAREHOUSE_STAFF',
        expect.any(String),
        expect.any(String),
        expect.objectContaining({
          type: 'ORDER_INVENTORY_UPDATED',
          order_id: ORDER_ID,
          order_number: 'ORD/PDC1/202612/0001',
          counter_id: COUNTER_ID,
          status: tc.status,
        }),
      );
      expect(mockSendToRole).toHaveBeenCalledWith(
        'SUPERVISOR',
        expect.any(String),
        expect.any(String),
        expect.objectContaining({
          type: 'ORDER_INVENTORY_UPDATED',
          order_id: ORDER_ID,
          status: tc.status,
        }),
      );
    }
  });

  it('update rejects film_requests or notes when order is APPROVED or PROCESSING (400)', async () => {
    for (const status of ['APPROVED', 'PROCESSING']) {
      for (const body of [
        { film_requests: [{ package_id: PKG_ID, unit_quantity: 1 }] },
        { notes: 'ubah catatan' },
      ]) {
        vi.clearAllMocks();
        mockFrom.mockImplementation((table: string) => {
          if (table === 'orders') {
            return makeQuery({
              data: { id: ORDER_ID, counter_id: COUNTER_ID, status },
              error: null,
            });
          }
          return makeQuery({ data: [], error: null });
        });

        const req = makeReq({ params: { id: ORDER_ID }, body }, 'PDC_STAFF', 'PDC');
        await orderController.update(req, mockRes as Response, nextMock);
        expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
      }
    }
  });

  it('update rejects WAREHOUSE_STAFF and SUPERVISOR editing PENDING order (403)', async () => {
    for (const role of ['WAREHOUSE_STAFF', 'SUPERVISOR']) {
      vi.clearAllMocks();
      mockFrom.mockImplementation((table: string) => {
        if (table === 'orders') {
          return makeQuery({
            data: { id: ORDER_ID, counter_id: COUNTER_ID, status: 'PENDING' },
            error: null,
          });
        }
        return makeQuery({ data: [], error: null });
      });

      const req = makeReq(
        { params: { id: ORDER_ID }, body: { notes: 'edit pending' } },
        role,
        'WAREHOUSE',
      );
      await orderController.update(req, mockRes as Response, nextMock);
      expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    }
  });

  it('update rejects editing order in READY_TO_SHIP (400)', async () => {
    const INV_ITEM_ID = '88888888-8888-4888-8888-888888888888';
    mockFrom.mockImplementation((table: string) => {
      if (table === 'orders') {
        return makeQuery({
          data: { id: ORDER_ID, counter_id: COUNTER_ID, status: 'READY_TO_SHIP' },
          error: null,
        });
      }
      return makeQuery({ data: [], error: null });
    });

    const req = makeReq(
      {
        params: { id: ORDER_ID },
        body: { inventory_items: [{ inventory_item_id: INV_ITEM_ID, quantity: 2 }] },
      },
      'WAREHOUSE_STAFF',
      'WAREHOUSE',
    );
    await orderController.update(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it('update rejects duplicate inventory_item_id (400)', async () => {
    const INV_ITEM_ID = '88888888-8888-4888-8888-888888888888';
    const req = makeReq(
      {
        params: { id: ORDER_ID },
        body: {
          inventory_items: [
            { inventory_item_id: INV_ITEM_ID, quantity: 1 },
            { inventory_item_id: INV_ITEM_ID, quantity: 2 },
          ],
        },
      },
      'PDC_STAFF',
      'PDC',
    );
    await orderController.update(req, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
