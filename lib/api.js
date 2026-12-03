'use strict';
// JSON API for the storefront and the owner dashboard.
const crypto = require('node:crypto');
const config = require('../config');
const { tx, one, all, run, getSetting, setSetting } = require('./db');
const sec = require('./security');

const SESSION_COOKIE = 'belatte_session';
const CART_COOKIE = 'belatte_cart';
const SESSION_DAYS = 30;
const MAX_QTY = 10; // per cart line
const CATEGORIES = [
  { slug: 'coffee', name: 'Coffee' },
  { slug: 'brew-gear', name: 'Brew Gear' },
  { slug: 'gifts', name: 'Gifts' },
];
const ORDER_STATUSES = ['paid', 'shipped', 'delivered', 'cancelled'];
const LINK_KEYS = ['about', 'sustainability', 'blog', 'careers', 'instagram', 'youtube', 'x', 'tiktok'];

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// ---------------------------------------------------------------- validation
function text(v, { max = 200, min = 0, field = 'This field' } = {}) {
  const s = typeof v === 'string' ? v.trim() : (typeof v === 'number' ? String(v) : '');
  if (s.length < min) fail(400, min <= 1 ? `${field} is required.` : `${field} must be at least ${min} characters.`);
  if (s.length > max) fail(400, `${field} is too long (max ${max} characters).`);
  return s;
}
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
function email(v) {
  const s = text(v, { max: 254, min: 1, field: 'Email' }).toLowerCase();
  if (!EMAIL_RE.test(s)) fail(400, 'Please enter a valid email address.');
  return s;
}
function int(v, { min = 0, max = 1e9, field = 'Value' } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${field} must be a whole number from ${min} to ${max}.`);
  return n;
}

// ------------------------------------------------------------------- cookies
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore bad cookie */ }
    }
  }
  return out;
}
function setCookie(res, name, value, maxAgeSec) {
  const cookie = `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, cookie) : [cookie]);
}

