import { Router } from 'express';
import { existsSync } from 'node:fs';
import { photos, withImages } from '../services/images.js';
import { auth, admin } from './auth.js';
import { page, ok, check, field, number } from '../http.js';
import { join } from 'node:path';
import { paths } from '../paths.js';
import { one, query, transaction } from '../db.js';

const routes = Router();
const projection = `SELECT p.id,p.name,p.price,p.brand,p.sku,p.description,p.short_description,p.ingredients,p.usage_instructions,p.category_id,
 p.is_active,p.is_featured,p.stock_quantity,p.created_at,p.updated_at,c.name category_name,
 (SELECT COUNT(*) FROM product_reviews r WHERE r.product_id=p.id AND r.is_visible=1) review_count,
 (SELECT AVG(r.rating) FROM product_reviews r WHERE r.product_id=p.id AND r.is_visible=1) rating,
 (SELECT image_url FROM product_images WHERE product_id=p.id ORDER BY is_primary DESC,sort_order,id LIMIT 1) photo
 FROM products p LEFT JOIN categories c ON c.id=p.category_id`;
function productView({ photo, ...p }) {
  let url = photo;
  if (photo?.startsWith('/assets/Products/')) {
    const thumb = photo.replace('/Products/', '/thumbnails/').replace(/\.png$/, '.webp');
    if (existsSync(join(paths.images, thumb.slice('/assets/'.length)))) url = thumb;
  }
  return {
    ...p,
    is_active: Boolean(p.is_active),
    in_stock: p.stock_quantity > 0,
    primary_image: url ? { url, alt_text: p.name } : null,
  };
}
const sorts = {
  name: 'p.name',
  price: 'p.price',
  created: 'p.created_at',
  brand: 'p.brand',
  stock: 'p.stock_quantity',
};
function list(adminView = false) {
  return async (req, res) => {
    const q = req.query,
      pager = page(q),
      filters = ['1=1'],
      args = [];
    if (!adminView || q.status === 'active') filters.push('p.is_active=1');
    else if (q.status === 'inactive') filters.push('p.is_active=0');
    const search = q.search || q.q;
    if (search) {
      filters.push(
        '(p.name LIKE ? OR p.description LIKE ? OR p.brand LIKE ? OR p.sku LIKE ? OR c.name LIKE ?)',
      );
      args.push(...Array(5).fill('%' + field(search, 255) + '%'));
    }
    if (q.category_id || req.params.id) {
      filters.push('p.category_id=?');
      args.push(number(req.params.id || q.category_id));
    }
    if (q.brand) {
      const brands = field(q.brand, 1000).split(',');
      filters.push('p.brand IN (' + brands.map(() => '?').join(',') + ')');
      args.push(...brands);
    }
    for (const [name, sign] of [
      ['min_price', '>='],
      ['max_price', '<='],
    ]) {
      if (q[name]) {
        check(Number.isFinite(+q[name]), 'Invalid price', 422);
        filters.push('p.price ' + sign + ' ?');
        args.push(+q[name]);
      }
    }
    const featured = req.path === '/products/featured';
    if (featured || (q.in_stock && !q.out_of_stock)) filters.push('p.stock_quantity>0');
    if (q.out_of_stock && !q.in_stock) filters.push('p.stock_quantity=0');
    if (q.low_stock) filters.push('p.stock_quantity <= (SELECT low_stock_limit FROM store_settings WHERE id=1)');
    const where = ' WHERE ' + filters.join(' AND ');
    const [column, direction] = String(q.sort || 'featured').split('_');
    let sort = 'p.is_featured DESC,p.created_at DESC';
    if (Object.hasOwn(sorts, column)) sort = sorts[column] + (direction === 'asc' ? ' ASC' : ' DESC');
    if (q.sort === 'popularity')
      sort = `(SELECT SUM(i.quantity) FROM order_items i JOIN orders o ON i.order_id=o.id
      WHERE i.product_id=p.id AND o.status IN ('confirmed','processing','shipped','delivered')) DESC`;
    const { total } = await one(
      'SELECT COUNT(*) total FROM products p LEFT JOIN categories c ON c.id=p.category_id' + where,
      args,
    );
    const products = await query(projection + where + ' ORDER BY ' + sort + ',p.id DESC' + pager.limit, args);
    const pagination = pager.meta(total);
    if (adminView) {
      const limits = await one('SELECT low_stock_limit FROM store_settings WHERE id=1');
      pagination.low_stock_limit = limits.low_stock_limit;
    }
    ok(res, products.map(productView), 200, pagination);
  };
}
routes.get(['/products', '/products/search', '/products/featured', '/categories/:id/products'], list());
routes.get('/admin/products', auth, admin, list(true));
routes.get('/categories', async (req, res) =>
  ok(
    res,
    await query(`SELECT c.*,
  (SELECT COUNT(*) FROM products p WHERE p.category_id=c.id AND p.is_active=1) product_count
  FROM categories c WHERE c.is_active=1 ORDER BY sort_order,id`),
  ),
);
routes.get('/categories/:id', async (req, res) => {
  const category = await one('SELECT * FROM categories WHERE id=? AND is_active=1', [number(req.params.id)]);
  check(category, 'Category not found', 404);
  ok(res, category);
});
routes.get('/admin/categories', auth, admin, async (req, res) =>
  ok(res, await query('SELECT id,name,is_active FROM categories ORDER BY sort_order,id')));
