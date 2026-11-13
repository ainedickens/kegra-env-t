'use strict';

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const session = require('express-session');
const bcrypt = require('bcryptjs');

const db = require('./db/database');
const content = require('./db/content');
const mailer = require('./lib/mailer');
const notifications = require('./lib/notifications');
const security = require('./lib/security');
const { SQLiteStore } = require('./db/sessions');

const app = express();
const PORT = process.env.PORT || 3000;

if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

/* ============================================================
   ASYNC ERROR HANDLER
   Express 4 doesn't catch rejected promises from async handlers
   automatically — this wrapper passes them to the error middleware.
   ============================================================ */
function asyncHandler(fn) {
  return function (req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(express.json({ limit: '100kb' }));

/* ---------- Session ---------- */
const sessionStore = new SQLiteStore({ ttlMs: 30 * 24 * 60 * 60 * 1000 });
sessionStore.cleanup();
setInterval(function () { sessionStore.cleanup(); }, 60 * 60 * 1000).unref();
setInterval(function () { db.cleanupExpiredResetTokens().catch(() => {}); }, 60 * 60 * 1000).unref();

app.use(session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me-in-production',
  resave: false,
  saveUninitialized: false,
  name: 'tv.sid',
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: null,
  },
}));

/* ============================================================
   HELPERS
   ============================================================ */
function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function requestBaseUrl(req) {
  return req.protocol + '://' + req.get('host');
}
function logAdminAction(req, action, targetType, targetId, metadata) {
  db.recordAudit({
    adminId: req.session && req.session.adminId,
    adminUsername: req.session && req.session.username,
    action,
    targetType: targetType || null,
    targetId: targetId != null ? String(targetId) : null,
    metadata: metadata || null,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  }).catch(function (err) {
    console.error('Audit write failed:', err);
  });
}

/* ============================================================
   CSRF TOKEN — generated for every session
   ============================================================ */
app.use(function (req, res, next) {
  if (req.session && !req.session.csrfToken) {
    req.session.csrfToken = security.generateToken(32);
  }
  res.locals.csrfToken = (req.session && req.session.csrfToken) || '';
  next();
});

/* ============================================================
   GLOBAL LOCALS
   ============================================================ */
app.use(asyncHandler(async function (req, res, next) {
  res.locals.currentYear = new Date().getFullYear();
  res.locals.currentPath = req.path;

  let settings = {};
  try {
    settings = await db.getAllSettings();
  } catch (err) {
    console.error('Settings load failed:', err);
  }
  res.locals.settings = settings;

  const rawTitle = settings['hero.title'] || '';
  const rawEmphasis = settings['hero.emphasis'] || '';
  let formattedHeroTitle = escapeHtml(rawTitle);
  if (rawEmphasis) {
    const safeEmph = escapeHtml(rawEmphasis);
    const idx = formattedHeroTitle.indexOf(safeEmph);
    if (idx !== -1) {
      formattedHeroTitle = formattedHeroTitle.slice(0, idx)
        + '<em>' + safeEmph + '</em>'
        + formattedHeroTitle.slice(idx + safeEmph.length);
    }
  }
  res.locals.formattedHeroTitle = formattedHeroTitle;

  res.locals.admin = (req.session && req.session.adminId) ? {
    id: req.session.adminId,
    username: req.session.username,
    displayName: req.session.displayName || req.session.username,
  } : null;

  res.locals.flash = req.session.flash || null;
  delete req.session.flash;

  res.locals.isActive = function (href) {
    const cleanHref = href === '/' ? '/' : href.replace(/\.html$/, '').replace(/\/$/, '');
    const cleanPath = req.path === '/' ? '/' : req.path.replace(/\.html$/, '').replace(/\/$/, '');
    if (cleanHref === '/') return cleanPath === '/' ? 'is-active' : '';
    return (cleanPath === cleanHref || cleanPath.startsWith(cleanHref + '/')) ? 'is-active' : '';
  };

  next();
}));

/* ============================================================
   NEWSLETTER NOTICE (no-JS fallback)
   ============================================================ */
app.use(function (req, res, next) {
  const n = req.query.newsletter;
  if (n === 'ok') res.locals.newsletterNotice = 'Subscribed. Thank you!';
  else if (n === 'invalid') res.locals.newsletterNotice = 'Please enter a valid email address.';
  else if (n === 'error') res.locals.newsletterNotice = 'Something went wrong. Please try again.';
  else res.locals.newsletterNotice = null;
  next();
});

/* ============================================================
   CSRF VALIDATION — targeted on auth actions
   ============================================================ */
const CSRF_PROTECTED_PREFIXES = ['/admin/login', '/admin/logout', '/admin/forgot-password', '/admin/reset-password'];
app.use(function (req, res, next) {
  if (req.method !== 'POST') return next();
  const needsCsrf = CSRF_PROTECTED_PREFIXES.some(p => req.path === p || req.path.startsWith(p + '/'));
  if (!needsCsrf) return next();
  if (!security.validateCsrf(req)) {
    console.warn('CSRF validation failed:', req.method, req.originalUrl, 'from', req.ip);
    return res.status(403).send('Your session has expired. Please go back, reload the page, and try again.');
  }
  next();
});

/* ============================================================
   ADMIN SECTION DETECTION + AUTH GATE
   ============================================================ */
