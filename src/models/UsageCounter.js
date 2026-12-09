import mongoose from 'mongoose';
import { TIMESTAMPS } from '../utils/constants.js';

const { Schema } = mongoose;

// Free plan usage per student per day (Lagos time), one row per exam and subject
const usageCounterSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    day: { type: String, required: true }, // like 2026-12-07
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    subject: { type: Schema.Types.ObjectId, ref: 'Subject', required: true },
    practice_questions_answered: { type: Number, default: 0 },
    cbt_mocks_started: { type: Number, default: 0 },
  },
  TIMESTAMPS,
);

usageCounterSchema.index({ user: 1, day: 1, exam: 1, subject: 1 }, { unique: true });
// MongoDB deletes old days after a week
usageCounterSchema.index({ created_at: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

// A new collection, since the old unique index has no exam
export const UsageCounter = mongoose.model(
  'UsageCounter',
  usageCounterSchema,
  'exam_usage_counters',
);
