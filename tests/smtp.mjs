import { SMTPServer } from 'smtp-server';
import { appendFileSync } from 'node:fs';
if (process.env.APP_ENV !== 'testing') throw Error('Test environment required');
let rejectFirst = true;
const server = new SMTPServer({
  disabledCommands: ['AUTH', 'STARTTLS'],
  authOptional: true,
  logger: false,
  onData(stream, session, done) {
    let raw = '';
    stream.on('data', (chunk) => {
      raw += chunk.toString();
    });
    stream.on('end', () => {
      const body = raw
        .split('\r\n\r\n')
        .slice(1)
        .join('\r\n\r\n')
        .replace(/=\r\n/g, '')
        .replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      const to = session.envelope.rcptTo[0].address;
      if (rejectFirst && to === 'buyer@example.com' && body.includes('is confirmed.')) {
        rejectFirst = false;
        return done(Object.assign(new Error('Temporary SMTP failure'), { responseCode: 451 }));
      }
      const replyTo = raw.match(/^Reply-To:\s*(.+)$/im)?.[1].trim();
      appendFileSync(process.env.MAIL_CAPTURE, JSON.stringify({ to, body, replyTo }) + '\n', { mode: 0o600 });
      done();
    });
  },
});
server.listen(Number(process.env.SMTP_PORT), '127.0.0.1');
