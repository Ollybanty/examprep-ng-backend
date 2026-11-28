// to be handled by: Oladele
import bcrypt from 'bcryptjs';
import { User } from '../../models/index.js';
import { AppError } from '../../utils/AppError.js';
import { OTP_PURPOSES, ROLES } from '../../utils/constants.js';
import { createOtp } from '../../services/otpService.js';
import { trySendEmail } from '../../services/emailService.js';
import { verificationCodeEmail } from '../../services/emailTemplates.js';

// POST /api/v1/auth/register  (Public)
export async function register(req, res) {
  const { full_name, email, phone, password, role = ROLES.STUDENT } = req.body;

  if (await User.exists({ email })) {
    throw new AppError(
      409,
      'EMAIL_ALREADY_REGISTERED',
      'An account with this email already exists. Log in, or request a new code if you have not verified it',
    );
  }

  // The validator only allows student or teacher, so no one can register as admin
  // The User model sets teachers to pending until an admin approves them
  const user = await User.create({
    full_name,
    email,
    phone,
    role,
    password_hash: await bcrypt.hash(password, 10),
  });

  const code = await createOtp(user._id, OTP_PURPOSES.VERIFY_ACCOUNT);
  const emailSent = await trySendEmail(
    { to: user.email, ...verificationCodeEmail(user.full_name, code) },
    { label: 'verification code', userId: user._id },
  );

  // Still 201 when the email fails, because the account was created. The user can resend.
  res.status(201).json({
    message: emailSent
      ? 'Account created. Check your email for a 6-digit verification code'
      : "Account created, but we couldn't send your code. Tap resend in a few minutes",
    data: { user, email_sent: emailSent },
  });
}
