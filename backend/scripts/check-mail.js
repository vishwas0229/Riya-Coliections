import { transport } from '../src/services/mail.js';
if (!transport) throw new Error('Configure SMTP_HOST first');
await transport.verify();
console.log('SMTP connection verified. No message sent.');
