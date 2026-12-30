#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${APP_ENV:-} == testing && ${DB_NAME:-} == riya_ci ]] || { echo "Use the disposable riya_ci database"; exit 1; }
php app/config/database/migrate.php migrate
php app/config/database/migrate.php migrate
php -r 'require "app/config/database.php";
$db=Database::getInstance();
foreach (["users","orders","order_items","order_status_history","addresses","products","cart_items","payments"] as $table) {
    $db->fetchColumn("SELECT count(*) FROM $table");
}
echo "Schema ready\n";'
php -S 127.0.0.1:8010 -t public public/index.php > /tmp/store-server.log 2>&1 &
pid=$!
trap 'kill "$pid" || true' EXIT
sleep 1
export STORE_TEST_PASSWORD="Test!1$(openssl rand -hex 14)"
if ! node tests/store.mjs; then
  grep -E 'Fatal error|Warning:|Uncaught|Deprecated:' /tmp/store-server.log | cut -c1-260 | tail -15 || true
  exit 1
fi
if [[ ${RUN_BROWSER:-} == 1 ]]; then
    node tests/browser.cjs
fi
php tests/payment-flow.php
