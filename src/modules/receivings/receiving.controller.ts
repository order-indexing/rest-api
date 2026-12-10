import { NextFunction, Response } from 'express';
import {
  AuthRequest,
  assertCheckerContext,
  resolvePdcCounterScope,
} from '../../middlewares/auth.middleware';
import { AppError } from '../../middlewares/error.middleware';
import * as orderService from '../orders/order.service';
import { assertUuid, parseOrThrow } from '../../utils/validate';
import { createReceivingSchema } from './receiving.schema';
import * as receivingService from './receiving.service';

export async function create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = parseOrThrow(createReceivingSchema, req.body);
    const orderCtx = await receivingService.getOrderCounterContext(payload.order_id);
    await assertCheckerContext(req, 'PDC', orderCtx.counter_id);
    const data = await receivingService.createReceiving(payload, req.userProfile!.id, orderCtx);
    res.status(201).json({ message: 'Konfirmasi penerimaan barang berhasil dicatat', data });
  } catch (err) {
    next(err);
  }
}

export async function getByOrderId(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const orderId = assertUuid(req.params.id || req.params.orderId, 'Order ID');
    if (req.userProfile?.role?.code === 'DRIVER') {
      const driverOrderIds = await orderService.getDriverOrderIds(req.userProfile.id);
      if (!driverOrderIds.includes(orderId)) {
        throw new AppError(403, 'Akses ditolak: Order ini tidak termasuk dalam trip Anda');
      }
    }
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await receivingService.getReceivingByOrderId(orderId, scopedCounterIds);
    res.json({ message: 'Berhasil mengambil detail penerimaan order', data });
  } catch (err) {
    next(err);
  }
}
