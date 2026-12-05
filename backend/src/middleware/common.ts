import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { ZodTypeAny, z } from 'zod';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { HttpError } from './errorHandler';

/** Validates req.body with a zod schema and replaces it with the parsed, normalised value. */
export function validateBody<S extends ZodTypeAny>(schema: S): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      const details = result.error.issues.map((i) => ({ field: i.path.join('.') || '(body)', message: i.message }));
      const message = details.map((d) => (d.field === '(body)' ? d.message : `${d.field}: ${d.message}`)).join('; ');
      next(new HttpError(400, message, details));
      return;
    }
    req.body = result.data as z.infer<S>;
    next();
  };
}

/** Converts top-level camelCase body keys to snake_case so both styles are accepted. */
export const snakeCaseBody: RequestHandler = (req, _res, next) => {
  const body = req.body as unknown;
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
      out[key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)] = value;
    }
    req.body = out;
  }
  next();
};

/** Optional shared-secret check for ESP32 endpoints (enabled when DEVICE_API_KEY is set). */
export const requireDeviceKey: RequestHandler = (req, _res, next) => {
  if (!env.deviceApiKey) {
    next();
    return;
  }
  if (req.header('x-api-key') === env.deviceApiKey) {
    next();
    return;
  }
  next(new HttpError(401, 'Missing or invalid x-api-key header'));
};

const QUIET_PATHS = ['/api/device/ecg'];

export const requestLogger: RequestHandler = (req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    const quiet = QUIET_PATHS.some((p) => req.originalUrl.startsWith(p));
    const line = `${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - started} ms)`;
    if (res.statusCode >= 500) logger.error(line);
    else if (res.statusCode >= 400) logger.warn(line);
    else if (quiet) logger.debug(line);
    else logger.info(line);
  });
  next();
};
