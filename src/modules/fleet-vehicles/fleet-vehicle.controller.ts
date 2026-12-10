import { Response, NextFunction } from 'express';
import {
  AuthRequest,
  assertCheckerContext,
  getUserLocationIds,
} from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as fleetService from './fleet-vehicle.service';
import {
  createFleetVehicleSchema,
  fleetVehicleFilterSchema,
  updateFleetVehicleSchema,
} from './fleet-vehicle.schema';

export const getFleetVehicles = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = fleetVehicleFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await fleetService.getFleetVehicles(parsed.data);
    return res.json({ message: 'Berhasil mengambil daftar armada kendaraan', data });
  } catch (error) {
    return next(error);
  }
};

export const getFleetVehicleById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const roleCode = req.userProfile?.role?.code;
    let scopedLocationIds: string[] | undefined;

    if (roleCode === 'CHECKER') {
      await assertCheckerContext(req, 'PDC');
      scopedLocationIds = await getUserLocationIds(req);
    } else if (roleCode === 'PDC_STAFF') {
      scopedLocationIds = await getUserLocationIds(req);
    }

    const data = await fleetService.getFleetVehicleById(id, scopedLocationIds);
    return res.json({ message: 'Berhasil mengambil detail armada kendaraan', data });
  } catch (error) {
    return next(error);
  }
};

export const createFleetVehicle = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createFleetVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await fleetService.createFleetVehicle(parsed.data);
    return res.status(201).json({ message: 'Berhasil membuat armada kendaraan baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updateFleetVehicle = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updateFleetVehicleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await fleetService.updateFleetVehicle(id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate armada kendaraan', data });
  } catch (error) {
    return next(error);
  }
};

export const deleteFleetVehicle = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await fleetService.deleteFleetVehicle(id);
    return res.json({ message: 'Berhasil menghapus armada kendaraan (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};
