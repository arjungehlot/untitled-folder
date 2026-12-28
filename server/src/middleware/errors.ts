import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export function errorHandler(e: any, _req: Request, res: Response, _next: NextFunction) {
  if (e instanceof ZodError) {
    const issues = e.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return void res.status(400).json({ message: issues[0] ? `${issues[0].path ? `${issues[0].path}: ` : ''}${issues[0].message}` : 'Invalid data', details: issues });
  }
  if (e instanceof AppError) return void res.status(e.status).json({ message: e.message, details: e.details });
  if (e?.code === 11000) return void res.status(409).json({ message: `A record with this ${Object.keys(e.keyPattern ?? { value: 1 }).join(' and ')} already exists` });
  if (e?.name === 'CastError') return void res.status(400).json({ message: `Invalid ${e.path}` });
  if (e?.name === 'ValidationError') return void res.status(400).json({ message: Object.values<any>(e.errors)[0]?.message ?? 'Invalid data' });
  if (e?.name === 'VersionError' || e?.hasErrorLabel?.('TransientTransactionError')) return void res.status(409).json({ message: 'Someone else changed this record at the same moment. Reload it and try again.' });
  if (e?.type === 'entity.parse.failed' || e?.type === 'entity.too.large') return void res.status(e.status).json({ message: 'The request body could not be read' });
  console.error(e);
  res.status(500).json({ message: 'Something went wrong on the server', ...(env.NODE_ENV === 'development' ? { details: String(e?.message) } : {}) });
}
