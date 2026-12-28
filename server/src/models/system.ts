import { Schema } from 'mongoose';
import { define, num, ref, reqDate, reqStr, status, str, sub } from './base.js';

export const Role = define('Role', { key: { ...reqStr, unique: true }, name: reqStr, permissions: [String], isSystem: Boolean });
export const User = define('User', {
  name: reqStr, email: { ...reqStr, lowercase: true, unique: true }, phone: str,
  passwordHash: { type: String, required: true, select: false },
  role: ref('Role', true), isActive: { type: Boolean, default: true },
  mustChangePassword: Boolean, failedLogins: num(), lockedUntil: Date, lastLoginAt: Date, tokenVersion: num(),
});
export const RefreshToken = define('RefreshToken', {
  user: ref('User', true), tokenHash: { ...reqStr, unique: true }, family: reqStr, expiresAt: reqDate, usedAt: Date,
}, [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }], [{ family: 1 }]]);
export const Setting = define('Setting', { key: { ...reqStr, unique: true }, value: Schema.Types.Mixed });
export const Counter = define('Counter', { key: { ...reqStr, unique: true }, seq: num() });
export const IdempotencyKey = define('IdempotencyKey', {
  key: { ...reqStr, unique: true }, statusCode: Number, body: Schema.Types.Mixed, expiresAt: reqDate,
}, [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]]);
export const AuditLog = define('AuditLog', {
  user: ref('User'), userName: str, role: str, ip: str, action: { ...reqStr, index: true }, entity: { ...reqStr, index: true },
  entityId: { type: String, index: true }, refNo: str, summary: str, before: Schema.Types.Mixed, after: Schema.Types.Mixed,
}, [[{ createdAt: -1 }]]);
export const Notification = define('Notification', {
  title: reqStr, message: str, severity: status(['info', 'success', 'warning', 'critical']), link: str,
  permission: { type: String, index: true }, user: ref('User'), readBy: [ref('User')], dedupeKey: { type: String, index: true },
}, [[{ createdAt: -1 }]]);
export const Approval = define('Approval', {
  docType: { ...reqStr, index: true }, docId: { type: Schema.Types.ObjectId, required: true }, refNo: reqStr, title: str, amount: num(), reason: str,
  permission: reqStr, status: status(['pending', 'approved', 'rejected', 'cancelled']),
  requestedBy: ref('User'), requestedByName: str, decidedBy: ref('User'), decidedByName: str, decidedAt: Date, remarks: str, link: str,
}, [[{ docType: 1, docId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } }]]);

export const address = sub({ line: str, city: str, district: str, province: str }, false);
