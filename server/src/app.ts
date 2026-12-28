import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { resourceRouter } from './controllers/resource.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler } from './middleware/errors.js';
import { idempotent } from './middleware/idempotency.js';
import { authRouter } from './routes/auth.js';
import { RESOURCES } from './routes/resources.js';
import { systemRouter } from './routes/system.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY); app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { frameSrc: ["'self'", 'blob:'], objectSrc: ["'none'"], upgradeInsecureRequests: env.COOKIE_SECURE === 'true' ? [] : null } } }));
  app.use(cors({ origin: env.CLIENT_ORIGIN.split(','), credentials: true, exposedHeaders: ['Content-Disposition'] }));
  app.use(express.json({ limit: '500kb' })); app.use(cookieParser());
  app.get('/api/health', (_q, res) => { const ok = mongoose.connection.readyState === 1; res.status(ok ? 200 : 503).json({ ok }); });
  app.use('/api', rateLimit({ windowMs: 60000, limit: env.NODE_ENV === 'test' ? 1e6 : 600, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many requests. Please slow down.' } }));
  app.use('/api', (_q, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use('/api/auth', authRouter);
  app.use('/api', authenticate, idempotent, systemRouter);
  for (const r of RESOURCES) app.use(`/api/${r.path}`, resourceRouter(r));
  app.use('/api', (_q, res) => { res.status(404).json({ message: 'Not found' }); });
  // In production the API also serves the built React app.
  const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (existsSync(web)) { app.use(express.static(web, { index: false, maxAge: '1h' })); app.get(/.*/, (_q, res) => { res.set('Cache-Control', 'no-cache').sendFile(path.join(web, 'index.html')); }); }
  app.use(errorHandler);
  return app;
}
