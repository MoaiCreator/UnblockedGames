// Spark front end — plain JavaScript, no build step.
// All user-provided text is inserted with textContent (never innerHTML), so it can't inject HTML.

// ===========================================================================
// Small DOM helpers
// ===========================================================================

const $ = (sel, root = document) => root.querySelector(sel);

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === '') continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// Static, trusted icon markup only (no user data ever goes in here).
const P = (d, extra = '') => `<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${d}"${extra}/>`;
const ICONS = {
  heart: '<path fill="currentColor" d="M12 20.7l-1.2-1.1C6 15.4 3 12.7 3 9.3 3 6.6 5.1 4.5 7.8 4.5c1.5 0 3 .7 4.2 1.9 1.2-1.2 2.7-1.9 4.2-1.9 2.7 0 4.8 2.1 4.8 4.8 0 3.4-3 6.1-7.8 10.3L12 20.7z"/>',
  x: '<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  star: '<path fill="currentColor" d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z"/>',
  bolt: '<path fill="currentColor" d="M13.2 2L4.5 13.4h6.1L9.8 22l8.7-11.4h-6.1z"/>',
  coin: '<circle cx="12" cy="12" r="9" fill="currentColor"/><path fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" d="M14.5 9.2c-.5-.8-1.4-1.2-2.5-1.2-1.5 0-2.6.8-2.6 2s1 1.6 2.6 2c1.6.4 2.6.9 2.6 2.1s-1.1 2-2.6 2c-1.1 0-2.1-.5-2.6-1.3M12 6.5v1.5M12 16v1.5"/>',
  rocket: P('M12 15l-3-3c1-4 3.5-7.5 9-9 .2 5.4-3.6 8-6 9.5zM9 12H5.5l2-3.5h4M12 15v3.5l3.5-2V12M6 18c-1 1-1.5 3-1.5 3s2-.5 3-1.5'),
  crown: '<path fill="currentColor" d="M3 7.5l4.5 4 4.5-6.5 4.5 6.5 4.5-4-2 11H5z"/>',
  chat: P('M5 5h14a2 2 0 012 2v8a2 2 0 01-2 2h-8l-5 4v-4H5a2 2 0 01-2-2V7a2 2 0 012-2z'),
  user: '<circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/>' + P('M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7'),
  gear: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/>' + P('M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z'),
  shield: P('M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z') + P('M9 12l2 2 4-4'),
  doc: P('M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5M9 13h6M9 17h6'),
  bag: P('M5 8h14l-1.2 11.1a2 2 0 01-2 1.9H8.2a2 2 0 01-2-1.9L5 8z') + P('M9 10V7a3 3 0 016 0v3'),
  chart: P('M4 20V10M10 20V4M16 20v-7M22 20H2'),
  logout: P('M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l-5-5 5-5M5 12h11'),
  back: '<path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M15 5l-7 7 7 7"/>',
  chevronDown: P('M6 9l6 6 6-6'),
  chevronRight: P('M9 6l6 6-6 6'),
  more: '<circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/>',
  send: '<path fill="currentColor" d="M3.4 20.4l17.5-7.5a1 1 0 000-1.8L3.4 3.6a.9.9 0 00-1.3 1l1.6 6.1 9.3 1.3-9.3 1.3-1.6 6.1a.9.9 0 001.3 1z"/>',
  pin: '<path fill="currentColor" d="M12 2a7 7 0 00-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6.5a2.5 2.5 0 010 5z"/>',
  sliders: P('M4 7h9M17 7h3M4 17h3M11 17h9') + '<circle cx="15" cy="7" r="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="17" r="2" fill="none" stroke="currentColor" stroke-width="2"/>',
  info: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/>' + P('M12 11v5M12 8h.01'),
  lock: '<rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/>' + P('M8 11V8a4 4 0 018 0v3'),
  check: P('M5 12.5l4.5 4.5L19 7.5'),
  download: P('M12 4v11M7 10l5 5 5-5M5 20h14'),
  trash: P('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'),
  flag: P('M5 21V4M5 4h11l-2 4 2 4H5'),
  ban: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/>' + P('M5.6 5.6l12.8 12.8'),
  eye: P('M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z') + '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/>',
  search: '<circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/>' + P('M20 20l-3.5-3.5'),
  camera: P('M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z') + '<circle cx="12" cy="13.5" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/>',
  plus: P('M12 5v14M5 12h14'),
  external: P('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5'),
  megaphone: P('M3 10v4a1 1 0 001 1h3l6 4V5L7 9H4a1 1 0 00-1 1zM17 8.5a5 5 0 010 7'),
  inbox: P('M4 13l2.5-8h11L20 13v6a1 1 0 01-1 1H5a1 1 0 01-1-1zM4 13h5l1 2h4l1-2h5'),
  spark: '<path fill="currentColor" d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z"/>',
};

function icon(name, className = 'icon') {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22">${ICONS[name]}</svg>`;
  const svg = t.content.firstElementChild;
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const initial = (name) => (Array.from(String(name).trim())[0] || '?').toUpperCase();
const money = (pence) => `£${(pence / 100).toFixed(2)}`;
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

const GENDER_LABEL = { man: 'Man', woman: 'Woman', nonbinary: 'Non-binary' };
const INTEREST_LABEL = { man: 'Men', woman: 'Women', nonbinary: 'Non-binary people' };

function gradientFor(id) {
  const h1 = (Number(id) * 67) % 360;
  const h2 = (h1 + 38) % 360;
  return `linear-gradient(135deg, hsl(${h1} 82% 66%), hsl(${h2} 85% 56%))`;
}

const pad = (n) => String(n).padStart(2, '0');

/** Latest birthdate (local time) of someone who is at least `years` old today. */
function latestBirthdateForAge(years) {
  const now = new Date();
  const y = now.getFullYear() - years;
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  return `${y}-${pad(m + 1)}-${pad(Math.min(now.getDate(), lastDay))}`;
}

function fmtTime(iso) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return time;
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${time}`;
}

function fmtShort(iso) {
  const d = new Date(iso);
  if (d.toDateString() === new Date().toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

const fmtDate = (v) => new Date(v).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

function fmtCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const hrs = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return hrs ? `${hrs}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

// ===========================================================================
// API
// ===========================================================================

class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function api(method, url, body) {
  const init = { method, headers: { Accept: 'application/json' }, credentials: 'same-origin' };
  if (body instanceof Blob) {
    init.headers['Content-Type'] = body.type;
    init.body = body;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError(0, "Can't reach Spark right now. Check your connection and try again.");
  }

  let data = null;
  const text = res.status === 204 ? '' : await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    if (res.status === 401 && state.me && !url.startsWith('/api/auth/')) {
      state.me = null;
      toast('Your session ended. Please log in again.');
      go('/login');
    }
    throw new ApiError(res.status, capitalize(data?.error) || `Something went wrong (${res.status}).`, data?.code);
  }
  return data;
}

// ===========================================================================
// UI building blocks
// ===========================================================================

function toast(message, kind = 'info') {
  const el = h('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, message);
  $('#toasts').append(el);
  setTimeout(() => {
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 350);
  }, 3800);
}

function avatar(user, size = 48) {
  const el = h('div', { class: 'avatar' });
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  if (user.photo_url) {
    el.append(h('img', { src: user.photo_url, alt: `${user.name}'s photo`, loading: 'lazy', decoding: 'async' }));
  } else {
    el.classList.add('avatar-fallback');
    el.style.background = gradientFor(user.id);
    el.style.fontSize = `${Math.round(size * 0.42)}px`;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', user.name);
    el.textContent = initial(user.name);
  }
  return el;
}

const spinner = () => h('div', { class: 'spinner', role: 'status', 'aria-label': 'Loading' });

function emptyState({ iconName = 'spark', title, text, action }) {
  return h('div', { class: 'empty' }, h('div', { class: 'bubble-icon' }, icon(iconName)), h('h2', {}, title), text && h('p', {}, text), action);
}

function badge(text, kind = '') {
  return h('span', { class: `badge ${kind}`.trim() }, text);
}

function formError(form, message) {
  let box = $('.form-error', form);
  if (!message) {
    box?.remove();
    return;
  }
  if (!box) {
    box = h('p', { class: 'form-error', role: 'alert' });
    form.prepend(box);
  }
  box.textContent = message;
}

async function withBusy(button, fn) {
  button.disabled = true;
  try {
    return await fn();
  } finally {
    button.disabled = false;
  }
}

function switchControl({ checked, label, onChange }) {
  const input = h('input', { type: 'checkbox', role: 'switch', checked, 'aria-label': label });
  input.addEventListener('change', () => onChange(input.checked, input));
  return h('label', { class: 'switch' }, input, h('span', { class: 'switch-track' }, h('span', { class: 'switch-thumb' })));
}

function select(name, options, value, attrs = {}) {
  return h(
    'select',
    { class: 'input select', name, ...attrs },
    options.map(([v, label, extra = {}]) => h('option', { value: v, selected: v === value, ...extra }, label)),
  );
}

// ----- dialogs -----

/**
 * Opens a modal dialog. `build(close)` returns the dialog's content; call close(value) to finish.
 * Resolves with that value, or null if dismissed (Esc / backdrop click).
 */
function openDialog(build, className = '') {
  return new Promise((resolve) => {
    let result = null;
    const dialog = h('dialog', { class: `dialog ${className}`.trim() });
    const close = (value) => {
      result = value;
      dialog.close();
    };
    const content = [build(close)].flat(Infinity).filter((n) => n !== null && n !== undefined && n !== false && n !== '');
    dialog.append(...content);
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) close(null);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function confirmDialog({ title, message, confirmText = 'OK', danger = false, iconName }) {
  return openDialog((close) => [
    iconName && h('div', { class: `dialog-icon ${danger ? 'danger' : ''}` }, icon(iconName)),
    h('h2', {}, title),
    message && h('p', {}, message),
    h(
      'div',
      { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(false) }, 'Cancel'),
      h('button', { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => close(true) }, confirmText),
    ),
  ]).then(Boolean);
}

function promptDialog({ title, message, label, type = 'text', multiline = false, minlength, maxlength, confirmText = 'OK', danger = false }) {
  return openDialog((close) => {
    const input = multiline
      ? h('textarea', { class: 'input', name: 'value', required: true, minlength, maxlength })
      : h('input', { class: 'input', name: 'value', type, required: true, minlength, maxlength });
    const form = h(
      'form',
      {
        onsubmit: (e) => {
          e.preventDefault();
          close(input.value);
        },
      },
      h('h2', {}, title),
      message && h('p', {}, message),
      h('label', { class: 'field' }, h('span', {}, label), input),
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(null) }, 'Cancel'),
        h('button', { type: 'submit', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}` }, confirmText),
      ),
    );
    setTimeout(() => input.focus(), 0);
    return form;
  });
}

function showProfileDialog(user, { actions } = {}) {
  return openDialog(
    (close) => [
      h('div', { class: 'sheet-photo' }, user.photo_url ? h('img', { src: user.photo_url, alt: `${user.name}'s photo` }) : bigFallback(user)),
      h('div', { class: 'sheet-body' },
        h('h2', {}, `${user.name}, ${user.age}`, user.super_liked_me && badge('Super Liked you', 'badge-star')),
        h('p', { class: 'sheet-meta' }, [GENDER_LABEL[user.gender], user.city].filter(Boolean).join(' · ')),
        user.bio && h('p', { class: 'bio' }, user.bio),
        h('div', { class: 'dialog-actions' }, actions ? actions(close) : h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => close(null) }, 'Close')),
      ),
    ],
    'profile-sheet',
  );
}

function bigFallback(user) {
  const el = h('div', { class: 'card-fallback', 'aria-hidden': 'true' }, initial(user.name));
  el.style.background = gradientFor(user.id);
  return el;
}

// ----- dropdown menus & popovers -----

const openPopovers = new Set();

function closeAllPopovers() {
  for (const close of [...openPopovers]) close();
}

/**
 * Attaches a floating panel to a trigger button. `build(close)` returns the panel's content.
 * role "menu" gives arrow-key navigation between items.
 */
