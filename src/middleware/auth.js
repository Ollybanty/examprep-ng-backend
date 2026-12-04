import { User, RevokedToken } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { verifyToken } from '../utils/token.js';
import { ROLES, TEACHER_STATUS } from '../utils/constants.js';

// Requires a logged-in, verified, active user and sets req.user
export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Please log in to continue');
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    throw new AppError(
      401,
      'INVALID_TOKEN',
      'Your session is invalid or has expired. Log in again',
    );
  }

  // Tokens made before logout existed have no jti and can't be logged out, so refuse them
  if (!payload.jti) {
    throw new AppError(
      401,
      'INVALID_TOKEN',
      'Your session is invalid or has expired. Log in again',
    );
  }

  // Reload the user so a deactivation or role change applies immediately,
  // and check this token wasn't logged out. Both run at the same time.
  const [user, loggedOut] = await Promise.all([
    User.findById(payload.sub),
    RevokedToken.exists({ jti: payload.jti }),
  ]);
  if (!user || !user.is_active || loggedOut) {
    throw new AppError(
      401,
      'INVALID_TOKEN',
      'Your session is invalid or has expired. Log in again',
    );
  }
  // A token issued before the last password reset no longer works, on any device.
  // iat is in seconds, so compare in seconds.
  if (user.password_changed_at && payload.iat < Math.floor(user.password_changed_at / 1000)) {
    throw new AppError(
      401,
      'INVALID_TOKEN',
      'Your session is invalid or has expired. Log in again',
    );
  }

  if (!user.is_verified) {
    throw new AppError(403, 'ACCOUNT_NOT_VERIFIED', 'Verify your account to continue');
  }

  req.user = user;
  req.token = { jti: payload.jti, exp: payload.exp }; // used by logout
  next();
}

// Only the listed roles may continue. Use after requireAuth, e.g. requireRole(ROLES.ADMIN)
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!allowedRoles.includes(req.user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
    }
    next();
  };
}

// Teacher-only routes: the teacher must be approved by an admin. Use after requireAuth
export function requireApprovedTeacher(req, res, next) {
  if (req.user.role !== ROLES.TEACHER) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to do this');
  }
  if (req.user.teacher_status !== TEACHER_STATUS.APPROVED) {
    // Same code for both, but a rejected teacher shouldn't be told they're still waiting
    const message =
      req.user.teacher_status === TEACHER_STATUS.REJECTED
        ? 'Your teacher account was not approved. Kindly contact support'
        : 'Your teacher account is waiting for admin approval';
    throw new AppError(403, 'TEACHER_NOT_APPROVED', message);
  }
  next();
}

// For routes students and teachers share, like the class list. Teachers must be approved,
// so a rejected teacher can't keep using their classes. Use after requireAuth.
export function requireStudentOrApprovedTeacher(req, res, next) {
  if (req.user.role === ROLES.STUDENT) return next();
  return requireApprovedTeacher(req, res, next);
}
