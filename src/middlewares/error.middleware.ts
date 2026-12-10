import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function mapRpcError(
  error: { message?: string; code?: string } | null | undefined,
  fallbackMessage = 'Permintaan tidak dapat diproses',
): AppError {
  const msg = error?.message || fallbackMessage;

  if (error?.code === '23505') {
    return new AppError(409, msg);
  }
  if (/tidak ditemukan/i.test(msg)) {
    return new AppError(404, msg);
  }
  if (
    /sudah pernah|sudah ada|sudah dibatalkan|sudah diverifikasi|sudah dikonfirmasi|sudah diselesaikan|masih memiliki trip ongoing|masih digunakan pada trip ongoing|sedang dipakai|sedang terdaftar/i.test(
      msg,
    )
  ) {
    return new AppError(409, msg);
  }
  if (
    /harus berstatus|hanya dapat|hanya bisa|tidak mencukupi|wajib disertakan|harus 100%|melebihi|minimal 1|tidak dapat|belum/i.test(
      msg,
    )
  ) {
    return new AppError(422, msg);
  }
  return new AppError(400, msg);
}

export const notFoundHandler = (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan' });
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const errorHandler = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    const isProd = process.env.NODE_ENV === 'production';
    if (err.statusCode >= 500) {
      const requestId = res.getHeader('X-Request-Id');
      // eslint-disable-next-line no-console
      console.error(
        `[AppError ${err.statusCode}] ${req.method} ${req.originalUrl} requestId=${requestId}`,
        err.message,
      );
    }
    return res.status(err.statusCode).json({
      error: isProd && err.statusCode >= 500 ? 'Internal Server Error' : err.message,
      ...(err.details !== undefined && !(isProd && err.statusCode >= 500)
        ? { details: err.details }
        : {}),
    });
  }

  if (
    err instanceof ZodError ||
    (err && typeof err === 'object' && 'name' in err && err.name === 'ZodError')
  ) {
    const issues = (err as { issues?: unknown }).issues;
    return res.status(400).json({
      error: 'Validasi gagal',
      details: issues,
    });
  }

  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Format JSON pada request body tidak valid' });
  }

  if (err && typeof err === 'object' && 'type' in err) {
    const errType = (err as { type?: unknown }).type;
    if (errType === 'encoding.unsupported') {
      return res
        .status(415)
        .json({ error: 'Content-Encoding terkompresi pada request body tidak didukung' });
    }
    if (errType === 'entity.too.large') {
      return res.status(413).json({ error: 'Ukuran request body melebihi batas maksimal 1 MB' });
    }
  }

  const requestId = res.getHeader('X-Request-Id');
  // eslint-disable-next-line no-console
  console.error(`[Unhandled Error] ${req.method} ${req.originalUrl} requestId=${requestId}`, err);

  const isProd = process.env.NODE_ENV === 'production';
  const message =
    !isProd && err instanceof Error ? err.message : 'Terjadi kesalahan internal pada server';

  return res.status(500).json({ error: message });
};
