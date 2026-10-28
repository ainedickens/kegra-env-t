'use strict';

require('dotenv').config();

const path = require('path');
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
const { SQLiteStore } = require('./db/sessions');

const app = express();
const PORT = process.env.PORT || 3000;

if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(compression());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use(express.json({ limit: '100kb' }));

const sessionStore = new SQLiteStore({ ttlMs: 24 * 60 * 60 * 1000 });
sessionStore.cleanup();
setInterval(function () { sessionStore.cleanup(); }, 60 * 60 * 1000).unref();

app.use(session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me-in-production',
  resave: false,
  saveUninitialized: false,
  name: 'tv.sid',
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 24 * 60 * 60 * 1000 }
}));

/* ---------- Helpers ---------- */
function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function requestBaseUrl(req) {
  return req.protocol + '://' + req.get('host');
}

/* ---------- Global locals ---------- */
app.use((req, res, next) => {
  res.locals.currentYear = new Date().getFullYear();
  res.locals.currentPath = req.path;
  const settings = db.getAllSettings();
  res.locals.settings = settings;

  const rawTitle = settings['hero.title'] || '';
  const rawEmphasis = settings['hero.emphasis'] || '';
  let formattedHeroTitle = escapeHtml(rawTitle);
  if (rawEmphasis) {
    const safeEmph = escapeHtml(rawEmphasis);
    const idx = formattedHeroTitle.indexOf(safeEmph);
    if (idx !== -1) formattedHeroTitle = formattedHeroTitle.slice(0, idx) + '<em>' + safeEmph + '</em>' + formattedHeroTitle.slice(idx + safeEmph.length);
  }
  res.locals.formattedHeroTitle = formattedHeroTitle;

  res.locals.admin = (req.session && req.session.adminId) ? {
    id: req.session.adminId, username: req.session.username, displayName: req.session.displayName || req.session.username
  } : null;

  res.locals.flash = req.session.flash || null;
  delete req.session.flash;

  res.locals.isActive = (href) => {
    const cleanHref = href === '/' ? '/' : href.replace(/\.html$/, '').replace(/\/$/, '');
    const cleanPath = req.path === '/' ? '/' : req.path.replace(/\.html$/, '').replace(/\/$/, '');
    if (cleanHref === '/') return cleanPath === '/' ? 'is-active' : '';
    return (cleanPath === cleanHref || cleanPath.startsWith(cleanHref + '/')) ? 'is-active' : '';
  };
  next();
});

app.use((req, res, next) => {
  const n = req.query.newsletter;
  if (n === 'ok') res.locals.newsletterNotice = 'Subscribed. Thank you!';
  else if (n === 'invalid') res.locals.newsletterNotice = 'Please enter a valid email address.';
  else if (n === 'error') res.locals.newsletterNotice = 'Something went wrong. Please try again.';
  else res.locals.newsletterNotice = null;
  next();
});

app.use('/admin', (req, res, next) => {
  if (req.path === '/login') return next();
  if (req.session && req.session.adminId) {
    let section = 'dashboard';
    if (req.path.startsWith('/content/')) {
      const m = req.path.match(/^\/content\/([^/]+)/);
      section = m ? 'content-' + m[1] : 'content';
    } else if (req.path.startsWith('/messages')) section = 'messages';
    else if (req.path.startsWith('/volunteers')) section = 'volunteers';
    else if (req.path.startsWith('/subscribers')) section = 'subscribers';
    else if (req.path.startsWith('/settings')) section = 'settings';
    else if (req.path.startsWith('/admins')) section = 'admins';
    res.locals.adminSection = section;
    res.locals.unreadMessages = db.countUnreadMessages();
    res.locals.newVolunteers = db.countNewVolunteers();
    res.locals.emailStatus = mailer.getStatus();
  } else {
    res.locals.adminSection = null;
    res.locals.unreadMessages = 0;
    res.locals.newVolunteers = 0;
    res.locals.emailStatus = null;
  }
  next();
});

