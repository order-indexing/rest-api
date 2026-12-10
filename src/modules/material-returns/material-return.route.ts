import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as materialReturnController from './material-return.controller';

const router = Router();
const READ_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'PDC_STAFF', 'WAREHOUSE_STAFF', 'CHECKER'];

router.use(requireAuth);

router.post('/', requireRole(['PDC_STAFF', 'SUPER_ADMIN']), materialReturnController.create);
router.get('/', requireRole(READ_ROLES), materialReturnController.list);
router.get('/:id', requireRole(READ_ROLES), materialReturnController.getById);
router.patch(
  '/:id/confirm-received',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  materialReturnController.confirmReceived,
);
router.patch(
  '/:id/resolve',
  requireRole(['SUPERVISOR', 'SUPER_ADMIN']),
  materialReturnController.resolve,
);

export default router;
