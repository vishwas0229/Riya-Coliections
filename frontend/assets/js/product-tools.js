const productTools = (() => {
  function text(parent, tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    parent.append(element);
    return element;
  }

  function show(title, products, comparing) {
    const dialog = document.createElement('dialog');
    dialog.className = 'product-dialog';
    dialog.setAttribute('aria-label', title);
    const close = text(dialog, 'button', 'Close');
    close.className = 'btn btn--outline btn--small';
    close.onclick = () => dialog.close();
    text(dialog, 'h2', title);
    if (comparing && products.length === 1)
      text(dialog, 'p', 'Open another product and select Compare to see them side by side.');
    const grid = text(dialog, 'div', '');
    grid.className = 'product-options';
    for (const item of products) {
      const card = text(grid,'article','');
      const image = text(card,'img','');
      image.alt = '';
      image.src = item.primaryImage || '/assets/logo.svg';
      text(card, 'h3', item.name);
      text(card, 'strong', FormatUtils.currency(item.price));
      text(card, 'p', [item.brand, item.category?.name].filter(Boolean).join(' · '));
      text(card, 'p', item.inStock ? 'In stock' : 'Sold out');
      text(card, 'p', item.rating ? Number(item.rating).toFixed(1) + '/5 · ' + item.reviewCount + ' reviews' : 'No reviews yet');
      if (!comparing) text(card, 'p', item.shortDescription || item.description || '');
      const link = text(card,'a','View product');
      link.href = 'product.html?id=' + item.id;
      link.className = 'btn btn--primary btn--small';
      if (comparing) {
        const remove = text(card, 'button', 'Remove');
        remove.className = 'btn btn--outline btn--small';
        remove.onclick = () => {
          card.remove();
          products = products.filter(p => p.id !== item.id);
          save(products);
          if (!products.length) dialog.close();
        };
      }
    }
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), {once:true});
    dialog.showModal();
  }
  const key = 'riya_product_comparison';
  const save = rows => localStorage.setItem(key, JSON.stringify(rows.map(p => p.id)));
  async function compare(item) {
    if (!item) return;
    let ids;
    try { ids = JSON.parse(localStorage.getItem(key)); } catch { ids = []; }
    const others = (Array.isArray(ids) ? ids : [])
      .filter(id => Number.isInteger(id) && id > 0 && id !== item.id).slice(0,2);
    const results = await Promise.allSettled(others.map(id => ApiService.products.getById(id)));
    const products = [item, ...results.filter(r => r.status === 'fulfilled').map(r => r.value.data.product)];
    save(products);
    show('Compare products', products, true);
  }
  async function preview(id) {
    try {
      const response = await ApiService.products.getById(id);
      show('Quick view', [response.data.product], false);
    } catch (error) { NotificationManager.show(error.message, 'error'); }
  }

  function reviews(product, refreshRating) {
    const panel = document.getElementById('reviews-content');
    const form = document.getElementById('review-form');
    if (!storeSettings.reviews_open) form.hidden = true;
    const list = document.getElementById('reviews-list');
    const more = document.getElementById('more-reviews');
    const status = panel.querySelector('[role="status"]');
    const endpoint = '/products/' + product.id + '/reviews';
    let page = 1;
    async function load() {
      more.disabled = true;
      try {
        const {data,pagination} = await api.get(endpoint,{page,per_page:5});
        if (page === 1) list.textContent = data.length ? '' : 'No reviews yet.';
        for (const review of data) {
          const article = text(list,'article','');
          text(article,'strong',`${review.first_name} · ${review.rating}/5 · Verified purchase`);
          text(article,'p',review.comment);
        }
        more.hidden = !pagination.has_next;
        page++;
      } catch (err) { status.textContent = err.message; }
      finally { more.disabled = false; }
    }
    more.onclick = load;
    document.getElementById('rating-link').onclick = e => {
      e.preventDefault();
      document.querySelector('[data-tab="reviews"]').click();
      panel.scrollIntoView();
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (!isAuthenticated()) {
        location.href = '/pages/login.html?redirect=' + encodeURIComponent(location.pathname + location.search);
        return;
      }
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        await api.post(endpoint, Object.fromEntries(new FormData(form)));
        status.textContent = 'Thanks for reviewing this product.';
        form.hidden = true;
        page = 1;
        await load();
        const fresh = await ApiService.products.getById(product.id);
        Object.assign(product, fresh.data.product);
        refreshRating();
      } catch (err) {
        status.textContent = err.status === 409 ? 'You already reviewed this product.' : err.message;
      } finally { button.disabled = false; }
    };
    load();
  }
  return {compare,preview,reviews};
})();
