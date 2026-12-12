import { parseEnv } from './config/index.js';
import { createLogger } from './shared/logger.js';
import { createApp } from './app.js';

const config = parseEnv();
const logger = createLogger({ level: config.logLevel });
const app = createApp({
  corsOrigins: config.corsOrigins,
  logger,
});

app.listen(config.port, () => {
  logger.info('Server listening', { port: config.port, nodeEnv: config.nodeEnv });
});
