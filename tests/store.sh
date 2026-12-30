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
