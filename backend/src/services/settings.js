import { one, query, transaction } from '../db.js';
import { check, email, field, number } from '../http.js';

const defaults = {
  store_name: 'e-Com',
  hero_label: 'The beauty edit',
  hero_title: 'Discover Your',
  hero_highlight: 'Natural Beauty',
  hero_description: 'From everyday skincare to a bold red lip, find the beauty essentials that feel like you.',
  about: 'Browse makeup, hair care and skincare. Sign in to save products, keep a cart and place orders.',
  announcement: '',
  support_phone: '',
  support_email: '',
  order_email: '',
  delivery_fee: 50,
  free_shipping: 500,
  tax_rate: 18,
  registration_open: true,
  checkout_open: true,
  reviews_open: true,
  show_promotions: true,
  hero_image: '/assets/hero-img-optimized.jpg',
  logo: '/assets/logo.svg',
};

export async function settings(db, lock = false) {
  const row = await one('SELECT preferences FROM store_settings WHERE id=1' + (lock ? ' FOR UPDATE' : ''), [], db);
  const saved = typeof row.preferences === 'string' ? JSON.parse(row.preferences) : row.preferences;
  return { ...defaults, ...saved };
}

// Mail routing addresses are private, even when the admin has supplied overrides.
export function storefront(config) {
  const { support_email, order_email, ...visible } = config;
  return visible;
}

export async function saveSettings(input, assets = {}) {
  const changes = {};
  for (const [key, max] of Object.entries({
    store_name: 32, hero_label: 45, hero_title: 36, hero_highlight: 36, hero_description: 260,
    about: 1200, announcement: 180, support_phone: 24,
  })) {
    if (key in input) changes[key] = field(input[key], max, ['announcement','support_phone'].includes(key)) || '';
  }
  if (changes.store_name) check(!/[\r\n]/.test(changes.store_name), 'Enter the name on one line.', 422);
  if (changes.support_phone) check(/^\+?[\d ()-]{7,24}$/.test(changes.support_phone), 'Invalid support phone.', 422);
  for (const key of ['support_email', 'order_email']) {
    if (key in input) changes[key] = input[key] === '' ? '' : email(input[key]);
  }
  for (const key of ['registration_open', 'checkout_open', 'reviews_open', 'show_promotions']) {
    if (!(key in input)) continue;
    check(typeof input[key] === 'boolean', 'Use on or off.', 422);
    changes[key] = input[key];
  }
  for (const key of ['delivery_fee', 'free_shipping', 'tax_rate']) {
    if (!(key in input)) continue;
    const value = input[key];
    check((typeof value === 'string' || typeof value === 'number') && /^\d{1,6}(\.\d{1,2})?$/.test(value)
      && +value <= (key === 'tax_rate' ? 100 : 999999), 'Check the shipping and tax amounts.', 422);
    changes[key] = +value;
  }
  for (const key of ['hero_image', 'logo']) {
    if (input['reset_' + key] === true) changes[key] = defaults[key];
  }
  check('limit' in input || Object.keys(changes).length || Object.keys(assets).length, 'No settings to update.', 422);
  return transaction(async db => {
    const current = await settings(db, true);
    const updated = { ...current, ...changes, ...assets };
    const limit = 'limit' in input ? number(input.limit, 0, 99999) : null;
    await query('UPDATE store_settings SET preferences=?,low_stock_limit=COALESCE(?,low_stock_limit) WHERE id=1',
      [JSON.stringify(updated), limit], db);
    return updated;
  });
}
