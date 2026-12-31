import { sendSms, smsEnabled, provider } from './sms.js';
import { settings } from './settings.js';
import nodemailer from 'nodemailer';
import { env, required, query, one, transaction } from '../db.js';

const localTest = env.APP_ENV === 'testing' && env.SMTP_HOST === '127.0.0.1';
export const enabled = Boolean(env.SMTP_HOST);
export const transport =
  enabled &&
  nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    requireTLS: !localTest,
    ignoreTLS: localTest,
    auth: localTest ? undefined : { user: required('SMTP_USER'), pass: required('SMTP_PASS') },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
if (enabled) required('SMTP_FROM');

export function send(to, subject, text, event) {
  return transport.sendMail({
    from: env.SMTP_FROM,
    to,
    subject,
    text,
    ...(event ? { messageId: '<riya-' + event + '@' + new URL(required('APP_URL')).hostname + '>' } : {}),
  });
}

// Write the notification in the same transaction as the order. SMTP runs after commit.
export async function notify(db, order, event, items = []) {
  const customer = await one('SELECT email FROM users WHERE id=?', [order.user_id], db);
  if (!customer) return;
  const config = await settings(db);
  const title = `${config.store_name} · Order ${order.order_number} · ${event}`;
  const lines = items.map((i) => `${i.quantity} × ${i.product_name} — ₹${Number(i.total_price).toFixed(2)}`);
  const paid = order.payment_status === 'paid';
  const text = [
    `Order ${order.order_number} is ${event}.`,
    ...(event === 'shipped' && order.tracking_number ? ['Tracking number: ' + order.tracking_number] : []),
    ...lines,
    `Total ₹${Number(order.total_amount).toFixed(2)}`,
    order.status === 'cancelled'
      ? 'No payment is due.'
      : paid
        ? 'Cash payment received.'
        : 'Cash on delivery. Please pay at delivery.',
    env.APP_URL + '/pages/profile.html#orders',
  ].join('\n');
  if (order.status === event) {
    const subscription = await one('SELECT phone FROM order_sms WHERE order_id=?', [order.id], db);
    if (subscription) {
      const body = `${config.store_name}: Order ${order.order_number} is ${event}.${event === 'cancelled' ? ' No payment due.' : ''}`;
      await query(
        "INSERT INTO store_outbox(channel,order_id,event_key,recipient,subject,body) VALUES ('sms',?,?,?,?,?)",
        [order.id, `${order.id}-${event}-sms`, subscription.phone, title, body], db,
      );
    }
  }
  const recipients = new Set([customer.email]);
  const owner = config.order_email || env.STORE_NOTIFY_EMAIL;
  if (owner) recipients.add(owner);
  let n = 0;
  for (const to of recipients) {
    await query(
      'INSERT INTO store_outbox(order_id,event_key,recipient,subject,body) VALUES (?,?,?,?,?)',
      [order.id, `${order.id}-${event.replaceAll(' ', '-')}-${n++}`, to, title, text],
      db,
    );
  }
  await query(
    "INSERT INTO notifications(user_id,type,title,message,data) VALUES (?,'order_status',?,?,?)",
    [order.user_id, title, text, JSON.stringify({ order_id: order.id, status: order.status })],
    db,
  );
}

async function deliver() {
  const job = await transaction(async (db) => {
    // Keep updates for the same recipient and order in sequence during a retry.
    const row = await one(
      `SELECT * FROM store_outbox j WHERE j.sent_at IS NULL AND j.attempts<8
      AND ((j.channel='email' AND ?=1) OR (j.channel='sms' AND EXISTS (
        SELECT 1 FROM order_sms opt WHERE opt.order_id=j.order_id AND opt.provider=?
      )))
      AND j.available_at<=CURRENT_TIMESTAMP AND NOT EXISTS (
        SELECT 1 FROM store_outbox prior WHERE prior.order_id=j.order_id
        AND prior.recipient=j.recipient AND prior.id<j.id AND prior.sent_at IS NULL AND prior.attempts<8
      ) ORDER BY j.id LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [Number(enabled), provider],
      db,
    );
    if (row)
      await query(
        'UPDATE store_outbox SET attempts=attempts+1,available_at=NOW()+INTERVAL 2 MINUTE WHERE id=?',
        [row.id],
        db,
      );
    return row;
  });
  if (!job) return false;
  try {
    let providerId = null;
    if (job.channel === 'sms') providerId = await sendSms(job.recipient, job.body);
    else await send(job.recipient, job.subject, job.body, job.event_key);
    await query('UPDATE store_outbox SET sent_at=NOW(),last_error=NULL,provider_id=? WHERE id=?', [providerId, job.id]);
  } catch (err) {
    const code = String(err.code || 'DELIVERY_ERROR').slice(0, 64);
    await query('UPDATE store_outbox SET last_error=?,available_at=TIMESTAMPADD(MINUTE,?,NOW()) WHERE id=?', [
      code,
      2 ** job.attempts,
      job.id,
    ]);
    console.warn('Notification retry scheduled', job.id, code);
  }
  return true;
}

export function startMailer() {
  if (!enabled && !smsEnabled) {
    console.warn('SMTP not configured. Order messages stay queued.');
    return;
  }
  let busy = false;
  return setInterval(
    async () => {
      if (busy) return;
      busy = true;
      try {
        for (let i = 0; i < 20 && (await deliver()); i++) {
          /* drain due jobs */
        }
      } catch (err) {
        console.warn('Mail queue unavailable', err.code);
      } finally {
        busy = false;
      }
    },
    localTest ? 150 : 3000,
  );
}
