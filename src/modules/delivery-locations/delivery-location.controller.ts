import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as locationService from './delivery-location.service';
import {
  createDeliveryLocationSchema,
  updateDeliveryLocationSchema,
} from './delivery-location.schema';

export const getLocations = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await locationService.getLocations();
    return res.json({ message: 'Berhasil mengambil daftar lokasi', data });
  } catch (error) {
    return next(error);
  }
};

export const getLocationById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await locationService.getLocationById(id);
    return res.json({ message: 'Berhasil mengambil detail lokasi', data });
  } catch (error) {
    return next(error);
  }
};

export const createLocation = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createDeliveryLocationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await locationService.createLocation(parsed.data);
    return res.status(201).json({ message: 'Berhasil membuat lokasi baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updateLocation = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updateDeliveryLocationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await locationService.updateLocation(id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate lokasi', data });
  } catch (error) {
    return next(error);
  }
};

export const deleteLocation = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await locationService.deleteLocation(id);
    return res.json({ message: 'Berhasil menghapus lokasi (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};
