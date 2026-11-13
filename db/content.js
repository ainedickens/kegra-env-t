'use strict';

const { db } = require('./database');

/* ============================================================
   SLUG HELPERS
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

async function ensureUniqueSlug(table, base, excludeId) {
  const stmt = excludeId
    ? { sql: `SELECT 1 FROM ${table} WHERE slug = ? AND id != ?`, args: [base, excludeId] }
    : { sql: `SELECT 1 FROM ${table} WHERE slug = ?`, args: [base] };

  let slug = base || 'item';
  let n = 2;
  while (true) {
    const check = await db.execute({ sql: stmt.sql, args: [slug].concat(stmt.args.slice(1)) });
    if (!check.rows.length) break;
    slug = base + '-' + n;
    n++;
    if (n > 1000) { slug = base + '-' + Date.now(); break; }
  }
  return slug;
}

/* ============================================================
   ENTITY CONFIGURATIONS
   ============================================================ */
const ENTITY_CONFIGS = {

  projects: {
    table: 'projects',
    singular: 'Project',
    plural: 'Projects',
    icon: 'project',
    primaryField: 'title',
    subtitleField: 'location',
    slugField: 'slug',
    slugSourceField: 'title',
    publicPath: '/projects/',
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true, max: 120 },
      { key: 'slug', label: 'URL slug', type: 'text', max: 80, placeholder: 'Leave blank to auto-generate from title' },
      { key: 'category', label: 'Category', type: 'select', required: true, options: [
        { value: 'forests', label: 'Forests' },
        { value: 'wetlands', label: 'Wetlands' },
        { value: 'drylands', label: 'Drylands' },
        { value: 'wildlife', label: 'Wildlife' }
      ]},
      { key: 'status', label: 'Status', type: 'select', required: true, options: [
        { value: 'active', label: 'Active' },
        { value: 'ongoing', label: 'Ongoing' },
        { value: 'completed', label: 'Completed' }
      ]},
      { key: 'location', label: 'Location', type: 'text', max: 80 },
      { key: 'description', label: 'Short description (shown in cards)', type: 'textarea', max: 1000 },
      { key: 'long_description', label: 'Full story (shown on project page)', type: 'textarea', max: 8000 },
      { key: 'progress', label: 'Progress (%)', type: 'number', min: 0, max: 100 },
      { key: 'progress_label', label: 'Progress label', type: 'text', max: 40, placeholder: 'e.g. Trees planted' },
      { key: 'ends_label', label: 'Timing label', type: 'text', max: 40, placeholder: 'e.g. Ends Dec 2026' },
      { key: 'published', label: 'Published', type: 'checkbox' }
    ]
  },

  team: {
    table: 'team_members',
    singular: 'Team member',
    plural: 'Team',
    icon: 'team',
    primaryField: 'name',
    subtitleField: 'role',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, max: 80 },
      { key: 'role', label: 'Role / title', type: 'text', max: 80 },
      { key: 'bio', label: 'Short bio', type: 'textarea', max: 400 },
      { key: 'avatar_initials', label: 'Avatar initials', type: 'text', max: 4, placeholder: 'e.g. PN' },
      { key: 'published', label: 'Published', type: 'checkbox' }
    ]
  },

  testimonials: {
    table: 'testimonials',
    singular: 'Testimonial',
    plural: 'Testimonials',
    icon: 'quote',
    primaryField: 'author_name',
    subtitleField: 'quote',
    fields: [
      { key: 'quote', label: 'Quote', type: 'textarea', required: true, max: 600 },
      { key: 'author_name', label: 'Author name', type: 'text', required: true, max: 80 },
      { key: 'author_role', label: 'Author role', type: 'text', max: 80 },
      { key: 'author_initials', label: 'Author initials', type: 'text', max: 4 },
      { key: 'published', label: 'Published', type: 'checkbox' }
    ]
  },

  partners: {
    table: 'partners',
    singular: 'Partner',
    plural: 'Partners',
    icon: 'partner',
    primaryField: 'name',
    subtitleField: 'logo_url',
    fields: [
      { key: 'name', label: 'Name', type: 'text', required: true, max: 80 },
      { key: 'logo_url', label: 'Logo URL (optional)', type: 'text', max: 300, placeholder: 'Leave blank to show name as text' },
      { key: 'published', label: 'Published', type: 'checkbox' }
    ]
  },

  faqs: {
    table: 'faqs',
    singular: 'FAQ',
    plural: 'FAQs',
    icon: 'faq',
    primaryField: 'question',
    subtitleField: 'answer',
    fields: [
      { key: 'question', label: 'Question', type: 'text', required: true, max: 200 },
      { key: 'answer', label: 'Answer', type: 'textarea', required: true, max: 2000 },
      { key: 'published', label: 'Published', type: 'checkbox' }
    ]
  },

  pillars: {
    table: 'pillars',
    singular: 'Pillar',
    plural: 'Pillars',
    icon: 'pillar',
    primaryField: 'title',
    subtitleField: 'description',
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true, max: 60 },
      { key: 'description', label: 'Description', type: 'textarea', max: 300 },
      { key: 'link', label: 'Link URL', type: 'text', max: 200, placeholder: '/what-we-do' },
      { key: 'published', label: 'Published', type: 'checkbox' }
    ]
  }

};

function getConfig(slug) {
  return ENTITY_CONFIGS[slug] || null;
}

function listSlugs() {
  return Object.keys(ENTITY_CONFIGS);
}

/* ============================================================
   FIELD COERCION
   ============================================================ */
