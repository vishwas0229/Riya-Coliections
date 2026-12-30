<?php
// The operator creates and selects the DB. Never change global server settings.
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require_once __DIR__ . '/../environment.php';
require_once __DIR__ . '/../database.php';

$action = $argv[2] ?? $argv[1] ?? 'migrate';
if (!in_array($action, ['setup', 'migrate', 'status'], true)) {
    throw new InvalidArgumentException('Expected setup, migrate or status');
}
$db = Database::getInstance()->getConnection();
// Old deployment SQL used incompatible address and order shapes. Refuse to mark
// those tables migrated. An operator can map the old rows in a separate database.
$required = [
    'users' => ['id','role','is_active','first_name','last_name','password_hash'],
    'orders' => ['user_id','checkout_key','shipping_address_id','billing_address_id','expected_delivery_date','payment_status','total_amount'],
    'order_items' => ['order_id','product_id','unit_price','total_price'],
    'payments' => ['order_id','payment_method','razorpay_order_id','confirmed_at','captured_at'],
    'addresses' => ['user_id','first_name','last_name','address_line1','postal_code'],
    'products' => ['name','category_id','stock_quantity','price','is_active','is_featured']
];
$columns = $db->prepare('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?');
foreach ($required as $table=>$names) {
    $columns->execute([$table]);
    $current = $columns->fetchAll(PDO::FETCH_COLUMN);
    if ($current && ($missing = array_diff($names, $current))) {
        throw new RuntimeException("Legacy schema detected. Back up and map $table before migrating. Missing " . implode(', ', $missing));
    }
}
$db->exec('CREATE TABLE IF NOT EXISTS store_migrations (
    name VARCHAR(200) PRIMARY KEY, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB');
$check = $db->prepare('SELECT 1 FROM store_migrations WHERE name = ?');
$record = $db->prepare('INSERT INTO store_migrations(name) VALUES (?)');
$files = glob(dirname(__DIR__, 3) . '/database/migrations/*.sql');
sort($files, SORT_STRING);
foreach ($files as $file) {
    $name = basename($file);
    $check->execute([$name]);
    if ($check->fetchColumn()) {
        echo "Applied $name\n";
        continue;
    }
    if ($action === 'status') {
        echo "Pending $name\n";
        continue;
    }
    // Execute the complete trusted migration to preserve quoted HTML containing semicolons.
    $db->exec(file_get_contents($file));
    $record->execute([$name]);
    echo "Installed $name\n";
}
