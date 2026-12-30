# Riya Collections

A cosmetics storefront with a PHP API, MySQL, and HTML, CSS and JavaScript pages. The catalog, customer accounts, signed-in cart, saved addresses, orders and admin dashboard use the same origin. PHP and MySQL must be available on the host. GitHub Pages can only serve the static files.

## Run locally

Use PHP 8.2 or newer with PDO MySQL, mbstring, OpenSSL and cURL, and MySQL 8. Install GD with PNG and WebP support for thumbnail generation. Use Node.js 20+ and Chrome for the browser checks.

1. Create an empty MySQL database such as `riya_collections` with `utf8mb4` and a database user with access to that database.
2. Copy `.env.example` to `.env` in the repository root. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD`. For `JWT_SECRET` and `JWT_REFRESH_SECRET`, generate two different random values with the following command. Keep the values private.

```bash
php -r 'echo bin2hex(random_bytes(32)), PHP_EOL, bin2hex(random_bytes(32)), PHP_EOL;'
```

3. From the repository root, run the migrations. To try sample products, run the optional commands below before starting the server.

```bash
php app/config/database/migrate.php migrate
php app/config/database/migrate.php status
php -S 127.0.0.1:8000 -t public public/index.php
```

Open [the shop](http://127.0.0.1:8000/) and check [API health](http://127.0.0.1:8000/api/health). The built-in PHP server is for local development.

### Optional sample catalog

```bash
php -d memory_limit=512M database/build-thumbnails.php
php database/seed-demo.php
```

The seed command requires an empty catalog in `development` or `testing`. It creates four categories and 44 listings from the included images with **fictional prices and inventory**. The thumbnail build is independent of the seed command. It writes WebP previews to `public/assets/thumbnails` and keeps the original PNGs for product detail. Rebuild after changing images.

### Try a purchase

Register, sign in, select an item and reload the cart. Checkout supports saved and new addresses. A cash-on-delivery order starts confirmed with payment pending. The current calculation adds 18% tax on the subtotal and ₹50 shipping below ₹500. Confirm pricing with the store before launch. The wishlist belongs to the signed-in account in the current browser.

To try the admin dashboard on a **local test database**, first register an account you control. A database operator can grant that account the admin role. Replace the sample email below and check that exactly one intended row is updated.

```sql
UPDATE users SET role = 'admin' WHERE email = 'owner@example.test';
```

Sign in again at [admin login](http://127.0.0.1:8000/admin). Use Orders to move a confirmed order through processing, shipped and delivered. Record cash only after collection.

## Verification

[Store integration](.github/workflows/store.yml) uses disposable MySQL databases, generated test secrets and a local PHP server. It checks HTML references, PHP and JS syntax, three router suites, customer and admin APIs, Chrome shopping and admin flows, cancellation, stock, price totals, repeated submissions and payment callbacks. See [the browser test](tests/browser.cjs) and [the offline payment checks](tests/payment-flow.php). The workflow also builds thumbnails and restores a sample backup. The router suites are a subset of the older PHPUnit tests.

## Deployment

Read [the release guide](deployment/README.md) before updating a running installation. Back up existing data and local configuration before switching branches. Review previously tracked credentials and replace any real secrets. [License](LICENSE)
