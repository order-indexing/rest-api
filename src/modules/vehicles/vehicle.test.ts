import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import {
  confirmImageUpload,
  createVehicle,
  getVehicles,
  requestImageUploadUrl,
  updateVehicle,
} from './vehicle.controller';
import { supabase } from '../../config/supabase';

const VEHICLE_ID = '11111111-1111-4111-8111-111111111111';
const NEW_FILE_UUID = '22222222-2222-4222-8222-222222222222';
const OLD_FILE_UUID = '33333333-3333-4333-8333-333333333333';

const {
  mockFrom,
  mockCreateSignedUploadUrl,
  mockStorageList,
  mockStorageRemove,
  mockGetPublicUrl,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockCreateSignedUploadUrl: vi.fn(),
  mockStorageList: vi.fn(),
  mockStorageRemove: vi.fn(),
  mockGetPublicUrl: vi.fn(),
}));

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: mockFrom,
    storage: {
      from: vi.fn(() => ({
        createSignedUploadUrl: mockCreateSignedUploadUrl,
        list: mockStorageList,
        remove: mockStorageRemove,
        getPublicUrl: mockGetPublicUrl,
      })),
    },
  },
}));

describe('Vehicles Module', () => {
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
    mockStorageRemove.mockResolvedValue({ data: [], error: null });
    mockGetPublicUrl.mockImplementation((path: string) => ({
      data: {
        publicUrl: `https://bpqzxhsfhqlgrtnovyzf.supabase.co/storage/v1/object/public/package-images/${path}`,
      },
    }));
  });

  it('POST /api/v1/vehicles should uppercase code and create vehicle with nullable img_url', async () => {
    const created = {
      id: VEHICLE_ID,
      code: 'AVZ',
      name: 'Toyota Avanza',
      img_url: null,
      is_active: true,
    };
    const singleMock = vi.fn().mockResolvedValue({ data: created, error: null });
    const selectMock = vi.fn().mockReturnValue({ single: singleMock });
    const insertMock = vi.fn().mockReturnValue({ select: selectMock });
    (supabase.from as Mock).mockReturnValue({ insert: insertMock });

    const req = { body: { code: ' avz ', name: 'Toyota Avanza' } } as unknown as AuthRequest;
    await createVehicle(req, mockRes as Response, nextMock);

    expect(insertMock).toHaveBeenCalledWith({
      code: 'AVZ',
      name: 'Toyota Avanza',
      img_url: null,
      is_active: true,
    });
    expect(statusMock).toHaveBeenCalledWith(201);
  });

  it('GET /api/v1/vehicles should list vehicles', async () => {
    const orderMock = vi.fn().mockResolvedValue({ data: [], error: null });
    const isMock = vi.fn().mockReturnValue({ order: orderMock });
    const selectMock = vi.fn().mockReturnValue({ is: isMock });
    (supabase.from as Mock).mockReturnValue({ select: selectMock });

    await getVehicles({ query: {} } as unknown as AuthRequest, mockRes as Response, nextMock);
    expect(jsonMock).toHaveBeenCalledWith({
      message: 'Berhasil mengambil daftar model kendaraan',
      data: [],
    });
  });

  it('POST /api/v1/vehicles/images/upload-url validates MIME/size and returns signed upload URL for package-images', async () => {
    const badMimeReq = {
      body: { vehicleId: VEHICLE_ID, contentType: 'application/pdf', fileSize: 1024 },
    } as unknown as AuthRequest;
    await requestImageUploadUrl(badMimeReq, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(400);

    jsonMock.mockClear();
    statusMock.mockClear();
    const oversizeReq = {
      body: { vehicleId: VEHICLE_ID, contentType: 'image/jpeg', fileSize: 10 * 1024 * 1024 },
    } as unknown as AuthRequest;
    await requestImageUploadUrl(oversizeReq, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(400);

    jsonMock.mockClear();
    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: VEHICLE_ID, name: 'Toyota Avanza' },
              error: null,
            }),
          }),
        }),
      }),
    });
    mockCreateSignedUploadUrl.mockResolvedValue({
      data: { signedUrl: 'https://upload.example.com/signed', token: 'tok-123' },
      error: null,
    });

    const validReq = {
      body: {
        vehicleId: VEHICLE_ID,
        fileName: 'avanza.webp',
        contentType: 'image/webp',
        fileSize: 204800,
      },
    } as unknown as AuthRequest;
    await requestImageUploadUrl(validReq, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(supabase.storage.from).toHaveBeenCalledWith('package-images');
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          vehicleId: VEHICLE_ID,
          path: expect.stringMatching(new RegExp(`^vehicles/${VEHICLE_ID}/[a-f0-9-]{36}\\.webp$`)),
          uploadUrl: 'https://upload.example.com/signed',
          token: 'tok-123',
        }),
      }),
    );
  });

  it('POST /api/v1/vehicles/images/confirm rejects invalid path, updates img_url, and deletes old storage file', async () => {
    const invalidPathReq = {
      body: { vehicleId: VEHICLE_ID, path: 'vehicles/other/file.jpg' },
    } as unknown as AuthRequest;
    await confirmImageUpload(invalidPathReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));

    (nextMock as Mock).mockClear();
    const newPath = `vehicles/${VEHICLE_ID}/${NEW_FILE_UUID}.jpg`;
    const oldPath = `vehicles/${VEHICLE_ID}/${OLD_FILE_UUID}.png`;
    const oldUrl = `https://bpqzxhsfhqlgrtnovyzf.supabase.co/storage/v1/object/public/package-images/${oldPath}`;
    const newUrl = `https://bpqzxhsfhqlgrtnovyzf.supabase.co/storage/v1/object/public/package-images/${newPath}`;

    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: VEHICLE_ID, name: 'Toyota Avanza', img_url: oldUrl },
              error: null,
            }),
          }),
        }),
      }),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: VEHICLE_ID, code: 'AVZ', name: 'Toyota Avanza', img_url: newUrl },
                error: null,
              }),
            }),
          }),
        }),
      }),
    });

    mockStorageList.mockResolvedValue({
      data: [{ name: `${NEW_FILE_UUID}.jpg`, metadata: { size: 120000 } }],
      error: null,
    });

    const validReq = {
      body: { vehicleId: VEHICLE_ID, path: newPath },
    } as unknown as AuthRequest;
    await confirmImageUpload(validReq, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockStorageRemove).toHaveBeenCalledWith([oldPath]);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ img_url: newUrl }),
      }),
    );
  });

  it('PATCH /api/v1/vehicles/:id removes old image from package-images when img_url is cleared to null', async () => {
    const oldPath = `vehicles/${VEHICLE_ID}/${OLD_FILE_UUID}.jpg`;
    const oldUrl = `https://bpqzxhsfhqlgrtnovyzf.supabase.co/storage/v1/object/public/package-images/${oldPath}`;

    (supabase.from as Mock).mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: VEHICLE_ID, img_url: oldUrl },
              error: null,
            }),
          }),
        }),
      }),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          is: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: { id: VEHICLE_ID, code: 'AVZ', name: 'Toyota Avanza', img_url: null },
                error: null,
              }),
            }),
          }),
        }),
      }),
    });

    const req = {
      params: { id: VEHICLE_ID },
      body: { img_url: null },
    } as unknown as AuthRequest;
    await updateVehicle(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockStorageRemove).toHaveBeenCalledWith([oldPath]);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ img_url: null }),
      }),
    );
  });
});
