import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { rootCertificates } from 'node:tls';
import { paths } from '../backend/src/paths.js';
import { databaseSecurity } from '../backend/src/db-security.js';

function fixture(t, data) {
  const folder = mkdtempSync(join(tmpdir(), 'mysql test '));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'test.pem');
  writeFileSync(file, data);
  return file;
}

test('default never enables unauthenticated public key retrieval', () => {
  assert.deepEqual(databaseSecurity({}), {});
  assert.deepEqual(databaseSecurity({ DB_SSL: 'false', DB_SERVER_PUBLIC_KEY_PATH: '' }), {});
  assert.deepEqual(databaseSecurity({ DB_SSL: 'true' }), { ssl: { rejectUnauthorized: true } });
});

test('a private CA requires TLS and keeps certificate verification on', t => {
  const file = fixture(t, rootCertificates[0]);
  const options = { DB_SSL: 'true', DB_SSL_CA_PATH: file };
  assert.deepEqual(databaseSecurity(options), { ssl: { rejectUnauthorized: true, ca: rootCertificates[0].trim() } });
  assert.throws(() => databaseSecurity({ DB_SSL_CA_PATH: file }), /DB_SSL=true/);
  assert.throws(() => databaseSecurity({ ...options, DB_SERVER_PUBLIC_KEY_PATH: file }), /Remove DB_SERVER/);
});

test('a trusted MySQL public key can use a path relative to the project root', t => {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  const path = relative(dirname(paths.env), fixture(t, pem));
  assert.deepEqual(databaseSecurity({ DB_SERVER_PUBLIC_KEY_PATH: path }), { serverPublicKey: pem.trim() });
});

test('missing, malformed and private files fail closed without printing file contents', t => {
  const bad = fixture(t, 'invalid-key-content');
  const secret = fixture(t, '-----BEGIN RSA PRIVATE KEY-----\nprivate-content');
  for (const name of ['DB_SSL_CA_PATH', 'DB_SERVER_PUBLIC_KEY_PATH']) {
    const load = path => databaseSecurity({ DB_SSL: String(name === 'DB_SSL_CA_PATH'), [name]: path });
    assert.throws(() => load(bad + '.missing'), /Cannot read/);
    assert.throws(() => load(bad), e => e.message.includes(name) && !e.message.includes('invalid-key-content'));
    assert.throws(() => load(secret), e => /private key/.test(e.message) && !e.message.includes('private-content'));
  }
});
