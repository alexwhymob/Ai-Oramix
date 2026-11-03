import { getUserFromToken } from '../services/auth.service.js';
import { ACCESS_COOKIE_NAME, parseCookies } from '../services/authCookies.service.js';
import { resolveImpersonation } from '../services/impersonation.service.js';
import { IMPERSONATION_COOKIE_NAME } from '../services/authCookies.service.js';
import { withSpan } from '../telemetry/tracing.js';

export async function authMiddleware(req, _res, next) {
  try {
    const token = extractBearerToken(req.headers.authorization) || parseCookies(req)[ACCESS_COOKIE_NAME];
    if (!token) {
      const error = new Error('Authentication required');
      error.status = 401;
      error.code = 'auth_required';
      throw error;
    }

    req.user = await withSpan('auth.verify', { 'app.auth.required': true }, () => getUserFromToken(token));
    const impersonation = parseCookies(req)[IMPERSONATION_COOKIE_NAME];
    if (impersonation) {
      req.adminUser = req.user;
      req.user = await resolveImpersonation(req.adminUser, impersonation);
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuthMiddleware(req, _res, next) {
  try {
    const token = extractBearerToken(req.headers.authorization) || parseCookies(req)[ACCESS_COOKIE_NAME];
    if (token) {
      req.user = await withSpan('auth.verify', { 'app.auth.required': false }, () => getUserFromToken(token));
      const impersonation = parseCookies(req)[IMPERSONATION_COOKIE_NAME];
      if (impersonation) {
        req.adminUser = req.user;
        req.user = await resolveImpersonation(req.adminUser, impersonation);
      }
    }
  } catch (error) {
    if (req.adminUser) return next(error);
    req.user = null;
  }

  next();
}

export function requireRoles(roles) {
  return (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      const error = new Error('Forbidden');
      error.status = 403;
      error.code = 'forbidden';
      next(error);
      return;
    }

    next();
  };
}

function extractBearerToken(authorizationHeader) {
  if (!authorizationHeader) return null;
  const [scheme, token] = authorizationHeader.split(' ');
  return scheme === 'Bearer' && token ? token : null;
}
