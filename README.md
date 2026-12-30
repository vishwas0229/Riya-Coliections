# Riya Collections

Riya Collections is a cosmetics storefront with a Node.js and Express API, a MySQL database and a vanilla HTML, CSS and JavaScript frontend. One Node process serves the storefront and `/api`.

**Cash on Delivery (COD) is the only active payment method.** Customers pay at delivery. The server calculates prices from the catalog, reserves stock and creates one pending payment per order. Admins record collection after delivery. Cancelling an eligible order restores stock. There is no online checkout, SDK or gateway endpoint.

## Project structure

| Directory | Contents |
| --- | --- |
| [frontend](frontend/) | Storefront entry page, customer and admin pages, CSS and browser JavaScript |
| [backend/src](backend/src/) | Express entry point, database connection, shared paths and HTTP helpers |
| [backend/src/routes](backend/src/routes/) | Authentication, catalog, customer and order APIs |
| [backend/src/services](backend/src/services/) | SMTP delivery, cart validation and price calculations |
| [backend/database/migrations](backend/database/migrations/) | Versioned MySQL schema changes |
| [backend/scripts](backend/scripts/) | Migration, demo catalog, thumbnails and SMTP verification commands |
| [resources/images](resources/images/) | Product and category images, store logo, banners and generated previews |
| `resources/uploads/` | Admin uploads, created on first upload and excluded from Git |
| [tests](tests/) | Unit, link, browser, API and SMTP checks |
| [docs](docs/) | Deployment, upgrades and rollback |

Run npm commands from the project root, which contains `package.json`, the lockfile and `.env.example`. Keep your private `.env` there too. Express serves the files in `frontend/` at `/`, images at `/assets/` and uploaded files at `/uploads/`. Existing image URLs in MySQL stay valid.

## Run locally

Use Node.js 24, npm and MySQL 8. Create an empty database named `riya_collections` using utf8mb4 and a dedicated MySQL user with permissions on that database. For an existing installation, follow the [upgrade guide](docs/deployment.md) first.

```sh
npm ci
cp -n .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

In PowerShell use `Copy-Item .env.example .env` if `.env` does not exist. Set `JWT_SECRET` to the generated value in your private `.env`. Fill in `DB_USER`, `DB_PASSWORD` and any host or database overrides. Configure email as described below.

```sh
npm run migrate
npm start
```

Open [the store](http://127.0.0.1:8000/) and check [API health](http://127.0.0.1:8000/api/health). Use `npm run dev` to restart automatically during development. On an empty development catalog, optionally run `npm run seed:demo` for 44 sample products and WebP previews. Use `npm run thumbnails` to rebuild previews without adding products.

Register a customer using the storefront. For a fresh installation, verify the owner account yourself, then grant its exact user ID the `admin` role in MySQL. Existing admin accounts retain their roles. Sign in at [/admin](http://127.0.0.1:8000/admin).

## SMTP email

| Setting | Value |
| --- | --- |
| `APP_URL` | Store origin used in email links, including https in production |
| `SMTP_HOST` | Provider's outgoing mail host |
| `SMTP_PORT` and `SMTP_SECURE` | `587` and `false` for required STARTTLS, or `465` and `true` for implicit TLS |
| `SMTP_USER` and `SMTP_PASS` | Provider login and SMTP password or app password |
| `SMTP_FROM` | Authorized sender address |
| `STORE_NOTIFY_EMAIL` | Optional store inbox receiving separate order notifications |

Use `npm run smtp:verify` to check the connection and login without sending mail. Restart Node after editing the environment.

Customers receive order confirmation, status changes, cancellations and COD receipts. The order and email queue entries commit together. The worker retries failed deliveries up to eight total attempts. Development without `SMTP_HOST` leaves messages queued. Use a separate development database and test inbox to avoid sending test orders later. Password reset emails go directly to the customer, require SMTP and contain a single-use link valid for 30 minutes.

## Tests

- `npm test` runs pricing, cart validation and bcrypt compatibility checks without MySQL.
- The [integration workflow](.github/workflows/store.yml) installs from the lockfile and runs link, MySQL, API, local SMTP and Chrome checks. It also seeds and restores the demo database. `npm run test:store` is for an isolated Linux test environment with a disposable `riya_ci` database. See the workflow for exact environment settings.

The [deployment guide](docs/deployment.md) covers backups, migration, deployment and rollback.