routes.post('/admin/categories', auth, admin, async (req, res) => {
  const { insertId } = await query('INSERT INTO categories(name,description) VALUES (?,?)', [
    field(req.body.name),
    field(req.body.description, 2000, true),
  ]);
  ok(res, await one('SELECT * FROM categories WHERE id=?', [insertId]), 201);
});
routes.put('/admin/categories/:id', auth, admin, async (req, res) => {
  const id = number(req.params.id);
  check(req.body.active == null || typeof req.body.active === 'boolean', 'Invalid category status.', 422);
  await query('UPDATE categories SET name=?,description=?,is_active=COALESCE(?,is_active) WHERE id=?', [
    field(req.body.name),
    field(req.body.description, 2000, true),
    req.body.active ?? null,
    id,
  ]);
  ok(res, await one('SELECT * FROM categories WHERE id=?', [id]));
});
routes.delete('/admin/categories/:id', auth, admin, async (req, res) => {
  await query('UPDATE categories SET is_active=0 WHERE id=?', [number(req.params.id)]);
  ok(res);
});
async function detail(id, includeDraft = false) {
  const row = await one(projection + ' WHERE p.id=?' + (includeDraft ? '' : ' AND p.is_active=1'), [
    number(id),
  ]);
  check(row, 'Product not found', 404);
  const images = await query(
    'SELECT * FROM product_images WHERE product_id=? ORDER BY is_primary DESC,sort_order,id',
    [id],
  );
  return { ...productView(row), images };
}
routes.get('/products/:id', async (req, res) => {
  const product = await detail(req.params.id);
  if (req.query.includeRelated === 'true' && product.category_id) {
    const related = await query(projection +
      ' WHERE p.is_active=1 AND p.id<>? AND p.category_id=? ORDER BY p.is_featured DESC,p.id DESC LIMIT 8',
      [product.id, product.category_id]);
    product.related_products = related.map(productView);
  }
  ok(res, product);
});
routes.get('/products/:id/images', async (req, res) =>
  ok(res, { images: (await detail(req.params.id)).images }),
);
routes.get('/admin/products/:id/images', auth, admin, async (req, res) =>
  ok(res, { images: (await detail(req.params.id, true)).images }),
);

function parseJSON(value) {
  try { return JSON.parse(value); }
  catch { check(false, 'Invalid product details.', 422); }
}

// The cover is always first. A submitted snapshot must match the saved gallery,
// so a stale editor cannot accidentally remove another admin's new photos.
async function saveGallery(db, id, gallery, urls) {
  check(Array.isArray(gallery?.items) && gallery.items.length <= 10, 'Use up to 10 product photos.', 422);
  const saved = await query(
    'SELECT id,alt_text,is_primary,sort_order FROM product_images WHERE product_id=? ORDER BY is_primary DESC,sort_order,id FOR UPDATE',
    [id], db);
  const snapshot = saved.map(row => [row.id, row.alt_text, row.is_primary, row.sort_order]);
  check(JSON.stringify(gallery.original) === JSON.stringify(snapshot), 'Photos changed. Reopen the product.', 409);
  const unused = new Set(saved.map(row => row.id));
  let next = 0;
  for (const [index, entry] of gallery.items.entries()) {
    const caption = field(entry?.caption, 255, true);
    const values = [caption, Number(index === 0), index, id];
    if (entry?.id != null) {
      const imageId = number(entry.id);
      check(unused.delete(imageId), 'Invalid or duplicate photo.', 422);
      await query('UPDATE product_images SET alt_text=?,is_primary=?,sort_order=? WHERE product_id=? AND id=?',
        [...values, imageId], db);
    } else {
      check(entry && next < urls.length, 'Missing photo.', 422);
      await query('INSERT INTO product_images(alt_text,is_primary,sort_order,product_id,image_url) VALUES (?,?,?,?,?)',
        [...values, urls[next++]], db);
    }
  }
  check(next === urls.length, 'Unexpected photo.', 422);
  for (const imageId of unused)
    await query('DELETE FROM product_images WHERE product_id=? AND id=?', [id, imageId], db);
}

