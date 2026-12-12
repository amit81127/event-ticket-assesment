import bcrypt from 'bcrypt';
import { z } from 'zod';
import { parseEnv } from '../src/config/index.js';
import { MongooseUserRepository } from '../src/modules/users/user.repository.js';
import { connectToDatabase, disconnectFromDatabase } from '../src/shared/db.js';
import { createLogger } from '../src/shared/logger.js';

const BCRYPT_COST = 10;

const adminArgsSchema = z.object({
  email: z.string().trim().email('Valid ADMIN_EMAIL is required'),
  password: z.string().min(8, 'ADMIN_PASSWORD must be at least 8 characters long'),
});

async function run(): Promise<void> {
  const config = parseEnv();
  const logger = createLogger({ level: config.logLevel });

  const parsed = adminArgsSchema.safeParse({
    email: process.env['ADMIN_EMAIL'] ?? process.argv[2],
    password: process.env['ADMIN_PASSWORD'] ?? process.argv[3],
  });

  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => issue.message).join('; ');
    logger.error(`Invalid admin arguments: ${details}`);
    process.exit(1);
  }

  await connectToDatabase(config.mongodbUri, {
    autoIndex: config.nodeEnv !== 'production',
  });

  try {
    const userRepository = new MongooseUserRepository();
    const existing = await userRepository.findByEmail(parsed.data.email);
    if (existing) {
      logger.warn('Admin user already exists', { email: existing.email, role: existing.role });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, BCRYPT_COST);
    const created = await userRepository.create({
      email: parsed.data.email,
      passwordHash,
      role: 'admin',
    });
    logger.info('Admin user created', { id: created.id, email: created.email, role: created.role });
  } finally {
    await disconnectFromDatabase();
  }
}

void run().catch((err: unknown) => {
  console.error('Failed to create admin user:', err);
  process.exit(1);
});
