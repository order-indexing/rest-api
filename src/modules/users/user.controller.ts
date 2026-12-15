import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as userService from './user.service';
import {
  approveUserSchema,
  assignCounterSchema,
  assignRoleSchema,
  listUsersQuerySchema,
  updateMeSchema,
  updateUserStatusSchema,
} from './user.schema';

export const getMe = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.userProfile) {
      return res.status(404).json({ error: 'User profile not found' });
    }

    const counters = Array.isArray(req.userProfile.counters)
      ? [...req.userProfile.counters].sort(
          (a, b) => Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)),
        )
      : await userService.getMyCounters(req.userProfile.id);

    return res.json({
      message: 'Berhasil mengambil profil!',
      data: { ...req.userProfile, counters },
    });
  } catch (error) {
    return next(error);
  }
};

export const updateMe = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.userProfile) {
      return res.status(404).json({ error: 'User profile not found' });
    }

    const parsed = updateMeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const data = await userService.updateMyProfile(req.userProfile.id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate profil!', data });
  } catch (error) {
    return next(error);
  }
};

export const getAllUsers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = listUsersQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const result = await userService.getAllUsers(parsed.data);
    return res.json({
      message: 'Berhasil mengambil data users',
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
};

export const getUserById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await userService.getUserById(id);
    return res.json({ message: 'Berhasil mengambil detail user', data });
  } catch (error) {
    return next(error);
  }
};

export const approveUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = approveUserSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const data = await userService.approveUser(id, parsed.data, req.user!.id);
    return res.json({ message: 'User berhasil disetujui dan diaktifkan', data });
  } catch (error) {
    return next(error);
  }
};

export const assignRole = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = assignRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const data = await userService.assignRole(id, parsed.data.role_id);
    return res.json({ message: 'Berhasil mengubah role user', data });
  } catch (error) {
    return next(error);
  }
};

export const updateUserStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updateUserStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const data = await userService.updateUserStatus(id, parsed.data.is_active);
    return res.json({
      message: `Berhasil ${parsed.data.is_active ? 'mengaktifkan' : 'menonaktifkan'} user`,
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const deleteUser = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await userService.softDeleteUser(id);
    return res.json({ message: 'Berhasil menghapus user (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};

export const assignCounter = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = assignCounterSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const data = await userService.assignCounter(id, parsed.data.counter_id);
    return res.status(201).json({ message: 'Berhasil assign counter ke user', data });
  } catch (error) {
    return next(error);
  }
};

export const unassignCounter = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const counterId = assertUuid(req.params.counterId, 'counterId');
    await userService.unassignCounter(id, counterId);
    return res.json({ message: 'Berhasil unassign counter dari user' });
  } catch (error) {
    return next(error);
  }
};

export const setPrimaryCounter = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const counterId = assertUuid(req.params.counterId, 'counterId');
    const result = await userService.setPrimaryCounter(id, counterId);
    return res.json({
      message: result.alreadyPrimary
        ? 'Counter ini sudah menjadi counter aktif utama'
        : 'Berhasil mengubah counter aktif utama',
      data: result.data,
    });
  } catch (error) {
    return next(error);
  }
};

export const setMyPrimaryCounter = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.userProfile) {
      return res.status(404).json({ error: 'User profile not found' });
    }
    const counterId = assertUuid(req.params.counterId, 'counterId');
    const result = await userService.setPrimaryCounter(req.userProfile.id, counterId);
    return res.json({
      message: result.alreadyPrimary
        ? 'Counter ini sudah menjadi counter aktif utama'
        : 'Berhasil mengubah counter aktif utama',
      data: result.data,
    });
  } catch (error) {
    return next(error);
  }
};
