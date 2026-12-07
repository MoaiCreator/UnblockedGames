// Spark front end — plain JavaScript, no build step.
// All user-provided text is inserted with textContent (never innerHTML), so it can't inject HTML.

// ---------------------------------------------------------------------------
// Small DOM helpers
// ---------------------------------------------------------------------------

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
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

// Static, trusted icon markup only (no user data ever goes in here).
const ICONS = {
  heart:
    '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 20.7l-1.2-1.1C6 15.4 3 12.7 3 9.3 3 6.6 5.1 4.5 7.8 4.5c1.5 0 3 .7 4.2 1.9 1.2-1.2 2.7-1.9 4.2-1.9 2.7 0 4.8 2.1 4.8 4.8 0 3.4-3 6.1-7.8 10.3L12 20.7z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>',
  chat: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M5 5h14a2 2 0 012 2v8a2 2 0 01-2 2h-8l-5 4v-4H5a2 2 0 01-2-2V7a2 2 0 012-2z"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M15 5l-7 7 7 7"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M3.4 20.4l17.5-7.5a1 1 0 000-1.8L3.4 3.6a.9.9 0 00-1.3 1l1.6 6.1 9.3 1.3-9.3 1.3-1.6 6.1a.9.9 0 001.3 1z"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2a7 7 0 00-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6.5a2.5 2.5 0 010 5z"/></svg>',
  sliders:
    '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></g></svg>',
  spark:
    '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z"/></svg>',
};

function icon(name, className = 'icon') {
  const t = document.createElement('template');
  t.innerHTML = ICONS[name];
  const svg = t.content.firstElementChild;
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  return svg;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const initial = (name) => (Array.from(String(name).trim())[0] || '?').toUpperCase();

const GENDER_LABEL = { man: 'Man', woman: 'Woman', nonbinary: 'Non-binary' };
const INTEREST_LABEL = { man: 'Men', woman: 'Women', nonbinary: 'Non-binary people' };

function gradientFor(id) {
  const h1 = (Number(id) * 67) % 360;
  const h2 = (h1 + 38) % 360;
  return `linear-gradient(135deg, hsl(${h1} 82% 66%), hsl(${h2} 85% 56%))`;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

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

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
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
    throw new ApiError(res.status, capitalize(data?.error) || `Something went wrong (${res.status}).`);
  }
  return data;
}

// ---------------------------------------------------------------------------
// UI building blocks
// ---------------------------------------------------------------------------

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

function spinner() {
  return h('div', { class: 'spinner', role: 'status', 'aria-label': 'Loading' });
}

function emptyState({ iconName = 'spark', title, text, action }) {
  return h(
    'div',
    { class: 'empty' },
    h('div', { class: 'bubble-icon' }, icon(iconName)),
    h('h2', {}, title),
    text && h('p', {}, text),
    action,
  );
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
  const label = button.textContent;
  button.disabled = true;
  try {
    return await fn();
  } finally {
    button.disabled = false;
    if (button.textContent !== label) button.textContent = label;
  }
}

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

