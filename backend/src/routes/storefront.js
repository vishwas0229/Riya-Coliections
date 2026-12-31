import { Router } from 'express';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { paths } from '../paths.js';
import { settings, storefront } from '../services/settings.js';

const routes = Router();
const pages = (await readdir(join(paths.frontend, 'pages'))).filter(name => name.endsWith('.html'));
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

// Embed one public snapshot in each document. No client-side configuration request
// can race the initial cart, registration or checkout calculations.
for (const path of ['/index.html', ...pages.map(name => '/pages/' + name)]) {
  routes.get(path === '/index.html' ? ['/', path] : path, async (req, res) => {
    const [template, config] = await Promise.all([readFile(join(paths.frontend, path), 'utf8'), settings()]);
    const data = JSON.stringify(storefront(config)).replaceAll('<', '\\u003c');
    const html = template
      .replaceAll('e-Com', () => escape(config.store_name))
      .replace(/(?:\.\.\/|\/)?assets\/logo\.svg/g, () => config.logo)
      .replaceAll('assets/hero-img-optimized.jpg', () => config.hero_image)
      .replace('</head>', () => '<script type="application/json" id="store-data">' + data + '</script></head>');
    res.set('Cache-Control', 'no-store').type('html').send(html);
  });
}
export default routes;
