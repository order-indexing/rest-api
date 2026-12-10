import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as templateService from './template.service';
import { createTemplateSchema } from './template.schema';

export const getAll = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await templateService.getTemplates();
    res.json({ message: 'Berhasil mendapatkan data', data });
  } catch (error) {
    next(error);
  }
};

export const create = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }

    const data = await templateService.createTemplate(parsed.data);
    return res.status(201).json({ message: 'Data berhasil dibuat', data });
  } catch (error) {
    return next(error);
  }
};