/* ---------- Legacy redirects ---------- */
['about','what-we-do','ecosystems','projects','get-involved','privacy','terms'].forEach(slug => {
  app.get(`/${slug}.html`, (req, res) => res.redirect(301, `/${slug}`));
});
app.get('/index.html', (req, res) => res.redirect(301, '/'));
app.get('/contact.html', (req, res) => res.redirect(301, '/contact'));

/* ---------- Public routes ---------- */
app.get('/', (req, res) => {
  const projects = content.getPublished('projects');
  const testimonials = content.getPublished('testimonials');
  res.render('index', {
    title: (res.locals.settings['brand.name'] || 'Terra Verde') + ' — Environment & Nature Trust (Placeholder)',
    description: 'Placeholder — a nature and environment trust protecting forests, wetlands, land and wildlife.',
    pillars: content.getPublished('pillars'),
    testimonial: testimonials[0] || null,
    featuredProjects: projects.slice(0, 3)
  });
});

app.get('/about', (req, res) => {
  res.render('about', {
    title: 'About — ' + res.locals.settings['brand.name'],
    description: 'Placeholder — about page.',
    team: content.getPublished('team'),
    partners: content.getPublished('partners')
  });
});

app.get('/what-we-do', (req, res) => {
  res.render('what-we-do', { title: 'What we do — ' + res.locals.settings['brand.name'], description: 'Placeholder.' });
});

app.get('/ecosystems', (req, res) => {
  res.render('ecosystems', { title: 'Ecosystems — ' + res.locals.settings['brand.name'], description: 'Placeholder.' });
});

app.get('/projects', (req, res) => {
  const projects = content.getPublished('projects');
  res.render('projects', {
    title: 'Projects — ' + res.locals.settings['brand.name'],
    description: 'Placeholder — browse projects.',
    projects,
    featured: projects[0] || null,
    projectCounts: content.getProjectCounts()
  });
});

app.get('/get-involved', (req, res) => {
  res.render('get-involved', {
    title: 'Get involved — ' + res.locals.settings['brand.name'],
    description: 'Placeholder.',
    volunteered: req.query.volunteered === '1',
    volunteerError: null,
    volunteerErrors: [],
    volunteerForm: { name: '', email: '', phone: '', skills: [], availability: 'weekdays', message: '' },
    faqs: content.getPublished('faqs')
  });
});

app.get('/privacy', (req, res) => {
  res.render('privacy', { title: 'Privacy Policy — ' + res.locals.settings['brand.name'], description: 'Placeholder.' });
});

app.get('/terms', (req, res) => {
  res.render('terms', { title: 'Terms of Use — ' + res.locals.settings['brand.name'], description: 'Placeholder.' });
});

app.get('/contact', (req, res) => {
  res.render('contact', {
    title: 'Contact — ' + res.locals.settings['brand.name'],
    description: 'Contact the team.',
    sent: req.query.sent === '1',
    error: typeof req.query.error === 'string' ? req.query.error : null,
    errors: [],
    form: { name: '', email: '', subject: '', message: '' }
  });
});

/* ---------- Rate limiters ---------- */
const contactLimiter    = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5,  standardHeaders: 'draft-7', legacyHeaders: false });
const newsletterLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });
const volunteerLimiter  = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5,  standardHeaders: 'draft-7', legacyHeaders: false });
const loginLimiter      = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false });

/* ---------- Contact POST ---------- */
app.post('/contact', contactLimiter, (req, res) => {
  const body = req.body || {};
  const clean = {
    name: String(body.name || '').trim().slice(0, 120),
    email: String(body.email || '').trim().toLowerCase().slice(0, 180),
    subject: String(body.subject || '').trim().slice(0, 80),
    message: String(body.message || '').trim().slice(0, 4000)
  };
  const errors = [];
  if (clean.name.length < 2) errors.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) errors.push('email');
  if (!['general','press','partnerships','volunteer','other'].includes(clean.subject)) errors.push('subject');
  if (clean.message.length < 10) errors.push('message');
  if (errors.length) return res.status(400).render('contact', {
    title: 'Contact — ' + res.locals.settings['brand.name'], description: 'Contact the team.',
    sent: false, error: 'Please check the highlighted fields and try again.', errors, form: clean
  });

  try {
    const id = db.saveContactSubmission({ ...clean, ip: req.ip, userAgent: req.get('user-agent') || '' });
    notifications.onContact({
      message: { ...clean, id },
      settings: res.locals.settings,
      baseUrl: requestBaseUrl(req)
    });
    return res.redirect('/contact?sent=1');
  } catch (err) {
    console.error('Contact failed:', err);
    return res.status(500).render('contact', {
      title: 'Contact — ' + res.locals.settings['brand.name'], description: 'Contact the team.',
      sent: false, error: 'Something went wrong. Please try again.', errors, form: clean
    });
  }
});

