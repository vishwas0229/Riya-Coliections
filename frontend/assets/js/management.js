// Each panel has its own search, filter and page. Ignore older replies after navigation.
const management = (() => {
  const options = {
    customers: [['', 'All customers'], ['unverified', 'Unverified email'], ['inactive', 'Inactive']],
    inventory: [['', 'All products'], ['low_stock', 'Low stock · active'], ['out_of_stock', 'Sold out · active']],
    analytics: [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']],
  };
  const state = {};
  let revision = 0;
  const esc = adminText;
  async function request(path, method = 'GET', body) {
    const res = await fetch(API_CONFIG.BASE_URL + (path.startsWith('/auth/') ? '' : '/admin') + path, {
      method,
      headers: { Authorization: 'Bearer ' + localStorage.getItem('admin_auth_token'),
        ...(body instanceof FormData ? {} : {'Content-Type':'application/json'}) },
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
    if (res.status === 401) location.replace('admin-login.html');
    const result = await res.json();
    if (!res.ok) throw new Error(result.message || 'Could not complete the action');
    return result;
  }
  const table = (labels, rows) => rows.length ?
    `<div class="tools-scroll"><table><thead><tr>${labels.map(label => `<th>${label}</th>`).join('')}</tr></thead>
     <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
    : '<p class="tools-empty">No records found.</p>';
  const submit = title => `<button class="btn btn--primary btn--small" type="submit">${title}</button>`;
  function storeControls({site, categories}) {
    const text = (name, label, max, optional = false, type = 'text') => `
      <label>${label}<input type="${type}" name="${name}" maxlength="${max}" value="${esc(site[name])}" ${optional ? '' : 'required'}></label>`;
    const amount = (name, label) => `<label>${label}<input type="number" name="${name}"
      min="0" step="0.01" max="${name === 'tax_rate' ? 100 : 999999}" value="${site[name]}" required></label>`;
    const toggle = (name, label) => `<label class="setting-toggle"><input type="checkbox" name="${name}" ${site[name] ? 'checked' : ''}>${label}</label>`;
    const category = row => `<form class="category-editor" data-category="${row.id || ''}">
      <label>Category name<input required maxlength="100" name="name" value="${esc(row.name)}"></label>
      <label>Description<input maxlength="2000" name="description" value="${esc(row.description)}"></label>
      ${row.id ? `<label class="setting-toggle"><input name="active" type="checkbox" ${row.is_active ? 'checked' : ''}>Show in navigation</label>` : ''}
      ${submit(row.id ? 'Save' : 'Add category')}</form>`;
    return `<nav class="settings-nav" aria-label="Store management">
      ${['Products','Orders','Customers','Inventory','Reviews','Analytics'].map(name =>
        `<a class="btn btn--outline" href="#${name.toLowerCase()}">${name}</a>`).join('')}
      <a class="btn btn--primary" href="/" target="_blank" rel="noopener">View store ↗</a>
    </nav>
    <form id="store-preferences" class="site-form">
      <fieldset><legend>Brand &amp; homepage</legend>
        ${text('store_name','Store name',32)}
        ${text('hero_label','Homepage label',45)}
        ${text('hero_title','Headline',36)}
        ${text('hero_highlight','Highlighted line',36)}
        <label class="wide">Introduction<textarea name="hero_description" rows="3" required maxlength="260">${esc(site.hero_description)}</textarea></label>
        ${text('announcement','Announcement (optional)',180,true)}
        <label class="wide">About the store<textarea name="about" rows="4" maxlength="1200" required>${esc(site.about)}</textarea></label>
      </fieldset>
      <fieldset><legend>Delivery &amp; tax</legend>
        ${amount('delivery_fee','Delivery fee (₹)')}
        ${amount('free_shipping','Free shipping from (₹)')}
        ${amount('tax_rate','Tax (%)')}
        <p class="wide">Changes apply to new orders. Use zero for free shipping on every order. Cash on delivery stays active.</p>
      </fieldset>
      <fieldset><legend>Store access</legend>
        ${toggle('registration_open','New registrations')}
        ${toggle('checkout_open','Accept new orders')}
        ${toggle('reviews_open','Accept new reviews')}
        ${toggle('show_promotions','Show promotions')}
      </fieldset>
      <fieldset><legend>Customer care</legend>
        ${text('support_phone','Public helpline',24,true,'tel')}
        ${text('support_email','Private support inbox',254,true,'email')}
        ${text('order_email','Private order inbox',254,true,'email')}
        <p class="wide">Leave inboxes blank to use server defaults. Only the helpline appears on Contact us.</p>
      </fieldset>
      ${submit('Save website settings')}
    </form>
    <h3>Store images</h3>
    <form id="site-images">
      ${['logo','hero_image'].map(key => `<label><img class="asset-preview" src="${esc(site[key])}" alt="">
        ${key === 'logo' ? 'Logo' : 'Homepage photo'}<input type="file" name="${key}" accept="image/png,image/jpeg,image/webp"></label>`).join('')}
      ${submit('Upload images')}
      <button type="button" class="btn btn--outline" data-reset="logo">Use default logo</button>
      <button type="button" class="btn btn--outline" data-reset="hero_image">Use default photo</button>
    </form>
    <p>JPG, PNG or WebP, up to 5 MB each. Use a square logo and a landscape homepage photo.</p>
    <h3>Shop categories</h3>
    <p>Hiding a category removes it from navigation. Use Products to unpublish individual items.</p>
    ${category({})}${categories.map(category).join('')}`;
  }
  function content(name, data) {
    switch (name) {
      case 'customers':
        return table(['Customer', 'Email', 'Orders', 'Access'], data.map(row => [
          `<strong>${esc(row.first_name)} ${esc(row.last_name)}</strong><br>${esc(row.phone)}`,
          `${esc(row.email)}<br>${row.email_verified_at ? 'Verified' : 'Unverified'}`,
          row.orders,
          `<button class="btn btn--outline" data-id="${row.id}" data-next="${!row.is_active}">${row.is_active ? 'Deactivate' : 'Activate'}</button>`,
        ]));
      case 'inventory':
        return table(['Product', 'SKU', 'Stock', 'Update quantity'], data.map(row => [
          esc(row.name) + (row.is_active ? '' : ' · Inactive'), esc(row.sku) || '—', row.stock_quantity,
          `<form data-id="${row.id}" data-old="${row.stock_quantity}">
          <input type="number" aria-label="New stock for ${esc(row.name)}" name="stock" min="0" max="2147483647" value="${row.stock_quantity}" required>
          ${submit('Save')}</form>`,
        ]));
      case 'reviews':
        return table(['Product', 'Rating', 'Customer review', 'Visibility'], data.map(row => [
          esc(row.name), row.rating + '/5', esc(row.comment),
          `<button class="btn btn--outline" data-id="${row.id}" data-next="${!row.is_visible}">${row.is_visible ? 'Hide' : 'Publish'}</button>`,
        ]));
      case 'analytics':
        return '<h3>Orders by date placed</h3>' +
          table(['Day', 'Placed', 'Delivered', 'Cancelled'], data.daily.map(row =>
            [esc(row.day), row.placed, row.delivered, row.cancelled])) +
          '<h3>Top delivered products</h3>' +
          table(['Product','Units delivered'], data.best.map(row => [esc(row.name), row.units]));
      case 'settings':
        return `${storeControls(data)}<h3>My account</h3><p>${esc(data.user.email)} · Administrator · ${data.user.email_verified_at ? 'Verified' : 'Unverified'}</p>
          <form id="admin-verify">${!data.user.email_verified_at && data.smtp ? submit('Send verification link') : ''}</form>
          <details class="tools-profile">
            <summary>Edit profile</summary>
            <form id="admin-profile">
              <label>First name<input name="first_name" required maxlength="100" value="${esc(data.user.first_name)}"></label>
              <label>Last name (optional)<input name="last_name" maxlength="100" value="${esc(data.user.last_name)}"></label>
              <label>Phone<input type="tel" name="phone" maxlength="20" value="${esc(data.user.phone)}"></label>
              ${submit('Save profile')}
            </form>
          </details>
          <details class="tools-profile">
            <summary>Change password</summary>
            <form id="admin-password">
              <label>Current password<input name="current_password" type="password" required autocomplete="current-password"></label>
              <label>New password<input name="new_password" type="password" required minlength="8" maxlength="72" autocomplete="new-password"></label>
              <label>Confirm password<input name="confirmation" type="password" required autocomplete="new-password"></label>
              ${submit('Change and sign out')}
            </form>
          </details>
          <h3>Inventory alerts</h3>
          <form id="stock-limit"><label>Flag products with stock at or below
            <input type="number" name="limit" min="0" max="99999" value="${data.low_stock_limit}" required>
          </label>${submit('Save limit')}</form>
          <h3>Order notifications</h3>
          <p>Email · ${data.smtp ? 'Configured' : 'Off'} &nbsp; SMS · ${esc(data.sms)}</p>
          <p>Submitted counts include local previews and provider acceptance. They do not confirm delivery.</p>
          ${table(['Channel','Submitted','Queued','Failed'], data.queue.map(r =>
            [esc(r.channel),r.submitted,r.waiting,r.failed]))}`;
    }
  }
  function lowStock() {
    state.inventory = {page:1, search:'', filter:'low_stock'};
    if (window.adminDashboard.currentSection === 'inventory') open('inventory');
  }
  async function open(name) {
    const panel = document.getElementById(name + 'Tools');
    if (!panel) return;
    const ticket = ++revision;
    const s = state[name] ??= {page:1, search:'', filter:options[name]?.[0][0] || ''};
    const search = ['inventory','customers'].includes(name);
    const choices = options[name];
    panel.innerHTML = `<form class="tools-filters">
      ${search ? `<input aria-label="Search ${name}" name="term" maxlength="150" placeholder="Search ${name}" value="${esc(s.search)}">` : ''}
      ${choices ? `<select name="filter" aria-label="Filter ${name}">${choices.map(([value,label]) =>
        `<option value="${value}" ${value===s.filter ? 'selected' : ''}>${label}</option>`).join('')}</select>` : ''}
      ${submit(search ? 'Search' : 'Refresh')}</form>
      <div class="tools-results" aria-live="polite">Loading…</div>`;
    const filters = panel.querySelector('.tools-filters');
    filters.onsubmit = e => {
      e.preventDefault();
      const form = new FormData(filters);
      Object.assign(s,{page:1,search:String(form.get('term') || '').trim(),filter:form.get('filter') || ''});
      open(name);
    };
    if (choices) filters.elements.filter.onchange = () => filters.requestSubmit();
    const params = new URLSearchParams({page:s.page,per_page:15,search:s.search});
    if (name === 'inventory') {
      params.set('sort', 'stock_asc');
      if (s.filter) { params.set(s.filter,1); params.set('status','active'); }
    } else if (name === 'analytics') params.set('days',s.filter);
    else params.set('filter',s.filter);
    const output = panel.querySelector('.tools-results');
    try {
      const {data, pagination} = await request('/' + (name === 'inventory' ? 'products' : name) + '?' + params);
      if (ticket !== revision) return;
      output.innerHTML = content(name, data);
      if (pagination?.total_pages > 1) {
        output.insertAdjacentHTML('beforeend', `<div class="tools-pages">
          <button data-page="-1" ${pagination.has_prev ? '' : 'disabled'}>Previous</button>
          Page ${s.page} of ${pagination.total_pages}
          <button data-page="1" ${pagination.has_next ? '' : 'disabled'}>Next</button></div>`);
      }
      async function update(action, button) {
        button.disabled = true;
        try {
          if (await action() === false) return;
          NotificationManager.show('Saved successfully', 'success');
          window.adminDashboard.loadDashboardData();
          if (name === 'inventory' || name === 'settings') window.adminProductManager?.loadProducts();
          if (ticket === revision) open(name);
        } catch (err) {
          button.disabled = false;
          NotificationManager.show(err.message, 'error');
        }
      }
      output.onclick = e => {
        const btn = e.target.closest('button');
        if (btn?.dataset.reset) {
          if (confirm('Restore this image to its original version?'))
            update(() => request('/settings', 'PUT', {['reset_' + btn.dataset.reset]:true}), btn);
          return;
        }
        if (btn?.dataset.page) { s.page += Number(btn.dataset.page); open(name); return; }
        if (!btn?.dataset.id) return;
        const next = btn.dataset.next === 'true';
        if (name === 'customers' && !next && !confirm('Deactivate this customer and sign them out?')) return;
        update(() => request('/' + name + '/' + btn.dataset.id, 'PUT',
          name === 'customers' ? {active:next} : {visible:next}), btn);
      };
      output.onsubmit = e => {
        e.preventDefault();
        const form = e.target;
        const values = new FormData(form);
        const button = form.querySelector('button');
        if (form.id === 'store-preferences') {
          const body = Object.fromEntries(values);
          for (const input of form.querySelectorAll('input[type=checkbox]')) body[input.name] = input.checked;
          update(async () => {
            const result = await request('/settings', 'PUT', body);
            document.querySelector('.admin-brand-title').textContent = result.data.store_name;
          }, button);
        } else if (form.id === 'site-images') {
          const files = new FormData();
          for (const [name,file] of values) if (file.size) files.append(name,file);
          update(() => request('/settings/images','POST',files), button);
        } else if (form.matches('.category-editor')) {
          const id = form.dataset.category;
          const body = Object.fromEntries(values);
          body.active = !id || values.has('active');
          update(async () => {
            await request('/categories' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', body);
            await window.adminProductManager?.loadCategories();
          }, button);
        } else if (form.id === 'admin-profile') {
          update(async () => {
            const result = await request('/auth/profile', 'PUT', Object.fromEntries(values));
            localStorage.setItem('admin_user_data', JSON.stringify(result.data.user));
            window.adminDashboard.loadAdminProfile();
          }, button);
        } else if (form.id === 'admin-password') {
          if (values.get('new_password') !== values.get('confirmation')) {
            NotificationManager.show('New passwords must match.', 'error');
            return;
          }
          update(async () => {
            await request('/auth/change-password', 'POST', {
              current_password: values.get('current_password'), new_password: values.get('new_password'),
            });
            for (const key of ['admin_auth_token','admin_refresh_token','admin_user_data']) localStorage.removeItem(key);
            location.replace('admin-login.html');
            return false;
          }, button);
        } else if (form.id === 'admin-verify')
          update(() => request('/auth/resend-verification', 'POST', {}), button);
        else if (form.id === 'stock-limit')
          update(() => request('/settings', 'PUT', {limit:values.get('limit')}), button);
        else update(() => request('/inventory/' + form.dataset.id, 'PUT', {
          stock: values.get('stock'), previous: form.dataset.old,
        }), button);
      };
    } catch (err) { output.textContent = err.message; }
  }
  return {open, request, lowStock};
})();
