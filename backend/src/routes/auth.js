import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env, required, one, query, transaction } from '../db.js';
import { ok, check, field, email } from '../http.js';
import { settings } from '../services/settings.js';
import { provider, mobile } from '../services/sms.js';
import { send, enabled } from '../services/mail.js';

const secret = required('JWT_SECRET');
if (secret.length < 32) throw new Error('Set a strong JWT_SECRET of at least 32 characters');
const digest = (s) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('hex');
const columns = 'u.id,u.first_name,u.last_name,u.email,u.phone,u.role,u.created_at,u.email_verified_at';
const publicUser = async (id, db) =>
  one(`SELECT ${columns} FROM users u WHERE u.id=? AND u.is_active=1`, [id], db);
const credentials = { issuer: 'riya-store', audience: 'storefront' };
function password(value) {
  check(
    typeof value === 'string' && value.length >= 8 && Buffer.byteLength(value) <= 72,
    'Use 8 to 72 bytes for your password',
    422,
  );
  return value;
}
async function session(user, db) {
  const sid = randomUUID(),
    refresh_token = token();
  await query(
    'INSERT INTO store_sessions(id,user_id,refresh_digest,expires_at) VALUES (?,?,?,NOW()+INTERVAL 7 DAY)',
    [sid, user.id, digest(refresh_token)],
    db,
  );
  const access_token = jwt.sign({ sid }, secret, {
    ...credentials,
    subject: String(user.id),
    expiresIn: '2h',
    algorithm: 'HS256',
  });
  return { user, tokens: { access_token, refresh_token, expires_in: 7200 } };
}
export async function auth(req, res, next) {
  let decoded;
  try {
    decoded = jwt.verify(req.get('Authorization')?.replace(/^Bearer /i, ''), secret, {
      ...credentials,
      algorithms: ['HS256'],
    });
  } catch {
    return res.status(401).json({ success: false, message: 'Sign in required' });
  }
  const user = await one(
    `SELECT ${columns} FROM users u JOIN store_sessions s ON s.user_id=u.id
    WHERE s.id=? AND u.id=? AND u.is_active=1 AND s.expires_at>NOW()`,
    [decoded.sid, decoded.sub],
  );
  check(user, 'Session expired', 401);
  req.user = user;
  req.sid = decoded.sid;
  next();
}
export function admin(req, res, next) {
  check(req.user.role === 'admin', 'Admin access required', 403);
  next();
}

const routes = Router();
const limit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: { success: false, message: 'Try again later' },
});
function customerPhone(value) {
  const phone = typeof value === 'string' && value.length <= 20 && mobile(value);
  check(phone, 'Enter a valid Indian mobile number.', 422);
  return phone;
}

