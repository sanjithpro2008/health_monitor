import cors from 'cors';
import express from 'express';
import { env } from './config/env';
import { errorHandler, notFound } from './middleware/errorHandler';
import { requestLogger } from './middleware/common';
import { router } from './routes';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');

  // CORS for the Bolt frontend (any origin by default; set CORS_ORIGINS to restrict).
  app.use(cors(env.corsOrigins.includes('*') ? {} : { origin: env.corsOrigins }));
  // ECG batches are small (<= 500 samples); keep the limit tight.
  app.use(express.json({ limit: '256kb' }));
  app.use(requestLogger);

  app.use('/api', router);
  app.get('/', (_req, res) => {
    res.json({ service: 'ruralcare-backend', docs: 'See README.md', health: '/api/health', websocket: '/ws' });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
