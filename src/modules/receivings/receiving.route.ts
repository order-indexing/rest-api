import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as receivingController from './receiving.controller';

const router = Router();

router.use(requireAuth);

router.post('/', requireRole(['CHECKER', 'SUPER_ADMIN']), receivingController.create);

export default router;
