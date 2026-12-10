import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import {
  createCounter,
  getCounters,
  getCounterById,
  updateCounter,
  deleteCounter,
} from './counter.controller';

const router = Router();

const READ_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'DRIVER', 'CHECKER'];

router.use(requireAuth);

router.get('/', requireRole(READ_ROLES), getCounters);
router.get('/:id', requireRole(READ_ROLES), getCounterById);

router.post('/', requireRole(['SUPER_ADMIN']), createCounter);
router.patch('/:id', requireRole(['SUPER_ADMIN']), updateCounter);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deleteCounter);

export default router;
