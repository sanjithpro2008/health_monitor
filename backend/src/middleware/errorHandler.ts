import type { ErrorRequestHandler, RequestHandler } from 'express';
import { logger } from '../config/logger';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** HTTP status text must be printable ASCII; the frontend shows it in its error messages. */
function safeStatusMessage(message: string): string {
  return message.replace(/[^\x20-\x7E]/g, ' ').slice(0, 120);
}

export const notFound: RequestHandler = (req, res) => {
  res.statusMessage = 'Not Found';
  res.status(404).json({ error: 'NotFound', message: `No route for ${req.method} ${req.path}` });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.statusMessage = safeStatusMessage(err.message);
    res.status(err.status).json({
      error: err.status === 400 ? 'ValidationError' : err.status === 404 ? 'NotFound' : 'RequestError',
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
    return;
  }

  // express.json() failures (malformed JSON, body too large)
  const status = (err as { status?: number }).status;
  if (status === 400 || status === 413) {
    const message = status === 413 ? 'Request body too large' : 'Request body is not valid JSON';
    res.statusMessage = message;
    res.status(status).json({ error: 'BadRequest', message });
    return;
  }

  logger.error(`Unhandled error on ${req.method} ${req.originalUrl}`, err);
  res.statusMessage = 'Internal Server Error';
  res.status(500).json({ error: 'InternalError', message: 'Unexpected server error' });
};