app.use('/admin', asyncHandler(async function (req, res, next) {
  const isAuthPath =
    req.path === '/login' ||
    req.path === '/forgot-password' ||
    req.path === '/reset-password' ||
    req.path.startsWith('/reset-password/');

  if (!isAuthPath && (!req.session || !req.session.adminId)) {
    return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
  }

  if (req.session && req.session.adminId) {
    let section = 'dashboard';
    if (req.path.startsWith('/content/')) {
      const m = req.path.match(/^\/content\/([^/]+)/);
      section = m ? 'content-' + m[1] : 'content';
    } else if (req.path.startsWith('/messages')) section = 'messages';
    else if (req.path.startsWith('/volunteers')) section = 'volunteers';
    else if (req.path.startsWith('/subscribers')) section = 'subscribers';
    else if (req.path.startsWith('/settings')) section = 'settings';
    else if (req.path.startsWith('/audit-log')) section = 'audit-log';
    else if (req.path.startsWith('/admins')) section = 'admins';
    res.locals.adminSection = section;

    try {
      res.locals.unreadMessages = await db.countUnreadMessages();
      res.locals.newVolunteers = await db.countNewVolunteers();
    } catch (err) {
      res.locals.unreadMessages = 0;
      res.locals.newVolunteers = 0;
    }
    res.locals.emailStatus = mailer.getStatus();
  } else {
    res.locals.adminSection = null;
    res.locals.unreadMessages = 0;
    res.locals.newVolunteers = 0;
    res.locals.emailStatus = null;
  }
  next();
}));

/* ============================================================
   LEGACY REDIRECTS
   ============================================================ */
['about','what-we-do','ecosystems','projects','get-involved','privacy','terms'].forEach(function (slug) {
  app.get('/' + slug + '.html', function (req, res) { res.redirect(301, '/' + slug); });
});
app.get('/index.html', function (req, res) { res.redirect(301, '/'); });
app.get('/contact.html', function (req, res) { res.redirect(301, '/contact'); });

/* ============================================================
   PUBLIC ROUTES
   ============================================================ */
app.get('/', asyncHandler(async function (req, res) {
  const projects = await content.getPublished('projects');
  const testimonials = await content.getPublished('testimonials');
  res.render('index', {
    title: (res.locals.settings['brand.name'] || 'KEGRA') + ' — Agricultural Social Enterprise',
    description: 'Keirere Green Africa Agency (KEGRA) is an agricultural social enterprise established in 2012, working with rural households across Western Uganda.',
    pillars: await content.getPublished('pillars'),
    testimonial: testimonials[0] || null,
    featuredProjects: projects.slice(0, 3),
  });
}));

app.get('/about', asyncHandler(async function (req, res) {
  res.render('about', {
    title: 'About — ' + res.locals.settings['brand.name'],
    description: 'Placeholder — about page.',
    team: await content.getPublished('team'),
    partners: await content.getPublished('partners'),
  });
}));

app.get('/what-we-do', function (req, res) {
  res.render('what-we-do', {
    title: 'What we do — ' + res.locals.settings['brand.name'],
    description: 'Placeholder.',
  });
});

app.get('/ecosystems', function (req, res) {
  res.render('ecosystems', {
    title: 'Ecosystems — ' + res.locals.settings['brand.name'],
    description: 'Placeholder.',
  });
});

app.get('/projects', asyncHandler(async function (req, res) {
  const projects = await content.getPublished('projects');
  res.render('projects', {
    title: 'Projects — ' + res.locals.settings['brand.name'],
    description: 'Placeholder — browse projects.',
    projects,
    featured: projects[0] || null,
    projectCounts: await content.getProjectCounts(),
  });
}));

app.get('/projects/:slug', asyncHandler(async function (req, res) {
  let slug = String(req.params.slug || '').trim();
  if (slug.endsWith('.html')) return res.redirect(301, '/projects/' + slug.replace(/\.html$/, ''));
  const project = await content.getProjectBySlug(slug);
  if (!project) {
    return res.status(404).render('404', {
      title: 'Project not found — ' + res.locals.settings['brand.name'],
      description: 'That project could not be found.',
    });
  }
  const related = await content.getRelatedProjects(project.category, project.id, 3);
  res.render('project-detail', {
    title: project.title + ' — ' + res.locals.settings['brand.name'],
    description: project.description || ('Project by ' + res.locals.settings['brand.name']),
    project,
    related,
  });
}));

app.get('/get-involved', asyncHandler(async function (req, res) {
  res.render('get-involved', {
    title: 'Get involved — ' + res.locals.settings['brand.name'],
    description: 'Placeholder.',
    volunteered: req.query.volunteered === '1',
    volunteerError: null,
    volunteerErrors: [],
    volunteerForm: { name: '', email: '', phone: '', skills: [], availability: 'weekdays', message: '' },
    faqs: await content.getPublished('faqs'),
  });
}));

app.get('/privacy', function (req, res) {
  res.render('privacy', {
    title: 'Privacy Policy — ' + res.locals.settings['brand.name'],
    description: 'Placeholder.',
  });
});

app.get('/terms', function (req, res) {
  res.render('terms', {
    title: 'Terms of Use — ' + res.locals.settings['brand.name'],
    description: 'Placeholder.',
  });
});

app.get('/contact', function (req, res) {
  res.render('contact', {
    title: 'Contact — ' + res.locals.settings['brand.name'],
    description: 'Contact the team.',
    sent: req.query.sent === '1',
    error: typeof req.query.error === 'string' ? req.query.error : null,
    errors: [],
    form: { name: '', email: '', subject: '', message: '' },
  });
});

/* ============================================================
   RATE LIMITERS
   ============================================================ */
const contactLimiter        = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5,  standardHeaders: 'draft-7', legacyHeaders: false });
const newsletterLimiter     = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });
const volunteerLimiter      = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5,  standardHeaders: 'draft-7', legacyHeaders: false });
const loginLimiter          = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });
const forgotPasswordLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5,  standardHeaders: 'draft-7', legacyHeaders: false });
const resetPasswordLimiter  = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });

/* ============================================================
   PUBLIC POST HANDLERS
   ============================================================ */
