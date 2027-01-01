import { check, number } from '../http.js';

export function cartLines(items) {
  check(Array.isArray(items) && items.length > 0 && items.length <= 100, 'Invalid cart', 422);
  const lines = items
    .map((i) => [number(i?.product_id), number(i?.quantity, 1, 99)])
    .sort(([a], [b]) => a - b);
  check(new Set(lines.map(([id]) => id)).size === lines.length, 'Duplicate product', 422);
  return lines;
}
export function totals(items, { tax_rate = 18, free_shipping = 500, delivery_fee = 50 } = {}) {
  const subtotal = items.reduce((sum, i) => sum + Math.round(i.unit_price * 100) * i.quantity, 0);
  const tax = Math.round(subtotal * Math.round(tax_rate * 100) / 10000);
  const shipping = subtotal >= Math.round(free_shipping * 100) ? 0 : Math.round(delivery_fee * 100);
  const total = subtotal + tax + shipping;
  check(total <= 9999999999, 'Order exceeds supported total', 422);
  return { subtotal: subtotal / 100, tax: tax / 100, shipping: shipping / 100, total: total / 100 };
}
