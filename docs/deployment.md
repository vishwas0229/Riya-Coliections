# Node deployment and PHP upgrade

Use a host that runs a persistent Node.js 24 process with MySQL 8, a writable uploads volume and outbound SMTP access. A PHP-only or static hosting plan cannot run this server.

## Before switching traffic

1. Keep the previous release and its configuration available. Pause writes during the final migration. Back up MySQL and copy `resources/uploads/` (or `public/uploads/` in older releases) and any custom product assets outside the checkout. Verify the backup in a disposable MySQL instance.

   ```sh
   mysqldump -h DB_HOST -u BACKUP_USER -p --single-transaction --no-tablespaces --result-file=riya.sql riya_collections
   ```

   Replace host, username and database with the real values. Save the dump outside the project and web root.

2. Test on a restored copy first. Use an isolated test SMTP sink on staging. Never point test jobs at production. Set `SMS_PROVIDER=off` on staging or use `mock` in local development. Use a separate test database. Check [SMS configuration](../README.md#order-sms) before enabling live messages. The migration expects the schema in this repository, including `checkout_key` on orders. If the compatibility check stops, map the older schema on a copy before proceeding. Keep historical payment records for reconciliation. Existing online orders need separate handling, since the new backend processes only COD.

3. Install the release in a new directory. Run `npm ci --omit=dev`. Provide the settings in [.env.example](../.env.example) through the host's secrets manager or a private `.env`. Use `APP_ENV=production`, an HTTPS `APP_URL` and a newly generated `JWT_SECRET` of at least 32 characters. Users must sign in again. Use `DB_SSL=true` for a remote MySQL server with a trusted certificate. Configure SMTP using the [README](../README.md#smtp-email).

4. Run these commands from the project root with the target database selected. Use an account with table and view creation privileges for migrations, then switch to the application account for serving requests.

   ```sh
   npm run migrate
   npm run thumbnails
   npm run smtp:verify
   npm start
   ```

   Migrations are tracked in `store_migrations` and add sessions, order mail and newsletter tables. They do not import previously queued PHP email jobs. Check the old queue before switching. Do not run the demo seed on a live database.

5. Have the host supervise `npm start` and restart it after failure. Proxy the entire origin to the Node port, including `/api`. The default listener is `127.0.0.1:8000`. Use `HOST=0.0.0.0` inside a container with private ingress. Set `TRUST_PROXY_HOPS=1` only behind a single trusted proxy that overwrites forwarded headers. Keep `resources/uploads/` on persistent storage. When upgrading, mount the existing uploads volume there or copy its contents into the new folder with the same relative paths. Express reads `public/uploads/` as a fallback on an existing checkout. New files always go into `resources/uploads/`.

6. Check `/api/health`, sign-in and the catalog. Verify the email link, a COD order, stock update, cancellation, admin collection after delivery, email receipt and password reset with test accounts on staging. Health reports whether SMTP is configured. `npm run smtp:verify` checks the connection and login. Neither guarantees inbox delivery.

## Operations

The same Node process drains `store_outbox`. Investigate failed jobs using this query.

```sql
SELECT id, attempts, last_error, available_at
FROM store_outbox
WHERE sent_at IS NULL
ORDER BY id;
```

After fixing the provider, check for possible delivery before retrying an exhausted job. SMTP delivery can succeed even if the final database update fails. Retain message bodies only as long as needed.

For rollback, stop Node and pause writes. Reconcile any new orders, stock changes, notifications and uploads since cutover before restoring a backup. Restore the previous application and configuration, check sign-in and inventory, and reopen traffic only after verification. The previous release may expose additional payment methods, so check the checkout configuration before reopening.
