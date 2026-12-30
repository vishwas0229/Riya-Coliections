import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, join, relative, sep } from 'node:path';
import { paths } from '../backend/src/paths.js';

const root = paths.frontend;
const assetPrefix = 'assets' + sep;
const broken = [];
let checked = 0;
for (const file of readdirSync(root, { recursive: true }).filter((path) => path.endsWith('.html'))) {
  const full = resolve(root, file);
  const html = readFileSync(full, 'utf8');
  for (const [, url] of html.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)) {
    const path = url.split(/[?#]/)[0];
    if (!path || /^(?:[a-z]+:|\/\/)/i.test(path)) continue;
    const target = path.startsWith('/') ? resolve(root, '.' + path) : resolve(dirname(full), path);
    const local = relative(root, target);
    const image = local.startsWith(assetPrefix) && existsSync(join(paths.images, local.slice(assetPrefix.length)));
    if (local.startsWith('..') || (!existsSync(target) && !image)) broken.push(file + ' -> ' + path);
    checked++;
  }
}
if (broken.length) throw Error(broken.join('\n'));
console.log('Checked', checked, 'local HTML links and assets');
