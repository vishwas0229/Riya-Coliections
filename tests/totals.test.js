import test from 'node:test';
import assert from 'node:assert/strict';
import { cartLines, totals } from '../backend/src/services/totals.js';
import bcrypt from 'bcryptjs';

test('threshold and tax are calculated in paise', () => {
  assert.deepEqual(totals([{ unit_price: 250, quantity: 2 }]), {
    subtotal: 500,
    tax: 90,
    shipping: 0,
    total: 590,
  });
  assert.equal(totals([{ unit_price: 499.99, quantity: 1 }]).total, 639.99);
});
test('reject invalid and duplicate cart lines', () => {
  const good = { product_id: 1, quantity: 1 };
  for (const items of [[], [good, good], [{ ...good, quantity: 0 }], [{ ...good, quantity: 1.1 }]])
    assert.throws(() => cartLines(items));
});
test('PHP bcrypt prefix remains readable', async () => {
  const hash = await bcrypt.hash('legacy-test-example', 4);
  assert.ok(await bcrypt.compare('legacy-test-example', hash.replace('$2b$', '$2y$')));
});
