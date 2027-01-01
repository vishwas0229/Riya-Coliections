import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const sql = (query) =>
  execFileSync(
    'mysql',
    ['-h', process.env.DB_HOST, '-u', process.env.DB_USER, '-N', process.env.DB_NAME, '-e', query],
    { env: { ...process.env, MYSQL_PWD: process.env.DB_PASSWORD }, encoding: 'utf8' },
  ).trim();
const origin = 'http://127.0.0.1:8010';
let token;
async function api(method, path, body, expected = 200) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(origin + '/api' + path, { method, headers, body: JSON.stringify(body) });
  const raw = await res.text();
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(path + ' invalid JSON ' + raw.slice(0, 140));
  }
  assert.equal(res.status, expected, path + ' ' + res.status + ' ' + String(json.message).slice(0, 160));
  assert.equal(json.success, expected < 400, path);
  console.log(method, path, res.status);
  return json.data;
}
await api('GET', '/health');
assert.equal(new URL((await fetch(origin + '/contact')).url).pathname, '/pages/contact.html');
const enquiry = { name: 'Guest', email: 'guest@example.test', topic: 'order', message: 'Where is my order?' };
await api('POST', '/contact', { ...enquiry, message: 'short' }, 422);
await api('POST', '/contact', { ...enquiry, topic: 'unknown' }, 422);
await api('POST', '/contact', { ...enquiry, email: 'a@example.test\r\nBcc: b@example.test' }, 422);
await api('GET', '/cart', undefined, 401);
await api('POST', '/cart/add', { productId: 1, quantity: 1 }, 401);
await api('PUT', '/cart/update', { productId: 1, quantity: 2 }, 401);
await api('DELETE', '/cart/remove/1', undefined, 401);
await api('DELETE', '/cart/clear', undefined, 401);
assert.equal(sql('SELECT COUNT(*) FROM cart_items'), '0');
for (const [path, type] of [
  ['/assets/css/main.css', 'text/css'],
  ['/assets/css/theme.css', 'text/css'],
  ['/assets/fonts/remixicon.css', 'text/css'],
  ['/assets/fonts/inter.woff2', 'font/woff2'],
  ['/assets/fonts/playfair.woff2', 'font/woff2'],
  ['/assets/fonts/remixicon.woff2', 'font/woff2'],
  ['/assets/js/api.js', 'javascript'],
  ['/assets/logo.svg', 'image/svg+xml'],
  ['/assets/categories/Face_Makeup.png', 'image/png'],
  ['/assets/Products/Ayouthveda_Body_Butter.png', 'image/png'],
  ['/assets/thumbnails/Ayouthveda_Body_Butter.webp', 'image/webp'],
]) {
  const response = await fetch(origin + path);
  assert.equal(response.status, 200, path);
  assert.ok(response.headers.get('content-type').includes(type), path);
}
for (const path of ['/backend/src/index.js', '/resources/images/logo.svg', '/package.json', '/.env']) {
  assert.equal((await fetch(origin + path)).status, 404, path);
}
console.log('Frontend, images, previews and private directories checked');
assert.deepEqual(Object.keys(await api('GET', '/payments/methods')), ['cod']);
await api('GET', '/products?page=1&per_page=12');
sql(
  "INSERT INTO categories(name) VALUES ('Skincare'); INSERT INTO products(name,price,stock_quantity,category_id,is_featured) VALUES ('Test Serum',250,5,1,1),('Face wash',400,1,1,0)",
);
assert.equal((await api('GET', '/products')).length, 2);
await api('GET', '/products/featured');
await api('GET', '/products/search?q=Serum');
await api('GET', '/categories');
const readMail = () =>
  readFileSync(process.env.MAIL_CAPTURE, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
async function waitUntil(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Expected local SMTP delivery did not arrive');
}
const account = {
  first_name: 'Demo',
  email: 'buyer@example.com',
  phone: '9876543210',
  password: process.env.STORE_TEST_PASSWORD,
};
await api('POST','/auth/register',{...account, phone:''},422);
await api('POST','/auth/register',{...account, phone:'1234567890'},422);
const user = await api('POST', '/auth/register', account, 201);
assert.equal(user.user.phone,'+919876543210');
token = (await api('POST', '/auth/login', account)).tokens.access_token;
await api('GET', '/auth/profile');
await api('PUT','/auth/profile',{first_name:'Demo',phone:''},422);
assert.equal((await api('PUT','/auth/profile',{first_name:'Demo',phone:'91234 56789'})).user.phone, '+919123456789');
await api('PUT','/admin/settings',{store_name:'Other'},403);
await api('GET', '/admin/orders', undefined, 403);
await api('GET','/admin/customers', undefined,403);
await api('PUT','/admin/inventory/1',{stock:1,previous:5},403);
await api('POST','/products/1/reviews',{rating:5,comment:'Too early'},403);
await api('GET', '/admin/products', undefined, 403);
await api('POST', '/cart/add', { productId: 2, quantity: 1 });
await api('DELETE', '/cart/remove/2');
assert.equal((await api('GET', '/cart')).items.length, 0);
await api('POST', '/cart/add', { productId: 2, quantity: 1 });
await api('DELETE', '/cart/clear');
assert.equal((await api('GET', '/cart')).items.length, 0);
await api('POST', '/cart/add', { productId: 1, quantity: 1 });
await api('PUT', '/cart/update', { productId: 1, quantity: 2 });
assert.equal((await api('GET', '/cart')).items[0].quantity, 2);
const address = {
  firstName: 'Demo',
  phone: '9876543210',
  addressLine1: 'Test Road',
  city: 'Delhi',
  state: 'Delhi',
  postalCode: '110001',
  type: 'home',
  isDefault: true,
};
await api('POST','/addresses',{...address,phone:'invalid'},422);
const saved = (await api('POST', '/addresses', address, 201)).address;
assert.equal((await api('GET', '/addresses')).addresses[0].id, saved.id);
const extra = (await api('POST', '/addresses', { ...address, isDefault: false }, 201)).address;
assert.equal(
  (await api('PUT', '/addresses/' + extra.id, { addressLine1: 'Other Road' })).address.address_line1,
  'Other Road',
);
await api('DELETE', '/addresses/' + extra.id);
assert.equal((await api('GET', '/addresses')).addresses.length, 1);
await api('POST', '/addresses', { ...address, isDefault: false, isSaved: false }, 201);
assert.equal((await api('GET', '/addresses')).addresses.length, 1);
const orderInput = {
  payment_method: 'cod',
  sms_updates: true,
  shipping_address_id: saved.id,
  items: [{ product_id: 1, quantity: 2 }],
  checkout_key: randomUUID(),
};
await api('POST', '/orders', { ...orderInput, payment_method: 'razorpay' }, 422);
await api('POST', '/payments/razorpay/create', {}, 404);
assert.equal(sql('SELECT COUNT(*) FROM orders'), '0');
assert.equal(user.user.last_name, '');
assert.equal(saved.last_name, '');
await api('POST', '/orders', orderInput, 403);
await api('POST', '/auth/resend-verification', {}, 429);
function verification() {
  return readMail().filter(m => m.to === account.email && m.body.includes('#verify='))
    .map(m => ({token: m.body.match(/#verify=([a-f0-9]{64})/)[1]}));
}
assert.equal(verification().length, 1);
sql('UPDATE email_verifications SET created_at=NOW()-INTERVAL 1 HOUR,expires_at=NOW()-INTERVAL 1 MINUTE');
await api('POST', '/auth/verify-email', verification()[0], 400);
await api('POST', '/auth/resend-verification', {}, 202);
await api('POST', '/auth/verify-email', verification()[0], 400);
await api('POST', '/auth/verify-email', verification()[1]);
await api('POST', '/auth/verify-email', verification()[1], 400);
assert.ok((await api('GET', '/auth/profile')).user.email_verified_at);
const order = await api('POST', '/orders', orderInput, 201);
assert.equal(order.total_amount, 590);
await api('POST', '/orders', { ...orderInput, items: [{ product_id: 1, quantity: 1 }] }, 409);
assert.equal(order.status, 'confirmed');
assert.equal((await api('POST', '/payments/cod', { order_id: order.id })).order.id, order.id);
assert.equal(order.payment_status, 'pending');
assert.equal((await api('POST', '/orders', orderInput)).id, order.id);
assert.equal(sql('SELECT stock_quantity FROM products WHERE id=1'), '3');
assert.equal((await api('GET', '/cart')).items.length, 0);
assert.equal(sql('SELECT COUNT(*) FROM order_status_history'), '1');
await api('GET', '/orders');
await api('GET', '/orders/' + order.id);
const second = await api('POST', '/orders', { ...orderInput, checkout_key: randomUUID() }, 201);
assert.equal(sql('SELECT stock_quantity FROM products WHERE id=1'), '1');
sql("UPDATE users SET role='admin' WHERE id=1");
await api('PUT', '/orders/2/status', {status:'processing'});
sql("UPDATE users SET role='customer' WHERE id=1");
assert.equal((await api('GET','/orders/2')).can_cancel, true);
await api('PUT', '/orders/' + second.id + '/cancel', {});
await api('PUT', '/orders/' + second.id + '/cancel', {}, 409);
assert.equal(sql('SELECT stock_quantity FROM products WHERE id=1'), '3');
const replacement = (await api('PUT', '/addresses/' + saved.id, { addressLine1: 'Updated Road' })).address;
assert.notEqual(replacement.id, saved.id);
assert.equal((await api('GET', '/addresses')).addresses[0].address_line1, 'Updated Road');
assert.equal((await api('GET', '/orders/1')).shipping_address.address_line1, 'Test Road');
sql("UPDATE users SET role='admin' WHERE id=1");
token = (await api('POST', '/admin/login', account)).tokens.access_token;
await api('GET', '/admin/orders');
await api('GET', '/admin/users');
await api('GET', '/admin/dashboard');
await api('PUT','/admin/customers/1',{active:false},404);
await api('GET','/admin/analytics?days=7');
await api('PUT','/admin/inventory/1',{stock:5,previous:2},409);
await api('PUT','/admin/inventory/1',{stock:4,previous:3});
await api('PUT','/admin/inventory/1',{stock:3,previous:4});
await api('PUT','/admin/settings',{tax_rate:-1},422);
await api('PUT','/admin/settings',{store_name:'Test shop',delivery_fee:21.5,tax_rate:5,support_email:'private@example.test',
  announcement:'Test announcement',checkout_open:false,reviews_open:false,registration_open:false});
const html = await (await fetch(origin + '/')).text();
assert.match(html, /Test shop/);
assert.match(html, /Test announcement/);
assert.ok(!html.includes('private@example.test'));
const termsResponse = await fetch(origin + '/terms');
assert.equal(termsResponse.url, origin + '/pages/terms.html');
const termsPage = await termsResponse.text();
assert.match(termsPage, /Terms &amp; Conditions · Test shop/);
assert.ok(!termsPage.includes('private@example.test'));
await api('POST','/orders',{...orderInput,checkout_key:randomUUID()},403);
await api('POST','/products/1/reviews',{rating:5,comment:'Paused'},403);
await api('POST','/auth/register',{...account,email:'paused@example.test'},403);
await api('PUT','/admin/settings',{store_name:'e-Com',delivery_fee:50,tax_rate:18,support_email:'',
  announcement:'',checkout_open:true,reviews_open:true,registration_open:true});
console.log('Admin storefront controls and private inbox isolation passed');
await api('PUT','/admin/settings',{limit:2});
assert.equal((await api('GET','/admin/settings')).low_stock_limit,2);
const stockList = await fetch(origin+'/api/admin/products',{headers:{Authorization:'Bearer '+token}});
assert.equal((await stockList.json()).pagination.low_stock_limit,2);
await api('PUT', '/payments/cod/confirm/1', {}, 400);
await api('PUT', '/orders/1/status', {status:'processing'});
await api('PUT', '/orders/1/status', {status:'shipped', tracking_number:'TEST-123'});
const shipped = await api('GET', '/orders/1');
assert.equal(shipped.tracking_number, 'TEST-123');
assert.equal(shipped.can_cancel, false);
await api('PUT', '/orders/1/cancel', {}, 409);
await api('PUT', '/orders/1/status', {status:'cancelled'}, 409);
await api('PUT', '/orders/1/status', {status:'delivered'});
await api('POST','/products/1/reviews',{rating:5,comment:'Excellent'},201);
await api('POST','/products/1/reviews',{rating:5,comment:'Again'},409);
assert.equal((await api('GET','/products/1/reviews')).length,1);
await api('PUT','/admin/reviews/1',{visible:false});
assert.equal((await api('GET','/products/1/reviews')).length,0);
await api('PUT','/admin/reviews/1',{visible:true});
await api('PUT', '/payments/cod/confirm/1', {});
assert.equal((await api('GET', '/orders/1')).payment_status, 'paid');
const draft = await api(
  'POST',
  '/admin/products',
  { name: 'Draft product', price: 111, stock_quantity: 0, is_active: false },
  201,
);
assert.equal((await api('GET', '/admin/products?status=inactive&out_of_stock=1'))[0].id, draft.id);
assert.equal((await api('GET', '/products?search=Draft')).length, 0);
const upload = new FormData();
upload.append(
  'images[]',
  new Blob([readFileSync('resources/images/hero-img-optimized.jpg')], { type: 'image/jpeg' }),
  'sample.jpg',
);
const uploaded = await fetch(origin + '/api/admin/products/' + draft.id + '/images', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + token },
  body: upload,
});
assert.equal(uploaded.status, 200, 'Admin image upload failed');
const [image] = (await api('GET', '/admin/products/' + draft.id + '/images')).images;
assert.equal(Number(image.is_primary), 1);
assert.ok(image.image_url.startsWith('/uploads/products/'));
assert.ok(readFileSync('resources' + image.image_url).length > 0);
assert.equal((await fetch(origin + image.image_url)).headers.get('content-type'), 'image/jpeg');
await api('GET', '/products/' + draft.id + '/images', undefined, 404);
async function savePhotos(original, items, uploads, expected = 200) {
  const body = new FormData();
  body.append('product',JSON.stringify({price:330}));
  body.append('gallery',JSON.stringify({
    original:original.map(row=>[row.id,row.alt_text,row.is_primary,row.sort_order]),items,
  }));
  for (let i=0; i<uploads; i++) body.append('images',new Blob([readFileSync('resources/images/hero-img-optimized.jpg')]),'test.jpg');
  const response = await fetch(origin+'/api/admin/products/'+draft.id, {
    method:'PUT',headers:{Authorization:'Bearer '+token},body,
  });
  const result = await response.json();
  assert.equal(response.status, expected, result.message);
  return result.data?.images;
}
const gallery = await savePhotos([image],[{caption:'Front'},{id:image.id,caption:'Ingredients'},{caption:'Directions'}],2);
assert.equal(gallery.length,3);
assert.equal(gallery[0].is_primary,1);
await savePhotos([image],[],0,409);
const changed = await savePhotos(gallery,[{id:image.id,caption:'Size'},{id:gallery[0].id,caption:'Front'}],0);
assert.equal(changed.length,2);
assert.equal(changed[0].id,image.id);
assert.equal(changed[0].alt_text,'Size');
assert.equal(changed[0].is_primary,1);
assert.equal(changed[1].is_primary,0);
await savePhotos(changed,[{id:999999}],0,422);
assert.equal((await api('GET','/admin/products/'+draft.id+'/images')).images.length,2);
console.log('Multi-photo save, captions, cover change, removal and stale editor checks passed');
assert.equal((await api('GET', '/products?sort=price_desc&category_id=1'))[0].name, 'Face wash');
await api('PUT','/admin/products/1',{previous_stock:99,stock_quantity:9},409);
await api('PUT', '/admin/products/1', { price: 290, ingredients:'Test ingredients', usage_instructions:'Test usage' });
assert.equal((await api('GET','/products/1')).usage_instructions,'Test usage');
assert.equal((await api('GET', '/products/1')).price, 290);

await waitUntil(
  () => sql('SELECT COUNT(*) FROM store_outbox WHERE attempts=1 AND last_error IS NOT NULL') === '1',
);
// Fast-forward the failed job in the disposable database.
sql('UPDATE store_outbox SET available_at=NOW() WHERE last_error IS NOT NULL');
await waitUntil(() => sql('SELECT COUNT(*) FROM store_outbox WHERE sent_at IS NOT NULL') === '23');
const messages = readFileSync(process.env.SMS_CAPTURE,'utf8').trim().split('\n').map(line=>JSON.parse(line));
assert.equal(messages.length, 7);
assert.ok(messages.every(m=>m.to==='+919876543210'));
const updates = (id) => messages.filter(m=>m.body.includes(id)).map(m=>m.body.match(/is (\w+)/)[1]);
assert.deepEqual(updates(order.order_number), ['confirmed','processing','shipped','delivered']);
assert.deepEqual(updates(second.order_number), ['confirmed','processing','cancelled']);
const inbox = await api('GET', '/notifications');
assert.equal(inbox.length, 8);
assert.ok(inbox.every(n=>!n.is_read));
await api('PUT', '/notifications/read', {through:inbox[0].id});
assert.ok((await api('GET', '/notifications')).every(n=>n.is_read===1));
console.log('Verified email, optional surname, pre-shipment cancellation, stock, inbox and SMS passed');
assert.equal(sql('SELECT COUNT(*) FROM store_outbox WHERE attempts=2 AND last_error IS NULL'), '1');
assert.equal(sql('SELECT COUNT(*) FROM orders'), '2');
for (const to of [account.email, 'orders@example.test']) {
  const received = readMail().filter((m) => m.to === to && m.body.includes(order.order_number));
  assert.ok(received[0].body.includes('is confirmed.'));
  assert.equal(received.filter((m) => m.body.includes('is confirmed.')).length, 1);
  assert.ok(received.some((m) => m.body.includes('Cash payment received')));
}
console.log(
  'Temporary SMTP failure, retry, confirmation, owner copies, status changes and COD receipt passed',
);
const adminToken = token;
const other = await api('POST','/auth/register',{...account,email:'second@example.test'},201);
const third = await api('POST','/orders',{...orderInput,checkout_key:randomUUID(),sms_updates:false},201);
token = other.tokens.access_token;
await api('PUT','/orders/'+third.id+'/cancel',{},404);
assert.deepEqual(await api('GET','/notifications'),[]);
token = adminToken;
await api('PUT','/orders/'+third.id+'/status',{status:'cancelled'});
assert.equal(sql(`SELECT COUNT(*) FROM store_outbox WHERE channel='sms' AND order_id=${third.id}`),'0');
assert.equal(sql('SELECT stock_quantity FROM products WHERE id=1'),'3');
await api('PUT','/admin/customers/'+other.user.id,{active:false});
token = other.tokens.access_token;
await api('GET','/auth/profile',undefined,401);
token = adminToken;
await api('PUT','/admin/customers/'+other.user.id,{active:true});
token = other.tokens.access_token;
await api('GET','/auth/profile',undefined,401);
token = adminToken;
console.log('Order privacy, administrator cancellation, SMS opt-out and session revocation passed');
await api('POST', '/auth/forgot-password', { email: account.email }, 202);
const reset = () => readMail().find((m) => m.to === account.email && m.body.includes('#reset='));
await waitUntil(reset);
const resetInput = {
  token: reset().body.match(/#reset=([a-f0-9]{64})/)[1],
  password: 'Test!1' + randomUUID(),
};
await api('POST', '/auth/reset-password', resetInput);
await api('POST', '/auth/reset-password', resetInput, 400);
await api('GET', '/auth/profile', undefined, 401);
await api('POST', '/auth/login', { email: account.email, password: resetInput.password });
await api('POST', '/auth/forgot-password', { email: account.email }, 202);
await waitUntil(() => readMail().filter((m) => m.body.includes('#reset=')).length === 2);
const restore = readMail()
  .filter((m) => m.body.includes('#reset='))
  .at(-1);
await api('POST', '/auth/reset-password', {
  token: restore.body.match(/#reset=([a-f0-9]{64})/)[1],
  password: account.password,
});

token = (await api('POST','/auth/login',{email:other.user.email,password:account.password})).tokens.access_token;
const changeEmail = {email:'updated@example.test',current_password:account.password};
await api('POST','/auth/change-email',{...changeEmail,current_password:'incorrect'},403);
await api('POST','/auth/change-email',{...changeEmail,email:account.email},409);
await api('POST','/auth/change-email',changeEmail,202);
assert.equal((await api('GET','/auth/profile')).user.email, other.user.email);
const confirmation = readMail().find(mail=>mail.to === changeEmail.email && mail.body.includes('#change='));
const changeKey = {token:confirmation.body.match(/#change=([a-f0-9]{64})/)[1]};
await api('POST','/auth/confirm-email',changeKey);
await api('POST','/auth/confirm-email',changeKey,400);
await api('GET','/auth/profile',undefined,401);
const updated = await api('POST','/auth/login',{email:changeEmail.email,password:account.password});
assert.ok(updated.user.email_verified_at);
console.log('Mandatory mobile, email confirmation, one-time links and session revocation passed');
