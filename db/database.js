'use strict';

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || (process.env.NODE_ENV === 'production' ? '/app/data' : path.join(__dirname, '..', 'data'));
const DB_FILE = process.env.DB_FILE || path.join(DATA_DIR, 'terra-verde.sqlite');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(DB_FILE);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/* ---------- Schema ---------- */
db.exec(`
  CREATE TABLE IF NOT EXISTS contact_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_contact_created_at ON contact_submissions(created_at DESC);

  CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    confirmed INTEGER NOT NULL DEFAULT 0,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_newsletter_created_at ON newsletter_subscribers(created_at DESC);

  CREATE TABLE IF NOT EXISTS volunteer_applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    skills TEXT,
    availability TEXT,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    notes TEXT,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_volunteer_created_at ON volunteer_applications(created_at DESC);

  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT,
    password_hash TEXT NOT NULL,
    display_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login_at TEXT
  );

  CREATE TABLE IF NOT EXISTS admin_sessions (
    sid TEXT PRIMARY KEY,
    session TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON admin_sessions(expires_at);

  CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    ip TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_reset_tokens_expires ON password_reset_tokens(expires_at);
  CREATE INDEX IF NOT EXISTS idx_reset_tokens_admin ON password_reset_tokens(admin_id);

  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER,
    admin_username TEXT,
    action TEXT NOT NULL,
    target_type TEXT,
    target_id TEXT,
    metadata TEXT,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_log(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_audit_admin ON audit_log(admin_id);
  CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action);

  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'forests',
    status TEXT NOT NULL DEFAULT 'active',
    location TEXT,
    description TEXT,
    long_description TEXT,
    slug TEXT,
    progress INTEGER NOT NULL DEFAULT 0,
    progress_label TEXT DEFAULT 'Progress',
    ends_label TEXT DEFAULT '',
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS team_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT,
    bio TEXT,
    avatar_initials TEXT,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS testimonials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quote TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_role TEXT,
    author_initials TEXT,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS partners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    logo_url TEXT,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS faqs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS pillars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    link TEXT DEFAULT '/what-we-do',
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

/* ---------- Migrations ---------- */
try { db.exec('ALTER TABLE contact_submissions ADD COLUMN read_at TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE volunteer_applications ADD COLUMN notes TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE admin_users ADD COLUMN email TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE projects ADD COLUMN slug TEXT'); } catch (_) {}
try { db.exec('ALTER TABLE projects ADD COLUMN long_description TEXT'); } catch (_) {}

/* Backfill slugs for any project that does not have one yet */
(function backfillProjectSlugs() {
  function slugify(str) {
    return String(str || '')
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80);
  }
  const rows = db.prepare("SELECT id, title FROM projects WHERE slug IS NULL OR slug = ''").all();
  if (!rows.length) return;
  const update = db.prepare('UPDATE projects SET slug = ? WHERE id = ?');
  const exists = db.prepare('SELECT 1 FROM projects WHERE slug = ?');
  const tx = db.transaction(() => {
    rows.forEach(function (p) {
      const base = slugify(p.title) || ('project-' + p.id);
      let slug = base, n = 2;
      while (exists.get(slug)) { slug = base + '-' + n; n++; if (n > 1000) { slug = base + '-' + Date.now(); break; } }
      update.run(slug, p.id);
    });
  });
  tx();
})();

try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug)'); } catch (_) {}

/* ---------- Helpers ---------- */
function seedIfEmpty(table, rows) {
  const n = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  if (n > 0) return;
  const tx = db.transaction(() => {
    rows.forEach((row, i) => {
      const r = Object.assign({ ordering: i + 1 }, row);
      const cols = Object.keys(r);
      const placeholders = cols.map(c => '@' + c);
      db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders.join(', ')})`).run(r);
    });
  });
  tx();
}

