import { NextFunction, Response } from 'express';
import {
  AuthRequest,
  getUserLocationIds,
  resolvePdcCounterScope,
} from '../../middlewares/auth.middleware';
import { assertUuid, parseOrThrow } from '../../utils/validate';
import {
  assignMaterialReturnsBatchSchema,
  assignOrderToStopSchema,
  createTripSchema,
  pickupBoxReturnsBatchSchema,
  tripFilterSchema,
} from './delivery.schema';
import * as deliveryService from './delivery.service';

async function getActor(req: AuthRequest): Promise<deliveryService.DeliveryActor> {
  const roleCode = req.userProfile!.role!.code;
  const actor: deliveryService.DeliveryActor = {
    userId: req.userProfile!.id,
    roleCode,
  };

  const scopedCounterIds = await resolvePdcCounterScope(req);
  if (scopedCounterIds !== undefined) {
    actor.scopedLocationIds = await getUserLocationIds(req);
    actor.scopedCounterIds = scopedCounterIds;
  }

  return actor;
}

export async function listDrivers(
  _req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const data = await deliveryService.listActiveDrivers();
    res.json({ message: 'Berhasil mengambil daftar driver aktif', data });
  } catch (err) {
    next(err);
  }
}

export async function createTrip(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const payload = parseOrThrow(createTripSchema, req.body);
    const data = await deliveryService.createTrip(payload, req.userProfile!.id);
    res.status(201).json({ message: 'Delivery Trip berhasil dibuat', data });
  } catch (err) {
    next(err);
  }
}

export async function listTrips(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const filters = parseOrThrow(tripFilterSchema, req.query);
    const result = await deliveryService.listTrips(filters, await getActor(req));
    res.json({
      message: 'Berhasil mengambil daftar delivery trip',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function getTripById(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Trip ID');
    const data = await deliveryService.getTripById(id, await getActor(req));
    res.json({ message: 'Berhasil mengambil detail delivery trip', data });
  } catch (err) {
    next(err);
  }
}

export async function startTrip(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Trip ID');
    const data = await deliveryService.startTrip(id, await getActor(req));
    res.json({ message: 'Delivery Trip berhasil dimulai (ONGOING)', data });
  } catch (err) {
    next(err);
  }
}

export async function cancelTrip(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Trip ID');
    const data = await deliveryService.cancelTrip(id, req.userProfile!.id);
    res.json({ message: 'Delivery Trip berhasil dibatalkan', data });
  } catch (err) {
    next(err);
  }
}

export async function assignOrderToStop(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const payload = parseOrThrow(assignOrderToStopSchema, req.body);
    const data = await deliveryService.assignOrderToStop(stopId, payload, req.userProfile!.id);
    res.status(201).json({ message: 'Order berhasil dijadwalkan ke Trip Stop', data });
  } catch (err) {
    next(err);
  }
}

export async function unassignOrderFromStop(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const orderId = assertUuid(req.params.orderId, 'Order ID');
    await deliveryService.unassignOrderFromStop(stopId, orderId, req.userProfile!.id);
    res.json({ message: 'Order berhasil dilepas dari stop', data: null });
  } catch (err) {
    next(err);
  }
}

export async function arriveStop(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const data = await deliveryService.arriveStop(stopId, await getActor(req));
    res.json({ message: 'Kedatangan di Trip Stop berhasil dicatat', data });
  } catch (err) {
    next(err);
  }
}

export async function completeStop(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const data = await deliveryService.completeStop(stopId, await getActor(req));
    res.json({ message: 'Trip Stop berhasil diselesaikan', data });
  } catch (err) {
    next(err);
  }
}

export async function getPendingBoxReturns(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const data = await deliveryService.getPendingBoxReturnsForStop(stopId, await getActor(req));
    res.json({ message: 'Berhasil mengambil daftar box return siap jemput di stop', data });
  } catch (err) {
    next(err);
  }
}

export async function pickupBoxReturnsBatch(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const payload = parseOrThrow(pickupBoxReturnsBatchSchema, req.body);
    const data = await deliveryService.pickupBoxReturnsBatch(stopId, payload, await getActor(req));
    res.status(201).json({ message: 'Pickup batch box return berhasil dicatat', data });
  } catch (err) {
    next(err);
  }
}

export async function getTripBoxPickups(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const tripId = assertUuid(req.params.id, 'Trip ID');
    const data = await deliveryService.getTripBoxPickups(tripId, await getActor(req));
    res.json({ message: 'Berhasil mengambil daftar box pickup dalam trip', data });
  } catch (err) {
    next(err);
  }
}

export async function getPendingMaterialReturns(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const data = await deliveryService.getPendingMaterialReturnsForStop(
      stopId,
      await getActor(req),
    );
    res.json({ message: 'Berhasil mengambil daftar material return siap jemput di stop', data });
  } catch (err) {
    next(err);
  }
}

export async function assignMaterialReturnsToStop(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const stopId = assertUuid(req.params.stopId, 'Stop ID');
    const payload = parseOrThrow(assignMaterialReturnsBatchSchema, req.body);
    const data = await deliveryService.assignMaterialReturnsToStop(
      stopId,
      payload,
      await getActor(req),
    );
    res.status(201).json({ message: 'Material return berhasil ditempelkan ke Trip Stop', data });
  } catch (err) {
    next(err);
  }
}
