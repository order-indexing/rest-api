import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import {
  getFleetVehicles,
  getFleetVehicleById,
  createFleetVehicle,
  updateFleetVehicle,
  deleteFleetVehicle,
} from './fleet-vehicle.controller';

const router = Router();

const LIST_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'DRIVER'];
const DETAIL_ROLES = [
  'SUPER_ADMIN',
  'SUPERVISOR',
  'WAREHOUSE_STAFF',
  'DRIVER',
  'PDC_STAFF',
  'CHECKER',
];

router.use(requireAuth);

router.get('/', requireRole(LIST_ROLES), getFleetVehicles);
router.get('/:id', requireRole(DETAIL_ROLES), getFleetVehicleById);

router.post('/', requireRole(['SUPER_ADMIN']), createFleetVehicle);
router.patch('/:id', requireRole(['SUPER_ADMIN']), updateFleetVehicle);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deleteFleetVehicle);

export default router;
