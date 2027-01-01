# e-Com

e-Com is a cosmetics storefront with a Node.js and Express API, a MySQL database and a vanilla HTML, CSS and JavaScript frontend. One Node process serves the storefront and `/api`.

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

## Preview e-Com with a Cloudflare Quick Tunnel

Use a development database and test credentials. This temporarily exposes the store, including its login and admin endpoints, to the internet. The usual permissions still apply. Orders, mail and SMS use your configured services. Use `SMS_PROVIDER=mock` to test without sending texts.

On Windows, check `cloudflared --version`. If missing, run `winget install -e --id Cloudflare.cloudflared` and open a new CMD. Stop any existing e-Com server and ngrok tunnel for this store. Leave other projects running. From the project root after the local setup above, run

```cmd
npm run db:verify && npm run preview
```

The command starts the store on `127.0.0.1` using `PORT` (default 8000) and launches its own tunnel. Wait for **e-Com preview** and open the printed HTTPS link. To check the connection, append `/api/health` to that link. Keep the terminal open. Press Ctrl+C to stop both processes.

The preview uses the tunnel URL as `APP_URL` for this session only, including new verification, password reset and order emails. Your `.env` and normal `npm start` settings stay unchanged. After a restart, use the new URL and request fresh emails. A [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) is temporary. For production, use a stable HTTPS hostname and `npm start`.

## MySQL authentication on Windows

If `npm start` or `npm run migrate` reports `PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`, configure a trusted file. A successful client login can temporarily warm the MySQL authentication cache. Restarting MySQL clears it.

For MySQL running on the **same Windows PC**, check your local instance with the host, port, user and database from your existing `.env`. Enter the database user's password at the prompt.

```cmd
mysql --protocol=TCP -h 127.0.0.1 -P 3306 -u riya -p --ssl-mode=REQUIRED -D riya_collections -e "SELECT @@datadir AS folder, @@ssl_ca AS ca_file, @@caching_sha2_password_public_key_path AS public_key"
```

**Preferred setup with TLS.** Use the CA certificate from your own trusted MySQL installation. Relative MySQL filenames refer to the data directory shown above. Replace the example path with your actual path and edit the existing entries in the project root `.env`.

```dotenv
DB_SSL=true
DB_SSL_CA_PATH="C:/ProgramData/MySQL/MySQL Server 26.10/Data/ca.pem"
DB_SERVER_PUBLIC_KEY_PATH=
```

If your normal account cannot read the data directory, copy only the public CA certificate to a readable location outside the web root and set the path to that copy. Keep the data directory permissions unchanged. For a hosted database, use the CA supplied by your provider or leave the CA path blank if the issuer is already trusted by Node.

**Local alternative without TLS.** If TLS is unavailable, set `DB_SSL=false`, leave `DB_SSL_CA_PATH` empty and set `DB_SERVER_PUBLIC_KEY_PATH` to the trusted local MySQL `public_key.pem`. This protects password exchange only. SQL traffic remains unencrypted. Never copy private keys or enable automatic public key retrieval.

Both file paths can be absolute or relative to the project root. Keep PEM files outside `frontend/` and `resources/`. Run `npm run db:verify` to test the connection without changing data, then `npm start`. The app and migrations share the same settings.

## Upgrading the Node store on Windows

Back up the existing database and uploads. Keep your current private `.env`. After updating the source, stop Node and run these commands from the project root.

```cmd
npm ci
npm run migrate
npm start
```

Migrations 008 through 010 add notification channels, SMS preferences, tracking numbers, store preferences, reviews and product details. Existing orders do not opt into SMS. Do not reset the database or run the demo seed on a live store.

## Accounts and orders

- First name is required. Last name is optional for signup, profile, saved addresses and checkout.
- With SMTP configured, new users receive a verification link. Click **Verify email** within 30 minutes. A new link invalidates the previous one. Existing users can request a link in **My Profile**, or **Settings** for an admin. Allow 60 seconds between requests.
- Unverified accounts can browse, sign in and manage previous orders. Checkout requires verification when SMTP is configured. Local development without SMTP skips the checkout check and leaves accounts unverified. Production requires SMTP and an HTTPS `APP_URL`.
- Customers can cancel their own unpaid COD orders in **My Profile → Order History**. Admins use **Orders → Cancel order**. Pending, confirmed and processing orders qualify. Shipping closes cancellation. Successful cancellation releases stock once. Admins can include a tracking number when shipping.
- The account overview lists recent updates. Customers can review each delivered product once. Admins can edit their profile, change their password, moderate reviews, update stock, set the low stock alert threshold, view order analytics and manage customer access. Deactivation revokes active sessions.

