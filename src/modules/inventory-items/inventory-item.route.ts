import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import { imageUploadRateLimiter } from '../../middlewares/rate-limit.middleware';
import {
  getInventoryItems,
  getInventoryItemById,
  createInventoryItem,
  updateInventoryItem,
  deleteInventoryItem,
  requestImageUploadUrl,
  confirmImageUpload,
  getCounterStocks,
  restockWarehouse,
  recordPdcUsage,
  adjustCounterStock,
  getStockMovements,
} from './inventory-item.controller';

const router = Router();

const READ_ROLES = ['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'PDC_STAFF', 'CHECKER'];

router.use(requireAuth);

router.get('/', requireRole(READ_ROLES), getInventoryItems);
router.get('/stocks', requireRole(READ_ROLES), getCounterStocks);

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

router.get('/:id', requireRole(READ_ROLES), getInventoryItemById);
router.post('/', requireRole(['SUPER_ADMIN']), createInventoryItem);
router.patch('/:id', requireRole(['SUPER_ADMIN']), updateInventoryItem);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deleteInventoryItem);

router.post('/:id/restock', requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']), restockWarehouse);
router.post('/:id/usage', requireRole(['PDC_STAFF', 'SUPER_ADMIN']), recordPdcUsage);
router.post(
  '/:id/adjustments',
  requireRole(['WAREHOUSE_STAFF', 'SUPER_ADMIN']),
  adjustCounterStock,
);
router.get(
  '/:id/movements',
  requireRole(['SUPER_ADMIN', 'SUPERVISOR', 'WAREHOUSE_STAFF', 'PDC_STAFF']),
  getStockMovements,
);

export default router;