function attachPopover(trigger, build, { role = 'dialog', align = 'end', className = '' } = {}) {
  let panel = null;
  trigger.setAttribute('aria-haspopup', role === 'menu' ? 'menu' : 'dialog');
  trigger.setAttribute('aria-expanded', 'false');

  const items = () => [...panel.querySelectorAll('[role=menuitem]')];
  function onDocDown(e) {
    if (panel && !panel.contains(e.target) && !trigger.contains(e.target)) close();
  }
  function onKey(e) {
    if (!panel) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      trigger.focus();
    } else if (role === 'menu' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      const list = items();
      const i = list.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
      list[next]?.focus();
    }
  }
  function position() {
    const r = trigger.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    panel.style.top = `${Math.round(r.bottom + 8)}px`;
    const width = panel.offsetWidth;
    let left = align === 'end' ? r.right - width : r.left;
    left = Math.max(8, Math.min(left, vw - width - 8));
    panel.style.left = `${Math.round(left)}px`;
    const maxH = window.innerHeight - r.bottom - 16;
    panel.style.maxHeight = `${Math.max(160, maxH)}px`;
  }
  function close() {
    if (!panel) return;
    panel.remove();
    panel = null;
    openPopovers.delete(close);
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDocDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', close);
    window.removeEventListener('scroll', onScroll, true);
  }
  function onScroll(e) {
    if (panel && !panel.contains(e.target)) close();
  }
  function open() {
    closeAllPopovers();
    panel = h('div', { class: `popover ${role === 'menu' ? 'menu' : ''} ${className}`.trim(), role });
    panel.append(...[build(close)].flat(Infinity).filter(Boolean));
    document.body.append(panel);
    position();
    openPopovers.add(close);
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    const first = role === 'menu' ? items()[0] : panel.querySelector('input, select, button, a');
    first?.focus({ preventScroll: true });
  }
  trigger.addEventListener('click', (e) => {
    e.preventDefault();
    if (panel) close();
    else open();
  });
  return { open, close };
}

/** A dropdown menu. Items: { label, icon, href, onSelect, danger, badge } | 'divider' | Node (header). */
function dropdownMenu(trigger, getItems, options = {}) {
  return attachPopover(
    trigger,
    (close) =>
      getItems().filter(Boolean).map((item) => {
        if (item === 'divider') return h('div', { class: 'menu-divider', role: 'separator' });
        if (item instanceof Node) return item;
        const el = h(
          item.href ? 'a' : 'button',
          {
            class: `menu-item ${item.danger ? 'danger' : ''}`.trim(),
            role: 'menuitem',
            href: item.href,
            type: item.href ? null : 'button',
            target: item.external ? '_blank' : null,
            rel: item.external ? 'noopener' : null,
            tabindex: '-1',
          },
          item.icon && icon(item.icon),
          h('span', { class: 'menu-label' }, item.label),
          item.badge && badge(item.badge),
          item.external && icon('external', 'icon icon-xs muted-icon'),
        );
        el.addEventListener('click', () => {
          close();
          item.onSelect?.();
        });
        return el;
      }),
    { role: 'menu', ...options },
  );
}

// ===========================================================================
// Wallet (energy & coins)
// ===========================================================================

/** Energy right now, worked out locally between server updates. */
function liveEnergy(w) {
  if (!w) return { energy: 0, nextIn: null };
  if (w.unlimited) return { energy: Infinity, nextIn: null };
  if (w.energy_next_at == null) return { energy: w.energy, nextIn: null };
  const now = Date.now();
  const anchor = w.energy_next_at - w.energy_refill_ms;
  const gained = Math.max(0, Math.floor((now - anchor) / w.energy_refill_ms));
  const energy = Math.min(w.energy_max, w.energy + gained);
  if (energy >= w.energy_max) return { energy, nextIn: null };
  return { energy, nextIn: anchor + (gained + 1) * w.energy_refill_ms - now };
}

function setWallet(w) {
  if (!state.me || !w) return;
  state.me.wallet = w;
  updateWalletPills();
}

function updateWalletPills() {
  const w = state.me?.wallet;
  const energyPill = $('#energy-pill');
  const coinsPill = $('#coins-pill');
  if (!w || !energyPill || !coinsPill) return;
  const { energy, nextIn } = liveEnergy(w);
  $('.pill-value', energyPill).textContent = w.unlimited ? '∞' : String(energy);
  $('.pill-sub', energyPill).textContent = nextIn ? fmtCountdown(nextIn) : '';
  energyPill.classList.toggle('empty', !w.unlimited && energy === 0);
  energyPill.setAttribute('aria-label', w.unlimited ? 'Energy: unlimited' : `Energy: ${energy} of ${w.energy_max}`);
  $('.pill-value', coinsPill).textContent = w.coins.toLocaleString();
  coinsPill.setAttribute('aria-label', `${w.coins} coins — open the store`);
}

async function spend(item) {
  try {
    const { wallet } = await api('POST', '/api/store/spend', { item });
    setWallet(wallet);
    return true;
  } catch (err) {
    if (err.code === 'no_coins') openCoinsDialog(err.message);
    else if (err.status !== 401) toast(err.message, 'error');
    return false;
  }
}

async function openEnergyDialog() {
  const w = state.me.wallet;
  const { energy, nextIn } = liveEnergy(w);
  const choice = await openDialog((close) => [
    h('div', { class: 'dialog-icon energy' }, icon('bolt')),
    h('h2', {}, w.unlimited ? 'Unlimited likes' : energy === 0 ? 'You’re out of energy' : `Energy ${energy}/${w.energy_max}`),
    h(
      'p',
      {},
      w.unlimited
        ? 'Spark Plus gives you unlimited likes. Enjoy!'
        : `Each like uses 1 energy. You get 1 back every ${Math.round(w.energy_refill_ms / 60000)} minutes${nextIn ? ` — next one in ${fmtCountdown(nextIn)}` : ''}.`,
    ),
    !w.unlimited &&
      h(
        'div',
        { class: 'dialog-actions stacked' },
        energy < w.energy_max &&
          h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: () => close('refill') }, icon('bolt'), 'Refill now · 40 coins'),
        h('button', { type: 'button', class: 'btn btn-gold btn-block', onclick: () => close('plus') }, icon('crown'), 'Get unlimited likes with Plus'),
        h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => close(null) }, energy === 0 ? 'I’ll wait' : 'Close'),
      ),
    w.unlimited && h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => close(null) }, 'Close')),
  ]);
  if (choice === 'refill' && (await spend('energy_refill'))) toast('Energy refilled!', 'ok');
  if (choice === 'plus') go('/store');
}

async function openCoinsDialog(message) {
  const choice = await openDialog((close) => [
    h('div', { class: 'dialog-icon coins' }, icon('coin')),
    h('h2', {}, 'Not enough coins'),
    h('p', {}, `${capitalize(message || 'You need more coins for that')}. You have ${plural(state.me.wallet.coins, 'coin')}.`),
    h(
      'div',
      { class: 'dialog-actions stacked' },
      h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: () => close('store') }, icon('coin'), 'Get coins'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => close(null) }, 'Not now'),
    ),
  ]);
  if (choice === 'store') go('/store');
}

// ===========================================================================
// App chrome (top bar, account menu, nav badges)
// ===========================================================================

const state = { me: null, filters: { min_age: '', max_age: '', photos: false }, likesCount: 0, likesCheckedAt: 0 };

async function logout() {
  try {
    await api('POST', '/api/auth/logout');
  } catch {
    /* logging out locally is what matters */
  }
  state.me = null;
  state.likesCount = 0;
  go('/login');
}

function renderTopRight() {
  const box = $('#topbar-right');
  if (!state.me) {
    box.replaceChildren();
    return;
  }
  const me = state.me;
  const plus = me.wallet.unlimited;

  const energyPill = h(
    'button',
    { class: 'pill pill-energy', id: 'energy-pill', type: 'button', title: 'Energy' },
    icon('bolt'),
    h('span', { class: 'pill-value' }),
    h('span', { class: 'pill-sub' }),
  );
  energyPill.addEventListener('click', openEnergyDialog);
  const coinsPill = h('a', { class: 'pill pill-coins', id: 'coins-pill', href: '#/store', title: 'Coins' }, icon('coin'), h('span', { class: 'pill-value' }));

  const accountBtn = h(
    'button',
    { class: 'avatar-btn', type: 'button', 'aria-label': 'Account menu' },
    avatar(me, 36),
    plus && h('span', { class: 'avatar-crown' }, icon('crown', 'icon icon-xs')),
    icon('chevronDown', 'icon icon-xs chevron'),
  );
  dropdownMenu(accountBtn, () => [
    h(
      'div',
      { class: 'menu-header' },
      avatar(me, 44),
      h(
        'div',
        {},
        h('strong', {}, me.name),
        h('span', { class: 'menu-sub' }, plus ? `Spark Plus · until ${fmtDate(me.wallet.plus_until)}` : 'Free plan'),
      ),
    ),
    'divider',
    { icon: 'user', label: 'Edit profile', href: '#/settings/profile' },
    { icon: 'heart', label: 'Who likes you', href: '#/likes', badge: state.likesCount ? String(state.likesCount) : null },
    { icon: 'coin', label: `Coins · ${me.wallet.coins.toLocaleString()}`, href: '#/store' },
    { icon: 'crown', label: plus ? 'Spark Plus (active)' : 'Get Spark Plus', href: '#/store' },
    'divider',
    { icon: 'shield', label: 'Privacy & data', href: '#/settings/privacy' },
    { icon: 'gear', label: 'Account settings', href: '#/settings/account' },
    { icon: 'doc', label: 'Policies', href: '#/settings/policies' },
    me.is_admin && 'divider',
    me.is_admin && { icon: 'chart', label: 'Admin dashboard', href: '#/admin/overview' },
    'divider',
    { icon: 'logout', label: 'Log out', onSelect: logout },
  ]);

  box.replaceChildren(energyPill, coinsPill, accountBtn);
  updateWalletPills();
}

function updateLikesBadge() {
  const b = $('#likes-badge');
  b.hidden = !state.me || !state.likesCount;
  b.textContent = state.likesCount > 99 ? '99+' : String(state.likesCount);
}

async function refreshLikesCount(force = false) {
  if (!state.me || (!force && Date.now() - state.likesCheckedAt < 20_000)) return;
  state.likesCheckedAt = Date.now();
  try {
    const { count } = await api('GET', '/api/likes');
    state.likesCount = count;
    updateLikesBadge();
  } catch {
    /* not important */
  }
}

// ===========================================================================
// Router
// ===========================================================================

let renderToken = 0;
const leaveHandlers = [];

function onLeave(fn) {
  leaveHandlers.push(fn);
}

function go(path) {
  const target = `#${path}`;
  if (location.hash === target) router();
  else location.hash = target;
}

const ROUTES = {
  login: { view: viewAuth, public: true, guestOnly: true },
  removal: { view: viewRemoval, public: true },
  discover: { view: viewDiscover },
  likes: { view: viewLikes },
  matches: { view: viewMatches },
  chat: { view: viewChat, nav: 'matches' },
  store: { view: viewStore },
  settings: { view: viewSettings },
  admin: { view: viewAdmin, admin: true },
};

function setNav(route) {
  const nav = $('#nav');
  nav.hidden = !state.me;
  const active = ROUTES[route]?.nav ?? route;
  for (const a of nav.querySelectorAll('a')) {
    const on = a.dataset.route === active;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.body.classList.toggle('signed-in', Boolean(state.me));
  renderTopRight();
  updateLikesBadge();
}

async function router() {
  for (const fn of leaveHandlers.splice(0)) {
    try {
      fn();
    } catch (err) {
      console.error(err);
    }
  }
  closeAllPopovers();
  for (const d of document.querySelectorAll('dialog[open]')) d.close();

  const token = ++renderToken;
  const [pathPart] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = pathPart.split('/');
  const route = parts[0] || 'discover';
  const param = parts[1];
  const def = ROUTES[route];

  if (!def) return go(state.me ? '/discover' : '/login');
  if (!def.public && !state.me) return go('/login');
  if (def.guestOnly && state.me) return go('/discover');
  if (def.admin && !state.me.is_admin) return go('/discover');

  setNav(route);
  refreshLikesCount();
  const main = $('#app');
  main.className = `main view-${route}`;
  main.replaceChildren(spinner());
  window.scrollTo(0, 0);

  const ctx = {
    alive: () => token === renderToken,
    mount: (...nodes) => {
      if (token === renderToken) main.replaceChildren(...nodes);
    },
  };

  try {
    await def.view(ctx, param);
  } catch (err) {
    if (!ctx.alive() || err.status === 401) return;
    console.error(err);
    ctx.mount(
      emptyState({
        title: 'Something went wrong',
        text: err.message,
        action: h('button', { class: 'btn btn-primary', onclick: () => router() }, 'Try again'),
      }),
    );
  }
}

// ===========================================================================
// Profile form fields (shared by sign-up and settings)
// ===========================================================================

function profileFields(values = {}) {
  const bio = h('textarea', { class: 'input', name: 'bio', maxlength: 500, placeholder: 'A few lines about you…' });
  bio.value = values.bio || '';
  const counter = h('span', { class: 'counter' }, `${bio.value.length}/500`);
  bio.addEventListener('input', () => {
    counter.textContent = `${bio.value.length}/500`;
  });
  const interested = new Set(values.interested_in || []);

  return [
    h('label', { class: 'field' }, h('span', {}, 'First name'), h('input', { class: 'input', name: 'name', required: true, maxlength: 50, autocomplete: 'given-name', value: values.name || '' })),
    h(
      'div',
      { class: 'field-row' },
      h(
        'label',
        { class: 'field' },
        h('span', {}, 'Birthday'),
        h('input', { class: 'input', name: 'birthdate', type: 'date', required: true, min: '1900-01-01', max: latestBirthdateForAge(18), autocomplete: 'bday', value: values.birthdate || '' }),
      ),
      h(
        'label',
        { class: 'field' },
        h('span', {}, 'I am a'),
        select('gender', [['', 'Choose…', { disabled: true }], ...Object.entries(GENDER_LABEL)], values.gender || '', { required: true }),
      ),
    ),
    h(
      'fieldset',
      { class: 'field' },
      h('legend', { class: 'field-label' }, 'Show me'),
      h(
        'div',
        { class: 'chips' },
        Object.entries(INTEREST_LABEL).map(([value, label]) =>
          h('label', { class: 'chip' }, h('input', { type: 'checkbox', name: 'interested_in', value, checked: interested.has(value) }), h('span', {}, label)),
        ),
      ),
    ),
    h('label', { class: 'field' }, h('span', {}, 'City'), h('input', { class: 'input', name: 'city', maxlength: 80, autocomplete: 'address-level2', value: values.city || '' })),
    h('label', { class: 'field' }, h('span', {}, 'About me ', counter), bio),
  ];
}

function readProfile(form) {
  const fd = new FormData(form);
  return {
    name: String(fd.get('name') || ''),
    birthdate: String(fd.get('birthdate') || ''),
    gender: String(fd.get('gender') || ''),
    interested_in: fd.getAll('interested_in').map(String),
    city: String(fd.get('city') || ''),
    bio: String(fd.get('bio') || ''),
  };
}

function checkProfile(p) {
  if (!p.gender) return 'Please choose your gender.';
  if (p.interested_in.length === 0) return 'Choose at least one option under “Show me”.';
  if (!p.birthdate || p.birthdate > latestBirthdateForAge(18)) return 'You need to be 18 or older to use Spark.';
  return null;
}

const legalFooter = () =>
  h(
    'footer',
    { class: 'legal-footer' },
    h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, 'Terms of Service'),
    h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'Privacy Policy'),
    h('a', { href: '#/removal' }, 'Request removals'),
  );

