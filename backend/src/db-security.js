import { createPublicKey, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { paths } from './paths.js';

// Resolve relative paths beside .env even when a CLI is launched from another directory.
function readPublicFile(env, name) {
  let pem;
  try {
    pem = readFileSync(resolve(dirname(paths.env), env[name]), 'utf8').trim();
  } catch (error) {
    throw new Error(`Cannot read ${name} (${error.code}). Check the file path and permissions.`);
  }
  if (/-----BEGIN [^-]*PRIVATE KEY-----/.test(pem)) {
    throw new Error(`${name} must never point to a private key.`);
  }
  return pem;
}

export function databaseSecurity(env) {
  const tls = env.DB_SSL === 'true';
  if (env.DB_SSL_CA_PATH && !tls) throw new Error('Set DB_SSL=true to use DB_SSL_CA_PATH.');
  if (tls) {
    if (env.DB_SERVER_PUBLIC_KEY_PATH) {
      throw new Error('Remove DB_SERVER_PUBLIC_KEY_PATH when using DB_SSL=true.');
    }
    const ssl = { rejectUnauthorized: true };
    if (env.DB_SSL_CA_PATH) {
      ssl.ca = readPublicFile(env, 'DB_SSL_CA_PATH');
      try {
        new X509Certificate(ssl.ca);
      } catch {
        throw new Error('DB_SSL_CA_PATH must point to a trusted CA certificate (ca.pem).');
      }
    }
    return { ssl };
  }

  // For a local non-TLS connection, mysql2 can use a trusted copy of MySQL's
  // public key on the first login after restart. Never fetch a key from the wire.
  if (!env.DB_SERVER_PUBLIC_KEY_PATH) return {};
  const serverPublicKey = readPublicFile(env, 'DB_SERVER_PUBLIC_KEY_PATH');
  try {
    if (!/^-----BEGIN (RSA )?PUBLIC KEY-----/.test(serverPublicKey) ||
        createPublicKey(serverPublicKey).asymmetricKeyType !== 'rsa') throw new Error();
  } catch {
    throw new Error('DB_SERVER_PUBLIC_KEY_PATH must point to the MySQL RSA public key (public_key.pem).');
  }
  return { serverPublicKey };
}
