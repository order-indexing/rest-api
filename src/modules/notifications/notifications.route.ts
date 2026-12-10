import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.middleware';
import * as notificationsController from './notifications.controller';

const router = Router();

router.use(requireAuth);

// POST /api/notifications/tokens - Register / Update Token
router.post('/tokens', notificationsController.registerToken);

// DELETE /api/notifications/tokens - Unregister Token
router.delete('/tokens', notificationsController.unregisterToken);

export default router;
