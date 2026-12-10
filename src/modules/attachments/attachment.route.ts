import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import { imageUploadRateLimiter } from '../../middlewares/rate-limit.middleware';
import * as attachmentController from './attachment.controller';

const router = Router();
const UPLOAD_ROLES = ['PDC_STAFF', 'CHECKER', 'WAREHOUSE_STAFF', 'SUPERVISOR', 'SUPER_ADMIN'];

router.use(requireAuth);

router.post(
  '/upload-url',
  imageUploadRateLimiter,
  requireRole(UPLOAD_ROLES),
  attachmentController.requestUploadUrl,
);
router.post(
  '/confirm',
  imageUploadRateLimiter,
  requireRole(UPLOAD_ROLES),
  attachmentController.confirmUpload,
);
router.get('/', requireRole(UPLOAD_ROLES), attachmentController.list);
router.delete('/:id', requireRole(UPLOAD_ROLES), attachmentController.remove);

export default router;