app.post('/contact', contactLimiter, asyncHandler(async function (req, res) {
  const body = req.body || {};
  const clean = {
    name: String(body.name || '').trim().slice(0, 120),
    email: String(body.email || '').trim().toLowerCase().slice(0, 180),
    subject: String(body.subject || '').trim().slice(0, 80),
    message: String(body.message || '').trim().slice(0, 4000),
  };
  const errors = [];
  if (clean.name.length < 2) errors.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) errors.push('email');
  if (!['general','press','partnerships','volunteer','other'].includes(clean.subject)) errors.push('subject');
  if (clean.message.length < 10) errors.push('message');

  if (errors.length) {
    return res.status(400).render('contact', {
      title: 'Contact — ' + res.locals.settings['brand.name'],
      description: 'Contact the team.',
      sent: false,
      error: 'Please check the highlighted fields and try again.',
      errors, form: clean,
    });
  }

  try {
    const id = await db.saveContactSubmission({
      ...clean,
      ip: req.ip,
      userAgent: req.get('user-agent') || '',
    });
    notifications.onContact({
      message: { ...clean, id },
      settings: res.locals.settings,
      baseUrl: requestBaseUrl(req),
    });
    return res.redirect('/contact?sent=1');
  } catch (err) {
    console.error('Contact failed:', err);
    return res.status(500).render('contact', {
      title: 'Contact — ' + res.locals.settings['brand.name'],
      description: 'Contact the team.',
      sent: false,
      error: 'Something went wrong. Please try again.',
      errors, form: clean,
    });
  }
}));

app.post('/newsletter', newsletterLimiter, asyncHandler(async function (req, res) {
  const email = String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 180);
  const isAjax = req.get('X-Requested-With') === 'XMLHttpRequest';
  const reply = function (status, payload, queryParam) {
    if (isAjax) return res.status(status).json(payload);
    let back = req.get('referer') || '/';
    try { const u = new URL(back); back = u.pathname + (u.search || ''); } catch (_) { back = '/'; }
    const sep = back.includes('?') ? '&' : '?';
    return res.redirect(back + sep + 'newsletter=' + queryParam);
  };

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply(400, { ok: false, message: 'Please enter a valid email address.' }, 'invalid');
  }
  try {
    await db.saveNewsletterSubscriber({ email, ip: req.ip, userAgent: req.get('user-agent') || '' });
    notifications.onSubscriber({ subscriber: { email }, settings: res.locals.settings });
    return reply(200, { ok: true, message: 'Subscribed. Thank you!' }, 'ok');
  } catch (err) {
    if (String(err.code || '').includes('CONSTRAINT')) {
      return reply(200, { ok: true, message: 'You are already subscribed.' }, 'ok');
    }
    console.error('Newsletter failed:', err);
    return reply(500, { ok: false, message: 'Something went wrong.' }, 'error');
  }
}));

app.post('/volunteer', volunteerLimiter, asyncHandler(async function (req, res) {
  const body = req.body || {};
  const clean = {
    name: String(body.name || '').trim().slice(0, 120),
    email: String(body.email || '').trim().toLowerCase().slice(0, 180),
    phone: String(body.phone || '').trim().slice(0, 40),
    availability: String(body.avail || 'flexible').trim(),
    message: String(body.message || '').trim().slice(0, 2000),
  };
  let skills = body.skills;
  if (!skills) skills = [];
  if (!Array.isArray(skills)) skills = [skills];
  skills = skills.filter(function (s) { return typeof s === 'string'; }).slice(0, 10);

  const errors = [];
  if (clean.name.length < 2) errors.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) errors.push('email');
  if (!['weekdays','weekends','flexible'].includes(clean.availability)) clean.availability = 'flexible';

  if (errors.length) {
    return res.status(400).render('get-involved', {
      title: 'Get involved — ' + res.locals.settings['brand.name'],
      description: 'Placeholder.',
      volunteered: false,
      volunteerError: 'Please check the highlighted fields and try again.',
      volunteerErrors: errors,
      volunteerForm: { ...clean, skills },
      faqs: await content.getPublished('faqs'),
    });
  }

  try {
    const id = await db.saveVolunteerApplication({
      name: clean.name, email: clean.email, phone: clean.phone,
      skills: JSON.stringify(skills), availability: clean.availability,
      message: clean.message, ip: req.ip, userAgent: req.get('user-agent') || '',
    });
    notifications.onVolunteer({
      volunteer: { ...clean, id, skills: JSON.stringify(skills) },
      settings: res.locals.settings,
      baseUrl: requestBaseUrl(req),
    });
    return res.redirect('/get-involved?volunteered=1#volunteer');
  } catch (err) {
    console.error('Volunteer failed:', err);
    return res.status(500).render('get-involved', {
      title: 'Get involved — ' + res.locals.settings['brand.name'],
      description: 'Placeholder.',
      volunteered: false,
      volunteerError: 'Something went wrong. Please try again.',
      volunteerErrors: [],
      volunteerForm: { ...clean, skills },
      faqs: await content.getPublished('faqs'),
    });
  }
}));

/* ============================================================
   ADMIN — AUTH
   ============================================================ */
function requireAuth(req, res, next) {
  if (req.session && req.session.adminId) return next();
  return res.redirect('/admin/login?next=' + encodeURIComponent(req.originalUrl));
}
function safeBack(v, fallback) {
  const s = String(v || '');
  if (!s.startsWith('/admin/') && s !== '/admin') return fallback;
  if (s.includes('\n') || s.includes('\r')) return fallback;
  return s;
}

app.get('/admin/login', function (req, res) {
  if (req.session && req.session.adminId) return res.redirect('/admin');
  res.render('admin/login', {
    layout: false,
    title: 'Admin sign in — ' + res.locals.settings['brand.name'],
    error: null, username: '',
    next: typeof req.query.next === 'string' ? req.query.next : '/admin',
  });
});

const DUMMY_HASH = '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234';

