import { NextFunction, Response } from 'express';
import {
  AuthRequest,
  assertCheckerContext,
  assertCounterAccess,
  resolvePdcCounterScope,
} from '../../middlewares/auth.middleware';
import { assertUuid, parseOrThrow } from '../../utils/validate';
import {
  approveOrderSchema,
  assignBoxToOrderSchema,
  createOrderSchema,
  orderFilterSchema,
  rejectOrderSchema,
  updateOrderSchema,
  upsertBoxContentsSchema,
} from './order.schema';
import * as orderService from './order.service';

async function resolveOrderReadScope(
  req: AuthRequest,
): Promise<orderService.OrderScope | undefined> {
  if (req.userProfile?.role?.code === 'DRIVER') {
    const orderIds = await orderService.getDriverOrderIds(req.userProfile.id);
    return { orderIds };
  }
  return resolvePdcCounterScope(req);
}

export async function list(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = parseOrThrow(orderFilterSchema, req.query);
    const scope = await resolveOrderReadScope(req);
    const result = await orderService.listOrders(filters, scope);
    res.json({
      message: 'Berhasil mengambil daftar order',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const scope = await resolveOrderReadScope(req);
    const data = await orderService.getOrderById(id, scope);
    res.json({ message: 'Berhasil mengambil detail order', data });
  } catch (err) {
    next(err);
  }
}

export async function create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = parseOrThrow(createOrderSchema, req.body);
    await assertCounterAccess(req, payload.counter_id);
    const data = await orderService.createOrder(payload, req.userProfile!.id);
    res.status(201).json({ message: 'Order berhasil dibuat', data });
  } catch (err) {
    next(err);
  }
}

export async function update(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const payload = parseOrThrow(updateOrderSchema, req.body);
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await orderService.updateOrder(id, payload, {
      userId: req.userProfile!.id,
      roleCode: req.userProfile!.role!.code,
      scopedCounterIds,
    });
    res.json({ message: 'Order berhasil diperbarui', data });
  } catch (err) {
    next(err);
  }
}

export async function remove(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    await orderService.deleteOrder(id, scopedCounterIds);
    res.json({ message: 'Order berhasil dihapus', data: null });
  } catch (err) {
    next(err);
  }
}

export async function approve(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const payload = parseOrThrow(approveOrderSchema, req.body);
    const data = await orderService.approveOrder(id, payload, req.userProfile!.id);
    res.json({ message: 'Order berhasil disetujui', data });
  } catch (err) {
    next(err);
  }
}

export async function reject(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const payload = parseOrThrow(rejectOrderSchema, req.body);
    const data = await orderService.rejectOrder(id, payload, req.userProfile!.id);
    res.json({ message: 'Order berhasil ditolak', data });
  } catch (err) {
    next(err);
  }
}

export async function process(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const data = await orderService.processOrder(id, req.userProfile!.id);
    res.json({ message: 'Order mulai diproses (PROCESSING)', data });
  } catch (err) {
    next(err);
  }
}

export async function assignBox(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const payload = parseOrThrow(assignBoxToOrderSchema, req.body);
    const data = await orderService.assignBoxToOrder(id, payload, req.userProfile!.id);
    res.status(201).json({ message: 'Container Box berhasil dialokasikan ke order', data });
  } catch (err) {
    next(err);
  }
}

export async function unassignBox(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const boxUsageId = assertUuid(req.params.boxUsageId, 'Box Usage ID');
    await orderService.unassignBoxFromOrder(id, boxUsageId, req.userProfile!.id);
    res.json({ message: 'Box berhasil dilepas dari order', data: null });
  } catch (err) {
    next(err);
  }
}

export async function upsertBoxContents(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const orderId = assertUuid(req.params.id, 'Order ID');
    const boxUsageId = assertUuid(req.params.boxUsageId, 'Box Usage ID');
    const payload = parseOrThrow(upsertBoxContentsSchema, req.body);
    const data = await orderService.upsertBoxContents(orderId, boxUsageId, payload);
    res.json({ message: 'Isi box berhasil diperbarui', data });
  } catch (err) {
    next(err);
  }
}

export async function packingSummary(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    if (req.userProfile?.role?.code === 'CHECKER') {
      await assertCheckerContext(req, 'WAREHOUSE');
    }
    const data = await orderService.getPackingSummary(id);
    res.json({ message: 'Berhasil mengambil ringkasan packing order', data });
  } catch (err) {
    next(err);
  }
}

export async function verifyPacking(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    await assertCheckerContext(req, 'WAREHOUSE');
    const data = await orderService.verifyOrderPacking(id, req.userProfile!.id);
    res.json({ message: 'Hasil packing order berhasil diverifikasi (READY_TO_SHIP)', data });
  } catch (err) {
    next(err);
  }
}

export async function fulfillment(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await orderService.getOrderFulfillment(id, scopedCounterIds);
    res.json({ message: 'Berhasil mengambil rekap pemenuhan order', data });
  } catch (err) {
    next(err);
  }
}

export async function boxContents(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const scope = await resolveOrderReadScope(req);
    const data = await orderService.getOrderBoxContents(id, scope);
    res.json({ message: 'Berhasil mengambil daftar isi box order', data });
  } catch (err) {
    next(err);
  }
}

export async function createBackorder(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Order ID');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await orderService.createBackorder(id, req.userProfile!.id, scopedCounterIds);
    res.status(201).json({ message: 'Backorder berhasil dibuat', data });
  } catch (err) {
    next(err);
  }
}
