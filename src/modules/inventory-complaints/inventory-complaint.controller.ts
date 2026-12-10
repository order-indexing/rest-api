import { NextFunction, Response } from 'express';
import {
  AuthRequest,
  assertCounterAccess,
  getUserCounterIds,
} from '../../middlewares/auth.middleware';
import { assertUuid, parseOrThrow } from '../../utils/validate';
import {
  createInventoryComplaintSchema,
  inventoryComplaintFilterSchema,
  resolveInventoryComplaintSchema,
} from './inventory-complaint.schema';
import * as complaintService from './inventory-complaint.service';

async function resolveComplaintScope(req: AuthRequest): Promise<string[] | undefined> {
  if (req.userProfile?.role?.code === 'PDC_STAFF') {
    return await getUserCounterIds(req);
  }
  return undefined;
}

export async function create(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = parseOrThrow(createInventoryComplaintSchema, req.body);
    const counterId = await complaintService.getOrderCounterIdForComplaint(payload.order_id);
    await assertCounterAccess(req, counterId);
    const data = await complaintService.createInventoryComplaint(payload, req.userProfile!.id);
    res.status(201).json({ message: 'Komplain inventory berhasil diajukan', data });
  } catch (err) {
    next(err);
  }
}

export async function list(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const filters = parseOrThrow(inventoryComplaintFilterSchema, req.query);
    const scopedCounterIds = await resolveComplaintScope(req);
    const result = await complaintService.listInventoryComplaints(filters, scopedCounterIds);
    res.json({
      message: 'Berhasil mengambil daftar komplain inventory',
      data: result.items,
      pagination: result.pagination,
    });
  } catch (err) {
    next(err);
  }
}

export async function getById(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Complaint ID');
    const scopedCounterIds = await resolveComplaintScope(req);
    const data = await complaintService.getInventoryComplaintById(id, scopedCounterIds);
    res.json({ message: 'Berhasil mengambil detail komplain inventory', data });
  } catch (err) {
    next(err);
  }
}

export async function resolve(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const id = assertUuid(req.params.id, 'Complaint ID');
    const payload = parseOrThrow(resolveInventoryComplaintSchema, req.body);
    const data = await complaintService.resolveInventoryComplaint(id, payload, req.userProfile!.id);
    res.json({ message: 'Komplain inventory berhasil diselesaikan', data });
  } catch (err) {
    next(err);
  }
}