app.post('/admin/login', loginLimiter, asyncHandler(async function (req, res) {
  const body = req.body || {};
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  const remember = body.remember === '1';
  let nextUrl = typeof body.next === 'string' ? body.next : '/admin';
  if (!nextUrl.startsWith('/') || nextUrl.startsWith('//')) nextUrl = '/admin';

  const renderError = function (message, status) {
    res.status(status).render('admin/login', {
      layout: false,
      title: 'Admin sign in — ' + res.locals.settings['brand.name'],
      error: message, username, next: nextUrl,
    });
  };

  if (!username || !password) return renderError('Enter both username and password.', 400);

  const admin = await db.getAdminByUsername(username);
  const hash = admin ? admin.password_hash : DUMMY_HASH;
  const match = await bcrypt.compare(password, hash);

  if (!admin || !match) {
    await db.recordAudit({
      adminId: admin ? admin.id : null,
      adminUsername: username || null,
      action: 'login_failure',
      targetType: null, targetId: null,
      metadata: { reason: admin ? 'wrong_password' : 'unknown_user' },
      ip: req.ip,
      userAgent: req.get('user-agent') || '',
    });
    return renderError('Incorrect username or password.', 401);
  }

  await security.regenerateSession(req);
  req.session.adminId = admin.id;
  req.session.username = admin.username;
  req.session.displayName = admin.display_name || admin.username;
  req.session.csrfToken = security.generateToken(32);

  if (remember) {
    req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
  } else {
    req.session.cookie.maxAge = null;
  }

  await security.saveSession(req);

  await db.updateAdminLastLogin(admin.id);
  await db.recordAudit({
    adminId: admin.id,
    adminUsername: admin.username,
    action: 'login_success',
    targetType: null, targetId: null,
    metadata: { remember },
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  });

  return res.redirect(nextUrl);
}));

app.post('/admin/logout', requireAuth, function (req, res) {
  db.recordAudit({
    adminId: req.session.adminId,
    adminUsername: req.session.username,
    action: 'logout',
    targetType: null, targetId: null, metadata: null,
    ip: req.ip,
    userAgent: req.get('user-agent') || '',
  }).catch(function (err) { console.error('Audit write failed:', err); });

  req.session.destroy(function (err) {
    if (err) console.error('Logout error:', err);
    res.clearCookie('tv.sid');
    return res.redirect('/admin/login');
  });
});

/* ============================================================
   ADMIN — FORGOT PASSWORD
   ============================================================ */
app.get('/admin/forgot-password', function (req, res) {
  if (req.session && req.session.adminId) return res.redirect('/admin');
  res.render('admin/forgot-password', {
    layout: false,
    title: 'Reset password — ' + res.locals.settings['brand.name'],
    error: null, sent: false, resetUrl: null, username: '',
  });
});

app.post('/admin/forgot-password', forgotPasswordLimiter, asyncHandler(async function (req, res) {
  const body = req.body || {};
  const identifier = String(body.identifier || '').trim().toLowerCase();

  let admin = null;
  if (identifier) {
    admin = (await db.getAdminByUsername(identifier)) || (await db.getAdminByEmail(identifier));
  }

  let resetUrl = null;

  if (admin) {
    const token = security.generateToken(32);
    const tokenHash = security.hashToken(token);
    const expiresAt = Date.now() + 60 * 60 * 1000;
    await db.createResetToken({ adminId: admin.id, tokenHash, expiresAt, ip: req.ip });
    resetUrl = requestBaseUrl(req) + '/admin/reset-password/' + token;

    await db.recordAudit({
      adminId: admin.id,
      adminUsername: admin.username,
      action: 'password_reset_request',
      targetType: 'admin', targetId: admin.id,
      metadata: null,
      ip: req.ip,
      userAgent: req.get('user-agent') || '',
    });

    console.log('\n=========================================================');
    console.log('  PASSWORD RESET LINK (valid for 1 hour, single use)');
    console.log('  Admin: ' + admin.username);
    console.log('  URL:   ' + resetUrl);
    console.log('=========================================================\n');
  } else {
    await db.recordAudit({
      adminId: null,
      adminUsername: identifier || null,
      action: 'password_reset_request',
      targetType: 'admin', targetId: null,
      metadata: { found: false },
      ip: req.ip,
      userAgent: req.get('user-agent') || '',
    });
  }

  res.render('admin/forgot-password', {
    layout: false,
    title: 'Reset password — ' + res.locals.settings['brand.name'],
    error: null, sent: true, resetUrl, username: identifier,
  });
}));

app.get('/admin/reset-password/:token', asyncHandler(async function (req, res) {
  const token = String(req.params.token || '').trim();
  const tokenHash = security.hashToken(token);
  const row = token ? await db.getResetToken(tokenHash) : null;

  if (!row) {
    return res.status(410).render('admin/reset-password', {
      layout: false,
      title: 'Reset password — ' + res.locals.settings['brand.name'],
      error: 'This reset link is invalid or has expired. Please request a new one.',
      invalid: true, token: null, admin: null,
    });
  }

  const admin = await db.getAdminById(row.admin_id);
  res.render('admin/reset-password', {
    layout: false,
    title: 'Reset password — ' + res.locals.settings['brand.name'],
    error: null, invalid: false, token, admin,
  });
}));

