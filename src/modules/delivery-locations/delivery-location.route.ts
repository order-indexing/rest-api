import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import {
  createLocation,
  getLocations,
  getLocationById,
  updateLocation,
  deleteLocation,
} from './delivery-location.controller';

const router = Router();

const READ_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'DRIVER'];

router.use(requireAuth);

router.get('/', requireRole(READ_ROLES), getLocations);
router.get('/:id', requireRole(READ_ROLES), getLocationById);

router.post('/', requireRole(['SUPER_ADMIN']), createLocation);
router.patch('/:id', requireRole(['SUPER_ADMIN']), updateLocation);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deleteLocation);

export default router;
