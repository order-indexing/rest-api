import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import { imageUploadRateLimiter } from '../../middlewares/rate-limit.middleware';
import {
  getVehicles,
  getVehicleById,
  createVehicle,
  updateVehicle,
  deleteVehicle,
  requestImageUploadUrl,
  confirmImageUpload,
} from './vehicle.controller';

const router = Router();

const READ_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF'];

router.use(requireAuth);

router.get('/', requireRole(READ_ROLES), getVehicles);
router.post(
  '/images/upload-url',
  requireRole(['SUPER_ADMIN']),
  imageUploadRateLimiter,
  requestImageUploadUrl,
);
router.post(
  '/images/confirm',
  requireRole(['SUPER_ADMIN']),
  imageUploadRateLimiter,
  confirmImageUpload,
);
router.get('/:id', requireRole(READ_ROLES), getVehicleById);

router.post('/', requireRole(['SUPER_ADMIN']), createVehicle);
router.patch('/:id', requireRole(['SUPER_ADMIN']), updateVehicle);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deleteVehicle);

export default router;
