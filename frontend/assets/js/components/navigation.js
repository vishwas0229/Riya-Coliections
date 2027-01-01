// One navigation and footer for every customer page, including sign-in and checkout.
(() => {
  const header = document.querySelector('.store-header');
  const icons = {
    search: '<circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/>',
    bag: '<path d="M5 7h14l1.5 14h-17L5 7ZM9 9V6a3 3 0 0 1 6 0v3"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    heart: '<path d="M12 21 3.5 12.5C-1.5 6.5 6 0 12 6c6-6 13.5.5 8.5 6.5Z"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  };
  const icon = key => `<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"
    stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"
    fill="none">${icons[key]}</svg>`;
  const brand = `<a class="store-brand" href="/"><img width="36" height="36" alt="" src="/assets/logo.svg"><span>e-Com</span></a>`;
  const links = [
    ['Home', '/'], ['Shop', '/pages/products.html'], ['Categories', '/#categories'],
    ['About', '/pages/help.html#about'], ['Help', '/pages/help.html'], ['Contact us', '/pages/contact.html']
  ];
  header.innerHTML = `
    <nav class="store-bar container" aria-label="Main navigation">
      ${brand}
      <div id="store-links">${links.map(([name, href]) => `<a href="${href}">${name}</a>`).join('')}</div>
      <div class="store-tools">
        <button id="search-btn" aria-label="Search products" aria-haspopup="dialog">${icon('search')}</button>
        <a href="/pages/wishlist.html" aria-label="Wishlist">${icon('heart')}</a>
        <a href="/pages/cart.html" aria-label="Shopping cart" id="bag-link">${icon('bag')}
          <span id="cart-count" aria-live="polite" hidden>0</span>
        </a>
        <button id="account-toggle" aria-label="Account" aria-expanded="false" aria-controls="store-account">${icon('person')}</button>
        <div id="store-account" hidden></div>
        <button id="menu-toggle" aria-expanded="false" aria-label="Menu" aria-controls="store-links">${icon('menu')}</button>
      </div>
    </nav>`;
  document.querySelector('.store-footer').innerHTML = `
    <div class="container store-footer-inner">
      <div>${brand}<p>Makeup, skincare and hair care</p></div>
      <div><h2>Shop</h2><a href="/pages/products.html">All products</a>
        <a href="/#categories">Categories</a><a href="/pages/wishlist.html">Wishlist</a></div>
      <div><h2>My account</h2><a href="/pages/profile.html">Profile</a>
        <a href="/pages/profile.html#orders">My orders</a><a href="/pages/cart.html">Shopping cart</a></div>
      <div><h2>Customer care</h2><a href="/pages/contact.html">Contact us</a><a href="/pages/help.html#shipping">Shipping &amp; payment</a>
        <a href="/pages/help.html#faq">Order help</a><a href="/pages/help.html#account">Account privacy</a>
        <a href="/pages/terms.html">Terms &amp; Conditions</a></div>
    </div>`;

  for (const link of document.querySelectorAll('.store-brand')) {
    link.querySelector('span').textContent = storeSettings.store_name;
    link.querySelector('img').src = storeSettings.logo;
  }
  const account = header.querySelector('#store-account');
  const count = header.querySelector('#cart-count');
  const menu = header.querySelector('#store-links');
  const sections = [[header.querySelector('#menu-toggle'), menu], [header.querySelector('#account-toggle'), account]];
  function closeMenus() {
    for (const [button, panel] of sections) {
      button.setAttribute('aria-expanded', 'false');
      panel.classList.remove('is-open');
      if (panel === account) panel.hidden = true;
    }
  }
  for (const [button, panel] of sections) {
    button.onclick = () => {
      const open = button.getAttribute('aria-expanded') !== 'true';
      closeMenus();
      if (open) {
        button.setAttribute('aria-expanded', 'true');
        panel.hidden = false;
        panel.classList.add('is-open');
        panel.querySelector('a')?.focus();
      }
    };
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      header.querySelector('[aria-expanded="true"]')?.focus();
      closeMenus();
    }
  });
  document.addEventListener('click', event => {
    if (!sections.some(([button]) => button.contains(event.target))) closeMenus();
  });
  document.addEventListener('focusin', event => {
    if (!header.contains(event.target)) closeMenus();
  });
  function activeLink() {
    let current = location.pathname.replace('/index.html', '/');
    if (current.endsWith('/product.html')) current = '/pages/products.html';
    if (['#about', '#categories'].includes(location.hash)) current += location.hash;
    for (const link of menu.querySelectorAll('a')) {
      if (link.getAttribute('href') === current) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }
  activeLink();
  window.matchMedia('(max-width: 1023px)').addEventListener('change', closeMenus);
  window.addEventListener('hashchange', activeLink);

  function renderAccount() {
    account.innerHTML = isAuthenticated()
      ? `<a href="/pages/profile.html">My profile</a><a href="/pages/profile.html#orders">My orders</a>
         <button type="button">Sign out</button>`
      : `<a href="/pages/login.html">Sign in</a><a href="/pages/register.html">Create account</a>`;
    account.querySelector('button')?.addEventListener('click', async () => {
      try { await ApiService.auth.logout(); }
      finally { location.replace('/'); }
    });
  }
  renderAccount();
  let revision = 0;
  function setCount(value) {
    revision++;
    count.textContent = String(value || 0);
    count.hidden = !value;
    header.querySelector('#bag-link').setAttribute('aria-label', `Shopping cart, ${value || 0} items`);
  }
  document.addEventListener('cartCount', event => setCount(event.detail));
  document.addEventListener('sessionExpired', () => {
    renderAccount();
    setCount(0);
  });
  // Cart and checkout already request their own items. Ignore a late badge response after a mutation.
  if (isAuthenticated() && !/\/(cart|checkout|login|register|forgot-password)\.html$/.test(location.pathname)) {
    api.get(API_CONFIG.ENDPOINTS.CART.GET).then(response => {
      if (!revision) setCount(response.data.count);
    }).catch(() => { if (!revision) setCount(0); });
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
  });
  window.addEventListener('storage', event => {
    if (event.key === APP_CONFIG.STORAGE_KEYS.AUTH_TOKEN || event.key === null) location.reload();
  });

  const params = new URLSearchParams(location.search);
  if (params.get('reason') === 'cart' && document.querySelector('.auth-card')) {
    document.querySelector('.auth-subtitle').textContent = document.querySelector('#register-form')
      ? 'Create an account to use your cart. You’ll return to your previous page.'
      : 'Sign in to use your cart. You’ll return to your previous page.';
    const alternate = document.querySelector('.auth-switch-link');
    if (alternate) alternate.search = params.toString();
  }
})();
