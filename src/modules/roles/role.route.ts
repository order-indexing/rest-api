import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import { getRoles } from './role.controller';

const router = Router();

router.use(requireAuth);
router.get('/', requireRole(['SUPER_ADMIN']), getRoles);

export default router;
