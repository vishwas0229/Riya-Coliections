import { mkdir, readdir } from 'node:fs/promises';
import sharp from 'sharp';
import { root, env, query, one, pool, transaction } from '../server/db.js';

const assets = root + 'public/assets/';
const files = (await readdir(assets + 'Products')).filter((f) => f.endsWith('.png')).sort();
if (!files.length) throw new Error('No product images found');
await mkdir(assets + 'thumbnails', { recursive: true });
for (const file of files) {
  await sharp(assets + 'Products/' + file)
    .resize(480, 480, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toFile(assets + 'thumbnails/' + file.replace(/\.png$/, '.webp'));
}
console.log('Built', files.length, 'catalog previews');
if (process.argv.includes('--seed')) {
  if (!['development', 'testing'].includes(env.APP_ENV))
    throw new Error('Demo catalog requires development or testing');
  try {
    await transaction(async (db) => {
      const { n } = await one(
        'SELECT (SELECT COUNT(*) FROM categories)+(SELECT COUNT(*) FROM products) n',
        [],
        db,
      );
      if (n) throw new Error('Demo requires an empty catalog');
      const ids = [];
      for (const category of ['Face Makeup', 'Lip Care', 'Hair Care', 'Skin Care']) {
        ids.push(
          (
            await query(
              'INSERT INTO categories(name,image_url) VALUES (?,?)',
              [category, '/assets/categories/' + category.replaceAll(' ', '_') + '.png'],
              db,
            )
          ).insertId,
        );
      }
      for (const [i, file] of files.entries()) {
        const name = file.slice(0, -4).replaceAll('_', ' ');
        const cat = /lip/i.test(name)
          ? 1
          : /hair|shampoo/i.test(name)
            ? 2
            : /foundation|highlighter/i.test(name)
              ? 0
              : 3;
        const { insertId } = await query(
          'INSERT INTO products(name,description,price,stock_quantity,category_id,is_featured) VALUES(?,?,?,10,?,?)',
          [name, 'Demo listing', 199 + 50 * (i % 8), ids[cat], Number(i % 4 === 0)],
          db,
        );
        await query(
          'INSERT INTO product_images(product_id,image_url,is_primary) VALUES(?,?,1)',
          [insertId, '/assets/Products/' + file],
          db,
        );
      }
    });
  } finally {
    await pool.end();
  }
}
