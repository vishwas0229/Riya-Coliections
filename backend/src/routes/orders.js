import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { auth, admin } from './auth.js';
import { page, ok, check, number, field } from '../http.js';
import { query, one, transaction } from '../db.js';
import { smsEnabled, mobile, provider } from '../services/sms.js';
import { enabled, notify } from '../services/mail.js';
import { cartLines, totals } from '../services/totals.js';

import { settings } from '../services/settings.js';

const routes = Router();
routes.get('/payments/methods', (req, res) => ok(res, { cod: { name: 'Cash on Delivery', enabled: true } }));
routes.use(['/orders', '/admin/orders', '/payments'], auth);
function nextStatuses(row) {
  if (row.payment_method !== 'cod' || row.payment_status !== 'pending') return [];
  return (transitions[row.status] || []).filter((status) => status !== 'cancelled' || !row.shipped_at);
}
function visible(row) {
  const { checkout_key, ...order } = row;
  const next_statuses = nextStatuses(row);
  return { ...order, next_statuses, can_cancel: next_statuses.includes('cancelled') };
}
async function detail(id, user, db) {
  const row = await one('SELECT * FROM orders WHERE id=?', [id], db);
  check(row && (row.user_id === user.id || user.role === 'admin'), 'Order not found', 404);
  const items = await query(
    `SELECT i.*, (SELECT image_url FROM product_images WHERE product_id=i.product_id
    ORDER BY is_primary DESC,id LIMIT 1) image_url FROM order_items i WHERE order_id=? ORDER BY id`,
    [id],
    db,
  );
  const shipping_address = await one('SELECT * FROM addresses WHERE id=?', [row.shipping_address_id], db);
  const status_history = await query(
    'SELECT status,notes,created_at FROM order_status_history WHERE order_id=? ORDER BY id DESC',
    [id],
    db,
  );
  const payment = await one(
    'SELECT id,order_id,status,amount,currency,payment_method FROM payments WHERE order_id=?',
    [id],
    db,
  );
  const customer = await one(
    'SELECT first_name,last_name,email,phone FROM users WHERE id=?',
    [row.user_id],
    db,
  );
  return { ...visible(row), items, shipping_address, status_history, payment, user: customer };
}
routes.get('/orders/:id', async (req, res) => ok(res, await detail(number(req.params.id), req.user)));
routes.post('/payments/cod', async (req, res) => {
  const order = await detail(number(req.body.order_id), req.user);
  check(order.payment_method === 'cod' && order.user_id === req.user.id, 'COD order not found', 404);
  ok(res, { order });
});