function coerceFieldValue(field, rawValue) {
  if (field.type === 'checkbox') return rawValue ? 1 : 0;
  if (field.type === 'number') {
    const n = parseInt(rawValue, 10);
    if (isNaN(n)) return field.min != null ? field.min : 0;
    if (field.min != null && n < field.min) return field.min;
    if (field.max != null && n > field.max) return field.max;
    return n;
  }
  const s = String(rawValue == null ? '' : rawValue);
  return s.slice(0, field.max || 4000);
}

/* ============================================================
   CRUD
   ============================================================ */
async function listItems(slug, { publishedOnly } = {}) {
  const cfg = getConfig(slug);
  if (!cfg) return [];
  const where = publishedOnly ? 'WHERE published = 1' : '';
  const r = await db.execute(`SELECT * FROM ${cfg.table} ${where} ORDER BY ordering ASC, id ASC`);
  return r.rows;
}

async function getItem(slug, id) {
  const cfg = getConfig(slug);
  if (!cfg) return null;
  const r = await db.execute({ sql: `SELECT * FROM ${cfg.table} WHERE id = ?`, args: [id] });
  return r.rows[0];
}

async function createItem(slug, data) {
  const cfg = getConfig(slug);
  if (!cfg) return null;

  if (cfg.slugField) {
    const rawSlug = data[cfg.slugField];
    const base = slugify(rawSlug) || slugify(data[cfg.slugSourceField]) || 'item';
    data[cfg.slugField] = await ensureUniqueSlug(cfg.table, base, null);
  }

  const maxRes = await db.execute(`SELECT COALESCE(MAX(ordering), 0) AS m FROM ${cfg.table}`);
  const maxOrder = maxRes.rows[0].m;

  const columns = [];
  const placeholders = [];
  const args = [];
  cfg.fields.forEach(f => {
    columns.push(f.key);
    placeholders.push('?');
    args.push(coerceFieldValue(f, data[f.key]));
  });
  columns.push('ordering');
  placeholders.push('?');
  args.push(maxOrder + 1);

  const r = await db.execute({
    sql: `INSERT INTO ${cfg.table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`,
    args,
  });
  return r.lastInsertRowid;
}

async function updateItem(slug, id, data) {
  const cfg = getConfig(slug);
  if (!cfg) return false;

  if (cfg.slugField) {
    const rawSlug = data[cfg.slugField];
    const base = slugify(rawSlug) || slugify(data[cfg.slugSourceField]) || 'item';
    data[cfg.slugField] = await ensureUniqueSlug(cfg.table, base, id);
  }

  const sets = [];
  const args = [];
  cfg.fields.forEach(f => {
    sets.push(`${f.key} = ?`);
    args.push(coerceFieldValue(f, data[f.key]));
  });
  sets.push("updated_at = datetime('now')");
  args.push(id);

  const r = await db.execute({
    sql: `UPDATE ${cfg.table} SET ${sets.join(', ')} WHERE id = ?`,
    args,
  });
  return r.rowsAffected > 0;
}

async function deleteItem(slug, id) {
  const cfg = getConfig(slug);
  if (!cfg) return false;
  const r = await db.execute({ sql: `DELETE FROM ${cfg.table} WHERE id = ?`, args: [id] });
  return r.rowsAffected > 0;
}

async function moveItem(slug, id, direction) {
  const cfg = getConfig(slug);
  if (!cfg || (direction !== 'up' && direction !== 'down')) return false;

  const item = await getItem(slug, id);
  if (!item) return false;

  const op = direction === 'up' ? '<' : '>';
  const order = direction === 'up' ? 'DESC' : 'ASC';
  const neighborRes = await db.execute({
    sql: `SELECT id, ordering FROM ${cfg.table} WHERE ordering ${op} ? ORDER BY ordering ${order} LIMIT 1`,
    args: [item.ordering],
  });
  const neighbor = neighborRes.rows[0];
  if (!neighbor) return false;

  await db.batch([
    { sql: `UPDATE ${cfg.table} SET ordering = ? WHERE id = ?`, args: [neighbor.ordering, item.id] },
    { sql: `UPDATE ${cfg.table} SET ordering = ? WHERE id = ?`, args: [item.ordering, neighbor.id] },
  ]);
  return true;
}

async function togglePublished(slug, id) {
  const cfg = getConfig(slug);
  if (!cfg) return false;
  const r = await db.execute({
    sql: `UPDATE ${cfg.table} SET published = 1 - published WHERE id = ?`,
    args: [id],
  });
  return r.rowsAffected > 0;
}

/* ============================================================
   PUBLIC HELPERS
   ============================================================ */
async function getPublished(slug) {
  return listItems(slug, { publishedOnly: true });
}

async function getProjectCounts() {
  const r = await db.execute(
    'SELECT category, COUNT(*) AS n FROM projects WHERE published = 1 GROUP BY category'
  );
  const counts = { all: 0, forests: 0, wetlands: 0, drylands: 0, wildlife: 0 };
  r.rows.forEach(row => {
    counts[row.category] = row.n;
    counts.all += row.n;
  });
  return counts;
}

async function getProjectBySlug(slug) {
  const r = await db.execute({
    sql: 'SELECT * FROM projects WHERE slug = ? AND published = 1',
    args: [slug],
  });
  return r.rows[0];
}

async function getRelatedProjects(category, excludeId, limit) {
  const r = await db.execute({
    sql: `SELECT * FROM projects
          WHERE category = ? AND id != ? AND published = 1
          ORDER BY ordering ASC, id ASC LIMIT ?`,
    args: [category, excludeId, limit || 3],
  });
  return r.rows;
}

module.exports = {
  ENTITY_CONFIGS,
  getConfig,
  listSlugs,
  listItems,
  getItem,
  createItem,
  updateItem,
  deleteItem,
  moveItem,
  togglePublished,
  getPublished,
  getProjectCounts,
  getProjectBySlug,
  getRelatedProjects,
  slugify,
};