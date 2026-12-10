import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as complaintController from './inventory-complaint.controller';

const router = Router();
const VIEW_ROLES = ['PDC_STAFF', 'WAREHOUSE_STAFF', 'SUPERVISOR', 'SUPER_ADMIN'];

router.use(requireAuth);

router.post('/', requireRole(['PDC_STAFF', 'SUPER_ADMIN']), complaintController.create);
router.get('/', requireRole(VIEW_ROLES), complaintController.list);
router.get('/:id', requireRole(VIEW_ROLES), complaintController.getById);
router.patch(
  '/:id/resolve',
  requireRole(['SUPERVISOR', 'SUPER_ADMIN']),
  complaintController.resolve,
);

export default router;
