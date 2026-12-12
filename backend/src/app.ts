import { randomUUID } from 'node:crypto';
import compression from 'compression';
import cors from 'cors';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import helmet from 'helmet';
import { pingDatabase } from './shared/db.js';
import { createLogger, type Logger } from './shared/logger.js';
import { createErrorHandler, notFoundHandler } from './shared/middleware/errorHandler.js';
import { createRateLimit } from './shared/middleware/rateLimit.js';

export interface CreateAppOptions {
  nodeEnv?: string;
  corsOrigins?: string[];
  logger?: Logger;
  isShuttingDown?: () => boolean;
  checkDatabaseReady?: () => Promise<boolean>;
  readRateLimit?: RequestHandler;
  registerRoutes?: (app: Express) => void;
}

const ALLOWED_CORS_HEADERS = ['Content-Type', 'Authorization', 'X-CSRF-Token', 'Idempotency-Key'];

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const nodeEnv = options.nodeEnv ?? process.env['NODE_ENV'] ?? 'development';
  const logger = options.logger ?? createLogger();
  const isShuttingDown = options.isShuttingDown ?? (() => false);
  const checkDatabaseReady = options.checkDatabaseReady ?? pingDatabase;
  const rawCorsOrigins =
    options.corsOrigins ??
    (process.env['CORS_ORIGIN']
      ? process.env['CORS_ORIGIN'].split(',')
      : ['http://localhost:5173']);
  const allowedOrigins = new Set(
    rawCorsOrigins.map((origin) => origin.trim().replace(/\/+$/, '')).filter((o) => o.length > 0),
  );

  const corsOptions: cors.CorsOptions = {
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin.replace(/\/+$/, ''))) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ALLOWED_CORS_HEADERS,
    exposedHeaders: ['X-Request-Id'],
    maxAge: 86400,
  };

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(cors(corsOptions));
  app.options('/{*splat}', cors(corsOptions));
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(compression());

  app.use((req: Request, res: Response, next: NextFunction) => {
    const incomingId = req.header('x-request-id');
    const requestId = incomingId && incomingId.trim().length > 0 ? incomingId.trim() : randomUUID();
    res.locals['requestId'] = requestId;
    res.setHeader('X-Request-Id', requestId);

    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const routePath = (req.originalUrl || req.url).split('?')[0] ?? req.path;
      logger.info('Request completed', {
        requestId,
        method: req.method,
        route: routePath,
        status: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    });

    next();
  });

  app.use(
    express.json({
      limit: '100kb',
      type: (req) => {
        if (req.method === 'GET' || req.method === 'HEAD') {
          return false;
        }
        if (req.method === 'DELETE' && !req.headers['content-type']) {
          return false;
        }
        const contentType = req.headers['content-type'] ?? '';
        return contentType.includes('application/json') || contentType.includes('+json');
      },
    }),
  );

  app.get('/health', (_req: Request, res: Response) => {
    res.status(200).json({
      success: true,
      message: 'Event Ticket API is running',
      environment: nodeEnv,
    });
  });

  app.get('/api/health/live', (_req: Request, res: Response) => {
    res.status(200).json({ status: 'ok' });
  });

  app.get('/api/health/ready', async (_req: Request, res: Response) => {
    if (isShuttingDown()) {
      res.status(503).json({ status: 'draining' });
      return;
    }

    let dbReady = false;
    try {
      dbReady = await checkDatabaseReady();
    } catch {
      dbReady = false;
    }

    if (!dbReady) {
      res.status(503).json({ status: 'unavailable' });
      return;
    }

    res.status(200).json({ status: 'ready' });
  });

  const readRateLimit =
    options.readRateLimit ??
    createRateLimit({
      windowMs: 60 * 1000,
      max: 120,
    });
  app.use('/api', readRateLimit);

  if (options.registerRoutes) {
    options.registerRoutes(app);
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}

export const app = createApp();
