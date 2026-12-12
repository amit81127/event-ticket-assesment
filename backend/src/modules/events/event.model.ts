import mongoose, { type HydratedDocument, type Model, type Types } from 'mongoose';

const { model, models, Schema } = mongoose;

export const EVENT_CATEGORIES = ['concert', 'conference', 'sports', 'theatre'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface EventDocument {
  _id: Types.ObjectId;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: Date;
  price: number;
  totalSeats: number;
  availableSeats: number;
  imageUrl?: string;
  isArchived: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export type HydratedEventDocument = HydratedDocument<EventDocument>;

const isInteger = {
  validator: (value: number): boolean => Number.isInteger(value),
  message: 'Value must be an integer',
};

const eventSchema = new Schema<EventDocument>(
  {
    code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    venue: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: EVENT_CATEGORIES,
      required: true,
    },
    startsAt: {
      type: Date,
      required: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
      validate: isInteger,
    },
    imageUrl: {
      type: String,
      trim: true,
    },
    totalSeats: {
      type: Number,
      required: true,
      min: 1,
      validate: isInteger,
    },
    availableSeats: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: function (this: unknown, value: number): boolean {
          if (!Number.isInteger(value)) {
            return false;
          }
          const maybeTotalSeats =
            typeof this === 'object' && this !== null && 'totalSeats' in this
              ? (this as { totalSeats?: unknown }).totalSeats
              : undefined;
          return typeof maybeTotalSeats !== 'number' || value <= maybeTotalSeats;
        },
        message: 'availableSeats cannot exceed totalSeats (and must be an integer)',
      },
    },
    isArchived: {
      type: Boolean,
      default: false,
      required: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
      required: true,
      validate: isInteger,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

// ESR-ordered indexes (Equality -> Sort -> Range)
eventSchema.index({ code: 1 }, { unique: true });
eventSchema.index({ isArchived: 1, startsAt: 1, _id: 1 });
eventSchema.index({ isArchived: 1, category: 1, startsAt: 1, _id: 1 });
eventSchema.index({ isArchived: 1, price: 1, _id: 1 });
eventSchema.index({ isArchived: 1, price: 1, startsAt: 1 });

export const EventModel: Model<EventDocument> =
  (models['Event'] as Model<EventDocument> | undefined) ??
  model<EventDocument>('Event', eventSchema);
