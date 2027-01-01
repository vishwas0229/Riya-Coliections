import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { paths, fonts } from './paths.js';
import { env, one, pool } from './db.js';
import { startMailer, enabled } from './services/mail.js';
import { ok } from './http.js';
import storefront from './routes/storefront.js';
import contact from './routes/contact.js';
import accounts from './routes/auth.js';
import products from './routes/catalog.js';
import customer from './routes/customer.js';
import management from './routes/management.js';
import orders from './routes/orders.js';

const port = Number(env.PORT || 8000);
env.APP_URL = new URL(env.APP_URL || 'http://127.0.0.1:' + port).origin;
if (env.APP_ENV === 'production' && (!enabled || !env.APP_URL.startsWith('https://'))) {
  throw new Error('Production requires an HTTPS APP_URL and SMTP settings');
}
const app = express();
app.disable('x-powered-by');
if (env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(env.TRUST_PROXY_HOPS));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'SAMEORIGIN',
  });
  next();
});
app.use(
  '/api',
  rateLimit({ windowMs: 60000, limit: 300 }),
  express.json({ limit: '256kb' }),
  (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.body ??= {};
    next();
  },
);
app.get('/api/health', async (req, res) => {
  await one('SELECT id,channel FROM store_outbox LIMIT 1');
  ok(res, { status: 'healthy', database: 'connected', smtp: enabled ? 'configured' : 'disabled' });
});
app.use('/api', contact, accounts, products, customer, orders, management);
app.use('/api', (req, res) => res.status(404).json({ success: false, message: 'Endpoint unavailable' }));
app.get(['/orders', '/pages/orders.html'], (req, res) => res.redirect('/pages/profile.html#orders'));
app.get('/admin', (req, res) => res.redirect('/pages/admin-login.html'));
app.get('/product/:id', (req, res) =>
  res.redirect('/pages/product.html?id=' + encodeURIComponent(req.params.id)),
);
for (const name of [
  'products',
  'product',
  'help',
  'terms',
  'contact',
  'profile',
  'wishlist',
  'login',
  'register',
  'checkout',
  'cart',
]) {
  app.get('/' + name, (req, res) =>
    res.redirect('/pages/' + name + '.html' + new URL(req.originalUrl, env.APP_URL).search),
  );
}
// Preserve storefront URLs already stored in MySQL and linked from HTML.
for (const [name, file] of Object.entries(fonts)) {
  app.get('/assets/fonts/' + name, (req, res) => res.sendFile(file));
}
app.use(storefront);
app.use(express.static(paths.frontend, { dotfiles: 'deny' }));
app.use('/assets', express.static(paths.images, { dotfiles: 'deny', index: false }));
app.use('/uploads', express.static(paths.uploads, { dotfiles: 'deny', index: false }));
// Upgrades can still read old uploads until their storage volume is moved.
app.use('/uploads', express.static(paths.legacyUploads, { dotfiles: 'deny', index: false }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const conflict = err.code === 'ER_DUP_ENTRY';
  const status = conflict
    ? 409
    : err.name === 'MulterError'
      ? 422
      : err.status >= 400 && err.status <= 599
        ? err.status
        : 500;
  if (status >= 500) console.error(req.method, req.path, err.code || err.name);
  res
    .status(status)
    .json({
      success: false,
      message: conflict
        ? 'Entry already exists'
        : err.expose && !err.type
          ? err.message
          : status < 500
            ? 'Invalid request'
            : 'Service unavailable',
    });
});

await one('SELECT id,channel FROM store_outbox LIMIT 1');
const timer = startMailer();
const server = app.listen(port, env.HOST || '127.0.0.1', () =>
  console.log('e-Com listening on port', port),
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    clearInterval(timer);
    server.close(() => pool.end());
  });
