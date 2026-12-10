import { Response, NextFunction } from 'express';
import { AuthRequest, assertCheckerContext } from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as filmProductService from './film-product.service';
import {
  createFilmProductSchema,
  filmProductFilterSchema,
  updateFilmProductSchema,
} from './film-product.schema';

export const getFilmProducts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (req.userProfile?.role?.code === 'CHECKER') {
      await assertCheckerContext(req, 'WAREHOUSE');
    }
    const parsed = filmProductFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await filmProductService.getFilmProducts(parsed.data);
    return res.json({ message: 'Berhasil mengambil daftar produk kaca film', data });
  } catch (error) {
    return next(error);
  }
};

export const getFilmProductById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (req.userProfile?.role?.code === 'CHECKER') {
      await assertCheckerContext(req, 'WAREHOUSE');
    }
    const id = assertUuid(req.params.id, 'id');
    const data = await filmProductService.getFilmProductById(id);
    return res.json({ message: 'Berhasil mengambil detail produk kaca film', data });
  } catch (error) {
    return next(error);
  }
};

export const createFilmProduct = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createFilmProductSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await filmProductService.createFilmProduct(parsed.data);
    return res.status(201).json({ message: 'Berhasil membuat produk kaca film baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updateFilmProduct = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updateFilmProductSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await filmProductService.updateFilmProduct(id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate produk kaca film', data });
  } catch (error) {
    return next(error);
  }
};

export const deleteFilmProduct = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await filmProductService.deleteFilmProduct(id);
    return res.json({ message: 'Berhasil menghapus produk kaca film (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};