// ===========================================================================
// Views: sign in
// ===========================================================================

function viewAuth(ctx) {
  const loginForm = h(
    'form',
    {},
    h('label', { class: 'field' }, h('span', {}, 'Email'), h('input', { class: 'input', name: 'email', type: 'email', required: true, autocomplete: 'email' })),
    h('label', { class: 'field' }, h('span', {}, 'Password'), h('input', { class: 'input', name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Log in'),
  );

  const consent = h('input', { type: 'checkbox', name: 'accept_terms', required: true });
  const signupForm = h(
    'form',
    {},
    h('label', { class: 'field' }, h('span', {}, 'Email'), h('input', { class: 'input', name: 'email', type: 'email', required: true, maxlength: 254, autocomplete: 'email' })),
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Password (8+ characters)'),
      h('input', { class: 'input', name: 'password', type: 'password', required: true, minlength: 8, maxlength: 200, autocomplete: 'new-password' }),
    ),
    profileFields(),
    h(
      'label',
      { class: 'consent' },
      consent,
      h(
        'span',
        {},
        'I’m 18 or older and I agree to the ',
        h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, 'Terms of Service'),
        ' and ',
        h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'Privacy Policy'),
        '. I consent to Spark using my gender and who I want to see to show me matches.',
      ),
    ),
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Create account'),
  );
  signupForm.hidden = true;

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(loginForm, null);
    const fd = new FormData(loginForm);
    await withBusy(loginForm.querySelector('[type=submit]'), async () => {
      try {
        const { user } = await api('POST', '/api/auth/login', { email: fd.get('email'), password: fd.get('password') });
        state.me = user;
        refreshLikesCount(true);
        go('/discover');
      } catch (err) {
        formError(loginForm, err.message);
      }
    });
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(signupForm, null);
    const fd = new FormData(signupForm);
    const profile = readProfile(signupForm);
    const problem = checkProfile(profile);
    if (problem) return formError(signupForm, problem);
    await withBusy(signupForm.querySelector('[type=submit]'), async () => {
      try {
        const { user } = await api('POST', '/api/auth/register', {
          email: fd.get('email'),
          password: fd.get('password'),
          ...profile,
          accept_terms: consent.checked,
        });
        state.me = user;
        toast(`Welcome to Spark, ${user.name}! Here are ${user.wallet.coins} free coins. Add a photo to get more matches.`, 'ok');
        go('/settings/profile');
      } catch (err) {
        formError(signupForm, err.message);
      }
    });
  });

  const tabLogin = h('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, 'Log in');
  const tabSignup = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, 'Sign up');
  const choose = (signup) => {
    tabLogin.setAttribute('aria-selected', String(!signup));
    tabSignup.setAttribute('aria-selected', String(signup));
    loginForm.hidden = signup;
    signupForm.hidden = !signup;
  };
  tabLogin.addEventListener('click', () => choose(false));
  tabSignup.addEventListener('click', () => choose(true));

  ctx.mount(
    h(
      'section',
      { class: 'auth' },
      h(
        'div',
        { class: 'auth-hero' },
        h('h1', {}, 'Meet people who ', h('span', { class: 'grad-text' }, 'like you back.')),
        h('p', {}, 'Swipe, match and chat. You can only message someone once you have both said yes.'),
        h(
          'ul',
          { class: 'auth-points' },
          [
            ['heart', 'Matches only when it’s mutual'],
            ['star', 'Super Likes and Boosts to stand out'],
            ['shield', 'Block and report in one tap'],
            ['lock', 'We never sell your personal data'],
          ].map(([i, t]) => h('li', {}, h('span', { class: 'point-icon' }, icon(i)), t)),
        ),
      ),
      h('div', {}, h('div', { class: 'panel' }, h('div', { class: 'tabs', role: 'tablist' }, tabLogin, tabSignup), loginForm, signupForm), legalFooter()),
    ),
  );
}

// ===========================================================================
// Views: discover
// ===========================================================================

