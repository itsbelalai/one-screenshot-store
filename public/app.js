'use strict';
// BELATTE storefront: a small single-page app on top of the JSON API.
(() => {
  // ------------------------------------------------------------- helpers
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (cents) => '$' + (cents / 100).toLocaleString('en-US', cents % 100 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  const money2 = (cents) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const toDate = (s) => new Date(String(s).replace(' ', 'T') + 'Z');
  const fmtDate = (s) => toDate(s).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' });
  const initials = (name) => String(name).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const imgSrc = (u) => esc(u);
  const safeNext = (n) => (n && n.startsWith('/') && !n.startsWith('//') ? n : null);
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  async function api(path, { method = 'GET', body } = {}) {
    const opts = { method, headers: {}, credentials: 'same-origin' };
    if (method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body || {});
    }
    let res;
    try { res = await fetch(path, opts); } catch {
      throw new Error('Could not reach the store. Is the server running?');
    }
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const state = { user: null, cartCount: 0, site: { links: {}, featured: 'house-blend', categories: [] } };
  const categoryName = (slug) => ((state.site.categories || []).find((c) => c.slug === slug) || { name: slug }).name;

  // ---------------------------------------------------------------- icons
  const icon = {
    arrow: '<svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15M13.5 6.5 19 12l-5.5 5.5"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.4l2.95 6.2 6.75.83-4.98 4.66 1.3 6.71L12 17.5l-6.02 3.3 1.3-6.71-4.98-4.66 6.75-.83z"/></svg>',
    instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="5"/><circle cx="12" cy="12" r="4.1"/><circle cx="17.4" cy="6.6" r="1.05" fill="currentColor" stroke="none"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8c1.6.4 7.8.4 7.8.4s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15.1V8.9l5.3 3.1z"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.8 3h3.1l-6.8 7.8L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.3-8.3L2 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z"/></svg>',
    tiktok: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.6 3c.3 2.2 1.6 3.7 3.9 3.9v3a7 7 0 0 1-3.9-1.2v6.1A5.6 5.6 0 1 1 11 9.3v3.1a2.6 2.6 0 1 0 2.6 2.6V3z"/></svg>',
  };

  function stars(value, cls = '') {
    const row = icon.star.repeat(5);
    const pct = value ? Math.max(0, Math.min(100, (value / 5) * 100)) : 0;
    const label = value ? `${value} out of 5 stars` : 'No rating yet';
    return `<span class="stars ${cls}" role="img" aria-label="${label}"><span class="row base">${row}</span><span class="fill" style="width:${pct}%"><span class="row">${row}</span></span></span>`;
  }

  // ------------------------------------------------- playful coffee artwork
  const beanSvg = () => '<svg viewBox="0 0 24 32" aria-hidden="true"><ellipse cx="12" cy="16" rx="10.5" ry="14.5" fill="currentColor"/><ellipse cx="7.6" cy="10" rx="2.4" ry="4.2" fill="#fff" opacity=".16"/><path d="M12.5 3.5c-4.5 5 3.5 8.5-.5 12.5s3.5 8 0 12.5" stroke="rgba(245,235,221,.55)" stroke-width="2" fill="none" stroke-linecap="round"/></svg>';

  // beans: [x, y, size, rotation, seconds, delay, colour, extra class]
  // Each bean first drops in and bounces (outer span), then floats forever (inner span).
  const floatingBeans = (beans, cls = '', dropFrom = 0.15) => `<div class="beans ${cls}" aria-hidden="true">${beans.map(([x, y, s, r, d, delay, c, extra = ''], i) =>
    `<span class="bean ${extra}" style="--x:${x};--y:${y};--s:${s}px;--c:${c};--drop:${(dropFrom + i * 0.13).toFixed(2)}s"><span class="bean-body" style="--r:${r}deg;--d:${d}s;--delay:${delay}s;--dx:${(r % 2 ? 7 : -6)}px;--spin:${r > 0 ? 16 : -16}deg">${beanSvg()}</span></span>`).join('')}</div>`;

  // A little cup with a face and rising steam.
  const steamCupSvg = (cls = '') => `<svg class="steam-cup ${cls}" viewBox="0 0 64 64" aria-hidden="true">
      <g class="steam" fill="none" stroke="#A0826B" stroke-width="2.4" stroke-linecap="round">
        <path d="M23 21c-3-4 3-6 0-10"/><path d="M31 21c-3-4 3-6 0-10"/><path d="M39 21c-3-4 3-6 0-10"/>
      </g>
      <ellipse cx="31" cy="55" rx="23" ry="4.2" fill="#EADBC6" stroke="#5A3A28" stroke-width="2"/>
      <path d="M46 31h3.5a5.5 5.5 0 0 1 0 11H45" fill="none" stroke="#3B2418" stroke-width="2.4"/>
      <path d="M13.5 26h33v12a15 15 0 0 1-15 15h-3a15 15 0 0 1-15-15z" fill="#FFFAF3" stroke="#3B2418" stroke-width="2.4" stroke-linejoin="round"/>
      <ellipse cx="30" cy="26.5" rx="16.5" ry="3" fill="#5A3A28"/>
      <path d="M14.5 33.5h31" stroke="#FF6A00" stroke-width="3"/>
      <circle cx="25" cy="41" r="1.5" fill="#3B2418"/><circle cx="35" cy="41" r="1.5" fill="#3B2418"/>
      <path d="M27.4 44.6q2.6 2.2 5.2 0" fill="none" stroke="#3B2418" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="21.5" cy="44" r="2" fill="#FF6A00" opacity=".25"/><circle cx="38.5" cy="44" r="2" fill="#FF6A00" opacity=".25"/>
    </svg>`;

  function roastGaugeSvg() {
    return `<svg viewBox="0 0 200 120" aria-hidden="true" font-family="ui-rounded, -apple-system, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="11">
      <g fill="none" stroke-width="16">
        <path d="M30 92A70 70 0 0 1 63.5 32.4" stroke="#E2B98A"/>
        <path d="M66.5 30.6A70 70 0 0 1 133.5 30.6" stroke="#9A6B47"/>
        <path d="M136.5 32.4A70 70 0 0 1 170 92" stroke="#3B2418"/>
      </g>
      <g class="gauge-needle"><path d="M100 92V40" stroke="#FF6A00" stroke-width="5" stroke-linecap="round"/></g>
      <circle cx="100" cy="92" r="8" fill="#3B2418"/><circle cx="100" cy="92" r="3" fill="#FF6A00"/>
      <text x="30" y="114" text-anchor="middle" fill="#7A5A45">Light</text>
      <text x="100" y="14" text-anchor="middle" fill="#A34100">Medium</text>
      <text x="170" y="114" text-anchor="middle" fill="#7A5A45">Dark</text>
    </svg>`;
  }
  function bagSvg() {
    return `<svg viewBox="0 0 200 130" aria-hidden="true">
      <g class="bob">
        <path d="M70 24q0-6 6-6h48q6 0 6 6v86q0 6-6 6H76q-6 0-6-6z" fill="#E2C59E" stroke="#5A3A28" stroke-width="2.2"/>
        <path d="M70 32h60" stroke="#5A3A28" stroke-width="1.6" opacity=".5"/><path d="M70 36h60" stroke="#5A3A28" stroke-width="1" opacity=".35"/>
        <rect x="79" y="52" width="42" height="44" rx="4" fill="#3B2418"/>
        <text x="100" y="67" text-anchor="middle" fill="#F5EBDD" font-size="8.5" font-weight="800" letter-spacing=".8" font-family="Avenir Next Condensed, DIN Condensed, Arial Narrow, sans-serif">BELATTE</text>
        <rect x="83" y="72" width="34" height="2.6" fill="#FF6A00"/>
        <text x="100" y="88" text-anchor="middle" fill="#F5EBDD" font-size="11" font-weight="800" font-family="ui-rounded, -apple-system, Arial, sans-serif">12 oz</text>
      </g>
      <g fill="#5A3A28"><ellipse cx="146" cy="117" rx="5" ry="7" transform="rotate(60 146 117)"/><ellipse cx="158" cy="120" rx="4.5" ry="6.4" transform="rotate(-30 158 120)"/><ellipse cx="50" cy="118" rx="4.6" ry="6.6" transform="rotate(30 50 118)"/></g>
    </svg>`;
  }
  function grindsSvg() {
    const pile = (cx, r, n, seed) => {
      let out = '';
      for (let i = 0; i < n; i++) {
        const t = (Math.sin(i * 12.9898 + seed) * 43758.5453) % 1;
        const u = (Math.sin(i * 78.233 + seed) * 12345.678) % 1;
        const a = Math.abs(t) * Math.PI;
        const d = Math.sqrt(Math.abs(u));
        const x = cx + Math.cos(a) * 26 * d;
        const y = 84 - Math.sin(a) * 22 * d;
        out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/>`;
      }
      return out;
    };
    const bean = (x, y, rot) => `<g transform="translate(${x} ${y}) rotate(${rot})"><ellipse rx="7.5" ry="10.5" fill="#5A3A28"/><path d="M.4-9.5c-3.2 3.6 2.6 6-.4 9.5s2.6 6 0 9" stroke="#EADBC6" stroke-width="1.5" fill="none" stroke-linecap="round"/></g>`;
    return `<svg viewBox="0 0 210 110" aria-hidden="true" font-family="ui-rounded, -apple-system, Helvetica Neue, Arial, sans-serif" font-weight="700" font-size="11">
      <g class="wiggle" style="transform-origin:35px 80px">${bean(24, 76, -30)}${bean(44, 74, 25)}${bean(34, 60, 70)}</g>
      <g fill="#3B2418">${pile(105, 1.3, 150, 1)}</g>
      <g fill="#9A6B47">${pile(175, 2.3, 60, 7)}</g>
      <g fill="#7A5A45" text-anchor="middle"><text x="35" y="106">Whole</text><text x="105" y="106">Espresso</text><text x="175" y="106">Filter</text></g>
    </svg>`;
  }
  function parcelSvg() {
    return `<svg viewBox="0 0 200 120" aria-hidden="true">
      <g stroke="#A0826B" stroke-width="3" stroke-linecap="round"><path d="M22 56h22"/><path d="M14 70h30"/><path d="M26 84h18"/></g>
      <g class="bob">
        <path d="M58 44l42-16 42 16-42 16z" fill="#E8CDA6" stroke="#5A3A28" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M58 44v48l42 16V60z" fill="#D9B88E" stroke="#5A3A28" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M142 44v48l-42 16V60z" fill="#C9A47A" stroke="#5A3A28" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M79 36l42 16v14" fill="none" stroke="#FF6A00" stroke-width="7" stroke-linejoin="round"/>
        <g transform="translate(78 82) rotate(-20)"><ellipse rx="6" ry="8.4" fill="#3B2418"/><path d="M.3-7.6c-2.6 2.9 2 4.8-.3 7.6s2 4.8 0 7.2" stroke="#E8CDA6" stroke-width="1.3" fill="none" stroke-linecap="round"/></g>
      </g>
    </svg>`;
  }

  // ----------------------------------------------------------------- ui bits
  let toastTimer;
  function toast(html, { error = false } = {}) {
    const el = $('#toast');
    el.innerHTML = html;
    el.classList.toggle('error', error);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 4500);
  }
  function setCartCount(n, { bump = false } = {}) {
    state.cartCount = n;
    const b = $('#cart-count');
    const wasHidden = b.hidden;
    b.textContent = n > 99 ? '99+' : String(n);
    b.hidden = !n;
    $('#cart-link').setAttribute('aria-label', n ? `Cart, ${n} item${n === 1 ? '' : 's'}` : 'Cart, empty');
    if (n && (bump || wasHidden) && motionOn()) {
      b.classList.remove('bump', 'pop'); void b.offsetWidth; b.classList.add(wasHidden ? 'pop' : 'bump');
    }
  }
  // A little burst of beans arcs from the button into the cart icon.
  function flyBeansToCart(fromEl, landed) {
    const cart = $('#cart-link');
    if (!motionOn() || !fromEl || !cart || !Element.prototype.animate) { landed(); return; }
    const a = fromEl.getBoundingClientRect();
    const b = cart.getBoundingClientRect();
    const sx = a.left + a.width / 2, sy = a.top + a.height / 2;
    const dx = b.left + b.width / 2 - sx, dy = b.top + b.height / 2 - sy;
    let first = true;
    for (let i = 0; i < 6; i++) {
      const bean = document.createElement('span');
      bean.className = 'fly-bean';
      bean.innerHTML = beanSvg();
      bean.style.color = ['#3B2418', '#5A3A28', '#9A6B47'][i % 3];
      bean.style.left = `${sx - 7}px`;
      bean.style.top = `${sy - 10}px`;
      document.body.appendChild(bean);
      const spread = (Math.random() - 0.5) * 110;
      const lift = 70 + Math.random() * 70;
      const spin = (Math.random() > 0.5 ? 1 : -1) * (300 + Math.random() * 300);
      const anim = bean.animate([
        { transform: 'translate(0, 0) scale(.3) rotate(0deg)', opacity: 0 },
        { transform: `translate(${spread * 0.5}px, ${-lift * 0.55}px) scale(1.2, .85) rotate(${spin * 0.2}deg)`, opacity: 1, offset: 0.18 },
        { transform: `translate(${dx * 0.5 + spread * 0.4}px, ${Math.min(dy, 0) * 0.5 - lift}px) scale(.9, 1.15) rotate(${spin * 0.6}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${dx}px, ${dy}px) scale(.35) rotate(${spin}deg)`, opacity: 0.2 },
      ], { duration: 680 + i * 40, delay: i * 45, easing: 'cubic-bezier(.45, .05, .55, .95)', fill: 'both' });
      anim.onfinish = () => {
        bean.remove();
        if (first) { first = false; landed(); }
      };
    }
  }
  function cartHop() {
    const c = $('#cart-link');
    if (!motionOn()) return;
    c.classList.remove('got'); void c.offsetWidth; c.classList.add('got');
  }

  // ------------------------------------------------------------ scroll reveals
  // Turned on only when the device allows motion; otherwise everything is simply shown.
  const motionOn = () => document.documentElement.classList.contains('motion');
  const REVEAL = [
    '.hero-copy > *', '.hero-panel', '.feature-card', '.moment', '.ratings', '.review-card', '.empty-reviews',
    '.page-head', '.product-card', '.gallery', '.page-panel', '.section-head', '.specs > div', '.panel',
    '.cart-line', '.order-row', '.empty', '.table-wrap', '.success-banner', '.auth-switch', 'main .search-form',
  ].join(', ');
  let revealObserver = null;
  const pendingReveals = new Set();
  function reveal(el) {
    el.classList.add('is-in');
    pendingReveals.delete(el);
    if (revealObserver) revealObserver.unobserve(el);
  }
  // Backstop for fast scrolling or jump links: anything already on or above the
  // screen is shown, so nothing can stay hidden after being scrolled past.
  let sweepQueued = false;
  function sweepReveals() {
    sweepQueued = false;
    const limit = window.innerHeight * 0.94;
    for (const el of pendingReveals) {
      if (!el.isConnected) { pendingReveals.delete(el); continue; }
      if (el.getBoundingClientRect().top < limit) reveal(el);
    }
  }
  const queueSweep = () => { if (!sweepQueued && pendingReveals.size) { sweepQueued = true; requestAnimationFrame(sweepReveals); } };
  window.addEventListener('scroll', queueSweep, { passive: true });
  window.addEventListener('resize', queueSweep, { passive: true });
  function observeReveal(el) {
    if (!revealObserver) {
      revealObserver = new IntersectionObserver((entries) => {
        for (const e of entries) if (e.isIntersecting || e.boundingClientRect.bottom < 0) reveal(e.target);
      }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
    }
    pendingReveals.add(el);
    revealObserver.observe(el);
  }
  function revealIn(root) {
    if (!motionOn()) return;
    const perParent = new Map();
    for (const el of root.querySelectorAll(REVEAL)) {
      if (el.parentElement.closest('[data-reveal]')) continue; // reveal the outer block only
      const n = perParent.get(el.parentElement) || 0;
      perParent.set(el.parentElement, n + 1);
      el.setAttribute('data-reveal', '');
      el.style.setProperty('--i', String(Math.min(n, 6)));
      observeReveal(el);
    }
  }
  function setupMotion() {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => document.documentElement.classList.toggle('motion', !mq.matches && 'IntersectionObserver' in window);
    apply();
    if (mq.addEventListener) mq.addEventListener('change', apply);
  }

  function setBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) { btn.dataset.label = btn.innerHTML; btn.disabled = true; if (text) btn.textContent = text; }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }
  const isExternal = (u) => /^https?:/i.test(u);
  const linkAttrs = (u) => (isExternal(u) ? ' target="_blank" rel="noopener noreferrer"' : '');

  function renderFooter() {
    const L = state.site.links || {};
    const pages = [['about', 'About'], ['sustainability', 'Sustainability'], ['blog', 'Blog'], ['careers', 'Careers']];
    $('#footer-links').innerHTML = pages.map(([k, label]) => (L[k]
      ? `<a href="${esc(L[k])}"${linkAttrs(L[k])}>${label}</a>`
      : `<span class="not-set" title="${label} page not set up yet">${label}</span>`)).join('') + '<a href="/support">Support</a>';
    const socials = [['instagram', 'Instagram'], ['youtube', 'YouTube'], ['x', 'X'], ['tiktok', 'TikTok']];
    $('#social-links').innerHTML = socials.map(([k, label]) => (L[k]
      ? `<a href="${esc(L[k])}"${linkAttrs(L[k])} aria-label="BELATTE on ${label}">${icon[k]}</a>`
      : `<span class="not-set" role="img" aria-label="${label} (link not set up yet)" title="${label} link not set up yet">${icon[k]}</span>`)).join('');
    $('#year').textContent = new Date().getFullYear();
    $('#newsletter-beans').outerHTML = floatingBeans([
      ['6%', '18%', 20, -25, 9, 0, '#6B4A36', 'hide-sm'], ['44%', '70%', 16, 40, 11, -3, '#6B4A36', 'hide-sm'],
      ['58%', '12%', 14, 15, 10, -6, '#6B4A36', 'hide-sm'], ['95%', '64%', 22, -35, 12, -2, '#6B4A36'],
    ]);
  }

  const reviewCard = (r, { showProduct = false } = {}) => `
    <article class="review-card">
      ${stars(r.rating)}
      <blockquote>“${esc(r.body)}”</blockquote>
      <div class="who">
        <span class="avatar" aria-hidden="true">${esc(initials(r.author))}</span>
        <div><p class="name">${esc(r.author)}</p><p class="meta">Verified buyer${showProduct ? ` · ${esc(r.product.name)}` : ''} · ${fmtDate(r.createdAt)}</p></div>
      </div>
    </article>`;

  function ratingSummary(summary, { button = true } = {}) {
    const has = summary.count > 0;
    return `
      <div class="ratings">
        <div class="rating-summary">
          ${has ? `<span class="rating-big">${summary.average.toFixed(1)}</span>` : ''}
          <div class="rating-meta">
            ${stars(has ? summary.average : 0, 'lg')}
            <p>${has ? `from ${summary.count.toLocaleString('en-US')} review${summary.count === 1 ? '' : 's'}` : 'No reviews yet'}</p>
          </div>
        </div>
        ${button ? `<a class="btn btn-outline" href="/reviews">View all reviews ${icon.arrow}</a>` : ''}
      </div>`;
  }

  const emptyReviews = () => `<p class="empty-reviews">Reviews here come only from customers who bought from BELATTE. Once your coffee arrives, you can review it from your <a class="link" href="/account">account</a>.</p>`;

  const productCard = (p) => `
    <a class="product-card" href="/product/${esc(p.slug)}">
      <div class="thumb"><img src="${imgSrc(p.image)}" alt="${esc(p.name)}" loading="lazy"></div>
      <div class="body">
        <h2>${esc(p.name)}</h2>
        <p class="muted">${esc(p.tagline)}</p>
        <div class="row"><strong>${money(p.price)}</strong>
          <span class="mini-swatches">${p.variants.map((v) => `<span style="--c:${esc(v.hex)}" title="${esc(v.name)}"></span>`).join('')}</span></div>
      </div>
    </a>`;

  // Option picker (grind) + Add to cart, used in the hero and on product pages.
  let panelSeq = 0;
  function buyPanel(p, { context = 'hero' } = {}) {
    const first = p.variants.find((v) => v.stock > 0) || p.variants[0];
    const title = context === 'hero' ? `<a href="/product/${esc(p.slug)}">${esc(p.name)}</a>` : esc(p.name);
    const labelId = `opt-label-${++panelSeq}`;
    return `
      <div class="buy-panel ${context === 'page' ? 'page-panel' : 'hero-panel'}">
        <p class="eyebrow">${esc(categoryName(p.category))}</p>
        ${context === 'page' ? `<h1 class="product-title">${title}</h1>` : `<h2 class="product-title">${title}</h2>`}
        <p class="tagline">${esc(p.tagline)}</p>
        <p class="price">${money(p.price)}</p>
        ${context === 'page' ? `<p class="desc">${esc(p.description)}</p>` : ''}
        <p class="option-label" id="${labelId}">${esc(p.optionLabel || 'Option')}</p>
        <div class="options" role="radiogroup" aria-labelledby="${labelId}">
          ${p.variants.map((v) => `
            <button type="button" class="option${v.stock === 0 ? ' sold-out' : ''}" role="radio" data-variant="${v.id}"
              aria-checked="${first && v.id === first.id}" tabindex="${first && v.id === first.id ? 0 : -1}" style="--c:${esc(v.hex)}">
              <span class="dot"></span><span class="label">${esc(v.name)}</span>
            </button>`).join('')}
        </div>
        <p class="stock-note" aria-live="polite"></p>
        <div class="buy-actions">
          <button class="btn btn-primary btn-block add-btn" type="button">Add to cart ${icon.arrow}</button>
          <a class="btn btn-outline btn-block" href="/compare">Compare coffees</a>
        </div>
        <p class="ship-note">Free 2-day shipping · 30-day returns</p>
      </div>`;
  }

  function bindBuyPanel(root, p, onChange) {
    const panel = $('.buy-panel', root);
    if (!panel) return;
    const options = $$('.option', panel);
    const note = $('.stock-note', panel);
    const addBtn = $('.add-btn', panel);
    let selected = p.variants.find((v) => v.stock > 0) || p.variants[0];

    function select(v, focus) {
      selected = v;
      options.forEach((s) => {
        const on = Number(s.dataset.variant) === v.id;
        s.setAttribute('aria-checked', on);
        s.tabIndex = on ? 0 : -1;
        if (on && focus) s.focus();
      });
      note.classList.toggle('low', v.stock > 0 && v.stock <= 5);
      note.textContent = v.stock === 0 ? `${v.name} is sold out.` : v.stock <= 5 ? `Only ${v.stock} bag${v.stock === 1 ? '' : 's'} left in ${v.name}.` : '';
      addBtn.disabled = v.stock === 0;
      addBtn.innerHTML = v.stock === 0 ? 'Sold out' : `Add to cart ${icon.arrow}`;
      if (onChange) onChange(v);
    }
    options.forEach((s, i) => {
      s.addEventListener('click', () => select(p.variants[i]));
      s.addEventListener('keydown', (e) => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault();
        select(p.variants[(i + d + p.variants.length) % p.variants.length], true);
      });
    });
    addBtn.addEventListener('click', async () => {
      setBusy(addBtn, true, 'Adding…');
      try {
        const cart = await api('/api/cart/items', { method: 'POST', body: { variantId: selected.id, qty: 1 } });
        flyBeansToCart(addBtn, () => { setCartCount(cart.count, { bump: true }); cartHop(); });
        toast(`Added ${esc(p.name)} (${esc(selected.name)}) to your cart. <a href="/cart">View cart</a>`);
      } catch (err) {
        toast(esc(err.message), { error: true });
      } finally {
        setBusy(addBtn, false);
        select(selected);
      }
    });
    if (selected) select(selected);
  }

  const pageHead = (eyebrow, title, sub) => `
    <div class="page-head">${eyebrow ? `<p class="eyebrow">${esc(eyebrow)}</p>` : ''}<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>`;

  // ------------------------------------------------------------------ views
  async function viewHome() {
    const [prod, rev] = await Promise.all([
      api(`/api/products/${encodeURIComponent(state.site.featured)}`).catch(() => null),
      api('/api/reviews?limit=3'),
    ]);
    const p = prod && prod.product;
    return {
      html: `
      <section class="hero is-in" aria-label="${p ? esc(p.name) : 'BELATTE'}">
        <div class="container hero-grid">
          <div class="hero-copy">
            <h1>Good mornings,<br><span class="squiggle">brewed.</span></h1>
            <p class="hero-sub">A smooth medium roast,<br>ground the way you brew.</p>
            <div class="hero-cup">${steamCupSvg()}<p class="spaced">Sip slow.<br>Smile more.</p></div>
          </div>
          <div class="hero-media">
            ${floatingBeans([
              ['-9%', '8%', 34, -20, 8, 0, '#5A3A28'], ['92%', '22%', 26, 35, 9.5, -2, '#3B2418'],
              ['96%', '70%', 30, 15, 8.5, -4, '#7A4E33'], ['-12%', '62%', 24, -40, 10, -1, '#9A6B47'],
            ], 'behind')}
            <div class="hero-photo"><img src="${p ? imgSrc(p.image) : '/img/belatte-bag.jpg'}" alt="A 12 oz bag of BELATTE House Blend medium roast coffee, with beans on a wooden table" width="1024" height="1024" fetchpriority="high"></div>
            ${floatingBeans([
              ['80%', '-3%', 22, 50, 7, -3, '#3B2418'], ['4%', '88%', 28, 20, 9, -5, '#5A3A28'],
              ['74%', '92%', 18, -60, 6.5, -2, '#9A6B47', 'hide-sm'],
            ], 'front')}
          </div>
          ${p ? buyPanel(p) : `<div class="hero-panel"><p class="muted">This coffee is not on sale right now.</p><a class="btn btn-outline" href="/shop/coffee">Browse coffee</a></div>`}
        </div>
      </section>

      <section class="container features" aria-label="Why BELATTE">
        <article class="feature-card">
          <p class="feature-num">01</p><h3>Medium roast</h3>
          <p class="feature-text">Smooth and balanced,<br class="br-lg"> for any time of day.</p>
          <div class="feature-art">${roastGaugeSvg()}</div>
          <p class="feature-caption">Not too light.<br>Not too dark.</p>
        </article>
        <article class="feature-card">
          <p class="feature-num">02</p><h3>12 oz bag</h3>
          <p class="feature-text">Plenty of coffee<br class="br-lg"> for plenty of mornings.</p>
          <div class="feature-art">${bagSvg()}</div>
          <p class="feature-caption">One bag.<br>Many mornings.</p>
        </article>
        <article class="feature-card">
          <p class="feature-num">03</p><h3>Your grind</h3>
          <p class="feature-text">Whole bean, espresso<br class="br-lg"> or filter. Pick yours.</p>
          <div class="feature-art">${grindsSvg()}</div>
          <p class="feature-caption">Ground for<br>how you brew.</p>
        </article>
        <article class="feature-card">
          <p class="feature-num">04</p><h3>Free shipping</h3>
          <p class="feature-text">Every order ships free<br class="br-lg"> in about 2 days.</p>
          <div class="feature-art">${parcelSvg()}</div>
          <p class="feature-caption">From us<br>to your mug.</p>
        </article>
      </section>

      <section class="container moments" aria-label="BELATTE moments">
        <figure class="moment"><img src="/img/belatte-beans.jpg" alt="BELATTE coffee beans pouring from the bag" loading="lazy" width="1024" height="1024">
          <figcaption><h3>Whole bean or ground</h3><p>Keep it whole and grind at home, or pick espresso or filter grind.</p></figcaption></figure>
        <figure class="moment"><img src="/img/belatte-cup.jpg" alt="A latte with heart latte art in a BELATTE cup" loading="lazy" width="1024" height="1024">
          <figcaption><h3>Made for slow mornings</h3><p>Brew a cup, sit down, and take a minute for yourself.</p></figcaption></figure>
      </section>

      <section class="container" aria-label="Reviews">
        ${ratingSummary(rev.summary)}
        ${rev.reviews.length ? `<div class="review-grid">${rev.reviews.map((r) => reviewCard(r)).join('')}</div>` : emptyReviews()}
      </section>`,
      bind: (root) => p && bindBuyPanel(root, p),
    };
  }

  async function viewShop(category) {
    let data;
    try { data = await api(`/api/products?category=${encodeURIComponent(category)}`); } catch (e) {
      if (e.status === 404) return viewNotFound();
      throw e;
    }
    const name = data.category.name;
    return {
      title: name,
      html: `<section class="page container">
        ${pageHead('Shop', esc(name))}
        ${data.products.length
    ? `<div class="product-grid">${data.products.map(productCard).join('')}</div>`
    : `<div class="empty">${steamCupSvg('empty-cup')}<h2>No ${esc(name.toLowerCase())} yet</h2><p>We don't sell any ${esc(name.toLowerCase())} right now. Sign up below to hear when it arrives.</p><a class="btn btn-outline" href="/shop/coffee">Shop coffee</a></div>`}
      </section>`,
    };
  }

  async function viewProduct(slug) {
    let data;
    try { data = await api(`/api/products/${encodeURIComponent(slug)}`); } catch (e) {
      if (e.status === 404) return viewNotFound();
      throw e;
    }
    const [rev] = await Promise.all([api(`/api/reviews?product=${encodeURIComponent(slug)}`)]);
    const p = data.product;
    const v = data.viewer;
    const firstName = p.variants[0] ? p.variants[0].name : '';
    let reviewForm = '';
    if (v.canReview) {
      reviewForm = `
        <form class="panel form-grid" id="review-form" novalidate>
          <h2>Write a review</h2>
          <fieldset class="star-input" id="star-input"><legend>Your rating</legend>
            ${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="rating" value="${n}" required><span class="sr-only">${n} star${n > 1 ? 's' : ''}</span>${icon.star}</label>`).join('')}
          </fieldset>
          <div class="field"><label for="review-body">Your review</label><textarea id="review-body" name="body" maxlength="1000" required placeholder="What do you like about it?"></textarea></div>
          <p class="form-msg" role="status"></p>
          <div><button class="btn btn-primary" type="submit">Post review</button></div>
        </form>`;
    } else if (!v.loggedIn) {
      reviewForm = `<p class="muted">Bought one? <a class="link" href="/login?next=${encodeURIComponent(`/product/${p.slug}#reviews`)}">Log in</a> to write a review.</p>`;
    } else if (v.hasReviewed) {
      reviewForm = '<p class="muted">Thanks, you have reviewed this product.</p>';
    } else {
      reviewForm = `<p class="muted">Only customers who bought the ${esc(p.name)} can review it.</p>`;
    }
    return {
      title: p.name,
      html: `<section class="page container">
        <div class="product-layout">
          <div class="gallery">
            <div class="product-photo"><img id="main-photo" src="${imgSrc(p.gallery[0] || p.image)}" alt="${esc(p.name)}"><span class="photo-note" id="photo-note" hidden>Photo shows the ${esc(firstName)} bag</span></div>
            ${p.gallery.length > 1 ? `<div class="thumbs" role="group" aria-label="Photos">${p.gallery.map((src, i) => `<button type="button" data-i="${i}" aria-pressed="${i === 0}" aria-label="Show photo ${i + 1} of ${p.gallery.length}"><img src="${imgSrc(src)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
          </div>
          ${buyPanel(p, { context: 'page' })}
        </div>
        <div class="section">
          <div class="section-head"><h2>Specifications</h2></div>
          <dl class="specs">${p.specs.map((s) => `<div><dt>${esc(s.label)}</dt><dd>${esc(s.value)}</dd></div>`).join('')}</dl>
        </div>
        <div class="section" id="reviews">
          <div class="section-head"><h2>Reviews</h2>
            <div class="rating-inline">${stars(rev.summary.average || 0)} ${rev.summary.count ? `${rev.summary.average.toFixed(1)} · ${rev.summary.count} review${rev.summary.count === 1 ? '' : 's'}` : 'No reviews yet'}</div>
          </div>
          ${rev.reviews.length ? `<div class="review-grid">${rev.reviews.map((r) => reviewCard(r)).join('')}</div>` : ''}
          <div style="margin-top:22px">${reviewForm}</div>
        </div>
      </section>`,
      bind: (root) => {
        // The bag in the main photo is the Whole Bean one: say so when another grind is picked.
        let photoIndex = 0;
        let picked = null;
        const updateNote = () => { $('#photo-note', root).hidden = !picked || picked.name === firstName || photoIndex !== 0; };
        bindBuyPanel(root, p, (sel) => { picked = sel; updateNote(); });
        $$('.thumbs button', root).forEach((b) => b.addEventListener('click', () => {
          photoIndex = Number(b.dataset.i);
          const img = $('#main-photo', root);
          img.src = imgSrc(p.gallery[photoIndex]);
          img.style.animation = 'none'; void img.offsetWidth; img.style.animation = '';
          $$('.thumbs button', root).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          updateNote();
        }));
        const form = $('#review-form', root);
        if (!form) return;
        const labels = $$('.star-input label', form);
        const paint = (n) => labels.forEach((l, i) => l.classList.toggle('on', i < n));
        labels.forEach((l, i) => {
          l.addEventListener('mouseenter', () => paint(i + 1));
          $('input', l).addEventListener('change', () => paint(i + 1));
        });
        $('#star-input', form).addEventListener('mouseleave', () => paint(Number((form.rating.value) || 0)));
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const msg = $('.form-msg', form);
          const btn = $('button[type=submit]', form);
          msg.className = 'form-msg error';
          if (!form.rating.value) { msg.textContent = 'Please choose a star rating.'; return; }
          setBusy(btn, true, 'Posting…');
          try {
            await api(`/api/products/${encodeURIComponent(p.slug)}/reviews`, { method: 'POST', body: { rating: Number(form.rating.value), body: form.body.value } });
            toast('Thanks for your review!');
            await render();
            const r = $('#reviews'); if (r) r.scrollIntoView();
          } catch (err) { msg.textContent = err.message; setBusy(btn, false); }
        });
      },
    };
  }

  async function viewCompare() {
    const data = await api('/api/products?category=coffee');
    const ps = data.products;
    const optionRow = ps.length ? `${ps[0].optionLabel || 'Option'}s` : 'Options';
    const labels = [...new Set(ps.flatMap((p) => p.specs.map((s) => s.label)))].filter((l) => l !== optionRow);
    const val = (p, l) => (p.specs.find((s) => s.label === l) || {}).value || '—';
    return {
      title: 'Compare coffees',
      html: `<section class="page container">
        ${pageHead('Coffee', 'Compare coffees', ps.length === 1 ? `The ${esc(ps[0].name)} is our only coffee right now. New coffees will show up here side by side as soon as they are added.` : 'Every BELATTE coffee, side by side.')}
        ${ps.length ? `<div class="table-wrap"><table class="compare">
          <thead><tr><th scope="col"><span class="sr-only">Feature</span></th>${ps.map((p) => `<th scope="col"><div class="compare-head"><img src="${imgSrc(p.image)}" alt=""><h2>${esc(p.name)}</h2><a class="btn btn-outline btn-sm" href="/product/${esc(p.slug)}">View</a></div></th>`).join('')}</tr></thead>
          <tbody>
            <tr><th scope="row">Price</th>${ps.map((p) => `<td>${money(p.price)}</td>`).join('')}</tr>
            <tr><th scope="row">${esc(optionRow)}</th>${ps.map((p) => `<td>${p.variants.map((v) => esc(v.name)).join(', ')}</td>`).join('')}</tr>
            <tr><th scope="row">Rating</th>${ps.map((p) => `<td>${p.rating.count ? `${p.rating.average.toFixed(1)} (${p.rating.count})` : 'No reviews yet'}</td>`).join('')}</tr>
            ${labels.map((l) => `<tr><th scope="row">${esc(l)}</th>${ps.map((p) => `<td>${esc(val(p, l))}</td>`).join('')}</tr>`).join('')}
          </tbody></table></div>` : '<div class="empty"><h2>No coffee yet</h2></div>'}
      </section>`,
    };
  }

  async function viewReviews() {
    const rev = await api('/api/reviews');
    return {
      title: 'Reviews',
      html: `<section class="page container">
        ${pageHead('Reviews', 'What customers say', 'Every review is from a customer who bought the product here.')}
        ${ratingSummary(rev.summary, { button: false })}
        ${rev.reviews.length ? `<div class="review-grid">${rev.reviews.map((r) => reviewCard(r, { showProduct: true })).join('')}</div>` : emptyReviews()}
      </section>`,
    };
  }

  async function viewSupport() {
    return {
      title: 'Support',
      html: `<section class="page container">
        ${pageHead('Support', 'How can we help?')}
        <div class="info-grid">
          <div class="panel"><h2>Shipping</h2><p>Free 2-day shipping on every order.</p></div>
          <div class="panel"><h2>Returns</h2><p>30-day returns. Send us a message with your order number to start one.</p></div>
          <div class="panel"><h2>Your orders</h2><p>See every order and its status in <a class="link" href="/account">your account</a>.</p></div>
        </div>
        <div class="support-layout">
          <form class="panel form-grid" id="support-form" novalidate>
            <h2>Send us a message</h2>
            <div class="form-row">
              <div class="field"><label for="s-name">Name</label><input id="s-name" name="name" autocomplete="name" required value="${esc(state.user ? state.user.name : '')}"></div>
              <div class="field"><label for="s-email">Email</label><input id="s-email" name="email" type="email" autocomplete="email" required value="${esc(state.user ? state.user.email : '')}"></div>
            </div>
            <div class="field"><label for="s-order">Order number <span class="hint">(optional)</span></label><input id="s-order" name="orderNumber" placeholder="BL-XXXXXX"></div>
            <div class="field"><label for="s-msg">Message</label><textarea id="s-msg" name="message" required></textarea></div>
            <p class="form-msg" role="status"></p>
            <div><button class="btn btn-primary" type="submit">Send message</button></div>
          </form>
          <div class="panel"><h2>What happens next</h2><p class="muted" style="margin-top:8px">Messages go straight to the BELATTE team. We reply by email.</p></div>
        </div>
      </section>`,
      bind: (root) => {
        const form = $('#support-form', root);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const msg = $('.form-msg', form);
          const btn = $('button[type=submit]', form);
          setBusy(btn, true, 'Sending…');
          try {
            await api('/api/support', { method: 'POST', body: { name: form.name.value, email: form.email.value, orderNumber: form.orderNumber.value, message: form.message.value } });
            msg.className = 'form-msg ok';
            msg.textContent = 'Thanks! Your message was sent. We will reply by email.';
            form.message.value = '';
            form.orderNumber.value = '';
          } catch (err) { msg.className = 'form-msg error'; msg.textContent = err.message; }
          setBusy(btn, false);
        });
      },
    };
  }

  async function viewSearch() {
    const q = new URLSearchParams(location.search).get('q') || '';
    const data = q ? await api(`/api/search?q=${encodeURIComponent(q)}`) : { products: [] };
    return {
      title: q ? `Search: ${q}` : 'Search',
      html: `<section class="page container">
        ${pageHead('Search', q ? `Results for “${esc(q)}”` : 'Search')}
        <form class="search-form" id="page-search" role="search" style="padding-top:0;margin-bottom:28px">
          <label class="sr-only" for="page-q">Search products</label>
          <input id="page-q" name="q" type="search" value="${esc(q)}" placeholder="Search BELATTE">
          <button class="btn btn-primary" type="submit">Search</button>
        </form>
        ${q ? (data.products.length ? `<div class="product-grid">${data.products.map(productCard).join('')}</div>` : `<div class="empty"><h2>Nothing found</h2><p>No products match “${esc(q)}”.</p><a class="btn btn-outline" href="/shop/coffee">Shop coffee</a></div>`) : ''}
      </section>`,
      bind: (root) => {
        $('#page-search', root).addEventListener('submit', (e) => {
          e.preventDefault();
          const v = $('#page-q', root).value.trim();
          navigate(`/search?q=${encodeURIComponent(v)}`);
        });
      },
    };
  }

  async function viewCart() {
    const cart = await api('/api/cart');
    setCartCount(cart.count);
    const line = (i) => `
      <article class="cart-line" data-variant="${i.variantId}">
        <a href="/product/${esc(i.slug)}"><img src="${imgSrc(i.image)}" alt=""></a>
        <div>
          <h2><a href="/product/${esc(i.slug)}">${esc(i.name)}</a></h2>
          <p class="variant"><i style="--c:${esc(i.hex)}"></i>${esc(i.color)} · ${money2(i.unitPrice)}</p>
          ${i.problem ? `<p class="problem">${esc(i.problem)}</p>` : ''}
        </div>
        <div class="right">
          <div class="qty" aria-label="Quantity for ${esc(i.name)} in ${esc(i.color)}">
            <button type="button" data-act="dec" aria-label="One fewer">−</button>
            <output aria-live="polite">${i.qty}</output>
            <button type="button" data-act="inc" aria-label="One more" ${i.qty >= Math.min(i.stock, 10) ? 'disabled' : ''}>+</button>
          </div>
          <p class="line-total">${money2(i.lineTotal)}</p>
          <button type="button" class="text-btn" data-act="remove">Remove</button>
        </div>
      </article>`;
    const loggedIn = !!state.user;
    return {
      title: 'Cart',
      html: `<section class="page container">
        ${pageHead('', 'Your cart')}
        ${cart.items.length ? `
        <div class="cart-layout">
          <div class="cart-lines">${cart.items.map(line).join('')}</div>
          <aside class="panel summary" aria-label="Order summary">
            <h2>Summary</h2>
            <p class="line"><span>Subtotal (${cart.count} item${cart.count === 1 ? '' : 's'})</span><span>${money2(cart.subtotal)}</span></p>
            <p class="line"><span>Shipping</span><span>${cart.shipping ? money2(cart.shipping) : 'Free'}</span></p>
            <p class="line total"><span>Total</span><span>${money2(cart.total)}</span></p>
            ${cart.canCheckout ? '' : '<p class="note" style="color:var(--orange-text)">Please fix the items marked above before checking out.</p>'}
            <a class="btn btn-primary btn-block ${cart.canCheckout ? '' : 'is-disabled'}" href="/checkout" ${cart.canCheckout ? '' : 'aria-disabled="true"'}>Checkout ${icon.arrow}</a>
            <p class="note">${loggedIn ? 'Your cart is saved to your account, so it is there on any device you log in on.' : 'You will log in or create an account at checkout. Your cart comes with you.'}</p>
          </aside>
        </div>` : `<div class="empty">${steamCupSvg('empty-cup')}<h2>Your cart is empty</h2><p>Your cup is waiting.</p><a class="btn btn-primary" href="/shop/coffee">Shop coffee ${icon.arrow}</a></div>`}
      </section>`,
      bind: (root) => {
        const co = $('a[href="/checkout"].is-disabled', root);
        if (co) co.addEventListener('click', (e) => e.preventDefault());
        $$('.cart-line', root).forEach((el) => {
          const id = Number(el.dataset.variant);
          const item = cart.items.find((i) => i.variantId === id);
          el.addEventListener('click', async (e) => {
            const act = e.target.closest('[data-act]');
            if (!act) return;
            const a = act.dataset.act;
            try {
              const next = a === 'remove'
                ? await api(`/api/cart/items/${id}`, { method: 'DELETE' })
                : await api(`/api/cart/items/${id}`, { method: 'PATCH', body: { qty: item.qty + (a === 'inc' ? 1 : -1) } });
              setCartCount(next.count);
              await render({ keepScroll: true });
            } catch (err) { toast(esc(err.message), { error: true }); }
          });
        });
      },
    };
  }

  async function viewCheckout() {
    if (!state.user) return redirect(`/login?next=${encodeURIComponent('/checkout')}&reason=checkout`);
    const cart = await api('/api/cart');
    setCartCount(cart.count);
    if (!cart.items.length) {
      return { title: 'Checkout', html: `<section class="page container">${pageHead('', 'Checkout')}<div class="empty">${steamCupSvg('empty-cup')}<h2>Your cart is empty</h2><a class="btn btn-primary" href="/shop/coffee">Shop coffee</a></div></section>` };
    }
    if (!cart.canCheckout) return redirect('/cart');
    return {
      title: 'Checkout',
      html: `<section class="page container">
        ${pageHead('', 'Checkout')}
        <form class="checkout-layout" id="checkout-form" novalidate>
          <div>
            <div class="panel">
              <p class="step-title"><span>1</span>Shipping address</p>
              <div class="form-grid">
                <div class="field"><label for="c-name">Full name</label><input id="c-name" name="name" autocomplete="name" required value="${esc(state.user.name)}"></div>
                <div class="field"><label for="c-line1">Address</label><input id="c-line1" name="line1" autocomplete="address-line1" required></div>
                <div class="field"><label for="c-line2">Apartment, suite, etc. <span class="hint">(optional)</span></label><input id="c-line2" name="line2" autocomplete="address-line2"></div>
                <div class="form-row">
                  <div class="field"><label for="c-city">City</label><input id="c-city" name="city" autocomplete="address-level2" required></div>
                  <div class="field"><label for="c-postal">Postal code</label><input id="c-postal" name="postal" autocomplete="postal-code" required></div>
                </div>
                <div class="field"><label for="c-country">Country</label><input id="c-country" name="country" autocomplete="country-name" required></div>
              </div>
            </div>
            <div class="panel">
              <p class="step-title"><span>2</span>Payment</p>
              <label class="pay-option"><input type="radio" name="payment" value="test" checked>
                <span><strong>Test payment</strong><small>This store is in test mode. No card details are needed and no money is charged. Your order, order number and stock change are real.</small></span>
              </label>
            </div>
          </div>
          <aside class="panel summary" aria-label="Order summary">
            <h2>Order summary</h2>
            <div class="summary-items">${cart.items.map((i) => `<div class="summary-item"><img src="${imgSrc(i.image)}" alt=""><span>${esc(i.name)} · ${esc(i.color)}<br><span class="muted">Qty ${i.qty}</span></span><span>${money2(i.lineTotal)}</span></div>`).join('')}</div>
            <p class="line"><span>Subtotal</span><span>${money2(cart.subtotal)}</span></p>
            <p class="line"><span>Shipping</span><span>${cart.shipping ? money2(cart.shipping) : 'Free'}</span></p>
            <p class="line total"><span>Total</span><span>${money2(cart.total)}</span></p>
            <p class="form-msg error" id="checkout-msg" role="alert"></p>
            <button class="btn btn-primary btn-block" type="submit">Pay ${money2(cart.total)} (test)</button>
            <p class="note"><span class="test-banner">Test mode</span> Nothing is charged.</p>
          </aside>
        </form>
      </section>`,
      bind: (root) => {
        const form = $('#checkout-form', root);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const msg = $('#checkout-msg', root);
          msg.textContent = '';
          const missing = ['name', 'line1', 'city', 'postal', 'country'].find((k) => !form[k].value.trim());
          if (missing) { msg.textContent = 'Please fill in your shipping address.'; form[missing].focus(); return; }
          const btn = $('button[type=submit]', form);
          setBusy(btn, true, 'Processing test payment…');
          await sleep(700);
          try {
            const body = Object.fromEntries(['name', 'line1', 'line2', 'city', 'postal', 'country'].map((k) => [k, form[k].value]));
            body.payment = form.payment.value;
            const { order } = await api('/api/checkout', { method: 'POST', body });
            setCartCount(0);
            navigate(`/orders/${encodeURIComponent(order.number)}?placed=1`, { replace: true });
          } catch (err) {
            msg.textContent = err.message;
            setBusy(btn, false);
          }
        });
      },
    };
  }

  function authForm(kind) {
    const params = new URLSearchParams(location.search);
    const next = safeNext(params.get('next'));
    const q = next ? `?next=${encodeURIComponent(next)}` : '';
    const isLogin = kind === 'login';
    const note = params.get('reason') === 'checkout' ? '<p class="muted" style="margin-bottom:18px">Log in or create an account to check out. Your cart comes with you.</p>' : '';
    return {
      title: isLogin ? 'Log in' : 'Create account',
      html: `<section class="page container"><div class="auth-card">
        ${pageHead('', isLogin ? 'Log in' : 'Create your account')}
        ${note}
        <form class="panel form-grid" id="auth-form" novalidate>
          ${isLogin ? '' : '<div class="field"><label for="a-name">Name</label><input id="a-name" name="name" autocomplete="name" required></div>'}
          <div class="field"><label for="a-email">Email</label><input id="a-email" name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="a-pass">Password</label><input id="a-pass" name="password" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required ${isLogin ? '' : 'minlength="8"'}>
            ${isLogin ? '' : '<span class="hint">At least 8 characters.</span>'}</div>
          <p class="form-msg error" role="alert"></p>
          <button class="btn btn-primary btn-block" type="submit">${isLogin ? 'Log in' : 'Create account'}</button>
        </form>
        <p class="auth-switch">${isLogin ? `New to BELATTE? <a class="link" href="/signup${q}">Create an account</a>` : `Already have an account? <a class="link" href="/login${q}">Log in</a>`}</p>
      </div></section>`,
      bind: (root) => {
        const form = $('#auth-form', root);
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const msg = $('.form-msg', form);
          const btn = $('button[type=submit]', form);
          msg.textContent = '';
          setBusy(btn, true, isLogin ? 'Logging in…' : 'Creating account…');
          try {
            const body = { email: form.email.value, password: form.password.value };
            if (!isLogin) body.name = form.name.value;
            const res = await api(isLogin ? '/api/auth/login' : '/api/auth/signup', { method: 'POST', body });
            state.user = res.user;
            setCartCount(res.cart.count);
            updateAccountLink();
            toast(isLogin ? `Welcome back, ${esc(res.user.name.split(' ')[0])}.` : `Welcome to BELATTE, ${esc(res.user.name.split(' ')[0])}.`);
            navigate(next || '/account', { replace: true });
          } catch (err) {
            msg.textContent = err.message;
            setBusy(btn, false);
          }
        });
      },
    };
  }
  const viewLogin = async () => (state.user ? redirect(safeNext(new URLSearchParams(location.search).get('next')) || '/account') : authForm('login'));
  const viewSignup = async () => (state.user ? redirect('/account') : authForm('signup'));

  const statusBadge = (s) => `<span class="status ${esc(s)}">${esc(s)}</span>`;

  async function viewAccount() {
    if (!state.user) return redirect('/login?next=%2Faccount');
    const { orders } = await api('/api/orders');
    return {
      title: 'Your account',
      html: `<section class="page container">
        ${pageHead('Account', `Hi, ${esc(state.user.name.split(' ')[0])}`)}
        <div class="account-layout">
          <aside class="panel">
            <h2>Profile</h2>
            <dl class="kv" style="margin-top:14px"><dt>Name</dt><dd>${esc(state.user.name)}</dd><dt>Email</dt><dd>${esc(state.user.email)}</dd></dl>
            <div style="display:grid;gap:10px;margin-top:22px">
              ${state.user.isOwner ? '<a class="btn btn-outline btn-sm" href="/admin">Owner dashboard</a>' : ''}
              <button class="btn btn-outline btn-sm" id="logout-btn" type="button">Log out</button>
            </div>
          </aside>
          <div>
            <h2 style="font-size:22px;margin-bottom:16px">Your orders</h2>
            ${orders.length ? `<div class="order-list">${orders.map((o) => `
              <a class="order-row" href="/orders/${esc(o.number)}">
                <span class="num">${esc(o.number)}</span><span>${money2(o.total)}</span>
                <span class="sub">${fmtDate(o.createdAt)} · ${o.items.map((i) => `${esc(i.productName)} (${esc(i.variantName)}) × ${i.qty}`).join(', ')}</span>
                <span>${statusBadge(o.status)}</span>
              </a>`).join('')}</div>` : `<div class="empty">${steamCupSvg('empty-cup')}<h2>No orders yet</h2><p>When you buy something, it will show up here.</p><a class="btn btn-primary" href="/shop/coffee">Shop coffee</a></div>`}
          </div>
        </div>
      </section>`,
      bind: (root) => {
        $('#logout-btn', root).addEventListener('click', logout);
      },
    };
  }

  async function viewOrder(number) {
    if (!state.user) return redirect(`/login?next=${encodeURIComponent(location.pathname)}`);
    let order;
    try { ({ order } = await api(`/api/orders/${encodeURIComponent(number)}`)); } catch (e) {
      if (e.status === 404) return viewNotFound('We could not find that order in your account.');
      throw e;
    }
    const placed = new URLSearchParams(location.search).get('placed');
    const s = order.shipTo;
    return {
      title: `Order ${order.number}`,
      html: `<section class="page container">
        ${placed ? `<div class="success-banner" role="status">${steamCupSvg()}<div><strong>Thank you! Your coffee is on its way.</strong><br>Order number <strong>${esc(order.number)}</strong>. The test payment was approved and nothing was charged.</div></div>` : ''}
        ${pageHead('Order', esc(order.number), `Placed ${fmtDate(order.createdAt)} · ${statusBadge(order.status)}`)}
        <div class="checkout-layout">
          <div class="panel">
            <h2 style="margin-bottom:18px">Items</h2>
            <div class="order-items">${order.items.map((i) => `
              <div class="order-item"><img src="${imgSrc(i.image)}" alt="">
                <div><a href="/product/${esc(i.slug)}">${esc(i.productName)}</a><p class="muted" style="font-size:14px">${esc(i.variantName)} · ${money2(i.unitPrice)} × ${i.qty}</p></div>
                <span>${money2(i.lineTotal)}</span></div>`).join('')}</div>
            ${order.status !== 'cancelled' ? `<p class="muted" style="margin-top:22px;font-size:14px">Happy with it? <a class="link" href="/product/${esc(order.items[0].slug)}#reviews">Write a review</a>.</p>` : ''}
          </div>
          <aside class="panel summary">
            <p class="line"><span>Subtotal</span><span>${money2(order.subtotal)}</span></p>
            <p class="line"><span>Shipping</span><span>${order.shipping ? money2(order.shipping) : 'Free'}</span></p>
            <p class="line total"><span>Total</span><span>${money2(order.total)}</span></p>
            <dl class="kv" style="margin-top:8px">
              <dt>Ship to</dt><dd>${esc(s.name)}<br>${esc(s.line1)}${s.line2 ? `<br>${esc(s.line2)}` : ''}<br>${esc(s.city)} ${esc(s.postal)}<br>${esc(s.country)}</dd>
              <dt>Payment</dt><dd>Test payment<br><span class="muted">${esc(order.paymentRef)}</span></dd>
              <dt>Email</dt><dd>${esc(order.email)}</dd>
            </dl>
            <a class="btn btn-outline btn-sm" href="/account">All orders</a>
          </aside>
        </div>
      </section>`,
    };
  }

  function viewNotFound(text) {
    return {
      title: 'Not found',
      html: `<section class="page container"><div class="empty"><h2>Page not found</h2><p>${esc(text || 'That page does not exist.')}</p><a class="btn btn-primary" href="/">Go to the homepage</a></div></section>`,
    };
  }

  // ----------------------------------------------------------------- router
  const routes = [
    [/^\/$/, viewHome],
    [/^\/shop\/([\w-]+)$/, viewShop],
    [/^\/product\/([\w-]+)$/, viewProduct],
    [/^\/compare$/, viewCompare],
    [/^\/reviews$/, viewReviews],
    [/^\/support$/, viewSupport],
    [/^\/search$/, viewSearch],
    [/^\/cart$/, viewCart],
    [/^\/checkout$/, viewCheckout],
    [/^\/login$/, viewLogin],
    [/^\/signup$/, viewSignup],
    [/^\/account$/, viewAccount],
    [/^\/orders\/([\w-]+)$/, viewOrder],
  ];
  let renderToken = 0;
  const REDIRECT = Symbol('redirect');
  function redirect(to) { navigate(to, { replace: true }); return REDIRECT; }

  async function render({ keepScroll = false } = {}) {
    const token = ++renderToken;
    const path = location.pathname.replace(/\/+$/, '') || '/';
    closeMenus();
    $$('#main-nav a').forEach((a) => {
      if (a.getAttribute('href') === path) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    const main = $('#main');
    $('#newsletter-msg').textContent = '';
    let out;
    try {
      const hit = routes.map(([re, view]) => [path.match(re), view]).find(([m]) => m);
      out = hit ? await hit[1](...hit[0].slice(1).map(decodeURIComponent)) : viewNotFound();
    } catch (err) {
      out = { title: 'Error', html: `<section class="page container"><div class="empty"><h2>Something went wrong</h2><p>${esc(err.message)}</p><a class="btn btn-outline" href="${esc(location.pathname)}">Try again</a></div></section>` };
    }
    if (out === REDIRECT || token !== renderToken) return;
    const y = window.scrollY;
    main.innerHTML = out.html;
    // New pages slide and pop in as they scroll into view (not when a page refreshes itself).
    if (!keepScroll) revealIn(main);
    document.title = out.title ? `${out.title} — BELATTE` : 'BELATTE — Good mornings, brewed.';
    if (out.bind) out.bind(main);
    if (keepScroll) window.scrollTo(0, y);
    else if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }
  }

  function navigate(to, { replace = false } = {}) {
    if (replace) history.replaceState(null, '', to); else history.pushState(null, '', to);
    window.scrollTo(0, 0);
    $('#main').focus({ preventScroll: true });
    render();
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith('/admin') || url.pathname.startsWith('/api/')) return;
    e.preventDefault();
    if (url.pathname === location.pathname && url.search === location.search && url.hash) {
      history.replaceState(null, '', url.hash);
      const t = document.getElementById(url.hash.slice(1));
      if (t) t.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    navigate(url.pathname + url.search + url.hash);
  });
  window.addEventListener('popstate', () => render());

  // ---------------------------------------------------------- header & menus
  function closeMenus() {
    $('#site-header').classList.remove('nav-open');
    $('#menu-btn').setAttribute('aria-expanded', 'false');
    $('#search-panel').hidden = true;
    $('#search-btn').setAttribute('aria-expanded', 'false');
  }
  $('#menu-btn').addEventListener('click', () => {
    const open = !$('#site-header').classList.contains('nav-open');
    $('#site-header').classList.toggle('nav-open', open);
    $('#menu-btn').setAttribute('aria-expanded', String(open));
    $('#search-panel').hidden = true;
  });
  $('#search-btn').addEventListener('click', () => {
    const panel = $('#search-panel');
    panel.hidden = !panel.hidden;
    $('#search-btn').setAttribute('aria-expanded', String(!panel.hidden));
    $('#site-header').classList.remove('nav-open');
    if (!panel.hidden) $('#search-input').focus();
  });
  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#search-input').value.trim();
    if (!q) return;
    $('#search-input').value = '';
    navigate(`/search?q=${encodeURIComponent(q)}`);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });

  function updateAccountLink() {
    $('#account-link').setAttribute('aria-label', state.user ? `Your account (${state.user.name})` : 'Log in or create an account');
    $('#account-link').title = state.user ? `Signed in as ${state.user.email}` : 'Log in';
  }
  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
    state.user = null;
    setCartCount(0);
    updateAccountLink();
    toast('You are logged out.');
    navigate('/');
  }

  // ------------------------------------------------------------- newsletter
  $('#newsletter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const msg = $('#newsletter-msg');
    const btn = $('button', form);
    const value = form.email.value.trim();
    msg.className = 'form-msg error';
    if (!/^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(value)) { msg.textContent = 'Please enter a valid email address.'; form.email.focus(); return; }
    setBusy(btn, true, '…');
    try {
      const r = await api('/api/subscribe', { method: 'POST', body: { email: value } });
      msg.className = 'form-msg ok';
      msg.textContent = r.already ? 'You are already on the list. Thanks!' : 'You are subscribed. Welcome to BELATTE!';
      form.reset();
    } catch (err) { msg.textContent = err.message; }
    setBusy(btn, false);
  });

  // ------------------------------------------------------------------- boot
  async function refreshMe() {
    const me = await api('/api/me');
    state.user = me.user;
    setCartCount(me.cartCount);
    updateAccountLink();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshMe().catch(() => {}); });

  setupMotion();
  (async () => {
    try {
      const [, site] = await Promise.all([refreshMe(), api('/api/site')]);
      state.site = site;
    } catch (err) {
      $('#main').innerHTML = `<section class="page container"><div class="empty"><h2>Store unavailable</h2><p>${esc(err.message)}</p></div></section>`;
      return;
    }
    renderFooter();
    const band = $('.newsletter');
    if (motionOn()) {
      $$('.newsletter .inner > *').forEach((el, i) => { el.setAttribute('data-reveal', ''); el.style.setProperty('--i', String(i)); observeReveal(el); });
      observeReveal(band);
    } else {
      band.classList.add('is-in');
    }
    render();
  })();
})();
