import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as vehicleService from './vehicle.service';
import {
  confirmVehicleImageUploadSchema,
  createVehicleSchema,
  requestVehicleImageUploadUrlSchema,
  updateVehicleSchema,
  vehicleFilterSchema,
} from './vehicle.schema';

export const getVehicles = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = vehicleFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await vehicleService.getVehicles(parsed.data);
    return res.json({ message: 'Berhasil mengambil daftar model kendaraan', data });
  } catch (error) {
    return next(error);
  }
};

export const getVehicleById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await vehicleService.getVehicleById(id);
    return res.json({ message: 'Berhasil mengambil detail model kendaraan', data });
  } catch (error) {
    return next(error);
  }
};

export const createVehicle = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await vehicleService.createVehicle(parsed.data);
    return res.status(201).json({ message: 'Berhasil membuat model kendaraan baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updateVehicle = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updateVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await vehicleService.updateVehicle(id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate model kendaraan', data });
  } catch (error) {
    return next(error);
  }
};

export const deleteVehicle = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await vehicleService.deleteVehicle(id);
    return res.json({ message: 'Berhasil menghapus model kendaraan (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};

export const requestImageUploadUrl = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const parsed = requestVehicleImageUploadUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await vehicleService.requestVehicleImageUploadUrl(parsed.data);
    return res.json({ message: 'Signed upload URL berhasil digenerate', data });
  } catch (error) {
    return next(error);
  }
};

export const confirmImageUpload = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = confirmVehicleImageUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await vehicleService.confirmVehicleImageUpload(parsed.data);
    return res.json({ message: 'Upload gambar kendaraan berhasil dikonfirmasi', data });
  } catch (error) {
    return next(error);
  }
};
