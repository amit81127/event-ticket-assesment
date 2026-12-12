import { createApp } from './app.js';
import { parseEnv } from './config/index.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { createBookingRouter } from './modules/bookings/booking.routes.js';
import { MongooseBookingRepository } from './modules/bookings/booking.repository.js';
import { BookingService } from './modules/bookings/booking.service.js';
import { createEventRouter } from './modules/events/event.routes.js';
import { MongooseEventRepository } from './modules/events/event.repository.js';
import { EventService } from './modules/events/event.service.js';
import { MongooseUserRepository } from './modules/users/user.repository.js';
import { connectToDatabase, disconnectFromDatabase, pingDatabase } from './shared/db.js';
import { createLogger } from './shared/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function startServer(): Promise<void> {
  const config = parseEnv();
  const logger = createLogger({ level: config.logLevel });

  try {
    await connectToDatabase(config.mongodbUri, {
      autoIndex: config.nodeEnv !== 'production',
    });
    logger.info('Connected to MongoDB');
  } catch (err) {
    logger.error('Failed to connect to MongoDB', { err });
    process.exit(1);
  }

  let shuttingDown = false;
  const userRepository = new MongooseUserRepository();
  const authService = new AuthService({
    userRepository,
    jwtSecret: config.jwtSecret,
    jwtExpiresIn: config.jwtExpiresIn,
  });
  const authRouter = createAuthRouter({
    authService,
    jwtSecret: config.jwtSecret,
    corsOrigins: config.corsOrigins,
    cookieSecure: config.nodeEnv === 'production',
    ...(config.cookieDomain ? { cookieDomain: config.cookieDomain } : {}),
  });

  const eventRepository = new MongooseEventRepository();
  const eventService = new EventService({ eventRepository });
  const eventRouter = createEventRouter({
    eventService,
    jwtSecret: config.jwtSecret,
    corsOrigins: config.corsOrigins,
    ...(config.cloudinary ? { cloudinary: config.cloudinary } : {}),
  });

  const bookingRepository = new MongooseBookingRepository();
  const bookingService = new BookingService({
    bookingRepository,
    onCatalogMutated: () => {
      eventService.invalidateCatalogCache();
    },
  });
  const bookingRouter = createBookingRouter({
    bookingService,
    jwtSecret: config.jwtSecret,
    corsOrigins: config.corsOrigins,
  });

  const app = createApp({
    nodeEnv: config.nodeEnv,
    corsOrigins: config.corsOrigins,
    logger,
    isShuttingDown: () => shuttingDown,
    checkDatabaseReady: pingDatabase,
    registerRoutes: (router) => {
      router.use('/api/auth', authRouter);
      router.use('/api/events', eventRouter);
      router.use('/api', bookingRouter);
    },
  });

  const server = app.listen(config.port, () => {
    logger.info('Server listening', { port: config.port, nodeEnv: config.nodeEnv });
  });

  const shutdown = (signal: string): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info('Shutdown signal received, draining connections', { signal });

    const forceTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    server.close((closeErr) => {
      if (closeErr) {
        logger.error('Error closing HTTP server', { err: closeErr });
      }
      void disconnectFromDatabase()
        .catch((dbErr: unknown) => {
          logger.error('Error disconnecting MongoDB', { err: dbErr });
        })
        .finally(() => {
          clearTimeout(forceTimer);
          logger.info('Shutdown complete');
          process.exit(closeErr ? 1 : 0);
        });
    });
  };

  process.on('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    shutdown('SIGINT');
  });
}

void startServer();
