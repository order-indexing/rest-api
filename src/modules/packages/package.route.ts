import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import {
  getPackages,
  getPackageById,
  createPackage,
  updatePackage,
  deletePackage,
  getPackagePositions,
  createPackagePosition,
  updatePackagePosition,
  deletePackagePosition,
} from './package.controller';

const router = Router();

const READ_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'PDC_STAFF', 'CHECKER'];

router.use(requireAuth);

router.get('/', requireRole(READ_ROLES), getPackages);
router.get('/:id', requireRole(READ_ROLES), getPackageById);
router.post('/', requireRole(['SUPER_ADMIN']), createPackage);
router.patch('/:id', requireRole(['SUPER_ADMIN']), updatePackage);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deletePackage);

router.get('/:packageId/positions', requireRole(READ_ROLES), getPackagePositions);
router.post('/:packageId/positions', requireRole(['SUPER_ADMIN']), createPackagePosition);
router.patch(
  '/:packageId/positions/:positionId',
  requireRole(['SUPER_ADMIN']),
  updatePackagePosition,
);
router.delete(
  '/:packageId/positions/:positionId',
  requireRole(['SUPER_ADMIN']),
  deletePackagePosition,
);

export default router;
