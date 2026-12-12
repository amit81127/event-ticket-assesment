import { isValidObjectId } from 'mongoose';
import type { UserRole } from '../../shared/middleware/auth.js';
import { UserModel, type UserDocument } from './user.model.js';

export interface UserRecord {
  id: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}

export interface UserWithPasswordRecord extends UserRecord {
  passwordHash: string;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  role?: UserRole;
}

export interface UserRepository {
  create(input: CreateUserInput): Promise<UserRecord>;
  findById(id: string): Promise<UserRecord | null>;
  findByEmail(email: string): Promise<UserRecord | null>;
  findByEmailWithPassword(email: string): Promise<UserWithPasswordRecord | null>;
}

const PUBLIC_USER_PROJECTION = '_id email role createdAt';
const AUTH_USER_PROJECTION = '_id email role createdAt +passwordHash';

function toUserRecord(doc: Pick<UserDocument, '_id' | 'email' | 'role' | 'createdAt'>): UserRecord {
  return {
    id: doc._id.toString(),
    email: doc.email,
    role: doc.role,
    createdAt: doc.createdAt,
  };
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class MongooseUserRepository implements UserRepository {
  async create(input: CreateUserInput): Promise<UserRecord> {
    const doc = await UserModel.create({
      email: input.email,
      passwordHash: input.passwordHash,
      role: input.role ?? 'user',
    });
    return toUserRecord(doc);
  }

  async findById(id: string): Promise<UserRecord | null> {
    if (!isValidObjectId(id)) {
      return null;
    }
    const doc = await UserModel.findById(id).select(PUBLIC_USER_PROJECTION).lean().exec();
    return doc ? toUserRecord(doc) : null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ email: normalizeEmail(email) })
      .select(PUBLIC_USER_PROJECTION)
      .lean()
      .exec();
    return doc ? toUserRecord(doc) : null;
  }

  async findByEmailWithPassword(email: string): Promise<UserWithPasswordRecord | null> {
    const doc = await UserModel.findOne({ email: normalizeEmail(email) })
      .select(AUTH_USER_PROJECTION)
      .lean()
      .exec();
    if (!doc) {
      return null;
    }
    return {
      ...toUserRecord(doc),
      passwordHash: doc.passwordHash,
    };
  }
}
