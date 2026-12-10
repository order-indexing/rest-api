import { NextFunction, Response } from 'express';
import {
  AuthRequest,
  assertCheckerContext,
  assertCounterAccess,
  resolvePdcCounterScope,
} from '../../middlewares/auth.middleware';
import { assertUuid, parseOrThrow } from '../../utils/validate';
import {
  boxFilterSchema,
  boxHistoryFilterSchema,
  boxReturnFilterSchema,
  createBoxSchema,
  pdcReturnableQuerySchema,
  registerBoxReturnsBatchSchema,
  updateBoxSchema,
} from './box.schema';
import * as boxService from './box.service';

async function resolveBoxReadScope(
  req: AuthRequest,
): Promise<{ counterIds?: string[]; boxIds?: string[] }> {
  const roleCode = req.userProfile?.role?.code;
  if (roleCode === 'DRIVER') {
    const ctx = await boxService.getDriverBoxContext(req.userProfile!.id);
    return { boxIds: ctx.boxIds };
  }
  const counterIds = await resolvePdcCounterScope(req);
  return { counterIds };
}

export async function list(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = parseOrThrow(boxFilterSchema, req.query);
    const scope = await resolveBoxReadScope(req);
    const result = await boxService.listBoxes(filters, scope.counterIds, scope.boxIds);
    res.json({
      message: 'Berhasil mengambil daftar container box',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function pdcReturnable(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { counter_id } = parseOrThrow(pdcReturnableQuerySchema, req.query);
    await assertCounterAccess(req, counter_id);
    const data = await boxService.getPdcReturnableBoxes(counter_id);
    res.json({ message: 'Berhasil mengambil daftar box siap retur PDC', data });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Box ID');
    const scope = await resolveBoxReadScope(req);
    const data = await boxService.getBoxById(id, scope.counterIds, scope.boxIds);
    res.json({ message: 'Berhasil mengambil detail container box', data });
  } catch (err) {
    next(err);
  }
}

export async function create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = parseOrThrow(createBoxSchema, req.body);
    const data = await boxService.createBox(payload);
    res.status(201).json({ message: 'Container Box berhasil dibuat', data });
  } catch (err) {
    next(err);
  }
}

export async function update(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Box ID');
    const payload = parseOrThrow(updateBoxSchema, req.body);
    const data = await boxService.updateBox(
      id,
      payload,
      req.userProfile!.id,
      req.userProfile!.role!.code,
    );
    res.json({ message: 'Container Box berhasil diperbarui', data });
  } catch (err) {
    next(err);
  }
}

export async function remove(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Box ID');
    await boxService.deleteBox(id);
    res.json({ message: 'Container Box berhasil dihapus', data: null });
  } catch (err) {
    next(err);
  }
}

export async function registerReturnBatch(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const payload = parseOrThrow(registerBoxReturnsBatchSchema, req.body);
    await assertCounterAccess(req, payload.counter_id);
    const data = await boxService.registerBoxReturnsBatch(payload, req.userProfile!.id);
    res.status(201).json({ message: 'Batch box return berhasil didaftarkan', data });
  } catch (err) {
    next(err);
  }
}

export async function listReturns(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const filters = parseOrThrow(boxReturnFilterSchema, req.query);
    let scopedCounterIds = await resolvePdcCounterScope(req);
    if (req.userProfile?.role?.code === 'DRIVER') {
      scopedCounterIds = (await boxService.getDriverBoxContext(req.userProfile.id)).counterIds;
    }
    const result = await boxService.listBoxReturns(filters, scopedCounterIds);
    res.json({
      message: 'Berhasil mengambil daftar antrean box return',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function cancelReturn(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const returnId = assertUuid(req.params.returnId, 'Return ID');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await boxService.cancelBoxReturn(returnId, req.userProfile!.id, scopedCounterIds);
    res.json({ message: 'Box return berhasil dibatalkan', data });
  } catch (err) {
    next(err);
  }
}

export async function verifyReturn(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const returnId = assertUuid(req.params.returnId, 'Return ID');
    const data = await boxService.verifyBoxReturn(returnId, req.userProfile!.id);
    res.json({ message: 'Kedatangan box return di Warehouse berhasil diverifikasi', data });
  } catch (err) {
    next(err);
  }
}

export async function history(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = parseOrThrow(boxHistoryFilterSchema, req.query);
    const fixedBoxId = req.params.id ? assertUuid(req.params.id, 'Box ID') : undefined;
    if (!fixedBoxId && req.userProfile?.role?.code === 'CHECKER') {
      await assertCheckerContext(req, 'WAREHOUSE');
    }
    const scopedCounterIds = fixedBoxId ? await resolvePdcCounterScope(req) : undefined;
    const result = await boxService.getBoxHistory(filters, fixedBoxId, scopedCounterIds);
    res.json({
      message: 'Berhasil mengambil histori pergerakan box',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function usageHistory(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const filters = parseOrThrow(boxHistoryFilterSchema, req.query);
    const fixedBoxId = req.params.id ? assertUuid(req.params.id, 'Box ID') : undefined;
    if (!fixedBoxId && req.userProfile?.role?.code === 'CHECKER') {
      await assertCheckerContext(req, 'WAREHOUSE');
    }
    const scopedCounterIds = fixedBoxId ? await resolvePdcCounterScope(req) : undefined;
    const result = await boxService.getBoxUsageHistory(filters, fixedBoxId, scopedCounterIds);
    res.json({
      message: 'Berhasil mengambil histori pemakaian box',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function tracking(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const boxId = assertUuid(req.params.id, 'Box ID');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await boxService.getBoxTracking(boxId, scopedCounterIds);
    res.json({ message: 'Berhasil mengambil tracking 360° container box', data });
  } catch (err) {
    next(err);
  }
}

export async function usageContents(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const boxId = assertUuid(req.params.id, 'Box ID');
    const orderId = assertUuid(req.params.orderId, 'Order ID');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await boxService.getBoxUsageContents(boxId, orderId, scopedCounterIds);
    res.json({ message: 'Berhasil mengambil rincian isi box', data });
  } catch (err) {
    next(err);
  }
}