async function viewDiscover(ctx) {
  const stage = h('div', { class: 'stage' });
  const passBtn = h('button', { class: 'action action-pass', type: 'button', 'aria-label': 'Pass', title: 'Pass (←)' }, icon('x'));
  const superBtn = h(
    'button',
    { class: 'action action-super', type: 'button', 'aria-label': `Super Like (${state.me.wallet.super_like_coins} coins)`, title: `Super Like · ${state.me.wallet.super_like_coins} coins (↑)` },
    icon('star'),
  );
  const likeBtn = h('button', { class: 'action action-like', type: 'button', 'aria-label': 'Like', title: 'Like (→)' }, icon('heart'));
  const boostBtn = h('button', { class: 'action action-boost', type: 'button', 'aria-label': 'Boost', title: 'Boost · 100 coins' }, icon('rocket'));
  const actions = h('div', { class: 'actions' }, passBtn, superBtn, likeBtn, boostBtn);
  const hint = h('p', { class: 'hint' }, 'Drag the card or use the buttons', h('span', { class: 'hint-keys' }, ' · ← ↑ → keys work too'));
  const filterBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, icon('sliders'), 'Filters', icon('chevronDown', 'icon icon-xs'));
  const chipsRow = h('div', { class: 'filter-chips' });
  const boostStatus = h('span', { class: 'boost-status', hidden: true });

  let queue = [];
  let adsEvery = null;
  let sinceAd = 0;
  let pendingAd = null;
  let topCard = null;
  let busy = false;

  const setBusy = (v) => {
    busy = v;
    for (const b of [passBtn, superBtn, likeBtn]) b.disabled = v;
  };

  function renderChips() {
    const f = state.filters;
    const chips = [];
    if (f.min_age || f.max_age) chips.push(['age', `Ages ${f.min_age || 18}–${f.max_age || '120'}`]);
    if (f.photos) chips.push(['photos', 'With photos']);
    chipsRow.replaceChildren(
      ...chips.map(([key, label]) =>
        h(
          'button',
          {
            class: 'filter-chip',
            type: 'button',
            'aria-label': `Remove filter: ${label}`,
            onclick: () => {
              if (key === 'age') Object.assign(state.filters, { min_age: '', max_age: '' });
              else state.filters.photos = false;
              reload();
            },
          },
          label,
          icon('x', 'icon icon-xs'),
        ),
      ),
    );
    chipsRow.hidden = chips.length === 0;
  }

  function renderBoost() {
    const until = state.me.wallet.boost_until;
    const left = until ? until - Date.now() : 0;
    boostStatus.hidden = left <= 0;
    boostBtn.classList.toggle('active', left > 0);
    if (left > 0) boostStatus.replaceChildren(icon('rocket', 'icon icon-xs'), `Boosted · ${fmtCountdown(left)}`);
  }
  const boostTimer = setInterval(renderBoost, 1000);
  onLeave(() => clearInterval(boostTimer));

  attachPopover(
    filterBtn,
    (close) => {
      const min = h('input', { class: 'input', type: 'number', name: 'min', min: 18, max: 120, value: state.filters.min_age || 18 });
      const max = h('input', { class: 'input', type: 'number', name: 'max', min: 18, max: 120, value: state.filters.max_age || 120 });
      const show = select('photos', [['all', 'Everyone'], ['photos', 'Only people with photos']], state.filters.photos ? 'photos' : 'all');
      const form = h(
        'form',
        {
          class: 'filter-form',
          onsubmit: (e) => {
            e.preventDefault();
            if (Number(min.value) > Number(max.value)) return formError(form, 'Minimum age can’t be higher than maximum age.');
            state.filters = {
              min_age: min.value === '18' ? '' : min.value,
              max_age: max.value === '120' ? '' : max.value,
              photos: show.value === 'photos',
            };
            close();
            reload();
          },
        },
        h('h3', {}, 'Filters'),
        h('div', { class: 'field-row tight' }, h('label', { class: 'field' }, h('span', {}, 'Min age'), min), h('label', { class: 'field' }, h('span', {}, 'Max age'), max)),
        h('label', { class: 'field' }, h('span', {}, 'Show'), show),
        h(
          'div',
          { class: 'dialog-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost btn-sm',
              onclick: () => {
                state.filters = { min_age: '', max_age: '', photos: false };
                close();
                reload();
              },
            },
            'Reset',
          ),
          h('button', { type: 'submit', class: 'btn btn-primary btn-sm' }, 'Apply'),
        ),
      );
      return form;
    },
    { className: 'filter-popover' },
  );

  async function load() {
    const params = new URLSearchParams();
    if (state.filters.min_age) params.set('min_age', state.filters.min_age);
    if (state.filters.max_age) params.set('max_age', state.filters.max_age);
    if (state.filters.photos) params.set('photos', '1');
    const data = await api('GET', `/api/discover?${params}`);
    if (!ctx.alive()) return;
    queue = data.profiles;
    adsEvery = data.ads_every;
    render();
  }

  async function reload() {
    renderChips();
    stage.replaceChildren(spinner());
    try {
      await load();
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
      render();
    }
  }

  function render() {
    stage.replaceChildren();
    topCard = null;
    if (!pendingAd && queue.length === 0) {
      actions.hidden = true;
      hint.hidden = true;
      stage.append(
        emptyState({
          title: "You're all caught up",
          text: 'No new people match your filters right now. Check back later, widen your filters — or Boost so more people see you.',
          action: h('div', { class: 'btn-row center-row' },
            h('button', { class: 'btn btn-primary', type: 'button', onclick: () => filterBtn.click() }, icon('sliders'), 'Change filters'),
            h('button', { class: 'btn btn-ghost', type: 'button', onclick: doBoost }, icon('rocket'), 'Boost me'),
          ),
        }),
      );
      return;
    }
    actions.hidden = false;
    hint.hidden = false;
    if (pendingAd) {
      if (queue[0]) stage.append(profileCard(queue[0], false));
      topCard = adCard(pendingAd);
    } else {
      if (queue[1]) stage.append(profileCard(queue[1], false));
      topCard = profileCard(queue[0], true);
    }
    stage.append(topCard);
  }

  function stamps() {
    return [h('div', { class: 'stamp stamp-like', 'aria-hidden': 'true' }, 'LIKE'), h('div', { class: 'stamp stamp-nope', 'aria-hidden': 'true' }, 'NOPE')];
  }

  function profileCard(p, isTop) {
    const media = p.photo_url ? h('img', { class: 'card-photo', src: p.photo_url, alt: `Photo of ${p.name}`, draggable: 'false' }) : bigFallback(p);
    const infoBtn = h('button', { class: 'card-info-btn', type: 'button', 'aria-label': `More about ${p.name}` }, icon('info'));
    infoBtn.addEventListener('click', () => showProfileDialog(p));
    const card = h(
      'article',
      { class: `card ${isTop ? 'card-top' : 'card-next'}`, 'aria-label': `${p.name}, ${p.age}` },
      media,
      h('div', { class: 'card-shade' }),
      p.super_liked_me && h('div', { class: 'card-ribbon' }, icon('star', 'icon icon-xs'), `${p.name} Super Liked you`),
      stamps(),
      h(
        'div',
        { class: 'card-info' },
        h('h2', {}, h('span', {}, p.name), h('span', { class: 'card-age' }, String(p.age))),
        p.city && h('p', { class: 'card-city' }, icon('pin'), p.city),
        p.bio && h('p', { class: 'card-bio' }, p.bio),
      ),
      infoBtn,
    );
    card.dataset.kind = 'profile';
    if (isTop) enableDrag(card);
    return card;
  }

  function adCard(ad) {
    const card = h(
      'article',
      { class: 'card card-top card-ad', 'aria-label': `Sponsored: ${ad.title}` },
      h('div', { class: 'ad-art' }, icon('megaphone')),
      h('span', { class: 'ad-label' }, 'Sponsored'),
      stamps(),
      h(
        'div',
        { class: 'card-info ad-info' },
        h('p', { class: 'ad-advertiser' }, ad.advertiser),
        h('h2', {}, ad.title),
        ad.body && h('p', { class: 'card-bio' }, ad.body),
        h('a', { class: 'btn btn-light', href: ad.click_url, target: '_blank', rel: 'noopener sponsored' }, ad.cta, icon('external', 'icon icon-xs')),
        h('p', { class: 'ad-skip' }, 'Swipe or tap a button to skip'),
      ),
    );
    card.dataset.kind = 'ad';
    enableDrag(card);
    return card;
  }

  function enableDrag(card) {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dy = 0;
    let pointerId = null;
    let moved = false;
    const like = card.querySelector('.stamp-like');
    const nope = card.querySelector('.stamp-nope');

    const reset = () => {
      card.classList.remove('dragging');
      card.style.transform = '';
      like.style.opacity = '0';
      nope.style.opacity = '0';
    };

    card.addEventListener('pointerdown', (e) => {
      if (busy || pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (e.target.closest('a, button')) return; // let links and buttons on the card work
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      dx = 0;
      dy = 0;
      moved = false;
      card.setPointerCapture(e.pointerId);
      card.classList.add('dragging');
    });
    card.addEventListener('pointermove', (e) => {
      if (e.pointerId !== pointerId) return;
      dx = e.clientX - startX;
      dy = e.clientY - startY;
      if (Math.abs(dx) > 4) moved = true;
      card.style.transform = `translate(${dx}px, ${dy * 0.25}px) rotate(${dx / 18}deg)`;
      like.style.opacity = String(Math.max(0, Math.min(1, dx / 100)));
      nope.style.opacity = String(Math.max(0, Math.min(1, -dx / 100)));
    });
    card.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      card.classList.remove('dragging');
      if (moved && Math.abs(dx) > 110) decide(dx > 0 ? 'like' : 'pass');
      else reset();
    });
    card.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      reset();
    });
  }

  function flyOut(card, action) {
    const dir = action === 'pass' ? -1 : 1;
    card.classList.remove('dragging');
    const stamp = card.querySelector(action === 'pass' ? '.stamp-nope' : '.stamp-like');
    if (stamp) stamp.style.opacity = '1';
    card.style.transform = action === 'super' ? 'translate(0, -130%) rotate(-4deg)' : `translate(${dir * 130}%, -4%) rotate(${dir * 22}deg)`;
    card.style.opacity = '0';
  }

  function putBack(card) {
    card.style.opacity = '';
    card.style.transform = '';
    card.querySelectorAll('.stamp').forEach((s) => (s.style.opacity = '0'));
  }

  async function maybeQueueAd() {
    if (!adsEvery || sinceAd < adsEvery) return;
    sinceAd = 0;
    try {
      const { ad } = await api('GET', '/api/ads/next?placement=discover');
      if (ad && ctx.alive()) pendingAd = ad;
    } catch {
      /* no ad is fine */
    }
  }

  async function decide(action) {
    if (busy || !topCard) return;
    const card = topCard;

    if (card.dataset.kind === 'ad') {
      setBusy(true);
      flyOut(card, action);
      await sleep(280);
      if (!ctx.alive()) return;
      pendingAd = null;
      if (queue.length === 0) await reload();
      else render();
      setBusy(false);
      return;
    }

    const w = state.me.wallet;
    if (action === 'like' && !w.unlimited && liveEnergy(w).energy < 1) {
      putBack(card);
      openEnergyDialog();
      return;
    }
    if (action === 'super' && w.coins < w.super_like_coins) {
      putBack(card);
      openCoinsDialog(`a Super Like costs ${w.super_like_coins} coins`);
      return;
    }

    setBusy(true);
    const person = queue[0];
    flyOut(card, action);

    let match = null;
    try {
      const [res] = await Promise.all([
        api('POST', '/api/swipes', { target_id: person.id, liked: action !== 'pass', super: action === 'super' }),
        sleep(280),
      ]);
      match = res.match;
      setWallet(res.wallet);
    } catch (err) {
      if (err.status !== 404 && err.status !== 409) {
        if (!ctx.alive()) return;
        putBack(card);
        setBusy(false);
        if (err.code === 'no_energy') openEnergyDialog();
        else if (err.code === 'no_coins') openCoinsDialog(err.message);
        else if (err.status !== 401) toast(err.message, 'error');
        return;
      }
    }
    if (!ctx.alive()) return;

    queue.shift();
    sinceAd += 1;
    if (action === 'super') toast(`Super Like sent to ${person.name}! ⭐`, 'ok');
    try {
      await maybeQueueAd();
      if (!pendingAd && queue.length === 0) await load();
      else render();
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
      render();
    } finally {
      setBusy(false);
    }
    if (match && ctx.alive()) showMatch(match);
  }

  async function doBoost() {
    const w = state.me.wallet;
    if (w.boost_until && w.boost_until > Date.now()) {
      toast(`You’re boosted for another ${fmtCountdown(w.boost_until - Date.now())}.`);
      return;
    }
    const ok = await confirmDialog({
      iconName: 'rocket',
      title: 'Boost your profile',
      message: 'Be one of the first people others see for the next 30 minutes. Costs 100 coins.',
      confirmText: 'Boost · 100 coins',
    });
    if (ok && (await spend('boost'))) {
      toast('You’re boosted for 30 minutes! 🚀', 'ok');
      renderBoost();
    }
  }

  passBtn.addEventListener('click', () => decide('pass'));
  superBtn.addEventListener('click', () => decide('super'));
  likeBtn.addEventListener('click', () => decide('like'));
  boostBtn.addEventListener('click', doBoost);

  const onKey = (e) => {
    if (document.querySelector('dialog[open]') || openPopovers.size) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'ArrowLeft') decide('pass');
    else if (e.key === 'ArrowRight') decide('like');
    else if (e.key === 'ArrowUp') {
      e.preventDefault();
      decide('super');
    }
  };
  document.addEventListener('keydown', onKey);
  onLeave(() => document.removeEventListener('keydown', onKey));

  renderChips();
  renderBoost();
  await load();
  ctx.mount(
    h(
      'section',
      { class: 'discover' },
      h('div', { class: 'discover-head' }, h('div', { class: 'title-row' }, h('h1', {}, 'Discover'), boostStatus), filterBtn),
      chipsRow,
      stage,
      actions,
      hint,
    ),
  );
}

async function showMatch(match) {
  const choice = await openDialog(
    (close) => [
      h('h2', {}, "It's a match!"),
      h('div', { class: 'match-avatars' }, avatar(state.me, 96), avatar(match.user, 96)),
      h('p', {}, `You and ${match.user.name} liked each other.`),
      h(
        'div',
        { class: 'dialog-actions stacked' },
        h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: () => close('chat') }, icon('chat'), 'Send a message'),
        h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => close(null) }, 'Keep swiping'),
      ),
    ],
    'match-dialog',
  );
  if (choice === 'chat') go(`/chat/${match.id}`);
}

// ===========================================================================
// Views: likes
// ===========================================================================

async function viewLikes(ctx) {
  const data = await api('GET', '/api/likes');
  if (!ctx.alive()) return;
  state.likesCount = data.count;
  updateLikesBadge();

  const head = h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Likes'), h('p', { class: 'muted' }, data.count ? `${plural(data.count, 'person', 'people')} liked you` : 'No new likes yet')));

  if (data.count === 0) {
    ctx.mount(
      h(
        'section',
        { class: 'page' },
        head,
        h('div', { class: 'panel' }, emptyState({ iconName: 'heart', title: 'No likes yet', text: 'Add a great photo and a bio — or Boost to get seen by more people.', action: h('a', { class: 'btn btn-primary', href: '#/settings/profile' }, 'Improve my profile') })),
      ),
    );
    return;
  }

  if (!data.unlocked) {
    const tiles = Array.from({ length: Math.min(data.count, 12) }, (_, i) => {
      const t = h('div', { class: 'like-tile locked', 'aria-hidden': 'true' }, h('div', { class: 'like-blur' }), icon('lock', 'icon tile-lock'));
      t.firstChild.style.background = gradientFor(i + 3);
      return t;
    });
    ctx.mount(
      h(
        'section',
        { class: 'page page-wide' },
        head,
        h(
          'div',
          { class: 'upsell' },
          h('div', { class: 'upsell-icon' }, icon('crown')),
          h('div', {}, h('h2', {}, `See who likes you`), h('p', {}, 'Spark Plus shows you everyone who already liked you, so you can match instantly. Plus unlimited likes and no ads.')),
          h('a', { class: 'btn btn-gold', href: '#/store' }, 'Get Spark Plus'),
        ),
        h('div', { class: 'likes-grid' }, tiles),
      ),
    );
    return;
  }

  const grid = h('div', { class: 'likes-grid' });
  const countText = head.querySelector('.muted');
  const refresh = () => {
    const n = grid.children.length;
    state.likesCount = n;
    updateLikesBadge();
    countText.textContent = n ? `${plural(n, 'person', 'people')} liked you` : 'You’re all caught up';
  };

  for (const p of data.profiles) {
    const tile = h(
      'button',
      { class: 'like-tile', type: 'button', 'aria-label': `${p.name}, ${p.age}` },
      p.photo_url ? h('img', { src: p.photo_url, alt: '' }) : bigFallback(p),
      p.super_liked_me && h('span', { class: 'tile-star' }, icon('star', 'icon icon-xs')),
      h('span', { class: 'tile-name' }, `${p.name}, ${p.age}`),
    );
    tile.addEventListener('click', async () => {
      const choice = await showProfileDialog(p, {
        actions: (close) => [
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close('pass') }, icon('x'), 'Pass'),
          h('button', { type: 'button', class: 'btn btn-primary', onclick: () => close('like') }, icon('heart'), 'Like back'),
        ],
      });
      if (!choice || !ctx.alive()) return;
      try {
        const res = await api('POST', '/api/swipes', { target_id: p.id, liked: choice === 'like' });
        setWallet(res.wallet);
        tile.remove();
        refresh();
        if (res.match) showMatch(res.match);
      } catch (err) {
        if (err.status === 404 || err.status === 409) {
          tile.remove();
          refresh();
        } else if (err.status !== 401) toast(err.message, 'error');
      }
    });
    grid.append(tile);
  }
  ctx.mount(h('section', { class: 'page page-wide' }, head, grid));
}

// ===========================================================================
// Views: matches & chat
// ===========================================================================

async function bannerAd(placement) {
  if (state.me.wallet.unlimited) return null;
  try {
    const { ad } = await api('GET', `/api/ads/next?placement=${placement}`);
    if (!ad) return null;
    return h(
      'a',
      { class: 'banner-ad', href: ad.click_url, target: '_blank', rel: 'noopener sponsored' },
      h('span', { class: 'banner-icon' }, icon('megaphone')),
      h('span', { class: 'banner-text' }, h('span', { class: 'ad-label inline' }, 'Sponsored'), h('strong', {}, `${ad.advertiser} — ${ad.title}`), ad.body && h('span', {}, ad.body)),
      h('span', { class: 'btn btn-light btn-sm' }, ad.cta),
    );
  } catch {
    return null;
  }
}

