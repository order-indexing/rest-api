// Route bertugas untuk mendaftarkan URL endpoint dan menyambungkannya ke Controller
// Middleware (seperti requireAuth dan requireRole) juga dipasang di sini.

import { Router } from 'express';
import { requireAuth, requireRole } from '../../middlewares/auth.middleware';
import * as templateController from './template.controller';

const router = Router();

// Semua rute di bawah ini butuh login
router.use(requireAuth);

// GET /api/templates
router.get('/', templateController.getAll);

// POST /api/templates - Hanya Super Admin yang boleh
router.post('/', requireRole(['SUPER_ADMIN']), templateController.create);

export default router;
