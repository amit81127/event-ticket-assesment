import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { UserRole } from '../../src/shared/middleware/auth.js';
import { connectToDatabase, disconnectFromDatabase } from '../../src/shared/db.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { MongooseUserRepository } from '../../src/modules/users/user.repository.js';

describe('MongooseUserRepository (replica set integration)', () => {
  let replSet: MongoMemoryReplSet;
  const repo = new MongooseUserRepository();

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectToDatabase(replSet.getUri());
    await UserModel.syncIndexes();
  }, 120_000);

  beforeEach(async () => {
    await UserModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  }, 30_000);

  it('creates a user with normalized email, default role, and excluded passwordHash', async () => {
    const created = await repo.create({
      email: '  Alice.Smith@Example.COM ',
      passwordHash: '$2b$10$fakehashedpasswordvalue',
    });

    expect(created.id).toBeTypeOf('string');
    expect(created.email).toBe('alice.smith@example.com');
    expect(created.role).toBe('user');
    expect(created.createdAt).toBeInstanceOf(Date);
    expect('passwordHash' in created).toBe(false);
  });

  it('rejects duplicate emails with MongoDB error code 11000', async () => {
    await repo.create({
      email: 'duplicate@example.com',
      passwordHash: '$2b$10$hash1',
    });

    let caught: unknown;
    try {
      await repo.create({
        email: '  DUPLICATE@Example.COM ',
        passwordHash: '$2b$10$hash2',
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeDefined();
    expect((caught as { code?: number }).code).toBe(11000);
  });

  it('excludes passwordHash on findById, findByEmail, and default Mongoose queries', async () => {
    const created = await repo.create({
      email: 'bob@example.com',
      passwordHash: '$2b$10$secretbcrypt',
      role: 'admin',
    });

    const byId = await repo.findById(created.id);
    expect(byId).toEqual({
      id: created.id,
      email: 'bob@example.com',
      role: 'admin',
      createdAt: created.createdAt,
    });
    expect('passwordHash' in (byId ?? {})).toBe(false);

    const byEmail = await repo.findByEmail(' BOB@EXAMPLE.COM ');
    expect(byEmail).toEqual(byId);
    expect('passwordHash' in (byEmail ?? {})).toBe(false);

    const rawDefault = await UserModel.findById(created.id).lean().exec();
    expect(rawDefault).not.toBeNull();
    expect(rawDefault?.passwordHash).toBeUndefined();
    expect('passwordHash' in (rawDefault ?? {})).toBe(false);
  });

  it('includes passwordHash only in findByEmailWithPassword', async () => {
    const created = await repo.create({
      email: 'carol@example.com',
      passwordHash: '$2b$10$carolhash',
    });

    const authUser = await repo.findByEmailWithPassword('CAROL@example.com');
    expect(authUser).toEqual({
      id: created.id,
      email: 'carol@example.com',
      role: 'user',
      createdAt: created.createdAt,
      passwordHash: '$2b$10$carolhash',
    });
  });

  it('enforces allowed roles (user | admin) and returns null for invalid ObjectId', async () => {
    expect(await repo.findById('not-an-object-id')).toBeNull();

    await expect(
      repo.create({
        email: 'invalidrole@example.com',
        passwordHash: '$2b$10$hash',
        role: 'superadmin' as UserRole,
      }),
    ).rejects.toThrow();
  });
});
