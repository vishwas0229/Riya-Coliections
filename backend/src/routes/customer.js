import { Router } from 'express';
import { auth } from './auth.js';
import { number, field, check, ok } from '../http.js';
import { query, one, transaction } from '../db.js';

import { mobile } from '../services/sms.js';

const routes = Router();
routes.use(['/cart', '/addresses', '/notifications'], auth);
routes.get('/notifications', async (req, res) => {
  const rows = await query(
    'SELECT id,title,is_read,created_at,data FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 25',
    [req.user.id],
  );
  ok(res, rows);
});
routes.put('/notifications/read', async (req, res) => {
  await query('UPDATE notifications SET is_read=1 WHERE user_id=? AND id<=?', [req.user.id,number(req.body.through)]);
  ok(res);
});
async function cart(req, res) {
  const items = await query(
    `SELECT c.product_id,c.quantity,p.name,p.brand,p.sku,p.price,
    IF(p.is_active,p.stock_quantity,0) stock_quantity,
    (SELECT image_url FROM product_images WHERE product_id=p.id ORDER BY is_primary DESC,sort_order,id LIMIT 1) image_url
    FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=? ORDER BY c.product_id`,
    [req.user.id],
  );
  const count = items.reduce((n, item) => n + item.quantity, 0);
  ok(res, { items, count, itemCount: count });
}
routes.get('/cart', cart);
async function saveCart(req, res) {
  const user = req.user.id,
    id = number(req.body.productId ?? req.body.product_id);
  const amount = number(req.body.quantity, 1, 99);
  await transaction(async (db) => {
    const product = await one(
      'SELECT stock_quantity FROM products WHERE id=? AND is_active=1 FOR UPDATE',
      [id],
      db,
    );
    const item = await one(
      'SELECT quantity FROM cart_items WHERE user_id=? AND product_id=? FOR UPDATE',
      [user, id],
      db,
    );
    const add = req.method === 'POST';
    check(add || item, 'Cart item not found', 404);
    const qty = amount + (add && item ? item.quantity : 0);
    check(product && qty <= Math.min(99, product.stock_quantity), 'Quantity exceeds available stock', 409);
    await query(
      'INSERT INTO cart_items(user_id,product_id,quantity) VALUES (?,?,?) ON DUPLICATE KEY UPDATE quantity=?',
      [user, id, qty, qty],
      db,
    );
  });
  return cart(req, res);
}
routes.post('/cart/add', saveCart);
routes.put('/cart/update', saveCart);
routes.delete('/cart/remove/:id', async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id=? AND product_id=?', [
    req.user.id,
    number(req.params.id),
  ]);
  return cart(req, res);
});
routes.delete('/cart/clear', async (req, res) => {
  await query('DELETE FROM cart_items WHERE user_id=?', [req.user.id]);
  return cart(req, res);
});

const view = (row) => ({ ...row, is_saved: Boolean(row.is_saved), is_default: Boolean(row.is_default) });
routes.get('/addresses', async (req, res) => {
  const rows = await query(
    'SELECT * FROM addresses WHERE user_id=? AND is_saved=1 ORDER BY is_default DESC,id DESC',
    [req.user.id],
  );
  ok(res, { addresses: rows.map(view) });
});
async function saveAddress(req, res) {
  const uid = req.user.id;
  const address = await transaction(async (db) => {
    await one('SELECT id FROM users WHERE id=? FOR UPDATE', [uid], db);
    let id = req.params.id && number(req.params.id);
    const prev =
      id &&
      (await one(
        'SELECT * FROM addresses WHERE user_id=? AND id=? AND is_saved=1 FOR UPDATE',
        [uid, id],
        db,
      ));
    check(!id || prev, 'Address not found', 404);
    const data = { ...prev };
    for (const [key, value] of Object.entries(req.body))
      data[key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())] = value;
    const saved = id ? 1 : Number(Boolean(data.is_saved ?? true));
    const values = {
      user_id: uid,
      first_name: field(data.first_name),
      last_name: field(data.last_name, 100, true) ?? '',
      address_line1: field(data.address_line1, 255),
      address_line2: field(data.address_line2, 255, true),
      type: field(data.type || 'home'),
      city: field(data.city),
      state: field(data.state),
      country: field(data.country || 'India'),
      postal_code: field(data.postal_code, 20),
      phone: mobile(field(data.phone, 20)),
      is_saved: saved,
      is_default: Number(saved && Boolean(data.is_default)),
    };
    check(values.phone, 'Enter a valid Indian mobile number.', 422);
    check(['home', 'work', 'other'].includes(values.type), 'Invalid address type', 422);
    if (values.is_default) await query('UPDATE addresses SET is_default=0 WHERE user_id=?', [uid], db);
    // Keep past order addresses stable when an address book entry changes.
    if (
      id &&
      Object.keys(values).some((k) => k !== 'is_default' && values[k] !== prev[k]) &&
      (await one(
        'SELECT id FROM orders WHERE shipping_address_id=? OR billing_address_id=? LIMIT 1',
        [id, id],
        db,
      ))
    ) {
      await query('UPDATE addresses SET is_saved=0,is_default=0 WHERE id=?', [id], db);
      id = null;
    }
    const assignments = Object.keys(values)
      .map((k) => k + '=?')
      .join(',');
    if (id)
      await query('UPDATE addresses SET ' + assignments + ' WHERE id=?', [...Object.values(values), id], db);
    else id = (await query('INSERT INTO addresses SET ' + assignments, Object.values(values), db)).insertId;
    return view(await one('SELECT * FROM addresses WHERE id=?', [id], db));
  });
  ok(res, { address }, req.method === 'POST' ? 201 : 200);
}
routes.post('/addresses', saveAddress);
routes.put('/addresses/:id', saveAddress);
routes.delete('/addresses/:id', async (req, res) => {
  const result = await query(
    'UPDATE addresses SET is_saved=0,is_default=0 WHERE user_id=? AND id=? AND is_saved=1',
    [req.user.id, number(req.params.id)],
  );
  check(result.affectedRows, 'Address not found', 404);
  ok(res);
});
export default routes;
