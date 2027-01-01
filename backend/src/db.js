import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { paths } from './paths.js';
import { databaseSecurity } from './db-security.js';

dotenv.config({ path: paths.env, quiet: true });
export const env = process.env;
export function required(name) {
  if (!env[name]) throw new Error('Set ' + name + ' in the environment');
  return env[name];
}
export const settings = {
  host: env.DB_HOST || '127.0.0.1',
  port: Number(env.DB_PORT || 3306),
  database: required('DB_NAME'),
  user: required('DB_USER'),
  password: env.DB_PASSWORD || '',
  charset: 'utf8mb4',
  decimalNumbers: true,
  timezone: 'Z',
  dateStrings: true,
  ...databaseSecurity(env),
};
export const pool = mysql.createPool({ ...settings, connectionLimit: 10 });
export const query = async (sql, values = [], db = pool) => (await db.execute(sql, values))[0];
export const one = async (...args) => (await query(...args))[0];
export async function transaction(work) {
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const result = await work(db);
    await db.commit();
    return result;
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}
