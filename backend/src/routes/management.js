import { Router } from 'express';
import { auth, admin } from './auth.js';
import { page, ok, check, field, number } from '../http.js';
import { one, query, transaction } from '../db.js';
import { enabled } from '../services/mail.js';
import { settings, saveSettings } from '../services/settings.js';
import { photos, withImages } from '../services/images.js';
import { provider } from '../services/sms.js';

const routes = Router();
routes.get('/products/:id/reviews', async (req, res) => {
  const pager = page(req.query);
  const id = number(req.params.id);
  const from = ` FROM product_reviews r JOIN users u ON u.id=r.user_id JOIN products p ON p.id=r.product_id
    WHERE r.product_id=? AND r.is_visible=1 AND p.is_active=1`;
  const { total } = await one('SELECT COUNT(*) total' + from, [id]);
  const reviews = await query(
    'SELECT u.first_name,r.rating,r.comment,r.created_at' + from + ' ORDER BY r.id DESC' + pager.limit, [id],
  );
  ok(res, reviews, 200, pager.meta(total));
});
routes.post('/products/:id/reviews', auth, async (req, res) => {
  check((await settings()).reviews_open, 'New reviews are paused.', 403);
  const id = number(req.params.id);
  const purchase = await one(
    `SELECT o.id FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id
     WHERE o.user_id=? AND i.product_id=? AND o.status='delivered' AND p.is_active=1 LIMIT 1`,
    [req.user.id, id],
  );
  check(purchase, 'You can review a product once it has been delivered.', 403);
  await query('INSERT INTO product_reviews(product_id,user_id,rating,comment) VALUES (?,?,?,?)',
    [id, req.user.id, number(req.body.rating, 1, 5), field(req.body.comment, 800)]);
  ok(res, null, 201);
});

routes.use('/admin', auth, admin);
routes.get('/admin/customers', async (req, res) => {
  const pager = page(req.query);
  const args = [];
  let filter = " FROM users u WHERE u.role='customer'";
  if (req.query.search) {
    filter += " AND CONCAT_WS(' ',u.first_name,u.last_name,u.email,u.phone) LIKE ?";
    args.push('%' + field(req.query.search, 150) + '%');
  }
  if (req.query.filter === 'unverified') filter += ' AND u.email_verified_at IS NULL';
  if (req.query.filter === 'inactive') filter += ' AND u.is_active=0';
  const { total } = await one('SELECT COUNT(*) total' + filter, args);
  const rows = await query(
    `SELECT u.id,u.first_name,u.last_name,u.email,u.phone,u.is_active,u.email_verified_at,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id=u.id) orders` + filter + ' ORDER BY u.id DESC' + pager.limit,
    args,
  );
  ok(res, rows, 200, pager.meta(total));
});
routes.put('/admin/customers/:id', async (req, res) => {
  const id = number(req.params.id);
  const active = req.body.active;
  check(typeof active === 'boolean');
  await transaction(async db => {
    const result = await query("UPDATE users SET is_active=? WHERE id=? AND role='customer'", [active, id], db);
    check(result.affectedRows, 'Customer not found', 404);
    if (!active) await query('DELETE FROM store_sessions WHERE user_id=?', [id], db);
  });
  ok(res);
});
routes.put('/admin/inventory/:id', async (req, res) => {
  // Fail on a stale stock count so a checkout or cancellation cannot be silently overwritten.
  const result = await query('UPDATE products SET stock_quantity=? WHERE id=? AND stock_quantity=?',
    [number(req.body.stock, 0), number(req.params.id), number(req.body.previous, 0)]);
  check(result.affectedRows, 'Stock changed. Refresh the inventory and try again.', 409);
  ok(res);
});
routes.get('/admin/analytics', async (req, res) => {
  const days = number(req.query.days || 30, 1, 365);
  const period = ' WHERE o.created_at >= TIMESTAMPADD(DAY,?,CURDATE())';
  const daily = await query(
    `SELECT DATE(o.created_at) day,COUNT(*) placed,SUM(o.status='cancelled') cancelled,
     SUM(o.status='delivered') delivered FROM orders o` + period + ' GROUP BY day ORDER BY day DESC', [1-days],
  );
  const best = await query(
    `SELECT i.product_name name,SUM(i.quantity) units FROM order_items i JOIN orders o ON o.id=i.order_id` +
    period + " AND o.status='delivered' GROUP BY i.product_id,i.product_name ORDER BY units DESC LIMIT 10", [1-days],
  );
  ok(res, { daily, best });
});
routes.get('/admin/settings', async (req, res) => {
  const { low_stock_limit } = await one('SELECT low_stock_limit FROM store_settings WHERE id=1');
  const queue = await query(
    `SELECT channel, SUM(sent_at IS NOT NULL) submitted,
       SUM(sent_at IS NULL AND attempts<8) waiting, SUM(sent_at IS NULL AND attempts>=8) failed
       FROM store_outbox GROUP BY channel`,
  );
  ok(res, { site: await settings(), categories: await query('SELECT id,name,description,is_active FROM categories ORDER BY sort_order,id'), low_stock_limit, queue, smtp: enabled, sms: provider, user: req.user });
});
routes.put('/admin/settings', async (req, res) => {
  ok(res, await saveSettings(req.body));
});
routes.post('/admin/settings/images', photos.fields([{ name:'logo', maxCount:1 }, { name:'hero_image', maxCount:1 }]), async (req, res) => {
  const files = Object.values(req.files || {}).flat();
  check(files.length, 'Choose a logo or hero image.', 422);
  const updated = await withImages(files, 'store', urls =>
    saveSettings({}, Object.fromEntries(files.map((file, i) => [file.fieldname, urls[i]]))));
  ok(res, updated);
});
routes.get('/admin/reviews', async (req, res) => {
  const pager = page(req.query);
  const {total} = await one('SELECT COUNT(*) total FROM product_reviews');
  const reviews = await query(
    `SELECT r.id,r.rating,r.comment,r.is_visible,p.name FROM product_reviews r JOIN products p ON p.id=r.product_id
      ORDER BY r.id DESC` + pager.limit,
  );
  ok(res, reviews, 200, pager.meta(total));
});
routes.put('/admin/reviews/:id', async (req, res) => {
  check(typeof req.body.visible === 'boolean');
  const result = await query('UPDATE product_reviews SET is_visible=? WHERE id=?',
    [req.body.visible, number(req.params.id)]);
  check(result.affectedRows, 'Review not found', 404);
  ok(res);
});
export default routes;
