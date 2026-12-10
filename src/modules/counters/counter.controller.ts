import { Response, NextFunction } from 'express';
import { AuthRequest, assertCheckerContext } from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as counterService from './counter.service';
import { createCounterSchema, updateCounterSchema } from './counter.schema';

function omitLocationFields<T extends Record<string, unknown>>(item: T) {
  const rest = { ...item };
  delete rest.location;
  delete rest.location_id;
  return rest;
}

export const getCounters = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const isChecker = req.userProfile?.role?.code === 'CHECKER';
    if (isChecker) {
      await assertCheckerContext(req, 'WAREHOUSE');
    }
    const raw = await counterService.getCounters();
    const data = isChecker
      ? raw.map((c) => omitLocationFields(c as unknown as Record<string, unknown>))
      : raw;
    return res.json({ message: 'Berhasil mengambil daftar counter', data });
  } catch (error) {
    return next(error);
  }
};

export const getCounterById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const isChecker = req.userProfile?.role?.code === 'CHECKER';
    if (isChecker) {
      await assertCheckerContext(req, 'WAREHOUSE');
    }
    const id = assertUuid(req.params.id, 'id');
    const raw = await counterService.getCounterById(id);
    const data = isChecker ? omitLocationFields(raw as unknown as Record<string, unknown>) : raw;
    return res.json({ message: 'Berhasil mengambil detail counter', data });
  } catch (error) {
    return next(error);
  }
};

export const createCounter = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createCounterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await counterService.createCounter(parsed.data);
    return res.status(201).json({ message: 'Berhasil membuat counter baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updateCounter = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updateCounterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await counterService.updateCounter(id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate counter', data });
  } catch (error) {
    return next(error);
  }
};

export const deleteCounter = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await counterService.deleteCounter(id);
    return res.json({ message: 'Berhasil menghapus counter (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};