function confirmDialog({ title, message, confirmText = 'OK', danger = false }) {
  return openDialog((close) => [
    h('h2', {}, title),
    message && h('p', {}, message),
    h(
      'div',
      { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(false) }, 'Cancel'),
      h(
        'button',
        { type: 'button', class: `btn ${danger ? 'btn-danger' : 'btn-primary'}`, onclick: () => close(true) },
        confirmText,
      ),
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

function showProfileDialog(user) {
  return openDialog(
    (close) => [
      avatar(user, 120),
      h('h2', { class: 'center' }, `${user.name}, ${user.age}`),
      h('p', { class: 'center' }, [GENDER_LABEL[user.gender], user.city].filter(Boolean).join(' · ')),
      user.bio && h('p', { class: 'bio' }, user.bio),
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => close(null) }, 'Close'),
      ),
    ],
    'profile-dialog',
  );
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

const state = { me: null, filters: { min_age: '', max_age: '' } };
let renderToken = 0;
const leaveHandlers = [];

function onLeave(fn) {
  leaveHandlers.push(fn);
}

function runLeaveHandlers() {
  for (const fn of leaveHandlers.splice(0)) {
    try {
      fn();
    } catch (err) {
      console.error(err);
    }
  }
}

function go(path) {
  const target = `#${path}`;
  if (location.hash === target) router();
  else location.hash = target;
}

const ROUTES = {
  login: viewAuth,
  discover: viewDiscover,
  matches: viewMatches,
  chat: viewChat,
  profile: viewProfile,
};

function setNav(route) {
  const nav = $('#nav');
  nav.hidden = !state.me;
  const active = route === 'chat' ? 'matches' : route;
  for (const a of nav.querySelectorAll('a')) {
    const on = a.dataset.route === active;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

async function router() {
  runLeaveHandlers();
  // close any dialog left open by the previous screen
  for (const d of document.querySelectorAll('dialog[open]')) d.close();

  const token = ++renderToken;
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const route = parts[0] || 'discover';
  const param = parts[1];

  if (!ROUTES[route]) return go('/discover');
  if (!state.me && route !== 'login') return go('/login');
  if (state.me && route === 'login') return go('/discover');

  setNav(route);
  const main = $('#app');
  main.className = `main view-${route}`;
  main.replaceChildren(spinner());

  const ctx = {
    alive: () => token === renderToken,
    mount: (...nodes) => {
      if (token === renderToken) main.replaceChildren(...nodes);
    },
  };

  try {
    await ROUTES[route](ctx, param);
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

// ---------------------------------------------------------------------------
// Profile form fields (shared by sign-up and profile editing)
// ---------------------------------------------------------------------------

function profileFields(values = {}) {
  const bio = h('textarea', { class: 'input', name: 'bio', maxlength: 500, placeholder: 'A few lines about you…' });
  bio.value = values.bio || '';
  const counter = h('span', { class: 'counter' }, `${bio.value.length}/500`);
  bio.addEventListener('input', () => {
    counter.textContent = `${bio.value.length}/500`;
  });

  const interested = new Set(values.interested_in || []);

  return [
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'First name'),
      h('input', { class: 'input', name: 'name', required: true, maxlength: 50, autocomplete: 'given-name', value: values.name || '' }),
    ),
    h(
      'div',
      { class: 'field-row' },
      h(
        'label',
        { class: 'field' },
        h('span', {}, 'Birthday'),
        h('input', {
          class: 'input',
          name: 'birthdate',
          type: 'date',
          required: true,
          min: '1900-01-01',
          max: latestBirthdateForAge(18),
          autocomplete: 'bday',
          value: values.birthdate || '',
        }),
      ),
      h(
        'label',
        { class: 'field' },
        h('span', {}, 'I am a'),
        h(
          'select',
          { class: 'input', name: 'gender', required: true },
          h('option', { value: '', disabled: true, selected: !values.gender }, 'Choose…'),
          Object.entries(GENDER_LABEL).map(([value, label]) =>
            h('option', { value, selected: values.gender === value }, label),
          ),
        ),
      ),
    ),
    h(
      'fieldset',
      { class: 'field chips-field' },
      h('legend', { class: 'field-label' }, 'Show me'),
      h(
        'div',
        { class: 'chips' },
        Object.entries(INTEREST_LABEL).map(([value, label]) =>
          h(
            'label',
            { class: 'chip' },
            h('input', { type: 'checkbox', name: 'interested_in', value, checked: interested.has(value) }),
            h('span', {}, label),
          ),
        ),
      ),
    ),
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'City'),
      h('input', { class: 'input', name: 'city', maxlength: 80, autocomplete: 'address-level2', value: values.city || '' }),
    ),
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

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

function viewAuth(ctx) {
  const loginForm = h(
    'form',
    { novalidate: false },
    h('label', { class: 'field' }, h('span', {}, 'Email'), h('input', { class: 'input', name: 'email', type: 'email', required: true, autocomplete: 'email' })),
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Password'),
      h('input', { class: 'input', name: 'password', type: 'password', required: true, autocomplete: 'current-password' }),
    ),
    h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, 'Log in'),
  );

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
    h('p', { class: 'muted small' }, 'Spark is for adults only. By signing up you confirm you are 18 or older.'),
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
        });
        state.me = user;
        toast(`Welcome to Spark, ${user.name}! Add a photo to get more matches.`, 'ok');
        go('/profile');
      } catch (err) {
        formError(signupForm, err.message);
      }
    });
  });

  const tabLogin = h('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, 'Log in');
  const tabSignup = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, 'Sign up');
  const select = (signup) => {
    tabLogin.setAttribute('aria-selected', String(!signup));
    tabSignup.setAttribute('aria-selected', String(signup));
    loginForm.hidden = signup;
    signupForm.hidden = !signup;
  };
  tabLogin.addEventListener('click', () => select(false));
  tabSignup.addEventListener('click', () => select(true));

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
          ['Matches only when it’s mutual', 'Block and report in one tap', 'Your email is never shown to anyone'].map((t) =>
            h('li', {}, h('span', { class: 'dot' }), t),
          ),
        ),
      ),
      h('div', { class: 'panel' }, h('div', { class: 'tabs', role: 'tablist' }, tabLogin, tabSignup), loginForm, signupForm),
    ),
  );
}

