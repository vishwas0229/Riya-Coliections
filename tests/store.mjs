import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';

const sql = query => execFileSync('mysql', ['-h',process.env.DB_HOST,'-u',process.env.DB_USER,'-N',process.env.DB_NAME,'-e',query],
  {env:{...process.env,MYSQL_PWD:process.env.DB_PASSWORD},encoding:'utf8'}).trim();
const origin = 'http://127.0.0.1:8010';
let token;
async function api(method, path, body, expected=200) {
  const headers = {'Content-Type':'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(origin+'/api'+path,{method,headers,body:JSON.stringify(body)});
  const raw = await res.text();
  let json;
  try { json = JSON.parse(raw); }
  catch { throw new Error(path+' invalid JSON '+raw.slice(0,140)); }
  assert.equal(res.status, expected, path+' '+res.status+' '+String(json.message).slice(0,160));
  assert.equal(json.success, expected<400, path);
  console.log(method, path, res.status);
  return json.data;
}
await api('GET','/health');
await api('GET','/payments/methods');
await api('GET','/products?page=1&per_page=12');
sql("INSERT INTO categories(name) VALUES ('Skincare'); INSERT INTO products(name,price,stock_quantity,category_id,is_featured) VALUES ('Test Serum',250,5,1,1),('Face wash',400,1,1,0)");
assert.equal((await api('GET','/products')).length,2);
await api('GET','/products/featured');
await api('GET','/products/search?q=Serum');
await api('GET','/categories');
const account={first_name:'Demo',last_name:'Buyer',email:'buyer@example.com',password:process.env.STORE_TEST_PASSWORD};
const user=await api('POST','/auth/register',account,201);
token=(await api('POST','/auth/login',account)).tokens.access_token;
await api('GET','/auth/profile');
await api('GET','/admin/orders',undefined,403);
await api('POST','/cart/add',{productId:1,quantity:1});
await api('PUT','/cart/update',{productId:1,quantity:2});
assert.equal((await api('GET','/cart')).items[0].quantity,2);
const address={firstName:'Demo',lastName:'Buyer',phone:'9876543210',addressLine1:'Test Road',city:'Delhi',state:'Delhi',postalCode:'110001',type:'home',isDefault:true};
const saved=(await api('POST','/addresses',address,201)).address;
assert.equal((await api('GET','/addresses')).addresses[0].id,saved.id);
const orderInput={payment_method:'cod',shipping_address_id:saved.id,items:[{product_id:1,quantity:2}],checkout_key:randomUUID()};
const order=await api('POST','/orders',orderInput,201);
assert.equal(order.total_amount,590);
assert.equal(order.status,'confirmed');
assert.equal((await api('POST','/payments/cod',{order_id:order.id})).order.id,order.id);
assert.equal(order.payment_status,'pending');
assert.equal((await api('POST','/orders',orderInput)).id,order.id);
assert.equal(sql('SELECT stock_quantity FROM products WHERE id=1'),'3');
assert.equal((await api('GET','/cart')).items.length,0);
assert.equal(sql('SELECT COUNT(*) FROM order_status_history'),'1');
await api('GET','/orders');
await api('GET','/orders/'+order.id);
const second = await api('POST','/orders',{...orderInput,checkout_key:randomUUID()},201);
assert.equal(sql('SELECT stock_quantity FROM products WHERE id=1'),'1');
await api('PUT','/orders/'+second.id+'/cancel',{});
await api('PUT','/orders/'+second.id+'/cancel',{},409);
assert.equal(sql('SELECT stock_quantity FROM products WHERE id=1'),'3');
sql("UPDATE users SET role='admin' WHERE id=1");
token=(await api('POST','/admin/login',account)).tokens.access_token;
await api('GET','/admin/orders');
await api('GET','/admin/users');
await api('GET','/admin/dashboard');
await api('PUT','/payments/cod/confirm/1',{},400);
for (const status of ['processing','shipped','delivered']) await api('PUT','/orders/1/status',{status});
await api('PUT','/payments/cod/confirm/1',{});
assert.equal((await api('GET','/orders/1')).payment_status,'paid');
await api('PUT','/admin/products/1',{price:290});
assert.equal((await api('GET','/products/1')).price,290);