/* ---------- Newsletter POST ---------- */
app.post('/newsletter', newsletterLimiter, (req, res) => {
  const email = String((req.body && req.body.email) || '').trim().toLowerCase().slice(0, 180);
  const isAjax = req.get('X-Requested-With') === 'XMLHttpRequest';
  const reply = (status, payload, queryParam) => {
    if (isAjax) return res.status(status).json(payload);
    let back = req.get('referer') || '/';
    try { const u = new URL(back); back = u.pathname + (u.search || ''); } catch (_) { back = '/'; }
    const sep = back.includes('?') ? '&' : '?';
    return res.redirect(back + sep + 'newsletter=' + queryParam);
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { ok: false, message: 'Please enter a valid email address.' }, 'invalid');

  try {
    db.saveNewsletterSubscriber({ email, ip: req.ip, userAgent: req.get('user-agent') || '' });
    notifications.onSubscriber({
      subscriber: { email },
      settings: res.locals.settings
    });
    return reply(200, { ok: true, message: 'Subscribed. Thank you!' }, 'ok');
  } catch (err) {
    if (String(err.code || '').startsWith('SQLITE_CONSTRAINT')) {
      return reply(200, { ok: true, message: 'You are already subscribed.' }, 'ok');
    }
    console.error('Newsletter failed:', err);
    return reply(500, { ok: false, message: 'Something went wrong.' }, 'error');
  }
});

/* ---------- Volunteer POST ---------- */
app.post('/volunteer', volunteerLimiter, (req, res) => {
  const body = req.body || {};
  const clean = {
    name: String(body.name || '').trim().slice(0, 120),
    email: String(body.email || '').trim().toLowerCase().slice(0, 180),
    phone: String(body.phone || '').trim().slice(0, 40),
    availability: String(body.avail || 'flexible').trim(),
    message: String(body.message || '').trim().slice(0, 2000)
  };
  let skills = body.skills;
  if (!skills) skills = [];
  if (!Array.isArray(skills)) skills = [skills];
  skills = skills.filter(s => typeof s === 'string').slice(0, 10);
  const errors = [];
  if (clean.name.length < 2) errors.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) errors.push('email');
  if (!['weekdays','weekends','flexible'].includes(clean.availability)) clean.availability = 'flexible';
  if (errors.length) return res.status(400).render('get-involved', {
    title: 'Get involved — ' + res.locals.settings['brand.name'], description: 'Placeholder.',
    volunteered: false, volunteerError: 'Please check the highlighted fields and try again.', volunteerErrors: errors,
    volunteerForm: { ...clean, skills }, faqs: content.getPublished('faqs')
  });

  try {
    const id = db.saveVolunteerApplication({
      name: clean.name, email: clean.email, phone: clean.phone,
      skills: JSON.stringify(skills), availability: clean.availability,
      message: clean.message, ip: req.ip, userAgent: req.get('user-agent') || ''
    });
    notifications.onVolunteer({
      volunteer: { ...clean, id, skills: JSON.stringify(skills) },
      settings: res.locals.settings,
      baseUrl: requestBaseUrl(req)
    });
    return res.redirect('/get-involved?volunteered=1#volunteer');
  } catch (err) {
    console.error('Volunteer failed:', err);
    return res.status(500).render('get-involved', {
      title: 'Get involved — ' + res.locals.settings['brand.name'], description: 'Placeholder.',
      volunteered: false, volunteerError: 'Something went wrong. Please try again.', volunteerErrors: [],
      volunteerForm: { ...clean, skills }, faqs: content.getPublished('faqs')
    });
  }
});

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

