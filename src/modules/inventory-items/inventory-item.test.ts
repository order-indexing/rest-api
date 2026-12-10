import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import {
  requestImageUploadUrl,
  confirmImageUpload,
  getCounterStocks,
  restockWarehouse,
  recordPdcUsage,
} from './inventory-item.controller';
import { supabase } from '../../config/supabase';

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: vi.fn(),
    rpc: vi.fn(),
    storage: {
      from: vi.fn(),
    },
  },
}));

describe('Inventory Items Module', () => {
  let mockReq: Partial<AuthRequest>;
  let mockRes: Partial<Response>;
  let jsonMock: Mock;
  let statusMock: Mock;
  let nextMock: NextFunction;

  beforeEach(() => {
    vi.clearAllMocks();
    jsonMock = vi.fn();
    statusMock = vi.fn().mockReturnValue({ json: jsonMock });
    mockRes = { status: statusMock, json: jsonMock };
    nextMock = vi.fn();
  });

  describe('Image Upload Flow', () => {
    const inventoryId = '550e8400-e29b-41d4-a716-446655440000';
    const validPath = `inventory/${inventoryId}.webp`;

    it('should reject invalid inventoryId format with Zod issues', async () => {
      mockReq = {
        body: { inventoryId: 'invalid-id', contentType: 'image/jpeg', fileSize: 1000 },
      };

      await requestImageUploadUrl(mockReq as AuthRequest, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(400);
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Validasi gagal', details: expect.any(Array) }),
      );
    });

    it('should reject unsupported contentType', async () => {
      mockReq = {
        body: { inventoryId, contentType: 'application/pdf', fileSize: 1000 },
      };

      await requestImageUploadUrl(mockReq as AuthRequest, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(400);
    });

    it('should reject fileSize exceeding max limit (>5MB)', async () => {
      mockReq = {
        body: { inventoryId, contentType: 'image/jpeg', fileSize: 6 * 1024 * 1024 },
      };

      await requestImageUploadUrl(mockReq as AuthRequest, mockRes as Response, nextMock);
      expect(statusMock).toHaveBeenCalledWith(400);
    });

    it('should forward 404 if inventory item is not found', async () => {
      mockReq = {
        body: { inventoryId, contentType: 'image/jpeg', fileSize: 1000 },
      };

      (supabase.from as Mock).mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({ data: null, error: { message: 'Not found' } }),
            }),
          }),
        }),
      });

      await requestImageUploadUrl(mockReq as AuthRequest, mockRes as Response, nextMock);
      expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
    });

    it('should return signed upload URL for valid request', async () => {
      mockReq = {
        body: { inventoryId, contentType: 'image/png', fileSize: 200000 },
      };

      (supabase.from as Mock).mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: inventoryId, name: 'Item Test' },
                error: null,
              }),
            }),
          }),
        }),
      });

      const createSignedUploadUrlMock = vi.fn().mockResolvedValue({
        data: {
          signedUrl: 'https://storage.supabase.co/upload-signed-url',
          token: 'token-abc',
          path: `inventory/${inventoryId}.png`,
        },
        error: null,
      });

      (supabase.storage.from as Mock).mockReturnValue({
        createSignedUploadUrl: createSignedUploadUrlMock,
      });

      await requestImageUploadUrl(mockReq as AuthRequest, mockRes as Response, nextMock);

      expect(createSignedUploadUrlMock).toHaveBeenCalledWith(`inventory/${inventoryId}.png`, {
        upsert: true,
      });
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Signed upload URL berhasil digenerate',
          data: expect.objectContaining({
            inventoryId,
            path: `inventory/${inventoryId}.png`,
          }),
        }),
      );
    });

    it('should reject invalid path format or mismatched inventoryId on confirm', async () => {
      mockReq = { body: { inventoryId, path: 'inventory/other-uuid.webp' } };
      await confirmImageUpload(mockReq as AuthRequest, mockRes as Response, nextMock);
      expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('should reject 400 if uploaded file is not found in storage', async () => {
      mockReq = { body: { inventoryId, path: validPath } };

      (supabase.from as Mock).mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: inventoryId, name: 'Item Test', img_url: null },
                error: null,
              }),
            }),
          }),
        }),
      });
      (supabase.storage.from as Mock).mockReturnValue({
        list: vi.fn().mockResolvedValue({ data: [], error: null }),
      });

      await confirmImageUpload(mockReq as AuthRequest, mockRes as Response, nextMock);
      expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    });

    it('should clean up old file if extension changed and update db with public url', async () => {
      const oldPath = `inventory/${inventoryId}.jpg`;
      const oldPublicUrl = `https://project.supabase.co/storage/v1/object/public/inventory-images/${oldPath}`;
      const newPublicUrl = `https://project.supabase.co/storage/v1/object/public/inventory-images/${validPath}`;

      mockReq = { body: { inventoryId, path: validPath } };

      const updateMock = vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: inventoryId, name: 'Item Test', img_url: newPublicUrl },
                error: null,
              }),
            }),
          }),
        }),
      });

      (supabase.from as Mock).mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: inventoryId, name: 'Item Test', img_url: oldPublicUrl },
                error: null,
              }),
            }),
          }),
        }),
        update: updateMock,
      });

      const removeMock = vi.fn().mockResolvedValue({ data: {}, error: null });
      (supabase.storage.from as Mock).mockReturnValue({
        list: vi.fn().mockResolvedValue({
          data: [{ name: `${inventoryId}.webp`, metadata: { size: 102400 } }],
          error: null,
        }),
        remove: removeMock,
        getPublicUrl: vi.fn().mockReturnValue({ data: { publicUrl: newPublicUrl } }),
      });

      await confirmImageUpload(mockReq as AuthRequest, mockRes as Response, nextMock);

      expect(removeMock).toHaveBeenCalledWith([oldPath]);
      expect(updateMock).toHaveBeenCalledWith({ img_url: newPublicUrl });
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Upload gambar berhasil dikonfirmasi' }),
      );
    });
  });

  describe('Multi-Counter Stock Operations', () => {
    it('GET /api/inventory-items/stocks should scope PDC_STAFF to assigned counters', async () => {
      const inMock = vi
        .fn()
        .mockResolvedValue({ data: [{ id: 's1', stock_quantity: 5 }], error: null });
      const orderMock = vi.fn().mockReturnValue({ in: inMock });
      const selectMock = vi.fn().mockReturnValue({ order: orderMock });
      (supabase.from as Mock).mockReturnValue({ select: selectMock });

      const req = {
        query: {},
        userProfile: {
          id: 'u1',
          role: { code: 'PDC_STAFF', name: 'PDC Staff' },
          counters: [
            {
              id: 'uc1',
              is_primary: true,
              counter: { id: 'pdc-1', type: 'PDC', code: 'PDC1', name: 'PDC 1' },
            },
          ],
        },
      } as unknown as AuthRequest;

      await getCounterStocks(req, mockRes as Response, nextMock);
      expect(inMock).toHaveBeenCalledWith('counter_id', ['pdc-1']);
      expect(jsonMock).toHaveBeenCalledWith(
        expect.objectContaining({ data: [{ id: 's1', stock_quantity: 5 }] }),
      );
    });

    it('POST /api/inventory-items/:id/restock should call fn_adjust_counter_stock with RESTOCK_IN', async () => {
      const itemId = '11111111-1111-4111-8111-111111111111';
      (supabase.from as Mock).mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            is: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                single: vi.fn().mockResolvedValue({ data: { id: 'wh-1' }, error: null }),
              }),
            }),
          }),
        }),
      });
      (supabase.rpc as Mock).mockResolvedValue({
        data: { movement_id: 'm1', stock_quantity: 20 },
        error: null,
      });

      const req = {
        params: { id: itemId },
        body: { quantity: 10, notes: 'Restok vendor' },
        user: { id: 'wh-staff-1' },
      } as unknown as AuthRequest;

      await restockWarehouse(req, mockRes as Response, nextMock);

      expect(supabase.rpc).toHaveBeenCalledWith('fn_adjust_counter_stock', {
        p_counter_id: 'wh-1',
        p_item_id: itemId,
        p_movement_type: 'RESTOCK_IN',
        p_quantity: 10,
        p_user_id: 'wh-staff-1',
        p_notes: 'Restok vendor',
      });
      expect(statusMock).toHaveBeenCalledWith(201);
    });

    it('POST /api/inventory-items/:id/usage should block PDC_STAFF accessing unassigned counter (403)', async () => {
      const itemId = '11111111-1111-4111-8111-111111111111';
      const otherPdcId = '22222222-2222-4222-8222-222222222222';

      const req = {
        params: { id: itemId },
        body: { counter_id: otherPdcId, quantity: 2 },
        user: { id: 'pdc-staff-1' },
        userProfile: {
          id: 'pdc-staff-1',
          role: { code: 'PDC_STAFF', name: 'PDC Staff' },
          counters: [
            {
              id: 'uc1',
              is_primary: true,
              counter: { id: 'pdc-own', type: 'PDC', code: 'PDC1', name: 'PDC 1' },
            },
          ],
        },
      } as unknown as AuthRequest;

      await recordPdcUsage(req, mockRes as Response, nextMock);
      expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    });
  });
});
