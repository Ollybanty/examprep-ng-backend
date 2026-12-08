// to be handled by: Oladele
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Otp } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { RULES } from '../utils/constants.js';

// Makes a new code and returns it so we can email it.
// Returns null if the last code was sent less than a minute ago, to stop spam
export async function createOtp(userId, purpose) {
  const latest = await Otp.findOne({ user: userId, purpose }).sort({ created_at: -1 });
  if (latest) {
    const secondsSinceLast = (Date.now() - latest.created_at.getTime()) / 1000;
    if (secondsSinceLast < RULES.OTP_RESEND_COOLDOWN_SECONDS) return null;
  }

  // randomInt is secure. Math.random() can be guessed
  const code = crypto
    .randomInt(0, 10 ** RULES.OTP_LENGTH)
    .toString()
    .padStart(RULES.OTP_LENGTH, '0');

  // Delete old codes so only the newest one works
  await Otp.deleteMany({ user: userId, purpose });
  await Otp.create({
    user: userId,
    purpose,
    code_hash: await bcrypt.hash(code, 10),
    expires_at: new Date(Date.now() + RULES.OTP_EXPIRY_MINUTES * 60 * 1000),
  });

  return code;
}

// Checks the code and deletes it once it's used. Throws an error if it's wrong or expired
export async function verifyOtpCode(userId, purpose, code) {
  const live = { user: userId, purpose, expires_at: { $gt: new Date() } };

  // Use up one attempt BEFORE checking the code, in one database step.
  // The old way (read attempts, add 1, save) let 20 guesses sent at the same moment all read
  // the same count, so the 5 attempt limit never kicked in. $inc with attempts < 5 in the
  // filter can't be raced: once 5 attempts are used, this finds nothing.
  const otp = await Otp.findOneAndUpdate(
    { ...live, attempts: { $lt: RULES.OTP_MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { new: true },
  );

  if (!otp) {
    // Either there's no live code, or its attempts are all used up
    const usedUp = await Otp.findOneAndDelete(live);
    if (usedUp) throw tooManyAttempts();
    throw new AppError(
      400,
      'OTP_EXPIRED',
      'This code has expired or was not found. Kindly request a new one',
    );
  }

  const isMatch = await bcrypt.compare(code, otp.code_hash);
  if (!isMatch) {
    const attemptsLeft = RULES.OTP_MAX_ATTEMPTS - otp.attempts;
    if (attemptsLeft <= 0) {
      await Otp.deleteOne({ _id: otp._id });
      throw tooManyAttempts();
    }
    throw new AppError(400, 'OTP_INVALID', `Incorrect code. ${attemptsLeft} attempt(s) left`);
  }

  // Each code works only once. If two requests with the right code arrive together,
  // only the one that actually deletes it gets through.
  const { deletedCount } = await Otp.deleteOne({ _id: otp._id });
  if (deletedCount === 0) {
    throw new AppError(
      400,
      'OTP_EXPIRED',
      'This code has expired or was not found. Kindly request a new one',
    );
  }
}

const tooManyAttempts = () =>
  new AppError(429, 'OTP_TOO_MANY_ATTEMPTS', 'Too many wrong codes. Kindly request a new one');