async function viewDiscover(ctx) {
  const stage = h('div', { class: 'stage' });
  const passBtn = h('button', { class: 'action action-pass', type: 'button', 'aria-label': 'Pass' }, icon('x'));
  const likeBtn = h('button', { class: 'action action-like', type: 'button', 'aria-label': 'Like' }, icon('heart'));
  const actions = h('div', { class: 'actions' }, passBtn, likeBtn);
  const hint = h('p', { class: 'hint' }, 'Drag the card or tap the buttons', h('span', { class: 'hint-keys' }, ' · ← → keys work too'));
  const filterBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Filters', title: 'Filters' }, icon('sliders'));

  let queue = [];
  let topCard = null;
  let busy = false;

  const setBusy = (v) => {
    busy = v;
    passBtn.disabled = v;
    likeBtn.disabled = v;
  };

  async function load() {
    const params = new URLSearchParams();
    if (state.filters.min_age) params.set('min_age', state.filters.min_age);
    if (state.filters.max_age) params.set('max_age', state.filters.max_age);
    const { profiles } = await api('GET', `/api/discover?${params}`);
    if (!ctx.alive()) return;
    queue = profiles;
    render();
  }

  function render() {
    stage.replaceChildren();
    topCard = null;
    if (queue.length === 0) {
      actions.hidden = true;
      hint.hidden = true;
      stage.append(
        emptyState({
          title: "You're all caught up",
          text: 'No new people match your filters right now. Check back later, or widen your age range.',
          action: h('button', { class: 'btn btn-primary', type: 'button', onclick: openFilters }, 'Change filters'),
        }),
      );
      return;
    }
    actions.hidden = false;
    hint.hidden = false;
    if (queue[1]) stage.append(profileCard(queue[1], false));
    topCard = profileCard(queue[0], true);
    stage.append(topCard);
  }

  function profileCard(p, isTop) {
    const media = p.photo_url
      ? h('img', { class: 'card-photo', src: p.photo_url, alt: `Photo of ${p.name}`, draggable: 'false' })
      : h('div', { class: 'card-fallback', 'aria-hidden': 'true' }, initial(p.name));
    if (!p.photo_url) media.style.background = gradientFor(p.id);

    const likeStamp = h('div', { class: 'stamp stamp-like', 'aria-hidden': 'true' }, 'LIKE');
    const nopeStamp = h('div', { class: 'stamp stamp-nope', 'aria-hidden': 'true' }, 'NOPE');
    const card = h(
      'article',
      { class: `card ${isTop ? 'card-top' : 'card-next'}`, 'aria-label': `${p.name}, ${p.age}` },
      media,
      h('div', { class: 'card-shade' }),
      likeStamp,
      nopeStamp,
      h(
        'div',
        { class: 'card-info' },
        h('h2', {}, h('span', {}, p.name), h('span', { class: 'card-age' }, String(p.age))),
        p.city && h('p', { class: 'card-city' }, icon('pin'), p.city),
        p.bio && h('p', { class: 'card-bio' }, p.bio),
      ),
    );
    if (isTop) enableDrag(card, likeStamp, nopeStamp);
    return card;
  }

  function enableDrag(card, likeStamp, nopeStamp) {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dy = 0;
    let pointerId = null;
    let moved = false;

    const reset = () => {
      card.classList.remove('dragging');
      card.style.transform = '';
      likeStamp.style.opacity = '0';
      nopeStamp.style.opacity = '0';
    };

    card.addEventListener('pointerdown', (e) => {
      if (busy || pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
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
      likeStamp.style.opacity = String(Math.max(0, Math.min(1, dx / 100)));
      nopeStamp.style.opacity = String(Math.max(0, Math.min(1, -dx / 100)));
    });

    card.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      card.classList.remove('dragging');
      if (moved && Math.abs(dx) > 110) decide(dx > 0);
      else reset();
    });

    card.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== pointerId) return;
      pointerId = null;
      reset();
    });
  }

  function flyOut(card, liked) {
    const dir = liked ? 1 : -1;
    card.classList.remove('dragging');
    const stamp = card.querySelector(liked ? '.stamp-like' : '.stamp-nope');
    if (stamp) stamp.style.opacity = '1';
    card.style.transform = `translate(${dir * 130}%, -4%) rotate(${dir * 22}deg)`;
    card.style.opacity = '0';
  }

  async function decide(liked) {
    if (busy || !queue.length || !topCard) return;
    setBusy(true);
    const person = queue[0];
    const card = topCard;
    flyOut(card, liked);

    let match = null;
    try {
      const [res] = await Promise.all([api('POST', '/api/swipes', { target_id: person.id, liked }), sleep(280)]);
      match = res.match;
    } catch (err) {
      if (err.status !== 404 && err.status !== 409) {
        if (!ctx.alive()) return;
        // put the card back so they can try again
        card.style.opacity = '';
        card.style.transform = '';
        card.querySelectorAll('.stamp').forEach((s) => (s.style.opacity = '0'));
        setBusy(false);
        if (err.status !== 401) toast(err.message, 'error');
        return;
      }
    }
    if (!ctx.alive()) return;

    queue.shift();
    try {
      if (queue.length === 0) await load();
      else render();
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
      render();
    } finally {
      setBusy(false);
    }
    if (match && ctx.alive()) showMatch(match);
  }

  async function showMatch(match) {
    const choice = await openDialog(
      (close) => [
        h('h2', {}, "It's a match!"),
        avatar(match.user, 120),
        h('p', {}, `You and ${match.user.name} liked each other.`),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: () => close('chat') }, 'Send a message'),
          h('button', { type: 'button', class: 'btn btn-ghost btn-block', onclick: () => close(null) }, 'Keep swiping'),
        ),
      ],
      'match-dialog',
    );
    if (choice === 'chat' && ctx.alive()) go(`/chat/${match.id}`);
  }

  async function openFilters() {
    const min = h('input', { class: 'input', type: 'number', name: 'min', min: 18, max: 120, value: state.filters.min_age || 18 });
    const max = h('input', { class: 'input', type: 'number', name: 'max', min: 18, max: 120, value: state.filters.max_age || 120 });
    const result = await openDialog((close) => {
      const form = h(
        'form',
        {
          onsubmit: (e) => {
            e.preventDefault();
            if (Number(min.value) > Number(max.value)) {
              formError(form, 'Minimum age can’t be higher than maximum age.');
              return;
            }
            close({ min_age: min.value, max_age: max.value });
          },
        },
        h('h2', {}, 'Filters'),
        h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', {}, 'Min age'), min), h('label', { class: 'field' }, h('span', {}, 'Max age'), max)),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(null) }, 'Cancel'),
          h('button', { type: 'submit', class: 'btn btn-primary' }, 'Apply'),
        ),
      );
      return form;
    });
    if (!result || !ctx.alive()) return;
    state.filters = {
      min_age: result.min_age === '18' ? '' : result.min_age,
      max_age: result.max_age === '120' ? '' : result.max_age,
    };
    stage.replaceChildren(spinner());
    try {
      await load();
    } catch (err) {
      toast(err.message, 'error');
      render();
    }
  }

  passBtn.addEventListener('click', () => decide(false));
  likeBtn.addEventListener('click', () => decide(true));
  filterBtn.addEventListener('click', openFilters);

  const onKey = (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
    if (e.key === 'ArrowLeft') decide(false);
    else if (e.key === 'ArrowRight') decide(true);
  };
  document.addEventListener('keydown', onKey);
  onLeave(() => document.removeEventListener('keydown', onKey));

  await load();
  ctx.mount(
    h(
      'section',
      { class: 'discover' },
      h('div', { class: 'discover-head' }, h('h1', {}, 'Discover'), filterBtn),
      stage,
      actions,
      hint,
    ),
  );
}