app.get('/admin/login', (req, res) => {
  if (req.session && req.session.adminId) return res.redirect('/admin');
  res.render('admin/login', {
    layout: false, title: 'Admin sign in — ' + res.locals.settings['brand.name'],
    error: null, username: '', next: typeof req.query.next === 'string' ? req.query.next : '/admin'
  });
});

const DUMMY_HASH = '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234';

app.post('/admin/login', loginLimiter, (req, res) => {
  const body = req.body || {};
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  let nextUrl = typeof body.next === 'string' ? body.next : '/admin';
  if (!nextUrl.startsWith('/') || nextUrl.startsWith('//')) nextUrl = '/admin';
  const renderError = (message, status) => res.status(status).render('admin/login', {
    layout: false, title: 'Admin sign in — ' + res.locals.settings['brand.name'],
    error: message, username, next: nextUrl
  });
  if (!username || !password) return renderError('Enter both username and password.', 400);
  const admin = db.getAdminByUsername(username);
  const hash = admin ? admin.password_hash : DUMMY_HASH;
  bcrypt.compare(password, hash).then(function (match) {
    if (!admin || !match) return renderError('Incorrect username or password.', 401);
    req.session.adminId = admin.id;
    req.session.username = admin.username;
    req.session.displayName = admin.display_name || admin.username;
    req.session.save(function (err) {
      if (err) { console.error(err); return renderError('Could not sign you in.', 500); }
      db.updateAdminLastLogin(admin.id);
      return res.redirect(nextUrl);
    });
  }).catch(function (err) {
    console.error('Login error:', err);
    return renderError('Something went wrong.', 500);
  });
});

app.post('/admin/logout', (req, res) => {
  req.session.destroy(function (err) {
    if (err) console.error(err);
    res.clearCookie('tv.sid');
    return res.redirect('/admin/login');
  });
});

/* ============================================================
   ADMIN — DASHBOARD
   ============================================================ */
app.get('/admin', requireAuth, (req, res) => {
  const trend = db.weeklyTrend();
  res.render('admin/dashboard', {
    layout: false, title: 'Dashboard — ' + res.locals.settings['brand.name'] + ' Admin',
    stats: {
      contacts: db.countMessages(), unread: db.countUnreadMessages(),
      volunteers: db.countVolunteers(), newVols: db.countNewVolunteers(),
      subscribers: db.countSubscribers(), admins: db.countAdmins()
    },
    trend,
    chartData: { timeline: db.submissionsByDay(30), subjects: db.subjectBreakdown(), weekly: db.weeklyPattern() },
    recentMessages: db.recentMessages(5),
    recentVolunteers: db.recentVolunteers(5)
  });
});

/* ============================================================
   ADMIN — MESSAGES
   ============================================================ */
const PER_PAGE = 20;
app.get('/admin/messages', requireAuth, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const total = db.countMessagesFiltered({ q });
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = db.listMessages({ q, page: safePage, perPage: PER_PAGE });
  res.render('admin/messages', {
    layout: false, title: 'Messages — Admin', messages: rows, q,
    pagination: { page: safePage, perPage: PER_PAGE, total, totalPages }
  });
});
app.get('/admin/messages/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.redirect('/admin/messages');
  const msg = db.getMessage(id);
  if (!msg) { req.session.flash = { type: 'error', text: 'Message not found.' }; return res.redirect('/admin/messages'); }
  if (!msg.read_at) db.markMessageRead(id);
  res.render('admin/message-view', { layout: false, title: 'Message — Admin', msg });
});
app.post('/admin/messages/:id/delete', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (id) db.deleteMessage(id);
  req.session.flash = { type: 'success', text: 'Message deleted.' };
  res.redirect(safeBack(req.body.back, '/admin/messages'));
});

/* ============================================================
   ADMIN — VOLUNTEERS
   ============================================================ */
