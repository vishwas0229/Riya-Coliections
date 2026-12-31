// Native dialog keeps focus inside search and restores it when the dialog closes.
(() => {
  const dialog = document.createElement('dialog');
  dialog.className = 'store-search';
  dialog.id = 'search-overlay';
  dialog.setAttribute('aria-labelledby', 'search-title');
  dialog.innerHTML = `
    <div class="search-heading">
      <h2 id="search-title">Search products</h2>
      <button type="button" id="search-close" aria-label="Close search">×</button>
    </div>
    <form action="/pages/products.html" id="search-form" role="search">
      <input id="search-input" name="search" type="search" autocomplete="off" autofocus
        aria-label="Search products" placeholder="Product or brand" required maxlength="160">
      <button class="btn btn--primary" type="submit">Search</button>
    </form>
    <div id="search-results" aria-live="polite"></div>`;
  document.body.append(dialog);
  const input = dialog.querySelector('input');
  const results = dialog.querySelector('#search-results');
  const key = APP_CONFIG.STORAGE_KEYS.RECENT_SEARCHES;
  let timer;
  let request = 0;

  function recent() {
    const saved = CONFIG_UTILS.getStorageItem(key, []);
    return Array.isArray(saved) ? saved.filter(item => typeof item === 'string') : [];
  }
  function button(label, onClick) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.onclick = onClick;
    return element;
  }
  function showSuggestions() {
    const queries = recent();
    results.textContent = queries.length ? 'Recent searches' : 'Popular searches';
    const choices = document.createElement('div');
    choices.className = 'search-choices';
    for (const query of queries.length ? queries : ['Lipstick', 'Hair oil', 'Serum', 'Face wash']) {
      choices.append(button(query, () => {
        input.value = query;
        input.focus();
        search();
      }));
    }
    if (queries.length) choices.append(button('Clear history', () => {
      CONFIG_UTILS.removeStorageItem(key);
      showSuggestions();
    }));
    results.append(choices);
  }
  function productRow(product) {
    const row = document.createElement('div');
    row.className = 'store-result';
    const link = document.createElement('a');
    link.href = '/pages/product.html?id=' + encodeURIComponent(product.id);
    link.textContent = product.name + ' · ' + FormatUtils.currency(product.price);
    const image = document.createElement('img');
    image.alt = '';
    image.src = product.primaryImage || '/assets/logo.svg';
    const feedback = document.createElement('span');
    feedback.setAttribute('role', 'status');
    const add = button('Add to cart', async () => {
      if (!requireCartLogin()) return;
      add.disabled = true;
      try {
        await ApiService.cart.add({ productId: product.id, quantity: 1 });
        feedback.remove();
        add.textContent = 'Added';
        setTimeout(() => { add.textContent = 'Add to cart'; add.disabled = false; }, 1100);
      } catch (error) {
        add.textContent = 'Try again';
        add.disabled = false;
        feedback.textContent = error.message;
        row.after(feedback);
      }
    });
    add.className = 'search-suggestion__quick-add';
    if (product.stockQuantity <= 0) {
      add.disabled = true;
      add.textContent = 'Sold out';
    }
    row.append(image, link, add);
    return row;
  }
  function search() {
    clearTimeout(timer);
    const id = ++request;
    const query = input.value.trim();
    if (query.length < APP_CONFIG.SEARCH.MIN_QUERY_LENGTH) return showSuggestions();
    results.textContent = 'Searching…';
    timer = setTimeout(async () => {
      try {
        const response = await ApiService.products.search(query, { limit: APP_CONFIG.SEARCH.MAX_SUGGESTIONS });
        if (id !== request) return;
        const products = response.data.products;
        results.replaceChildren(...products.map(productRow));
        if (!products.length) results.textContent = 'No matching products. Try a different search.';
      } catch {
        if (id === request) results.textContent = 'Could not load suggestions. Try again.';
      }
    }, APP_CONFIG.SEARCH.DEBOUNCE_DELAY);
  }
  function open() {
    dialog.showModal();
    input.select();
    search();
  }
  document.querySelector('#search-btn').onclick = open;
  dialog.querySelector('#search-close').onclick = () => dialog.close();
  dialog.addEventListener('click', event => {
    if (event.target === dialog && !dialog.matches(':hover')) dialog.close();
  });
  dialog.addEventListener('close', () => { clearTimeout(timer); request++; });
  dialog.querySelector('form').onsubmit = event => {
    const query = input.value.trim();
    if (!query) return event.preventDefault();
    CONFIG_UTILS.setStorageItem(key, [query, ...recent().filter(q => q !== query)].slice(0, 10));
  };
  input.oninput = search;
  document.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      open();
    }
    if (dialog.open && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      const items = [input, ...results.querySelectorAll('a, button:enabled')];
      const direction = event.key === 'ArrowDown' ? 1 : -1;
      const next = (items.indexOf(document.activeElement) + direction + items.length) % items.length;
      event.preventDefault();
      items[next].focus();
    }
  });
})();