app.post('/admin/reset-password/:token', resetPasswordLimiter, asyncHandler(async function (req, res) {
  const token = String(req.params.token || '').trim();
  const tokenHash = security.hashToken(token);
  const row = token ? await db.getResetToken(tokenHash) : null;

  if (!row) {
    return res.status(410).render('admin/reset-password', {
      layout: false,
      title: 'Reset password — ' + res.locals.settings['brand.name'],
      error: 'This reset link is invalid or has expired. Please request a new one.',
      invalid: true, token: null, admin: null,
    });
  }

  const body = req.body || {};
  const password = String(body.password || '');
  const confirm = String(body.confirm || '');

  if (password.length < 8) {
    const admin = await db.getAdminById(row.admin_id);
    return res.status(400).render('admin/reset-password', {
      layout: false,
      title: 'Reset password — ' + res.locals.settings['brand.name'],
      error: 'Password must be at least 8 characters.',
      invalid: false, token, admin,
    });
  }
  if (password !== confirm) {
    const admin = await db.getAdminById(row.admin_id);
    return res.status(400).render('admin/reset-password', {
      layout: false,
      title: 'Reset password — ' + res.locals.settings['brand.name'],
      error: 'Passwords do not match.',
      invalid: false, token, admin,
    });
  }

  try {
    const hash = bcrypt.hashSync(password, 12);
    await db.updateAdminPassword(row.admin_id, hash);
    await db.markResetTokenUsed(row.id);

    const target = await db.getAdminById(row.admin_id);
    await db.recordAudit({
      adminId: row.admin_id,
      adminUsername: (target && target.username) || null,
      action: 'password_reset_complete',
      targetType: 'admin', targetId: row.admin_id,
      metadata: null,
      ip: req.ip,
      userAgent: req.get('user-agent') || '',
    });

    req.session.flash = { type: 'success', text: 'Password changed. Please sign in with your new password.' };
    return res.redirect('/admin/login');
  } catch (err) {
    console.error('Password reset failed:', err);
    const admin = await db.getAdminById(row.admin_id);
    return res.status(500).render('admin/reset-password', {
      layout: false,
      title: 'Reset password — ' + res.locals.settings['brand.name'],
      error: 'Something went wrong. Please try again.',
      invalid: false, token, admin,
    });
  }
}));

/* ============================================================
   ADMIN — DASHBOARD
   ============================================================ */
app.get('/admin', requireAuth, asyncHandler(async function (req, res) {
  const trend = await db.weeklyTrend();
  res.render('admin/dashboard', {
    layout: false,
    title: 'Dashboard — ' + res.locals.settings['brand.name'] + ' Admin',
    stats: {
      contacts: await db.countMessages(),
      unread: await db.countUnreadMessages(),
      volunteers: await db.countVolunteers(),
      newVols: await db.countNewVolunteers(),
      subscribers: await db.countSubscribers(),
      admins: await db.countAdmins(),
    },
    trend,
    chartData: {
      timeline: await db.submissionsByDay(30),
      subjects: await db.subjectBreakdown(),
      weekly: await db.weeklyPattern(),
    },
    recentMessages: await db.recentMessages(5),
    recentVolunteers: await db.recentVolunteers(5),
    recentAudit: await db.listAudit({ page: 1, perPage: 5 }),
  });
}));

/* ============================================================
   ADMIN — MESSAGES
   ============================================================ */
const PER_PAGE = 20;

app.get('/admin/messages', requireAuth, asyncHandler(async function (req, res) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const total = await db.countMessagesFiltered({ q });
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = await db.listMessages({ q, page: safePage, perPage: PER_PAGE });
  res.render('admin/messages', {
    layout: false,
    title: 'Messages — Admin',
    messages: rows, q,
    pagination: { page: safePage, perPage: PER_PAGE, total, totalPages },
  });
}));

app.get('/admin/messages/:id', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.redirect('/admin/messages');
  const msg = await db.getMessage(id);
  if (!msg) {
    req.session.flash = { type: 'error', text: 'Message not found.' };
    return res.redirect('/admin/messages');
  }
  if (!msg.read_at) await db.markMessageRead(id);
  res.render('admin/message-view', { layout: false, title: 'Message — Admin', msg });
}));

app.post('/admin/messages/:id/delete', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  if (id) {
    await db.deleteMessage(id);
    logAdminAction(req, 'message_deleted', 'message', id);
  }
  req.session.flash = { type: 'success', text: 'Message deleted.' };
  res.redirect('/admin/messages');
}));

/* ============================================================
   ADMIN — VOLUNTEERS
   ============================================================ */
app.get('/admin/volunteers', requireAuth, asyncHandler(async function (req, res) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const status = String(req.query.status || '').trim();
  const total = await db.countVolunteersFiltered({ q, status });
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = await db.listVolunteers({ q, status, page: safePage, perPage: PER_PAGE });
  res.render('admin/volunteers', {
    layout: false,
    title: 'Volunteers — Admin',
    volunteers: rows, q, status,
    validStatuses: db.VALID_STATUSES,
    pagination: { page: safePage, perPage: PER_PAGE, total, totalPages },
  });
}));

app.get('/admin/volunteers/:id', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.redirect('/admin/volunteers');
  const v = await db.getVolunteer(id);
  if (!v) {
    req.session.flash = { type: 'error', text: 'Application not found.' };
    return res.redirect('/admin/volunteers');
  }
  try { v.skillsArray = v.skills ? JSON.parse(v.skills) : []; } catch (_) { v.skillsArray = []; }
  res.render('admin/volunteer-view', {
    layout: false,
    title: 'Volunteer — Admin',
    v,
    validStatuses: db.VALID_STATUSES,
  });
}));

app.post('/admin/volunteers/:id/status', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  const status = String((req.body && req.body.status) || '').trim();
  if (id && db.VALID_STATUSES.includes(status)) {
    const before = await db.getVolunteer(id);
    await db.updateVolunteerStatus(id, status);
    logAdminAction(req, 'volunteer_status_changed', 'volunteer', id, {
      from: before ? before.status : null, to: status,
    });
    req.session.flash = { type: 'success', text: 'Status updated.' };
  }
  res.redirect('/admin/volunteers/' + id);
}));

app.post('/admin/volunteers/:id/delete', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  if (id) {
    await db.deleteVolunteer(id);
    logAdminAction(req, 'volunteer_deleted', 'volunteer', id);
  }
  req.session.flash = { type: 'success', text: 'Application deleted.' };
  res.redirect('/admin/volunteers');
}));

/* ============================================================
   ADMIN — SUBSCRIBERS
   ============================================================ */