routes.post('/orders', async (req, res) => {
  const b = req.body,
    uid = req.user.id;
  check(b.payment_method === 'cod', 'Only cash on delivery is available', 422);
  const address = number(b.shipping_address_id);
  const lines = cartLines(b.items);
  const key = b.checkout_key;
  check(typeof key === 'string' && /^[\w-]{16,80}$/.test(key), 'Checkout reference required', 422);

  const result = await transaction(async (db) => {
    // Serialize attempts by account before checking the unique checkout reference.
    const buyer = await one('SELECT email_verified_at,phone,role FROM users WHERE id=? AND is_active=1 FOR UPDATE', [uid], db);
    check(buyer, 'Session expired', 401);
    const prior = await one('SELECT * FROM orders WHERE user_id=? AND checkout_key=?', [uid, key], db);
    if (prior) {
      const existing = await detail(prior.id, req.user, db);
      check(
        existing.payment_method === 'cod' &&
          existing.status !== 'cancelled' &&
          address === existing.shipping_address_id &&
          JSON.stringify(lines) === JSON.stringify(cartLines(existing.items)),
        'Checkout changed. Start a new checkout.',
        409,
      );
      return { order: existing, status: 200 };
    }
    const config = await settings(db);
    check(config.checkout_open, 'New orders are paused.', 403);
    check(buyer.role === 'admin' || mobile(buyer.phone), 'Add your mobile number in My Profile before checkout.', 422);
    check(!enabled || buyer.email_verified_at, 'Verify your email in My Profile before checkout.', 403);
    const shippingAddress = await one(
      'SELECT phone FROM addresses WHERE id=? AND user_id=? FOR UPDATE', [address, uid], db,
    );
    check(shippingAddress, 'Address not found', 404);
    check(mobile(shippingAddress.phone), 'Update the delivery mobile number in My Profile.', 422);
    const alerts = b.sms_updates === true;
    if (alerts) {
      check(smsEnabled, 'SMS unavailable. Refresh checkout.', 409);
      check(provider !== 'twilio' || buyer.email_verified_at, 'Verify your email before enabling SMS.', 403);
      check(mobile(shippingAddress.phone), 'Use a valid Indian shipping mobile number for SMS.', 422);
    }
    const items = [];
    for (const [id, quantity] of lines) {
      const p = await one('SELECT * FROM products WHERE id=? AND is_active=1 FOR UPDATE', [id], db);
      check(p && p.stock_quantity >= quantity, 'Insufficient stock. Refresh your cart.', 409);
      items.push({
        product_id: id,
        quantity,
        product_name: p.name,
        product_sku: p.sku,
        unit_price: p.price,
        total_price: (Math.round(p.price * 100) * quantity) / 100,
      });
    }
    const { subtotal, tax, shipping, total } = totals(items, config);
    if (b.expected_total != null) check(Number(b.expected_total) === total, 'The total changed. Refresh checkout to review it.', 409);
    const orderNo = 'EC' + randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase();
    const { insertId: id } = await query(
      `INSERT INTO orders
      (order_number,user_id,checkout_key,status,payment_status,payment_method,subtotal,tax_amount,shipping_amount,total_amount,shipping_address_id,notes)
      VALUES (?,?,?,'confirmed','pending','cod',?,?,?,?,?,?)`,
      [orderNo, uid, key, subtotal, tax, shipping, total, address, field(b.notes, 500, true)],
      db,
    );
    if (alerts) {
      const phone = mobile(shippingAddress.phone);
      const recent = await one(
        'SELECT COUNT(*) n FROM order_sms WHERE phone=? AND opted_in_at>NOW()-INTERVAL 1 DAY', [phone], db,
      );
      check(recent.n < 5, 'Daily SMS limit reached. Uncheck SMS to place this order.', 429);
      await query('INSERT INTO order_sms(order_id,phone,provider) VALUES (?,?,?)', [id,phone,provider], db);
    }
    for (const i of items) {
      await query(
        `INSERT INTO order_items(order_id,product_id,product_name,product_sku,quantity,unit_price,total_price)
        VALUES (?,?,?,?,?,?,?)`,
        [id, i.product_id, i.product_name, i.product_sku, i.quantity, i.unit_price, i.total_price],
        db,
      );
      await query(
        'UPDATE products SET stock_quantity=stock_quantity-? WHERE id=?',
        [i.quantity, i.product_id],
        db,
      );
      await query(
        'DELETE FROM cart_items WHERE user_id=? AND product_id=? AND quantity=?',
        [uid, i.product_id, i.quantity],
        db,
      );
    }
    await query(
      "INSERT INTO payments(order_id,payment_method,amount,status,cod_charges) VALUES (?,'cod',?,'pending',0)",
      [id, total],
      db,
    );
    await query("INSERT INTO order_status_history(order_id,status) VALUES (?,'confirmed')", [id], db);
    const order = await detail(id, req.user, db);
    await notify(db, order, 'confirmed', items);
    return { order, status: 201 };
  });
  ok(res, result.order, result.status);
});

const transitions = {
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  pending: ['confirmed', 'cancelled'],
};
async function transition(req, res) {
  const id = number(req.params.id),
    cancel = req.path.endsWith('/cancel');
  const status = cancel ? 'cancelled' : field(req.body.status, 32);
  await transaction(async (db) => {
    const order = await one('SELECT * FROM orders WHERE id=? FOR UPDATE', [id], db);
    check(order && (!cancel || order.user_id === req.user.id), 'Order not found', 404);
    check(
      order.payment_method === 'cod' && order.payment_status === 'pending',
      'Only unpaid COD orders can be updated',
      409,
    );
    check(
      nextStatuses(order).includes(status),
      'Invalid order transition',
      409,
    );
    const tracking = status === 'shipped' ? field(req.body.tracking_number, 80, true) : null;
    check(!tracking || /^[A-Za-z0-9._ -]+$/.test(tracking), 'Invalid tracking number', 422);
    await query(
      `UPDATE orders SET tracking_number=COALESCE(?,tracking_number),status=?,shipped_at=IF(?='shipped',NOW(),shipped_at),
      delivered_at=IF(?='delivered',NOW(),delivered_at) WHERE id=?`,
      [tracking, status, status, status, id],
      db,
    );
    await query(
      'INSERT INTO order_status_history(order_id,status,notes) VALUES(?,?,?)',
      [id, status, field(req.body?.notes ?? req.body?.reason, 500, true)],
      db,
    );
    if (status === 'cancelled') {
      const items = await query(
        'SELECT product_id,quantity FROM order_items WHERE order_id=? ORDER BY product_id',
        [id],
        db,
      );
      for (const item of items)
        await query(
          'UPDATE products SET stock_quantity=stock_quantity+? WHERE id=?',
          [item.quantity, item.product_id],
          db,
        );
      await query("UPDATE payments SET status='cancelled',cancelled_at=NOW() WHERE order_id=?", [id], db);
    }
    await notify(db, { ...order, status, tracking_number: tracking || order.tracking_number }, status);
  });
  ok(res);
}
routes.put('/orders/:id/cancel', transition);
routes.put('/orders/:id/status', admin, transition);
routes.put('/payments/cod/confirm/:id', admin, async (req, res) => {
  const id = number(req.params.id);
  await transaction(async (db) => {
    const order = await one(
      "SELECT * FROM orders WHERE id=? AND status='delivered' AND payment_method='cod' AND payment_status='pending' FOR UPDATE",
      [id],
      db,
    );
    check(order, 'Expected a delivered unpaid COD order');
    const result = await query(
      "UPDATE payments SET status='completed',confirmed_at=NOW() WHERE order_id=? AND status='pending' AND payment_method='cod'",
      [id],
      db,
    );
    check(result.affectedRows === 1, 'Payment already collected or missing', 409);
    await query("UPDATE orders SET payment_status='paid' WHERE id=?", [id], db);
    await notify(db, { ...order, payment_status: 'paid' }, 'payment received');
  });
  ok(res, { confirmed: true, status: 'completed' });
});

