'use strict';

const nodemailer = require('nodemailer');

let transporter = null;
let mode = 'disabled';               // 'smtp' | 'ethereal' | 'disabled'
let etherealUser = null;
let etherealPass = null;

async function init() {
  const hasSmtp = !!process.env.SMTP_HOST;

  if (hasSmtp) {
    try {
      transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: parseInt(process.env.SMTP_PORT || '587', 10),
        secure: process.env.SMTP_SECURE === 'true',
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
        tls: process.env.NODE_ENV === 'production' ? undefined : { rejectUnauthorized: false }
      });
      await transporter.verify();
      mode = 'smtp';
      console.log(`  \u2709  Email ready via SMTP (${process.env.SMTP_HOST})`);
      return { mode };
    } catch (err) {
      console.error(`  \u2717 SMTP verify failed: ${err.message}`);
      console.log('    Falling back to test mode.');
      transporter = null;
      mode = 'disabled';
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    try {
      const testAccount = await nodemailer.createTestAccount();
      transporter = nodemailer.createTransport({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: { user: testAccount.user, pass: testAccount.pass }
      });
      etherealUser = testAccount.user;
      etherealPass = testAccount.pass;
      mode = 'ethereal';
      console.log('  \u2709  Email running in TEST MODE (Ethereal).');
      console.log('     Every email will be captured here — no real sending:');
      console.log('     \u2192 https://ethereal.email/messages');
      console.log(`     Login: ${testAccount.user} / ${testAccount.pass}`);
      return { mode };
    } catch (err) {
      console.error(`  \u2717 Ethereal setup failed: ${err.message}`);
    }
  }

  mode = 'disabled';
  console.log('  \u26a0  Email notifications DISABLED. Set SMTP_HOST in .env to enable.');
  return { mode };
}

function getStatus() {
  return { mode, etherealUser };
}

async function send({ settings, to, subject, html, text, replyTo }) {
  if (!to) return { ok: false, reason: 'no-recipient' };

  if (mode === 'disabled' || !transporter) {
    console.log(`  [email-disabled] "${subject}" \u2192 ${to}`);
    return { ok: false, reason: 'disabled' };
  }

  const fromName = (settings && settings['notifications.fromName']) || process.env.SMTP_FROM_NAME || 'Terra Verde';
  const fromEmail = (settings && settings['notifications.fromEmail']) || process.env.SMTP_FROM || 'no-reply@terraverde.local';

  try {
    const info = await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to,
      subject,
      html,
      text: text || stripHtml(html),
      replyTo: replyTo || undefined
    });

    let previewUrl = null;
    if (mode === 'ethereal') {
      previewUrl = nodemailer.getTestMessageUrl(info);
      console.log(`  \u2709  Sent: "${subject}" \u2192 ${to}`);
      console.log(`     Preview: ${previewUrl}`);
    } else {
      console.log(`  \u2709  Sent: "${subject}" \u2192 ${to}`);
    }

    return { ok: true, messageId: info.messageId, previewUrl };
  } catch (err) {
    console.error(`  \u2717 Email send failed: ${err.message}`);
    return { ok: false, reason: err.message };
  }
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { init, send, getStatus };