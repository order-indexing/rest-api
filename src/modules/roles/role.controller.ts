import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as roleService from './role.service';

export const getRoles = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await roleService.getActiveRoles();
    return res.json({
      message: 'Berhasil mengambil daftar role',
      data,
    });
  } catch (error) {
    return next(error);
  }
};
