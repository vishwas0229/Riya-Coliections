(async () => {
  const status = document.querySelector('#saved-status');
  const list = document.querySelector('#saved-products');
  if (!Wishlist.key()) {
    status.innerHTML = '<a href="login.html?redirect=%2Fpages%2Fwishlist.html">Sign in</a> to see your saved products.';
    return;
  }
  function updateCount() {
    status.textContent = Wishlist.ids().length ? 'Saved on this browser for your account.' : 'Your wishlist is empty.';
  }
  updateCount();
  for (const id of Wishlist.ids()) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.href = 'product.html?id=' + id;
    link.textContent = 'Product #' + id;
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.onclick = () => {
      Wishlist.toggle(id,remove);
      if (!Wishlist.ids().includes(id)) row.remove();
      updateCount();
    };
    row.append(link, remove);
    list.append(row);
    try {
      const {data} = await ApiService.products.getById(id);
      link.textContent = data.product.name + ' · ' + FormatUtils.currency(data.product.price);
    } catch {
      link.textContent += ' · currently unavailable';
      link.removeAttribute('href');
    }
  }
})();