async function issueVerification(user) {
  const key = token();
  await transaction(async (db) => {
    const account = await one('SELECT email_verified_at,email FROM users WHERE id=? FOR UPDATE', [user.id], db);
    check(account && !account.email_verified_at && account.email === user.email, 'Already verified or account changed', 409);
    const recent = await one(
      'SELECT id FROM email_verifications WHERE user_id=? AND created_at>NOW()-INTERVAL 60 SECOND',
      [user.id], db,
    );
    check(!recent, 'Wait a minute before requesting another verification email.', 429);
    await query('DELETE FROM email_verifications WHERE user_id=?', [user.id], db);
    await query('INSERT INTO email_verifications(user_id,token,expires_at) VALUES (?,?,NOW()+INTERVAL 30 MINUTE)',
      [user.id, digest(key)], db);
  });
  try {
    await send(user.email, 'Verify your ' + (await settings()).store_name + ' email',
      'Confirm your email within 30 minutes. If you did not sign up, ignore this message.\n' +
      env.APP_URL + '/pages/verify-email.html#verify=' + key);
  } catch {
    check(false, 'Could not send the email. Try again in a minute.', 503);
  }
}
routes.post('/auth/resend-verification', auth, limit, async (req, res) => {
  check(enabled, 'Email delivery is unavailable', 503);
  await issueVerification(req.user);
  ok(res, null, 202);
});
routes.post('/auth/verify-email', limit, async (req, res) => {
  const hash = digest(field(req.body.token));
  const invalid = 'Invalid or expired link. Request another email from My Profile.';
  await transaction(async (db) => {
    const row = await one('SELECT user_id FROM email_verifications WHERE token=?', [hash], db);
    check(row, invalid);
    const user = await one('SELECT id FROM users WHERE id=? AND is_active=1 AND email_verified_at IS NULL FOR UPDATE',
      [row.user_id], db);
    check(user, invalid);
    const result = await query(
      'UPDATE email_verifications SET verified_at=NOW() WHERE user_id=? AND token=? AND verified_at IS NULL AND expires_at>NOW()',
      [user.id, hash], db,
    );
    check(result.affectedRows === 1, invalid);
    await query('UPDATE users SET email_verified_at=NOW() WHERE id=?', [user.id], db);
  });
  ok(res);
});
routes.post('/auth/register', limit, async (req, res) => {
  check((await settings()).registration_open, 'Registration is paused.', 403);
  const b = req.body;
  const phone = customerPhone(b.phone);
  const address = email(b.email),
    hash = await bcrypt.hash(password(b.password), 12);
  const data = await transaction(async (db) => {
    const result = await query(
      'INSERT INTO users(first_name,last_name,email,phone,password_hash) VALUES (?,?,?,?,?)',
      [field(b.first_name), field(b.last_name, 100, true) ?? '', address, phone, hash],
      db,
    );
    return session(await publicUser(result.insertId, db), db);
  });
  if (enabled) {
    try {
      await issueVerification(data.user);
      data.verification_sent = true;
    } catch (err) {
      // Registration already committed. Keep the session usable for a resend.
      console.warn('Verification delivery unavailable', err.code);
      data.verification_sent = false;
    }
  }
  ok(res, data, 201);
});
routes.post(['/auth/login', '/admin/login'], limit, async (req, res) => {
  const account = await one('SELECT id,password_hash,role FROM users WHERE email=? AND is_active=1', [
    email(req.body.email),
  ]);
  // PHP bcrypt hashes use the $2y$ prefix.
  check(
    account &&
      typeof req.body.password === 'string' &&
      (await bcrypt.compare(req.body.password, account.password_hash.replace(/^\$2y\$/, '$2b$'))),
    'Invalid email or password',
    401,
  );
  if (req.path === '/admin/login') check(account.role === 'admin', 'Admin access required', 403);
  await query('UPDATE users SET last_login_at=NOW() WHERE id=?', [account.id]);
  ok(res, await session(await publicUser(account.id)));
});
routes.post(['/auth/refresh', '/auth/refresh-token'], limit, async (req, res) => {
  const data = await transaction(async (db) => {
    const saved = await one(
      'SELECT * FROM store_sessions WHERE refresh_digest=? AND expires_at>NOW() FOR UPDATE',
      [digest(field(req.body.refresh_token))],
      db,
    );
    check(saved, 'Session expired', 401);
    const user = await publicUser(saved.user_id, db);
    check(user, 'Session expired', 401);
    await query('DELETE FROM store_sessions WHERE id=?', [saved.id], db);
    return session(user, db);
  });
  ok(res, data);
});
routes.post(['/auth/logout', '/admin/logout'], auth, async (req, res) => {
  await query('DELETE FROM store_sessions WHERE id=?', [req.sid]);
  ok(res);
});
routes.get(['/auth/profile', '/auth/verify'], auth, (req, res) =>
  ok(res, { user: req.user, verification_required: enabled, sms_provider: provider }));