app.get('/admin/subscribers', requireAuth, asyncHandler(async function (req, res) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const total = await db.countSubscribersFiltered({ q });
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = await db.listSubscribers({ q, page: safePage, perPage: PER_PAGE });
  res.render('admin/subscribers', {
    layout: false,
    title: 'Subscribers — Admin',
    subscribers: rows, q,
    pagination: { page: safePage, perPage: PER_PAGE, total, totalPages },
  });
}));

app.get('/admin/subscribers.csv', requireAuth, asyncHandler(async function (req, res) {
  const rows = await db.allSubscribers();
  const esc = function (v) {
    const s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const header = 'id,email,confirmed,created_at\n';
  const body = rows.map(r => [r.id, esc(r.email), r.confirmed, esc(r.created_at)].join(',')).join('\n');
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="subscribers-' + stamp + '.csv"');
  res.send(header + body);
}));

app.post('/admin/subscribers/:id/delete', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  if (id) {
    await db.deleteSubscriber(id);
    logAdminAction(req, 'subscriber_deleted', 'subscriber', id);
  }
  req.session.flash = { type: 'success', text: 'Subscriber removed.' };
  res.redirect('/admin/subscribers');
}));

/* ============================================================
   ADMIN — CONTENT (generic CRUD)
   ============================================================ */
app.get('/admin/content/:entity', requireAuth, asyncHandler(async function (req, res) {
  const cfg = content.getConfig(req.params.entity);
  if (!cfg) {
    req.session.flash = { type: 'error', text: 'Content type not found.' };
    return res.redirect('/admin');
  }
  res.render('admin/content-list', {
    layout: false,
    title: cfg.plural + ' — Admin',
    entity: req.params.entity, cfg,
    items: await content.listItems(req.params.entity),
  });
}));

app.get('/admin/content/:entity/new', requireAuth, function (req, res) {
  const cfg = content.getConfig(req.params.entity);
  if (!cfg) return res.redirect('/admin');
  res.render('admin/content-form', {
    layout: false,
    title: 'New ' + cfg.singular.toLowerCase() + ' — Admin',
    entity: req.params.entity, cfg, mode: 'new', item: null, error: null, values: {},
  });
});

app.post('/admin/content/:entity/new', requireAuth, asyncHandler(async function (req, res) {
  const cfg = content.getConfig(req.params.entity);
  if (!cfg) return res.redirect('/admin');

  const values = {};
  cfg.fields.forEach(function (f) {
    values[f.key] = req.body[f.key] !== undefined ? req.body[f.key] : (f.type === 'checkbox' ? 0 : '');
  });
  const missing = cfg.fields.filter(function (f) { return f.required && !String(values[f.key] || '').trim(); });
  if (missing.length) {
    return res.status(400).render('admin/content-form', {
      layout: false,
      title: 'New ' + cfg.singular.toLowerCase() + ' — Admin',
      entity: req.params.entity, cfg, mode: 'new', item: null, values,
      error: 'Please fill in: ' + missing.map(function (f) { return f.label; }).join(', '),
    });
  }

  try {
    const id = await content.createItem(req.params.entity, values);
    logAdminAction(req, 'content_created', req.params.entity, id);
    req.session.flash = { type: 'success', text: cfg.singular + ' created.' };
    res.redirect('/admin/content/' + req.params.entity);
  } catch (err) {
    console.error(err);
    return res.status(500).render('admin/content-form', {
      layout: false,
      title: 'New ' + cfg.singular.toLowerCase() + ' — Admin',
      entity: req.params.entity, cfg, mode: 'new', item: null, values,
      error: 'Something went wrong.',
    });
  }
}));

app.get('/admin/content/:entity/:id/edit', requireAuth, asyncHandler(async function (req, res) {
  const cfg = content.getConfig(req.params.entity);
  const id = parseInt(req.params.id, 10);
  if (!cfg || !id) return res.redirect('/admin/content/' + req.params.entity);
  const item = await content.getItem(req.params.entity, id);
  if (!item) {
    req.session.flash = { type: 'error', text: 'Item not found.' };
    return res.redirect('/admin/content/' + req.params.entity);
  }
  res.render('admin/content-form', {
    layout: false,
    title: 'Edit ' + cfg.singular.toLowerCase() + ' — Admin',
    entity: req.params.entity, cfg, mode: 'edit', item, values: item, error: null,
  });
}));

app.post('/admin/content/:entity/:id/edit', requireAuth, asyncHandler(async function (req, res) {
  const cfg = content.getConfig(req.params.entity);
  const id = parseInt(req.params.id, 10);
  if (!cfg || !id) return res.redirect('/admin/content/' + req.params.entity);

  const values = {};
  cfg.fields.forEach(function (f) {
    values[f.key] = req.body[f.key] !== undefined ? req.body[f.key] : (f.type === 'checkbox' ? 0 : '');
  });
  const missing = cfg.fields.filter(function (f) { return f.required && !String(values[f.key] || '').trim(); });
  if (missing.length) {
    return res.status(400).render('admin/content-form', {
      layout: false,
      title: 'Edit ' + cfg.singular.toLowerCase() + ' — Admin',
      entity: req.params.entity, cfg, mode: 'edit', item: { id }, values,
      error: 'Please fill in: ' + missing.map(function (f) { return f.label; }).join(', '),
    });
  }

  try {
    await content.updateItem(req.params.entity, id, values);
    logAdminAction(req, 'content_updated', req.params.entity, id);
    req.session.flash = { type: 'success', text: cfg.singular + ' updated.' };
    res.redirect('/admin/content/' + req.params.entity);
  } catch (err) {
    console.error(err);
    return res.status(500).render('admin/content-form', {
      layout: false,
      title: 'Edit ' + cfg.singular.toLowerCase() + ' — Admin',
      entity: req.params.entity, cfg, mode: 'edit', item: { id }, values,
      error: 'Something went wrong.',
    });
  }
}));

