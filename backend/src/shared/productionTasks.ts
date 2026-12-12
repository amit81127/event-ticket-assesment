
import bcrypt from 'bcrypt';
import { z } from 'zod';

import { BookingModel } from '../modules/bookings/booking.model.js';
import { EventModel } from '../modules/events/event.model.js';
import { UserModel } from '../modules/users/user.model.js';

const BCRYPT_COST = 10;

const adminInputSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Valid email is required'),

  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long'),
});

export interface EnsureAdminResult {
  id: string;
  email: string;
  role: 'admin';
  action: 'created' | 'promoted';
}

export async function ensureAdminUser(
  rawEmail: string,
  rawPassword: string,
): Promise<EnsureAdminResult> {
  const parsed = adminInputSchema.parse({
    email: rawEmail,
    password: rawPassword,
  });

  const passwordHash = await bcrypt.hash(
    parsed.password,
    BCRYPT_COST,
  );

  const existing = await UserModel.findOne({
    email: parsed.email,
  }).exec();

  if (existing) {
    existing.role = 'admin';
    existing.passwordHash = passwordHash;

    await existing.save();

    return {
      id: existing._id.toString(),
      email: existing.email,
      role: 'admin',
      action: 'promoted',
    };
  }

  const created = await UserModel.create({
    email: parsed.email,
    passwordHash,
    role: 'admin',
  });

  return {
    id: created._id.toString(),
    email: created.email,
    role: 'admin',
    action: 'created',
  };
}

export async function syncAllIndexes(): Promise<void> {
  await Promise.all([
    UserModel.syncIndexes(),
    EventModel.syncIndexes(),
    BookingModel.syncIndexes(),
  ]);
}
