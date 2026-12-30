import { check, number } from '../http.js';

export function cartLines(items) {
  check(Array.isArray(items) && items.length > 0 && items.length <= 100, 'Invalid cart', 422);
  const lines = items
    .map((i) => [number(i?.product_id), number(i?.quantity, 1, 99)])
    .sort(([a], [b]) => a - b);
  check(new Set(lines.map(([id]) => id)).size === lines.length, 'Duplicate product', 422);
  return lines;
}
export function totals(items) {
  const subtotal = items.reduce((sum, i) => sum + Math.round(i.unit_price * 100) * i.quantity, 0);
  const tax = Math.round((subtotal * 18) / 100);
  const shipping = subtotal >= 50000 ? 0 : 5000;
  const total = subtotal + tax + shipping;
  check(total <= 9999999999, 'Order exceeds supported total', 422);
  return { subtotal: subtotal / 100, tax: tax / 100, shipping: shipping / 100, total: total / 100 };
}