routes.get('/admin/profile', auth, admin, (req, res) => ok(res, { user: req.user }));
routes.put('/auth/profile', auth, async (req, res) => {
  const b = req.body;
  await query('UPDATE users SET first_name=?,last_name=?,phone=? WHERE id=?', [
    field(b.first_name),
    field(b.last_name, 100, true) ?? '',
    req.user.role === 'admin' ? field(b.phone, 20, true) : customerPhone(b.phone),
    req.user.id,
  ]);
  ok(res, { user: await publicUser(req.user.id) });
});
// Keep the old login until the owner proves access to the new mailbox.
const emailChangeLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 5,
  keyGenerator: req => String(req.user.id),
  message: { success: false, message: 'Too many email change attempts. Try again in 15 minutes.' },
});
const confirmationLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10,
  message: { success: false, message: 'Too many confirmation attempts. Try again later.' },
});
routes.post('/auth/change-email', auth, emailChangeLimit, async (req, res) => {
  check(enabled, 'Email delivery is unavailable.', 503);
  const address = email(req.body.email);
  const key = token();
  const id = req.user.id;
  const { password_hash } = await one('SELECT password_hash FROM users WHERE id=?', [id]);
  check(typeof req.body.current_password === 'string' &&
    await bcrypt.compare(req.body.current_password, password_hash.replace(/^\$2y\$/, '$2b$')), 'Incorrect password.', 403);
  await transaction(async db => {
    const account = await one('SELECT email,password_hash FROM users WHERE id=? AND is_active=1 FOR UPDATE', [id], db);
    check(account?.password_hash === password_hash && account.email === req.user.email, 'Sign in again.', 409);
    check(!await one('SELECT id FROM users WHERE email=?', [address], db), 'Use a different email address.', 409);
    const recent = await one('SELECT user_id FROM pending_email_changes WHERE user_id=? AND created_at>NOW()-INTERVAL 60 SECOND', [id], db);
    check(!recent, 'Wait a minute before requesting another link.', 429);
    await query('DELETE FROM pending_email_changes WHERE user_id=?', [id], db);
    await query('INSERT INTO pending_email_changes(user_id,new_email,token_digest,expires_at) VALUES (?,?,?,NOW()+INTERVAL 30 MINUTE)',
      [id, address, digest(key)], db);
  });
  try {
    await send(address, 'Confirm your new ' + (await settings()).store_name + ' email',
      'Only confirm if you requested this email change. This link expires in 30 minutes.\n' +
      env.APP_URL + '/pages/verify-email.html#change=' + key);
  } catch {
    await query('DELETE FROM pending_email_changes WHERE user_id=? AND token_digest=?', [id, digest(key)]);
    check(false, 'Could not send the confirmation link. Your sign-in email is unchanged.', 503);
  }
  ok(res, null, 202);
});
routes.post('/auth/confirm-email', confirmationLimit, async (req, res) => {
  const hash = digest(field(req.body.token));
  const invalid = 'This link is invalid or expired. Request a new one in My Profile.';
  const pending = await one('SELECT user_id FROM pending_email_changes WHERE token_digest=?', [hash]);
  check(pending, invalid);
  const id = pending.user_id;
  await transaction(async db => {
    check(await one('SELECT id FROM users WHERE id=? AND is_active=1 FOR UPDATE', [id], db), invalid);
    const change = await one('SELECT new_email FROM pending_email_changes WHERE user_id=? AND token_digest=? AND expires_at>NOW() FOR UPDATE',
      [id, hash], db);
    check(change, invalid);
    await query('UPDATE users SET email=?,email_verified_at=NOW() WHERE id=?', [change.new_email, id], db);
    await query('DELETE FROM pending_email_changes WHERE user_id=?', [id], db);
    await query('DELETE FROM email_verifications WHERE user_id=?', [id], db);
    await query('DELETE FROM password_resets WHERE user_id=?', [id], db);
    await query('DELETE FROM store_sessions WHERE user_id=?', [id], db);
  });
  ok(res, { user_id: id });
});
routes.post('/auth/change-password', auth, limit, async (req, res) => {
  const row = await one('SELECT password_hash FROM users WHERE id=?', [req.user.id]);
  check(
    await bcrypt.compare(String(req.body.current_password || ''), row.password_hash),
    'Incorrect password',
    403,
  );
  await changePassword(req.user.id, await bcrypt.hash(password(req.body.new_password), 12));
  ok(res);
});
async function changePassword(id, hash) {
  await transaction(async (db) => {
    await query('UPDATE users SET password_hash=? WHERE id=?', [hash, id], db);
    await query('DELETE FROM store_sessions WHERE user_id=?', [id], db);
    await query('DELETE FROM pending_email_changes WHERE user_id=?', [id], db);
    await query('DELETE FROM password_resets WHERE user_id=?', [id], db);
  });
}
routes.post('/auth/forgot-password', limit, async (req, res) => {
  check(enabled, 'Email delivery is unavailable', 503);
  const address = email(req.body.email);
  const user = await one('SELECT id FROM users WHERE email=? AND is_active=1', [address]);
  if (user) {
    const key = token();
    const inserted = await query(
      'INSERT INTO password_resets(user_id,token,expires_at) SELECT id,?,NOW()+INTERVAL 30 MINUTE FROM users WHERE id=? AND email=? AND is_active=1',
      [digest(key), user.id, address],
    );
    if (!inserted.affectedRows) return ok(res, null, 202);
    // Send directly so the reset secret is never stored in plaintext in the outbox.
    void send(
      address,
      'Reset your ' + (await settings()).store_name + ' password',
      'Use this link within 30 minutes. Ignore this email if you did not request it.\n' +
        env.APP_URL +
        '/pages/forgot-password.html#reset=' +
        key,
    ).catch((err) => console.warn('Reset email unavailable', err.code));
  }
  ok(res, null, 202);
});
routes.post('/auth/reset-password', limit, async (req, res) => {
  const key = digest(field(req.body.token));
  const row = await one(
    'SELECT user_id FROM password_resets WHERE token=? AND used_at IS NULL AND expires_at>NOW()',
    [key],
  );
  check(row, 'Invalid or expired reset link', 400);
  const hash = await bcrypt.hash(password(req.body.password), 12);
  await transaction(async (db) => {
    await one('SELECT id FROM users WHERE id=? FOR UPDATE', [row.user_id], db);
    const result = await query(
      'UPDATE password_resets SET used_at=NOW() WHERE token=? AND used_at IS NULL AND expires_at>NOW()',
      [key],
      db,
    );
    check(result.affectedRows === 1, 'Invalid or expired reset link');
    await query('UPDATE users SET password_hash=? WHERE id=?', [hash, row.user_id], db);
    await query('DELETE FROM store_sessions WHERE user_id=?', [row.user_id], db);
    await query('DELETE FROM pending_email_changes WHERE user_id=?', [row.user_id], db);
    await query('DELETE FROM password_resets WHERE user_id=?', [row.user_id], db);
  });
  ok(res);
});
routes.post('/newsletter', limit, async (req, res) => {
  await query('INSERT IGNORE INTO newsletter_subscribers(email) VALUES (?)', [email(req.body.email)]);
  ok(res);
});
export default routes;
