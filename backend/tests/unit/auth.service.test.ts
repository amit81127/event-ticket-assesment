import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import type {
  CreateUserInput,
  UserRecord,
  UserRepository,
  UserWithPasswordRecord,
} from '../../src/modules/users/user.repository.js';
import { ConflictError, UnauthorizedError } from '../../src/shared/errors.js';

const TEST_JWT_SECRET = 'unit-test-jwt-secret-with-at-least-32-characters';

function createFakeUserRepository(): UserRepository & { stored: UserWithPasswordRecord[] } {
  const stored: UserWithPasswordRecord[] = [];
  let seq = 0;

  return {
    stored,
    create(input: CreateUserInput): Promise<UserRecord> {
      const normalized = input.email.trim().toLowerCase();
      if (stored.some((u) => u.email === normalized)) {
        return Promise.reject(Object.assign(new Error('Duplicate'), { code: 11000 }));
      }
      seq += 1;
      const record: UserWithPasswordRecord = {
        id: `user-${String(seq)}`,
        email: normalized,
        passwordHash: input.passwordHash,
        role: input.role ?? 'user',
        createdAt: new Date('2026-12-12T10:00:00.000Z'),
      };
      stored.push(record);
      return Promise.resolve({
        id: record.id,
        email: record.email,
        role: record.role,
        createdAt: record.createdAt,
      });
    },
    findById(id: string): Promise<UserRecord | null> {
      const found = stored.find((u) => u.id === id);
      if (!found) {
        return Promise.resolve(null);
      }
      return Promise.resolve({
        id: found.id,
        email: found.email,
        role: found.role,
        createdAt: found.createdAt,
      });
    },
    findByEmail(email: string): Promise<UserRecord | null> {
      const normalized = email.trim().toLowerCase();
      const found = stored.find((u) => u.email === normalized);
      if (!found) {
        return Promise.resolve(null);
      }
      return Promise.resolve({
        id: found.id,
        email: found.email,
        role: found.role,
        createdAt: found.createdAt,
      });
    },
    findByEmailWithPassword(email: string): Promise<UserWithPasswordRecord | null> {
      const normalized = email.trim().toLowerCase();
      return Promise.resolve(stored.find((u) => u.email === normalized) ?? null);
    },
  };
}

describe('AuthService (unit)', () => {
  it('registers a user with bcrypt-hashed password, role user, and valid HS256 JWT', async () => {
    const repo = createFakeUserRepository();
    const service = new AuthService({
      userRepository: repo,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
    });

    const result = await service.register({
      email: 'Alice@Example.com',
      password: 'strong-password-123',
    });

    expect(result.user).toEqual({
      id: 'user-1',
      email: 'alice@example.com',
      role: 'user',
    });

    const saved = repo.stored[0];
    expect(saved).toBeDefined();
    expect(saved?.passwordHash).not.toBe('strong-password-123');
    expect(await bcrypt.compare('strong-password-123', saved?.passwordHash ?? '')).toBe(true);

    const decoded = jwt.verify(result.token, TEST_JWT_SECRET, {
      algorithms: ['HS256'],
    }) as jwt.JwtPayload;
    expect(decoded.sub).toBe('user-1');
    expect(decoded['role']).toBe('user');
  });

  it('rejects duplicate email registration with 409 ConflictError', async () => {
    const repo = createFakeUserRepository();
    const service = new AuthService({
      userRepository: repo,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
    });

    await service.register({ email: 'dup@example.com', password: 'password123' });

    await expect(
      service.register({ email: 'DUP@example.com', password: 'password123' }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('verifies password on login and returns generic 401 for bad email or password', async () => {
    const repo = createFakeUserRepository();
    const service = new AuthService({
      userRepository: repo,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
    });

    await service.register({ email: 'bob@example.com', password: 'correct-password' });

    const loginRes = await service.login({
      email: 'BOB@example.com',
      password: 'correct-password',
    });
    expect(loginRes.user.email).toBe('bob@example.com');
    expect(loginRes.token).toBeTruthy();

    await expect(
      service.login({ email: 'missing@example.com', password: 'correct-password' }),
    ).rejects.toThrow(new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS'));

    await expect(
      service.login({ email: 'bob@example.com', password: 'wrong-password' }),
    ).rejects.toThrow(new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS'));
  });

  it('returns current user and throws 401 when user is not found', async () => {
    const repo = createFakeUserRepository();
    const service = new AuthService({
      userRepository: repo,
      jwtSecret: TEST_JWT_SECRET,
      jwtExpiresIn: '1h',
    });

    const registered = await service.register({
      email: 'carol@example.com',
      password: 'password123',
    });

    expect(await service.getCurrentUser(registered.user.id)).toEqual(registered.user);
    await expect(service.getCurrentUser('non-existent')).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
