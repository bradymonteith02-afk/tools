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

  /* ---------- small status pill, bottom right ----------
   * Signed out: email + password signs in with no email sent. Email alone sends a magic link
   * (Supabase's built-in mailer only allows a few per hour, so set a password once and use it).
   * Signed in: "Set password" and "Sign out".
   */
  var box, label, btn, pwBtn, form, emailIn, passIn, submitBtn, mode = 'signin';
  var INPUT = 'flex:1 1 140px;min-width:0;border:0;border-radius:6px;padding:5px 8px;font:inherit;color:#111;background:#fff';
  var PILL_BTN = 'border:0;border-radius:999px;padding:4px 10px;font:inherit;font-weight:600;cursor:pointer';
  function setState(s) { state = s; paint(); }
  function paint() {
    if (!box) return;
    if (!client) { label.textContent = 'Saved on this device'; btn.hidden = true; pwBtn.hidden = true; return; }
    btn.hidden = false;
    pwBtn.hidden = !user;
    if (!user) { label.textContent = 'Not syncing'; btn.textContent = 'Sign in'; return; }
    label.textContent = state === 'saving' ? 'Syncing…' : state === 'error' ? 'Sync error, retrying on next change' : 'Synced';
    btn.textContent = 'Sign out';
  }
  function openForm(m) {
    var open = form.style.display === 'none' || mode !== m;
    mode = m;
    emailIn.style.display = m === 'signin' ? '' : 'none';
    emailIn.required = m === 'signin';
    passIn.required = m === 'setpw';
    passIn.value = '';
    passIn.placeholder = m === 'signin' ? 'Password (blank = email me a link)' : 'New password (8+ characters)';
    passIn.autocomplete = m === 'signin' ? 'current-password' : 'new-password';
    submitBtn.textContent = m === 'signin' ? 'Sign in' : 'Save password';
    form.style.display = open ? 'flex' : 'none';
    if (open) (m === 'signin' ? emailIn : passIn).focus();
  }
  function buildUI() {
    box = document.createElement('div');
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9999;' +
      'display:flex;gap:8px;align-items:center;flex-wrap:wrap;max-width:min(420px,calc(100vw - 24px));padding:6px 8px 6px 12px;border-radius:16px;' +
      'background:rgba(20,28,32,.88);color:#eef2f3;font:12.5px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.25)';
    label = document.createElement('span');
    pwBtn = document.createElement('button');
    pwBtn.type = 'button';
    pwBtn.textContent = 'Set password';
    pwBtn.style.cssText = PILL_BTN + ';background:transparent;color:#eef2f3;text-decoration:underline';
    pwBtn.onclick = function () { openForm('setpw'); };
    btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText = PILL_BTN + ';background:#3fa9a0;color:#0b1a1b';
    btn.onclick = function () {
      if (user) { form.style.display = 'none'; client.auth.signOut(); return; }
      openForm('signin');
    };
    form = document.createElement('form');
    form.style.cssText = 'display:none;gap:6px;flex-wrap:wrap;flex-basis:100%';
    emailIn = document.createElement('input');
    emailIn.type = 'email'; emailIn.placeholder = 'you@example.com'; emailIn.autocomplete = 'email';
    emailIn.style.cssText = INPUT;
    passIn = document.createElement('input');
    passIn.type = 'password';
    passIn.style.cssText = INPUT;
    submitBtn = document.createElement('button');
    submitBtn.type = 'submit';
    submitBtn.style.cssText = 'border:0;border-radius:6px;padding:5px 10px;font:inherit;font-weight:600;background:#fff;color:#111;cursor:pointer';
    form.appendChild(emailIn); form.appendChild(passIn); form.appendChild(submitBtn);
    form.onsubmit = function (e) {
      e.preventDefault();
      var email = emailIn.value.trim(), pw = passIn.value;
      function fail(res) { label.textContent = res.error.message; }
      if (mode === 'setpw') {
        if (pw.length < 8) { label.textContent = 'Use at least 8 characters'; return; }
        label.textContent = 'Saving password…';
        client.auth.updateUser({ password: pw }).then(function (res) {
          if (res.error) return fail(res);
          form.style.display = 'none';
          label.textContent = 'Password set. Use it to sign in on your other devices';
        });
        return;
      }
      if (!email) return;
      if (pw) {
        label.textContent = 'Signing in…';
        client.auth.signInWithPassword({ email: email, password: pw }).then(function (res) {
          if (res.error) return fail(res);
          form.style.display = 'none';
        });
        return;
      }
      label.textContent = 'Sending…';
      client.auth.signInWithOtp({ email: email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } })
        .then(function (res) {
          if (res.error) return fail(res);
          form.style.display = 'none';
          label.textContent = 'Check your email and open the link on this device';
        });
    };
    box.appendChild(label); box.appendChild(pwBtn); box.appendChild(btn); box.appendChild(form);
    document.body.appendChild(box);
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
