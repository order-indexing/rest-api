import rateLimit from 'express-rate-limit';

const skipInTests = () => process.env.NODE_ENV === 'test';

// Rate limiter global untuk seluruh endpoint /api/*
export const globalApiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  message: {
    error: 'Terlalu banyak permintaan dari IP ini. Silakan coba lagi beberapa saat kemudian.',
  },
});

// Rate limiter ketat untuk endpoint autentikasi (anti brute-force / spam registrasi)
export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  message: {
    error: 'Terlalu banyak percobaan autentikasi. Silakan coba lagi setelah 15 menit.',
  },
});

// Rate limiter khusus untuk endpoint pembuatan signed upload URL
export const imageUploadRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 menit
  max: 30, // Batasi 30 request per 15 menit per IP
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTests,
  message: {
    error:
      'Terlalu banyak permintaan pembuatan upload URL. Silakan coba lagi beberapa saat kemudian.',
  },
});