app.get('/admin/volunteers', requireAuth, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const status = String(req.query.status || '').trim();
  const total = db.countVolunteersFiltered({ q, status });
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = db.listVolunteers({ q, status, page: safePage, perPage: PER_PAGE });
  res.render('admin/volunteers', {
    layout: false, title: 'Volunteers — Admin', volunteers: rows, q, status,
    validStatuses: db.VALID_STATUSES,
    pagination: { page: safePage, perPage: PER_PAGE, total, totalPages }
  });
});
app.get('/admin/volunteers/:id', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.redirect('/admin/volunteers');
  const v = db.getVolunteer(id);
  if (!v) { req.session.flash = { type: 'error', text: 'Application not found.' }; return res.redirect('/admin/volunteers'); }
  try { v.skillsArray = v.skills ? JSON.parse(v.skills) : []; } catch (_) { v.skillsArray = []; }
  res.render('admin/volunteer-view', { layout: false, title: 'Volunteer — Admin', v, validStatuses: db.VALID_STATUSES });
});
app.post('/admin/volunteers/:id/status', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const status = String((req.body && req.body.status) || '').trim();
  if (id && db.VALID_STATUSES.includes(status)) {
    db.updateVolunteerStatus(id, status);
    req.session.flash = { type: 'success', text: 'Status updated.' };
  }
  res.redirect('/admin/volunteers/' + id);
});
app.post('/admin/volunteers/:id/delete', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (id) db.deleteVolunteer(id);
  req.session.flash = { type: 'success', text: 'Application deleted.' };
  res.redirect(safeBack(req.body.back, '/admin/volunteers'));
});

/* ============================================================
   ADMIN — SUBSCRIBERS
   ============================================================ */
app.get('/admin/subscribers', requireAuth, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || '').trim().slice(0, 100);
  const total = db.countSubscribersFiltered({ q });
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = db.listSubscribers({ q, page: safePage, perPage: PER_PAGE });
  res.render('admin/subscribers', {
    layout: false, title: 'Subscribers — Admin', subscribers: rows, q,
    pagination: { page: safePage, perPage: PER_PAGE, total, totalPages }
  });
});
app.get('/admin/subscribers.csv', requireAuth, (req, res) => {
  const rows = db.allSubscribers();
  const esc = (v) => {
    const s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const header = 'id,email,confirmed,created_at\n';
  const body = rows.map(r => [r.id, esc(r.email), r.confirmed, esc(r.created_at)].join(',')).join('\n');
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="subscribers-' + stamp + '.csv"');
  res.send(header + body);
});
app.post('/admin/subscribers/:id/delete', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (id) db.deleteSubscriber(id);
  req.session.flash = { type: 'success', text: 'Subscriber removed.' };
  res.redirect(safeBack(req.body.back, '/admin/subscribers'));
});

/* ============================================================
   ADMIN — CONTENT
   ============================================================ */
app.get('/admin/content/:entity', requireAuth, (req, res) => {
  const cfg = content.getConfig(req.params.entity);
  if (!cfg) { req.session.flash = { type: 'error', text: 'Content type not found.' }; return res.redirect('/admin'); }
  res.render('admin/content-list', {
    layout: false, title: cfg.plural + ' — Admin',
    entity: req.params.entity, cfg, items: content.listItems(req.params.entity)
  });
});

app.get('/admin/content/:entity/new', requireAuth, (req, res) => {
  const cfg = content.getConfig(req.params.entity);
  if (!cfg) return res.redirect('/admin');
  res.render('admin/content-form', {
    layout: false, title: 'New ' + cfg.singular.toLowerCase() + ' — Admin',
    entity: req.params.entity, cfg, mode: 'new', item: null, error: null, values: {}
  });
});

