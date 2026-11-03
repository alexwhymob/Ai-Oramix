import jwt from 'jsonwebtoken';
import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { sanitizeUser, requireJwtSecret } from './auth.service.js';

function secret() {
  requireJwtSecret();
  return createHmac('sha256', env.JWT_SECRET).update('oramix impersonation v1').digest();
}

export async function startImpersonation(admin, targetId) {
  if (admin.role !== 'admin' || admin.impersonation) throw failure('Forbidden', 403);
  const target = await User.findOne({ id: targetId });
  if (!target || !target.active || target.id === admin.id || target.role === 'admin') throw failure('Active non-admin user not found', 404);
  const token = jwt.sign({ admin: admin.id, target: target.id, version: target.auth_token_version || 0 }, secret(), { expiresIn: '30m' });
  return { token, target: sanitizeUser(target) };
}

export async function resolveImpersonation(admin, token) {
  let payload;
  try { payload = jwt.verify(token, secret()); } catch { throw failure('Temporary access has expired. Return to the administrator account.', 403); }
  if (admin.role !== 'admin' || payload.admin !== admin.id) throw failure('Temporary access is no longer valid', 403);
  const target = await User.findOne({ id: payload.target });
  if (!target || !target.active || target.role === 'admin' || (target.auth_token_version || 0) !== payload.version) throw failure('Temporary access is no longer valid', 403);
  return { ...sanitizeUser(target), impersonation: { admin_id: admin.id, expires_at: new Date(payload.exp * 1000).toISOString() } };
}

function failure(message, status) { return Object.assign(new Error(message), { status, code: 'impersonation_invalid' }); }
