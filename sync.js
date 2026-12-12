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

  /* ---------- small status pill, bottom right ---------- */
  var box, label, btn, form;
  function setState(s) { state = s; paint(); }
  function paint() {
    if (!box) return;
    if (!client) { label.textContent = 'Saved on this device'; btn.hidden = true; return; }
    btn.hidden = false;
    if (!user) { label.textContent = 'Not syncing'; btn.textContent = 'Sign in'; return; }
    label.textContent = state === 'saving' ? 'Syncing…' : state === 'error' ? 'Sync error, retrying on next change' : 'Synced';
    btn.textContent = 'Sign out';
  }
  function buildUI() {
    box = document.createElement('div');
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:9999;' +
      'display:flex;gap:8px;align-items:center;flex-wrap:wrap;max-width:calc(100vw - 24px);padding:6px 8px 6px 12px;border-radius:999px;' +
      'background:rgba(20,28,32,.88);color:#eef2f3;font:12.5px/1.3 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.25)';
    label = document.createElement('span');
    btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText = 'border:0;border-radius:999px;padding:4px 10px;background:#3fa9a0;color:#0b1a1b;font:inherit;font-weight:600;cursor:pointer';
    btn.onclick = function () {
      if (user) { client.auth.signOut(); return; }
      var open = form.style.display === 'none';
      form.style.display = open ? 'flex' : 'none';
      if (open) form.querySelector('input').focus();
    };
    form = document.createElement('form');
    form.style.cssText = 'display:none;gap:6px;flex-basis:100%';
    form.innerHTML = '<input type="email" required placeholder="you@example.com" autocomplete="email" ' +
      'style="flex:1;min-width:0;border:0;border-radius:6px;padding:5px 8px;font:inherit;color:#111;background:#fff">' +
      '<button type="submit" style="border:0;border-radius:6px;padding:5px 10px;font:inherit;font-weight:600;background:#fff;color:#111;cursor:pointer">Send link</button>';
    form.onsubmit = function (e) {
      e.preventDefault();
      var email = form.querySelector('input').value.trim();
      if (!email) return;
      label.textContent = 'Sending…';
      client.auth.signInWithOtp({ email: email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true } })
        .then(function (res) {
          if (res.error) { label.textContent = 'Could not send: ' + res.error.message; return; }
          form.style.display = 'none';
          label.textContent = 'Check your email and open the link on this device';
        });
    };
    box.appendChild(label); box.appendChild(btn); box.appendChild(form);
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
