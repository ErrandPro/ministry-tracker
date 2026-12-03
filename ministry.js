(function () {
  'use strict';
  var db, app, esc, money, cache = {};
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z]/g, ''); };
  var TYPES = {
    'crusade': { t: 'crusade', label: 'Crusade', f: ['place', 'event_date', 'team_size', 'participating_churches', 'attendance', 'salvations', 'volunteers'], testi: 1 },
    'conference': { t: 'conference', label: 'Conference', name: 'Conference name (youth, pastors…)', f: ['place', 'event_date', 'team_size', 'participating_churches', 'attendance', 'volunteers'], offering: 1 },
    'street-preaching': { t: 'street', label: 'Street preaching', f: ['event_date', 'teams', 'salvations'], venues: 1, testi: 1 },
    'school-outreaches': { t: 'school', label: 'School outreaches', name: 'School', f: ['event_date', 'team_size', 'attendance', 'salvations'] },
    'other-events': { t: 'other', label: 'Other events', name: 'Event name', f: ['place', 'event_date', 'attendance', 'salvations'], custom: 1 }
  };
  var L = { place: 'Place', event_date: 'Date', team_size: 'Team (foot soldiers)', teams: 'Number of teams', participating_churches: 'Participating churches', attendance: 'Attendance', salvations: 'Salvations', volunteers: 'Volunteers' };
  var today = function () { return new Date().toISOString().slice(0, 10); };
  var lab = function (c, f) { return c.t === 'school' && f === 'attendance' ? 'Student attendance' : L[f]; };
  var ftype = function (f) { return f === 'event_date' ? 'date' : f === 'place' ? 'text' : 'number'; };

  async function ev(tbl, col, want) {
    var k = tbl + '.' + col;
    if (!cache[k]) { var r = await db.rpc('app_enum_values', { tbl: tbl, col: col }); if (r.error) throw r.error; cache[k] = r.data || []; }
    var hit = cache[k].filter(function (x) { return norm(x).indexOf(want) === 0; })[0];
    if (!hit) throw new Error('No "' + want + '" value found in ' + tbl + '.' + col);
    return hit;
  }
  function show(h) { app.innerHTML = h; }
  function back(h, t) { return '<a class="back" href="' + h + '">' + t + '</a>'; }
  function fail(e) { show(back('#/', 'Back to dashboard') + '<div class="msg error">' + esc(e.message || e) + '</div>'); }
  function inp(id, label, val, type) {
    return '<label for="' + id + '">' + esc(label) + '</label><input id="' + id + '" type="' + (type || 'text') + '"' + (type === 'number' ? ' min="0" step="1" inputmode="numeric"' : '') + ' value="' + esc(val == null ? '' : val) + '">';
  }
  function ta(id, label, val) { return '<label for="' + id + '">' + esc(label) + '</label><textarea id="' + id + '" rows="3">' + esc(val == null ? '' : val) + '</textarea>'; }
  function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; }
  function kv(k, v) { return '<div class="kv"><span>' + esc(k) + '</span><span>' + esc(v) + '</span></div>'; }
  async function tryDo(fn) { try { await fn(); } catch (e) { alert(e.message || e); } }
  function must(r) { if (r && r.error) throw r.error; return r; }
  function keyFor(t) { return Object.keys(TYPES).filter(function (k) { return norm(t).indexOf(TYPES[k].t) === 0; })[0]; }
  var isInc = function (t) { return norm(t).indexOf('income') === 0; };

  function render(parts, a, d, e, m) {
    app = a; db = d; esc = e; money = m; app.onclick = null;
    var p = parts[0];
    (p === 'finances' ? finances : p === 'church-plants' ? plants : events)(parts).catch(fail);
  }

  /* ----- Events (all five types) ----- */
  async function events(parts) {
    var key = parts[0], c = TYPES[key], id = parts[1], sub = parts[2];
    if (!id) return list(key, c);
    if (id === 'new') return form(key, c, null);
    if (sub === 'edit') return form(key, c, id);
    if (sub === 'expenses') return expenses(key, c, id);
    return detail(key, c, id);
  }

  async function list(key, c) {
    show('<p class="status">Loading…</p>');
    var t = await ev('events', 'type', c.t);
    var r = must(await db.from('events').select('id,title,place,event_date,attendance,salvations').eq('type', t).order('event_date', { ascending: false }));
    show(back('#/', 'Back to dashboard') + '<div class="top"><h1>' + c.label + '</h1><a class="pill" href="#/' + key + '/new">+ Add</a></div>' +
      (r.data.length ? r.data.map(function (e) {
        return '<a class="card" href="#/' + key + '/' + e.id + '"><b>' + esc(e.title || e.place || c.label) + '</b><span>' +
          esc([e.event_date, e.place, e.attendance ? e.attendance + ' attended' : '', e.salvations ? e.salvations + ' saved' : ''].filter(Boolean).join(' · ')) + '</span></a>';
      }).join('') : '<p class="muted">Nothing recorded yet. Tap + Add.</p>'));
  }

  async function detail(key, c, id) {
    show('<p class="status">Loading…</p>');
    var q = await Promise.all([
      db.from('events').select('*').eq('id', id).single(),
      db.from('transactions').select('*').eq('event_id', id),
      c.testi ? db.from('testimonies').select('*').eq('event_id', id).order('created_at') : null,
      c.venues ? db.from('venues').select('*').eq('event_id', id).order('created_at') : null
    ]);
    q.forEach(must);
    var e = q[0].data, tx = q[1].data, exp = 0, off = 0;
    tx.forEach(function (t) { if (isInc(t.type)) { if (t.category === 'Offering') off += Number(t.amount); } else exp += Number(t.amount); });
    var h = back('#/' + key, 'Back to ' + c.label.toLowerCase()) + '<h1>' + esc(e.title || c.label) + '</h1>';
    c.f.forEach(function (f) { h += kv(lab(c, f), e[f]); });
    if (c.venues) h += kv('Places reached', q[3].data.length);
    if (c.offering) h += kv('Offering (UGX)', money(off));
    Object.keys(e.custom_fields || {}).forEach(function (k) { h += kv(k, e.custom_fields[k]); });
    if (e.notes) h += '<p>' + esc(e.notes) + '</p>';
    h += '<a class="card" style="margin-top:16px" href="#/' + key + '/' + id + '/expenses"><b>Total cost: UGX ' + money(exp) + '</b><span>Open itemised expenses</span></a>';
    if (c.venues) {
      h += '<h2>Venues</h2>' + q[3].data.map(function (v) { return '<div class="kv"><span>' + esc(v.name) + '</span><button class="x" data-act="dv" data-id="' + v.id + '">Remove</button></div>'; }).join('') +
        inp('vn', 'Add venue', '') + '<button class="btn ghost" data-act="av">Add venue</button>';
    }
    if (c.testi) {
      h += '<h2>Testimonies</h2>' + q[2].data.map(function (t) { return '<div class="card"><b>' + esc(t.person_name || 'Anonymous') + '</b><span>' + esc(t.story) + '</span><br><button class="x" data-act="dt" data-id="' + t.id + '">Remove</button></div>'; }).join('') +
        inp('tn', 'Name', '') + ta('ts', 'Testimony', '') + '<button class="btn ghost" data-act="at">Add testimony</button>';
    }
    h += '<a class="btn" style="text-align:center;text-decoration:none" href="#/' + key + '/' + id + '/edit">Edit</a><button class="btn danger" data-act="de">Delete</button>';
    show(h);
    app.onclick = function (x) {
      var b = x.target.closest('[data-act]'); if (!b) return;
      tryDo(async function () {
        var a = b.dataset.act;
        if (a === 'av') { if (!val('vn')) return; must(await db.from('venues').insert({ event_id: id, name: val('vn') })); }
        if (a === 'dv') must(await db.from('venues').delete().eq('id', b.dataset.id));
        if (a === 'at') { if (!val('ts')) return; must(await db.from('testimonies').insert({ event_id: id, person_name: val('tn'), story: val('ts') })); }
        if (a === 'dt') must(await db.from('testimonies').delete().eq('id', b.dataset.id));
        if (a === 'de') {
          if (!confirm('Delete this record?')) return;
          if (tx.length) throw new Error('This record has income or expenses. Remove those first on the expenses page or Finances.');
          must(await db.from('testimonies').delete().eq('event_id', id));
          must(await db.from('venues').delete().eq('event_id', id));
          must(await db.from('events').delete().eq('id', id));
          location.hash = '#/' + key; return;
        }
        detail(key, c, id).catch(fail);
      });
    };
  }

  async function form(key, c, id) {
    show('<p class="status">Loading…</p>');
    var e = { event_date: today(), custom_fields: {} }, off = 0, offTx = null;
    if (id) {
      e = must(await db.from('events').select('*').eq('id', id).single()).data;
      if (c.offering) { offTx = must(await db.from('transactions').select('*').eq('event_id', id).eq('category', 'Offering')).data[0] || null; off = offTx ? offTx.amount : 0; }
    }
    var h = back(id ? '#/' + key + '/' + id : '#/' + key, 'Cancel') + '<h1>' + (id ? 'Edit ' : 'New ') + c.label.toLowerCase() + '</h1><form id="ef" novalidate>';
    if (c.name) h += inp('f_title', c.name, e.title);
    c.f.forEach(function (f) { h += inp('f_' + f, lab(c, f), e[f], ftype(f)); });
    if (c.offering) h += inp('f_offering', 'Offering (UGX, posts to Finances as income)', off, 'number');
    h += ta('f_notes', 'Notes', e.notes);
    if (c.custom) {
      h += '<h2>Extra fields</h2><div id="cf">' + Object.keys(e.custom_fields || {}).map(function (k) { return crow(k, e.custom_fields[k]); }).join('') + '</div><button class="btn ghost" type="button" id="addcf">Add a field</button>';
    }
    h += '<button class="btn" type="submit">Save</button></form>';
    show(h);
    var addcf = document.getElementById('addcf');
    if (addcf) addcf.onclick = function () { document.getElementById('cf').insertAdjacentHTML('beforeend', crow('', '')); };
    document.getElementById('ef').onsubmit = function (x) {
      x.preventDefault();
      tryDo(async function () {
        var o = { type: await ev('events', 'type', c.t), place: '', notes: val('f_notes'), updated_at: new Date().toISOString() };
        c.f.forEach(function (f) { o[f] = ftype(f) === 'number' ? Number(val('f_' + f)) || 0 : val('f_' + f); });
        if (!o.event_date) o.event_date = today();
        o.title = c.name ? val('f_title') : key === 'crusade' ? (o.place || 'Crusade') : c.label + ' ' + o.event_date;
        if (!o.title) throw new Error('Enter the ' + (c.name || 'name').toLowerCase() + '.');
        if (c.custom) {
          var cf = {}; document.querySelectorAll('#cf .row2').forEach(function (r) { var k = r.children[0].value.trim(); if (k) cf[k] = r.children[1].value.trim(); });
          o.custom_fields = cf;
        }
        var eid = id;
        if (id) must(await db.from('events').update(o).eq('id', id));
        else eid = must(await db.from('events').insert(o).select('id').single()).data.id;
        if (c.offering) {
          var amt = Number(val('f_offering')) || 0;
          if (offTx && amt > 0) must(await db.from('transactions').update({ amount: amt, txn_date: o.event_date }).eq('id', offTx.id));
          else if (offTx) must(await db.from('transactions').delete().eq('id', offTx.id));
          else if (amt > 0) must(await db.from('transactions').insert({ type: await ev('transactions', 'type', 'income'), amount: amt, category: 'Offering', description: o.title + ' offering', event_id: eid, txn_date: o.event_date }));
        }
        location.hash = '#/' + key + '/' + eid;
      });
    };
  }
  function crow(k, v) { return '<div class="row2"><input placeholder="Field name" value="' + esc(k) + '"><input placeholder="Value" value="' + esc(v) + '"></div>'; }

  async function expenses(key, c, id) {
    show('<p class="status">Loading…</p>');
    var t = await ev('transactions', 'type', 'expense');
    var q = await Promise.all([db.from('events').select('title').eq('id', id).single(), db.from('transactions').select('*').eq('event_id', id).eq('type', t).order('txn_date')]);
    q.forEach(must);
    var total = 0; q[1].data.forEach(function (x) { total += Number(x.amount); });
    show(back('#/' + key + '/' + id, 'Back to ' + esc(q[0].data.title || 'event')) + '<h1>Expenses</h1><div class="card"><b>Total: UGX ' + money(total) + '</b></div>' +
      q[1].data.map(function (x) { return '<div class="kv"><span>' + esc(x.description || x.category || 'Expense') + ' <small>' + esc(x.txn_date) + '</small></span><span>' + money(x.amount) + ' <button class="x" data-act="d" data-id="' + x.id + '">Remove</button></span></div>'; }).join('') +
      '<h2>Add expense</h2>' + inp('xd', 'What was it for', '') + inp('xa', 'Amount (UGX)', '', 'number') + inp('xt', 'Date', today(), 'date') + '<button class="btn" data-act="a">Add expense</button>');
    app.onclick = function (x) {
      var b = x.target.closest('[data-act]'); if (!b) return;
      tryDo(async function () {
        if (b.dataset.act === 'a') {
          var amt = Number(val('xa'));
          if (!val('xd') || !(amt > 0)) throw new Error('Enter what it was for and an amount above 0.');
          must(await db.from('transactions').insert({ type: t, amount: amt, category: 'Event expense', description: val('xd'), event_id: id, txn_date: val('xt') || today() }));
        } else must(await db.from('transactions').delete().eq('id', b.dataset.id));
        expenses(key, c, id).catch(fail);
      });
    };
  }

  /* ----- Finances ----- */
  async function finances(parts) {
    show('<p class="status">Loading…</p>');
    var f = parts[1];
    var q = await Promise.all([db.from('transactions').select('*').order('txn_date', { ascending: false }), db.from('events').select('id,title,type')]);
    q.forEach(must);
    var em = {}; q[1].data.forEach(function (e) { em[e.id] = e; });
    var inc = 0, exp = 0;
    q[0].data.forEach(function (x) { if (isInc(x.type)) inc += Number(x.amount); else exp += Number(x.amount); });
    var rows = q[0].data.filter(function (x) { return !f || (f === 'income') === isInc(x.type); });
    show(back('#/', 'Back to dashboard') + '<h1>Finances</h1><div class="stats">' +
      '<a class="stat" href="#/finances/income">Income<b>' + money(inc) + '</b></a><a class="stat" href="#/finances/expense">Expenses<b>' + money(exp) + '</b></a><a class="stat" href="#/finances">Balance<b>' + money(inc - exp) + '</b></a></div>' +
      '<p class="muted">Showing: ' + (f === 'income' ? 'income' : f === 'expense' ? 'expenses' : 'all entries') + ' (UGX). Tap an event name to open it.</p>' +
      (rows.map(function (x) {
        var e = em[x.event_id], k = e && keyFor(e.type);
        return '<div class="card"><b>' + (isInc(x.type) ? '+ ' : '− ') + money(x.amount) + '</b><span>' + esc(x.description || x.category || '') + ' · ' + esc(x.txn_date) + '</span>' +
          (e && k ? '<br><a href="#/' + k + '/' + e.id + '">' + esc(e.title) + '</a>' : '') + ' <button class="x" data-id="' + x.id + '">Remove</button></div>';
      }).join('') || '<p class="muted">No entries.</p>') +
      '<h2>Add entry</h2><label for="ft">Type</label><select id="ft"><option value="income">Income</option><option value="expense">Expense</option></select>' +
      inp('fa', 'Amount (UGX)', '', 'number') + inp('fd', 'Description', '') + inp('fx', 'Date', today(), 'date') + '<button class="btn" id="fs">Save entry</button>');
    app.onclick = function (x) {
      var b = x.target.closest('button'); if (!b) return;
      tryDo(async function () {
        if (b.id === 'fs') {
          var amt = Number(val('fa'));
          if (!(amt > 0)) throw new Error('Enter an amount above 0.');
          must(await db.from('transactions').insert({ type: await ev('transactions', 'type', val('ft')), amount: amt, category: 'General', description: val('fd'), txn_date: val('fx') || today() }));
        } else if (b.dataset.id) { if (!confirm('Remove this entry?')) return; must(await db.from('transactions').delete().eq('id', b.dataset.id)); } else return;
        finances(parts).catch(fail);
      });
    };
  }

  /* ----- Church plants (form built from the table's real columns) ----- */
  async function plants(parts) {
    show('<p class="status">Loading…</p>');
    var id = parts[1], sub = parts[2];
    var cols = must(await db.rpc('app_columns', { tbl: 'church_plants' })).data.filter(function (c) {
      return ['id', 'created_by', 'created_at', 'updated_at'].indexOf(c.column_name) < 0 && c.data_type !== 'uuid';
    });
    var names = cols.map(function (c) { return c.column_name; });
    var tcol = ['name', 'church_name', 'church', 'title'].filter(function (n) { return names.indexOf(n) >= 0; })[0] || names[0];
    var pretty = function (n) { n = n.replace(/_/g, ' '); return n.charAt(0).toUpperCase() + n.slice(1); };
    var isNum = function (c) { return /int|numeric|double|real/.test(c.data_type); };
    if (id === 'new' || sub === 'edit') {
      var row = id === 'new' ? {} : must(await db.from('church_plants').select('*').eq('id', id).single()).data;
      var h = back(id === 'new' ? '#/church-plants' : '#/church-plants/' + id, 'Cancel') + '<h1>' + (id === 'new' ? 'New church plant' : 'Edit church plant') + '</h1><form id="pf" novalidate>';
      cols.forEach(function (c) {
        var n = c.column_name, i = 'p_' + n, v = row[n];
        h += c.data_type === 'boolean' ? '<label for="' + i + '">' + pretty(n) + '</label><select id="' + i + '"><option value="true"' + (v ? ' selected' : '') + '>Yes</option><option value="false"' + (v ? '' : ' selected') + '>No</option></select>' :
          /notes|description|address/.test(n) ? ta(i, pretty(n), v) : inp(i, pretty(n), v, isNum(c) ? 'number' : c.data_type === 'date' ? 'date' : 'text');
      });
      show(h + '<button class="btn" type="submit">Save</button></form>');
      document.getElementById('pf').onsubmit = function (x) {
        x.preventDefault();
        tryDo(async function () {
          var o = {};
          cols.forEach(function (c) {
            var s = val('p_' + c.column_name), n = c.column_name, req = c.is_nullable === 'NO' && !c.column_default;
            if (req && !s) throw new Error(pretty(n) + ' is required.');
            o[n] = c.data_type === 'boolean' ? s === 'true' : isNum(c) ? (s === '' ? null : Number(s)) : s === '' ? (req ? '' : null) : s;
          });
          var r = id === 'new' ? must(await db.from('church_plants').insert(o).select('id').single()).data.id : (must(await db.from('church_plants').update(o).eq('id', id)), id);
          location.hash = '#/church-plants/' + r;
        });
      };
      return;
    }
    if (id) {
      var d = must(await db.from('church_plants').select('*').eq('id', id).single()).data;
      show(back('#/church-plants', 'Back to church plants') + '<h1>' + esc(d[tcol] || 'Church') + '</h1>' + cols.filter(function (c) { return c.column_name !== tcol; }).map(function (c) { return kv(pretty(c.column_name), d[c.column_name] == null ? '' : d[c.column_name]); }).join('') +
        '<a class="btn" style="text-align:center;text-decoration:none" href="#/church-plants/' + id + '/edit">Edit</a><button class="btn danger" id="pd">Delete</button>');
      document.getElementById('pd').onclick = function () {
        if (!confirm('Delete this church plant?')) return;
        tryDo(async function () { must(await db.from('church_plants').delete().eq('id', id)); location.hash = '#/church-plants'; });
      };
      return;
    }
    var r = must(await db.from('church_plants').select('*').order('created_at', { ascending: false })).data;
    var sub2 = names.filter(function (n) { return n !== tcol && !/notes|description/.test(n); }).slice(0, 2);
    show(back('#/', 'Back to dashboard') + '<div class="top"><h1>Church plants</h1><a class="pill" href="#/church-plants/new">+ Add</a></div>' +
      (r.map(function (x) { return '<a class="card" href="#/church-plants/' + x.id + '"><b>' + esc(x[tcol] || 'Church') + '</b><span>' + esc(sub2.map(function (n) { return x[n]; }).filter(Boolean).join(' · ')) + '</span></a>'; }).join('') || '<p class="muted">No church plants yet. Tap + Add.</p>'));
  }

  window.Ministry = { render: render };
})();
