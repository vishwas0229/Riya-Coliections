const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const origin = 'http://127.0.0.1:8010';

async function shop(browser) {
  const page = await browser.newPage({ baseURL: origin });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', (e) => {
    console.log(e.stack.slice(0, 380));
    errors.push(e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      console.log(m.text().slice(0, 200));
  });
  page.on('response', (r) => {
    if (r.url().includes('/api/')) {
      const path = new URL(r.url()).pathname;
      console.log(r.request().method(), path, r.status());
      if (r.status() >= 400) errors.push(path + ' returned ' + r.status());
    }
  });
  await page.route('**/*', (route) =>
    route
      .request()
      .url()
      .startsWith(origin + '/')
      ? route.continue()
      : route.abort(),
  );
  const buyer = { firstName: 'Demo', phone: '9876543210' };
  const credentials = { email: 'shopper@example.com', password: 'Test!1' + randomUUID() };
  async function fill(fields) {
    for (const [name, value] of Object.entries(fields)) await page.fill('[name="' + name + '"]', value);
  }
  let writes = 0;
  page.on('request', (request) => {
    if (request.url().endsWith('/api/cart/add')) writes++;
  });
  async function checkLogin(target) {
    await page.waitForURL('**/pages/login.html?**');
    assert.equal(new URL(page.url()).searchParams.get('redirect'), target);
    assert.equal(await page.evaluate(() => localStorage.getItem('riya_cart_data')), null);
    assert.equal(writes, 0);
  }
  await page.goto('/');
  await page.waitForSelector('.product__add-to-cart');
  await page.locator('.hero__art').evaluate(img => img.decode());
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await page.locator('.hero__scroll, .mirror').count(), 0);
  const titleMotion = () => page.locator('.hero__title span').first().evaluate(el => getComputedStyle(el).animationName);
  await page.emulateMedia({reducedMotion:'no-preference'});
  assert.equal(await titleMotion(), 'beauty-rise');
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await titleMotion(), 'none');
  for (const [width, height] of [[320,568],[390,844],[568,320],[768,1024],[844,390],[1024,768],[1440,900],[1920,1080]]) {
    await page.setViewportSize({ width, height });
    const fits = await page.evaluate(() => {
      const links = [...document.querySelectorAll('.hero a')];
      const bottom = document.querySelector('.hero').getBoundingClientRect().bottom;
      const left = document.querySelector('.hero__title').getBoundingClientRect().left;
      const logo = document.querySelector('.store-brand').getBoundingClientRect().left;
      if (innerWidth >= 1280 && (left > innerWidth * .055 || Math.abs(logo - left) > 1)) return false;
      const controls = [...document.querySelectorAll('.store-tools > a, button, .hero a, .product__action-btn')];
      const subscribe = getComputedStyle(document.querySelector('.newsletter__btn'));
      if (subscribe.backgroundImage !== 'none' || subscribe.boxShadow !== 'none') return false;
      const glossy = controls
        .filter(el => el.offsetWidth && !el.matches('.newsletter__btn, .featured__nav-btn:disabled'))
        .every(el => {
          const style = getComputedStyle(el);
          return style.backgroundImage !== 'none' && style.boxShadow !== 'none';
        });
      const promos = [...document.querySelectorAll('.promotion__card')].map(card => card.getBoundingClientRect());
      if (innerWidth >= 768 && !promos.every(r => Math.abs(r.width - promos[0].width) < 1 && r.top === promos[0].top)) return false;
      const menu = document.getElementById('store-links').getBoundingClientRect();
      if (innerWidth >= 1024 && Math.abs(menu.left + menu.width / 2 - document.documentElement.clientWidth / 2) > 1) return false;
      const prev = document.getElementById('featured-prev');
      if (!prev.disabled || !prev.getAttribute('aria-label') || Number(getComputedStyle(prev).opacity) >= .6) return false;
      return glossy && Math.abs(bottom - innerHeight) < 2 &&
        document.documentElement.scrollWidth <= innerWidth && links.length === 2 &&
        document.querySelector('#categories a[href="#featured-products"]') !== null &&
        links.every(link => {
          const rect = link.getBoundingClientRect();
          const href = link.getAttribute('href');
          return rect.width > 0 && rect.height >= 40 && rect.left >= 0 && rect.right <= innerWidth &&
            (!href.startsWith('#') || document.querySelector(href));
        });
    });
    assert.ok(fits, 'Hero and navigation at ' + width);
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  console.log('Responsive homepage passed at eight portrait and landscape sizes');
  await page.setViewportSize({width:1280,height:850});
  await page.evaluate(() => localStorage.setItem('riya_cart_data', JSON.stringify({ count: 4, items: [{}] })));
  await page.reload();
  await page.locator('.product__add-to-cart').first().click();
  await checkLogin('/');
  await page.goto('/pages/products.html');
  await page.locator('.product-card__add-to-cart:enabled').first().click();
  await checkLogin('/pages/products.html');
  await page.goto('/pages/help.html');
  await page.setViewportSize({ width: 390, height: 850 });
  await page.click('#menu-toggle');
  await page.waitForSelector('#store-links a');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#store-links'), false);
  await page.click('#search-btn');
  await page.fill('#search-input', 'Serum');
  await page.click('.search-suggestion__quick-add');
  await checkLogin('/pages/help.html');
  for (const name of ['cart', 'checkout']) {
    await page.goto('/pages/' + name + '.html', { waitUntil: 'commit' });
    await checkLogin('/pages/' + name + '.html');
  }
  await page.setViewportSize({ width: 1280, height: 850 });
  console.log('Guest cart guards, legacy cart cleanup and mobile navigation passed');
  await page.goto('/pages/help.html');
  await page.click('.store-footer a[href="/pages/terms.html"]');
  await page.getByRole('heading', {name: 'Terms & Conditions', level: 1}).waitFor();
  assert.equal(await page.locator('.terms-index a').count(), 7);
  assert.ok(await page.locator('.terms-index a').evaluateAll(links =>
    links.every(link => document.querySelector(link.hash)?.querySelector('h2'))));
  assert.match(await page.locator('#delivery [data-delivery]').textContent(), /Shipping costs|Shipping is free/);
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({width, height: 844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Terms at ' + width);
  }
  await page.click('.terms-index a[href="#returns"]');
  await page.waitForURL('**/terms.html#returns');
  assert.match(await page.locator('#returns').textContent(), /30 days of purchase/);
  console.log('Guest terms page, section links, store rates and responsive layout passed');
  await page.goto('/pages/help.html');
  const contact = '#store-links a[href="/pages/contact.html"]';
  assert.ok(await page.isVisible(contact));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#menu-toggle');
  await page.click(contact);
  await page.waitForSelector('#contact-form');
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Contact at ' + width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await fill({ name: 'Guest Buyer', email: 'guest@example.test', order_number: 'RC12345',
    message: 'Please check my delivery date.' });
  await page.selectOption('[name="topic"]', 'order');
  await page.click('#contact-form button');
  await page.waitForSelector('#contact-success');
  const support = readFileSync(process.env.MAIL_CAPTURE, 'utf8').trim().split('\n')
    .map(line => JSON.parse(line)).find(mail => mail.body.includes('Please check my delivery date.'));
  assert.equal(support.to, process.env.SUPPORT_EMAIL || process.env.STORE_NOTIFY_EMAIL);
  assert.equal(support.replyTo, 'guest@example.test');
  assert.match(support.body, /Order: RC12345/);
  await page.click('#contact-success button');
  assert.equal(await page.inputValue('#contact-message'), '');
  console.log('Guest contact form, responsive layout, support mailbox and Reply-To passed');
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto('/pages/register.html');
  await fill({ ...buyer, ...credentials, confirmPassword: credentials.password });
  const termsLink = page.locator('#register-form a[href="terms.html"]');
  assert.equal(await termsLink.getAttribute('target'), '_blank');
  assert.equal(await page.isChecked('#terms-agreement'), false);
  await page.click('#register-btn');
  await page.waitForSelector('#termsAgreement-error:not(:empty)');
  await page.check('#terms-agreement');
  assert.equal(await page.textContent('#termsAgreement-error'), '');
  await page.click('#register-btn');
  await page.waitForFunction(() => !!localStorage.riya_auth_token);
  const verification = readFileSync(process.env.MAIL_CAPTURE,'utf8').trim().split('\n')
    .map(line => JSON.parse(line)).find(m => m.to === credentials.email && m.body.includes('#verify='));
  assert.ok(verification);
  const verifyUrl = new URL(verification.body.trim().split('\n').at(-1));
  assert.equal(verifyUrl.origin, origin);
  await page.goto(verifyUrl.href);
  await page.click('#verify-email');
  await page.getByRole('heading', {name:'Email verified'}).waitFor();
  console.log('Browser single-name registration and email verification passed');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/pages/forgot-password.html');
  await page.fill('#email', credentials.email);
  await page.click('#reset-btn');
  await page.waitForSelector('#reset-success');
  let reset;
  for (let i = 0; i < 50 && !reset; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    reset = readFileSync(process.env.MAIL_CAPTURE, 'utf8')
      .trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
      .find((mail) => mail.to === credentials.email && mail.body.includes('#reset='));
  }
  assert.ok(reset, 'No reset link for shopper');
  const link = new URL(reset.body.trim().split('\n').at(-1));
  assert.equal(link.origin, origin);
  await page.goto('/pages/login.html');
  await page.goto(link.href);
  credentials.password = 'New!1' + randomUUID();
  await page.fill('#new-password', credentials.password);
  await page.click('#forgot-password-form button[type="submit"]');
  await page.waitForURL('**/login.html');
  console.log('Browser SMTP password reset passed');
  await page.goto('/pages/product.html?id=1');
  await page.click('#add-to-cart-btn');
  await checkLogin('/pages/product.html?id=1');
  await fill(credentials);
  await page.click('#login-btn');
  await page.waitForURL('**/pages/product.html?id=1');
  assert.equal(writes, 0);
  await page.goto('/pages/profile.html#profile');
  await page.waitForSelector('#profile-phone');
  await page.fill('#profile-phone','9123456789');
  const [profileUpdate] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/auth/profile')),
    page.click('#save-profile-btn'),
  ]);
  assert.equal((await profileUpdate.json()).data.user.phone,'+919123456789');
  await page.click('#email-edit-link');
  await page.fill('#change-email [name=email]','shopper-updated@example.test');
  await page.fill('#change-email [name=current_password]',credentials.password);
  await page.click('#change-email .btn--primary');
  await page.locator('#change-email [role=status]').filter({hasText:/Check shopper-updated/}).waitFor();
  assert.equal(await page.inputValue('#profile-email'),credentials.email);
  console.log('Browser profile mobile update and pending email confirmation passed');
  await page.goto('/pages/products.html');
  await page.waitForSelector('.product-card');
  for (const width of [320,390,768,1024,1280,1920]) {
    await page.setViewportSize({width, height:800});
    assert.ok(await page.locator('#products-sidebar').evaluate(el => {
      const box = el.getBoundingClientRect();
      return el.scrollWidth <= el.clientWidth + 1 && ['min-price','max-price','price-range-max'].every(id => {
        const input = document.getElementById(id).getBoundingClientRect();
        return input.width > 65 && input.left >= box.left - 1 && input.right <= box.right + 1;
      });
    }), 'Clipped price inputs at ' + width);
  }
  console.log('Filter widths passed');
  await page.setViewportSize({width:1280, height:850});
  await page.fill('#page-search-input', 'Serum');
  await page.waitForFunction(
    () =>
      document.querySelectorAll('.product-card').length === 1 &&
      document.querySelector('.product-card').textContent.includes('Serum'),
  );
  await page.click('.product-card__quick-view');
  await page.waitForSelector('dialog[open] article');
  await page.keyboard.press('Escape');
  await page.goto('/pages/product.html?id=1');
  await page.click('[data-tab="reviews"]');
  await page.getByText('Excellent',{exact:true}).first().waitFor();
  await page.click('#compare-btn');
  await page.waitForSelector('dialog[open] article');
  await page.keyboard.press('Escape');
  console.log('Browser product preview, comparison and customer reviews passed');
  await page.click('#wishlist-btn');
  await page.goto('/pages/wishlist.html');
  await page.waitForSelector('#saved-products a');
  await page.click('#saved-products a');
  await page.waitForURL('**/product.html?id=1');
  const [added] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/cart/add')),
    page.click('#add-to-cart-btn'),
  ]);
  assert.equal(added.status(), 200);
  await page.waitForFunction(() => document.querySelector('#cart-count').textContent === '1');
  assert.equal(writes, 1);
  await page.goto('/pages/cart.html');
  await page.waitForSelector('#cart-items-list .quantity-input');
  await page.click('#cart-items-list .wishlist-btn');
  await page.waitForSelector('#cart-empty');
  await page.goto('/pages/wishlist.html');
  assert.equal(await page.locator('#saved-products li').count(), 1);
  await page.click('#saved-products a');
  await page.waitForURL('**/product.html?id=1');
  await page.click('#add-to-cart-btn');
  await page.waitForFunction(() => document.querySelector('#cart-count').textContent === '1');
  await page.click('#bag-link');
  await page.waitForSelector('#cart-items-list .quantity-input');
  await page.reload();
  await page.click('#checkout-btn');
  await page.waitForURL('**/checkout.html');
  await fill({ ...buyer, addressLine1: 'Test Road', city: 'Delhi', postalCode: '110001' });
  await page.selectOption('#state', 'Delhi');
  await page.locator('#save-address').evaluate((el) => el.click());
  await page.click('#continue-to-payment');
  assert.equal(await page.locator('input[name="paymentMethod"]').count(), 1);
  assert.equal(await page.locator('input[name="paymentMethod"]:checked').inputValue(), 'cod');
  await page.click('#continue-to-review');
  assert.equal(await page.getAttribute('#step-3 a[href="terms.html"]', 'target'), '_blank');
  await page.check('#sms-updates');
  await page.click('#place-order-btn');
  await page.waitForSelector('#order-confirmation-details .info-value');
  await page.goto('/pages/profile.html#orders');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForSelector('.order-number');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.locator('.order-actions button').first().click();
  await page.waitForSelector('#order-detail-modal.active .order-totals');
  await page.goto('/pages/product.html?id=1');
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/cart/add')),
    page.click('#add-to-cart-btn'),
  ]);
  await page.goto('/pages/checkout.html');
  await page.click('.address-card .select-address-btn');
  await page.click('#continue-to-payment');
  assert.equal(await page.locator('input[name="paymentMethod"]').count(), 1);
  assert.equal(await page.locator('input[name="paymentMethod"]:checked').inputValue(), 'cod');
  await page.click('#continue-to-review');
  await page.waitForSelector('#place-order-btn');
  await page.goto('/pages/admin-login.html');
  await fill({ email: 'buyer@example.com', password: process.env.STORE_TEST_PASSWORD });
  await page.click('#loginBtn');
  await page.waitForURL('**/admin-dashboard.html');
  await page.waitForSelector('#recentOrdersBody tr td:nth-child(2)');
  await page.setViewportSize({ width: 390, height: 850 });
  await page.click('#admin-menu-toggle');
  await page.click('.admin-nav-link[data-section="products"]');
  assert.equal(await page.getAttribute('#admin-menu-toggle', 'aria-expanded'), 'false');
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.locator('#productsTableBody .action-btn--edit').first().click();
  await page.fill('#productPrice', '349');
  await page.waitForSelector('#uploadDropzone:not([inert])');
  await page.setInputFiles('#productImages', ['resources/images/hero-img-optimized.jpg','resources/images/hero-img-optimized.jpg']);
  await page.locator('.photo-editor input').last().fill('Ingredient label');
  await page.locator('.photo-editor [title="Make cover"]').last().click();
  assert.equal(await page.locator('.photo-editor input').first().inputValue(),'Ingredient label');
  const [edit] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/admin/products/')),
    page.click('#saveProductBtn'),
  ]);
  assert.equal(edit.status(), 200);
  const edited = (await edit.json()).data;
  assert.equal(edited.images[0].alt_text,'Ingredient label');
  assert.ok(edited.images.length >= 2);
  await page.waitForSelector('#productModalOverlay.show', { state: 'hidden' });
  for (const [section, content] of [
    ['customers','shopper@example.com'], ['analytics','Orders by date placed'],
    ['inventory','Test Serum'], ['reviews','Excellent'], ['settings','mock'],
  ]) {
    await page.click(`.admin-nav-link[data-section="${section}"]`);
    await page.locator(`#${section}Tools .tools-results`).getByText(content, {exact:false}).first().waitFor();
  }
  await page.fill('#store-preferences [name=announcement]', 'New arrivals this week');
  await Promise.all([page.waitForResponse(r=>r.request().method()==='PUT' && r.url().endsWith('/admin/settings')),
    page.click('#store-preferences button')]);
  await page.locator('#settingsTools summary').first().click();
  await page.fill('#admin-profile input[name="first_name"]','Owner');
  await page.fill('#admin-profile input[name="last_name"]','');
  await page.click('#admin-profile button');
  await page.waitForFunction(() => document.querySelector('#adminName').textContent === 'Owner');
  console.log('Browser customer management, inventory, analytics, moderation and settings passed');
  await page.click('.admin-nav-link[data-section="orders"]');
  await page.waitForSelector('#ordersTableBody .order-number');
  await page.locator('#ordersTableBody .order-number').first().click();
  await page.waitForSelector('.order-detail-number');
  await page.waitForSelector('#productsTableBody tr td:nth-child(2)', { state: 'attached' });
  await page.click('#closeOrderDetail');
  await page.locator('#ordersTableBody button[data-action="status"]').first().click();
  await page.selectOption('#orderStatusSelect','processing');
  await Promise.all([
    page.waitForResponse(r=>r.request().method()==='PUT' && r.url().endsWith('/status')),
    page.click('#saveOrderStatus')
  ]);
  await page.goto('/pages/profile.html#orders');
  await page.waitForSelector('#orders-container .order-status.processing');
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#orders-container button[onclick*="cancelOrder"]').first().click();
  await page.waitForSelector('#orders-container .order-status.cancelled');
  assert.equal(await page.locator('#orders-container button[onclick*="cancelOrder"]').count(),0);
  console.log('Browser admin processing and customer cancellation passed');
  assert.deepEqual(errors, []);
  await page.goto('/');
  await page.getByText('New arrivals this week', {exact:true}).waitFor();
  assert.equal(await page.locator('.store-bar .store-brand').innerText(), 'e-Com');
  console.log('Browser shopping flow passed');
}
(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    await shop(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