// ------------------------------------------------------------- users/session
function loadUser(cookies) {
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  const row = one(`SELECT u.id, u.email, u.name, u.is_owner FROM sessions s JOIN users u ON u.id = s.user_id
                   WHERE s.token_hash = ? AND s.expires_at > datetime('now')`, sec.sha256(token));
  return row ? { id: row.id, email: row.email, name: row.name, isOwner: !!row.is_owner } : null;
}
function startSession(ctx, userId) {
  const token = sec.newToken();
  run(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`,
    sec.sha256(token), userId, `+${SESSION_DAYS} days`);
  run(`DELETE FROM sessions WHERE expires_at <= datetime('now')`);
  setCookie(ctx.res, SESSION_COOKIE, token, SESSION_DAYS * 86400);
}
const publicUser = (u) => (u ? { name: u.name, email: u.email, isOwner: !!u.isOwner } : null);
const requireUser = (ctx) => ctx.user || fail(401, 'Please log in first.');
const requireOwner = (ctx) => {
  if (!ctx.user) fail(401, 'Please log in as the store owner.');
  if (!ctx.user.isOwner) fail(403, 'Only the store owner can do that.');
  return ctx.user;
};
function displayName(name) {
  const parts = String(name).trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
}

async function ensureOwner() {
  if (one('SELECT id FROM users WHERE is_owner = 1')) return;
  // No password set? Make a random one so every copy of this store has its own, print it once and save it in data/.
  let password = config.ownerPassword;
  if (!password) {
    password = require('node:crypto').randomBytes(9).toString('base64url');
    try { require('node:fs').writeFileSync(require('node:path').join(require('node:path').dirname(config.dbFile), 'OWNER-LOGIN.txt'), `Owner dashboard: /admin\nEmail: ${config.ownerEmail}\nPassword: ${password}\nChange it in Dashboard > Settings.\n`); } catch { /* data folder not writable */ }
    console.log(`\n  Owner login (also saved in data/OWNER-LOGIN.txt):\n  Email:    ${config.ownerEmail}\n  Password: ${password}\n`);
  }
  const hash = await sec.hashPassword(password);
  const existing = one('SELECT id FROM users WHERE email = ?', config.ownerEmail);
  if (existing) run('UPDATE users SET is_owner = 1, password_hash = ? WHERE id = ?', hash, existing.id);
  else run('INSERT INTO users (email, name, password_hash, is_owner) VALUES (?, ?, ?, 1)', config.ownerEmail, 'Store Owner', hash);
  console.log(`Created owner account: ${config.ownerEmail}`);
}

// ---------------------------------------------------------------- catalogue
function ratingFor(productId) {
  const r = one('SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE product_id = ?', productId);
  return { count: r.n, average: r.n ? Math.round(r.avg * 10) / 10 : null };
}
function productJson(p) {
  const variants = all('SELECT id, name, hex, sku, stock FROM variants WHERE product_id = ? ORDER BY sort, id', p.id);
  let specs = [];
  let gallery = [];
  try { specs = JSON.parse(p.specs); } catch { /* keep empty */ }
  try { gallery = JSON.parse(p.gallery || '[]'); } catch { /* keep empty */ }
  if (!gallery.length && p.image) gallery = [p.image];
  return {
    id: p.id, slug: p.slug, name: p.name, category: p.category, price: p.price_cents,
    tagline: p.tagline, description: p.description, image: p.image, gallery, optionLabel: p.option_label || 'Option', specs,
    active: !!p.active,
    variants: variants.map((v) => ({ id: v.id, name: v.name, hex: v.hex, sku: v.sku, stock: v.stock })),
    rating: ratingFor(p.id),
  };
}
function findProduct(slug) {
  return one('SELECT * FROM products WHERE slug = ? AND active = 1', slug) || fail(404, 'Product not found.');
}

// --------------------------------------------------------------------- cart
function findCart(ctx, create) {
  if (ctx.user) {
    const c = one('SELECT id FROM carts WHERE user_id = ?', ctx.user.id);
    if (c) return c.id;
    return create ? Number(run('INSERT INTO carts (user_id) VALUES (?)', ctx.user.id).lastInsertRowid) : null;
  }
  const token = ctx.cookies[CART_COOKIE];
  if (token) {
    const c = one('SELECT id FROM carts WHERE guest_token_hash = ?', sec.sha256(token));
    if (c) return c.id;
  }
  if (!create) return null;
  const fresh = sec.newToken();
  const id = Number(run('INSERT INTO carts (guest_token_hash) VALUES (?)', sec.sha256(fresh)).lastInsertRowid);
  setCookie(ctx.res, CART_COOKIE, fresh, 60 * 86400);
  return id;
}
function cartView(cartId) {
  const rows = cartId ? all(`
    SELECT ci.variant_id, ci.qty, v.name AS color, v.hex, v.stock, p.id AS product_id, p.slug, p.name,
           p.image, p.price_cents, p.active
    FROM cart_items ci JOIN variants v ON v.id = ci.variant_id JOIN products p ON p.id = v.product_id
    WHERE ci.cart_id = ? ORDER BY ci.added_at, ci.variant_id`, cartId) : [];
  const items = rows.map((r) => {
    let problem = null;
    if (!r.active) problem = 'No longer available';
    else if (r.stock === 0) problem = 'Sold out';
    else if (r.qty > r.stock) problem = `Only ${r.stock} left`;
    return {
      variantId: r.variant_id, productId: r.product_id, slug: r.slug, name: r.name, color: r.color, hex: r.hex,
      image: r.image, unitPrice: r.price_cents, qty: r.qty, stock: r.stock, lineTotal: r.price_cents * r.qty, problem,
    };
  });
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const shipping = items.length ? config.shippingCents : 0;
  return {
    items, subtotal, shipping, total: subtotal + shipping,
    count: items.reduce((s, i) => s + i.qty, 0),
    canCheckout: items.length > 0 && items.every((i) => !i.problem),
  };
}
const touchCart = (cartId) => run(`UPDATE carts SET updated_at = datetime('now') WHERE id = ?`, cartId);

function setCartQty(cartId, variantId, qty) {
  if (qty <= 0) run('DELETE FROM cart_items WHERE cart_id = ? AND variant_id = ?', cartId, variantId);
  else run(`INSERT INTO cart_items (cart_id, variant_id, qty) VALUES (?, ?, ?)
            ON CONFLICT(cart_id, variant_id) DO UPDATE SET qty = excluded.qty`, cartId, variantId, qty);
  touchCart(cartId);
}

// When a guest logs in, whatever they put in the cart joins their saved cart.
function mergeGuestCart(ctx, userId) {
  const token = ctx.cookies[CART_COOKIE];
  if (!token) return;
  setCookie(ctx.res, CART_COOKIE, '', 0);
  const guest = one('SELECT id FROM carts WHERE guest_token_hash = ?', sec.sha256(token));
  if (!guest) return;
  tx(() => {
    const userCart = one('SELECT id FROM carts WHERE user_id = ?', userId);
    if (!userCart) {
      run('UPDATE carts SET user_id = ?, guest_token_hash = NULL WHERE id = ?', userId, guest.id);
      return;
    }
    for (const item of all('SELECT variant_id, qty FROM cart_items WHERE cart_id = ?', guest.id)) {
      const existing = one('SELECT qty FROM cart_items WHERE cart_id = ? AND variant_id = ?', userCart.id, item.variant_id);
      setCartQty(userCart.id, item.variant_id, Math.min((existing ? existing.qty : 0) + item.qty, MAX_QTY));
    }
    run('DELETE FROM carts WHERE id = ?', guest.id);
  });
}

// ------------------------------------------------------------------- orders
function newOrderNumber() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let s = '';
    for (const b of crypto.randomBytes(6)) s += alphabet[b % alphabet.length];
    const number = `BL-${s}`;
    if (!one('SELECT 1 FROM orders WHERE number = ?', number)) return number;
  }
}
function orderJson(o, { withCustomer = false } = {}) {
  const items = all('SELECT oi.*, p.slug FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE order_id = ? ORDER BY oi.id', o.id);
  const out = {
    number: o.number, status: o.status, createdAt: o.created_at, updatedAt: o.updated_at, email: o.email,
    subtotal: o.subtotal_cents, shipping: o.shipping_cents, total: o.total_cents, paymentRef: o.payment_ref,
    shipTo: { name: o.ship_name, line1: o.ship_line1, line2: o.ship_line2, city: o.ship_city, postal: o.ship_postal, country: o.ship_country },
    items: items.map((i) => ({
      productName: i.product_name, variantName: i.variant_name, image: i.image, slug: i.slug,
      unitPrice: i.unit_price_cents, qty: i.qty, lineTotal: i.unit_price_cents * i.qty,
    })),
    units: items.reduce((s, i) => s + i.qty, 0),
  };
  if (withCustomer) {
    const u = one('SELECT name, email FROM users WHERE id = ?', o.user_id);
    out.customer = u ? { name: u.name, email: u.email } : null;
  }
  return out;
}

// ------------------------------------------------------------------- limits
const loginLimit = sec.rateLimiter(10, 10 * 60 * 1000);
const signupLimit = sec.rateLimiter(10, 60 * 60 * 1000);
const formLimit = sec.rateLimiter(20, 10 * 60 * 1000);

// ------------------------------------------------------------------- routes
const routes = [];
const route = (method, pattern, handler) => {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handler });
};

// --- site & session
route('GET', '/api/site', () => ({
  featured: getSetting('featured_product', 'house-blend'),
  categories: CATEGORIES,
  links: getSetting('links', {}),
}));

route('GET', '/api/me', (ctx) => ({ user: publicUser(ctx.user), cartCount: cartView(findCart(ctx, false)).count }));

route('POST', '/api/auth/signup', async (ctx) => {
  if (signupLimit(ctx.ip)) fail(429, 'Too many sign-ups from this device. Please try again later.');
  const name = text(ctx.body.name, { min: 1, max: 80, field: 'Name' });
  const mail = email(ctx.body.email);
  const password = typeof ctx.body.password === 'string' ? ctx.body.password : '';
  if (password.length < 8) fail(400, 'Password must be at least 8 characters.');
  if (password.length > 200) fail(400, 'Password is too long.');
  if (one('SELECT id FROM users WHERE email = ?', mail)) fail(409, 'An account with this email already exists. Please log in instead.');
  const hash = await sec.hashPassword(password);
  const id = Number(run('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)', mail, name, hash).lastInsertRowid);
  startSession(ctx, id);
  mergeGuestCart(ctx, id);
  ctx.user = { id, email: mail, name, isOwner: false };
  return { user: publicUser(ctx.user), cart: cartView(findCart(ctx, false)) };
});

route('POST', '/api/auth/login', async (ctx) => {
  const mail = typeof ctx.body.email === 'string' ? ctx.body.email.trim().toLowerCase() : '';
  const password = typeof ctx.body.password === 'string' ? ctx.body.password : '';
  if (loginLimit(`${ctx.ip}|${mail}`) || loginLimit(ctx.ip)) fail(429, 'Too many login attempts. Please wait a few minutes and try again.');
  if (!mail || !password) fail(400, 'Please enter your email and password.');
  const u = one('SELECT * FROM users WHERE email = ?', mail);
  if (!u) { await sec.burnTime(password); fail(401, 'Email or password is incorrect.'); }
  if (!(await sec.verifyPassword(password, u.password_hash))) fail(401, 'Email or password is incorrect.');
  startSession(ctx, u.id);
  mergeGuestCart(ctx, u.id);
  ctx.user = { id: u.id, email: u.email, name: u.name, isOwner: !!u.is_owner };
  return { user: publicUser(ctx.user), cart: cartView(findCart(ctx, false)) };
});

route('POST', '/api/auth/logout', (ctx) => {
  const token = ctx.cookies[SESSION_COOKIE];
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sec.sha256(token));
  setCookie(ctx.res, SESSION_COOKIE, '', 0);
  return { ok: true };
});

// --- catalogue
route('GET', '/api/products', (ctx) => {
  const category = ctx.query.get('category');
  const rows = category
    ? all('SELECT * FROM products WHERE active = 1 AND category = ? ORDER BY sort, id', category)
    : all('SELECT * FROM products WHERE active = 1 ORDER BY sort, id');
  const cat = category ? CATEGORIES.find((c) => c.slug === category) : null;
  if (category && !cat) fail(404, 'No such category.');
  return { category: cat, products: rows.map(productJson) };
});

route('GET', '/api/products/:slug', (ctx) => {
  const p = findProduct(ctx.params.slug);
  const product = productJson(p);
  let viewer = { canReview: false, hasReviewed: false, loggedIn: !!ctx.user };
  if (ctx.user) {
    const bought = one(`SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
                        WHERE o.user_id = ? AND oi.product_id = ? AND o.status != 'cancelled' LIMIT 1`, ctx.user.id, p.id);
    const reviewed = one('SELECT 1 FROM reviews WHERE user_id = ? AND product_id = ?', ctx.user.id, p.id);
    viewer = { loggedIn: true, bought: !!bought, hasReviewed: !!reviewed, canReview: !!bought && !reviewed };
  }
  return { product, viewer };
});

route('GET', '/api/search', (ctx) => {
  const q = (ctx.query.get('q') || '').trim().slice(0, 80);
  if (!q) return { q, products: [] };
  const like = `%${q.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
  const rows = all(`SELECT DISTINCT p.* FROM products p LEFT JOIN variants v ON v.product_id = p.id
    WHERE p.active = 1 AND (p.name LIKE ?1 ESCAPE '\\' OR p.category LIKE ?1 ESCAPE '\\' OR p.tagline LIKE ?1 ESCAPE '\\'
      OR p.description LIKE ?1 ESCAPE '\\' OR v.name LIKE ?1 ESCAPE '\\' OR p.specs LIKE ?1 ESCAPE '\\')
    ORDER BY p.sort, p.id`, like);
  // Also match plain letters against accented names (e.g. "cafe" finds "café")
  const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const extra = all('SELECT * FROM products WHERE active = 1').filter((p) => plain(p.name).includes(plain(q)) && !rows.some((r) => r.id === p.id));
  return { q, products: rows.concat(extra).map(productJson) };
});

// --- reviews (only customers who bought the product can write one)
route('GET', '/api/reviews', (ctx) => {
  const slug = ctx.query.get('product');
  const limit = Math.min(Number(ctx.query.get('limit')) || 100, 200);
  const where = slug ? 'WHERE p.slug = ?' : '';
  const args = slug ? [slug] : [];
  const summary = one(`SELECT COUNT(*) AS n, AVG(r.rating) AS avg FROM reviews r JOIN products p ON p.id = r.product_id ${where}`, ...args);
  const reviews = all(`SELECT r.id, r.rating, r.body, r.created_at, u.name, p.name AS product_name, p.slug
    FROM reviews r JOIN users u ON u.id = r.user_id JOIN products p ON p.id = r.product_id ${where}
    ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit}`, ...args);
  return {
    summary: { count: summary.n, average: summary.n ? Math.round(summary.avg * 10) / 10 : null },
    reviews: reviews.map((r) => ({
      id: r.id, rating: r.rating, body: r.body, createdAt: r.created_at, author: displayName(r.name),
      product: { name: r.product_name, slug: r.slug }, verified: true,
    })),
  };
});

route('POST', '/api/products/:slug/reviews', (ctx) => {
  const user = requireUser(ctx);
  const p = findProduct(ctx.params.slug);
  const rating = int(ctx.body.rating, { min: 1, max: 5, field: 'Rating' });
  const body = text(ctx.body.body, { min: 10, max: 1000, field: 'Review' });
  const bought = one(`SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
                      WHERE o.user_id = ? AND oi.product_id = ? AND o.status != 'cancelled' LIMIT 1`, user.id, p.id);
  if (!bought) fail(403, 'Only customers who bought this product can review it.');
  if (one('SELECT 1 FROM reviews WHERE user_id = ? AND product_id = ?', user.id, p.id)) fail(409, 'You have already reviewed this product.');
  run('INSERT INTO reviews (product_id, user_id, rating, body) VALUES (?, ?, ?, ?)', p.id, user.id, rating, body);
  return { ok: true };
});

// --- cart
route('GET', '/api/cart', (ctx) => cartView(findCart(ctx, false)));

route('POST', '/api/cart/items', (ctx) => {
  const variantId = int(ctx.body.variantId, { min: 1, field: 'Product' });
  const qty = int(ctx.body.qty === undefined ? 1 : ctx.body.qty, { min: 1, max: MAX_QTY, field: 'Quantity' });
  const v = one(`SELECT v.id, v.name, v.stock, p.name AS product, p.active FROM variants v JOIN products p ON p.id = v.product_id
                 WHERE v.id = ?`, variantId) || fail(404, 'That product could not be found.');
  if (!v.active) fail(409, 'This product is no longer available.');
  if (v.stock === 0) fail(409, `Sorry, ${v.product} in ${v.name} is sold out.`);
  const cartId = findCart(ctx, true);
  const existing = one('SELECT qty FROM cart_items WHERE cart_id = ? AND variant_id = ?', cartId, variantId);
  const have = existing ? existing.qty : 0;
  const want = have + qty;
  if (want > MAX_QTY) fail(409, `You can buy up to ${MAX_QTY} of each item.`);
  if (want > v.stock) fail(409, `Only ${v.stock} left in ${v.name}${have ? ` and ${have} ${have === 1 ? 'is' : 'are'} already in your cart` : ''}.`);
  setCartQty(cartId, variantId, want);
  return cartView(cartId);
});

route('PATCH', '/api/cart/items/:variantId', (ctx) => {
  const variantId = int(Number(ctx.params.variantId), { min: 1, field: 'Product' });
  const qty = int(ctx.body.qty, { min: 0, max: MAX_QTY, field: 'Quantity' });
  const cartId = findCart(ctx, false) || fail(404, 'Your cart is empty.');
  const existing = one('SELECT qty FROM cart_items WHERE cart_id = ? AND variant_id = ?', cartId, variantId) || fail(404, 'That item is not in your cart.');
  const v = one('SELECT stock, name FROM variants WHERE id = ?', variantId);
  if (qty > existing.qty && qty > v.stock) fail(409, v.stock ? `Only ${v.stock} left in ${v.name}.` : `${v.name} is sold out.`);
  setCartQty(cartId, variantId, qty);
  return cartView(cartId);
});

route('DELETE', '/api/cart/items/:variantId', (ctx) => {
  const cartId = findCart(ctx, false);
  if (cartId) setCartQty(cartId, Number(ctx.params.variantId), 0);
  return cartView(cartId);
});

// --- checkout: pretend payment, real order, real stock change
route('POST', '/api/checkout', (ctx) => {
  const user = requireUser(ctx);
  const b = ctx.body;
  const ship = {
    name: text(b.name, { min: 1, max: 100, field: 'Full name' }),
    line1: text(b.line1, { min: 1, max: 200, field: 'Address' }),
    line2: text(b.line2, { max: 200, field: 'Address line 2' }),
    city: text(b.city, { min: 1, max: 100, field: 'City' }),
    postal: text(b.postal, { min: 1, max: 20, field: 'Postal code' }),
    country: text(b.country, { min: 1, max: 60, field: 'Country' }),
  };
  if (b.payment !== 'test') fail(400, 'Please choose the test payment option.');
  const cartId = findCart(ctx, false);

  const order = tx(() => {
    const cart = cartView(cartId);
    if (!cart.items.length) fail(400, 'Your cart is empty.');
    for (const it of cart.items) {
      if (it.problem === 'No longer available') fail(409, `${it.name} is no longer available. Please remove it from your cart.`);
      const r = run('UPDATE variants SET stock = stock - ? WHERE id = ? AND stock >= ?', it.qty, it.variantId, it.qty);
      if (Number(r.changes) !== 1) {
        fail(409, it.stock === 0
          ? `${it.name} in ${it.color} just sold out. Please remove it from your cart.`
          : `Only ${it.stock} of ${it.name} in ${it.color} left. Please update your cart.`);
      }
    }
    const number = newOrderNumber();
    const paymentRef = 'TEST-' + crypto.randomBytes(5).toString('hex').toUpperCase();
    const o = run(`INSERT INTO orders (number, user_id, email, status, subtotal_cents, shipping_cents, total_cents,
        ship_name, ship_line1, ship_line2, ship_city, ship_postal, ship_country, payment_ref)
      VALUES (?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    number, user.id, user.email, cart.subtotal, cart.shipping, cart.total,
    ship.name, ship.line1, ship.line2, ship.city, ship.postal, ship.country, paymentRef);
    const orderId = Number(o.lastInsertRowid);
    const ins = 'INSERT INTO order_items (order_id, product_id, variant_id, product_name, variant_name, image, unit_price_cents, qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
    for (const it of cart.items) run(ins, orderId, it.productId, it.variantId, it.name, it.color, it.image, it.unitPrice, it.qty);
    run('DELETE FROM cart_items WHERE cart_id = ?', cartId);
    return one('SELECT * FROM orders WHERE id = ?', orderId);
  });
  return { order: orderJson(order) };
});

route('GET', '/api/orders', (ctx) => {
  const user = requireUser(ctx);
  return { orders: all('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC', user.id).map((o) => orderJson(o)) };
});

route('GET', '/api/orders/:number', (ctx) => {
  const user = requireUser(ctx);
  const o = one('SELECT * FROM orders WHERE number = ?', ctx.params.number);
  if (!o || (o.user_id !== user.id && !user.isOwner)) fail(404, 'Order not found.');
  return { order: orderJson(o) };
});

// --- email sign-up and support messages
route('POST', '/api/subscribe', (ctx) => {
  if (formLimit(ctx.ip)) fail(429, 'Too many requests. Please try again in a few minutes.');
  const mail = email(ctx.body.email);
  const r = run('INSERT INTO subscribers (email) VALUES (?) ON CONFLICT(email) DO NOTHING', mail);
  return { ok: true, already: Number(r.changes) === 0 };
});

route('POST', '/api/support', (ctx) => {
  if (formLimit(ctx.ip)) fail(429, 'Too many requests. Please try again in a few minutes.');
  const name = text(ctx.body.name, { min: 1, max: 100, field: 'Name' });
  const mail = email(ctx.body.email);
  const orderNumber = text(ctx.body.orderNumber, { max: 20, field: 'Order number' }).toUpperCase();
  const body = text(ctx.body.message, { min: 5, max: 4000, field: 'Message' });
  run('INSERT INTO messages (name, email, order_number, body) VALUES (?, ?, ?, ?)', name, mail, orderNumber, body);
  return { ok: true };
});

// ------------------------------------------------------------ owner routes
route('GET', '/api/admin/summary', (ctx) => {
  requireOwner(ctx);
  const live = `status != 'cancelled'`;
  const totals = one(`SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS revenue FROM orders WHERE ${live}`);
  const week = one(`SELECT COUNT(*) AS orders, COALESCE(SUM(total_cents), 0) AS revenue FROM orders WHERE ${live} AND created_at >= datetime('now', '-7 days')`);
  const units = one(`SELECT COALESCE(SUM(oi.qty), 0) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.${live}`).n;
  return {
    revenue: totals.revenue, orders: totals.orders, units,
    averageOrder: totals.orders ? Math.round(totals.revenue / totals.orders) : 0,
    last7Days: { revenue: week.revenue, orders: week.orders },
    cancelled: one(`SELECT COUNT(*) AS n FROM orders WHERE status = 'cancelled'`).n,
    toShip: one(`SELECT COUNT(*) AS n FROM orders WHERE status = 'paid'`).n,
    customers: one('SELECT COUNT(*) AS n FROM users WHERE is_owner = 0').n,
    subscribers: one('SELECT COUNT(*) AS n FROM subscribers').n,
    openMessages: one('SELECT COUNT(*) AS n FROM messages WHERE handled = 0').n,
    stockUnits: one('SELECT COALESCE(SUM(v.stock), 0) AS n FROM variants v JOIN products p ON p.id = v.product_id WHERE p.active = 1').n,
    lowStock: all(`SELECT v.id, v.name, v.sku, v.stock, p.name AS product FROM variants v JOIN products p ON p.id = v.product_id
                   WHERE p.active = 1 AND v.stock <= ? ORDER BY v.stock, p.name`, config.lowStockAt),
    recentOrders: all('SELECT * FROM orders ORDER BY id DESC LIMIT 5').map((o) => orderJson(o, { withCustomer: true })),
    lowStockAt: config.lowStockAt,
  };
});

route('GET', '/api/admin/orders', (ctx) => {
  requireOwner(ctx);
  const status = ctx.query.get('status');
  const rows = status && ORDER_STATUSES.includes(status)
    ? all('SELECT * FROM orders WHERE status = ? ORDER BY id DESC', status)
    : all('SELECT * FROM orders ORDER BY id DESC');
  return { orders: rows.map((o) => orderJson(o, { withCustomer: true })), statuses: ORDER_STATUSES };
});

route('PATCH', '/api/admin/orders/:number', (ctx) => {
  requireOwner(ctx);
  const status = ctx.body.status;
  if (!ORDER_STATUSES.includes(status)) fail(400, 'Unknown order status.');
  const updated = tx(() => {
    const o = one('SELECT * FROM orders WHERE number = ?', ctx.params.number) || fail(404, 'Order not found.');
    if (o.status === status) return o;
    if (o.status === 'cancelled') fail(409, 'This order was cancelled and its stock was returned, so it cannot be reopened.');
    if (status === 'cancelled') {
      // Put the items back on the shelf.
      for (const it of all('SELECT variant_id, qty FROM order_items WHERE order_id = ?', o.id)) {
        run('UPDATE variants SET stock = stock + ? WHERE id = ?', it.qty, it.variant_id);
      }
    }
    run(`UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?`, status, o.id);
    return one('SELECT * FROM orders WHERE id = ?', o.id);
  });
  return { order: orderJson(updated, { withCustomer: true }) };
});

route('GET', '/api/admin/products', (ctx) => {
  requireOwner(ctx);
  return {
    products: all('SELECT * FROM products ORDER BY sort, id').map((p) => {
      const sold = one(`SELECT COALESCE(SUM(oi.qty), 0) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
                        WHERE oi.product_id = ? AND o.status != 'cancelled'`, p.id).n;
      return { ...productJson(p), sold };
    }),
    lowStockAt: config.lowStockAt,
  };
});

route('PATCH', '/api/admin/products/:id', (ctx) => {
  requireOwner(ctx);
  const id = int(Number(ctx.params.id), { min: 1, field: 'Product' });
  one('SELECT id FROM products WHERE id = ?', id) || fail(404, 'Product not found.');
  if (ctx.body.price !== undefined) {
    const price = int(ctx.body.price, { min: 0, max: 10000000, field: 'Price (in cents)' });
    run('UPDATE products SET price_cents = ? WHERE id = ?', price, id);
  }
  if (ctx.body.active !== undefined) run('UPDATE products SET active = ? WHERE id = ?', ctx.body.active ? 1 : 0, id);
  return { product: productJson(one('SELECT * FROM products WHERE id = ?', id)) };
});

route('PATCH', '/api/admin/variants/:id', (ctx) => {
  requireOwner(ctx);
  const id = int(Number(ctx.params.id), { min: 1, field: 'Variant' });
  const stock = int(ctx.body.stock, { min: 0, max: 1000000, field: 'Stock' });
  const r = run('UPDATE variants SET stock = ? WHERE id = ?', stock, id);
  if (Number(r.changes) !== 1) fail(404, 'Variant not found.');
  return { variant: one('SELECT id, name, sku, stock FROM variants WHERE id = ?', id) };
});

route('GET', '/api/admin/subscribers', (ctx) => {
  requireOwner(ctx);
  return { subscribers: all('SELECT id, email, created_at AS createdAt FROM subscribers ORDER BY id DESC') };
});

route('GET', '/api/admin/subscribers.csv', (ctx) => {
  requireOwner(ctx);
  const rows = all('SELECT email, created_at FROM subscribers ORDER BY id');
  const csv = 'email,subscribed_at\n' + rows.map((r) => `"${r.email.replace(/"/g, '""')}",${r.created_at}`).join('\n') + '\n';
  return { __raw: csv, type: 'text/csv; charset=utf-8', filename: 'belatte-subscribers.csv' };
});

route('DELETE', '/api/admin/subscribers/:id', (ctx) => {
  requireOwner(ctx);
  run('DELETE FROM subscribers WHERE id = ?', Number(ctx.params.id));
  return { ok: true };
});

route('GET', '/api/admin/messages', (ctx) => {
  requireOwner(ctx);
  return { messages: all('SELECT id, name, email, order_number AS orderNumber, body, handled, created_at AS createdAt FROM messages ORDER BY handled, id DESC') };
});

route('PATCH', '/api/admin/messages/:id', (ctx) => {
  requireOwner(ctx);
  run('UPDATE messages SET handled = ? WHERE id = ?', ctx.body.handled ? 1 : 0, Number(ctx.params.id));
  return { ok: true };
});

route('GET', '/api/admin/reviews', (ctx) => {
  requireOwner(ctx);
  return {
    reviews: all(`SELECT r.id, r.rating, r.body, r.created_at AS createdAt, u.name, u.email, p.name AS product
                  FROM reviews r JOIN users u ON u.id = r.user_id JOIN products p ON p.id = r.product_id ORDER BY r.id DESC`),
  };
});

route('DELETE', '/api/admin/reviews/:id', (ctx) => {
  requireOwner(ctx);
  run('DELETE FROM reviews WHERE id = ?', Number(ctx.params.id));
  return { ok: true };
});

route('GET', '/api/admin/settings', (ctx) => {
  requireOwner(ctx);
  return { links: getSetting('links', {}), linkKeys: LINK_KEYS, ownerEmail: ctx.user.email };
});

route('PUT', '/api/admin/settings', (ctx) => {
  requireOwner(ctx);
  const input = ctx.body.links || {};
  const links = {};
  for (const key of LINK_KEYS) {
    const v = text(input[key], { max: 500, field: `Link for ${key}` });
    if (v && !/^https?:\/\/[^\s]+$/i.test(v) && !/^\/[^\s]*$/.test(v)) fail(400, `The ${key} link must start with https:// (or / for a page on this site).`);
    if (v) links[key] = v;
  }
  setSetting('links', links);
  return { links };
});

route('POST', '/api/admin/password', async (ctx) => {
  const owner = requireOwner(ctx);
  const current = typeof ctx.body.current === 'string' ? ctx.body.current : '';
  const next = typeof ctx.body.next === 'string' ? ctx.body.next : '';
  if (next.length < 10) fail(400, 'The new password must be at least 10 characters.');
  const u = one('SELECT password_hash FROM users WHERE id = ?', owner.id);
  if (!(await sec.verifyPassword(current, u.password_hash))) fail(401, 'Your current password is incorrect.');
  run('UPDATE users SET password_hash = ? WHERE id = ?', await sec.hashPassword(next), owner.id);
  // Sign out every other session of the owner.
  run('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?', owner.id, sec.sha256(ctx.cookies[SESSION_COOKIE]));
  return { ok: true };
});

// ------------------------------------------------------------------ handler
function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Request is too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handle(req, res, url) {
  try {
    const match = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
    if (!match) {
      const exists = routes.some((r) => r.re.test(url.pathname));
      fail(exists ? 405 : 404, exists ? 'Method not allowed.' : 'Not found.');
    }
    const ctx = { req, res, query: url.searchParams, params: {}, body: {}, cookies: parseCookies(req) };
    ctx.ip = req.socket.remoteAddress || '';
    const m = url.pathname.match(match.re);
    match.keys.forEach((k, i) => { ctx.params[k] = decodeURIComponent(m[i + 1]); });

    if (req.method !== 'GET') {
      // Basic CSRF protection: same-origin requests with a JSON body only.
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) fail(403, 'Cross-site request blocked.');
      const raw = await readBody(req);
      if (raw) {
        if (!String(req.headers['content-type'] || '').includes('application/json')) fail(415, 'Send JSON.');
        try { ctx.body = JSON.parse(raw); } catch { fail(400, 'Invalid JSON.'); }
        if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) fail(400, 'Invalid JSON.');
      } else if (!req.headers['content-type'] || !String(req.headers['content-type']).includes('application/json')) {
        fail(415, 'Send JSON.');
      }
    }
    ctx.user = loadUser(ctx.cookies);
    const result = await match.handler(ctx);
    if (result && result.__raw !== undefined) {
      res.writeHead(200, {
        'Content-Type': result.type, 'Cache-Control': 'no-store',
        'Content-Disposition': `attachment; filename="${result.filename}"`,
      });
      res.end(result.__raw);
      return;
    }
    sendJson(res, 200, result);
  } catch (err) {
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
    console.error(err);
    sendJson(res, 500, { error: 'Something went wrong on our side. Please try again.' });
  }
}

module.exports = { handle, ensureOwner };
