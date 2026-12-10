import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import {
  getMe,
  updateMe,
  getAllUsers,
  getUserById,
  approveUser,
  assignRole,
  updateUserStatus,
  deleteUser,
  assignCounter,
  unassignCounter,
  setPrimaryCounter,
  setMyPrimaryCounter,
} from './user.controller';

const router = Router();

router.use(requireAuth);

router.get('/me', getMe);
router.patch('/me', updateMe);
router.patch('/me/counters/:counterId/primary', setMyPrimaryCounter);

router.get('/', requireRole(['SUPER_ADMIN']), getAllUsers);
router.get('/:id', requireRole(['SUPER_ADMIN']), getUserById);
router.patch('/:id/approve', requireRole(['SUPER_ADMIN']), approveUser);
router.patch('/:id/role', requireRole(['SUPER_ADMIN']), assignRole);
router.patch('/:id/status', requireRole(['SUPER_ADMIN']), updateUserStatus);
router.delete('/:id', requireRole(['SUPER_ADMIN']), deleteUser);

router.post('/:id/counters', requireRole(['SUPER_ADMIN']), assignCounter);
router.delete('/:id/counters/:counterId', requireRole(['SUPER_ADMIN']), unassignCounter);
router.patch('/:id/counters/:counterId/primary', requireRole(['SUPER_ADMIN']), setPrimaryCounter);

export default router;
