import test from 'node:test';
import assert from 'node:assert/strict';

// No database connection or provider requests in these tests.
Object.assign(process.env, {
  APP_ENV: 'testing', DB_NAME: 'unused', DB_USER: 'unused', SMTP_HOST: '127.0.0.1',
  SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32),
  TWILIO_AUTH_TOKEN: 'test-only', TWILIO_FROM: '+15005550006',
});
const { mobile, sendSms } = await import('../backend/src/services/sms.js');

test('India shipping mobile formats and invalid destinations', () => {
  for (const input of ['9876543210','+91 98765-43210','919876543210','09876543210'])
    assert.equal(mobile(input), '+919876543210');
  for (const input of [null,'','1234567890','98765','+1 9876543210','9876543210x'])
    assert.equal(mobile(input), null);
});
test('Twilio request uses the selected recipient and stores provider acceptance', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.twilio.com');
    assert.equal(options.method, 'POST');
    assert.equal(options.body.get('To'), '+919876543210');
    assert.equal(options.body.get('From'), process.env.TWILIO_FROM);
    assert.equal(options.body.get('Body'), 'Test order');
    assert.ok(options.headers.Authorization.startsWith('Basic '));
    return Response.json({sid:'test-id',status:'queued'}, {status:201});
  });
  assert.equal(await sendSms('+919876543210','Test order'), 'test-id');
});
test('provider rejection is retriable and excludes provider content from errors', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({message:'private'}, {status:429}));
  await assert.rejects(sendSms('+919876543210','Test order'), {code:'SMS_429',message:'SMS rejected'});
});
