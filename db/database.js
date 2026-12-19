'use strict';

const path = require('path');
const { createClient } = require('@libsql/client');

/* ============================================================
   DATABASE CONNECTION
   Works with any of these URLs:
     file:./data/terra-verde.sqlite        (local dev)
     libsql://kegra-db-<org>.turso.io      (Turso cloud)
     file:/app/data/terra-verde.sqlite     (Railway with volume)
   ============================================================ */
const DEFAULT_FILE = 'file:' + path.join(__dirname, '..', 'data', 'terra-verde.sqlite');
const DB_URL = process.env.DATABASE_URL || DEFAULT_FILE;
const AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN || undefined;

const db = createClient({
  url: DB_URL,
  authToken: AUTH_TOKEN,
});

/* ============================================================
   SCHEMA (CREATE TABLE IF NOT EXISTS …)
   ============================================================ */
const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS contact_submissions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    ip TEXT,
    user_agent TEXT,
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_contact_created_at ON contact_submissions(created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    confirmed INTEGER NOT NULL DEFAULT 0,
    ip TEXT,
    user_agent TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_newsletter_created_at ON newsletter_subscribers(created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS volunteer_applications (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_volunteer_created_at ON volunteer_applications(created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT,
    password_hash TEXT NOT NULL,
    display_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_login_at TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS admin_sessions (
    sid TEXT PRIMARY KEY,
    session TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_expires ON admin_sessions(expires_at)`,

  `CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS projects (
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
  )`,

  `CREATE TABLE IF NOT EXISTS team_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    role TEXT,
    bio TEXT,
    avatar_initials TEXT,
    photo TEXT DEFAULT NULL,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS testimonials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quote TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_role TEXT,
    author_initials TEXT,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS partners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    logo_url TEXT,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS faqs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS pillars (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    link TEXT DEFAULT '/what-we-do',
    ordering INTEGER NOT NULL DEFAULT 0,
    published INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,

  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    ip TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reset_tokens_expires ON password_reset_tokens(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_reset_tokens_admin ON password_reset_tokens(admin_id)`,

  `CREATE TABLE IF NOT EXISTS audit_log (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_log(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_admin ON audit_log(admin_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_log(action)`,
];

/* ============================================================
   MIGRATIONS (idempotent ALTER TABLE)
   ============================================================ */
const MIGRATION_STATEMENTS = [
  'ALTER TABLE contact_submissions ADD COLUMN read_at TEXT',
  'ALTER TABLE volunteer_applications ADD COLUMN notes TEXT',
  'ALTER TABLE projects ADD COLUMN slug TEXT',
  'ALTER TABLE projects ADD COLUMN long_description TEXT',
  'ALTER TABLE admin_users ADD COLUMN email TEXT',
  'ALTER TABLE team_members ADD COLUMN photo TEXT',
];

/* ============================================================
   SLUG HELPERS (used by backfill)
   ============================================================ */
function slugify(str) {
  return String(str || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

/* ============================================================
   SITE SETTINGS DEFAULTS
   ============================================================ */
const DEFAULT_SETTINGS = {
  'brand.name': 'KEGRA',
  'brand.tagline': 'Keirere Green Africa Agency',
  'hero.eyebrow': 'Collective Participation for Sustainable Development',
  'hero.title': 'Keirere Green Africa Agency',
  'hero.emphasis': 'Green',
  'hero.lede': "KEGRA is an agricultural social enterprise established in 2012 to help rural households in Bushenyi increase incomes through fruit growing, piggery, zero grazing, coffee production, literacy, and environmental protection — while pioneering conservation using indigenous knowledge systems.",
  'stat1.num': '42', 'stat1.suffix': '', 'stat1.label': 'Wetlands conserved and rehabilitated',
  'stat2.num': '8', 'stat2.suffix': '', 'stat2.label': 'Districts reached across Western Uganda',
  'stat3.num': '6100000', 'stat3.suffix': '', 'stat3.label': 'Tree seedlings produced annually',
  'stat4.num': '15', 'stat4.suffix': '+', 'stat4.label': 'Years of hands-on experience',
  'impact1.num': '2000000', 'impact1.suffix': '', 'impact1.label': 'Livelihood crop seedlings per year',
  'impact2.num': '1000000', 'impact2.suffix': '', 'impact2.label': 'Conservation species per year',
  'impact3.num': '2500000', 'impact3.suffix': '', 'impact3.label': 'Soil & water grasses per year',
  'impact4.num': '600000', 'impact4.suffix': '', 'impact4.label': 'Ornamental seedlings per year',
  'contact.email': 'info@kegra.org',
  'contact.phone': '+256 782 242 656',
  'contact.address1': 'Opposite BIMC',
  'contact.address2': 'Bushenyi, Western Region',
  'contact.address3': 'Uganda',
  'contact.hours': '08:00 – 18:00',
  'social.facebook': '#',
  'social.twitter': '#',
  'social.instagram': '#',
  'social.linkedin': '#',
  'footer.description': 'Keirere Green Africa Agency (KEGRA) is an agricultural social enterprise established in 2012, helping rural households in Western Uganda increase incomes through fruit growing, piggery, zero grazing, coffee production, literacy, and environmental conservation.',
  'notifications.email': 'info@kegra.org',
  'notifications.fromName': 'KEGRA',
  'notifications.fromEmail': 'no-reply@kegra.org',
  'notifications.contactConfirm': '1',
  'notifications.volunteerConfirm': '1',
  'notifications.subscriberWelcome': '1',
};

/* ============================================================
   SEED DATA
   ============================================================ */
const SEED_PILLARS = [
  { title: 'Environment Conservation', description: 'Addressing conservation challenges with indigenous knowledge and modern technology — restoring catchments, rehabilitating wetlands, and protecting water sources across Western Uganda.', link: '/what-we-do' },
  { title: 'Food Security & Systems', description: 'A full-time farm support centre providing agro-inputs and training in permaculture, conservation tillage, and post-harvest handling for rural households.', link: '/what-we-do' },
  { title: 'Financial Inclusion', description: 'Skilling youth and women for sustainable agriculture, and supporting access to savings, credit, insurance, and financial literacy.', link: '/what-we-do' },
  { title: 'Wealth Creation', description: 'Producing crop seedlings, strengthening agricultural value chains, and encouraging entrepreneurship among youth and women.', link: '/what-we-do' },
];

const SEED_TEAM = [
  { name: 'Placeholder Name', role: 'Executive Director', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' },
  { name: 'Placeholder Name', role: 'Field Ecologist', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' },
  { name: 'Placeholder Name', role: 'Community Coordinator', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' },
  { name: 'Placeholder Name', role: 'Communications Lead', bio: 'Placeholder — one sentence on their background and role.', avatar_initials: 'PN' },
];

const SEED_TESTIMONIALS = [
  { quote: 'Placeholder testimonial. Replace with a quote from a community member, partner, or volunteer describing the impact in their own words.', author_name: 'Placeholder Name', author_role: 'Community partner', author_initials: 'PN' },
];

const SEED_PARTNERS = [
  { name: 'Acorn.earth' },
  { name: 'UN-REDD Programme' },
  { name: 'MAAIF' },
  { name: 'USAID' },
  { name: 'JESE' },
];

const SEED_FAQS = [
  { question: 'What areas does KEGRA operate in?', answer: 'KEGRA operates from Bushenyi District and across Western Uganda, including Bundibugyo, Kamwenge, Kitagwenda, Ntoroko, Rubirizi, Mitooma and Kabale.' },
  { question: 'Can I buy seedlings from KEGRA?', answer: 'Yes. KEGRA produces 6.1 million seedlings annually across wealth crops (tea, coffee, macadamia, mangoes, Fene, guava, oranges), conservation species (terminalia, grevillea, Prunus africana, macadamia), ornamentals, and soil-water grasses (vetiver, bamboo, Napier). Contact us for availability and pricing.' },
  { question: 'Does KEGRA offer training?', answer: 'Yes. We offer training in permaculture (earth care, people care, fair share), conservation tillage, perma gardens, silage-making, and financial literacy. Training is available both for our members and for partner organisations.' },
  { question: 'How can my organisation partner with KEGRA?', answer: 'Get in touch via our contact form. We work with funders, government agencies, and NGOs on catchment rehabilitation, tree seedling supply, and community mobilisation across Western Uganda.' },
  { question: 'Does KEGRA take on paid consultancies?', answer: 'Yes. KEGRA can be commissioned for slope stabilisation, catchment rehabilitation, tree seedling supply, and community mobilisation — with measurable and enduring results, tailored to your specific landscape.' },
  { question: 'Where can I see KEGRA\'s full track record?', answer: 'Our projects page lists all current and completed assignments, with the client and timeframe for each. You can also contact us directly for a detailed summary.' },
];

const SEED_PROJECTS = [
  { title: 'KEGRA Tree Seedling Nursery Operations', slug: 'kegra-tree-seedling-nursery-operations', category: 'forests', status: 'ongoing', location: 'Bushenyi District', description: 'KEGRA operates a full-time tree seedling nursery in Bushenyi, producing 6.1 million seedlings annually across livelihood crops, conservation species, ornamentals, and soil-water grasses.', long_description: "KEGRA's nursery operations produce 6.1 million seedlings every year across four streams: wealth and livelihood improvement crops (tea, coffee, macadamia, improved mangoes, Fene, guava, improved oranges) at 2 million annually; conservation and sustainable land management species (terminalia, grevillea, Prunus africana, macadamia) at 1 million annually; ornamental and beautification species at 600,000 annually; and soil and water conservation grasses and bamboo (vetiver, bamboo, Napier grass) at 2.5 million annually.", progress: 100, progress_label: 'Nursery capacity', ends_label: 'Ongoing' },
  { title: '42 Wetlands Rehabilitation Programme', slug: '42-wetlands-rehabilitation-programme', category: 'wetlands', status: 'ongoing', location: 'Western Uganda', description: 'Since inception, KEGRA has conserved and rehabilitated 42 wetlands — protecting water sources, restoring catchment vegetation, and training communities in sustainable use.', long_description: "Wetland conservation is central to KEGRA's environment work. Across the catchments of Western Uganda, we have worked with local communities to demarcate and rehabilitate 42 wetlands — restoring natural vegetation, protecting water sources, and creating natural lake-walls and river-walls against seasonal flooding. Community agreements and monitoring ensure the sites remain protected after the project team moves on.", progress: 88, progress_label: 'Target wetlands conserved', ends_label: 'Ongoing' },
  { title: 'Fort Portal–Bundibugyo Road Slope Stabilisation', slug: 'fort-portal-bundibugyo-road-slope-stabilisation', category: 'drylands', status: 'completed', location: 'Bundibugyo', description: 'In 2012–2013, KEGRA grew and established vetiver grass for slope stabilisation along the Fort Portal–Bundibugyo road and mobilised communities on soil-water conservation.', long_description: 'Commissioned by the Uganda National Roads Authority through CROSSROADS, KEGRA established vetiver grass on unstable slopes along the Fort Portal–Bundibugyo road. Work included site assessment, propagation of vetiver planting material at our nursery, planting and monitoring, and community mobilisation on soil-water conservation in the road corridor.', progress: 100, progress_label: 'Slope sections stabilised', ends_label: 'Completed 2013' },
  { title: 'Mpanga River Catchment Erosion Control', slug: 'mpanga-river-catchment-erosion-control', category: 'wetlands', status: 'completed', location: 'Mpanga River Catchment', description: 'In 2013–2014, KEGRA grew vetiver grass for erosion control in the Mpanga river catchment under a partnership with JESE.', long_description: 'Working with Joint Efforts to Save the Environment (JESE), KEGRA propagated and established vetiver grass across erosion hotspots within the Mpanga river catchment. The programme combined physical soil-water conservation structures, biological erosion control, and community training on land management.', progress: 100, progress_label: 'Catchment hotspots treated', ends_label: 'Completed 2014' },
  { title: 'School Fruit Tree Programme', slug: 'school-fruit-tree-programme', category: 'forests', status: 'completed', location: 'Bushenyi, Kabale, Mitooma, Buhweju, Rubirizi', description: 'Between 2016 and 2018, KEGRA supplied and established fruit tree seedlings in schools across five districts under the MAAIF Multi-Sectoral Food and Nutrition Programme.', long_description: 'Under the Ministry of Agriculture, Animal Industry and Fisheries (MAAIF) Multi-Sectoral Food and Nutrition Programme, KEGRA supplied and established fruit tree seedlings at schools in Bushenyi, Kabale, Mitooma, Buhweju, and Rubirizi. The programme combined seedling supply with training in orchard care, giving schools a long-term source of fruit and a living classroom for agricultural education.', progress: 100, progress_label: 'Schools supplied', ends_label: 'Completed 2018' },
  { title: 'Feed the Future Commodity Production', slug: 'feed-the-future-commodity-production', category: 'drylands', status: 'completed', location: 'Western Uganda', description: 'Between 2015 and 2019, KEGRA promoted conservation farming among smallholder bean, maize, and coffee farmers under the USAID Feed the Future programme.', long_description: 'Under the USAID Feed the Future commodity production and marketing project, KEGRA mobilised and trained smallholder farmers in conservation farming across Western Uganda. Work covered soil health, water retention, improved varieties, and post-harvest handling — reaching bean, maize, and coffee growers at scale.', progress: 100, progress_label: 'Farmers engaged', ends_label: 'Completed 2019' },
  { title: 'Tea Seedling Framework Supply', slug: 'tea-seedling-framework-supply', category: 'forests', status: 'completed', location: 'Western Uganda', description: 'Between 2015 and 2018, KEGRA supplied tea seedlings under a three-year framework contract with the National Agricultural Advisory Services.', long_description: 'Through a three-year framework contract with the National Advisory Services (NAADS), KEGRA supplied tea seedlings at scale to support tea estate expansion across Western Uganda. Quality assurance, propagation, and delivery logistics were handled end-to-end from our Bushenyi nursery.', progress: 100, progress_label: 'Seedlings delivered', ends_label: 'Completed 2018' },
  { title: 'Agriculture Cluster Development Project', slug: 'agriculture-cluster-development-project', category: 'drylands', status: 'completed', location: 'Uganda', description: 'In 2019–2022, KEGRA was accredited to supply agricultural inputs under the MAAIF Agriculture Cluster Development Project.', long_description: "KEGRA was accredited under the Ministry of Agriculture, Animal Industry and Fisheries' Agriculture Cluster Development Project (ACDP) to supply agricultural inputs to participating farmers. The accreditation covered input sourcing, quality assurance, and distribution coordination.", progress: 100, progress_label: 'Accreditation fulfilled', ends_label: 'Completed 2022' },
];

/* ============================================================
   INIT — called once at server startup, before app.listen()
   ============================================================ */
async function initDatabase() {
  /* Pragmas — only for local file DBs */
  if (DB_URL.startsWith('file:')) {
    try { await db.execute('PRAGMA journal_mode = WAL'); } catch (_) {}
    try { await db.execute('PRAGMA foreign_keys = ON'); } catch (_) {}
  }

  /* Create tables */
  for (const sql of SCHEMA_STATEMENTS) {
    await db.execute(sql);
  }

  /* Idempotent migrations */
  for (const sql of MIGRATION_STATEMENTS) {
    try { await db.execute(sql); } catch (_) {}
  }

  /* Unique index on project slug */
  try {
    await db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug)');
  } catch (_) {}

  /* Backfill project slugs */
  await backfillProjectSlugs();

  /* Seeds */
  await seedIfEmpty('pillars', SEED_PILLARS);
  await seedIfEmpty('team_members', SEED_TEAM);
  await seedIfEmpty('testimonials', SEED_TESTIMONIALS);
  await seedIfEmpty('partners', SEED_PARTNERS);
  await seedIfEmpty('faqs', SEED_FAQS);
  await seedIfEmpty('projects', SEED_PROJECTS);

  /* Site settings — insert defaults if missing */
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const existing = await db.execute({
      sql: 'SELECT 1 FROM site_settings WHERE key = ?',
      args: [key],
    });
    if (!existing.rows.length) {
      await db.execute({
        sql: 'INSERT INTO site_settings (key, value) VALUES (?, ?)',
        args: [key, DEFAULT_SETTINGS[key]],
      });
    }
  }
}

async function seedIfEmpty(table, rows) {
  const result = await db.execute(`SELECT COUNT(*) AS n FROM ${table}`);
  if (result.rows[0].n > 0) return;

  const stmts = rows.map((row, i) => {
    const r = Object.assign({ ordering: i + 1 }, row);
    const cols = Object.keys(r);
    const placeholders = cols.map(() => '?').join(', ');
    return {
      sql: `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`,
      args: cols.map(c => r[c]),
    };
  });
  if (stmts.length) await db.batch(stmts);
}

async function backfillProjectSlugs() {
  const result = await db.execute("SELECT id, title FROM projects WHERE slug IS NULL OR slug = ''");
  if (!result.rows.length) return;

  const existing = await db.execute('SELECT slug FROM projects WHERE slug IS NOT NULL');
  const taken = new Set(existing.rows.map(r => r.slug));

  const stmts = [];
  for (const p of result.rows) {
    const base = slugify(p.title) || ('project-' + p.id);
    let slug = base;
    let n = 2;
    while (taken.has(slug)) { slug = base + '-' + n; n++; if (n > 1000) { slug = base + '-' + Date.now(); break; } }
    taken.add(slug);
    stmts.push({ sql: 'UPDATE projects SET slug = ? WHERE id = ?', args: [slug, p.id] });
  }
  if (stmts.length) await db.batch(stmts);
}

/* ============================================================
   SITE SETTINGS HELPERS
   ============================================================ */
async function getSetting(key) {
  const r = await db.execute({ sql: 'SELECT value FROM site_settings WHERE key = ?', args: [key] });
  return r.rows.length ? r.rows[0].value : (DEFAULT_SETTINGS[key] || null);
}

async function getAllSettings() {
  const r = await db.execute('SELECT key, value FROM site_settings');
  const out = Object.assign({}, DEFAULT_SETTINGS);
  r.rows.forEach(row => { out[row.key] = row.value; });
  return out;
}

async function setSettings(obj) {
  const stmts = [];
  for (const [key, value] of Object.entries(obj)) {
    if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) {
      stmts.push({
        sql: `INSERT INTO site_settings (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
        args: [key, String(value == null ? '' : value)],
      });
    }
  }
  if (stmts.length) await db.batch(stmts);
}

/* ============================================================
   CONTACT
   ============================================================ */
async function saveContactSubmission({ name, email, subject, message, ip, userAgent }) {
  const r = await db.execute({
    sql: `INSERT INTO contact_submissions (name, email, subject, message, ip, user_agent)
          VALUES (?, ?, ?, ?, ?, ?)`,
    args: [name, email, subject, message, ip, userAgent],
  });
  return r.lastInsertRowid;
}

async function countMessages() {
  const r = await db.execute('SELECT COUNT(*) AS n FROM contact_submissions');
  return r.rows[0].n;
}

async function countUnreadMessages() {
  const r = await db.execute('SELECT COUNT(*) AS n FROM contact_submissions WHERE read_at IS NULL');
  return r.rows[0].n;
}

async function listMessages({ q, page, perPage }) {
  const search = (q || '').trim().slice(0, 100);
  const offset = (page - 1) * perPage;
  if (search) {
    const like = '%' + search + '%';
    const r = await db.execute({
      sql: `SELECT id, name, email, subject, substr(message, 1, 120) AS snippet, read_at, created_at
            FROM contact_submissions
            WHERE name LIKE ? OR email LIKE ? OR subject LIKE ? OR message LIKE ?
            ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      args: [like, like, like, like, perPage, offset],
    });
    return r.rows;
  }
  const r = await db.execute({
    sql: `SELECT id, name, email, subject, substr(message, 1, 120) AS snippet, read_at, created_at
          FROM contact_submissions ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    args: [perPage, offset],
  });
  return r.rows;
}

async function countMessagesFiltered({ q }) {
  const search = (q || '').trim().slice(0, 100);
  if (!search) return countMessages();
  const like = '%' + search + '%';
  const r = await db.execute({
    sql: 'SELECT COUNT(*) AS n FROM contact_submissions WHERE name LIKE ? OR email LIKE ? OR subject LIKE ? OR message LIKE ?',
    args: [like, like, like, like],
  });
  return r.rows[0].n;
}

async function getMessage(id) {
  const r = await db.execute({ sql: 'SELECT * FROM contact_submissions WHERE id = ?', args: [id] });
  return r.rows[0];
}

async function markMessageRead(id) {
  const r = await db.execute({
    sql: "UPDATE contact_submissions SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL",
    args: [id],
  });
  return r.rowsAffected;
}

async function deleteMessage(id) {
  const r = await db.execute({ sql: 'DELETE FROM contact_submissions WHERE id = ?', args: [id] });
  return r.rowsAffected;
}

/* ============================================================
   NEWSLETTER
   ============================================================ */
async function saveNewsletterSubscriber({ email, ip, userAgent }) {
  const r = await db.execute({
    sql: 'INSERT INTO newsletter_subscribers (email, ip, user_agent) VALUES (?, ?, ?)',
    args: [email, ip, userAgent],
  });
  return r.lastInsertRowid;
}

async function countSubscribers() {
  const r = await db.execute('SELECT COUNT(*) AS n FROM newsletter_subscribers');
  return r.rows[0].n;
}

async function countSubscribersFiltered({ q }) {
  const search = (q || '').trim().slice(0, 100);
  if (!search) return countSubscribers();
  const r = await db.execute({
    sql: 'SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE email LIKE ?',
    args: ['%' + search + '%'],
  });
  return r.rows[0].n;
}

async function listSubscribers({ q, page, perPage }) {
  const search = (q || '').trim().slice(0, 100);
  const offset = (page - 1) * perPage;
  if (search) {
    const r = await db.execute({
      sql: 'SELECT id, email, confirmed, created_at FROM newsletter_subscribers WHERE email LIKE ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
      args: ['%' + search + '%', perPage, offset],
    });
    return r.rows;
  }
  const r = await db.execute({
    sql: 'SELECT id, email, confirmed, created_at FROM newsletter_subscribers ORDER BY created_at DESC LIMIT ? OFFSET ?',
    args: [perPage, offset],
  });
  return r.rows;
}

async function allSubscribers() {
  const r = await db.execute('SELECT id, email, confirmed, created_at FROM newsletter_subscribers ORDER BY created_at DESC');
  return r.rows;
}

async function deleteSubscriber(id) {
  const r = await db.execute({ sql: 'DELETE FROM newsletter_subscribers WHERE id = ?', args: [id] });
  return r.rowsAffected;
}

/* ============================================================
   VOLUNTEER
   ============================================================ */
async function saveVolunteerApplication({ name, email, phone, skills, availability, message, ip, userAgent }) {
  const r = await db.execute({
    sql: `INSERT INTO volunteer_applications (name, email, phone, skills, availability, message, ip, user_agent)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [name, email, phone, skills, availability, message, ip, userAgent],
  });
  return r.lastInsertRowid;
}

async function countVolunteers() {
  const r = await db.execute('SELECT COUNT(*) AS n FROM volunteer_applications');
  return r.rows[0].n;
}

async function countNewVolunteers() {
  const r = await db.execute("SELECT COUNT(*) AS n FROM volunteer_applications WHERE status = 'new'");
  return r.rows[0].n;
}

const VALID_STATUSES = ['new', 'contacted', 'scheduled', 'done'];

async function listVolunteers({ q, status, page, perPage }) {
  const search = (q || '').trim().slice(0, 100);
  const statusFilter = VALID_STATUSES.includes(status) ? status : null;
  const offset = (page - 1) * perPage;
  const clauses = []; const params = [];
  if (search) {
    clauses.push('(name LIKE ? OR email LIKE ? OR message LIKE ?)');
    const like = '%' + search + '%';
    params.push(like, like, like);
  }
  if (statusFilter) { clauses.push('status = ?'); params.push(statusFilter); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  params.push(perPage, offset);
  const r = await db.execute({
    sql: `SELECT id, name, email, availability, status, created_at
          FROM volunteer_applications ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    args: params,
  });
  return r.rows;
}

async function countVolunteersFiltered({ q, status }) {
  const search = (q || '').trim().slice(0, 100);
  const statusFilter = VALID_STATUSES.includes(status) ? status : null;
  const clauses = []; const params = [];
  if (search) {
    clauses.push('(name LIKE ? OR email LIKE ? OR message LIKE ?)');
    const like = '%' + search + '%';
    params.push(like, like, like);
  }
  if (statusFilter) { clauses.push('status = ?'); params.push(statusFilter); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const r = await db.execute({
    sql: `SELECT COUNT(*) AS n FROM volunteer_applications ${where}`,
    args: params,
  });
  return r.rows[0].n;
}

async function getVolunteer(id) {
  const r = await db.execute({ sql: 'SELECT * FROM volunteer_applications WHERE id = ?', args: [id] });
  return r.rows[0];
}

async function deleteVolunteer(id) {
  const r = await db.execute({ sql: 'DELETE FROM volunteer_applications WHERE id = ?', args: [id] });
  return r.rowsAffected;
}

async function updateVolunteerStatus(id, status) {
  if (!VALID_STATUSES.includes(status)) return { changes: 0 };
  const r = await db.execute({
    sql: 'UPDATE volunteer_applications SET status = ? WHERE id = ?',
    args: [status, id],
  });
  return { changes: r.rowsAffected };
}

/* ============================================================
   ADMIN USERS
   ============================================================ */
async function createAdmin({ username, email, passwordHash, displayName }) {
  const r = await db.execute({
    sql: 'INSERT INTO admin_users (username, email, password_hash, display_name) VALUES (?, ?, ?, ?)',
    args: [username, email ? String(email).trim().toLowerCase().slice(0, 180) : null, passwordHash, displayName || username],
  });
  return r.lastInsertRowid;
}

async function getAdminByUsername(u) {
  const r = await db.execute({ sql: 'SELECT * FROM admin_users WHERE username = ?', args: [u] });
  return r.rows[0];
}

async function getAdminByEmail(e) {
  const r = await db.execute({ sql: 'SELECT * FROM admin_users WHERE email = ?', args: [e] });
  return r.rows[0];
}

async function getAdminById(id) {
  const r = await db.execute({
    sql: 'SELECT id, username, email, display_name, created_at, last_login_at FROM admin_users WHERE id = ?',
    args: [id],
  });
  return r.rows[0];
}

async function listAdmins() {
  const r = await db.execute('SELECT id, username, email, display_name, created_at, last_login_at FROM admin_users ORDER BY created_at ASC');
  return r.rows;
}

async function countAdmins() {
  const r = await db.execute('SELECT COUNT(*) AS n FROM admin_users');
  return r.rows[0].n;
}

async function deleteAdmin(id) {
  const r = await db.execute({ sql: 'DELETE FROM admin_users WHERE id = ?', args: [id] });
  return r.rowsAffected;
}

async function updateAdminLastLogin(id) {
  const r = await db.execute({
    sql: "UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?",
    args: [id],
  });
  return r.rowsAffected;
}

async function updateAdminPassword(id, passwordHash) {
  const r = await db.execute({
    sql: 'UPDATE admin_users SET password_hash = ? WHERE id = ?',
    args: [passwordHash, id],
  });
  return r.rowsAffected;
}

/* ============================================================
   PASSWORD RESET TOKENS
   ============================================================ */
async function createResetToken({ adminId, tokenHash, expiresAt, ip }) {
  await db.execute({
    sql: 'UPDATE password_reset_tokens SET used = 1 WHERE admin_id = ? AND used = 0',
    args: [adminId],
  });
  const r = await db.execute({
    sql: 'INSERT INTO password_reset_tokens (admin_id, token_hash, expires_at, ip) VALUES (?, ?, ?, ?)',
    args: [adminId, tokenHash, expiresAt, ip || null],
  });
  return r.lastInsertRowid;
}

async function getResetToken(tokenHash) {
  const r = await db.execute({
    sql: 'SELECT * FROM password_reset_tokens WHERE token_hash = ? AND used = 0 AND expires_at > ?',
    args: [tokenHash, Date.now()],
  });
  return r.rows[0];
}

async function markResetTokenUsed(id) {
  const r = await db.execute({ sql: 'UPDATE password_reset_tokens SET used = 1 WHERE id = ?', args: [id] });
  return r.rowsAffected;
}

async function cleanupExpiredResetTokens() {
  const r = await db.execute({ sql: 'DELETE FROM password_reset_tokens WHERE expires_at < ?', args: [Date.now()] });
  return r.rowsAffected;
}

/* ============================================================
   AUDIT LOG
   ============================================================ */
async function recordAudit({ adminId, adminUsername, action, targetType, targetId, metadata, ip, userAgent }) {
  try {
    const r = await db.execute({
      sql: `INSERT INTO audit_log (admin_id, admin_username, action, target_type, target_id, metadata, ip, user_agent)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        adminId || null,
        adminUsername || null,
        String(action).slice(0, 80),
        targetType ? String(targetType).slice(0, 40) : null,
        targetId != null ? String(targetId).slice(0, 40) : null,
        metadata ? JSON.stringify(metadata).slice(0, 4000) : null,
        ip || null,
        userAgent ? String(userAgent).slice(0, 400) : null,
      ],
    });
    return r.lastInsertRowid;
  } catch (err) {
    console.error('Audit log write failed:', err);
    return null;
  }
}

async function listAudit({ action, admin, page, perPage }) {
  const offset = (page - 1) * perPage;
  const clauses = []; const params = [];
  if (action) { clauses.push('action = ?'); params.push(action); }
  if (admin)  { clauses.push('admin_username = ?'); params.push(admin); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  params.push(perPage, offset);
  const r = await db.execute({
    sql: `SELECT * FROM audit_log ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    args: params,
  });
  return r.rows;
}

async function countAudit({ action, admin }) {
  const clauses = []; const params = [];
  if (action) { clauses.push('action = ?'); params.push(action); }
  if (admin)  { clauses.push('admin_username = ?'); params.push(admin); }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const r = await db.execute({ sql: `SELECT COUNT(*) AS n FROM audit_log ${where}`, args: params });
  return r.rows[0].n;
}

async function listAuditActions() {
  const r = await db.execute('SELECT DISTINCT action FROM audit_log ORDER BY action ASC');
  return r.rows.map(row => row.action);
}

/* ============================================================
   DASHBOARD CHARTS
   ============================================================ */
async function submissionsByDay(days) {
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

  const m = await db.execute({
    sql: 'SELECT date(created_at) AS d, COUNT(*) AS n FROM contact_submissions WHERE date(created_at) >= ? GROUP BY d',
    args: [startDate],
  });
  m.rows.forEach(row => { if (map[row.d]) map[row.d].messages = row.n; });

  const v = await db.execute({
    sql: 'SELECT date(created_at) AS d, COUNT(*) AS n FROM volunteer_applications WHERE date(created_at) >= ? GROUP BY d',
    args: [startDate],
  });
  v.rows.forEach(row => { if (map[row.d]) map[row.d].volunteers = row.n; });

  const s = await db.execute({
    sql: 'SELECT date(created_at) AS d, COUNT(*) AS n FROM newsletter_subscribers WHERE date(created_at) >= ? GROUP BY d',
    args: [startDate],
  });
  s.rows.forEach(row => { if (map[row.d]) map[row.d].subscribers = row.n; });

  return result;
}

async function subjectBreakdown() {
  const r = await db.execute('SELECT subject, COUNT(*) AS n FROM contact_submissions GROUP BY subject ORDER BY n DESC');
  return r.rows;
}

async function weeklyPattern() {
  const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const result = days.map(d => ({ day: d, count: 0 }));
  const r = await db.execute("SELECT strftime('%w', created_at) AS dow, COUNT(*) AS n FROM contact_submissions GROUP BY dow");
  r.rows.forEach(row => {
    const idx = parseInt(row.dow, 10);
    if (result[idx]) result[idx].count = row.n;
  });
  return result;
}

async function weeklyTrend() {
  const lw = await db.execute(`
    SELECT COUNT(*) AS n FROM (
      SELECT created_at FROM contact_submissions WHERE created_at >= datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM volunteer_applications WHERE created_at >= datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM newsletter_subscribers WHERE created_at >= datetime('now', '-7 days')
    )
  `);
  const pw = await db.execute(`
    SELECT COUNT(*) AS n FROM (
      SELECT created_at FROM contact_submissions WHERE created_at >= datetime('now', '-14 days') AND created_at < datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM volunteer_applications WHERE created_at >= datetime('now', '-14 days') AND created_at < datetime('now', '-7 days')
      UNION ALL SELECT created_at FROM newsletter_subscribers WHERE created_at >= datetime('now', '-14 days') AND created_at < datetime('now', '-7 days')
    )
  `);
  const lastWeek = lw.rows[0].n;
  const prevWeek = pw.rows[0].n;
  const delta = prevWeek > 0 ? Math.round(((lastWeek - prevWeek) / prevWeek) * 100) : (lastWeek > 0 ? 100 : 0);
  return { lastWeek, prevWeek, delta };
}

async function recentMessages(limit) {
  const r = await db.execute({
    sql: 'SELECT id, name, email, subject, read_at, created_at FROM contact_submissions ORDER BY created_at DESC LIMIT ?',
    args: [limit || 5],
  });
  return r.rows;
}

async function recentVolunteers(limit) {
  const r = await db.execute({
    sql: 'SELECT id, name, email, status, created_at FROM volunteer_applications ORDER BY created_at DESC LIMIT ?',
    args: [limit || 5],
  });
  return r.rows;
}

/* ============================================================
   EXPORTS
   ============================================================ */
module.exports = {
  db,
  initDatabase,
  getSetting, getAllSettings, setSettings,
  saveContactSubmission, countMessages, countUnreadMessages, countMessagesFiltered, listMessages, getMessage, markMessageRead, deleteMessage,
  saveNewsletterSubscriber, countSubscribers, countSubscribersFiltered, listSubscribers, allSubscribers, deleteSubscriber,
  saveVolunteerApplication, countVolunteers, countNewVolunteers, countVolunteersFiltered, listVolunteers, getVolunteer, updateVolunteerStatus, deleteVolunteer, VALID_STATUSES,
  createAdmin, getAdminByUsername, getAdminByEmail, getAdminById, listAdmins, countAdmins, deleteAdmin, updateAdminLastLogin, updateAdminPassword,
  createResetToken, getResetToken, markResetTokenUsed, cleanupExpiredResetTokens,
  recordAudit, listAudit, countAudit, listAuditActions,
  submissionsByDay, subjectBreakdown, weeklyPattern, weeklyTrend, recentMessages, recentVolunteers,
};