async function viewMatches(ctx) {
  const { matches } = await api('GET', '/api/matches');
  if (!ctx.alive()) return;

  if (matches.length === 0) {
    ctx.mount(
      h(
        'section',
        { class: 'page' },
        h('h1', {}, 'Matches'),
        h(
          'div',
          { class: 'panel' },
          emptyState({
            iconName: 'heart',
            title: 'No matches yet',
            text: 'When someone you liked likes you back, they will show up here.',
            action: h('a', { class: 'btn btn-primary', href: '#/discover' }, 'Start discovering'),
          }),
        ),
      ),
    );
    return;
  }

  const fresh = matches.filter((m) => !m.last_message);
  const convos = matches.filter((m) => m.last_message);

  ctx.mount(
    h(
      'section',
      { class: 'page' },
      h('h1', {}, 'Matches'),
      fresh.length > 0 && [
        h('h2', { class: 'section-title' }, 'New matches'),
        h(
          'div',
          { class: 'new-matches' },
          fresh.map((m) => h('a', { class: 'new-match', href: `#/chat/${m.id}` }, avatar(m.user, 68), h('span', {}, m.user.name))),
        ),
      ],
      convos.length > 0 && [
        h('h2', { class: 'section-title' }, 'Messages'),
        h(
          'ul',
          { class: 'match-list' },
          convos.map((m) =>
            h(
              'li',
              {},
              h(
                'a',
                { class: 'match-row', href: `#/chat/${m.id}` },
                avatar(m.user, 56),
                h(
                  'div',
                  { class: 'match-text' },
                  h('div', { class: 'match-name' }, m.user.name),
                  h('div', { class: 'match-preview' }, `${m.last_message.mine ? 'You: ' : ''}${m.last_message.body}`),
                ),
                h('time', { class: 'match-time', datetime: m.last_message.created_at }, fmtShort(m.last_message.created_at)),
              ),
            ),
          ),
        ),
      ],
    ),
  );
}

