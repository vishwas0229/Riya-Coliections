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