async function viewMatches(ctx) {
  const [{ matches }, ad] = await Promise.all([api('GET', '/api/matches'), bannerAd('matches')]);
  if (!ctx.alive()) return;

  const head = h('div', { class: 'page-head' }, h('h1', {}, 'Chats'));
  if (matches.length === 0) {
    ctx.mount(
      h(
        'section',
        { class: 'page' },
        head,
        h('div', { class: 'panel' }, emptyState({ iconName: 'chat', title: 'No matches yet', text: 'When someone you liked likes you back, you can chat here.', action: h('a', { class: 'btn btn-primary', href: '#/discover' }, 'Start discovering') })),
        ad,
      ),
    );
    return;
  }

  const search = h('input', { class: 'input search-input', type: 'search', placeholder: 'Search matches', 'aria-label': 'Search matches' });
  const freshRow = h('div', { class: 'new-matches' });
  const list = h('ul', { class: 'match-list' });
  const freshTitle = h('h2', { class: 'section-title' }, 'New matches');
  const listTitle = h('h2', { class: 'section-title' }, 'Messages');
  const none = h('p', { class: 'muted center', hidden: true }, 'No matches with that name.');

  function render() {
    const q = search.value.trim().toLowerCase();
    const shown = matches.filter((m) => !q || m.user.name.toLowerCase().includes(q));
    const fresh = shown.filter((m) => !m.last_message);
    const convos = shown.filter((m) => m.last_message);
    freshRow.replaceChildren(...fresh.map((m) => h('a', { class: 'new-match', href: `#/chat/${m.id}` }, avatar(m.user, 68), h('span', {}, m.user.name))));
    list.replaceChildren(
      ...convos.map((m) =>
        h(
          'li',
          {},
          h(
            'a',
            { class: 'match-row', href: `#/chat/${m.id}` },
            avatar(m.user, 56),
            h('div', { class: 'match-text' }, h('div', { class: 'match-name' }, m.user.name), h('div', { class: 'match-preview' }, `${m.last_message.mine ? 'You: ' : ''}${m.last_message.body}`)),
            h('time', { class: 'match-time', datetime: m.last_message.created_at }, fmtShort(m.last_message.created_at)),
          ),
        ),
      ),
    );
    freshTitle.hidden = freshRow.hidden = fresh.length === 0;
    listTitle.hidden = list.hidden = convos.length === 0;
    none.hidden = shown.length > 0;
  }
  search.addEventListener('input', render);
  render();

  ctx.mount(h('section', { class: 'page' }, h('div', { class: 'page-head' }, h('h1', {}, 'Chats'), h('div', { class: 'search-wrap' }, icon('search', 'icon search-icon'), search)), freshTitle, freshRow, listTitle, list, none, ad));
}

async function viewChat(ctx, param) {
  const matchId = Number(param);
  if (!Number.isSafeInteger(matchId) || matchId <= 0) return go('/matches');

  let match;
  let messages;
  try {
    [{ match }, { messages }] = await Promise.all([api('GET', `/api/matches/${matchId}`), api('GET', `/api/matches/${matchId}/messages`)]);
  } catch (err) {
    if (err.status === 404 && ctx.alive()) {
      toast('That conversation is no longer available.');
      return go('/matches');
    }
    throw err;
  }
  if (!ctx.alive()) return;

  const other = match.user;
  const seen = new Set();
  let lastId = 0;

  const intro = h('div', { class: 'chat-intro' }, avatar(other, 96), h('strong', {}, `You matched with ${other.name}`), h('span', {}, 'Say hello and break the ice 👋'));
  const list = h('div', { class: 'messages', role: 'log', 'aria-live': 'polite' }, intro);

  function bubble(m) {
    const el = h('div', { class: `msg ${m.mine ? 'msg-mine' : 'msg-theirs'}` }, h('div', { class: 'msg-body' }, m.body), h('time', { class: 'msg-time', datetime: m.created_at }, fmtTime(m.created_at)));
    el.dataset.id = String(m.id);
    return el;
  }

  function addMessages(items, { forceScroll = false } = {}) {
    const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
    let added = false;
    for (const m of items) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      lastId = Math.max(lastId, m.id);
      const el = bubble(m);
      // keep messages in id order even if a poll and a send finish out of order
      let before = null;
      for (let node = list.lastElementChild; node && node.dataset.id; node = node.previousElementSibling) {
        if (Number(node.dataset.id) > m.id) before = node;
        else break;
      }
      list.insertBefore(el, before);
      added = true;
    }
    intro.hidden = seen.size > 0;
    if (added && (forceScroll || nearBottom)) list.scrollTop = list.scrollHeight;
  }

  const input = h('textarea', { class: 'input', rows: 1, maxlength: 1000, placeholder: `Message ${other.name}…`, 'aria-label': `Message ${other.name}` });
  const sendBtn = h('button', { class: 'btn btn-primary send-btn', type: 'submit', 'aria-label': 'Send' }, icon('send'));
  // Keep focus (and the phone keyboard) in the text box when tapping Send. Without this the
  // layout shifts as the box loses focus, and the tap can miss the button.
  sendBtn.addEventListener('mousedown', (e) => e.preventDefault());
  const composer = h('form', { class: 'composer' }, input, sendBtn);

  const autoGrow = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight + 2, 140)}px`;
  };
  input.addEventListener('input', autoGrow);

  const touchDevice = window.matchMedia('(pointer: coarse)').matches;
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !touchDevice) {
      e.preventDefault();
      composer.requestSubmit();
    }
  });

  let sending = false;
  composer.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || sending) return;
    sending = true;
    sendBtn.disabled = true;
    try {
      const { message } = await api('POST', `/api/matches/${matchId}/messages`, { body: text });
      if (!ctx.alive()) return;
      input.value = '';
      autoGrow();
      addMessages([message], { forceScroll: true });
    } catch (err) {
      if (err.status === 404) {
        toast('This match is no longer available.');
        go('/matches');
      } else if (err.status !== 401) {
        toast(err.message, 'error');
      }
    } finally {
      sending = false;
      sendBtn.disabled = false;
      if (ctx.alive()) input.focus({ preventScroll: true });
    }
  });

  async function safetyAction(kind) {
    try {
      if (kind === 'unmatch') {
        const ok = await confirmDialog({ iconName: 'x', title: `Unmatch ${other.name}?`, message: 'Your conversation will be deleted for both of you. This can’t be undone.', confirmText: 'Unmatch', danger: true });
        if (!ok) return;
        await api('DELETE', `/api/matches/${matchId}`);
        toast(`You unmatched ${other.name}.`);
      } else if (kind === 'block') {
        const ok = await confirmDialog({ iconName: 'ban', title: `Block ${other.name}?`, message: 'You won’t see each other anywhere on Spark again, and this conversation will be deleted.', confirmText: 'Block', danger: true });
        if (!ok) return;
        await api('POST', '/api/blocks', { user_id: other.id });
        toast(`${other.name} has been blocked.`);
      } else if (kind === 'report') {
        const reason = await promptDialog({
          title: `Report ${other.name}`,
          message: 'Tell us what happened. We’ll also block them so you won’t see each other again.',
          label: 'What happened?',
          multiline: true,
          minlength: 3,
          maxlength: 500,
          confirmText: 'Report and block',
          danger: true,
        });
        if (reason === null) return;
        await api('POST', '/api/reports', { user_id: other.id, reason });
        toast(`Thanks for telling us. ${other.name} has been reported and blocked.`, 'ok');
      }
      go('/matches');
    } catch (err) {
      if (err.status === 404) go('/matches');
      else if (err.status !== 401) toast(err.message, 'error');
    }
  }

  const moreBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'More options' }, icon('more'));
  dropdownMenu(moreBtn, () => [
    { icon: 'eye', label: 'View profile', onSelect: () => showProfileDialog(other) },
    'divider',
    { icon: 'x', label: 'Unmatch', onSelect: () => safetyAction('unmatch') },
    { icon: 'ban', label: 'Block', danger: true, onSelect: () => safetyAction('block') },
    { icon: 'flag', label: 'Report', danger: true, onSelect: () => safetyAction('report') },
  ]);

  const head = h(
    'div',
    { class: 'chat-head' },
    h('a', { class: 'icon-btn', href: '#/matches', 'aria-label': 'Back to chats' }, icon('back')),
    h('button', { class: 'chat-who', type: 'button', onclick: () => showProfileDialog(other) }, avatar(other, 42), h('span', {}, h('strong', {}, other.name), h('small', {}, [other.age, other.city].filter(Boolean).join(' · ')))),
    moreBtn,
  );

  ctx.mount(h('section', { class: 'chat' }, head, list, composer));
  addMessages(messages, { forceScroll: true });
  if (!touchDevice) input.focus({ preventScroll: true });

  // Poll for new messages every 3 seconds while this chat is open.
  let polling = false;
  const timer = setInterval(async () => {
    if (polling || document.hidden) return;
    polling = true;
    try {
      const { messages: fresh } = await api('GET', `/api/matches/${matchId}/messages?after=${lastId}`);
      if (ctx.alive()) addMessages(fresh);
    } catch (err) {
      if (err.status === 404 && ctx.alive()) {
        toast('This conversation is no longer available.');
        go('/matches');
      }
    } finally {
      polling = false;
    }
  }, 3000);
  onLeave(() => clearInterval(timer));
}

// ===========================================================================
// Views: store
// ===========================================================================

async function viewStore(ctx, param) {
  const store = await api('GET', '/api/store');
  if (!ctx.alive()) return;
  setWallet(store.wallet);

  if (param === 'paid') {
    toast('Payment received — thank you! It can take a few seconds to appear.', 'ok');
    (async () => {
      for (let i = 0; i < 5 && ctx.alive(); i += 1) {
        await sleep(2000);
        try {
          const { user } = await api('GET', '/api/me');
          if (!ctx.alive()) return;
          state.me = user;
          updateWalletPills();
          renderSummary();
        } catch {
          return;
        }
      }
    })();
  }

  const summary = h('div', { class: 'tiles' });
  function renderSummary() {
    const w = state.me.wallet;
    const e = liveEnergy(w);
    summary.replaceChildren(
      tile('coin', 'Coins', w.coins.toLocaleString()),
      tile('bolt', 'Energy', w.unlimited ? 'Unlimited' : `${e.energy}/${w.energy_max}`),
      tile('crown', 'Plan', w.unlimited ? `Plus until ${fmtDate(w.plus_until)}` : 'Free'),
      tile('rocket', 'Boost', w.boost_until && w.boost_until > Date.now() ? `On · ${fmtCountdown(w.boost_until - Date.now())}` : 'Off'),
    );
  }
  renderSummary();
  const summaryTimer = setInterval(renderSummary, 1000);
  onLeave(() => clearInterval(summaryTimer));

  async function buy(product) {
    const demo = store.mode === 'demo';
    const ok = await openDialog((close) => {
      const agree = h('input', { type: 'checkbox', required: true });
      const form = h(
        'form',
        {
          onsubmit: (e) => {
            e.preventDefault();
            close(true);
          },
        },
        h('div', { class: 'dialog-icon coins' }, icon(product.plus_days ? 'crown' : 'coin')),
        h('h2', {}, `Buy ${product.name}`),
        h('p', {}, `${product.price_label}${product.plus_days ? ' · one payment, doesn’t renew automatically' : ''}`),
        demo && h('p', { class: 'notice' }, 'Test mode: no real money will be taken.'),
        h('label', { class: 'consent' }, agree, h('span', {}, 'Please deliver this straight away. I understand I lose my 14-day right to cancel once it’s delivered.')),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(false) }, 'Cancel'),
          h('button', { type: 'submit', class: 'btn btn-primary' }, demo ? 'Get it' : `Pay ${product.price_label}`),
        ),
      );
      return form;
    });
    if (!ok || !ctx.alive()) return;
    try {
      const res = await api('POST', '/api/store/checkout', { product: product.id });
      if (res.url) {
        location.href = res.url;
        return;
      }
      setWallet(res.wallet);
      toast(product.plus_days ? `Spark Plus is on until ${fmtDate(res.wallet.plus_until)}! 👑` : `${product.coins.toLocaleString()} coins added!`, 'ok');
      if (product.plus_days) router();
      else renderSummary();
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
    }
  }

  const plus = store.products.find((p) => p.plus_days);
  const packs = store.products.filter((p) => p.coins);
  const isPlus = state.me.wallet.unlimited;

  const plusCard = h(
    'div',
    { class: 'plus-card' },
    h('div', { class: 'plus-head' }, h('span', { class: 'plus-crown' }, icon('crown')), h('div', {}, h('h2', {}, 'Spark Plus'), h('p', {}, isPlus ? `Active until ${fmtDate(state.me.wallet.plus_until)}` : `${plus.price_label} for ${plus.plus_days} days`))),
    h('ul', { class: 'benefits' }, ['Unlimited likes — no energy needed', 'See everyone who already likes you', 'No ads', 'One payment, doesn’t auto-renew'].map((b) => h('li', {}, icon('check'), b))),
    h('button', { class: 'btn btn-gold btn-block', type: 'button', onclick: () => buy(plus) }, isPlus ? `Add ${plus.plus_days} more days · ${plus.price_label}` : `Get Plus · ${plus.price_label}`),
  );

  const packGrid = h(
    'div',
    { class: 'pack-grid' },
    packs.map((p) =>
      h(
        'button',
        { class: 'pack', type: 'button', onclick: () => buy(p) },
        p.tag && h('span', { class: 'pack-tag' }, p.tag),
        h('span', { class: 'pack-coin' }, icon('coin')),
        h('strong', {}, p.coins.toLocaleString()),
        h('span', { class: 'muted small' }, 'coins'),
        h('span', { class: 'pack-price' }, p.price_label),
      ),
    ),
  );

  const spendRows = h(
    'div',
    { class: 'list-rows' },
    h(
      'div',
      { class: 'list-row' },
      h('span', { class: 'row-icon energy' }, icon('bolt')),
      h('div', { class: 'row-text' }, h('strong', {}, 'Refill energy'), h('span', {}, 'Get all your likes back right now')),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => (await spend('energy_refill')) && (toast('Energy refilled!', 'ok'), renderSummary()) }, icon('coin', 'icon icon-xs'), '40'),
    ),
    h(
      'div',
      { class: 'list-row' },
      h('span', { class: 'row-icon boost' }, icon('rocket')),
      h('div', { class: 'row-text' }, h('strong', {}, 'Boost for 30 minutes'), h('span', {}, 'Be one of the first people others see')),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => (await spend('boost')) && (toast('You’re boosted! 🚀', 'ok'), renderSummary()) }, icon('coin', 'icon icon-xs'), '100'),
    ),
    h(
      'div',
      { class: 'list-row' },
      h('span', { class: 'row-icon star' }, icon('star')),
      h('div', { class: 'row-text' }, h('strong', {}, 'Super Like'), h('span', {}, 'Stand out — they see you first, with a star')),
      h('a', { class: 'btn btn-ghost btn-sm', href: '#/discover' }, icon('coin', 'icon icon-xs'), String(store.super_like_coins)),
    ),
  );

  ctx.mount(
    h(
      'section',
      { class: 'page page-wide' },
      h('div', { class: 'page-head' }, h('h1', {}, 'Store')),
      store.mode === 'demo' && h('p', { class: 'notice' }, icon('info', 'icon icon-xs'), ' Test mode — purchases are free until card payments are connected.'),
      summary,
      h('div', { class: 'store-grid' }, plusCard, h('div', { class: 'panel' }, h('h2', {}, 'Coins'), h('p', { class: 'muted small' }, 'Spend coins on Super Likes, Boosts and energy refills.'), packGrid)),
      h('div', { class: 'panel' }, h('h2', {}, 'Use your coins'), spendRows),
      h('p', { class: 'muted small center' }, 'Prices include VAT where it applies. Coins have no cash value. ', h('a', { href: '/terms', target: '_blank', rel: 'noopener' }, 'Terms'), ' apply.'),
    ),
  );
}

function tile(iconName, label, value) {
  return h('div', { class: 'tile' }, h('span', { class: `tile-icon ${iconName}` }, icon(iconName)), h('span', { class: 'tile-label' }, label), h('strong', { class: 'tile-value' }, value));
}

// ===========================================================================
// Views: settings
// ===========================================================================

/** Shrinks a photo to at most 1080px on its longest side and re-encodes it as JPEG. */
async function prepareImage(file) {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image file.');
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Couldn’t read that image. Try a JPEG or PNG.');
  }
  const scale = Math.min(1, 1080 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const hgt = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = hgt;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, hgt);
  g.drawImage(bitmap, 0, 0, w, hgt);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
  if (!blob) throw new Error('Couldn’t process that image.');
  return blob;
}

const SETTINGS_SECTIONS = [
  ['profile', 'Profile', 'user'],
  ['privacy', 'Privacy & data', 'shield'],
  ['account', 'Account', 'gear'],
  ['policies', 'Policies', 'doc'],
];

async function viewSettings(ctx, section) {
  if (!SETTINGS_SECTIONS.some(([id]) => id === section)) return go('/settings/profile');
  const { user } = await api('GET', '/api/me');
  if (!ctx.alive()) return;
  state.me = user;
  updateWalletPills();

  const side = h(
    'nav',
    { class: 'settings-nav', 'aria-label': 'Settings' },
    SETTINGS_SECTIONS.map(([id, label, i]) => h('a', { href: `#/settings/${id}`, class: id === section ? 'active' : '', 'aria-current': id === section ? 'page' : null }, icon(i), h('span', {}, label))),
  );
  const content = { profile: settingsProfile, privacy: settingsPrivacy, account: settingsAccount, policies: settingsPolicies }[section](ctx);
  ctx.mount(h('section', { class: 'settings' }, h('div', { class: 'settings-side' }, h('h1', {}, 'Settings'), side), h('div', { class: 'settings-main' }, content)));
}