app.post('/admin/content/:entity/:id/delete', requireAuth, asyncHandler(async function (req, res) {
  const cfg = content.getConfig(req.params.entity);
  const id = parseInt(req.params.id, 10);
  if (cfg && id) {
    await content.deleteItem(req.params.entity, id);
    logAdminAction(req, 'content_deleted', req.params.entity, id);
    req.session.flash = { type: 'success', text: cfg.singular + ' deleted.' };
  }
  res.redirect('/admin/content/' + req.params.entity);
}));

app.post('/admin/content/:entity/:id/move', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  const dir = String(req.body.direction || '');
  if (id && (dir === 'up' || dir === 'down')) {
    await content.moveItem(req.params.entity, id, dir);
    logAdminAction(req, 'content_moved', req.params.entity, id, { direction: dir });
  }
  res.redirect('/admin/content/' + req.params.entity);
}));

app.post('/admin/content/:entity/:id/toggle', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  if (id) {
    await content.togglePublished(req.params.entity, id);
    const item = await content.getItem(req.params.entity, id);
    logAdminAction(req, 'content_toggled', req.params.entity, id, {
      published: item && item.published ? 1 : 0,
    });
  }
  res.redirect('/admin/content/' + req.params.entity);
}));

/* ============================================================
   ADMIN — SETTINGS
   ============================================================ */
const EDITABLE_SETTING_KEYS = [
  'brand.name','brand.tagline','hero.eyebrow','hero.title','hero.emphasis','hero.lede',
  'stat1.num','stat1.suffix','stat1.label','stat2.num','stat2.suffix','stat2.label',
  'stat3.num','stat3.suffix','stat3.label','stat4.num','stat4.suffix','stat4.label',
  'impact1.num','impact1.suffix','impact1.label','impact2.num','impact2.suffix','impact2.label',
  'impact3.num','impact3.suffix','impact3.label','impact4.num','impact4.suffix','impact4.label',
  'contact.email','contact.phone','contact.address1','contact.address2','contact.address3','contact.hours',
  'social.facebook','social.twitter','social.instagram','social.linkedin','footer.description',
  'notifications.email','notifications.fromName','notifications.fromEmail',
  'notifications.contactConfirm','notifications.volunteerConfirm','notifications.subscriberWelcome',
];
const CHECKBOX_SETTING_KEYS = ['notifications.contactConfirm','notifications.volunteerConfirm','notifications.subscriberWelcome'];

app.get('/admin/settings', requireAuth, asyncHandler(async function (req, res) {
  res.render('admin/settings', {
    layout: false,
    title: 'Site settings — Admin',
    settings: await db.getAllSettings(),
    emailStatus: mailer.getStatus(),
  });
}));

app.post('/admin/settings', requireAuth, asyncHandler(async function (req, res) {
  const body = req.body || {};
  const updates = {};
  EDITABLE_SETTING_KEYS.forEach(function (k) {
    const formKey = k.replace(/\./g, '__');
    if (body[formKey] !== undefined) updates[k] = String(body[formKey]).slice(0, 2000);
    else if (CHECKBOX_SETTING_KEYS.includes(k)) updates[k] = '0';
  });
  await db.setSettings(updates);
  logAdminAction(req, 'settings_updated', 'settings', null, { keys: Object.keys(updates) });
  req.session.flash = { type: 'success', text: 'Settings saved.' };
  res.redirect('/admin/settings');
}));

/* ============================================================
   ADMIN — BACKUP
   ============================================================ */
const DB_PATH = process.env.DB_FILE || path.join(__dirname, 'data', 'terra-verde.sqlite');

