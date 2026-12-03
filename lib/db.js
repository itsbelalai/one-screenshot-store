'use strict';
// SQLite database (built into Node 22.13+ / 24 as node:sqlite, nothing to install).
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const config = require('../config');

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_owner      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  tagline     TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  image       TEXT NOT NULL DEFAULT '',
  gallery     TEXT NOT NULL DEFAULT '[]',
  option_label TEXT NOT NULL DEFAULT 'Option',
  specs       TEXT NOT NULL DEFAULT '[]',
  active      INTEGER NOT NULL DEFAULT 1,
  sort        INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS variants (
  id         INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  hex        TEXT NOT NULL,
  sku        TEXT NOT NULL UNIQUE,
  stock      INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  sort       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS carts (
  id               INTEGER PRIMARY KEY,
  user_id          INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  guest_token_hash TEXT UNIQUE,
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS cart_items (
  cart_id    INTEGER NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  variant_id INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  qty        INTEGER NOT NULL CHECK (qty > 0),
  added_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (cart_id, variant_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id             INTEGER PRIMARY KEY,
  number         TEXT NOT NULL UNIQUE,
  user_id        INTEGER NOT NULL REFERENCES users(id),
  email          TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'paid',
  subtotal_cents INTEGER NOT NULL,
  shipping_cents INTEGER NOT NULL,
  total_cents    INTEGER NOT NULL,
  ship_name      TEXT NOT NULL,
  ship_line1     TEXT NOT NULL,
  ship_line2     TEXT NOT NULL DEFAULT '',
  ship_city      TEXT NOT NULL,
  ship_postal    TEXT NOT NULL,
  ship_country   TEXT NOT NULL,
  payment_ref    TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS order_items (
  id               INTEGER PRIMARY KEY,
  order_id         INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       INTEGER NOT NULL REFERENCES products(id),
  variant_id       INTEGER NOT NULL REFERENCES variants(id),
  product_name     TEXT NOT NULL,
  variant_name     TEXT NOT NULL,
  image            TEXT NOT NULL DEFAULT '',
  unit_price_cents INTEGER NOT NULL,
  qty              INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subscribers (
  id         INTEGER PRIMARY KEY,
  email      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS reviews (
  id         INTEGER PRIMARY KEY,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (product_id, user_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL,
  email        TEXT NOT NULL,
  order_number TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL,
  handled      INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_variants_product ON variants(product_id);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
`);

// Databases made by an earlier version of the store lack these columns.
for (const [col, def] of [['gallery', "TEXT NOT NULL DEFAULT '[]'"], ['option_label', "TEXT NOT NULL DEFAULT 'Option'"]]) {
  const has = db.prepare('PRAGMA table_info(products)').all().some((c) => c.name === col);
  if (!has) db.exec(`ALTER TABLE products ADD COLUMN ${col} ${def}`);
}

/** Run fn inside a transaction; rolls back if it throws. */
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);

function getSetting(key, fallback) {
  const row = one('SELECT value FROM settings WHERE key = ?', key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}
function setSetting(key, value) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key, JSON.stringify(value));
}

// ---- First-run catalogue -------------------------------------------------
// BELATTE House Blend: medium roast, 12 oz bag, $24, three grinds with 20
// bags of each in stock. Change price and stock in the owner dashboard.
function seedCatalogue() {
  const count = one('SELECT COUNT(*) AS n FROM products').n;
  if (count > 0) return;
  tx(() => {
    const p = run(`INSERT INTO products (slug, name, category, price_cents, tagline, description, image, gallery, option_label, specs, sort)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      'house-blend', 'BELATTE House Blend', 'coffee', 2400,
      'Medium roast · 12 oz bag',
      'A smooth, balanced medium roast in a 12 oz bag. Whole bean, or ground for espresso or filter.',
      '/img/belatte-bag.jpg',
      JSON.stringify(['/img/belatte-bag.jpg', '/img/belatte-cup.jpg', '/img/belatte-beans.jpg']),
      'Grind',
      JSON.stringify([
        { label: 'Roast', value: 'Medium' },
        { label: 'Bag size', value: '12 oz (340 g)' },
        { label: 'Grinds', value: 'Whole bean, espresso, filter' },
        { label: 'Blend', value: 'House blend' },
        { label: 'Shipping', value: 'Free 2-day shipping' },
        { label: 'Returns', value: '30-day returns' },
      ]), 1);
    const pid = Number(p.lastInsertRowid);
    const v = db.prepare('INSERT INTO variants (product_id, name, hex, sku, stock, sort) VALUES (?, ?, ?, ?, ?, ?)');
    v.run(pid, 'Whole Bean', '#5a3a28', 'BELATTE-HOUSE-WHOLE', 20, 1);
    v.run(pid, 'Espresso Grind', '#3b2418', 'BELATTE-HOUSE-ESPRESSO', 20, 2);
    v.run(pid, 'Filter Grind', '#9a6b47', 'BELATTE-HOUSE-FILTER', 20, 3);
  });
  setSetting('featured_product', 'house-blend');
}

seedCatalogue();

module.exports = { db, tx, one, all, run, getSetting, setSetting };
