import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as boxController from './box.controller';

const router = Router();
const ALL_ACTIVE_ROLES = [
  'SUPER_ADMIN',
  'SUPERVISOR',
  'PDC_STAFF',
  'WAREHOUSE_STAFF',
  'DRIVER',
  'CHECKER',
];

const WAREHOUSE_HISTORY_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'CHECKER'];
const DETAIL_TRACKING_ROLES = [
  'SUPER_ADMIN',
  'SUPERVISOR',
  'WAREHOUSE_STAFF',
  'PDC_STAFF',
  'CHECKER',
];

router.use(requireAuth);

router.get('/', requireRole(ALL_ACTIVE_ROLES), boxController.list);
router.get(
  '/pdc-returnable',
  requireRole(['PDC_STAFF', 'SUPER_ADMIN']),
  boxController.pdcReturnable,
);

router.post(
  '/returns',
  requireRole(['PDC_STAFF', 'SUPER_ADMIN']),
  boxController.registerReturnBatch,
);
router.get('/returns', requireRole(ALL_ACTIVE_ROLES), boxController.listReturns);
router.patch(
  '/returns/:returnId/cancel',
  requireRole(['PDC_STAFF', 'SUPER_ADMIN']),
  boxController.cancelReturn,
);
router.patch(
  '/returns/:returnId/verify',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  boxController.verifyReturn,
);

router.get('/history', requireRole(WAREHOUSE_HISTORY_ROLES), boxController.history);
router.get('/usage-history', requireRole(WAREHOUSE_HISTORY_ROLES), boxController.usageHistory);

router.get('/:id/tracking', requireRole(DETAIL_TRACKING_ROLES), boxController.tracking);
router.get('/:id/history', requireRole(DETAIL_TRACKING_ROLES), boxController.history);
router.get('/:id/usage-history', requireRole(DETAIL_TRACKING_ROLES), boxController.usageHistory);
router.get(
  '/:id/usages/:orderId/contents',
  requireRole(DETAIL_TRACKING_ROLES),
  boxController.usageContents,
);

router.get('/:id', requireRole(ALL_ACTIVE_ROLES), boxController.getById);
router.post('/', requireRole(['SUPER_ADMIN']), boxController.create);
router.patch('/:id', requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']), boxController.update);
router.delete('/:id', requireRole(['SUPER_ADMIN']), boxController.remove);

export default router;