/* ---------- Seeds ---------- */
seedIfEmpty('pillars', [
  { title: 'Forests & trees', description: 'Placeholder — native tree nurseries, reforestation, and long-term care for young woodlands.', link: '/what-we-do' },
  { title: 'Swamps & wetlands', description: 'Placeholder — protecting peatlands, marsh corridors, and the water systems they sustain.', link: '/what-we-do' },
  { title: 'Land & soil', description: 'Placeholder — restoring degraded ground, erosion control, and soil health for food security.', link: '/what-we-do' },
  { title: 'Wildlife & habitat', description: 'Placeholder — habitat corridors, species monitoring, and coexistence with local farmers.', link: '/what-we-do' }
]);

seedIfEmpty('team_members', [
  { name: 'Placeholder Name', role: 'Executive Director', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' },
  { name: 'Placeholder Name', role: 'Field Ecologist', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' },
  { name: 'Placeholder Name', role: 'Community Coordinator', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' },
  { name: 'Placeholder Name', role: 'Communications Lead', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' }
]);

seedIfEmpty('testimonials', [
  { quote: 'Placeholder testimonial. Replace with a quote from a community member, partner, or volunteer describing the impact in their own words.', author_name: 'Placeholder Name', author_role: 'Community partner', author_initials: 'PN' }
]);

seedIfEmpty('partners', [
  { name: 'Partner logo' }, { name: 'Partner logo' }, { name: 'Partner logo' }, { name: 'Partner logo' }, { name: 'Partner logo' }
]);

seedIfEmpty('faqs', [
  { question: 'Is my donation tax-deductible?', answer: 'Placeholder answer — describe the registration status, jurisdiction, and how a receipt is issued.' },
  { question: 'Where does my money actually go?', answer: 'Placeholder answer — break down spending across field work, nurseries, monitoring, and operations, with percentages.' },
  { question: 'Can I visit the projects I support?', answer: 'Placeholder answer — describe visiting opportunities, what\'s involved, and any restrictions.' },
  { question: 'Do I need experience to volunteer?', answer: 'Placeholder answer — explain that no experience is required for most tasks and that training is provided.' },
  { question: 'Can my company match my donation?', answer: 'Placeholder answer — describe the matching-gift process and how to claim it.' },
  { question: 'How do I cancel or change a monthly gift?', answer: 'Placeholder answer — describe the self-serve portal and the support email if they need help.' }
]);

seedIfEmpty('projects', [
  { title: 'Northern Forest Corridor', slug: 'northern-forest-corridor', category: 'forests', status: 'active', location: 'Northern Highlands', description: 'Placeholder — brief description of what the project does and who it involves.', long_description: "Placeholder full story. This is where the client explains what the project is, why it matters, which communities are leading it, and what the first year of work has taught them.\n\nReplace this with real narrative copy — a couple of paragraphs describing the landscape, the species involved, the planting method, and the people on the ground. Don't worry about length; two to four short paragraphs is ideal.", progress: 62, progress_label: 'Trees planted', ends_label: 'Ends Dec 2026' },
  { title: 'Papyrus Wetland Recovery', slug: 'papyrus-wetland-recovery', category: 'wetlands', status: 'active', location: 'Lake Zone', description: 'Placeholder — brief description of the wetland recovery and community involvement.', long_description: "Placeholder full story. Explain how the wetland was identified, what the community agreements look like, and how water quality is monitored.\n\nAdd photographs, quotes, or data — whatever makes the case feel real.", progress: 45, progress_label: 'Area restored', ends_label: 'Ends Jun 2026' },
  { title: 'Terraced Drylands Initiative', slug: 'terraced-drylands-initiative', category: 'drylands', status: 'ongoing', location: 'Northern Drylands', description: 'Placeholder — brief description of terracing, water harvesting, and farmer partners.', long_description: "Placeholder full story. Describe the terracing method, the water-harvesting structures, and the farmer training that underpins the work.", progress: 88, progress_label: 'Hectares restored', ends_label: 'Ends Mar 2026' },
  { title: 'Eastern Wildlife Corridor', slug: 'eastern-wildlife-corridor', category: 'wildlife', status: 'ongoing', location: 'Eastern Corridor', description: 'Placeholder — brief description of corridor mapping and species monitoring.', long_description: "Placeholder full story. Describe the species being monitored, the mapping process, and how coexistence with farmers is handled.", progress: 25, progress_label: 'Corridor mapped', ends_label: 'Ends Aug 2027' },
  { title: 'Old Growth Protection', slug: 'old-growth-protection', category: 'forests', status: 'completed', location: 'Southern Highlands', description: 'Placeholder — brief description of the completed protection agreement.', long_description: "Placeholder full story. Describe the agreement, the hectares now protected, and what long-term care looks like.", progress: 100, progress_label: 'Hectares protected', ends_label: 'Completed 2024' },
  { title: 'Water Quality Network', slug: 'water-quality-network', category: 'wetlands', status: 'active', location: 'Lake Zone', description: 'Placeholder — brief description of the water-quality monitoring program.', long_description: "Placeholder full story. Describe the monitoring sites, the parameters tested, and how results are shared publicly.", progress: 30, progress_label: 'Sites monitored', ends_label: 'Ongoing' },
  { title: 'Farmer Agroforestry Program', slug: 'farmer-agroforestry-program', category: 'drylands', status: 'ongoing', location: 'Northern Drylands', description: 'Placeholder — brief description of farmer-led agroforestry and training.', long_description: "Placeholder full story. Describe the species mix, the training curriculum, and how farmers measure success.", progress: 55, progress_label: 'Farmers enrolled', ends_label: 'Ends Nov 2026' },
  { title: 'Community Nursery Expansion', slug: 'community-nursery-expansion', category: 'forests', status: 'completed', location: 'Central Highlands', description: 'Placeholder — brief description of the completed nursery build-out.', long_description: "Placeholder full story. Describe the nursery capacity, the species now grown locally, and the training delivered.", progress: 100, progress_label: 'Capacity added', ends_label: 'Completed 2024' }
]);

/* ---------- Site Settings ---------- */
const DEFAULT_SETTINGS = {
  'brand.name': 'Terra Verde',
  'brand.tagline': 'Environment & Nature',
  'hero.eyebrow': 'Placeholder tagline — protecting what keeps us alive',
  'hero.title': 'Where forests breathe, life takes root.',
  'hero.emphasis': 'life',
  'hero.lede': "Placeholder introduction. Replace with the client's real opening statement — two or three sentences describing who they are, the landscapes they protect, and why it matters to the people who live near them.",
  'stat1.num': '128000', 'stat1.suffix': '+', 'stat1.label': 'Placeholder — trees planted',
  'stat2.num': '4200',   'stat2.suffix': '',  'stat2.label': 'Placeholder — hectares restored',
  'stat3.num': '36',     'stat3.suffix': '',  'stat3.label': 'Placeholder — wetlands protected',
  'stat4.num': '12500',  'stat4.suffix': '+', 'stat4.label': 'Placeholder — volunteers engaged',
  'impact1.num': '92',   'impact1.suffix': '%', 'impact1.label': 'Placeholder — seedling survival',
  'impact2.num': '48',   'impact2.suffix': '',  'impact2.label': 'Placeholder — partner communities',
  'impact3.num': '17',   'impact3.suffix': '',  'impact3.label': 'Placeholder — native species',
  'impact4.num': '6100', 'impact4.suffix': 't', 'impact4.label': 'Placeholder — carbon stored',
  'contact.email': 'hello@example.org',
  'contact.phone': '+256 000 000 000',
  'contact.address1': '14 Forest Road',
  'contact.address2': 'Placeholder District, Placeholder City',
  'contact.address3': 'Placeholder Country',
  'contact.hours': 'Mon – Fri, 9:00 – 17:00',
  'social.facebook': '#',
  'social.twitter': '#',
  'social.instagram': '#',
  'social.linkedin': '#',
  'footer.description': 'Placeholder — a short description of the organisation, its location, and its registration details if required.',
  'notifications.email': 'hello@example.org',
  'notifications.fromName': 'Terra Verde',
  'notifications.fromEmail': 'no-reply@terraverde.local',
  'notifications.contactConfirm': '1',
  'notifications.volunteerConfirm': '1',
  'notifications.subscriberWelcome': '1'
};

const getSettingStmt = db.prepare('SELECT value FROM site_settings WHERE key = ?');
const upsertSettingStmt = db.prepare(`
  INSERT INTO site_settings (key, value) VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
`);
const seedSettings = db.transaction(() => {
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!getSettingStmt.get(key)) upsertSettingStmt.run(key, DEFAULT_SETTINGS[key]);
  }
});
seedSettings();

function getSetting(key) {
  const row = getSettingStmt.get(key);
  return row ? row.value : (DEFAULT_SETTINGS[key] || null);
}
function getAllSettings() {
  const rows = db.prepare('SELECT key, value FROM site_settings').all();
  const out = Object.assign({}, DEFAULT_SETTINGS);
  rows.forEach(r => { out[r.key] = r.value; });
  return out;
}
function setSettings(obj) {
  const tx = db.transaction(() => {
    for (const [key, value] of Object.entries(obj)) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) {
        upsertSettingStmt.run(key, String(value == null ? '' : value));
      }
    }
  });
  tx();
}