## Order SMS

SMS is optional per order. Choose one mode in your private `.env` and restart Node.

| Setting | Behavior |
| --- | --- |
| `SMS_PROVIDER=off` | Default. Hides the checkbox and pauses SMS jobs. |
| `SMS_PROVIDER=mock` | Local preview in the Node console with a masked phone number. Never sends to a phone. Blocked in production. |
| `SMS_PROVIDER=twilio` | Live [Twilio messages](https://www.twilio.com/docs/messaging/api/message-resource). Configure SMTP, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` with a sender enabled for your destination. Check provider requirements and costs first. |

At checkout, select **Send order updates by SMS** on the review step. Use an Indian shipping mobile number (ten digits or +91). The store limits subscriptions to five orders per number per day. Confirmation, processing, shipping, delivery and cancellation create separate jobs. SMS excludes payment receipts. Preview subscriptions stay isolated from live delivery. Use a separate test database.

**Admin → Settings** reports the email and SMS queue. The worker attempts delivery up to eight times. Submitted means the provider accepted the message or a mock preview was recorded. Handset delivery is not tracked. Check provider logs before retrying an uncertain delivery to avoid duplicates. Never commit credentials.

## SMTP email

| Setting | Value |
| --- | --- |
| `APP_URL` | Store origin used in email links, including https in production |
| `SMTP_HOST` | Provider's outgoing mail host |
| `SMTP_PORT` and `SMTP_SECURE` | `587` and `false` for required STARTTLS, or `465` and `true` for implicit TLS |
| `SMTP_USER` and `SMTP_PASS` | Provider login and SMTP password or app password |
| `SMTP_FROM` | Authorized sender address |
| `STORE_NOTIFY_EMAIL` | Optional store inbox receiving separate order notifications |
| `SUPPORT_EMAIL` | Optional Contact Us mailbox. Defaults to `STORE_NOTIFY_EMAIL`, then `SMTP_FROM`. |

Visitors can send a customer service request at [/contact](http://127.0.0.1:8000/contact) without signing in. The server sends one plain-text message through SMTP and sets Reply-To to the visitor's address. This address is self-reported. Confirm account ownership before sharing order information. The form allows five requests per IP in 15 minutes. Messages go to the inbox and are not saved in the store database.

Use `npm run smtp:verify` to check the connection and login without sending mail. Restart Node after editing the environment.

Customers receive order confirmation, status changes, cancellations and COD receipts. The order and email queue entries commit together. The worker retries failed deliveries up to eight total attempts. Development without `SMTP_HOST` leaves messages queued. Use a separate development database and test inbox to avoid sending test orders later. Password reset emails go directly to the customer, require SMTP and contain a single-use link valid for 30 minutes.

## Tests

- `npm test` runs pricing, cart validation, SMS formatting, simulated provider and bcrypt compatibility checks without MySQL.
- The [integration workflow](.github/workflows/store.yml) installs from the lockfile and runs link, MySQL, API, local SMTP and Chrome checks. It also seeds and restores the demo database. `npm run test:store` is for an isolated Linux test environment with a disposable `riya_ci` database. See the workflow for exact environment settings.

The [deployment guide](docs/deployment.md) covers backups, migration, deployment and rollback.

## Store management

Run `npm run migrate` before restarting Node after upgrading. Migration 011 keeps existing accounts and product photos. Existing environment variables, database names and local sign-in keys still work.

- Open **Admin → System Settings** to change branding, homepage copy and imagery, announcements, the public helpline, private support and order inboxes, delivery charges, free shipping, tax and registration, checkout or review availability. Use **Save website settings** for text and rates. Image uploads and category edits have separate save buttons. Refresh open store tabs to see changes. Keep SMTP, SMS, database and signing credentials in the server environment.
- Customers need a valid Indian mobile number. Customers with older profiles can sign in and add a number in **My Profile**. Use **Change email** with the current password, then confirm from the new mailbox within 30 minutes. The old sign-in remains active until confirmation. Sign in again after the change.
- Under **Products**, add up to ten JPG, PNG or WebP images per product (5 MB each). Add captions for views such as ingredients, size or directions. The first image is the cover. Use the star or arrows to rearrange, then save. The editor saves product details and photo references together. Removing a photo detaches it from the listing without deleting shared or previously uploaded files from disk.
