// to be handled by: Oladele
import { RevokedToken } from '../../models/index.js';

// POST /api/v1/auth/logout  (Logged in)
// Logs out this token only. The user stays logged in on their other devices.
// requireAuth has already checked the token and put its jti and exp on req.token.
export async function logout(req, res) {
  const { jti, exp } = req.token;

  // upsert, so logging out twice at the same moment can't fail on the unique jti
  await RevokedToken.updateOne(
    { jti },
    { $setOnInsert: { jti, user: req.user._id, expires_at: new Date(exp * 1000) } },
    { upsert: true },
  );

  res.json({ message: 'Logged out successfully' });
}
