import { NextFunction, Response } from 'express';
import { AuthRequest, resolvePdcCounterScope } from '../../middlewares/auth.middleware';
import { assertUuid, parseOrThrow } from '../../utils/validate';
import {
  attachmentFilterSchema,
  confirmAttachmentSchema,
  requestAttachmentUploadUrlSchema,
} from './attachment.schema';
import * as attachmentService from './attachment.service';

async function resolveActorContext(
  req: AuthRequest,
): Promise<attachmentService.AttachmentActorContext> {
  const userId = req.userProfile!.id;
  const roleCode = req.userProfile!.role!.code;
  const scopedCounterIds = await resolvePdcCounterScope(req);

  return { userId, roleCode, scopedCounterIds };
}

export async function requestUploadUrl(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const payload = parseOrThrow(requestAttachmentUploadUrlSchema, req.body);
    const data = await attachmentService.requestAttachmentUploadUrl(payload);
    res.json({ message: 'Signed upload URL attachment berhasil dibuat', data });
  } catch (err) {
    next(err);
  }
}

export async function confirmUpload(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const payload = parseOrThrow(confirmAttachmentSchema, req.body);
    const actor = await resolveActorContext(req);
    const data = await attachmentService.confirmAttachment(payload, actor);
    res.status(201).json({ message: 'Attachment berhasil dikonfirmasi', data });
  } catch (err) {
    next(err);
  }
}

export async function list(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = parseOrThrow(attachmentFilterSchema, req.query);
    const actor = await resolveActorContext(req);
    const data = await attachmentService.listAttachments(filters, actor);
    res.json({ message: 'Berhasil mengambil daftar attachment', data });
  } catch (err) {
    next(err);
  }
}

export async function remove(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Attachment ID');
    const actor = await resolveActorContext(req);
    await attachmentService.deleteAttachment(id, actor);
    res.json({ message: 'Attachment berhasil dihapus', data: null });
  } catch (err) {
    next(err);
  }
}
