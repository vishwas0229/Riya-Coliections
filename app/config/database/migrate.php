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
