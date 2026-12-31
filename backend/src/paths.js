import { resolve } from 'node:path';

// Keep filesystem locations independent of the working directory and storefront URLs.
const root = resolve(import.meta.dirname, '../..');
export const paths = {
  env: resolve(root, '.env'),
  frontend: resolve(root, 'frontend'),
  images: resolve(root, 'resources/images'),
  uploads: resolve(root, 'resources/uploads'),
  legacyUploads: resolve(root, 'public/uploads'),
  migrations: resolve(root, 'backend/database/migrations'),
};

// Publish just the web assets needed by the shared theme.
export const fonts = {
  'remixicon.css': resolve(root, 'node_modules/remixicon/fonts/remixicon.css'),
  'remixicon.woff2': resolve(root, 'node_modules/remixicon/fonts/remixicon.woff2'),
  'inter.woff2': resolve(root, 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'),
  'playfair.woff2': resolve(root, 'node_modules/@fontsource-variable/playfair-display/files/playfair-display-latin-wght-normal.woff2'),
};
