import { readdir, readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { join } from 'node:path';
import { settings } from '../src/db.js';
import { paths } from '../src/paths.js';

// Only this CLI connection can execute multi-statement SQL from versioned files.
const db = await mysql.createConnection({ ...settings, multipleStatements: true });
try {
  const [[{ locked }]] = await db.query("SELECT GET_LOCK(CONCAT('riya:',LEFT(DATABASE(),50)),15) locked");
  if (!locked) throw new Error('Another migration is running');
  for (const [table, expected] of Object.entries({
    users: ['password_hash', 'first_name', 'role'],
    orders: ['checkout_key', 'shipping_address_id', 'expected_delivery_date', 'payment_status'],
    addresses: ['user_id', 'address_line1', 'postal_code'],
    products: ['price', 'stock_quantity', 'is_active', 'is_featured'],
    payments: ['confirmed_at', 'payment_method', 'order_id'],
    order_items: ['unit_price', 'total_price'],
  })) {
    const [cols] = await db.execute(
      'SELECT COLUMN_NAME FROM information_schema.columns WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?',
      [table],
    );
    if (cols.length && expected.some((c) => !cols.some((row) => row.COLUMN_NAME === c)))
      throw new Error('Incompatible legacy schema in ' + table + '. Map a backup before upgrading.');
  }
  await db.query(
    'CREATE TABLE IF NOT EXISTS store_migrations(name VARCHAR(200) PRIMARY KEY,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)',
  );
  for (const name of (await readdir(paths.migrations)).filter((f) => f.endsWith('.sql')).sort()) {
    const [rows] = await db.execute('SELECT name FROM store_migrations WHERE name=?', [name]);
    if (rows.length) continue;
    const [existing] =
      name === '006_address_book.sql' ? await db.query("SHOW COLUMNS FROM addresses LIKE 'is_saved'") : [[]];
    if (!existing.length) await db.query(await readFile(join(paths.migrations, name), 'utf8'));
    await db.execute('INSERT INTO store_migrations(name) VALUES (?)', [name]);
    console.log('Installed', name);
  }
} finally {
  await db.end();
}
