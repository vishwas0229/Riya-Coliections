import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../db.js';
import { check, email, field, ok } from '../http.js';
import { enabled, transport } from '../services/mail.js';

import { settings } from '../services/settings.js';

const topics = new Map([
  ['order', 'Order & delivery'],
  ['product', 'Product question'],
  ['return', 'Returns & exchanges'],
  ['account', 'Account support'],
  ['other', 'General enquiry'],
]);
const limit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many messages. Please try again in 15 minutes.' },
});

const routes = Router();
routes.post('/contact', limit, async (req, res) => {
  check(req.is('application/json'), 'Use the contact form.', 415);
  const { name, email: address, topic, order_number, message } = req.body;
  const subject = topics.get(topic);
  check(subject, 'Choose a support topic.', 422);
  const customer = field(name, 100);
  check(!/[\r\n]/.test(customer), 'Enter your name on one line.', 422);
  const replyTo = email(address);
  check(!/[:()[\]\\\x00-\x1f\x7f]/.test(address), 'Enter a valid email address.', 422);
  const order = field(order_number, 50, true);
  check(!order || /^[A-Za-z0-9_-]+$/.test(order), 'Check the order number.', 422);
  const text = typeof message === 'string' ? message.trim() : '';
  check(text.length >= 10 && text.length <= 2000 && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text),
    'Please include 10 to 2000 characters in your message.', 422);

  // Visitor input can never set the delivery address or sender.
  const config = await settings();
  const inbox = config.support_email || env.SUPPORT_EMAIL || env.STORE_NOTIFY_EMAIL || env.SMTP_FROM;
  check(enabled && inbox, 'Email support is temporarily unavailable. Try again later.', 503);
  try {
    await transport.sendMail({
      from: env.SMTP_FROM,
      to: inbox,
      replyTo: { address: replyTo },
      subject: '[' + config.store_name + '] ' + subject,
      text: [
        'Customer support request',
        'Name: ' + customer,
        'Email (supplied by customer): ' + replyTo,
        'Topic: ' + subject,
        ...(order ? ['Order: ' + order] : []),
        '',
        text,
      ].join('\n'),
    });
  } catch {
    check(false, 'We could not send your message. Please try again later.', 503);
  }
  ok(res);
});

export default routes;
