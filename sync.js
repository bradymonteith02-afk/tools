/* sync.js — shared saving for every tool on this site.
 *
 * Each tool keeps its data under one key. Data is always saved in this browser
 * (localStorage). When Supabase is configured below and you are signed in, the
 * same data is also saved to your Supabase database and pulled on your other
 * devices, so phone, laptop and desktop stay in step. Newest change wins.
 *
 *   Sync.load(key)            -> the saved value, or undefined
 *   Sync.save(key, value)     -> save locally now, upload shortly after
 *   Sync.subscribe(key, fn)   -> fn(value) when a newer copy arrives from another device
 */
(function () {
  // Fill these in from Supabase: Project Settings -> API (or "Connect").
  // The publishable/anon key is meant to be public; row-level security keeps your rows private.
  var SUPABASE_URL = 'https://iemjojurjwrnfytfqctt.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_96Ior_gveJEcfQHcgbyrvw_BcaEn0If';

  var PREFIX = 'tools:';
  var client = null, user = null, subs = {}, timers = {}, state = 'local';

  function readLocal(key) {
    try { return JSON.parse(localStorage.getItem(PREFIX + key)); } catch (e) { return null; }
  }
  function writeLocal(key, rec) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(rec)); } catch (e) {}
  }

  function load(key) {
    var rec = readLocal(key);
    return rec ? rec.v : undefined;
  }

  function save(key, value) {
    writeLocal(key, { v: value, t: Date.now(), dirty: true });
    push(key);
  }

  function subscribe(key, fn) {
    (subs[key] = subs[key] || []).push(fn);
    if (user) pull();
  }

  function push(key) {
    if (!client || !user) return;
    clearTimeout(timers[key]);
    timers[key] = setTimeout(function () {
      var rec = readLocal(key);
      if (!rec || !rec.dirty) return;
      setState('saving');
      client.from('kv')
        .upsert({ user_id: user.id, key: key, value: rec.v, updated_at: new Date(rec.t).toISOString() },
                { onConflict: 'user_id,key' })
        .then(function (res) {
          if (res.error) throw res.error;
          var cur = readLocal(key);
          if (cur && cur.t === rec.t) { cur.dirty = false; writeLocal(key, cur); }
          setState('synced');
        })
        .catch(function (e) { console.error('Sync upload failed', e); setState('error'); });
    }, 600);
  }

  function pull() {
    if (!client || !user) return;
    var keys = Object.keys(subs);
    if (!keys.length) return;
    client.from('kv').select('key,value,updated_at').in('key', keys).then(function (res) {
      if (res.error) { console.error('Sync download failed', res.error); setState('error'); return; }
      var seen = {};
      (res.data || []).forEach(function (row) {
        seen[row.key] = true;
        var cloudT = Date.parse(row.updated_at), loc = readLocal(row.key);
        if (loc && loc.dirty && loc.t >= cloudT) { push(row.key); return; }   // this device is newer
        if (!loc || cloudT > loc.t || loc.dirty) {                            // cloud is newer
          writeLocal(row.key, { v: row.value, t: cloudT, dirty: false });
          (subs[row.key] || []).forEach(function (fn) { try { fn(row.value); } catch (e) { console.error(e); } });
        }
      });
      keys.forEach(function (k) {                // first sign-in: upload what this device already has
        if (seen[k]) return;
        var loc = readLocal(k);
        if (loc) { loc.dirty = true; writeLocal(k, loc); push(k); }
      });
      setState('synced');
    });
  }

  /* ---------- sync button, bottom right ----------
   * A small cloud icon; its dot shows status (grey = not signed in, amber = syncing,
   * green = synced, red = error). Tapping it opens a panel:
   *   signed out: email + password sign in (no email sent); email alone sends a magic link
   *   signed in:  Set password, Sign out
   */
  var root, fab, dot, panel, label, actions, pwBtn, outBtn, form, emailIn, passIn, submitBtn, mode = 'signin';
  var FONT = '13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
  var INPUT = 'width:100%;box-sizing:border-box;border:0;border-radius:6px;padding:7px 9px;font:inherit;color:#111;background:#fff';
  var BTN = 'border:0;border-radius:6px;padding:6px 10px;font:inherit;font-weight:600;cursor:pointer';
  var DOTS = { off: '#9aa8ae', saving: '#e0a94a', synced: '#4cc38a', error: '#ee8279' };

  function setState(s) { state = s; paint(); }
  function statusText() {
    if (!client) return 'Saved on this device';
    if (!user) return 'Not syncing. Sign in to sync across devices.';
    var who = user.email ? ' as ' + user.email : '';
    return state === 'saving' ? 'Syncing…' : state === 'error' ? 'Sync error, retrying on next change' : 'Synced' + who;
  }
  function paint() {
    if (!root) return;
    var s = !client || !user ? 'off' : (DOTS[state] ? state : 'synced');
    dot.style.background = DOTS[s];
    fab.title = statusText();
    fab.setAttribute('aria-label', 'Sync: ' + statusText());
    if (!panel.hidden && !label.dataset.msg) label.textContent = statusText();
    actions.style.display = client && user ? 'flex' : 'none';
    if (client && !user && mode !== 'signin') setMode('signin');
    if (client && user && mode === 'signin') { mode = ''; form.style.display = 'none'; }
  }
  function say(msg) { label.dataset.msg = '1'; label.textContent = msg; }
  function setMode(m) {
    mode = m;
    emailIn.style.display = m === 'signin' ? '' : 'none';
    emailIn.required = m === 'signin';
    passIn.required = m === 'setpw';
    passIn.value = '';
    passIn.placeholder = m === 'signin' ? 'Password (blank = email me a link)' : 'New password (8+ characters)';
    passIn.autocomplete = m === 'signin' ? 'current-password' : 'new-password';
    submitBtn.textContent = m === 'signin' ? 'Sign in' : 'Save password';
    form.style.display = client && (m === 'signin' || m === 'setpw') ? 'flex' : 'none';
  }
  function openPanel(open) {
    panel.hidden = !open;
    fab.setAttribute('aria-expanded', String(open));
    if (open) {
      delete label.dataset.msg;
      label.textContent = statusText();
      if (client && !user) { setMode('signin'); emailIn.focus(); }
    }
  }
  function buildUI() {
    root = document.createElement('div');
    root.style.cssText = 'position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9999;font:' + FONT;

    fab = document.createElement('button');
    fab.type = 'button';
    fab.setAttribute('aria-haspopup', 'true');
    fab.style.cssText = 'position:relative;width:36px;height:36px;border:0;border-radius:50%;padding:0;cursor:pointer;' +
      'display:grid;place-items:center;background:rgba(20,28,32,.72);color:#eef2f3;box-shadow:0 1px 6px rgba(0,0,0,.22)';
    fab.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.5 19H8a5 5 0 1 1 1.6-9.74A6 6 0 0 1 21 12.5 3.5 3.5 0 0 1 17.5 19z"/></svg>';
    dot = document.createElement('span');
    dot.style.cssText = 'position:absolute;top:5px;right:5px;width:8px;height:8px;border-radius:50%;border:1.5px solid rgba(20,28,32,.9)';
    fab.appendChild(dot);
    fab.onclick = function (e) { e.stopPropagation(); openPanel(panel.hidden); };

    panel = document.createElement('div');
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Sync');
    panel.style.cssText = 'position:absolute;right:0;bottom:44px;width:min(290px,calc(100vw - 24px));box-sizing:border-box;' +
      'padding:12px;border-radius:12px;background:rgba(20,28,32,.96);color:#eef2f3;box-shadow:0 6px 24px rgba(0,0,0,.3)';
    panel.onclick = function (e) { e.stopPropagation(); };

    label = document.createElement('div');
    label.setAttribute('role', 'status');
    label.style.cssText = 'margin-bottom:8px;overflow-wrap:anywhere';

    actions = document.createElement('div');
    actions.style.cssText = 'display:none;gap:6px;flex-wrap:wrap';
    pwBtn = document.createElement('button');
    pwBtn.type = 'button'; pwBtn.textContent = 'Set password';
    pwBtn.style.cssText = BTN + ';background:#2c3a40;color:#eef2f3';
    pwBtn.onclick = function () { if (mode === 'setpw') { setMode(''); } else { setMode('setpw'); passIn.focus(); } };
    outBtn = document.createElement('button');
    outBtn.type = 'button'; outBtn.textContent = 'Sign out';
    outBtn.style.cssText = BTN + ';background:#2c3a40;color:#eef2f3';
    outBtn.onclick = function () { client.auth.signOut(); openPanel(false); };
    actions.appendChild(pwBtn); actions.appendChild(outBtn);

    form = document.createElement('form');
    form.style.cssText = 'display:none;flex-direction:column;gap:6px;margin-top:8px';
    emailIn = document.createElement('input');
    emailIn.type = 'email'; emailIn.placeholder = 'you@example.com'; emailIn.autocomplete = 'email';
    emailIn.style.cssText = INPUT;
    passIn = document.createElement('input');
    passIn.type = 'password';
    passIn.style.cssText = INPUT;
    submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.style.cssText = BTN + ';background:#3fa9a0;color:#0b1a1b';
    form.appendChild(emailIn); form.appendChild(passIn); form.appendChild(submitBtn);
    form.onsubmit = function (e) {
      e.preventDefault();
      var email = emailIn.value.trim(), pw = passIn.value;
      function fail(res) { say(res.error.message); }
      if (mode === 'setpw') {
        if (pw.length < 8) { say('Use at least 8 characters'); return; }
        say('Saving password…');
        client.auth.updateUser({ password: pw }).then(function (res) {
          if (res.error) return fail(res);
          setMode('');
          say('Password set. Use it to sign in on your other devices.');
        });
        return;
      }
      if (!email) return;
      if (pw) {
        say('Signing in…');
        client.auth.signInWithPassword({ email: email, password: pw }).then(function (res) {
          if (res.error) return fail(res);
          delete label.dataset.msg;
          setTimeout(function () { openPanel(false); }, 1200);
        });
        return;
      }
      say('Sending…');
      client.auth.signInWithOtp({ email: email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } })
        .then(function (res) {
          if (res.error) return fail(res);
          form.style.display = 'none';
          say('Check your email and open the link on this device.');
        });
    };

    panel.appendChild(label); panel.appendChild(actions); panel.appendChild(form);
    root.appendChild(panel); root.appendChild(fab);
    document.body.appendChild(root);
    document.addEventListener('click', function () { if (!panel.hidden) openPanel(false); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { openPanel(false); fab.focus(); } });
    paint();
  }

  /* ---------- start ---------- */
  if (SUPABASE_URL && SUPABASE_KEY && window.supabase) {
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    client.auth.onAuthStateChange(function (event, session) {
      user = session ? session.user : null;
      paint();
      if (user) setTimeout(pull, 0);
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') pull();
    });
  }

  if (document.body) buildUI(); else document.addEventListener('DOMContentLoaded', buildUI);

  window.Sync = { load: load, save: save, subscribe: subscribe };
})();
