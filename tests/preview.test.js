import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { startQuickTunnel } from '../backend/src/preview.js';

function fixture(timeoutMs) {
  const child = Object.assign(new EventEmitter(), {
    pid: 123, exitCode: null, stderr: new PassThrough(), stdout: new PassThrough(),
    kills: 0, kill() { this.kills++; },
  });
  const urls = [], failures = [];
  const stop = startQuickTunnel(8000, {
    timeoutMs,
    launch(program, args, options) {
      assert.equal(program, 'cloudflared');
      assert.deepEqual(args, ['tunnel', '--url', 'http://127.0.0.1:8000']);
      assert.equal(Object.keys(options.env).some(k => /^(DB_|SMTP_|JWT_|TWILIO_|MYSQL_)/i.test(k)), false);
      return child;
    },
    onReady: url => urls.push(url),
    onFailure(message) {
      failures.push(message);
      child.emit('failure', message);
    },
  });
  return { child, urls, failures, stop };
}

test('accept a complete tunnel URL once, including split Windows log lines', t => {
  const { child, urls, stop, failures } = fixture();
  t.after(stop);
  for (const invalid of [
    'http://insecure.trycloudflare.com', 'https://api.trycloudflare.com/tunnel',
    'https://api.trycloudflare.com', 'https://x.trycloudflare.com.example.org',
    'https://x.trycloudflare.com@evil.example', 'https://sub.x.trycloudflare.com',
  ]) child.stderr.write(invalid + '\n');
  child.stderr.write('INF |  https://spring-pre');
  assert.deepEqual(urls, []);
  child.stderr.write('view.trycloudflare.com  |\r\n');
  child.stdout.write('https://another.trycloudflare.com\n');
  assert.deepEqual(urls, ['https://spring-preview.trycloudflare.com']);
  stop();
  stop();
  child.emit('exit', null, 'SIGTERM');
  assert.equal(child.kills, 1);
  assert.deepEqual(failures, []);
});

test('unexpected tunnel exit ends preview after startup', () => {
  const { child, urls, failures } = fixture();
  child.stdout.write('https://store-preview.trycloudflare.com\n');
  assert.equal(urls.length, 1);
  child.exitCode = 1;
  child.emit('exit', 1);
  assert.match(failures[0], /exited/);
  assert.equal(child.kills, 0);
});

test('missing cloudflared gives the Windows installation command', () => {
  const { child, failures } = fixture();
  child.pid = undefined;
  child.emit('error', { code: 'ENOENT' });
  assert.match(failures[0], /winget install/);
  assert.equal(child.kills, 0);
});

test('timeout stops the child and ignores late URLs', async () => {
  const { child, urls } = fixture(15);
  const [message] = await once(child, 'failure');
  assert.match(message, /timed out/);
  child.stdout.write('https://late-example.trycloudflare.com\n');
  assert.equal(child.kills, 1);
  assert.deepEqual(urls, []);
});