async function listOrders(q, uid) {
  const pager = page(q),
    args = [],
    conditions = ['1=1'];
  if (uid) {
    conditions.push('o.user_id=?');
    args.push(uid);
  }
  for (const key of ['status', 'payment_method', 'payment_status'])
    if (q[key]) {
      conditions.push('o.' + key + '=?');
      args.push(field(q[key]));
    }
  if (q.search) {
    conditions.push("CONCAT_WS(' ',o.order_number,u.first_name,u.last_name,u.email) LIKE ?");
    args.push('%' + field(q.search, 200) + '%');
  }
  if (q.date_from) {
    conditions.push('o.created_at>=?');
    args.push(field(q.date_from));
  }
  if (q.date_to) {
    conditions.push('o.created_at<DATE_ADD(?,INTERVAL 1 DAY)');
    args.push(field(q.date_to));
  }
  const from =
    ' FROM orders o LEFT JOIN users u ON u.id=o.user_id LEFT JOIN addresses a ON a.id=o.shipping_address_id WHERE ' +
    conditions.join(' AND ');
  const { total } = await one('SELECT COUNT(*) total' + from, args);
  const columns = new Map([
    ['created_at', 'o.created_at'], ['order_number', 'o.order_number'], ['status', 'o.status'],
    ['total_amount', 'o.total_amount'], ['customer_name', 'u.first_name'],
  ]);
  const sort = columns.get(q.sort_by) || 'o.created_at';
  const direction = q.sort_order === 'asc' ? 'ASC' : 'DESC';
  const rows = await query(
    `SELECT o.*,u.first_name,u.last_name,u.email,a.city shipping_location,
    (SELECT COUNT(*) FROM order_items WHERE order_id=o.id) items_count,
    (SELECT SUM(quantity) FROM order_items WHERE order_id=o.id) total_items` +
      from +
      ` ORDER BY ${sort} ${direction},o.id ${direction}` +
      pager.limit,
    args,
  );
  const orders = rows.map(({ first_name, last_name, email, ...row }) => ({
    ...visible(row),
    user: { first_name, last_name, email },
  }));
  return { orders, pagination: pager.meta(total) };
}
async function stats() {
  const rows = await query('SELECT status,COUNT(*) n FROM orders GROUP BY status');
  const by_status = Object.fromEntries(rows.map((r) => [r.status, r.n]));
  const revenue = await one(
    "SELECT COALESCE(SUM(total_amount),0) total_revenue, COALESCE(AVG(total_amount),0) average_order_value FROM orders WHERE payment_status='paid'",
  );
  return { by_status, total_orders: rows.reduce((n, r) => n + r.n, 0), revenue };
}
routes.get('/orders', async (req, res) => {
  const result = await listOrders(req.query, req.user.id);
  ok(res, result, 200, result.pagination);
});
routes.get('/admin/orders', admin, async (req, res) => {
  const result = await listOrders(req.query);
  ok(res, { ...result, statistics: await stats() }, 200, result.pagination);
});
routes.get('/admin/dashboard', auth, admin, async (req, res) => {
  const { by_status: s, total_orders, revenue } = await stats();
  const overview = await one(`SELECT COUNT(*) total_products,COALESCE(SUM(stock_quantity<=(SELECT low_stock_limit FROM store_settings WHERE id=1)),0) low_stock,
    (SELECT COUNT(*) FROM users WHERE role='customer') total_customers FROM products WHERE is_active=1`);
  const top_products =
    await query(`SELECT i.product_id id,i.product_name name,SUM(i.quantity) total_sold,SUM(i.total_price) total_revenue
    FROM order_items i JOIN orders o ON i.order_id=o.id WHERE o.payment_status='paid'
    GROUP BY i.product_id,i.product_name ORDER BY total_sold DESC LIMIT 5`);
  ok(res, {
    overview: {
      ...overview,
      ...revenue,
      total_orders,
      pending: (s.pending || 0) + (s.confirmed || 0),
      processing: s.processing || 0,
    },
    recent_orders: (await listOrders({ limit: 10 })).orders,
    top_products,
  });
});
routes.get('/admin/users', auth, admin, async (req, res) => {
  const pager = page(req.query);
  const users = await query(
    'SELECT id,email,first_name,last_name,phone,is_active,role,created_at FROM users ORDER BY id DESC' +
      pager.limit,
  );
  ok(res, { users, pagination: pager.meta((await one('SELECT COUNT(*) total FROM users')).total) });
});
export default routes;
