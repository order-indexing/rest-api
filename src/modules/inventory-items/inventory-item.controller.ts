import { Response, NextFunction } from 'express';
import {
  AuthRequest,
  assertCounterAccess,
  resolvePdcCounterScope,
} from '../../middlewares/auth.middleware';
import { assertUuid } from '../../utils/validate';
import * as inventoryService from './inventory-item.service';
import {
  adjustmentStockSchema,
  confirmImageUploadSchema,
  createInventoryItemSchema,
  inventoryItemFilterSchema,
  movementsQuerySchema,
  requestImageUploadUrlSchema,
  restockWarehouseSchema,
  stockFilterSchema,
  updateInventoryItemSchema,
  usageOutSchema,
} from './inventory-item.schema';

export const getInventoryItems = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = inventoryItemFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await inventoryService.getInventoryItems(parsed.data);
    return res.json({ message: 'Berhasil mengambil daftar barang inventori', data });
  } catch (error) {
    return next(error);
  }
};

export const getInventoryItemById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await inventoryService.getInventoryItemById(id, scopedCounterIds);
    return res.json({ message: 'Berhasil mengambil detail barang inventori', data });
  } catch (error) {
    return next(error);
  }
};

export const createInventoryItem = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = createInventoryItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await inventoryService.createInventoryItem(parsed.data);
    return res.status(201).json({ message: 'Berhasil membuat barang inventori baru', data });
  } catch (error) {
    return next(error);
  }
};

export const updateInventoryItem = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = updateInventoryItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await inventoryService.updateInventoryItem(id, parsed.data);
    return res.json({ message: 'Berhasil mengupdate barang inventori', data });
  } catch (error) {
    return next(error);
  }
};

export const deleteInventoryItem = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const data = await inventoryService.deleteInventoryItem(id);
    return res.json({ message: 'Berhasil menghapus barang inventori (soft delete)', data });
  } catch (error) {
    return next(error);
  }
};

export const requestImageUploadUrl = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const parsed = requestImageUploadUrlSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await inventoryService.requestImageUploadUrl(parsed.data);
    return res.json({ message: 'Signed upload URL berhasil digenerate', data });
  } catch (error) {
    return next(error);
  }
};

export const confirmImageUpload = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = confirmImageUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await inventoryService.confirmImageUpload(parsed.data);
    return res.json({ message: 'Upload gambar berhasil dikonfirmasi', data });
  } catch (error) {
    return next(error);
  }
};

export const getCounterStocks = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parsed = stockFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const data = await inventoryService.getCounterStocks(parsed.data, scopedCounterIds);
    return res.json({ message: 'Berhasil mengambil saldo stok inventory counter', data });
  } catch (error) {
    return next(error);
  }
};

export const restockWarehouse = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = restockWarehouseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await inventoryService.restockWarehouseItem(id, parsed.data, req.user!.id);
    return res.status(201).json({ message: 'Berhasil menambah stok Warehouse', data });
  } catch (error) {
    return next(error);
  }
};

export const recordPdcUsage = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = usageOutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    await assertCounterAccess(req, parsed.data.counter_id);
    const data = await inventoryService.recordPdcUsageOut(id, parsed.data, req.user!.id);
    return res.status(201).json({ message: 'Berhasil mencatat pemakaian stok PDC', data });
  } catch (error) {
    return next(error);
  }
};

export const adjustCounterStock = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = adjustmentStockSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const data = await inventoryService.adjustCounterStock(id, parsed.data, req.user!.id);
    return res.status(201).json({ message: 'Berhasil menyesuaikan stok counter', data });
  } catch (error) {
    return next(error);
  }
};

export const getStockMovements = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = assertUuid(req.params.id, 'id');
    const parsed = movementsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validasi gagal', details: parsed.error.issues });
    }
    const scopedCounterIds = await resolvePdcCounterScope(req);
    const result = await inventoryService.getItemStockMovements(id, parsed.data, scopedCounterIds);
    return res.json({
      message: 'Berhasil mengambil riwayat mutasi stok inventory',
      data: result.data,
      pagination: result.pagination,
    });
  } catch (error) {
    return next(error);
  }
};