async function viewChat(ctx, param) {
  const matchId = Number(param);
  if (!Number.isSafeInteger(matchId) || matchId <= 0) return go('/matches');

  let match;
  let messages;
  try {
    [{ match }, { messages }] = await Promise.all([
      api('GET', `/api/matches/${matchId}`),
      api('GET', `/api/matches/${matchId}/messages`),
    ]);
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

  const intro = h(
    'div',
    { class: 'chat-intro' },
    avatar(other, 96),
    h('strong', {}, `You matched with ${other.name}`),
    h('span', {}, 'Say hello and break the ice 👋'),
  );
  const list = h('div', { class: 'messages', role: 'log', 'aria-live': 'polite' }, intro);

  function bubble(m) {
    const el = h(
      'div',
      { class: `msg ${m.mine ? 'msg-mine' : 'msg-theirs'}` },
      h('div', { class: 'msg-body' }, m.body),
      h('time', { class: 'msg-time', datetime: m.created_at }, fmtTime(m.created_at)),
    );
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

  const input = h('textarea', {
    class: 'input',
    rows: 1,
    maxlength: 1000,
    placeholder: `Message ${other.name}…`,
    'aria-label': `Message ${other.name}`,
  });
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

  async function openMenu() {
    const choice = await openDialog((close) => [
      h('h2', {}, other.name),
      h(
        'div',
        { class: 'menu-list' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close('profile') }, 'View profile'),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close('unmatch') }, 'Unmatch'),
        h('button', { type: 'button', class: 'btn btn-danger', onclick: () => close('block') }, 'Block'),
        h('button', { type: 'button', class: 'btn btn-danger', onclick: () => close('report') }, 'Report'),
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => close(null) }, 'Cancel'),
      ),
    ]);
    if (!ctx.alive()) return;
    try {
      if (choice === 'profile') {
        await showProfileDialog(other);
      } else if (choice === 'unmatch') {
        const ok = await confirmDialog({
          title: `Unmatch ${other.name}?`,
          message: 'Your conversation will be deleted for both of you. This can’t be undone.',
          confirmText: 'Unmatch',
          danger: true,
        });
        if (!ok) return;
        await api('DELETE', `/api/matches/${matchId}`);
        toast(`You unmatched ${other.name}.`);
        go('/matches');
      } else if (choice === 'block') {
        const ok = await confirmDialog({
          title: `Block ${other.name}?`,
          message: 'You won’t see each other anywhere on Spark again, and this conversation will be deleted.',
          confirmText: 'Block',
          danger: true,
        });
        if (!ok) return;
        await api('POST', '/api/blocks', { user_id: other.id });
        toast(`${other.name} has been blocked.`);
        go('/matches');
      } else if (choice === 'report') {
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
        go('/matches');
      }
    } catch (err) {
      if (err.status === 404) go('/matches');
      else if (err.status !== 401) toast(err.message, 'error');
    }
  }

  const head = h(
    'div',
    { class: 'chat-head' },
    h('a', { class: 'icon-btn', href: '#/matches', 'aria-label': 'Back to matches' }, icon('back')),
    h(
      'button',
      { class: 'chat-who', type: 'button', onclick: () => showProfileDialog(other) },
      avatar(other, 42),
      h('span', {}, h('strong', {}, other.name), h('small', {}, [other.age, other.city].filter(Boolean).join(' · '))),
    ),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'More options', onclick: openMenu }, icon('more')),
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

