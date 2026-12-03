'use strict';
// BELATTE owner dashboard.
(() => {
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toDate = (s) => new Date(String(s).replace(' ', 'T') + 'Z');
  const fmt = (s) => toDate(s).toLocaleString('en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  async function api(path, { method = 'GET', body } = {}) {
    const opts = { method, headers: {}, credentials: 'same-origin' };
    if (method !== 'GET') { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
    let res;
    try { res = await fetch(path, opts); } catch { throw new Error('Could not reach the server. Is it running?'); }
    let data = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) { const e = new Error((data && data.error) || `Request failed (${res.status})`); e.status = res.status; throw e; }
    return data;
  }

  let toastTimer;
  function toast(text, error) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.toggle('error', !!error);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
  }

  let me = null;
  const main = $('#admin-main');
  const TABS = [
    ['', 'Overview'], ['orders', 'Orders'], ['products', 'Products & stock'], ['subscribers', 'Email sign-ups'],
    ['messages', 'Messages'], ['reviews', 'Reviews'], ['settings', 'Settings'],
  ];
  const statusBadge = (s) => `<span class="status ${esc(s)}">${esc(s)}</span>`;

  function topBar() {
    $('#admin-user').innerHTML = me
      ? `<span class="who">${esc(me.email)}</span><a class="btn btn-ghost btn-sm" href="/">View store</a><button class="btn btn-outline btn-sm" id="logout" type="button">Log out</button>`
      : '<a class="btn btn-ghost btn-sm" href="/">View store</a>';
    const lo = $('#logout');
    if (lo) lo.addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); me = null; route(); });
  }

  function tabs(active, counts = {}) {
    return `<nav class="admin-tabs" aria-label="Dashboard sections">${TABS.map(([k, label]) => {
      const c = counts[k];
      return `<a href="/admin${k ? '/' + k : ''}" ${k === active ? 'aria-current="page"' : ''}>${label}${c ? `<span class="count ${k === 'messages' || k === 'orders' ? 'hot' : ''}">${c}</span>` : ''}</a>`;
    }).join('')}</nav>`;
  }

  // ---------------------------------------------------------------- login
  function loginView(notOwner) {
    main.innerHTML = `<section class="page container"><div class="auth-card">
      <div class="page-head"><p class="eyebrow">Owner dashboard</p><h1>Owner log in</h1></div>
      ${notOwner ? `<p class="form-msg error" style="margin-bottom:16px">You are logged in as ${esc(notOwner.email)}, which is a customer account. Log in with the owner account to continue.</p>` : ''}
      <form class="panel form-grid" id="owner-login" novalidate>
        <div class="field"><label for="o-email">Email</label><input id="o-email" name="email" type="email" autocomplete="username" required></div>
        <div class="field"><label for="o-pass">Password</label><input id="o-pass" name="password" type="password" autocomplete="current-password" required></div>
        <p class="form-msg error" role="alert"></p>
        <button class="btn btn-primary btn-block" type="submit">Log in</button>
      </form></div></section>`;
    const form = $('#owner-login');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('.form-msg', form);
      msg.textContent = '';
      try {
        const r = await api('/api/auth/login', { method: 'POST', body: { email: form.email.value, password: form.password.value } });
        if (!r.user.isOwner) {
          msg.textContent = 'That is a customer account, not the owner account.';
          await api('/api/auth/logout', { method: 'POST' });
          return;
        }
        me = r.user;
        route();
      } catch (err) { msg.textContent = err.message; }
    });
    $('#o-email').focus();
  }

  // ------------------------------------------------------------- overview
  async function overview() {
    const s = await api('/api/admin/summary');
    return {
      counts: { orders: s.toShip, messages: s.openMessages },
      html: `
      <h1>Overview</h1>
      <p class="lead">All payments are test payments. Revenue counts every order that is not cancelled.</p>
      <div class="stats">
        <div class="stat accent"><p class="label">Revenue</p><p class="value">${money(s.revenue)}</p><p class="hint">Last 7 days: ${money(s.last7Days.revenue)}</p></div>
        <div class="stat"><p class="label">Orders</p><p class="value">${s.orders}</p><p class="hint">${s.toShip} to ship · ${s.cancelled} cancelled</p></div>
        <div class="stat"><p class="label">Units sold</p><p class="value">${s.units}</p><p class="hint">Average order ${money(s.averageOrder)}</p></div>
        <div class="stat"><p class="label">Units in stock</p><p class="value">${s.stockUnits}</p><p class="hint">${s.lowStock.length} option${s.lowStock.length === 1 ? '' : 's'} at or below ${s.lowStockAt}</p></div>
        <div class="stat"><p class="label">Email sign-ups</p><p class="value">${s.subscribers}</p></div>
        <div class="stat"><p class="label">Customers</p><p class="value">${s.customers}</p></div>
        <div class="stat"><p class="label">Open messages</p><p class="value">${s.openMessages}</p></div>
        <div class="stat"><p class="label">Orders last 7 days</p><p class="value">${s.last7Days.orders}</p></div>
      </div>
      <div class="grid-2">
        <section class="box"><div class="box-head"><h2>Recent orders</h2><a class="link" href="/admin/orders">All orders</a></div>
          ${s.recentOrders.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th class="num">Total</th></tr></thead><tbody>
            ${s.recentOrders.map((o) => `<tr><td>${esc(o.number)}<div class="sub">${fmt(o.createdAt)}</div></td><td>${esc(o.customer ? o.customer.name : o.email)}<div class="sub">${esc(o.email)}</div></td><td>${statusBadge(o.status)}</td><td class="num">${money(o.total)}</td></tr>`).join('')}
          </tbody></table></div>` : '<p class="muted">No orders yet.</p>'}
        </section>
        <section class="box"><div class="box-head"><h2>Low stock</h2><a class="link" href="/admin/products">Edit stock</a></div>
          ${s.lowStock.length ? `<table class="data"><tbody>${s.lowStock.map((v) => `<tr><td>${esc(v.product)} · ${esc(v.name)}<div class="sub">${esc(v.sku)}</div></td><td class="num ${v.stock === 0 ? 'low' : ''}">${v.stock === 0 ? 'Sold out' : `${v.stock} left`}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Every option has more than ' + s.lowStockAt + ' in stock.</p>'}
        </section>
      </div>`,
    };
  }

  // --------------------------------------------------------------- orders
  async function orders() {
    const filter = new URLSearchParams(location.search).get('status') || '';
    const data = await api(`/api/admin/orders${filter ? `?status=${encodeURIComponent(filter)}` : ''}`);
    return {
      html: `
      <h1>Orders</h1>
      <p class="lead">Change an order's status as you ship it. Cancelling an order puts its items back in stock.</p>
      <section class="box">
        <div class="box-head"><h2>${data.orders.length} order${data.orders.length === 1 ? '' : 's'}</h2>
          <label class="toggle">Show
            <select id="status-filter"><option value="">All</option>${data.statuses.map((s) => `<option value="${s}" ${s === filter ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select>
          </label></div>
        ${data.orders.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th class="num">Total</th><th>Status</th><th></th></tr></thead><tbody>
          ${data.orders.map((o) => `
            <tr data-number="${esc(o.number)}">
              <td><strong>${esc(o.number)}</strong><div class="sub">${fmt(o.createdAt)}</div></td>
              <td>${esc(o.customer ? o.customer.name : '')}<div class="sub">${esc(o.email)}</div></td>
              <td>${o.items.map((i) => `${esc(i.productName)} · ${esc(i.variantName)} × ${i.qty}`).join('<br>')}</td>
              <td class="num">${money(o.total)}</td>
              <td><select class="status-select" aria-label="Status of ${esc(o.number)}" ${o.status === 'cancelled' ? 'disabled' : ''}>
                ${data.statuses.map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}</select></td>
              <td><button class="text-btn toggle-details" type="button" aria-expanded="false">Details</button></td>
            </tr>
            <tr class="details" hidden><td colspan="6">
              <strong>Ship to:</strong> ${esc(o.shipTo.name)}, ${esc(o.shipTo.line1)}${o.shipTo.line2 ? ', ' + esc(o.shipTo.line2) : ''}, ${esc(o.shipTo.city)} ${esc(o.shipTo.postal)}, ${esc(o.shipTo.country)}<br>
              <strong>Payment:</strong> test payment ${esc(o.paymentRef)} · Subtotal ${money(o.subtotal)} · Shipping ${o.shipping ? money(o.shipping) : 'free'}<br>
              <strong>Last updated:</strong> ${fmt(o.updatedAt)}
            </td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No orders here yet.</p>'}
      </section>`,
      bind() {
        $('#status-filter').addEventListener('change', (e) => go(`/admin/orders${e.target.value ? `?status=${e.target.value}` : ''}`));
        $$('.toggle-details').forEach((b) => b.addEventListener('click', () => {
          const row = b.closest('tr').nextElementSibling;
          row.hidden = !row.hidden;
          b.setAttribute('aria-expanded', String(!row.hidden));
          b.textContent = row.hidden ? 'Details' : 'Hide';
        }));
        $$('.status-select').forEach((sel) => {
          const before = sel.value;
          sel.addEventListener('change', async () => {
            const number = sel.closest('tr').dataset.number;
            if (sel.value === 'cancelled' && !confirm(`Cancel order ${number}? Its items go back into stock. This cannot be undone.`)) { sel.value = before; return; }
            try {
              await api(`/api/admin/orders/${encodeURIComponent(number)}`, { method: 'PATCH', body: { status: sel.value } });
              toast(`Order ${number} is now ${sel.value}.`);
              route(true);
            } catch (err) { toast(err.message, true); sel.value = before; }
          });
        });
      },
    };
  }

  // ------------------------------------------------------- products/stock
  async function products() {
    const data = await api('/api/admin/products');
    return {
      html: `
      <h1>Products &amp; stock</h1>
      <p class="lead">Prices and stock update in the store straight away. Stock goes down by itself when someone checks out.</p>
      ${data.products.map((p) => `
        <section class="box product-admin" data-product="${p.id}">
          <img src="${esc(p.image)}" alt="">
          <div>
            <div class="box-head"><h2>${esc(p.name)}</h2>
              <label class="toggle"><input type="checkbox" class="active-toggle" ${p.active ? 'checked' : ''}> Show in store</label></div>
            <p class="muted" style="font-size:14px;margin-bottom:16px">${esc(p.category)} · ${p.sold} sold · <a class="link" href="/product/${esc(p.slug)}">View in store</a></p>
            <form class="inline-form price-form" novalidate>
              <label for="price-${p.id}">Price</label><span class="prefix">$</span>
              <input id="price-${p.id}" name="price" inputmode="decimal" value="${(p.price / 100).toFixed(2)}">
              <button class="btn btn-outline btn-sm" type="submit">Save price</button><span class="saved" aria-live="polite"></span>
            </form>
            <div class="table-scroll" style="margin-top:14px"><table class="data"><thead><tr><th>${esc(p.optionLabel || 'Option')}</th><th>SKU</th><th>Stock</th></tr></thead><tbody>
              ${p.variants.map((v) => `<tr><td><span class="mini-swatches" style="display:inline-flex;vertical-align:middle;margin-right:8px"><span style="--c:${esc(v.hex)}"></span></span>${esc(v.name)}</td>
                <td class="sub">${esc(v.sku)}</td>
                <td><form class="inline-form stock-form" data-variant="${v.id}" novalidate>
                  <label class="sr-only" for="stock-${v.id}">Stock for ${esc(v.name)}</label>
                  <input id="stock-${v.id}" name="stock" inputmode="numeric" value="${v.stock}" class="${v.stock <= data.lowStockAt ? 'low' : ''}">
                  <button class="btn btn-outline btn-sm" type="submit">Save</button><span class="saved" aria-live="polite"></span>
                </form></td></tr>`).join('')}
            </tbody></table></div>
          </div>
        </section>`).join('')}`,
      bind() {
        $$('.product-admin').forEach((box) => {
          const id = box.dataset.product;
          $('.price-form', box).addEventListener('submit', async (e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const raw = f.price.value.replace(/[$,\s]/g, '');
            if (!/^\d+(\.\d{1,2})?$/.test(raw)) { toast('Enter a price like 349 or 349.99', true); return; }
            try {
              const r = await api(`/api/admin/products/${id}`, { method: 'PATCH', body: { price: Math.round(Number(raw) * 100) } });
              f.price.value = (r.product.price / 100).toFixed(2);
              $('.saved', f).textContent = 'Saved';
              toast(`Price set to ${money(r.product.price)}.`);
            } catch (err) { toast(err.message, true); }
          });
          $('.active-toggle', box).addEventListener('change', async (e) => {
            try {
              await api(`/api/admin/products/${id}`, { method: 'PATCH', body: { active: e.target.checked } });
              toast(e.target.checked ? 'Product is visible in the store.' : 'Product is hidden from the store.');
            } catch (err) { toast(err.message, true); e.target.checked = !e.target.checked; }
          });
          $$('.stock-form', box).forEach((f) => f.addEventListener('submit', async (e) => {
            e.preventDefault();
            const raw = f.stock.value.trim();
            if (!/^\d+$/.test(raw)) { toast('Stock must be a whole number (0 or more).', true); return; }
            try {
              const r = await api(`/api/admin/variants/${f.dataset.variant}`, { method: 'PATCH', body: { stock: Number(raw) } });
              f.stock.value = r.variant.stock;
              f.stock.classList.toggle('low', r.variant.stock <= data.lowStockAt);
              $('.saved', f).textContent = 'Saved';
              toast(`${r.variant.name}: ${r.variant.stock} in stock.`);
            } catch (err) { toast(err.message, true); }
          }));
        });
      },
    };
  }

  // ---------------------------------------------------------- subscribers
  async function subscribers() {
    const { subscribers: subs } = await api('/api/admin/subscribers');
    return {
      html: `
      <h1>Email sign-ups</h1>
      <p class="lead">Everyone who signed up with the “Get the latest from BELATTE” form.</p>
      <section class="box">
        <div class="box-head"><h2>${subs.length} sign-up${subs.length === 1 ? '' : 's'}</h2>
          ${subs.length ? '<a class="btn btn-outline btn-sm" href="/api/admin/subscribers.csv" download>Download CSV</a>' : ''}</div>
        ${subs.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Email</th><th>Signed up</th><th></th></tr></thead><tbody>
          ${subs.map((s) => `<tr><td>${esc(s.email)}</td><td class="sub">${fmt(s.createdAt)}</td><td class="num"><button class="text-btn remove-sub" data-id="${s.id}" data-email="${esc(s.email)}" type="button">Remove</button></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No sign-ups yet.</p>'}
      </section>`,
      bind() {
        $$('.remove-sub').forEach((b) => b.addEventListener('click', async () => {
          if (!confirm(`Remove ${b.dataset.email} from the list?`)) return;
          try { await api(`/api/admin/subscribers/${b.dataset.id}`, { method: 'DELETE' }); toast('Removed.'); route(true); } catch (err) { toast(err.message, true); }
        }));
      },
    };
  }

  // ------------------------------------------------------------- messages
  async function messages() {
    const { messages: list } = await api('/api/admin/messages');
    return {
      html: `
      <h1>Messages</h1>
      <p class="lead">Sent from the contact form on the Support page. Reply by email, then mark them handled.</p>
      ${list.length ? `<div class="list">${list.map((m) => `
        <article class="message ${m.handled ? 'handled' : ''}">
          <div class="top"><span><strong>${esc(m.name)}</strong> · <a class="link" href="mailto:${esc(m.email)}">${esc(m.email)}</a>${m.orderNumber ? ` · Order ${esc(m.orderNumber)}` : ''}</span><span class="muted">${fmt(m.createdAt)}</span></div>
          <p class="body">${esc(m.body)}</p>
          <label class="toggle"><input type="checkbox" class="handled" data-id="${m.id}" ${m.handled ? 'checked' : ''}> Handled</label>
        </article>`).join('')}</div>` : '<div class="box"><p class="muted">No messages yet.</p></div>'}`,
      bind() {
        $$('.handled').forEach((c) => c.addEventListener('change', async () => {
          try { await api(`/api/admin/messages/${c.dataset.id}`, { method: 'PATCH', body: { handled: c.checked } }); route(true); } catch (err) { toast(err.message, true); }
        }));
      },
    };
  }

  // -------------------------------------------------------------- reviews
  async function reviews() {
    const { reviews: list } = await api('/api/admin/reviews');
    return {
      html: `
      <h1>Reviews</h1>
      <p class="lead">Only customers who bought a product can review it. You can remove a review here.</p>
      <section class="box">
        ${list.length ? `<div class="table-scroll"><table class="data"><thead><tr><th>Rating</th><th>Review</th><th>Customer</th><th>Date</th><th></th></tr></thead><tbody>
          ${list.map((r) => `<tr><td>${'★'.repeat(r.rating)}<span class="muted">${'★'.repeat(5 - r.rating)}</span></td><td>${esc(r.body)}<div class="sub">${esc(r.product)}</div></td><td>${esc(r.name)}<div class="sub">${esc(r.email)}</div></td><td class="sub">${fmt(r.createdAt)}</td>
            <td class="num"><button class="text-btn del-review" data-id="${r.id}" type="button">Remove</button></td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No reviews yet.</p>'}
      </section>`,
      bind() {
        $$('.del-review').forEach((b) => b.addEventListener('click', async () => {
          if (!confirm('Remove this review from the store?')) return;
          try { await api(`/api/admin/reviews/${b.dataset.id}`, { method: 'DELETE' }); toast('Review removed.'); route(true); } catch (err) { toast(err.message, true); }
        }));
      },
    };
  }

  // ------------------------------------------------------------- settings
  async function settings() {
    const s = await api('/api/admin/settings');
    const labels = { about: 'About page', sustainability: 'Sustainability page', blog: 'Blog', careers: 'Careers page', instagram: 'Instagram', youtube: 'YouTube', x: 'X', tiktok: 'TikTok' };
    return {
      html: `
      <h1>Settings</h1>
      <p class="lead">The design has footer links and social icons with no pages behind them yet. Add a link here and it goes live in the footer. Empty ones show as plain text.</p>
      <div class="settings-grid">
        <form class="box form-grid" id="links-form" novalidate>
          <h2>Footer &amp; social links</h2>
          ${s.linkKeys.map((k) => `<div class="field"><label for="l-${k}">${labels[k] || k}</label><input id="l-${k}" name="${k}" placeholder="https://…" value="${esc(s.links[k] || '')}"></div>`).join('')}
          <div><button class="btn btn-primary" type="submit">Save links</button></div>
        </form>
        <form class="box form-grid" id="pw-form" novalidate>
          <h2>Change owner password</h2>
          <p class="muted" style="font-size:14px">Signed in as ${esc(s.ownerEmail)}.</p>
          <input type="email" name="username" autocomplete="username" value="${esc(s.ownerEmail)}" hidden>
          <div class="field"><label for="pw-cur">Current password</label><input id="pw-cur" name="current" type="password" autocomplete="current-password"></div>
          <div class="field"><label for="pw-new">New password</label><input id="pw-new" name="next" type="password" autocomplete="new-password"><span class="hint">At least 10 characters.</span></div>
          <p class="form-msg" role="status"></p>
          <div><button class="btn btn-outline" type="submit">Change password</button></div>
        </form>
      </div>`,
      bind() {
        $('#links-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const links = Object.fromEntries(s.linkKeys.map((k) => [k, e.currentTarget[k].value.trim()]));
          try { await api('/api/admin/settings', { method: 'PUT', body: { links } }); toast('Links saved. They are live in the store footer.'); } catch (err) { toast(err.message, true); }
        });
        $('#pw-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.currentTarget;
          const msg = $('.form-msg', f);
          try {
            await api('/api/admin/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } });
            msg.className = 'form-msg ok'; msg.textContent = 'Password changed. Other sessions were signed out.';
            f.reset();
          } catch (err) { msg.className = 'form-msg error'; msg.textContent = err.message; }
        });
      },
    };
  }

  // ---------------------------------------------------------------- router
  const VIEWS = { '': overview, orders, products, subscribers, messages, reviews, settings };
  let counts = {};

  async function route(keepScroll) {
    topBar();
    if (!me) {
      try { const r = await api('/api/me'); me = r.user && r.user.isOwner ? r.user : null; if (!me) { topBar(); return loginView(r.user); } } catch (err) {
        main.innerHTML = `<section class="page container"><div class="empty"><h2>Dashboard unavailable</h2><p>${esc(err.message)}</p></div></section>`;
        return;
      }
      topBar();
    }
    const key = location.pathname.replace(/^\/admin\/?/, '').replace(/\/$/, '');
    const view = VIEWS[key];
    const y = window.scrollY;
    if (!view) {
      main.innerHTML = `<section class="admin-page container">${tabs(null, counts)}<div class="empty"><h2>Not found</h2><a class="btn btn-outline" href="/admin">Back to overview</a></div></section>`;
      return;
    }
    try {
      const out = await view();
      if (out.counts) counts = out.counts;
      else {
        api('/api/admin/summary').then((s) => {
          counts = { orders: s.toShip, messages: s.openMessages };
          const nav = $('.admin-tabs'); if (nav) nav.outerHTML = tabs(key, counts);
        }).catch(() => {});
      }
      main.innerHTML = `<section class="admin-page container">${tabs(key, counts)}${out.html}</section>`;
      document.title = `${TABS.find(([k]) => k === key)[1]} — BELATTE owner`;
      if (out.bind) out.bind();
      if (keepScroll) window.scrollTo(0, y);
    } catch (err) {
      if (err.status === 401 || err.status === 403) { me = null; return route(); }
      main.innerHTML = `<section class="admin-page container">${tabs(key, counts)}<div class="empty"><h2>Something went wrong</h2><p>${esc(err.message)}</p></div></section>`;
    }
  }

  function go(to) { history.pushState(null, '', to); window.scrollTo(0, 0); route(); }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || a.hasAttribute('download')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/admin')) return;
    e.preventDefault();
    go(url.pathname + url.search);
  });
  window.addEventListener('popstate', () => route());
  route();
})();
