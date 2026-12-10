import crypto from 'crypto';
import express from 'express';
import dotenv from 'dotenv';
import './config/firebase';
import { errorHandler, notFoundHandler } from './middlewares/error.middleware';
import { globalApiRateLimiter } from './middlewares/rate-limit.middleware';

dotenv.config();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const rawCorsOrigins = process.env.CORS_ORIGINS?.trim();
const isWildcardCors = !rawCorsOrigins || rawCorsOrigins === '*';
const allowedOrigins = isWildcardCors
  ? []
  : rawCorsOrigins
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);

if (process.env.NODE_ENV === 'production' && isWildcardCors) {
  // eslint-disable-next-line no-console
  console.warn(
    'CORS_ORIGINS is wildcard or unset in production. Set an explicit origin allowlist.',
  );
}

// Correlation ID, API version & baseline HTTP security headers (zero extra dependencies)
app.use((req, res, next) => {
  const incomingId = req.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && /^[a-zA-Z0-9._-]{1,64}$/.test(incomingId)
      ? incomingId
      : crypto.randomUUID();

  res.setHeader('X-Request-Id', requestId);
  res.setHeader('X-API-Version', '1.0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Native CORS middleware
app.use((req, res, next) => {
  const origin = req.headers.origin;

  if (isWildcardCors) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  } else {
    res.setHeader('Vary', 'Origin');
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Request-Id');

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});

app.use(express.json({ limit: '1mb', inflate: false }));
app.use('/api/v1', globalApiRateLimiter);

import authRoutes from './modules/auth/auth.route';
import userRoutes from './modules/users/user.route';
import notificationsRoutes from './modules/notifications/notifications.route';
import deliveryLocationRoutes from './modules/delivery-locations/delivery-location.route';
import counterRoutes from './modules/counters/counter.route';
import roleRoutes from './modules/roles/role.route';
import boxRoutes from './modules/boxes/box.route';
import fleetVehicleRoutes from './modules/fleet-vehicles/fleet-vehicle.route';
import inventoryItemRoutes from './modules/inventory-items/inventory-item.route';
import vehicleRoutes from './modules/vehicles/vehicle.route';
import filmProductRoutes from './modules/film-products/film-product.route';
import packageRoutes from './modules/packages/package.route';
import orderRoutes from './modules/orders/order.route';
import deliveryRoutes from './modules/deliveries/delivery.route';
import receivingRoutes from './modules/receivings/receiving.route';
import materialReturnRoutes from './modules/material-returns/material-return.route';
import inventoryComplaintRoutes from './modules/inventory-complaints/inventory-complaint.route';
import attachmentRoutes from './modules/attachments/attachment.route';
import auditLogRoutes from './modules/audit-logs/audit-log.route';

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    env: process.env.NODE_ENV || 'development',
    version: '1.0',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// Register routes (19 modules)
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/roles', roleRoutes);
app.use('/api/v1/notifications', notificationsRoutes);
app.use('/api/v1/delivery-locations', deliveryLocationRoutes);
app.use('/api/v1/counters', counterRoutes);
app.use('/api/v1/boxes', boxRoutes);
app.use('/api/v1/fleet-vehicles', fleetVehicleRoutes);
app.use('/api/v1/inventory-items', inventoryItemRoutes);
app.use('/api/v1/vehicles', vehicleRoutes);
app.use('/api/v1/film-products', filmProductRoutes);
app.use('/api/v1/packages', packageRoutes);
app.use('/api/v1/orders', orderRoutes);
app.use('/api/v1/deliveries', deliveryRoutes);
app.use('/api/v1/receivings', receivingRoutes);
app.use('/api/v1/material-returns', materialReturnRoutes);
app.use('/api/v1/inventory-complaints', inventoryComplaintRoutes);
app.use('/api/v1/attachments', attachmentRoutes);
app.use('/api/v1/audit-logs', auditLogRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  const port = process.env.PORT ? Number(process.env.PORT) : 3000;
  const server = app.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Server listening on port ${port}`);
  });

  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

export default app;
