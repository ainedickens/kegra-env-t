'use strict';

const mailer = require('./mailer');
const templates = require('./email-templates');

function getNotifyEmail(settings) {
  return settings['notifications.email'] || settings['contact.email'] || null;
}

function fire({ settings, to, subject, html, replyTo }) {
  if (!to) {
    console.log('  [notifications] No recipient configured — skipping.');
    return;
  }
  mailer
    .send({ settings, to, subject, html, replyTo })
    .catch(err => console.error('  [notifications] Send failed:', err));
}

/* ============================================================
   PUBLIC EVENT HOOKS
   Called fire-and-forget from form POST handlers.
   ============================================================ */
function onContact({ message, settings, baseUrl }) {
  const adminEmail = getNotifyEmail(settings);
  if (adminEmail) {
    const t = templates.newMessageNotification({ settings, message, baseUrl });
    fire({
      settings,
      to: adminEmail,
      subject: t.subject,
      html: t.html,
      replyTo: message.email
    });
  }
  if (settings['notifications.contactConfirm'] === '1' && message.email) {
    const t = templates.messageConfirmation({ settings, message });
    fire({ settings, to: message.email, subject: t.subject, html: t.html });
  }
}

function onVolunteer({ volunteer, settings, baseUrl }) {
  const adminEmail = getNotifyEmail(settings);
  if (adminEmail) {
    const t = templates.newVolunteerNotification({ settings, volunteer, baseUrl });
    fire({
      settings,
      to: adminEmail,
      subject: t.subject,
      html: t.html,
      replyTo: volunteer.email
    });
  }
  if (settings['notifications.volunteerConfirm'] === '1' && volunteer.email) {
    const t = templates.volunteerConfirmation({ settings, volunteer });
    fire({ settings, to: volunteer.email, subject: t.subject, html: t.html });
  }
}

function onSubscriber({ subscriber, settings }) {
  const adminEmail = getNotifyEmail(settings);
  if (adminEmail) {
    const t = templates.newSubscriberNotification({ settings, subscriber });
    fire({ settings, to: adminEmail, subject: t.subject, html: t.html });
  }
  if (settings['notifications.subscriberWelcome'] === '1' && subscriber.email) {
    const t = templates.subscriberWelcome({ settings, subscriber });
    fire({ settings, to: subscriber.email, subject: t.subject, html: t.html });
  }
}

module.exports = { onContact, onVolunteer, onSubscriber };