app.post('/admin/content/:entity/new', requireAuth, (req, res) => {
  const cfg = content.getConfig(req.params.entity);
  if (!cfg) return res.redirect('/admin');
  const values = {};
  cfg.fields.forEach(f => { values[f.key] = req.body[f.key] !== undefined ? req.body[f.key] : (f.type === 'checkbox' ? 0 : ''); });
  const missing = cfg.fields.filter(f => f.required && !String(values[f.key] || '').trim());
  if (missing.length) return res.status(400).render('admin/content-form', {
    layout: false, title: 'New ' + cfg.singular.toLowerCase() + ' — Admin',
    entity: req.params.entity, cfg, mode: 'new', item: null, values,
    error: 'Please fill in: ' + missing.map(f => f.label).join(', ')
  });
  try {
    content.createItem(req.params.entity, values);
    req.session.flash = { type: 'success', text: cfg.singular + ' created.' };
    res.redirect('/admin/content/' + req.params.entity);
  } catch (err) {
    console.error(err);
    return res.status(500).render('admin/content-form', {
      layout: false, title: 'New ' + cfg.singular.toLowerCase() + ' — Admin',
      entity: req.params.entity, cfg, mode: 'new', item: null, values, error: 'Something went wrong. Please try again.'
    });
  }
});

app.get('/admin/content/:entity/:id/edit', requireAuth, (req, res) => {
  const cfg = content.getConfig(req.params.entity);
  const id = parseInt(req.params.id, 10);
  if (!cfg || !id) return res.redirect('/admin/content/' + req.params.entity);
  const item = content.getItem(req.params.entity, id);
  if (!item) { req.session.flash = { type: 'error', text: 'Item not found.' }; return res.redirect('/admin/content/' + req.params.entity); }
  res.render('admin/content-form', {
    layout: false, title: 'Edit ' + cfg.singular.toLowerCase() + ' — Admin',
    entity: req.params.entity, cfg, mode: 'edit', item, values: item, error: null
  });
});

app.post('/admin/content/:entity/:id/edit', requireAuth, (req, res) => {
  const cfg = content.getConfig(req.params.entity);
  const id = parseInt(req.params.id, 10);
  if (!cfg || !id) return res.redirect('/admin/content/' + req.params.entity);
  const values = {};
  cfg.fields.forEach(f => { values[f.key] = req.body[f.key] !== undefined ? req.body[f.key] : (f.type === 'checkbox' ? 0 : ''); });
  const missing = cfg.fields.filter(f => f.required && !String(values[f.key] || '').trim());
  if (missing.length) return res.status(400).render('admin/content-form', {
    layout: false, title: 'Edit ' + cfg.singular.toLowerCase() + ' — Admin',
    entity: req.params.entity, cfg, mode: 'edit', item: { id }, values,
    error: 'Please fill in: ' + missing.map(f => f.label).join(', ')
  });
  try {
    content.updateItem(req.params.entity, id, values);
    req.session.flash = { type: 'success', text: cfg.singular + ' updated.' };
    res.redirect('/admin/content/' + req.params.entity);
  } catch (err) {
    console.error(err);
    return res.status(500).render('admin/content-form', {
      layout: false, title: 'Edit ' + cfg.singular.toLowerCase() + ' — Admin',
      entity: req.params.entity, cfg, mode: 'edit', item: { id }, values, error: 'Something went wrong. Please try again.'
    });
  }
});

app.post('/admin/content/:entity/:id/delete', requireAuth, (req, res) => {
  const cfg = content.getConfig(req.params.entity);
  const id = parseInt(req.params.id, 10);
  if (cfg && id) {
    content.deleteItem(req.params.entity, id);
    req.session.flash = { type: 'success', text: cfg.singular + ' deleted.' };
  }
  res.redirect('/admin/content/' + req.params.entity);
});

app.post('/admin/content/:entity/:id/move', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const dir = String(req.body.direction || '');
  if (id && (dir === 'up' || dir === 'down')) content.moveItem(req.params.entity, id, dir);
  res.redirect('/admin/content/' + req.params.entity);
});

app.post('/admin/content/:entity/:id/toggle', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (id) content.togglePublished(req.params.entity, id);
  res.redirect('/admin/content/' + req.params.entity);
});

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
  'notifications.contactConfirm','notifications.volunteerConfirm','notifications.subscriberWelcome'
];
const CHECKBOX_SETTING_KEYS = ['notifications.contactConfirm', 'notifications.volunteerConfirm', 'notifications.subscriberWelcome'];

