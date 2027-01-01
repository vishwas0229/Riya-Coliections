import { pool, settings } from '../src/db.js';

try {
  const db = await pool.getConnection();
  try {
    const [[row]] = await db.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    if (settings.ssl && !row?.Value) throw new Error('TLS not negotiated');
    console.log(row?.Value
      ? 'MySQL connection verified over TLS.'
      : 'MySQL connection verified without TLS. SQL traffic is not encrypted.');
  } finally {
    db.release();
  }
} catch (error) {
  console.error('MySQL verification failed (%s).', error.code || 'connection error');
  if (error.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED') {
    console.error('Configure DB_SSL=true with a trusted CA or set DB_SERVER_PUBLIC_KEY_PATH for local MySQL. See README.md.');
  }
  process.exitCode = 1;
} finally {
  await pool.end();
}
