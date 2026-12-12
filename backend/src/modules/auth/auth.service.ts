import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { ConflictError, UnauthorizedError } from '../../shared/errors.js';
import type { UserRole } from '../../shared/middleware/auth.js';
import type { UserRecord, UserRepository } from '../users/user.repository.js';
import type { LoginInput, RegisterInput } from './auth.schemas.js';

const BCRYPT_COST = 10;

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface AuthResult {
  token: string;
  user: AuthenticatedUser;
}

export interface AuthServiceOptions {
  userRepository: UserRepository;
  jwtSecret: string;
  jwtExpiresIn: string;
}

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}

function toAuthenticatedUser(user: UserRecord): AuthenticatedUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
  };
}

export class AuthService {
  private readonly userRepository: UserRepository;
  private readonly jwtSecret: string;
  private readonly jwtExpiresIn: string;

  constructor(options: AuthServiceOptions) {
    this.userRepository = options.userRepository;
    this.jwtSecret = options.jwtSecret;
    this.jwtExpiresIn = options.jwtExpiresIn;
  }

  private signToken(user: AuthenticatedUser): string {
    return jwt.sign({ role: user.role }, this.jwtSecret, {
      algorithm: 'HS256',
      subject: user.id,
      expiresIn: this.jwtExpiresIn as jwt.SignOptions['expiresIn'],
    });
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    const existing = await this.userRepository.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('Email is already registered', 'DUPLICATE_EMAIL');
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_COST);

    let created: UserRecord;
    try {
      created = await this.userRepository.create({
        email: input.email,
        passwordHash,
        role: 'user',
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new ConflictError('Email is already registered', 'DUPLICATE_EMAIL');
      }
      throw err;
    }

    const user = toAuthenticatedUser(created);
    return {
      token: this.signToken(user),
      user,
    };
  }

  async login(input: LoginInput): Promise<AuthResult> {
    const userWithPassword = await this.userRepository.findByEmailWithPassword(input.email);
    if (!userWithPassword) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const passwordMatches = await bcrypt.compare(input.password, userWithPassword.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedError('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const user = toAuthenticatedUser(userWithPassword);
    return {
      token: this.signToken(user),
      user,
    };
  }

  async getCurrentUser(userId: string): Promise<AuthenticatedUser> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new UnauthorizedError('Authentication required');
    }
    return toAuthenticatedUser(user);
  }
}