app.get('/admin/backup/sqlite', requireAuth, asyncHandler(async function (req, res) {
  const url = process.env.DATABASE_URL || '';
  if (url.startsWith('libsql://')) {
    req.session.flash = { type: 'error', text: 'SQLite file download is not available when using Turso. Use the JSON export instead.' };
    return res.redirect('/admin/settings');
  }

  const dbPath = process.env.NODE_ENV === 'production' ? '/app/data/terra-verde.sqlite' : DB_PATH;
  if (!fs.existsSync(dbPath)) {
    req.session.flash = { type: 'error', text: 'Database file not found.' };
    return res.redirect('/admin/settings');
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = 'terra-verde-backup-' + stamp + '.sqlite';
  logAdminAction(req, 'backup_downloaded', 'database', null, { type: 'sqlite' });
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"');
  return res.download(dbPath, filename);
}));

app.get('/admin/backup/json', requireAuth, asyncHandler(async function (req, res) {
  const tableNames = [
    'contact_submissions','volunteer_applications','newsletter_subscribers',
    'projects','team_members','testimonials','partners','faqs','pillars',
    'site_settings','admin_users','audit_log',
  ];
  const tables = {};
  for (const t of tableNames) {
    try {
      if (t === 'admin_users') {
        const r = await db.db.execute('SELECT id, username, email, display_name, created_at, last_login_at FROM admin_users');
        tables[t] = r.rows;
      } else {
        const r = await db.db.execute('SELECT * FROM ' + t);
        tables[t] = r.rows;
      }
    } catch (_) {
      tables[t] = [];
    }
  }

  const dump = { exported_at: new Date().toISOString(), tables };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  logAdminAction(req, 'backup_downloaded', 'database', null, { type: 'json' });
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="terra-verde-backup-' + stamp + '.json"');
  res.send(JSON.stringify(dump, null, 2));
}));

/* ============================================================
   ADMIN — AUDIT LOG
   ============================================================ */
app.get('/admin/audit-log', requireAuth, asyncHandler(async function (req, res) {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const action = String(req.query.action || '').trim().slice(0, 80);
  const adminUser = String(req.query.admin || '').trim().slice(0, 80);
  const total = await db.countAudit({ action, admin: adminUser });
  const totalPages = Math.max(1, Math.ceil(total / 50));
  const safePage = Math.min(page, totalPages);
  const rows = await db.listAudit({ action, admin: adminUser, page: safePage, perPage: 50 });

  res.render('admin/audit-log', {
    layout: false,
    title: 'Audit log — Admin',
    entries: rows,
    actions: await db.listAuditActions(),
    filters: { action, admin: adminUser },
    pagination: { page: safePage, perPage: 50, total, totalPages },
  });
}));

/* ============================================================
   ADMIN — ADMINS
   ============================================================ */
app.get('/admin/admins', requireAuth, asyncHandler(async function (req, res) {
  res.render('admin/admins', {
    layout: false,
    title: 'Admins — Admin',
    admins: await db.listAdmins(),
    generatedResetUrl: req.session.generatedResetUrl || null,
  });
  delete req.session.generatedResetUrl;
}));

app.get('/admin/admins/new', requireAuth, function (req, res) {
  res.render('admin/admin-new', {
    layout: false,
    title: 'New admin — Admin',
    error: null,
    form: { username: '', email: '', displayName: '' },
  });
});

app.post('/admin/admins/new', requireAuth, asyncHandler(async function (req, res) {
  const body = req.body || {};
  const username = String(body.username || '').trim().toLowerCase();
  const email = String(body.email || '').trim().toLowerCase().slice(0, 180);
  const displayName = String(body.displayName || '').trim().slice(0, 80);
  const password = String(body.password || '');
  const confirm = String(body.confirm || '');

  const fail = function (msg) {
    res.status(400).render('admin/admin-new', {
      layout: false,
      title: 'New admin — Admin',
      error: msg,
      form: { username, email, displayName },
    });
  };

  if (username.length < 3 || !/^[a-z0-9_.-]+$/.test(username)) return fail('Username must be 3+ chars using letters, numbers, dot, dash or underscore.');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Email address is not valid.');
  if (await db.getAdminByUsername(username)) return fail('That username is already taken.');
  if (email && await db.getAdminByEmail(email)) return fail('That email is already in use.');
  if (password.length < 8) return fail('Password must be at least 8 characters.');
  if (password !== confirm) return fail('Passwords do not match.');

  try {
    const hash = bcrypt.hashSync(password, 12);
    const id = await db.createAdmin({
      username,
      email: email || null,
      passwordHash: hash,
      displayName: displayName || username,
    });
    logAdminAction(req, 'admin_created', 'admin', id, { username });
    req.session.flash = { type: 'success', text: 'Admin "' + username + '" created.' };
    res.redirect('/admin/admins');
  } catch (err) {
    console.error(err);
    return fail('Something went wrong. Please try again.');
  }
}));

app.post('/admin/admins/:id/delete', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.redirect('/admin/admins');
  if (id === req.session.adminId) {
    req.session.flash = { type: 'error', text: 'You cannot delete your own account.' };
    return res.redirect('/admin/admins');
  }
  if (await db.countAdmins() <= 1) {
    req.session.flash = { type: 'error', text: 'Cannot delete the last admin.' };
    return res.redirect('/admin/admins');
  }
  const target = await db.getAdminById(id);
  await db.deleteAdmin(id);
  logAdminAction(req, 'admin_deleted', 'admin', id, { username: target ? target.username : null });
  req.session.flash = { type: 'success', text: 'Admin removed.' };
  res.redirect('/admin/admins');
}));

app.post('/admin/admins/:id/send-reset', requireAuth, asyncHandler(async function (req, res) {
  const id = parseInt(req.params.id, 10);
  const target = id ? await db.getAdminById(id) : null;
  if (!target) {
    req.session.flash = { type: 'error', text: 'Admin not found.' };
    return res.redirect('/admin/admins');
  }
  const token = security.generateToken(32);
  const tokenHash = security.hashToken(token);
  const expiresAt = Date.now() + 60 * 60 * 1000;
  await db.createResetToken({ adminId: target.id, tokenHash, expiresAt, ip: req.ip });
  const resetUrl = requestBaseUrl(req) + '/admin/reset-password/' + token;

  logAdminAction(req, 'password_reset_request', 'admin', target.id, { via: 'admin_panel' });

  console.log('\n=========================================================');
  console.log('  PASSWORD RESET LINK for ' + target.username);
  console.log('  URL: ' + resetUrl);
  console.log('=========================================================\n');

  req.session.generatedResetUrl = resetUrl;
  req.session.flash = { type: 'success', text: 'Reset link generated for ' + target.username + '. See below.' };
  res.redirect('/admin/admins');
}));

/* ============================================================
   STATIC / 404 / ERROR
   ============================================================ */
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

app.use(function (req, res) {
  res.status(404).render('404', {
    title: 'Page not found — ' + (res.locals.settings ? res.locals.settings['brand.name'] : 'KEGRA'),
    description: 'The address may have changed.',
  });
});

app.use(function (err, req, res, next) {
  console.error(err);
  const isProd = process.env.NODE_ENV === 'production';
  res.status(500).render('error', {
    title: 'Something went wrong — KEGRA',
    description: 'An unexpected error occurred.',
    message: isProd ? 'Something went wrong.' : err.message,
  });
});

/* ============================================================
   STARTUP
   ============================================================ */
let server;

async function start() {
  console.log('  Initialising database...');
  await db.initDatabase();
  await db.cleanupExpiredResetTokens();
  console.log('  Database ready.');

  console.log('  Initialising mailer...');
  await mailer.init();

  server = app.listen(PORT, function () {
    console.log('\n  KEGRA running at http://localhost:' + PORT + '\n');
  });
}

function shutdown(signal) {
  console.log('\n' + signal + ' received — shutting down cleanly...');
  if (!server) return process.exit(0);
  server.close(function () {
    try { db.db.close().catch(function () {}); } catch (_) {}
    process.exit(0);
  });
}
process.on('SIGINT', function () { shutdown('SIGINT'); });
process.on('SIGTERM', function () { shutdown('SIGTERM'); });

start().catch(function (err) {
  console.error('Startup failed:', err);
  process.exit(1);
});