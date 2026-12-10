import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as deliveryController from './delivery.controller';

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

router.get(
  '/drivers',
  requireRole(['WAREHOUSE_STAFF', 'SUPERVISOR', 'SUPER_ADMIN']),
  deliveryController.listDrivers,
);

router.post(
  '/trips',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  deliveryController.createTrip,
);
router.get('/trips', requireRole(ALL_ACTIVE_ROLES), deliveryController.listTrips);
router.get('/trips/:id', requireRole(ALL_ACTIVE_ROLES), deliveryController.getTripById);
router.patch(
  '/trips/:id/start',
  requireRole(['DRIVER', 'SUPER_ADMIN']),
  deliveryController.startTrip,
);
router.patch(
  '/trips/:id/cancel',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  deliveryController.cancelTrip,
);
router.get(
  '/trips/:id/box-pickups',
  requireRole(ALL_ACTIVE_ROLES),
  deliveryController.getTripBoxPickups,
);

router.post(
  '/stops/:stopId/orders',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  deliveryController.assignOrderToStop,
);
router.delete(
  '/stops/:stopId/orders/:orderId',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  deliveryController.unassignOrderFromStop,
);
router.patch(
  '/stops/:stopId/arrive',
  requireRole(['DRIVER', 'SUPER_ADMIN']),
  deliveryController.arriveStop,
);
router.patch(
  '/stops/:stopId/complete',
  requireRole(['DRIVER', 'SUPER_ADMIN']),
  deliveryController.completeStop,
);
router.get(
  '/stops/:stopId/pending-box-returns',
  requireRole(ALL_ACTIVE_ROLES),
  deliveryController.getPendingBoxReturns,
);
router.post(
  '/stops/:stopId/box-pickups',
  requireRole(['DRIVER', 'SUPER_ADMIN']),
  deliveryController.pickupBoxReturnsBatch,
);
router.get(
  '/stops/:stopId/pending-material-returns',
  requireRole(ALL_ACTIVE_ROLES),
  deliveryController.getPendingMaterialReturns,
);
router.post(
  '/stops/:stopId/material-returns',
  requireRole(['DRIVER', 'WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  deliveryController.assignMaterialReturnsToStop,
);

export default router;
