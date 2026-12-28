import type { NextFunction, Request, Response } from 'express';
import { IdempotencyKey } from '../models/index.js';
import { actor } from '../utils/context.js';
import { conflict } from '../utils/errors.js';

/** A double click or network retry with the same Idempotency-Key gets the first response back instead of a second record. */
export async function idempotent(req: Request, res: Response, next: NextFunction) {
  const h = req.get('Idempotency-Key');
  if (!h || req.method !== 'POST') return next();
  const key = `${actor().id}:${req.originalUrl}:${h.slice(0, 80)}`;
  try { await IdempotencyKey.create({ key, expiresAt: new Date(Date.now() + 86400000) }); } catch (e: any) {
    if (e.code !== 11000) throw e;
    const x = await IdempotencyKey.findOne({ key }).lean() as any;
    if (x?.statusCode) return void res.status(x.statusCode).json(x.body);
    throw conflict('This request is already being processed');
  }
  const json = res.json.bind(res);
  res.json = (body: any) => {
    const ok = res.statusCode < 400;
    void (ok ? IdempotencyKey.updateOne({ key }, { statusCode: res.statusCode, body: JSON.parse(JSON.stringify(body)) }) : IdempotencyKey.deleteOne({ key })).catch(console.error).finally(() => json(body));
    return res;
  };
  next();
}
