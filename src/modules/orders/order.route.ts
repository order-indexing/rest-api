import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as receivingController from '../receivings/receiving.controller';
import * as orderController from './order.controller';

const router = Router();
const ALL_ACTIVE_ROLES = [
  'SUPER_ADMIN',
  'SUPERVISOR',
  'PDC_STAFF',
  'WAREHOUSE_STAFF',
  'DRIVER',
  'CHECKER',
];

router.use(requireAuth);

router.get('/', requireRole(ALL_ACTIVE_ROLES), orderController.list);
router.post('/', requireRole(['PDC_STAFF', 'SUPER_ADMIN']), orderController.create);

router.get('/:id', requireRole(ALL_ACTIVE_ROLES), orderController.getById);
router.patch(
  '/:id',
  requireRole(['PDC_STAFF', 'WAREHOUSE_STAFF', 'SUPERVISOR', 'SUPER_ADMIN']),
  orderController.update,
);
router.delete('/:id', requireRole(['PDC_STAFF', 'SUPER_ADMIN']), orderController.remove);

router.patch('/:id/approve', requireRole(['SUPERVISOR', 'SUPER_ADMIN']), orderController.approve);
router.patch('/:id/reject', requireRole(['SUPERVISOR', 'SUPER_ADMIN']), orderController.reject);
router.patch(
  '/:id/process',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  orderController.process,
);

router.post(
  '/:id/boxes',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  orderController.assignBox,
);
router.delete(
  '/:id/boxes/:boxUsageId',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  orderController.unassignBox,
);
router.put(
  '/:id/boxes/:boxUsageId/contents',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  orderController.upsertBoxContents,
);
router.get(
  '/:id/packing-summary',
  requireRole(['WAREHOUSE_STAFF', 'CHECKER', 'SUPERVISOR', 'SUPER_ADMIN']),
  orderController.packingSummary,
);
router.patch(
  '/:id/verify-packing',
  requireRole(['CHECKER', 'SUPER_ADMIN']),
  orderController.verifyPacking,
);

router.get(
  '/:id/fulfillment',
  requireRole(['PDC_STAFF', 'CHECKER', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  orderController.fulfillment,
);
router.get('/:id/box-contents', requireRole(ALL_ACTIVE_ROLES), orderController.boxContents);
router.get('/:id/receiving', requireRole(ALL_ACTIVE_ROLES), receivingController.getByOrderId);
router.post(
  '/:id/backorder',
  requireRole(['PDC_STAFF', 'SUPER_ADMIN']),
  orderController.createBackorder,
);

export default router;
