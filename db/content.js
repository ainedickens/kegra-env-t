'use strict';

const { db } = require('./database');

/* ============================================================
   ENTITY CONFIGURATIONS
   Each entry defines table, labels, and field schema.
   ============================================================ */
const ENTITY_CONFIGS = {

  projects: {
    table: 'projects',
    singular: 'Project',
    plural: 'Projects',
    icon: 'project',
    primaryField: 'title',
    subtitleField: 'location',
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true, max: 120 },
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
      { key: 'description', label: 'Description', type: 'textarea', max: 1000 },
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
   CRUD
   ============================================================ */
function listItems(slug, { publishedOnly } = {}) {
  const cfg = getConfig(slug);
  if (!cfg) return [];
  const where = publishedOnly ? 'WHERE published = 1' : '';
  return db.prepare(`SELECT * FROM ${cfg.table} ${where} ORDER BY ordering ASC, id ASC`).all();
}

function getItem(slug, id) {
  const cfg = getConfig(slug);
  if (!cfg) return null;
  return db.prepare(`SELECT * FROM ${cfg.table} WHERE id = ?`).get(id);
}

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

function createItem(slug, data) {
  const cfg = getConfig(slug);
  if (!cfg) return null;
  const maxOrder = db.prepare(`SELECT COALESCE(MAX(ordering), 0) AS m FROM ${cfg.table}`).get().m;
  const columns = [];
  const placeholders = [];
  const params = {};
  cfg.fields.forEach(f => {
    columns.push(f.key);
    placeholders.push('@' + f.key);
    params[f.key] = coerceFieldValue(f, data[f.key]);
  });
  columns.push('ordering');
  placeholders.push('@ordering');
  params.ordering = maxOrder + 1;
  const stmt = db.prepare(`INSERT INTO ${cfg.table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')})`);
  return stmt.run(params).lastInsertRowid;
}

function updateItem(slug, id, data) {
  const cfg = getConfig(slug);
  if (!cfg) return false;
  const sets = [];
  const params = { id };
  cfg.fields.forEach(f => {
    sets.push(`${f.key} = @${f.key}`);
    params[f.key] = coerceFieldValue(f, data[f.key]);
  });
  sets.push("updated_at = datetime('now')");
  return db.prepare(`UPDATE ${cfg.table} SET ${sets.join(', ')} WHERE id = @id`).run(params).changes > 0;
}

function deleteItem(slug, id) {
  const cfg = getConfig(slug);
  if (!cfg) return false;
  return db.prepare(`DELETE FROM ${cfg.table} WHERE id = ?`).run(id).changes > 0;
}

function moveItem(slug, id, direction) {
  const cfg = getConfig(slug);
  if (!cfg || (direction !== 'up' && direction !== 'down')) return false;
  const item = getItem(slug, id);
  if (!item) return false;
  const op = direction === 'up' ? '<' : '>';
  const order = direction === 'up' ? 'DESC' : 'ASC';
  const neighbor = db.prepare(`
    SELECT id, ordering FROM ${cfg.table}
    WHERE ordering ${op} ? ORDER BY ordering ${order} LIMIT 1
  `).get(item.ordering);
  if (!neighbor) return false;
  const tx = db.transaction(() => {
    db.prepare(`UPDATE ${cfg.table} SET ordering = ? WHERE id = ?`).run(neighbor.ordering, item.id);
    db.prepare(`UPDATE ${cfg.table} SET ordering = ? WHERE id = ?`).run(item.ordering, neighbor.id);
  });
  tx();
  return true;
}

function togglePublished(slug, id) {
  const cfg = getConfig(slug);
  if (!cfg) return false;
  return db.prepare(`UPDATE ${cfg.table} SET published = 1 - published WHERE id = ?`).run(id).changes > 0;
}

/* ============================================================
   PUBLIC HELPERS
   ============================================================ */
function getPublished(slug) {
  return listItems(slug, { publishedOnly: true });
}

function getProjectCounts() {
  const rows = db.prepare(`SELECT category, COUNT(*) AS n FROM projects WHERE published = 1 GROUP BY category`).all();
  const counts = { all: 0, forests: 0, wetlands: 0, drylands: 0, wildlife: 0 };
  rows.forEach(r => { counts[r.category] = r.n; counts.all += r.n; });
  return counts;
}

module.exports = {
  ENTITY_CONFIGS, getConfig, listSlugs,
  listItems, getItem, createItem, updateItem, deleteItem, moveItem, togglePublished,
  getPublished, getProjectCounts
};