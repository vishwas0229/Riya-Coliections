#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${APP_ENV:-} == testing && ${DB_NAME:-} == riya_ci && ${DB_HOST:-} == 127.0.0.1 ]] || exit 1
export JWT_SECRET="${JWT_SECRET:-$(openssl rand -hex 32)}"
export SMTP_HOST=127.0.0.1 SMTP_PORT=2526 SMTP_SECURE=false SMTP_FROM=shop@example.test
export PORT=8010 HOST=127.0.0.1 APP_URL=http://127.0.0.1:8010
export STORE_NOTIFY_EMAIL=orders@example.test
export STORE_TEST_PASSWORD="Test!1$(openssl rand -hex 14)"
export MAIL_CAPTURE=$(mktemp)
export SMS_PROVIDER=mock SMS_CAPTURE=$(mktemp)
# Exercise full caching_sha2_password authentication before this disposable user
# has a cached login. Only run against the workflow's local MySQL service.
if [[ ${GITHUB_ACTIONS:-} == true && ${DB_USER:-} == root ]]; then
  (
    certs=$(mktemp -d)
    account="store_check_$(openssl rand -hex 6)"
    password="Test!1$(openssl rand -hex 16)"
    sudo -n cat /var/lib/mysql/public_key.pem > "$certs/public_key.pem"
    sudo -n cat /var/lib/mysql/ca.pem > "$certs/ca.pem"
    mysql --protocol=socket -uroot -e "CREATE USER '$account'@'127.0.0.1' IDENTIFIED WITH caching_sha2_password BY '$password'"
    cleanup_auth_test() {
      rm -f "$certs/public_key.pem" "$certs/ca.pem"
      rmdir "$certs"
      mysql --protocol=socket -uroot -e "DROP USER '$account'@'127.0.0.1'"
    }
    trap cleanup_auth_test EXIT
    mysql --protocol=socket -uroot -e "GRANT SELECT ON riya_ci.* TO '$account'@'127.0.0.1'"
    export DB_USER="$account" DB_PASSWORD="$password"
    DB_SSL=false DB_SERVER_PUBLIC_KEY_PATH="$certs/public_key.pem" npm run db:verify
    DB_SSL=true DB_SSL_CA_PATH="$certs/ca.pem" npm run db:verify
  )
fi
node backend/scripts/migrate.js
node backend/scripts/migrate.js
npm run thumbnails
# Verify upgrades can still serve product files created by the previous layout.
mkdir -p public/uploads
legacy=$(mktemp public/uploads/legacy-XXXXXXXX.jpg)
stub=$(mktemp -d)
cp resources/images/hero-img-optimized.jpg "$legacy"
node tests/smtp.mjs &
smtp=$!
node backend/src/index.js &
server=$!
cleanup() {
  kill "$server" "$smtp" 2>/dev/null || true
  rm -f "$SMS_CAPTURE" "$MAIL_CAPTURE" "$legacy" "$stub/cloudflared"
  rmdir "$stub"
}
trap cleanup EXIT
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$APP_URL/api/health" >/dev/null
curl -fsS "$APP_URL/uploads/${legacy##*/}" | cmp - "$legacy"
echo 'Legacy upload URL preserved'
npm run smtp:verify
node tests/store.mjs
if [[ ${RUN_BROWSER:-} == 1 ]]; then node tests/browser.cjs; fi

# Test preview mail on the same disposable store. Only the fake CLI is on PATH.
kill "$server"
wait "$server"
cat > "$stub/cloudflared" <<'SH'
#!/bin/sh
test "$*" = "tunnel --url http://127.0.0.1:8010" || exit 1
test -z "$DB_PASSWORD$JWT_SECRET$MYSQL_PWD" || exit 1
echo 'INF |  https://demo-shop.trycloudflare.com  |' >&2
exec /bin/sleep 60
SH
chmod 700 "$stub/cloudflared"
node_bin=$(command -v node)
PATH="$stub" "$node_bin" backend/src/index.js --cloudflare &
server=$!
curl -fsS --retry 8 --retry-connrefused --retry-delay 1 "$APP_URL/api/health" >/dev/null
curl -fsS -H 'Host: fake.example.test' -H 'X-Forwarded-Host: fake.example.test' \
  --json "{\"email\":\"preview@example.test\",\"phone\":\"9123456789\",\"first_name\":\"Demo\",\"password\":\"$STORE_TEST_PASSWORD\"}" \
  "$APP_URL/api/auth/register" >/dev/null
curl -fsS --json '{"email":"preview@example.test"}' "$APP_URL/api/auth/forgot-password" >/dev/null
for attempt in {1..50}; do
  if grep -qF 'https://demo-shop.trycloudflare.com/pages/forgot-password.html#reset=' "$MAIL_CAPTURE"; then break; fi
  sleep 0.1
done
grep -qF 'https://demo-shop.trycloudflare.com/pages/verify-email.html#verify=' "$MAIL_CAPTURE"
grep -qF 'https://demo-shop.trycloudflare.com/pages/forgot-password.html#reset=' "$MAIL_CAPTURE"
echo 'Preview verification and reset links use the simulated Cloudflare URL'
