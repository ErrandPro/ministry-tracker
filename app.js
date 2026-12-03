(function () {
  'use strict';

  var cfg = window.APP_CONFIG;
  var db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
  var app = document.getElementById('app');
  var currentUserId = null;

  var TILES = [
    { key: 'crusade', label: 'Crusade' },
    { key: 'conference', label: 'Conference' },
    { key: 'street-preaching', label: 'Street preaching' },
    { key: 'school-outreaches', label: 'School outreaches' },
    { key: 'church-plants', label: 'Church plants', figure: 'plants' },
    { key: 'finances', label: 'Finances', figure: 'income' },
    { key: 'other-events', label: 'Other events', wide: true }
  ];

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(n) {
    return Number(n || 0).toLocaleString('en-UG', { maximumFractionDigits: 0 });
  }

  function pad2(n) {
    return String(n || 0).padStart(2, '0');
  }

  /* ---------- Screens ---------- */

  function renderLogin(mode, note, isError) {
    var signup = mode === 'signup';
    app.innerHTML =
      '<section class="auth">' +
      '<h1>Ministry Tracker</h1>' +
      '<p class="lead">' + (signup ? 'Create your account' : 'Sign in to continue') + '</p>' +
      '<form id="auth-form" novalidate>' +
      (signup ? '<label for="name">Full name</label><input id="name" type="text" autocomplete="name" required>' : '') +
      '<label for="email">Email</label><input id="email" type="email" autocomplete="email" required>' +
      '<label for="password">Password</label><input id="password" type="password" autocomplete="' + (signup ? 'new-password' : 'current-password') + '" minlength="6" required>' +
      '<button class="btn" type="submit">' + (signup ? 'Create account' : 'Sign in') + '</button>' +
      '</form>' +
      '<button class="link" id="toggle" type="button">' + (signup ? 'I already have an account' : 'Create an account') + '</button>' +
      '<div id="note">' + (note ? '<div class="msg' + (isError ? ' error' : '') + '">' + esc(note) + '</div>' : '') + '</div>' +
      '</section>';

    document.getElementById('toggle').addEventListener('click', function () {
      renderLogin(signup ? 'signin' : 'signup');
    });

    document.getElementById('auth-form').addEventListener('submit', async function (ev) {
      ev.preventDefault();
      var email = document.getElementById('email').value.trim();
      var password = document.getElementById('password').value;
      var nameEl = document.getElementById('name');
      var name = nameEl ? nameEl.value.trim() : '';
      var btn = ev.target.querySelector('button[type="submit"]');

      if (!email || !password) { showNote('Enter your email and password.', true); return; }
      if (signup && !name) { showNote('Enter your full name.', true); return; }
      if (password.length < 6) { showNote('Password must be at least 6 characters.', true); return; }

      btn.disabled = true;
      var result;
      if (signup) {
        result = await db.auth.signUp({ email: email, password: password, options: { data: { full_name: name } } });
      } else {
        result = await db.auth.signInWithPassword({ email: email, password: password });
      }
      btn.disabled = false;

      if (result.error) { showNote(result.error.message, true); return; }
      if (signup && !result.data.session) {
        showNote('Account created. Confirm your email, then sign in. You will see the app once an admin approves you.', false);
      }
    });
  }

  function showNote(text, isError) {
    var el = document.getElementById('note');
    if (el) el.innerHTML = '<div class="msg' + (isError ? ' error' : '') + '">' + esc(text) + '</div>';
  }

  function renderPending(email) {
    app.innerHTML =
      '<section class="auth">' +
      '<h1>Waiting for approval</h1>' +
      '<p class="lead">You are signed in as ' + esc(email) + '. An admin needs to approve your account before you can see any ministry data.</p>' +
      '<button class="btn" id="refresh" type="button">Check again</button>' +
      '<button class="btn ghost" id="signout" type="button">Sign out</button>' +
      '</section>';
    document.getElementById('refresh').addEventListener('click', route);
    document.getElementById('signout').addEventListener('click', signOut);
  }

  function renderError(text) {
    app.innerHTML =
      '<section class="auth"><h1>Something went wrong</h1>' +
      '<p class="lead">' + esc(text) + '</p>' +
      '<button class="btn" id="retry" type="button">Try again</button>' +
      '<button class="btn ghost" id="signout" type="button">Sign out</button></section>';
    document.getElementById('retry').addEventListener('click', route);
    document.getElementById('signout').addEventListener('click', signOut);
  }

  async function renderDashboard() {
    app.innerHTML = '<p class="status">Loading…</p>';
    var res = await db.from('dashboard_totals').select('*').single();
    if (res.error) { renderError('Could not load the dashboard: ' + res.error.message); return; }
    var totals = res.data;

    var tiles = TILES.map(function (t) {
      var figure = '';
      if (t.figure === 'plants') figure = '<div class="figure">' + pad2(totals.church_plants) + '</div>';
      if (t.figure === 'income') figure = '<div class="figure"><small>UGX</small>' + money(totals.total_income) + '</div>';
      var cls = 'tile' + (t.wide ? ' wide' : '') + (t.figure === 'income' ? ' money' : '');
      return '<a class="' + cls + '" href="#/' + t.key + '"><span class="name">' + esc(t.label) + '</span>' + figure + '</a>';
    }).join('');

    app.innerHTML =
      '<div class="top"><h1>Ministry Tracker</h1><button class="link" id="signout" type="button">Sign out</button></div>' +
      '<div class="grid">' + tiles + '</div>';
    document.getElementById('signout').addEventListener('click', signOut);
  }

  function renderPlaceholder(tile) {
    app.innerHTML =
      '<section class="page"><a class="back" href="#/">Back to dashboard</a>' +
      '<h1>' + esc(tile.label) + '</h1><p>This page is not built yet.</p></section>';
  }

  /* ---------- Routing ---------- */

  async function isApproved(uid) {
    var res = await db.from('profiles').select('approved').eq('id', uid).maybeSingle();
    if (res.error) return null;
    return !!(res.data && res.data.approved);
  }

  async function route() {
    var sess = await db.auth.getSession();
    var session = sess.data.session;
    if (!session) { currentUserId = null; renderLogin('signin'); return; }
    currentUserId = session.user.id;

    var approved = await isApproved(session.user.id);
    if (approved === null) { renderError('Could not check your account. Check your connection.'); return; }
    if (!approved) { renderPending(session.user.email); return; }

    var parts = (location.hash || '#/').replace('#/', '').split('/');
    var tile = TILES.filter(function (t) { return t.key === parts[0]; })[0];
    if (tile && window.Ministry) window.Ministry.render(parts, app, db, esc, money);
    else if (tile) renderPlaceholder(tile); else renderDashboard();
  }

  async function signOut() {
    await db.auth.signOut();
  }

  window.addEventListener('hashchange', route);

  // Auth events: re-route on first load, sign-in as a different user, and sign-out.
  // Token refreshes and tab refocus do not redraw the screen.
  db.auth.onAuthStateChange(function (event, session) {
    var uid = session ? session.user.id : null;
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT' || uid !== currentUserId) {
      setTimeout(route, 0);
    }
  });
})();
