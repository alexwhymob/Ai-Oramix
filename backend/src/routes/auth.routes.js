import { Router } from 'express';
import { impersonate, stopImpersonation, confirmMfa, forgotPassword, login, logout, me, refresh, resetPassword, setupMfa, turnOffMfa, verifyMfa } from '../controllers/auth.controller.js';
import { authMiddleware, requireRoles } from '../middlewares/auth.middleware.js';
import { getUserFromToken } from '../services/auth.service.js';
import { ACCESS_COOKIE_NAME, parseCookies } from '../services/authCookies.service.js';
import { createRateLimiter } from '../middlewares/security.middleware.js';

export const authRouter = Router();

authRouter.post('/login', createRateLimiter({ max: 10 }), login);
authRouter.post('/mfa/verify', createRateLimiter({ max: 10 }), verifyMfa);
// Internal users must be provisioned through the authenticated admin invite flow.
// Customer registration uses the public assessment flow, not this endpoint.
authRouter.post('/register', createRateLimiter({ max: 5 }), (_req, res) => {
  res.status(403).json({
    error: 'registration_disabled',
    message: 'Account registration is available by invitation only.'
  });
});
authRouter.post('/forgot-password', createRateLimiter({ max: 10 }), forgotPassword);
authRouter.post('/reset-password', resetPassword);
authRouter.post('/refresh', refresh);
authRouter.post('/impersonate', authMiddleware, requireRoles(['admin']), impersonate);
// Authenticate the original administrator even if the temporary access has expired.
authRouter.post('/impersonate/stop', authOriginalAdmin, stopImpersonation);
authRouter.get('/me', authMiddleware, me);
authRouter.post('/logout', logout);
authRouter.get('/mfa/setup', authMiddleware, requireRoles(['admin']), setupMfa);
authRouter.post('/mfa/confirm', authMiddleware, requireRoles(['admin']), confirmMfa);
authRouter.post('/mfa/disable', authMiddleware, requireRoles(['admin']), turnOffMfa);

async function authOriginalAdmin(req, _res, next) {
  try {
    const token = parseCookies(req)[ACCESS_COOKIE_NAME];
    if (!token) throw Object.assign(new Error('Authentication required'), { status: 401 });
    req.user = await getUserFromToken(token);
    if (req.user.role !== 'admin') throw Object.assign(new Error('Forbidden'), { status: 403 });
    next();
  } catch (error) { next(error); }
}
