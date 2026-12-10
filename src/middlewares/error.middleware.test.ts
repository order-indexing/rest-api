import { describe, it, expect, vi, beforeEach, afterEach, Mock } from 'vitest';
import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import { z } from 'zod';
import { AppError, errorHandler, mapRpcError, notFoundHandler } from './error.middleware';

describe('error.middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let statusMock: Mock;
  let jsonMock: Mock;
  let nextMock: NextFunction;
  const origEnv = process.env.NODE_ENV;

  beforeEach(() => {
    jsonMock = vi.fn();
    statusMock = vi.fn().mockReturnValue({ json: jsonMock });
    mockReq = { method: 'POST', originalUrl: '/api/orders' };
    mockRes = {
      status: statusMock,
      json: jsonMock,
      getHeader: vi.fn().mockReturnValue('req-123'),
    };
    nextMock = vi.fn();
  });

  afterEach(() => {
    process.env.NODE_ENV = origEnv;
    vi.restoreAllMocks();
  });

  it('notFoundHandler returns 404 JSON', () => {
    notFoundHandler(mockReq as Request, mockRes as Response);
    expect(statusMock).toHaveBeenCalledWith(404);
    expect(jsonMock).toHaveBeenCalledWith({ error: 'Endpoint tidak ditemukan' });
  });

  it('errorHandler returns 400 on malformed JSON SyntaxError with body property', () => {
    const syntaxErr = Object.assign(new SyntaxError('Unexpected token'), { body: '{bad' });
    errorHandler(syntaxErr, mockReq as Request, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(400);
    expect(jsonMock).toHaveBeenCalledWith({
      error: 'Format JSON pada request body tidak valid',
    });
  });

  it('errorHandler formats ZodError issues with status 400', () => {
    const parsed = z.object({ name: z.string() }).safeParse({});
    if (parsed.success) expect.unreachable();
    errorHandler(parsed.error, mockReq as Request, mockRes as Response, nextMock);
    expect(statusMock).toHaveBeenCalledWith(400);
    expect(jsonMock).toHaveBeenCalledWith({
      error: 'Validasi gagal',
      details: parsed.error.issues,
    });
  });

  it('errorHandler returns AppError statusCode and masks 500 error details in production', () => {
    errorHandler(
      new AppError(422, 'Tidak valid', { field: 'photo' }),
      mockReq as Request,
      mockRes as Response,
      nextMock,
    );
    expect(statusMock).toHaveBeenCalledWith(422);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    process.env.NODE_ENV = 'production';
    errorHandler(
      new Error('secret db connection string'),
      mockReq as Request,
      mockRes as Response,
      nextMock,
    );

    expect(statusMock).toHaveBeenCalledWith(500);
    expect(jsonMock).toHaveBeenLastCalledWith({
      error: 'Terjadi kesalahan internal pada server',
    });
    expect(errSpy).toHaveBeenCalled();

    errorHandler(
      new AppError(500, 'raw supabase detail', { trace: 'secret' }),
      mockReq as Request,
      mockRes as Response,
      nextMock,
    );
    expect(statusMock).toHaveBeenLastCalledWith(500);
    expect(jsonMock).toHaveBeenLastCalledWith({
      error: 'Internal Server Error',
    });
  });

  it('mapRpcError maps PostgreSQL codes & messages to semantic 404/409/422/400 status codes', () => {
    expect(mapRpcError({ code: '23505', message: 'duplicate key' }).statusCode).toBe(409);
    expect(mapRpcError({ message: 'Order tidak ditemukan' }).statusCode).toBe(404);
    expect(mapRpcError({ message: 'Driver masih memiliki trip ONGOING' }).statusCode).toBe(409);
    expect(mapRpcError({ message: 'Backorder sudah pernah dibuat' }).statusCode).toBe(409);
    expect(mapRpcError({ message: 'Stok inventory Warehouse tidak mencukupi' }).statusCode).toBe(
      422,
    );
    expect(mapRpcError({ message: 'Order harus berstatus PENDING' }).statusCode).toBe(422);
    expect(mapRpcError({ message: 'Kesalahan input lain' }).statusCode).toBe(400);
  });

  it('errorHandler returns 415 for encoding.unsupported and 413 for entity.too.large', () => {
    errorHandler(
      { type: 'encoding.unsupported', status: 415 },
      mockReq as Request,
      mockRes as Response,
      nextMock,
    );
    expect(statusMock).toHaveBeenCalledWith(415);

    errorHandler(
      { type: 'entity.too.large', status: 413 },
      mockReq as Request,
      mockRes as Response,
      nextMock,
    );
    expect(statusMock).toHaveBeenLastCalledWith(413);
  });

  it('rejects Brotli-compressed request body with 415 when inflate: false', async () => {
    const testApp = express();
    testApp.use(express.json({ limit: '1mb', inflate: false }));
    testApp.post('/test', (req, res) => res.json({ body: req.body }));
    testApp.use(errorHandler);

    const res = await request(testApp)
      .post('/test')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'br')
      .send('malformed-brotli-payload');

    expect(res.status).toBe(415);
    expect(res.body.error).toContain('Content-Encoding');
  });
});
