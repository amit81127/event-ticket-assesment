import mongoose, { type HydratedDocument, type Model, type Types } from 'mongoose';
import type { UserRole } from '../../shared/middleware/auth.js';

const { model, models, Schema } = mongoose;

export interface UserDocument {
  _id: Types.ObjectId;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
}

export type HydratedUserDocument = HydratedDocument<UserDocument>;

const userSchema = new Schema<UserDocument>(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

userSchema.index({ email: 1 }, { unique: true });

export const UserModel: Model<UserDocument> =
  (models['User'] as Model<UserDocument> | undefined) ?? model<UserDocument>('User', userSchema);
