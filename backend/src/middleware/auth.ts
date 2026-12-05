import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { authenticateToken } from '../services/authService';
import type { AuthUser, Role } from '../types';
import { HttpError } from './errorHandler';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

function bearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/** Requires a valid login token. Sets req.user. */
export const requireAuth: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  const token = bearerToken(req);
  const user = token ? authenticateToken(token) : null;
  if (!user) {
    next(new HttpError(401, 'Authentication required. Please sign in again.'));
    return;
  }
  req.user = user;
  next();
};

/**
 * Requires a login token AND one of the given roles. Enforced on the server, so hiding a menu item
 * in the frontend is never the only protection.
 */
export function requireRole(...roles: Role[]): RequestHandler[] {
  const check: RequestHandler = (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      next(new HttpError(403, `This action is not allowed for your role (${req.user?.role ?? 'unknown'})`));
      return;
    }
    next();
  };
  return [requireAuth, check];
}
