'use strict';

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function baseLayout({ brandName, contactEmail, heading, preheader, bodyHtml, ctaUrl, ctaLabel }) {
  const safeBrand = escapeHtml(brandName || 'Terra Verde');
  const safeEmail = escapeHtml(contactEmail || 'hello@example.org');

  const ctaBlock = ctaUrl && ctaLabel ? `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;">
      <tr>
        <td style="border-radius:24px;background:#d99a4e;">
          <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:14px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;font-weight:600;color:#20150a;text-decoration:none;border-radius:24px;">${escapeHtml(ctaLabel)}</a>
        </td>
      </tr>
    </table>` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#efe7d8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#12211a;">
<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader || '')}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#efe7d8;">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;background:#faf7f0;border-radius:16px;overflow:hidden;box-shadow:0 10px 30px rgba(10,36,23,.08);">
        <tr>
          <td style="background:#0e2a1c;padding:28px 32px;">
            <span style="color:#faf7f0;font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:700;letter-spacing:-.01em;">${safeBrand}</span>
          </td>
        </tr>
        <tr>
          <td style="padding:32px;">
            <h1 style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;letter-spacing:-.01em;color:#0a2417;font-weight:600;">${escapeHtml(heading)}</h1>
            <div style="font-size:15px;line-height:1.65;color:#3c4f43;">${bodyHtml}</div>
            ${ctaBlock}
          </td>
        </tr>
        <tr>
          <td style="padding:20px 32px;background:#faf7f0;border-top:1px solid rgba(18,33,26,.08);font-size:12px;line-height:1.55;color:#6b7a70;">
            Sent by ${safeBrand} · <a href="mailto:${safeEmail}" style="color:#2f6b4a;text-decoration:none;">${safeEmail}</a>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

function detailRow(label, value) {
  if (!value) return '';
  return `<tr>
    <td style="padding:6px 0;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b7a70;width:120px;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:6px 0;font-size:15px;color:#12211a;vertical-align:top;">${escapeHtml(value)}</td>
  </tr>`;
}

function detailTable(rows) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-top:1px solid rgba(18,33,26,.08);border-bottom:1px solid rgba(18,33,26,.08);margin:20px 0;">
    ${rows}
  </table>`;
}

/* ============================================================
   ADMIN NOTIFICATIONS
   ============================================================ */
function newMessageNotification({ settings, message, baseUrl }) {
  const brand = settings['brand.name'] || 'Terra Verde';
  const adminUrl = baseUrl ? `${baseUrl}/admin/messages/${message.id}` : null;

  const body = `
    <p style="margin:0 0 16px;">A new contact message has arrived through the site.</p>
    ${detailTable(
      detailRow('From', message.name) +
      detailRow('Email', message.email) +
      detailRow('Subject', message.subject)
    )}
    <p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b7a70;">Message</p>
    <p style="margin:0;padding:14px 16px;background:#efe7d8;border-radius:8px;font-size:14px;line-height:1.6;color:#12211a;white-space:pre-wrap;">${escapeHtml(message.message)}</p>
  `;

  return {
    subject: `New contact message — ${message.name}`,
    html: baseLayout({
      brandName: brand,
      contactEmail: settings['contact.email'],
      heading: 'New contact message',
      preheader: `${message.name} · ${message.subject}`,
      bodyHtml: body,
      ctaUrl: adminUrl,
      ctaLabel: 'Open in admin panel'
    })
  };
}

function newVolunteerNotification({ settings, volunteer, baseUrl }) {
  const brand = settings['brand.name'] || 'Terra Verde';
  const adminUrl = baseUrl ? `${baseUrl}/admin/volunteers/${volunteer.id}` : null;
  let skills = [];
  try { skills = volunteer.skills ? JSON.parse(volunteer.skills) : []; } catch (_) {}

  const body = `
    <p style="margin:0 0 16px;">A new volunteer application has arrived.</p>
    ${detailTable(
      detailRow('Name', volunteer.name) +
      detailRow('Email', volunteer.email) +
      detailRow('Phone', volunteer.phone) +
      detailRow('Availability', volunteer.availability) +
      detailRow('Skills', skills.join(', '))
    )}
    ${volunteer.message ? `<p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b7a70;">Note</p><p style="margin:0;padding:14px 16px;background:#efe7d8;border-radius:8px;font-size:14px;line-height:1.6;color:#12211a;white-space:pre-wrap;">${escapeHtml(volunteer.message)}</p>` : ''}
  `;

  return {
    subject: `New volunteer application — ${volunteer.name}`,
    html: baseLayout({
      brandName: brand,
      contactEmail: settings['contact.email'],
      heading: 'New volunteer application',
      preheader: `${volunteer.name} · ${volunteer.availability}`,
      bodyHtml: body,
      ctaUrl: adminUrl,
      ctaLabel: 'Open in admin panel'
    })
  };
}

function newSubscriberNotification({ settings, subscriber }) {
  const brand = settings['brand.name'] || 'Terra Verde';
  const body = `
    <p style="margin:0 0 16px;">A new subscriber has joined the newsletter.</p>
    ${detailTable(detailRow('Email', subscriber.email))}
  `;
  return {
    subject: `New newsletter subscriber — ${subscriber.email}`,
    html: baseLayout({
      brandName: brand,
      contactEmail: settings['contact.email'],
      heading: 'New newsletter subscriber',
      preheader: subscriber.email,
      bodyHtml: body
    })
  };
}

/* ============================================================
   USER CONFIRMATIONS
   ============================================================ */
function messageConfirmation({ settings, message }) {
  const brand = settings['brand.name'] || 'Terra Verde';
  const body = `
    <p style="margin:0 0 16px;">Hi ${escapeHtml(message.name.split(' ')[0] || message.name)},</p>
    <p style="margin:0 0 16px;">Thank you for getting in touch with ${escapeHtml(brand)}. We've received your message and will reply within two working days.</p>
    <p style="margin:0 0 8px;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#6b7a70;">What you sent us</p>
    <p style="margin:0 0 4px;font-size:14px;color:#12211a;"><strong>Subject:</strong> ${escapeHtml(message.subject)}</p>
    <p style="margin:0;padding:14px 16px;background:#efe7d8;border-radius:8px;font-size:14px;line-height:1.6;color:#12211a;white-space:pre-wrap;">${escapeHtml(message.message)}</p>
    <p style="margin:20px 0 0;font-size:13px;color:#6b7a70;">If you didn't submit this message, you can ignore this email.</p>
  `;
  return {
    subject: `We received your message — ${brand}`,
    html: baseLayout({
      brandName: brand,
      contactEmail: settings['contact.email'],
      heading: 'Thank you for your message',
      preheader: `We'll reply within two working days.`,
      bodyHtml: body
    })
  };
}