function settingsProfile(ctx) {
  const photoSlot = h('div', { class: 'photo-slot' });
  const removeBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, icon('trash'), 'Remove');
  const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/*', 'aria-label': 'Upload a photo' });
  const uploadLabel = h('span');
  const uploadBtn = h('label', { class: 'btn btn-primary file-btn' }, icon('camera'), uploadLabel, fileInput);
  const strength = h('div', { class: 'strength' });

  const renderStrength = () => {
    const me = state.me;
    const checks = [
      ['Add a photo', Boolean(me.photo_url), 40],
      ['Write a bio of 40+ characters', (me.bio || '').length >= 40, 30],
      ['Add your city', Boolean(me.city), 15],
      ['Name and birthday', true, 15],
    ];
    const score = checks.reduce((s, [, ok, pts]) => s + (ok ? pts : 0), 0);
    const bar = h('div', { class: 'strength-bar' }, h('span'));
    bar.firstChild.style.width = `${score}%`;
    strength.replaceChildren(
      h('div', { class: 'strength-head' }, h('strong', {}, 'Profile strength'), h('span', {}, `${score}%`)),
      bar,
      h('ul', { class: 'strength-list' }, checks.map(([label, ok]) => h('li', { class: ok ? 'done' : '' }, icon(ok ? 'check' : 'plus', 'icon icon-xs'), label))),
    );
  };

  const renderPhoto = () => {
    photoSlot.replaceChildren(avatar(state.me, 112));
    removeBtn.hidden = !state.me.photo_url;
    uploadLabel.textContent = state.me.photo_url ? 'Change photo' : 'Add photo';
    renderStrength();
    renderTopRight();
  };
  renderPhoto();

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    uploadLabel.textContent = 'Uploading…';
    fileInput.disabled = true;
    try {
      const blob = await prepareImage(file);
      const { photo_url } = await api('PUT', '/api/me/photo', blob);
      state.me = { ...state.me, photo_url };
      toast('Photo updated.', 'ok');
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
    } finally {
      fileInput.disabled = false;
      if (ctx.alive()) renderPhoto();
    }
  });

  removeBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Remove your photo?', confirmText: 'Remove', danger: true });
    if (!ok) return;
    try {
      await api('DELETE', '/api/me/photo');
      state.me = { ...state.me, photo_url: null };
      if (ctx.alive()) renderPhoto();
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
    }
  });

  const form = h('form', {}, profileFields(state.me), h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save changes'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(form, null);
    const profile = readProfile(form);
    const problem = checkProfile(profile);
    if (problem) return formError(form, problem);
    await withBusy(form.querySelector('[type=submit]'), async () => {
      try {
        const { user } = await api('PATCH', '/api/me', profile);
        state.me = user;
        renderPhoto();
        toast('Profile saved.', 'ok');
      } catch (err) {
        if (err.status !== 401) formError(form, err.message);
      }
    });
  });

  return [
    h(
      'div',
      { class: 'panel photo-panel' },
      photoSlot,
      h('div', { class: 'photo-text' }, h('h2', {}, 'Profile photo'), h('p', { class: 'muted small' }, 'A clear photo of your face gets you far more matches.'), h('div', { class: 'btn-row' }, uploadBtn, removeBtn)),
    ),
    h('div', { class: 'panel' }, strength),
    h('div', { class: 'panel' }, h('h2', {}, 'About you'), form),
  ];
}

function settingsPrivacy() {
  const save = async (key, value, input) => {
    try {
      const { user } = await api('PATCH', '/api/me/privacy', { [key]: value });
      state.me = user;
      toast(key === 'consent_analytics' && !value ? 'Analytics off — what we collected has been deleted.' : 'Saved.', 'ok');
    } catch (err) {
      input.checked = !value;
      if (err.status !== 401) toast(err.message, 'error');
    }
  };
  const row = (title, text, key) =>
    h(
      'div',
      { class: 'list-row' },
      h('div', { class: 'row-text' }, h('strong', {}, title), h('span', {}, text)),
      switchControl({ checked: state.me[key], label: title, onChange: (v, input) => save(key, v, input) }),
    );

  return [
    h(
      'div',
      { class: 'panel' },
      h('h2', {}, 'Your choices'),
      h('p', { class: 'muted small' }, 'Both are off unless you switch them on. You can change your mind at any time.'),
      h(
        'div',
        { class: 'list-rows' },
        row('Personalised ads', 'Use my age and city to choose which ads I see. Never my gender, who I’m looking for, or my messages.', 'consent_ads'),
        row('Help improve Spark', 'Count which features I use (never what I write). Turning this off deletes what was collected.', 'consent_analytics'),
      ),
    ),
    h(
      'div',
      { class: 'panel' },
      h('h2', {}, 'Your data'),
      h('p', { class: 'muted small' }, 'Download a copy of everything Spark holds about you — your profile, likes, matches, messages and purchases.'),
      h('div', { class: 'btn-row' }, h('a', { class: 'btn btn-ghost', href: '/api/me/export', download: 'spark-my-data.json' }, icon('download'), 'Download my data'), h('a', { class: 'btn btn-ghost', href: '#/removal' }, icon('trash'), 'Request removals')),
    ),
    h(
      'div',
      { class: 'panel' },
      h('h2', {}, 'What we never do'),
      h('ul', { class: 'check-list' }, ['Sell your personal data', 'Give advertisers your name, photo, profile or messages', 'Use tracking cookies'].map((t) => h('li', {}, icon('x', 'icon icon-xs'), t))),
      h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'Read the full Privacy Policy'),
    ),
  ];
}

function settingsAccount(ctx) {
  const w = state.me.wallet;
  const passwordForm = h(
    'form',
    {},
    h('label', { class: 'field' }, h('span', {}, 'Current password'), h('input', { class: 'input', name: 'current', type: 'password', required: true, autocomplete: 'current-password' })),
    h('label', { class: 'field' }, h('span', {}, 'New password (8+ characters)'), h('input', { class: 'input', name: 'next', type: 'password', required: true, minlength: 8, maxlength: 200, autocomplete: 'new-password' })),
    h('button', { class: 'btn btn-ghost', type: 'submit' }, 'Change password'),
  );
  passwordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(passwordForm, null);
    const fd = new FormData(passwordForm);
    await withBusy(passwordForm.querySelector('[type=submit]'), async () => {
      try {
        await api('PUT', '/api/me/password', { current_password: fd.get('current'), new_password: fd.get('next') });
        passwordForm.reset();
        toast('Password changed. Other devices have been logged out.', 'ok');
      } catch (err) {
        if (err.status !== 401) formError(passwordForm, err.message);
      }
    });
  });

  const deleteBtn = h('button', { class: 'btn btn-danger', type: 'button' }, icon('trash'), 'Delete account');
  deleteBtn.addEventListener('click', async () => {
    const password = await promptDialog({
      title: 'Delete your account?',
      message: 'This permanently deletes your profile, photo, matches, messages and any coins or Plus time. Enter your password to confirm.',
      label: 'Password',
      type: 'password',
      confirmText: 'Delete forever',
      danger: true,
    });
    if (password === null || !ctx.alive()) return;
    try {
      await api('DELETE', '/api/me', { password });
      state.me = null;
      toast('Your account has been deleted.');
      go('/login');
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
    }
  });

  return [
    h(
      'div',
      { class: 'panel' },
      h('h2', {}, 'Account'),
      h(
        'div',
        { class: 'list-rows' },
        h('div', { class: 'list-row' }, h('div', { class: 'row-text' }, h('strong', {}, 'Email'), h('span', {}, state.me.email))),
        h(
          'div',
          { class: 'list-row' },
          h('div', { class: 'row-text' }, h('strong', {}, 'Plan'), h('span', {}, w.unlimited ? `Spark Plus until ${fmtDate(w.plus_until)}` : 'Free')),
          h('a', { class: 'btn btn-ghost btn-sm', href: '#/store' }, w.unlimited ? 'Extend' : 'Upgrade'),
        ),
        h('div', { class: 'list-row' }, h('div', { class: 'row-text' }, h('strong', {}, 'Coins'), h('span', {}, w.coins.toLocaleString())), h('a', { class: 'btn btn-ghost btn-sm', href: '#/store' }, 'Get more')),
      ),
    ),
    h('div', { class: 'panel' }, h('h2', {}, 'Password'), passwordForm),
    h('div', { class: 'panel danger-zone' }, h('h2', {}, 'Sign out or leave'), h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-ghost', type: 'button', onclick: logout }, icon('logout'), 'Log out'), deleteBtn)),
  ];
}

function settingsPolicies() {
  const row = (iconName, title, text, attrs) =>
    h('a', { class: 'list-row link-row', ...attrs }, h('span', { class: 'row-icon' }, icon(iconName)), h('div', { class: 'row-text' }, h('strong', {}, title), h('span', {}, text)), icon(attrs.target ? 'external' : 'chevronRight', 'icon icon-xs muted-icon'));
  return [
    h(
      'div',
      { class: 'panel' },
      h('h2', {}, 'Policies'),
      h(
        'div',
        { class: 'list-rows' },
        row('doc', 'Terms of Service', 'The rules for using Spark, coins and Spark Plus', { href: '/terms', target: '_blank', rel: 'noopener' }),
        row('shield', 'Privacy Policy', 'What we collect, why, and your rights', { href: '/privacy', target: '_blank', rel: 'noopener' }),
        row('trash', 'Request removals', 'Ask us to remove your data, a photo or a profile', { href: '#/removal' }),
      ),
    ),
  ];
}

// ===========================================================================
// Views: removal request form (works without an account)
// ===========================================================================

async function viewRemoval(ctx) {
  const { kinds } = await api('GET', '/api/removal-requests/kinds');
  if (!ctx.alive()) return;

  const details = h('textarea', { class: 'input', name: 'details', required: true, minlength: 10, maxlength: 2000, placeholder: 'What should we remove, and where is it? For example the profile name, or what the photo shows.' });
  const counter = h('span', { class: 'counter' }, '0/2000');
  details.addEventListener('input', () => (counter.textContent = `${details.value.length}/2000`));
  const confirm = h('input', { type: 'checkbox', name: 'confirm', required: true });

  const form = h(
    'form',
    {},
    h('div', { class: 'field-row' },
      h('label', { class: 'field' }, h('span', {}, 'Your name'), h('input', { class: 'input', name: 'name', required: true, maxlength: 100, autocomplete: 'name', value: state.me?.name || '' })),
      h('label', { class: 'field' }, h('span', {}, 'Email we can reply to'), h('input', { class: 'input', name: 'email', type: 'email', required: true, maxlength: 254, autocomplete: 'email', value: state.me?.email || '' })),
    ),
    h('label', { class: 'field' }, h('span', {}, 'What do you want removed?'), select('kind', [['', 'Choose…', { disabled: true }], ...kinds.map((k) => [k.id, k.label])], '', { required: true })),
    h('label', { class: 'field' }, h('span', {}, 'Details ', counter), details),
    h('label', { class: 'consent' }, confirm, h('span', {}, 'The information in this request is accurate, and I’m the person it’s about (or allowed to act for them).')),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Send request'),
  );

  const panel = h('div', { class: 'panel' }, form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(form, null);
    const fd = new FormData(form);
    await withBusy(form.querySelector('[type=submit]'), async () => {
      try {
        const res = await api('POST', '/api/removal-requests', {
          name: fd.get('name'),
          email: fd.get('email'),
          kind: fd.get('kind'),
          details: fd.get('details'),
          confirm: confirm.checked,
        });
        panel.replaceChildren(
          emptyState({
            iconName: 'check',
            title: 'Request received',
            text: `Your reference is #${res.id}. We’ll reply to ${fd.get('email')} within one month.`,
            action: h('a', { class: 'btn btn-ghost', href: state.me ? '#/settings/policies' : '#/login' }, 'Done'),
          }),
        );
      } catch (err) {
        formError(form, err.message);
      }
    });
  });

  ctx.mount(
    h(
      'section',
      { class: 'page' },
      h('div', { class: 'breadcrumbs' }, state.me && h('a', { href: '#/settings/policies' }, 'Settings'), state.me && icon('chevronRight', 'icon icon-xs'), state.me ? h('a', { href: '#/settings/policies' }, 'Policies') : h('a', { href: '#/login' }, 'Spark'), icon('chevronRight', 'icon icon-xs'), h('a', { href: '/privacy', target: '_blank', rel: 'noopener' }, 'Privacy Policy'), icon('chevronRight', 'icon icon-xs'), h('span', {}, 'Request removals')),
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Request removals'), h('p', { class: 'muted' }, 'Ask us to remove your data, a photo or a profile that shows you, or other information. You don’t need an account.'))),
      state.me && h('p', { class: 'notice' }, icon('info', 'icon icon-xs'), ' Want everything gone right now? You can delete your account yourself in ', h('a', { href: '#/settings/account' }, 'Settings → Account'), '.'),
      panel,
      legalFooter(),
    ),
  );
}

// ===========================================================================
// Views: admin dashboard
// ===========================================================================

const ADMIN_TABS = [
  ['overview', 'Overview', 'chart'],
  ['safety', 'Safety', 'shield'],
  ['reports', 'Reports', 'flag'],
  ['removals', 'Removals', 'inbox'],
  ['ads', 'Ads', 'megaphone'],
  ['screening', 'Screening list', 'doc'],
];

const FLAG_LABEL = {
  ban_evasion_identity: 'Same name & birthday as a banned account',
  ban_evasion_photo: 'Same photo as a banned account',
  watchlist: 'Screening list match',
};

async function viewAdmin(ctx, tab) {
  if (!ADMIN_TABS.some(([id]) => id === tab)) return go('/admin/overview');
  const stats = await api('GET', '/api/admin/stats');
  if (!ctx.alive()) return;
  const counts = { safety: stats.queues.flags, reports: stats.queues.reports, removals: stats.queues.removals };
  const tabs = h(
    'nav',
    { class: 'admin-tabs', 'aria-label': 'Admin sections' },
    ADMIN_TABS.map(([id, label, i]) => h('a', { href: `#/admin/${id}`, class: id === tab ? 'active' : '', 'aria-current': id === tab ? 'page' : null }, icon(i), h('span', {}, label), counts[id] ? badge(String(counts[id])) : null)),
  );
  const body = await { overview: adminOverview, safety: adminSafety, reports: adminReports, removals: adminRemovals, ads: adminAds, screening: adminScreening }[tab](ctx, stats);
  if (!ctx.alive()) return;
  ctx.mount(h('section', { class: 'page page-admin' }, h('div', { class: 'page-head' }, h('h1', {}, 'Admin')), tabs, body));
}

function adminOverview(ctx, s) {
  const pct = (n) => (s.users.total ? `${Math.round((n / s.users.total) * 100)}%` : '0%');
  return [
    s.revenue.demo_pence > 0 && h('p', { class: 'notice' }, icon('info', 'icon icon-xs'), ` ${money(s.revenue.demo_pence)} of test-mode purchases aren’t counted as revenue.`),
    h('h2', { class: 'section-title' }, 'Money'),
    h('div', { class: 'tiles' }, tile('coin', 'Revenue (30 days)', money(s.revenue.last_30d_pence)), tile('chart', 'Revenue (all time)', money(s.revenue.total_pence)), tile('crown', 'Plus members', String(s.users.plus_active))),
    h('h2', { class: 'section-title' }, 'People'),
    h('div', { class: 'tiles' }, tile('user', 'Members', s.users.total.toLocaleString()), tile('plus', 'New (7 days)', String(s.users.new_7d)), tile('bolt', 'Active (24h)', String(s.users.active_24h)), tile('ban', 'Banned', String(s.users.banned))),
    h('h2', { class: 'section-title' }, 'Activity (7 days)'),
    h('div', { class: 'tiles' }, tile('heart', 'Likes', String(s.activity_7d.likes)), tile('star', 'Super Likes', String(s.activity_7d.super_likes)), tile('spark', 'Matches', String(s.activity_7d.matches)), tile('chat', 'Messages', String(s.activity_7d.messages))),
    h('h2', { class: 'section-title' }, 'Consent'),
    h('div', { class: 'tiles' }, tile('megaphone', 'Personalised ads on', pct(s.users.consent_ads)), tile('chart', 'Analytics on', pct(s.users.consent_analytics))),
    s.revenue.by_product.length > 0 &&
      h('div', { class: 'panel' }, h('h2', {}, 'Sales by product'), table(['Product', 'Sales', 'Amount'], s.revenue.by_product.map((r) => [r.product, String(r.sales), money(r.pence)]))),
    s.analytics_7d.length > 0 &&
      h('div', { class: 'panel' }, h('h2', {}, 'Feature use (people who opted in, 7 days)'), table(['Event', 'Count'], s.analytics_7d.map((r) => [r.name, String(r.count)]))),
  ];
}

function table(headers, rows) {
  return h(
    'div',
    { class: 'table-wrap' },
    h('table', { class: 'table' }, h('thead', {}, h('tr', {}, headers.map((x) => h('th', {}, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))),
  );
}

async function banUser(user) {
  const reason = await promptDialog({
    title: `Ban ${user.name}?`,
    message: 'They’ll be logged out, removed from everyone’s matches and stopped from signing up again with the same email. Write down why.',
    label: 'Reason',
    multiline: true,
    minlength: 3,
    maxlength: 500,
    confirmText: 'Ban account',
    danger: true,
  });
  if (reason === null) return false;
  try {
    await api('POST', `/api/admin/users/${user.id}/ban`, { reason });
    toast(`${user.name} has been banned.`, 'ok');
    return true;
  } catch (err) {
    if (err.status !== 401) toast(err.message, 'error');
    return false;
  }
}

async function investigate(userId) {
  let data;
  try {
    data = await api('GET', `/api/admin/users/${userId}`);
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  const u = data.user;
  const swipeRows = (list) =>
    list.length
      ? table(['Person', 'Action', 'When'], list.map((s) => [`${s.user.name} (#${s.user.id})`, s.super ? 'Super Like' : s.liked ? 'Like' : 'Pass', fmtTime(s.created_at)]))
      : h('p', { class: 'muted small' }, 'None');
  const choice = await openDialog(
    (close) => [
      h(
        'div',
        { class: 'investigate-head' },
        avatar(u, 84),
        h(
          'div',
          {},
          h('h2', {}, `${u.name}, ${u.age}`, u.banned_at && badge('Banned', 'badge-danger'), u.is_plus && badge('Plus', 'badge-gold')),
          h('p', { class: 'muted small' }, `#${u.id} · ${u.email} · born ${u.birthdate} · ${GENDER_LABEL[u.gender]} · ${u.city || 'no city'}`),
          h('p', { class: 'muted small' }, `Joined ${fmtDate(u.created_at)}${u.last_active_at ? ` · last active ${fmtTime(u.last_active_at)}` : ''} · ${plural(data.matches, 'match', 'matches')} · made ${plural(data.reports_made, 'report')}`),
        ),
      ),
      u.bio && h('p', { class: 'bio' }, u.bio),
      h('h3', {}, `Safety flags (${data.flags.length})`),
      data.flags.length ? h('ul', { class: 'plain-list' }, data.flags.map((f) => h('li', {}, badge(f.status), ` ${FLAG_LABEL[f.kind] || f.kind}: ${f.details}`))) : h('p', { class: 'muted small' }, 'None'),
      h('h3', {}, `Reports against them (${data.reports_against.length})`),
      data.reports_against.length ? h('ul', { class: 'plain-list' }, data.reports_against.map((r) => h('li', {}, `“${r.reason}” — ${r.reporter_name} (#${r.reporter_id}), ${fmtDate(r.created_at)}${r.resolved ? ' · resolved' : ''}`))) : h('p', { class: 'muted small' }, 'None'),
      h('h3', {}, `Who they swiped on (${data.swipes_made.length})`),
      swipeRows(data.swipes_made),
      h('h3', {}, `Who swiped on them (${data.swipes_received.length})`),
      swipeRows(data.swipes_received),
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(null) }, 'Close'),
        !u.banned_at && h('button', { type: 'button', class: 'btn btn-danger', onclick: () => close('ban') }, icon('ban'), 'Ban'),
      ),
    ],
    'dialog-wide',
  );
  if (choice === 'ban') return banUser(u);
  return false;
}

async function adminSafety(ctx) {
  const status = new URLSearchParams(location.hash.split('?')[1] || '').get('status') || 'open';
  const { flags } = await api('GET', `/api/admin/flags?status=${status === 'cleared' || status === 'actioned' ? status : 'open'}`);
  const filter = select('status', [['open', 'Needs review'], ['cleared', 'Cleared (false match)'], ['actioned', 'Actioned']], status);
  filter.addEventListener('change', () => go(`/admin/safety?status=${filter.value}`));

  const cards = flags.map((f) =>
    h(
      'div',
      { class: 'review-card' },
      avatar(f.user, 64),
      h(
        'div',
        { class: 'review-text' },
        h('strong', {}, `${f.user.name}, ${f.user.age}`, ' ', badge(FLAG_LABEL[f.kind] || f.kind, f.kind === 'watchlist' ? 'badge-danger' : 'badge-warn')),
        h('span', { class: 'muted small' }, `Born ${f.user.birthdate} · ${f.user.city || 'no city'} · flagged ${fmtDate(f.created_at)}`),
        h('span', { class: 'small' }, f.details),
      ),
      h(
        'div',
        { class: 'review-actions' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => (await investigate(f.user.id)) && router() }, icon('eye', 'icon icon-xs'), 'Investigate'),
        f.status === 'open' &&
          h(
            'button',
            {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              onclick: async () => {
                try {
                  await api('POST', `/api/admin/flags/${f.id}/clear`);
                  toast('Marked as a false match.', 'ok');
                  router();
                } catch (err) {
                  toast(err.message, 'error');
                }
              },
            },
            icon('check', 'icon icon-xs'),
            'Not them',
          ),
        f.status === 'open' && h('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: async () => (await banUser(f.user)) && router() }, icon('ban', 'icon icon-xs'), 'Ban'),
      ),
    ),
  );

  return [
    h('div', { class: 'toolbar' }, h('p', { class: 'muted small' }, 'Matches are leads, not proof — many people share a name and birthday. Check carefully before banning.'), h('label', { class: 'inline-field' }, h('span', {}, 'Show'), filter)),
    cards.length ? h('div', { class: 'review-list' }, cards) : h('div', { class: 'panel' }, emptyState({ iconName: 'shield', title: 'Nothing here', text: status === 'open' ? 'No accounts need review right now.' : 'No flags with this status.' })),
  ];
}

async function adminReports() {
  const { reports } = await api('GET', '/api/admin/reports');
  if (!reports.length) return h('div', { class: 'panel' }, emptyState({ iconName: 'flag', title: 'No open reports', text: 'Reports from members will show up here.' }));
  return h(
    'div',
    { class: 'review-list' },
    reports.map((r) =>
      h(
        'div',
        { class: 'review-card' },
        h(
          'div',
          { class: 'review-text' },
          h('strong', {}, `${r.reported_name} (#${r.reported_id})`, ' ', r.total_reports > 1 && badge(`${r.total_reports} reports`, 'badge-danger')),
          h('span', { class: 'small' }, `“${r.reason}”`),
          h('span', { class: 'muted small' }, `Reported by ${r.reporter_name} (#${r.reporter_id}) · ${fmtDate(r.created_at)}`),
        ),
        h(
          'div',
          { class: 'review-actions' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: async () => (await investigate(r.reported_id)) && router() }, icon('eye', 'icon icon-xs'), 'Investigate'),
          h(
            'button',
            {
              class: 'btn btn-ghost btn-sm',
              type: 'button',
              onclick: async () => {
                try {
                  await api('POST', `/api/admin/reports/${r.id}/resolve`);
                  toast('Report resolved.', 'ok');
                  router();
                } catch (err) {
                  toast(err.message, 'error');
                }
              },
            },
            icon('check', 'icon icon-xs'),
            'Resolve',
          ),
          h('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: async () => (await banUser({ id: r.reported_id, name: r.reported_name })) && router() }, icon('ban', 'icon icon-xs'), 'Ban'),
        ),
      ),
    ),
  );
}

async function adminRemovals() {
  const status = new URLSearchParams(location.hash.split('?')[1] || '').get('status') === 'done' ? 'done' : 'open';
  const { removals } = await api('GET', `/api/admin/removals?status=${status}`);
  const filter = select('status', [['open', 'To do'], ['done', 'Done']], status);
  filter.addEventListener('change', () => go(`/admin/removals?status=${filter.value}`));
  return [
    h('div', { class: 'toolbar' }, h('p', { class: 'muted small' }, 'Reply within one month. Delete accounts from the investigation view or ask the person to use Settings → Account.'), h('label', { class: 'inline-field' }, h('span', {}, 'Show'), filter)),
    removals.length
      ? h(
          'div',
          { class: 'review-list' },
          removals.map((r) =>
            h(
              'div',
              { class: 'review-card' },
              h(
                'div',
                { class: 'review-text' },
                h('strong', {}, `#${r.id} · ${r.kind_label}`),
                h('span', { class: 'small' }, r.details),
                h('span', { class: 'muted small' }, `${r.name} · `, h('a', { href: `mailto:${encodeURIComponent(r.email).replace(/%40/g, '@')}` }, r.email), ` · ${r.user_id ? `account #${r.user_id}` : 'no account'} · ${fmtDate(r.created_at)}`),
              ),
              h(
                'div',
                { class: 'review-actions' },
                r.user_id && h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => investigate(r.user_id) }, icon('eye', 'icon icon-xs'), 'Account'),
                r.status === 'open' &&
                  h(
                    'button',
                    {
                      class: 'btn btn-primary btn-sm',
                      type: 'button',
                      onclick: async () => {
                        try {
                          await api('POST', `/api/admin/removals/${r.id}/done`);
                          toast('Marked as done.', 'ok');
                          router();
                        } catch (err) {
                          toast(err.message, 'error');
                        }
                      },
                    },
                    icon('check', 'icon icon-xs'),
                    'Mark done',
                  ),
              ),
            ),
          ),
        )
      : h('div', { class: 'panel' }, emptyState({ iconName: 'inbox', title: 'All clear', text: 'No removal requests here.' })),
  ];
}

async function adminAds() {
  const { ads } = await api('GET', '/api/admin/ads');
  const targeting = (a) => {
    const parts = [];
    if (a.target_min_age || a.target_max_age) parts.push(`ages ${a.target_min_age || 18}–${a.target_max_age || 120}`);
    if (a.target_city) parts.push(a.target_city);
    return parts.length ? parts.join(', ') : 'Everyone';
  };

  const rows = ads.map((a) =>
    h(
      'tr',
      {},
      h('td', {}, h('strong', {}, a.advertiser), h('br'), h('span', { class: 'muted small' }, a.title)),
      h('td', {}, targeting(a)),
      h('td', {}, a.impressions.toLocaleString()),
      h('td', {}, a.clicks.toLocaleString()),
      h('td', {}, `${a.ctr}%`),
      h(
        'td',
        {},
        switchControl({
          checked: a.active,
          label: `Show ${a.title}`,
          onChange: async (v, input) => {
            try {
              await api('PATCH', `/api/admin/ads/${a.id}`, { active: v });
              toast(v ? 'Ad switched on.' : 'Ad paused.', 'ok');
            } catch (err) {
              input.checked = !v;
              toast(err.message, 'error');
            }
          },
        }),
      ),
    ),
  );

  async function newAd() {
    const created = await openDialog((close) => {
      const form = h(
        'form',
        {},
        h('h2', {}, 'New ad'),
        h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', {}, 'Advertiser'), h('input', { class: 'input', name: 'advertiser', required: true, maxlength: 80 })), h('label', { class: 'field' }, h('span', {}, 'Button text'), h('input', { class: 'input', name: 'cta', required: true, maxlength: 30, value: 'Learn more' }))),
        h('label', { class: 'field' }, h('span', {}, 'Headline'), h('input', { class: 'input', name: 'title', required: true, maxlength: 80 })),
        h('label', { class: 'field' }, h('span', {}, 'Text'), h('input', { class: 'input', name: 'body', maxlength: 200 })),
        h('label', { class: 'field' }, h('span', {}, 'Link'), h('input', { class: 'input', name: 'url', type: 'url', required: true, placeholder: 'https://' })),
        h('p', { class: 'muted small' }, 'Targeting (optional). Targeted ads only reach people who switched on personalised ads.'),
        h('div', { class: 'field-row three' }, h('label', { class: 'field' }, h('span', {}, 'Min age'), h('input', { class: 'input', name: 'target_min_age', type: 'number', min: 18, max: 120 })), h('label', { class: 'field' }, h('span', {}, 'Max age'), h('input', { class: 'input', name: 'target_max_age', type: 'number', min: 18, max: 120 })), h('label', { class: 'field' }, h('span', {}, 'City'), h('input', { class: 'input', name: 'target_city', maxlength: 80 }))),
        h('div', { class: 'dialog-actions' }, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(null) }, 'Cancel'), h('button', { type: 'submit', class: 'btn btn-primary' }, 'Create ad')),
      );
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        formError(form, null);
        const fd = new FormData(form);
        const num = (k) => (fd.get(k) ? Number(fd.get(k)) : null);
        try {
          const { ad } = await api('POST', '/api/admin/ads', {
            advertiser: fd.get('advertiser'),
            title: fd.get('title'),
            body: fd.get('body'),
            cta: fd.get('cta'),
            url: fd.get('url'),
            target_min_age: num('target_min_age'),
            target_max_age: num('target_max_age'),
            target_city: fd.get('target_city') || null,
            active: true,
          });
          close(ad);
        } catch (err) {
          formError(form, err.message);
        }
      });
      return form;
    });
    if (created) {
      toast('Ad created.', 'ok');
      router();
    }
  }

  return [
    h(
      'div',
      { class: 'toolbar' },
      h('p', { class: 'muted small' }, 'Advertisers get totals only — never who saw or tapped an ad.'),
      h('div', { class: 'btn-row' }, h('a', { class: 'btn btn-ghost btn-sm', href: '/api/admin/ads/report.csv', download: 'spark-ad-report.csv' }, icon('download', 'icon icon-xs'), 'Advertiser report (CSV)'), h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: newAd }, icon('plus', 'icon icon-xs'), 'New ad')),
    ),
    ads.length
      ? h('div', { class: 'panel flush' }, h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['Ad', 'Targeting', 'Views', 'Taps', 'Tap rate', 'On'].map((x) => h('th', {}, x)))), h('tbody', {}, rows))))
      : h('div', { class: 'panel' }, emptyState({ iconName: 'megaphone', title: 'No ads yet', text: 'Create your first campaign.' })),
  ];
}

async function adminScreening() {
  const summary = await api('GET', '/api/admin/watchlist');
  const source = h('input', { class: 'input', name: 'source', required: true, minlength: 2, maxlength: 100, placeholder: 'e.g. Name of your licensed screening provider' });
  const csv = h('textarea', { class: 'input mono', name: 'csv', required: true, rows: 8, placeholder: 'full_name,birthdate\nJane Example,1980-05-17' });
  const file = h('input', { type: 'file', accept: '.csv,text/csv,text/plain', 'aria-label': 'Load a CSV file' });
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    if (!f) return;
    if (f.size > 1_900_000) return toast('That file is too big — split it into parts under 1.9 MB.', 'error');
    csv.value = await f.text();
  });
  const result = h('div');
  const form = h(
    'form',
    {},
    h('label', { class: 'field' }, h('span', {}, 'Where this list came from'), source),
    h('label', { class: 'field' }, h('span', {}, 'List (CSV: full name, birthday as YYYY-MM-DD)'), csv),
    h('div', { class: 'btn-row' }, h('label', { class: 'btn btn-ghost file-btn' }, icon('doc'), 'Load a .csv file', file), h('button', { class: 'btn btn-primary', type: 'submit' }, 'Import and check everyone')),
    result,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(form, null);
    await withBusy(form.querySelector('[type=submit]'), async () => {
      try {
        const r = await api('POST', '/api/admin/watchlist', { source: source.value, csv: csv.value });
        result.replaceChildren(
          h('p', { class: 'notice ok' }, `Added ${plural(r.added, 'entry', 'entries')}. ${plural(r.new_flags, 'new account', 'new accounts')} flagged for review.`),
          r.error_count > 0 && h('p', { class: 'form-error' }, `${plural(r.error_count, 'line was', 'lines were')} skipped: `, r.errors.map((x) => `line ${x.line} (${x.reason})`).join('; ')),
        );
        csv.value = '';
      } catch (err) {
        formError(form, err.message);
      }
    });
  });

  const clearBtn = h('button', { class: 'btn btn-danger btn-sm', type: 'button' }, icon('trash', 'icon icon-xs'), 'Delete the whole list');
  clearBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({ title: 'Delete the screening list?', message: 'Existing flags stay for review. New sign-ups won’t be checked until you import a list again.', confirmText: 'Delete list', danger: true });
    if (!ok) return;
    try {
      await api('DELETE', '/api/admin/watchlist');
      toast('Screening list deleted.', 'ok');
      router();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  return [
    h(
      'div',
      { class: 'callout warn' },
      h('strong', {}, 'Use only data you’re legally allowed to use. '),
      'In the UK the sex-offender register isn’t public, so lists must come from a licensed screening provider. Matches use first name and birthday only, so they are flagged for a person to review — nobody is banned or labelled automatically.',
    ),
    h(
      'div',
      { class: 'panel' },
      h('h2', {}, 'Current list'),
      summary.total
        ? [table(['Source', 'Entries', 'Imported'], summary.sources.map((s) => [s.source, String(s.entries), fmtDate(s.imported_at)])), h('div', { class: 'btn-row' }, clearBtn)]
        : h('p', { class: 'muted small' }, 'No screening list loaded.'),
    ),
    h('div', { class: 'panel' }, h('h2', {}, 'Import a list'), form),
  ];
}

// ===========================================================================
// Start
// ===========================================================================

async function start() {
  try {
    const { user } = await api('GET', '/api/me');
    state.me = user;
  } catch {
    state.me = null;
  }
  window.addEventListener('hashchange', router);
  setInterval(updateWalletPills, 1000);
  router();
}

start();
