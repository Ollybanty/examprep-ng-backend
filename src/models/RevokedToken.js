import mongoose from 'mongoose';
import { TIMESTAMPS } from '../utils/constants.js';

const { Schema } = mongoose;

// Tokens that were logged out. requireAuth refuses any token whose jti is here.
const revokedTokenSchema = new Schema(
  {
    jti: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    expires_at: { type: Date, required: true }, // when the token would have expired anyway
  },
  TIMESTAMPS,
);

// Once the token has expired on its own we don't need to remember it, so MongoDB deletes it (TTL index)
revokedTokenSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

export const RevokedToken = mongoose.model('RevokedToken', revokedTokenSchema);
