import { Response, NextFunction } from 'express';
import {
  AuthRequest,
  assertCheckerContext,
  assertCounterAccess,
  getUserCounterIds,
} from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as packageService from './package.service';
import {
  createPackageSchema,
  createPositionInputSchema,
  packageFilterSchema,
  updatePackageSchema,
  updatePositionSchema,
} from './package.schema';

async function resolvePackageScope(req: AuthRequest): Promise<string[] | undefined> {
  const roleCode = req.userProfile?.role?.code;
  if (roleCode === 'PDC_STAFF') {
    return await getUserCounterIds(req);
  }
  if (roleCode === 'CHECKER') {
    await assertCheckerContext(req, 'PDC');
    return await getUserCounterIds(req);
  }
  return undefined;
}

export const getPackages = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = packageFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const scopedCounterIds = await resolvePackageScope(req);
    const data = await packageService.getPackages(parsed.data, scopedCounterIds);
    return res.json({ message: 'Berhasil mengambil daftar paket', data });
  } catch (error) {
    return next(error);
  }
};

export const getPackageById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await packageService.getPackageById(id);

    const scopedCounterIds = await resolvePackageScope(req);
    if (scopedCounterIds !== undefined) {
      await assertCounterAccess(req, data.counter_id);
    }

    return res.json({ message: 'Berhasil mengambil detail paket', data });
  } catch (error) {
    return next(error);
  }
};

export const createPackage = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createPackageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await packageService.createPackage(parsed.data);
    return res.status(201).json({ message: 'Berhasil membuat paket baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updatePackage = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updatePackageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await packageService.updatePackage(id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate paket', data });
  } catch (error) {
    return next(error);
  }
};

export const deletePackage = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await packageService.deletePackage(id);
    return res.json({
      message: 'Berhasil menghapus paket dan posisi terkait (soft delete)',
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const getPackagePositions = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const packageId = assertUuid(req.params.packageId, 'packageId');
    const [scopedCounterIds, pkg, data] = await Promise.all([
      resolvePackageScope(req),
      packageService.assertPackageAccess(packageId),
      packageService.getPackagePositions(packageId),
    ]);

    if (scopedCounterIds !== undefined) {
      await assertCounterAccess(req, pkg.counter_id);
    }

    return res.json({ message: 'Berhasil mengambil daftar posisi paket', data });
  } catch (error) {
    return next(error);
  }
};

export const createPackagePosition = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const packageId = assertUuid(req.params.packageId, 'packageId');
    const parsed = createPositionInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await packageService.createPackagePosition(packageId, parsed.data);
    return res.status(201).json({ message: 'Berhasil menambahkan posisi paket baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updatePackagePosition = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const packageId = assertUuid(req.params.packageId, 'packageId');
    const positionId = assertUuid(req.params.positionId, 'positionId');
    const parsed = updatePositionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await packageService.updatePackagePosition(packageId, positionId, parsed.data);
    return res.json({ message: 'Berhasil mengupdate posisi paket', data });
  } catch (error) {
    return next(error);
  }
};

export const deletePackagePosition = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const packageId = assertUuid(req.params.packageId, 'packageId');
    const positionId = assertUuid(req.params.positionId, 'positionId');
    const data = await packageService.deletePackagePosition(packageId, positionId);
    return res.json({ message: 'Berhasil menghapus posisi paket (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};
