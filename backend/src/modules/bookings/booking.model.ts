import mongoose, { type HydratedDocument, type Model, type Types } from 'mongoose';

const { model, models, Schema } = mongoose;

export const BOOKING_STATUSES = ['confirmed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export interface EventSnapshot {
  code: string;
  name: string;
  venue: string;
  startsAt: Date;
}

export interface BookingDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  eventId: Types.ObjectId;
  eventSnapshot: EventSnapshot;
  tickets: number;
  unitPrice: number;
  totalPrice: number;
  status: BookingStatus;
  idempotencyKey?: string;
  bookedAt: Date;
  cancelledAt?: Date;
}

export type HydratedBookingDocument = HydratedDocument<BookingDocument>;

const isInteger = {
  validator: (value: number): boolean => Number.isInteger(value),
  message: 'Value must be an integer',
};

const eventSnapshotSchema = new Schema<EventSnapshot>(
  {
    code: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    venue: { type: String, required: true, trim: true },
    startsAt: { type: Date, required: true },
  },
  { _id: false },
);

const bookingSchema = new Schema<BookingDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    eventId: {
      type: Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
    },
    eventSnapshot: {
      type: eventSnapshotSchema,
      required: true,
    },
    tickets: {
      type: Number,
      required: true,
      min: 1,
      validate: isInteger,
    },
    unitPrice: {
      type: Number,
      required: true,
      min: 0,
      validate: isInteger,
    },
    totalPrice: {
      type: Number,
      required: true,
      min: 0,
      validate: isInteger,
    },
    status: {
      type: String,
      enum: BOOKING_STATUSES,
      default: 'confirmed',
      required: true,
    },
    idempotencyKey: {
      type: String,
      required: false,
      trim: true,
    },
    bookedAt: {
      type: Date,
      default: () => new Date(),
      required: true,
    },
    cancelledAt: {
      type: Date,
      required: false,
    },
  },
  {
    versionKey: false,
  },
);

bookingSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  },
);
bookingSchema.index({ userId: 1, bookedAt: -1, _id: -1 });
bookingSchema.index({ eventId: 1, status: 1, bookedAt: -1, _id: -1 });

export const BookingModel: Model<BookingDocument> =
  (models['Booking'] as Model<BookingDocument> | undefined) ??
  model<BookingDocument>('Booking', bookingSchema);
