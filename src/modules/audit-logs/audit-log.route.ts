import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as auditLogController from './audit-log.controller';

const router = Router();

router.use(requireAuth);
router.get('/', requireRole(['SUPER_ADMIN']), auditLogController.list);

export default router;
