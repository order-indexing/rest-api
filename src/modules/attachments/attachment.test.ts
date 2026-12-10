import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import { Response, NextFunction } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as attachmentController from './attachment.controller';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const RECORD_ID = '22222222-2222-4222-8222-222222222222';
const ATT_ID = '33333333-3333-4333-8333-333333333333';
const COUNTER_ID = '44444444-4444-4444-8444-444444444444';

const {
  mockFrom,
  mockCreateSignedUploadUrl,
  mockListStorage,
  mockRemoveStorage,
  mockGetPublicUrl,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockCreateSignedUploadUrl: vi.fn(),
  mockListStorage: vi.fn(),
  mockRemoveStorage: vi.fn(),
  mockGetPublicUrl: vi.fn(),
}));

vi.mock('../../config/supabase', () => ({
  supabase: {
    from: mockFrom,
    storage: {
      from: vi.fn(() => ({
        createSignedUploadUrl: mockCreateSignedUploadUrl,
        list: mockListStorage,
        remove: mockRemoveStorage,
        getPublicUrl: mockGetPublicUrl,
      })),
    },
  },
}));

function makeQuery(result: unknown) {
  const q: Record<string, unknown> = {
    select: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
    then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return q;
}

describe('Attachments Module', () => {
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
    mockGetPublicUrl.mockReturnValue({
      data: { publicUrl: 'https://cdn.example.com/attachments/img.jpg' },
    });
  });

  function makeReq(overrides: Partial<AuthRequest>, roleCode = 'PDC_STAFF'): AuthRequest {
    return {
      params: {},
      query: {},
      body: {},
      userProfile: {
        id: USER_ID,
        role: { id: 'role-1', code: roleCode, name: roleCode },
        counters: [
          {
            id: 'uc-1',
            counter_id: COUNTER_ID,
            is_primary: true,
            counter: { id: COUNTER_ID, type: 'PDC', code: 'PDC1', name: 'PDC 1' },
          },
        ],
      },
      ...overrides,
    } as unknown as AuthRequest;
  }

  it('requestUploadUrl generates signed URL for image <= 5MB', async () => {
    mockCreateSignedUploadUrl.mockResolvedValue({
      data: { signedUrl: 'https://storage.example.com/signed', token: 'tok-1' },
      error: null,
    });

    const req = makeReq({
      body: {
        module_name: 'material_returns',
        content_type: 'image/jpeg',
        file_size: 1024 * 500,
      },
    });

    await attachmentController.requestUploadUrl(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.any(String),
        data: expect.objectContaining({
          uploadUrl: 'https://storage.example.com/signed',
          path: expect.stringMatching(/^material_returns\/[a-f0-9-]+\.jpg$/),
        }),
      }),
    );
  });

  it('requestUploadUrl rejects non-image / PDF or > 5MB with 400 AppError', async () => {
    const pdfReq = makeReq({
      body: {
        module_name: 'material_returns',
        content_type: 'application/pdf',
        file_size: 1024,
      },
    });
    await attachmentController.requestUploadUrl(pdfReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));

    (nextMock as Mock).mockClear();

    const bigReq = makeReq({
      body: {
        module_name: 'material_returns',
        content_type: 'image/png',
        file_size: 6 * 1024 * 1024,
      },
    });
    await attachmentController.requestUploadUrl(bigReq, mockRes as Response, nextMock);
    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it('confirmUpload saves attachment after verifying storage file', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'material_returns') {
        return makeQuery({ data: { id: RECORD_ID, counter_id: COUNTER_ID }, error: null });
      }
      if (table === 'attachments') {
        return makeQuery({
          data: {
            id: ATT_ID,
            module_name: 'material_returns',
            record_id: RECORD_ID,
            storage_path: 'material_returns/photo1.jpg',
            file_url: 'https://cdn.example.com/attachments/img.jpg',
            file_name: 'photo1.jpg',
            uploaded_by: USER_ID,
          },
          error: null,
        });
      }
      return makeQuery({ data: null, error: null });
    });

    mockListStorage.mockResolvedValue({
      data: [{ name: 'photo1.jpg', metadata: { size: 12000 } }],
      error: null,
    });

    const req = makeReq({
      body: {
        module_name: 'material_returns',
        record_id: RECORD_ID,
        path: 'material_returns/photo1.jpg',
      },
    });

    await attachmentController.confirmUpload(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(statusMock).toHaveBeenCalledWith(201);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.any(String),
        data: expect.objectContaining({ id: ATT_ID }),
      }),
    );
  });

  it('remove passes 422 AppError when deleting the last photo on mandatory-photo record', async () => {
    let attachmentCalls = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'attachments') {
        attachmentCalls += 1;
        if (attachmentCalls === 1) {
          return makeQuery({
            data: {
              id: ATT_ID,
              module_name: 'material_returns',
              record_id: RECORD_ID,
              storage_path: 'material_returns/photo1.jpg',
              uploaded_by: USER_ID,
            },
            error: null,
          });
        }
        return makeQuery({ count: 1, error: null });
      }
      if (table === 'material_returns') {
        return makeQuery({ data: { id: RECORD_ID, counter_id: COUNTER_ID }, error: null });
      }
      return makeQuery({ data: null, error: null });
    });

    const req = makeReq({ params: { id: ATT_ID } }, 'WAREHOUSE_STAFF');
    await attachmentController.remove(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 422 }));
  });

  it('remove succeeds when > 1 photos exist on mandatory-photo record', async () => {
    let attachmentCalls = 0;
    mockFrom.mockImplementation((table: string) => {
      if (table === 'attachments') {
        attachmentCalls += 1;
        if (attachmentCalls === 1) {
          return makeQuery({
            data: {
              id: ATT_ID,
              module_name: 'material_returns',
              record_id: RECORD_ID,
              storage_path: 'material_returns/photo1.jpg',
              uploaded_by: USER_ID,
            },
            error: null,
          });
        }
        if (attachmentCalls === 2) {
          return makeQuery({ count: 2, error: null });
        }
        return makeQuery({ error: null });
      }
      if (table === 'material_returns') {
        return makeQuery({ data: { id: RECORD_ID, counter_id: COUNTER_ID }, error: null });
      }
      return makeQuery({ data: null, error: null });
    });
    mockRemoveStorage.mockResolvedValue({ error: null });

    const req = makeReq({ params: { id: ATT_ID } }, 'PDC_STAFF');
    await attachmentController.remove(req, mockRes as Response, nextMock);

    expect(nextMock).not.toHaveBeenCalled();
    expect(mockRemoveStorage).toHaveBeenCalledWith(['material_returns/photo1.jpg']);
    expect(jsonMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.any(String), data: null }),
    );
  });

  it('list rejects record_id query without module_name (400)', async () => {
    const req = makeReq({ query: { record_id: RECORD_ID } }, 'PDC_STAFF');
    await attachmentController.list(req, mockRes as Response, nextMock);

    expect(nextMock).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
