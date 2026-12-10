import { isIP } from 'net';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as authService from './auth.service';
import { registerAuthSchema } from './auth.schema';

function resolveClientIp(rawIp?: string): string | null {
  if (!rawIp) return null;
  const normalized = rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
  return isIP(normalized) ? normalized : null;
}

export const register = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id || !req.user.email) {
      return res.status(401).json({ error: 'Unauthorized: Missing Supabase auth user' });
    }

    const parsed = registerAuthSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const data = await authService.registerUserProfile(req.user.id, req.user.email, parsed.data);
    return res.status(201).json({
      message: 'Registrasi berhasil, akun menunggu persetujuan Super Admin',
      data,
    });
  } catch (error) {
    return next(error);
  }
};

export const loginAudit = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const ip = resolveClientIp(req.ip);
    const data = await authService.recordLoginAudit(req.user.id, ip);
    return res.status(201).json({
      message: 'Login audit berhasil dicatat',
      data,
    });
  } catch (error) {
    return next(error);
  }
};
