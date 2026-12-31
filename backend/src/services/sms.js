import { appendFile } from 'node:fs/promises';
import { env, required } from '../db.js';

export const provider = env.SMS_PROVIDER || 'off';
export const smsEnabled = provider !== 'off';
if (!['off', 'mock', 'twilio'].includes(provider) || (provider === 'mock' && env.APP_ENV === 'production'))
  throw new Error('Use SMS_PROVIDER=off or twilio in production. Mock is for local testing only.');
if (provider === 'twilio') {
  required('SMTP_HOST');
  if (!/^AC[a-f0-9]{32}$/i.test(required('TWILIO_ACCOUNT_SID'))) throw new Error('Invalid TWILIO_ACCOUNT_SID');
  required('TWILIO_AUTH_TOKEN');
  required('TWILIO_FROM');
}

export function mobile(value) {
  const digits = String(value || '').replace(/[\s()-]/g, '');
  const match = digits.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return match ? '+91' + match[1] : null;
}

export async function sendSms(to, body) {
  if (provider === 'mock') {
    if (env.APP_ENV === 'testing' && env.SMS_CAPTURE)
      await appendFile(env.SMS_CAPTURE, JSON.stringify({ to, body }) + '\n', { mode: 0o600 });
    else console.info('SMS preview ••••' + to.slice(-4), body);
    return 'mock';
  }
  if (provider !== 'twilio') throw new Error('SMS disabled');
  const sid = env.TWILIO_ACCOUNT_SID;
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + env.TWILIO_AUTH_TOKEN).toString('base64') },
    body: new URLSearchParams({ From: env.TWILIO_FROM, To: to, Body: body }),
    signal: AbortSignal.timeout(12000),
  });
  const message = await response.json();
  if (!response.ok || !message.sid || ['failed', 'undelivered'].includes(message.status))
    throw Object.assign(new Error('SMS rejected'), { code: 'SMS_' + response.status });
  return message.sid;
}
