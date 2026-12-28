import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import { authenticate } from '../middleware/auth.js';
import { RefreshToken, User } from '../models/index.js';
import { audit } from '../services/core.js';
import { actor } from '../utils/context.js';
import { AppError, bad } from '../utils/errors.js';

export const authRouter = Router();
const COOKIE = 'hfi_refresh'; const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const cookie = { httpOnly: true, sameSite: 'strict' as const, secure: env.COOKIE_SECURE === 'true', path: '/api/auth' };
const limiter = rateLimit({ windowMs: 15 * 60000, limit: env.NODE_ENV === 'test' ? 10000 : 30, standardHeaders: true, legacyHeaders: false, message: { message: 'Too many attempts. Try again in 15 minutes.' } });
const DUMMY = bcrypt.hashSync(randomUUID(), 10);

const view = (u: any) => ({ _id: u._id, name: u.name, email: u.email, phone: u.phone, role: { key: u.role.key, name: u.role.name }, permissions: u.role.permissions, mustChangePassword: !!u.mustChangePassword });
const access = (u: any) => jwt.sign({ ver: u.tokenVersion }, env.JWT_ACCESS_SECRET, { subject: String(u._id), expiresIn: env.ACCESS_TOKEN_MINUTES * 60, algorithm: 'HS256' });
async function issueRefresh(res: Response, user: any, family: string = randomUUID()) {
  const t = randomBytes(48).toString('base64url'); const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86400000);
  await RefreshToken.create({ user, tokenHash: hash(t), family, expiresAt }); res.cookie(COOKIE, t, { ...cookie, expires: expiresAt });
}

authRouter.post('/login', limiter, async (req, res) => {
  const b = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200) }).parse(req.body);
  const u = await User.findOne({ email: b.email }).select('+passwordHash').populate('role'); const wrong = new AppError(401, 'Email or password is incorrect');
  const ok = await bcrypt.compare(b.password, u?.passwordHash ?? DUMMY);
  if (!u || !u.isActive) throw wrong;
  if (u.lockedUntil && u.lockedUntil > new Date()) throw new AppError(429, 'This account is locked for 15 minutes after too many failed attempts');
  if (!ok) {
    const n = await User.findOneAndUpdate({ _id: u._id }, { $inc: { failedLogins: 1 } }, { returnDocument: 'after' });
    if (n.failedLogins >= 5) { await User.updateOne({ _id: u._id }, { failedLogins: 0, lockedUntil: new Date(Date.now() + 15 * 60000) }); await audit('lock', 'User', u, { summary: 'Locked after 5 failed sign-ins' }); }
    throw wrong;
  }
  await User.updateOne({ _id: u._id }, { failedLogins: 0, lastLoginAt: new Date(), $unset: { lockedUntil: 1 } });
  await issueRefresh(res, u._id); res.json({ accessToken: access(u), user: view(u) });
});
authRouter.post('/refresh', async (req, res) => {
  const t = req.cookies?.[COOKIE]; const gone = () => { res.clearCookie(COOKIE, cookie); return new AppError(401, 'Please sign in'); };
  if (!t) throw new AppError(401, 'Please sign in');
  const r = await RefreshToken.findOne({ tokenHash: hash(t) }); if (!r || r.expiresAt < new Date()) throw gone();
  // A used token arriving late means it was copied: end every session in that chain. Ten seconds covers two tabs refreshing together.
  if (r.usedAt && Date.now() - r.usedAt.getTime() > 10000) { await RefreshToken.deleteMany({ family: r.family }); throw gone(); }
  const u = await User.findById(r.user).populate('role'); if (!u?.isActive) throw gone();
  if (!r.usedAt) await RefreshToken.updateOne({ _id: r._id }, { usedAt: new Date() });
  await issueRefresh(res, u._id, r.family); res.json({ accessToken: access(u), user: view(u) });
});
authRouter.post('/logout', async (req, res) => {
  const t = req.cookies?.[COOKIE]; if (t) { const r = await RefreshToken.findOne({ tokenHash: hash(t) }); if (r) await RefreshToken.deleteMany({ family: r.family }); }
  res.clearCookie(COOKIE, cookie).json({ ok: true });
});
authRouter.get('/me', authenticate, async (_req, res) => { res.json(view(await User.findById(actor().id).populate('role'))); });
authRouter.post('/change-password', authenticate, limiter, async (req, res) => {
  const b = z.object({ currentPassword: z.string().max(200), newPassword: z.string().min(10, 'Use at least 10 characters').max(72).regex(/[A-Za-z]/, 'Include a letter').regex(/\d/, 'Include a number') }).parse(req.body);
  const u = await User.findById(actor().id).select('+passwordHash').populate('role');
  if (!(await bcrypt.compare(b.currentPassword, u.passwordHash))) throw bad('Current password is incorrect');
  if (b.currentPassword === b.newPassword) throw bad('Choose a password you have not just used');
  u.passwordHash = await bcrypt.hash(b.newPassword, 12); u.mustChangePassword = false; u.tokenVersion += 1; await u.save();
  await RefreshToken.deleteMany({ user: u._id }); await issueRefresh(res, u._id); await audit('change password', 'User', u); res.json({ accessToken: access(u), user: view(u) });
});