/* ---------- Contact ---------- */
const insertContact = db.prepare(`
  INSERT INTO contact_submissions (name, email, subject, message, ip, user_agent)
  VALUES (@name, @email, @subject, @message, @ip, @userAgent)
`);
function saveContactSubmission({ name, email, subject, message, ip, userAgent }) {
  return insertContact.run({ name, email, subject, message, ip, userAgent }).lastInsertRowid;
}
function countMessages() { return db.prepare('SELECT COUNT(*) AS n FROM contact_submissions').get().n; }
function countUnreadMessages() { return db.prepare('SELECT COUNT(*) AS n FROM contact_submissions WHERE read_at IS NULL').get().n; }
function listMessages({ q, page, perPage }) {
  const search = (q || '').trim().slice(0, 100);
  const offset = (page - 1) * perPage;
  if (search) {
    const like = '%' + search + '%';
    return db.prepare(`
      SELECT id, name, email, subject, substr(message, 1, 120) AS snippet, read_at, created_at
      FROM contact_submissions WHERE name LIKE ? OR email LIKE ? OR subject LIKE ? OR message LIKE ?
      ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).all(like, like, like, like, perPage, offset);
  }
  return db.prepare(`
    SELECT id, name, email, subject, substr(message, 1, 120) AS snippet, read_at, created_at
    FROM contact_submissions ORDER BY created_at DESC LIMIT ? OFFSET ?
  `).all(perPage, offset);
}
function countMessagesFiltered({ q }) {
  const search = (q || '').trim().slice(0, 100);
  if (!search) return countMessages();
  const like = '%' + search + '%';
  return db.prepare(`SELECT COUNT(*) AS n FROM contact_submissions WHERE name LIKE ? OR email LIKE ? OR subject LIKE ? OR message LIKE ?`).get(like, like, like, like).n;
}
function getMessage(id) { return db.prepare('SELECT * FROM contact_submissions WHERE id = ?').get(id); }
function markMessageRead(id) { return db.prepare("UPDATE contact_submissions SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL").run(id); }
function deleteMessage(id) { return db.prepare('DELETE FROM contact_submissions WHERE id = ?').run(id); }

/* ---------- Newsletter ---------- */
const insertNewsletter = db.prepare(`INSERT INTO newsletter_subscribers (email, ip, user_agent) VALUES (@email, @ip, @userAgent)`);
function saveNewsletterSubscriber({ email, ip, userAgent }) {
  return insertNewsletter.run({ email, ip, userAgent }).lastInsertRowid;
}
function countSubscribers() { return db.prepare('SELECT COUNT(*) AS n FROM newsletter_subscribers').get().n; }
function countSubscribersFiltered({ q }) {
  const search = (q || '').trim().slice(0, 100);
  if (!search) return countSubscribers();
  return db.prepare('SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE email LIKE ?').get('%' + search + '%').n;
}
function listSubscribers({ q, page, perPage }) {
  const search = (q || '').trim().slice(0, 100);
  const offset = (page - 1) * perPage;
  if (search) {
    return db.prepare(`SELECT id, email, confirmed, created_at FROM newsletter_subscribers WHERE email LIKE ? ORDER BY created_at DESC LIMIT ? OFFSET ?`).all('%' + search + '%', perPage, offset);
  }
  return db.prepare(`SELECT id, email, confirmed, created_at FROM newsletter_subscribers ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(perPage, offset);
}
function allSubscribers() { return db.prepare('SELECT id, email, confirmed, created_at FROM newsletter_subscribers ORDER BY created_at DESC').all(); }
function deleteSubscriber(id) { return db.prepare('DELETE FROM newsletter_subscribers WHERE id = ?').run(id); }

/* ---------- Volunteer ---------- */
const insertVolunteer = db.prepare(`
  INSERT INTO volunteer_applications (name, email, phone, skills, availability, message, ip, user_agent)
  VALUES (@name, @email, @phone, @skills, @availability, @message, @ip, @userAgent)
`);
function saveVolunteerApplication({ name, email, phone, skills, availability, message, ip, userAgent }) {
  return insertVolunteer.run({ name, email, phone, skills, availability, message, ip, userAgent }).lastInsertRowid;
}
function countVolunteers() { return db.prepare('SELECT COUNT(*) AS n FROM volunteer_applications').get().n; }
function countNewVolunteers() { return db.prepare("SELECT COUNT(*) AS n FROM volunteer_applications WHERE status = 'new'").get().n; }
const VALID_STATUSES = ['new', 'contacted', 'scheduled', 'done'];
function listVolunteers({ q, status, page, perPage }) {
  const search = (q || '').trim().slice(0, 100);
  const statusFilter = VALID_STATUSES.includes(status) ? status : null;
  const offset = (page - 1) * perPage;
  const clauses = []; const params = [];
  if (search) { clauses.push('(name LIKE ? OR email LIKE ? OR message LIKE ?)'); const like = '%' + search + '%'; params.push(like, like, like); }
  if (statusFilter) { clauses.push('status = ?'); params.push(statusFilter); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  params.push(perPage, offset);
  return db.prepare(`SELECT id, name, email, availability, status, created_at FROM volunteer_applications ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params);
}
function countVolunteersFiltered({ q, status }) {
  const search = (q || '').trim().slice(0, 100);
  const statusFilter = VALID_STATUSES.includes(status) ? status : null;
  const clauses = []; const params = [];
  if (search) { clauses.push('(name LIKE ? OR email LIKE ? OR message LIKE ?)'); const like = '%' + search + '%'; params.push(like, like, like); }
  if (statusFilter) { clauses.push('status = ?'); params.push(statusFilter); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  return db.prepare(`SELECT COUNT(*) AS n FROM volunteer_applications ${where}`).get(...params).n;
}
function getVolunteer(id) { return db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(id); }
function deleteVolunteer(id) { return db.prepare('DELETE FROM volunteer_applications WHERE id = ?').run(id); }
function updateVolunteerStatus(id, status) {
  if (!VALID_STATUSES.includes(status)) return { changes: 0 };
  return db.prepare('UPDATE volunteer_applications SET status = ? WHERE id = ?').run(status, id);
}

/* ---------- Admin ---------- */
const insertAdmin = db.prepare(`
  INSERT INTO admin_users (username, email, password_hash, display_name)
  VALUES (@username, @email, @passwordHash, @displayName)
`);
function createAdmin({ username, email, passwordHash, displayName }) {
  return insertAdmin.run({
    username,
    email: email ? String(email).trim().toLowerCase().slice(0, 180) : null,
    passwordHash,
    displayName: displayName || username
  }).lastInsertRowid;
}
function getAdminByUsername(u) {
  return db.prepare('SELECT * FROM admin_users WHERE username = ?').get(u);
}
function getAdminByEmail(e) {
  return db.prepare('SELECT * FROM admin_users WHERE email = ?').get(e);
}
function getAdminById(id) {
  return db.prepare('SELECT id, username, email, display_name, created_at, last_login_at FROM admin_users WHERE id = ?').get(id);
}
function listAdmins() {
  return db.prepare('SELECT id, username, email, display_name, created_at, last_login_at FROM admin_users ORDER BY created_at ASC').all();
}
function countAdmins() {
  return db.prepare('SELECT COUNT(*) AS n FROM admin_users').get().n;
}
function deleteAdmin(id) {
  return db.prepare('DELETE FROM admin_users WHERE id = ?').run(id);
}
function updateAdminLastLogin(id) {
  return db.prepare("UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?").run(id);
}
function updateAdminPassword(id, passwordHash) {
  return db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
}

/* ---------- Password reset tokens ---------- */
function createResetToken({ adminId, tokenHash, expiresAt, ip }) {
  /* Invalidate any existing unused tokens for this admin */
  db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE admin_id = ? AND used = 0').run(adminId);
  return db.prepare(`
    INSERT INTO password_reset_tokens (admin_id, token_hash, expires_at, ip)
    VALUES (?, ?, ?, ?)
  `).run(adminId, tokenHash, expiresAt, ip || null).lastInsertRowid;
}
function getResetToken(tokenHash) {
  return db.prepare(`
    SELECT * FROM password_reset_tokens
    WHERE token_hash = ? AND used = 0 AND expires_at > ?
  `).get(tokenHash, Date.now());
}
function markResetTokenUsed(id) {
  return db.prepare('UPDATE password_reset_tokens SET used = 1 WHERE id = ?').run(id);
}
function cleanupExpiredResetTokens() {
  return db.prepare('DELETE FROM password_reset_tokens WHERE expires_at < ?').run(Date.now());
}

/* ---------- Audit log ---------- */
const insertAudit = db.prepare(`
  INSERT INTO audit_log (admin_id, admin_username, action, target_type, target_id, metadata, ip, user_agent)
  VALUES (@adminId, @adminUsername, @action, @targetType, @targetId, @metadata, @ip, @userAgent)
`);
function recordAudit({ adminId, adminUsername, action, targetType, targetId, metadata, ip, userAgent }) {
  try {
    return insertAudit.run({
      adminId: adminId || null,
      adminUsername: adminUsername || null,
      action: String(action).slice(0, 80),
      targetType: targetType ? String(targetType).slice(0, 40) : null,
      targetId: targetId != null ? String(targetId).slice(0, 40) : null,
      metadata: metadata ? JSON.stringify(metadata).slice(0, 4000) : null,
      ip: ip || null,
      userAgent: userAgent ? String(userAgent).slice(0, 400) : null
    }).lastInsertRowid;
  } catch (err) {
    console.error('Audit log write failed:', err);
    return null;
  }
}
function listAudit({ action, admin, page, perPage }) {
  const offset = (page - 1) * perPage;
  const clauses = [];
  const params = [];
  if (action) { clauses.push('action = ?'); params.push(action); }
  if (admin)  { clauses.push('admin_username = ?'); params.push(admin); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  params.push(perPage, offset);
  return db.prepare(`SELECT * FROM audit_log ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...params);
}
function countAudit({ action, admin }) {
  const clauses = [];
  const params = [];
  if (action) { clauses.push('action = ?'); params.push(action); }
  if (admin)  { clauses.push('admin_username = ?'); params.push(admin); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  return db.prepare(`SELECT COUNT(*) AS n FROM audit_log ${where}`).get(...params).n;
}
function listAuditActions() {
  return db.prepare('SELECT DISTINCT action FROM audit_log ORDER BY action ASC').all().map(r => r.action);
}

/* ---------- Dashboard charts ---------- */
function submissionsByDay(days) {
  days = Math.min(Math.max(days | 0, 1), 90);
  const result = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    result.push({ date: d.toISOString().slice(0, 10), label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), messages: 0, volunteers: 0, subscribers: 0 });
  }
  const startDate = result[0].date;
  const map = {};
  result.forEach(r => { map[r.date] = r; });
  db.prepare(`SELECT date(created_at) AS d, COUNT(*) AS n FROM contact_submissions WHERE date(created_at) >= ? GROUP BY d`).all(startDate).forEach(row => { if (map[row.d]) map[row.d].messages = row.n; });
  db.prepare(`SELECT date(created_at) AS d, COUNT(*) AS n FROM volunteer_applications WHERE date(created_at) >= ? GROUP BY d`).all(startDate).forEach(row => { if (map[row.d]) map[row.d].volunteers = row.n; });
  db.prepare(`SELECT date(created_at) AS d, COUNT(*) AS n FROM newsletter_subscribers WHERE date(created_at) >= ? GROUP BY d`).all(startDate).forEach(row => { if (map[row.d]) map[row.d].subscribers = row.n; });
  return result;
}
function subjectBreakdown() { return db.prepare(`SELECT subject, COUNT(*) AS n FROM contact_submissions GROUP BY subject ORDER BY n DESC`).all(); }
function weeklyPattern() {
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const result = days.map(d => ({ day: d, count: 0 }));
  db.prepare(`SELECT strftime('%w', created_at) AS dow, COUNT(*) AS n FROM contact_submissions GROUP BY dow`).all().forEach(row => {
    const idx = parseInt(row.dow, 10);
    if (result[idx]) result[idx].count = row.n;
  });
  return result;
}
function weeklyTrend() {
  const lastWeek = db.prepare(`
    SELECT COUNT(*) AS n FROM (
      SELECT created_at FROM contact_submissions WHERE created_at >= datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM volunteer_applications WHERE created_at >= datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM newsletter_subscribers WHERE created_at >= datetime('now', '-7 days')
    )
  `).get().n;
  const prevWeek = db.prepare(`
    SELECT COUNT(*) AS n FROM (
      SELECT created_at FROM contact_submissions WHERE created_at >= datetime('now', '-14 days') AND created_at < datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM volunteer_applications WHERE created_at >= datetime('now', '-14 days') AND created_at < datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM newsletter_subscribers WHERE created_at >= datetime('now', '-14 days') AND created_at < datetime('now', '-7 days')
    )
  `).get().n;
  const delta = prevWeek > 0 ? Math.round(((lastWeek - prevWeek) / prevWeek) * 100) : (lastWeek > 0 ? 100 : 0);
  return { lastWeek, prevWeek, delta };
}
function recentMessages(limit) { return db.prepare(`SELECT id, name, email, subject, read_at, created_at FROM contact_submissions ORDER BY created_at DESC LIMIT ?`).all(limit || 5); }
function recentVolunteers(limit) { return db.prepare(`SELECT id, name, email, status, created_at FROM volunteer_applications ORDER BY created_at DESC LIMIT ?`).all(limit || 5); }

module.exports = {
  db,
  getSetting, getAllSettings, setSettings,
  saveContactSubmission, countMessages, countUnreadMessages, countMessagesFiltered, listMessages, getMessage, markMessageRead, deleteMessage,
  saveNewsletterSubscriber, countSubscribers, countSubscribersFiltered, listSubscribers, allSubscribers, deleteSubscriber,
  saveVolunteerApplication, countVolunteers, countNewVolunteers, countVolunteersFiltered, listVolunteers, getVolunteer, updateVolunteerStatus, deleteVolunteer, VALID_STATUSES,
  createAdmin, getAdminByUsername, getAdminByEmail, getAdminById, listAdmins, countAdmins, deleteAdmin, updateAdminLastLogin, updateAdminPassword,
  createResetToken, getResetToken, markResetTokenUsed, cleanupExpiredResetTokens,
  recordAudit, listAudit, countAudit, listAuditActions,
  submissionsByDay, subjectBreakdown, weeklyPattern, weeklyTrend, recentMessages, recentVolunteers
};