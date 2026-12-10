import { Router } from 'express';
import { requireAuth, requireAuthAllowUnapproved } from '../../middlewares/auth.middleware';
import { authRateLimiter } from '../../middlewares/rate-limit.middleware';
import * as authController from './auth.controller';

const router = Router();

router.post('/register', authRateLimiter, requireAuthAllowUnapproved, authController.register);
router.post('/login-audit', authRateLimiter, requireAuth, authController.loginAudit);

export default router;
