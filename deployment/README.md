# Release guide

## Before switching versions

- Back up MySQL, uploads, the local `.env` and any credential files outside the checkout. This branch removes tracked runtime files, which a checkout can remove from disk. Keep backups private and verify a restore.
- Replace every previously committed real secret at its provider and update server configuration. Removing files from the branch leaves earlier Git commits intact. Use separate JWT signing and refresh secrets. Replacing these signs existing users out.
- Prepare a staging copy. The migration runner checks for known incompatible columns and stops if it finds them. Some older SQL files used JSON addresses and different order schemas. Map those records and verify totals, stock, customer associations and IDs on a copy first. The runner does not convert arbitrary legacy data. MySQL schema changes can commit independently.

## Prepare the host

Use the [runtime requirements and configuration](../README.md#run-locally). Set `APP_ENV=staging` or `APP_ENV=production` and `APP_DEBUG=false`. Supply settings through the host or a root `.env` readable by the PHP service. Do not use old sample templates as active credentials. Keep the project root outside the document root and restrict writes to the runtime logs, cache and upload directories.

Configure the web server to serve `public/`. On Apache enable mod_rewrite, allow the checked-in `public/.htaccess` rules and forward the Authorization header. On Nginx serve existing static files directly, send other paths to `public/index.php` with the original URI and query string, and restrict PHP execution to front controllers. Use HTTPS. Verify that uploads are served as files.

Run the commands from the project root on the **target host**, using a MySQL account with the required schema privileges during migration.

```bash
bash deployment/scripts/deploy.sh staging --dry-run
bash deployment/scripts/deploy.sh staging --backup --test
```

The script prepares a local release. It does not upload files, provision a server or switch traffic. `--backup` requires mysqldump and creates a private directory under `storage/backups`. `--test` runs syntax and link checks and requires Node.js. Integration tests run separately in CI. Use `--skip-db` only when migrations are applied separately. On a host without shell access, prepare the files and run the CLI migration from a trusted system with access to the target database.

For a manual installation run `php app/config/database/migrate.php migrate` once, then `php app/config/database/migrate.php status`. Use `php -d memory_limit=512M database/build-thumbnails.php` to generate previews. Ensure PHP can read the settings and write to its runtime directories after setup. Use a limited database account at runtime. Keep demo prices and sample inventory out of production.

## Verify before launch

1. Check `/api/health` and `/api/products?page=1&per_page=12` for JSON. Verify home, search, registration, login, cart reload, saved addresses, checkout and customer order history.
2. In staging, check a COD order from the admin dashboard. Verify the stock change, payment collection and cancellation on separate orders.
3. For online payments, set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to a matching test pair. Configure `RAZORPAY_WEBHOOK_SECRET` and the `payment.captured` webhook at `/api/payments/webhook/razorpay`. Use captured payments. Verify a test checkout, dismissal, failure, retry and duplicate webhook in the provider dashboard. The automated tests use simulated gateway responses. They never charge a card or contact Razorpay. If the keys are absent, COD remains available.
4. Verify email delivery, business contact details, shipping and tax rules, legal notices and return policies with the store owner. Unsupported links and mock coupons are omitted from the current storefront.
5. Repeat the approved staging process for production using production configuration. If verification fails, stop accepting orders, preserve new records and restore the matching application and verified database backup with the operator.
