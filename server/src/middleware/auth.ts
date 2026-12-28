import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { can, runAs, type Actor } from '../utils/context.js';
import { AppError, forbidden } from '../utils/errors.js';

const PASSWORD_ROUTES = ['/api/auth/me', '/api/auth/change-password', '/api/auth/logout'];

/** The role is read from the database on every request, so a changed permission or a disabled user takes effect at once. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const token = req.headers.authorization?.replace(/^Bearer /, '');
  if (!token) throw new AppError(401, 'Please sign in');
  let p: any;
  try { p = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }); } catch { throw new AppError(401, 'Your session has expired'); }
  const u = await User.findById(p.sub).populate('role').lean() as any;
  if (!u?.isActive || u.tokenVersion !== p.ver) throw new AppError(401, 'Your session has expired');
  if (u.mustChangePassword && !PASSWORD_ROUTES.includes(req.originalUrl.split('?')[0])) throw new AppError(403, 'Change your password to continue', { code: 'PASSWORD_CHANGE_REQUIRED' });
  const a: Actor = { id: String(u._id), name: u.name, roleKey: u.role.key, permissions: u.role.permissions, ip: req.ip };
  runAs(a, () => next());
}
export const allow = (...perms: string[]) => (_req: Request, _res: Response, next: NextFunction) => {
  if (!perms.some((p) => can(p))) throw forbidden();
  next();
};
