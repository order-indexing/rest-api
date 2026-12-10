import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import {
  getFilmProducts,
  getFilmProductById,
  createFilmProduct,
  updateFilmProduct,
  deleteFilmProduct,
} from './film-product.controller';

const router = Router();

const READ_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'CHECKER'];

router.use(requireAuth);

router.get('/', requireRole(READ_ROLES), getFilmProducts);
router.get('/:id', requireRole(READ_ROLES), getFilmProductById);

router.post('/', requireRole(['SUPER_ADMIN']), createFilmProduct);
router.patch('/:id', requireRole(['SUPER_ADMIN']), updateFilmProduct);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deleteFilmProduct);

export default router;
