import { NextFunction, Response } from 'express';
import {
  AuthRequest,
  assertCounterAccess,
  resolvePdcCounterScope,
} from '../../middlewares/auth.middleware';
import { assertUuid, parseOrThrow } from '../../utils/validate';
import {
  createMaterialReturnSchema,
  materialReturnFilterSchema,
  resolveMaterialReturnSchema,
} from './material-return.schema';
import * as materialReturnService from './material-return.service';

export async function create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = parseOrThrow(createMaterialReturnSchema, req.body);
    await assertCounterAccess(req, payload.counter_id);
    const data = await materialReturnService.createMaterialReturn(payload, req.userProfile!.id);
    res.status(201).json({ message: 'Material Return berhasil diajukan', data });
  } catch (err) {
    next(err);
  }
}

export async function list(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = parseOrThrow(materialReturnFilterSchema, req.query);
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const result = await materialReturnService.listMaterialReturns(filters, scopedCounterIds);
    res.json({
      message: 'Berhasil mengambil daftar material return',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Material Return ID');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await materialReturnService.getMaterialReturnById(id, scopedCounterIds);
    res.json({ message: 'Berhasil mengambil detail material return', data });
  } catch (err) {
    next(err);
  }
}

export async function confirmReceived(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Material Return ID');
    const data = await materialReturnService.confirmMaterialReturnReceived(id, req.userProfile!.id);
    res.json({ message: 'Penerimaan Material Return di Warehouse berhasil dikonfirmasi', data });
  } catch (err) {
    next(err);
  }
}

export async function resolve(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Material Return ID');
    const payload = parseOrThrow(resolveMaterialReturnSchema, req.body);
    const data = await materialReturnService.resolveMaterialReturn(
      id,
      payload,
      req.userProfile!.id,
    );
    res.json({ message: 'Resolusi Material Return berhasil diputuskan', data });
  } catch (err) {
    next(err);
  }
}
