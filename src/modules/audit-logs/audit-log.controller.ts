import { NextFunction, Response } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import { parseOrThrow } from '../../utils/validate';
import { auditLogFilterSchema } from './audit-log.schema';
import * as auditLogService from './audit-log.service';

export async function list(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = parseOrThrow(auditLogFilterSchema, req.query);
    const result = await auditLogService.listAuditLogs(filters);
    res.json({
      message: 'Berhasil mengambil daftar audit log',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}
