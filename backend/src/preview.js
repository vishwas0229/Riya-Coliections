import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// Only take a complete HTTPS origin from cloudflared, never from request headers.
const quickUrl = /(?:^|[\s|])(https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com)(?=$|[\s|])/i;
const systemKey = /^(path|pathext|systemroot|windir|comspec|home|userprofile|appdata|localappdata|tmp|temp|tmpdir|https?_proxy|no_proxy|ssl_cert_file|ssl_cert_dir)$/i;

export function startQuickTunnel(port, { onReady, onFailure, launch = spawn, timeoutMs = 60000 }) {
  // Do not pass database, session, SMTP or SMS credentials to the subprocess.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => systemKey.test(key)));
  const child = launch('cloudflared', ['tunnel', '--url', 'http://127.0.0.1:' + port], {
    env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stopped = false;
  let ready = false;
  const timer = setTimeout(() => fail('Cloudflare URL timed out. Check your network and cloudflared configuration.'), timeoutMs);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    if (child.pid && child.exitCode === null && !child.signalCode) child.kill();
  }
  function fail(message) {
    if (stopped) return;
    stop();
    onFailure(message);
  }
  child.once('error', (error) => fail(error.code === 'ENOENT'
    ? 'Install cloudflared with winget install -e --id Cloudflare.cloudflared and open a new CMD.'
    : 'Cannot run cloudflared. ' + error.code));
  child.once('exit', (code, signal) => fail('Cloudflare Tunnel exited (' + (signal || code) + ').'));
  for (const input of [child.stderr, child.stdout]) {
    createInterface({ input, crlfDelay: Infinity }).on('line', (line) => {
      if (ready || stopped) return;
      const url = quickUrl.exec(line)?.[1];
      if (!url || url.toLowerCase() === 'https://api.trycloudflare.com') return;
      ready = true;
      clearTimeout(timer);
      onReady(new URL(url).origin);
    });
  }
  return stop;
}