async function save(req, res) {
  const id = req.params.id && number(req.params.id);
  const previous = id ? await detail(id, true) : {};
  const multipart = req.is('multipart/form-data');
  const gallery = multipart ? parseJSON(req.body.gallery) : null;
  const data = { ...previous, ...(multipart ? parseJSON(req.body.product) : req.body) };
  check(
    Number.isFinite(+data.price) && +data.price > 0 && +data.price < 1000000,
    'Invalid product price',
    422,
  );
  const values = [
    field(data.name, 255),
    field(data.description, 16000, true),
    field(data.ingredients, 8000, true),
    field(data.usage_instructions, 8000, true),
    +data.price,
    number(data.stock_quantity ?? 0, 0),
    data.category_id ? number(data.category_id) : null,
    field(data.brand, 100, true),
    field(data.sku, 100, true),
    Number(Boolean(data.is_active ?? true)),
    Number(Boolean(data.is_featured)),
  ];
  const set =
    'name=?,description=?,ingredients=?,usage_instructions=?,price=?,stock_quantity=?,category_id=?,brand=?,sku=?,is_active=?,is_featured=?';
  const productId = await withImages(req.files || [], 'products/' + (id || 'new'), urls => transaction(async db => {
    const saved = id
      ? await query('UPDATE products SET ' + set + ' WHERE id=? AND stock_quantity=?',
        [...values, id, number(data.previous_stock ?? previous.stock_quantity, 0)], db)
      : await query('INSERT INTO products SET ' + set, values, db);
    check(saved.affectedRows, 'Stock changed. Reopen this product before saving.', 409);
    const productId = id || saved.insertId;
    if (multipart) await saveGallery(db, productId, gallery, urls);
    return productId;
  }));
  ok(res, await detail(productId, true), id ? 200 : 201);
}
routes.post('/admin/products', auth, admin, photos.array('images', 10), save);
routes.put('/admin/products/:id', auth, admin, photos.array('images', 10), save);
routes.delete('/admin/products/:id', auth, admin, async (req, res) => {
  await query('UPDATE products SET is_active=0 WHERE id=?', [number(req.params.id)]);
  ok(res);
});
// Preserve the append-only multipart endpoint for existing clients.
routes.post('/admin/products/:id/images', auth, admin,
  photos.fields([{ name: 'images[]' }, { name: 'images' }]), async (req, res) => {
    const id = number(req.params.id);
    const files = Object.values(req.files || {}).flat();
    check(files.length, 'Images required');
    const uploaded = await withImages(files, 'products/' + id, urls => transaction(async db => {
      check(await one('SELECT id FROM products WHERE id=? FOR UPDATE', [id], db), 'Product not found', 404);
      const { total } = await one('SELECT COUNT(*) total FROM product_images WHERE product_id=?', [id], db);
      check(total + urls.length <= 10, 'Use up to 10 product photos.', 422);
      const primary = req.body.primary_index == null ? (total ? -1 : 0) : number(req.body.primary_index, 0, urls.length - 1);
      if (primary !== -1) await query('UPDATE product_images SET is_primary=0 WHERE product_id=?', [id], db);
      for (const [i, url] of urls.entries())
        await query('INSERT INTO product_images(product_id,image_url,is_primary,sort_order) VALUES(?,?,?,?)',
          [id, url, Number(primary === i), total + i], db);
      return urls.map(url => ({url}));
    }));
    ok(res, { uploaded_images: uploaded });
  });
export default routes;