function volunteerConfirmation({ settings, volunteer }) {
  const brand = settings['brand.name'] || 'Terra Verde';
  const body = `
    <p style="margin:0 0 16px;">Hi ${escapeHtml(volunteer.name.split(' ')[0] || volunteer.name)},</p>
    <p style="margin:0 0 16px;">Thank you for applying to volunteer with ${escapeHtml(brand)}. We've received your application and someone from our team will be in touch within a few days.</p>
    <p style="margin:0 0 16px;">In the meantime, if you'd like to read more about the work you'd be joining, you can visit our projects page.</p>
    <p style="margin:20px 0 0;font-size:13px;color:#6b7a70;">If you have questions before we get back to you, just reply to this email.</p>
  `;
  return {
    subject: `Thanks for applying — ${brand}`,
    html: baseLayout({
      brandName: brand,
      contactEmail: settings['contact.email'],
      heading: 'Thanks for applying',
      preheader: `We'll be in touch within a few days.`,
      bodyHtml: body
    })
  };
}

function subscriberWelcome({ settings, subscriber }) {
  const brand = settings['brand.name'] || 'Terra Verde';
  const body = `
    <p style="margin:0 0 16px;">Thanks for subscribing to the ${escapeHtml(brand)} newsletter.</p>
    <p style="margin:0 0 16px;">You'll hear from us occasionally with updates from the field — new plantings, project milestones, and seasonal stories. We don't share your email with anyone.</p>
    <p style="margin:20px 0 0;font-size:13px;color:#6b7a70;">If you subscribed by mistake, just reply to this email and we'll remove you.</p>
  `;
  return {
    subject: `Welcome to the ${brand} newsletter`,
    html: baseLayout({
      brandName: brand,
      contactEmail: settings['contact.email'],
      heading: 'You\u2019re on the list',
      preheader: `Thanks for subscribing.`,
      bodyHtml: body
    })
  };
}

module.exports = {
  newMessageNotification,
  newVolunteerNotification,
  newSubscriberNotification,
  messageConfirmation,
  volunteerConfirmation,
  subscriberWelcome
};