async function viewProfile(ctx) {
  const { user } = await api('GET', '/api/me');
  if (!ctx.alive()) return;
  state.me = user;

  // ----- photo -----
  const photoSlot = h('div');
  const removeBtn = h('button', { type: 'button', class: 'btn btn-ghost' }, 'Remove');
  const fileInput = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/*', 'aria-label': 'Upload a photo' });
  const uploadLabel = h('span');
  const uploadBtn = h('label', { class: 'btn btn-primary file-btn' }, uploadLabel, fileInput);

  const renderPhoto = () => {
    photoSlot.replaceChildren(avatar(state.me, 112));
    removeBtn.hidden = !state.me.photo_url;
    uploadLabel.textContent = state.me.photo_url ? 'Change photo' : 'Add photo';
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

  // ----- profile details -----
  const profileForm = h(
    'form',
    {},
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Email (only you can see this)'),
      h('input', { class: 'input', type: 'email', value: user.email, disabled: true }),
    ),
    profileFields(user),
    h('button', { class: 'btn btn-primary', type: 'submit' }, 'Save changes'),
  );
  profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError(profileForm, null);
    const profile = readProfile(profileForm);
    const problem = checkProfile(profile);
    if (problem) return formError(profileForm, problem);
    await withBusy(profileForm.querySelector('[type=submit]'), async () => {
      try {
        const { user: updated } = await api('PATCH', '/api/me', profile);
        state.me = updated;
        renderPhoto();
        toast('Profile saved.', 'ok');
      } catch (err) {
        if (err.status !== 401) formError(profileForm, err.message);
      }
    });
  });

  // ----- password -----
  const passwordForm = h(
    'form',
    {},
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'Current password'),
      h('input', { class: 'input', name: 'current', type: 'password', required: true, autocomplete: 'current-password' }),
    ),
    h(
      'label',
      { class: 'field' },
      h('span', {}, 'New password (8+ characters)'),
      h('input', { class: 'input', name: 'next', type: 'password', required: true, minlength: 8, maxlength: 200, autocomplete: 'new-password' }),
    ),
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

  // ----- account -----
  const logoutBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Log out');
  logoutBtn.addEventListener('click', async () => {
    try {
      await api('POST', '/api/auth/logout');
    } catch {
      /* logging out locally is what matters */
    }
    state.me = null;
    go('/login');
  });

  const deleteBtn = h('button', { class: 'btn btn-danger', type: 'button' }, 'Delete account');
  deleteBtn.addEventListener('click', async () => {
    const password = await promptDialog({
      title: 'Delete your account?',
      message: 'This permanently deletes your profile, photo, matches and messages. Enter your password to confirm.',
      label: 'Password',
      type: 'password',
      confirmText: 'Delete forever',
      danger: true,
    });
    if (password === null) return;
    try {
      await api('DELETE', '/api/me', { password });
      state.me = null;
      toast('Your account has been deleted.');
      go('/login');
    } catch (err) {
      if (err.status !== 401) toast(err.message, 'error');
    }
  });

  ctx.mount(
    h(
      'section',
      { class: 'page' },
      h('h1', {}, 'Your profile'),
      h(
        'div',
        { class: 'panel photo-panel' },
        photoSlot,
        h(
          'div',
          {},
          h('h2', {}, 'Profile photo'),
          h('p', { class: 'muted small' }, 'A clear photo of your face gets you more matches.'),
          h('div', { class: 'btn-row' }, uploadBtn, removeBtn),
        ),
      ),
      h('div', { class: 'panel' }, h('h2', {}, 'About you'), profileForm),
      h('div', { class: 'panel' }, h('h2', {}, 'Password'), passwordForm),
      h(
        'div',
        { class: 'panel danger-zone' },
        h('h2', {}, 'Account'),
        h('div', { class: 'btn-row' }, logoutBtn, deleteBtn),
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function start() {
  try {
    const { user } = await api('GET', '/api/me');
    state.me = user;
  } catch {
    state.me = null;
  }
  window.addEventListener('hashchange', router);
  router();
}

start();