app.get('/admin/settings', requireAuth, (req, res) => {
  res.render('admin/settings', {
    layout: false, title: 'Site settings — Admin',
    settings: db.getAllSettings(),
    emailStatus: mailer.getStatus()
  });
});

app.post('/admin/settings', requireAuth, (req, res) => {
  const body = req.body || {};
  const updates = {};
  EDITABLE_SETTING_KEYS.forEach(k => {
    const formKey = k.replace(/\./g, '__');
    if (body[formKey] !== undefined) {
      updates[k] = String(body[formKey]).slice(0, 2000);
    } else if (CHECKBOX_SETTING_KEYS.includes(k)) {
      updates[k] = '0';
    }
  });
  db.setSettings(updates);
  req.session.flash = { type: 'success', text: 'Settings saved.' };
  res.redirect('/admin/settings');
});

/* ============================================================
   ADMIN — ADMINS
   ============================================================ */
app.get('/admin/admins', requireAuth, (req, res) => {
  res.render('admin/admins', { layout: false, title: 'Admins — Admin', admins: db.listAdmins() });
});
app.get('/admin/admins/new', requireAuth, (req, res) => {
  res.render('admin/admin-new', { layout: false, title: 'New admin — Admin', error: null, form: { username: '', displayName: '' } });
});
app.post('/admin/admins/new', requireAuth, (req, res) => {
  const body = req.body || {};
  const username = String(body.username || '').trim().toLowerCase();
  const displayName = String(body.displayName || '').trim().slice(0, 80);
  const password = String(body.password || '');
  const confirm = String(body.confirm || '');
  const fail = (msg) => res.status(400).render('admin/admin-new', {
    layout: false, title: 'New admin — Admin', error: msg, form: { username, displayName }
  });
  if (username.length < 3 || !/^[a-z0-9_.-]+$/.test(username)) return fail('Username must be 3+ chars using letters, numbers, dot, dash or underscore.');
  if (db.getAdminByUsername(username)) return fail('That username is already taken.');
  if (password.length < 8) return fail('Password must be at least 8 characters.');
  if (password !== confirm) return fail('Passwords do not match.');
  try {
    const hash = bcrypt.hashSync(password, 12);
    db.createAdmin({ username, passwordHash: hash, displayName: displayName || username });
    req.session.flash = { type: 'success', text: 'Admin "' + username + '" created.' };
    res.redirect('/admin/admins');
  } catch (err) {
    console.error(err);
    return fail('Something went wrong. Please try again.');
  }
});
app.post('/admin/admins/:id/delete', requireAuth, (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.redirect('/admin/admins');
  if (id === req.session.adminId) { req.session.flash = { type: 'error', text: 'You cannot delete your own account.' }; return res.redirect('/admin/admins'); }
  if (db.countAdmins() <= 1) { req.session.flash = { type: 'error', text: 'Cannot delete the last admin.' }; return res.redirect('/admin/admins'); }
  db.deleteAdmin(id);
  req.session.flash = { type: 'success', text: 'Admin removed.' };
  res.redirect('/admin/admins');
});

/* ---------- Static / 404 / Error ---------- */
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

app.use((req, res) => {
  res.status(404).render('404', { title: 'Page not found — ' + res.locals.settings['brand.name'], description: 'The address may have changed.' });
});

app.use((err, req, res, next) => {
  console.error(err);
  const isProd = process.env.NODE_ENV === 'production';
  res.status(500).render('error', { title: 'Something went wrong — Terra Verde', description: 'An unexpected error occurred.', message: isProd ? 'Something went wrong.' : err.message });
});

/* ---------- Async startup ---------- */
let server;

async function start() {
  await mailer.init();
  server = app.listen(PORT, () => {
    console.log(`\n  Terra Verde running at http://localhost:${PORT}\n`);
  });
}

function shutdown(signal) {
  console.log(`\n${signal} received — shutting down cleanly...`);
  if (!server) return process.exit(0);
  server.close(() => { try { db.db.close(); } catch (_) {} process.exit(0); });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((err) => {
  console.error('Startup failed:', err);
  process.exit(1);
});