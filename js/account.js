/* CircuitoLab — contas, sessão e administração.
   Com PHP (serve.bat / serve.php) usa a API real em SQLite: cadastro, login,
   projetos na nuvem, chaves de IA e painel administrativo.
   Sem PHP o app cai no armazenamento local do navegador para continuar abrindo
   (modo offline), sem perder o que já foi salvo. */
(function (global) {
  'use strict';

  const DB_NAME = 'circuitolab';
  const LS_USER = 'circuitolab.account.user';
  const LS_TOKEN = 'circuitolab.api.token';
  const LS_ADMIN = 'circuitolab.account.admin';
  const LS_ADMIN_TOKEN = 'circuitolab.api.admin_token';
  const LS_CLIENT = 'circuitolab.account.client';
  const LS_KEYS = 'circuitolab.account.keys';
  const LS_IP = 'circuitolab.account.ip';
  const LS_GEO = 'circuitolab.account.geo';
  const POLL_MS = 60 * 1000;
  const IP_TTL = 6 * 60 * 60 * 1000;
  const GEO_TTL = 24 * 60 * 60 * 1000;
  const HEALTH_MS = 1800;
  // A API fica na raiz do app, mesmo quando esta página está em /admin/.
  const API_BASE = (function () {
    try {
      const el = document.currentScript;
      if (el && el.src) return new URL('../api/index.php', el.src).href;
    } catch (e) { /* ignore */ }
    try { return new URL('api/index.php', global.location.href).href; } catch (e) { return 'api/index.php'; }
  })();

  let db = null;
  let timer = null;
  let sessionRow = null;
  let startedAt = 0;
  let activeMs = 0;
  let lastTick = 0;
  let trackState = 'idle';
  let current = null;
  let server = false;
  let detectPromise = null;
  let detectDone = false;
  let heartbeat = 0;

  function now() { return Date.now(); }
  function getLS(k, def) {
    try { const v = localStorage.getItem(k); return v === null ? def : v; } catch (e) { return def; }
  }
  function setLS(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function delLS(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function readJSON(k, def) {
    try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function uuid() {
    try { if (global.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* ignore */ }
    return 'u' + now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function clientId() {
    let id = getLS(LS_CLIENT, '');
    if (!id) { id = uuid(); setLS(LS_CLIENT, id); }
    return id;
  }
  function hash(pass, salt) {
    const s = String(salt || '') + '|' + String(pass || '');
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c; h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ c, 0x85ebca6b) >>> 0;
    }
    return ('00000000' + h1.toString(16)).slice(-8) + ('00000000' + h2.toString(16)).slice(-8);
  }
  function validEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
  }
  function normEmail(email) { return String(email || '').trim().toLowerCase(); }
  function isAdminEmail(email) {
    const e = normEmail(email);
    return e === 'admin' || e === 'admin@local' || e === 'admin@circuitolab.dev';
  }

  /* ================================================================== */
  /* API PHP                                                             */
  /* ================================================================== */
  function canFetch() {
    return typeof fetch === 'function' && (function () {
      try { return /^https?:$/.test(global.location.protocol); } catch (e) { return false; }
    })();
  }

  function apiCall(action, data, method, tokenOverride) {
    if (!canFetch()) return Promise.resolve({ ok: false, offline: true, error: 'Servidor PHP indisponível.' });
    const token = tokenOverride !== undefined ? String(tokenOverride || '') : getLS(LS_TOKEN, '');
    const opts = {
      method: method || 'POST',
      headers: { 'Accept': 'application/json' },
      cache: 'no-store'
    };
    if (token) {
      // Authorization pode ser removido por hospedagens CGI; X-Auth-Token é o plano B.
      opts.headers.Authorization = 'Bearer ' + token;
      opts.headers['X-Auth-Token'] = token;
    }
    if (opts.method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      const payload = Object.assign({}, data || {});
      if (token && payload.token === undefined) payload.token = token;
      opts.body = JSON.stringify(payload);
    }
    return fetch(API_BASE + '?action=' + encodeURIComponent(action), opts).then(function (r) {
      return r.json().catch(function () {
        return { ok: false, error: 'O servidor não respondeu em JSON (HTTP ' + r.status + ').' };
      }).then(function (j) {
        j = j && typeof j === 'object' ? j : {};
        if (j.ok === undefined) j.ok = r.ok;
        if (!j.ok && !j.error) j.error = 'Falha na requisição (HTTP ' + r.status + ').';
        j.status = r.status;
        return j;
      });
    }).catch(function () {
      return { ok: false, offline: true, error: 'Sem conexão com o servidor PHP.' };
    });
  }

  function detect() {
    if (detectPromise) return detectPromise;
    if (!canFetch()) {
      server = false;
      detectDone = true;
      detectPromise = Promise.resolve(false);
      return detectPromise;
    }
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const to = setTimeout(function () { try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ } }, HEALTH_MS);
    detectPromise = fetch(API_BASE + '?action=health', ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { server = !!(j && j.ok && j.app); return server; })
      .catch(function () { server = false; return false; })
      .then(function (v) { clearTimeout(to); detectDone = true; return v; });
    return detectPromise;
  }

  function ready() { return detect(); }
  function serverMode() { return server; }

  /* ================================================================== */
  /* perfil local                                                        */
  /* ================================================================== */
  function adopt(res) {
    if (!res || !res.ok) return res;
    if (res.token) setLS(LS_TOKEN, res.token);
    const u = res.user || {};
    const role = res.role || u.role || (current && current.role) || 'user';
    current = {
      email: normEmail(u.email || (current && current.email) || ''),
      name: u.name || (u.email ? String(u.email).split('@')[0] : ''),
      role: role,
      mode: u.mode || 'simplified',
      since: now()
    };
    setLS(LS_USER, JSON.stringify(current));
    if (role === 'admin') {
      setLS(LS_ADMIN, JSON.stringify({ on: 1, since: now() }));
      if (res.token) setLS(LS_ADMIN_TOKEN, res.token);
    }
    if (res.keys) mergeKeys(res.keys);
    server = true;
    startTracking();
    return res;
  }

  function sessionLoad() {
    const raw = readJSON(LS_USER, null);
    if (!raw || !raw.email) return null;
    current = {
      email: raw.email, name: raw.name || String(raw.email).split('@')[0],
      role: raw.role || 'user', mode: raw.mode || 'simplified', since: raw.since || now()
    };
    return current;
  }

  function writeUser() {
    if (!current) { delLS(LS_USER); return; }
    setLS(LS_USER, JSON.stringify(current));
  }

  /* ================================================================== */
  /* MiniSQL local (fallback)                                            */
  /* ================================================================== */
  function dbOpen() {
    if (!db) {
      if (!global.MiniSQL) throw new Error('MiniSQL não carregado.');
      db = global.MiniSQL.open(DB_NAME);
      ensureSchema();
    }
    return db;
  }

  function ensureSchema() {
    db.exec('CREATE TABLE IF NOT EXISTS users (_id TEXT, email TEXT, name TEXT, pass_hash TEXT, salt TEXT, created INTEGER, last_login INTEGER, logins INTEGER, mode TEXT)');
    db.exec('CREATE TABLE IF NOT EXISTS sessions (_id TEXT, email TEXT, name TEXT, client TEXT, mode TEXT, ip TEXT, city TEXT, tz TEXT, locale TEXT, ua TEXT, screen TEXT, lang TEXT, first INTEGER, last INTEGER, seconds INTEGER, active INTEGER, open INTEGER)');
    db.exec('CREATE TABLE IF NOT EXISTS events (_id TEXT, kind TEXT, email TEXT, detail TEXT, ip TEXT, t TEXT)');
    db.exec('CREATE TABLE IF NOT EXISTS keys (_id TEXT, email TEXT, provider TEXT, key TEXT, updated INTEGER)');
    db.exec('CREATE TABLE IF NOT EXISTS settings (_id TEXT, k TEXT, v TEXT, updated INTEGER)');
  }

  function logEvent(kind, email, detail) {
    try {
      dbOpen().insert('events', { kind: kind, email: email || (current && current.email) || '', detail: detail || '', ip: cachedIp(), t: now() });
    } catch (e) { /* ignore */ }
  }

  function cachedIp() {
    const c = readJSON(LS_IP, null);
    if (c && c.ip && now() - c.t < IP_TTL) return c.ip;
    return c && c.ip ? c.ip : 'local';
  }

  function fetchJson(url, ms) {
    return new Promise(function (resolve) {
      let done = false;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const to = setTimeout(function () {
        if (done) return;
        done = true;
        try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ }
        resolve(null);
      }, ms || 4000);
      if (typeof fetch !== 'function') { clearTimeout(to); resolve(null); return; }
      fetch(url, ctrl ? { signal: ctrl.signal, cache: 'no-store' } : { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (done) return; done = true; clearTimeout(to); resolve(j); })
        .catch(function () { if (done) return; done = true; clearTimeout(to); resolve(null); });
    });
  }

  function detectLocation() {
    const tz = (function () {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
    })();
    const cached = readJSON(LS_GEO, null);
    const out = {
      ip: cachedIp(),
      city: cached && cached.city ? cached.city : '',
      tz: tz,
      locale: cached && cached.locale ? cached.locale : (global.navigator && navigator.language) || '',
      lang: (global.navigator && (navigator.language || (navigator.languages && navigator.languages[0]))) || ''
    };
    if (cached && now() - cached.t < GEO_TTL) return Promise.resolve(out);
    if (readJSON('circuitolab.account.ipfail', null) && now() - readJSON('circuitolab.account.ipfail', null).t < 60 * 60 * 1000) {
      return Promise.resolve(out);
    }
    try {
      const q = global.location.search || '';
      if (/[?&](auto|test|cdp|onboard)=1/.test(q) && !/[?&]geo=1/.test(q)) return Promise.resolve(out);
    } catch (e) { /* ignore */ }
    return fetchJson('https://ipapi.co/json/', 4500).then(function (geo) {
      if (geo && geo.ip) {
        out.ip = geo.ip;
        out.city = [geo.city, geo.region, geo.country_name].filter(Boolean).join(', ');
        out.locale = geo.country_code || out.locale;
        setLS(LS_GEO, JSON.stringify({ ip: geo.ip, city: out.city, locale: geo.locale, t: now() }));
        setLS(LS_IP, JSON.stringify({ ip: geo.ip, t: now() }));
      } else {
        return fetchJson('https://api.ipify.org?format=json', 3500).then(function (j) {
          if (j && j.ip) {
            out.ip = j.ip;
            setLS(LS_IP, JSON.stringify({ ip: j.ip, t: now() }));
          } else {
            setLS('circuitolab.account.ipfail', JSON.stringify({ t: now() }));
          }
          setLS(LS_GEO, JSON.stringify({ ip: out.ip, city: out.city, locale: out.locale, t: now() }));
          return out;
        });
      }
      return out;
    }).catch(function () {
      setLS('circuitolab.account.ipfail', JSON.stringify({ t: now() }));
      return out;
    });
  }

  function screenInfo() {
    try { return (global.screen ? screen.width + 'x' + screen.height : '') + (global.devicePixelRatio ? '@' + devicePixelRatio : ''); } catch (e) { return ''; }
  }

  /* ================================================================== */
  /* telemetria / tempo de tela                                          */
  /* ================================================================== */
  function startSession(mode) {
    if (server) return Promise.resolve(null);
    const d = dbOpen();
    const s = d.exec('SELECT * FROM sessions WHERE client = \'' + clientId().replace(/'/g, "''") + '\' AND open = 1 LIMIT 1');
    const row = s.rows && s.rows[0];
    if (row) {
      sessionRow = row;
      startedAt = now() - (row.seconds || 0) * 1000;
      activeMs = (row.seconds || 0) * 1000;
      lastTick = now();
      return Promise.resolve(row);
    }
    const base = {
      email: current.email, name: current.name || '', client: clientId(), mode: mode || current.mode || 'simplified',
      ip: cachedIp(), city: '', tz: '', locale: '', ua: '', screen: screenInfo(), lang: '',
      first: now(), last: now(), seconds: 0, active: 1, open: 1
    };
    sessionRow = d.insert('sessions', base);
    startedAt = now();
    activeMs = 0;
    lastTick = now();
    return detectLocation().then(function (loc) {
      try {
        d.update('sessions', sessionRow._id, {
          ip: loc.ip || base.ip, city: loc.city || '', tz: loc.tz || '', locale: loc.locale || '', lang: loc.lang || '',
          ua: (global.navigator && navigator.userAgent) || ''
        });
        sessionRow = d.all('sessions').filter(function (r) { return r._id === sessionRow._id; })[0] || sessionRow;
      } catch (e) { /* ignore */ }
      return sessionRow;
    });
  }

  function trackDelta(force) {
    if (!force && now() - lastTick < 1000) return -1;
    const dt = Math.max(0, Math.min(now() - lastTick, 10 * 60 * 1000));
    lastTick = now();
    if (trackState !== 'hidden') activeMs += dt;
    return dt;
  }

  function serverPing(close) {
    if (!current || !server) return;
    heartbeat = now();
    apiCall('visit', {
      client: clientId(), mode: current.mode || 'simplified', seconds: Math.round(activeMs / 1000),
      hidden: trackState === 'hidden', close: !!close,
      screen: screenInfo(), lang: (global.navigator && navigator.language) || ''
    }).then(function () { /* telemetria é opcional */ });
  }

  function tick(force) {
    if (!current) return false;
    if (trackDelta(force) < 0) return false;
    if (server) { serverPing(false); return true; }
    try {
      const d = dbOpen();
      if (!sessionRow) return false;
      d.update('sessions', sessionRow._id, {
        last: now(),
        seconds: Math.round(activeMs / 1000),
        active: trackState === 'hidden' ? 0 : 1,
        mode: current.mode || 'simplified'
      });
      sessionRow = d.all('sessions').filter(function (r) { return r._id === sessionRow._id; })[0] || sessionRow;
      d.update('users', 'email = \'' + String(current.email).replace(/'/g, "''") + '\'', {
        last_login: now(), mode: current.mode || 'simplified'
      });
      return true;
    } catch (e) { return false; }
  }

  function bindLifecycle() {
    const onVis = function () {
      if (!global.document || !current) return;
      if (document.visibilityState === 'hidden') {
        trackState = 'hidden';
        tick(true);
        if (!server) {
          try {
            const d = dbOpen();
            if (sessionRow) d.update('sessions', sessionRow._id, { open: 1, active: 0, last: now() });
          } catch (e) { /* ignore */ }
        }
      } else if (trackState === 'hidden') {
        trackState = 'visible';
        lastTick = now();
        tick(true);
      }
    };
    if (global.document && document.addEventListener) {
      document.addEventListener('visibilitychange', onVis);
      global.addEventListener('pagehide', function () {
        trackState = 'hidden';
        tick(true);
      });
      global.addEventListener('beforeunload', function () {
        trackState = 'hidden';
        tick(true);
        serverPing(true);
      });
    }
  }

  function startTracking() {
    if (timer) return;
    startedAt = now();
    trackState = (global.document && document.visibilityState === 'hidden') ? 'hidden' : 'visible';
    lastTick = now();
    timer = setInterval(function () { tick(false); }, POLL_MS);
    bindLifecycle();
  }

  function stopTracking() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  /* ================================================================== */
  /* cadastro e login                                                    */
  /* ================================================================== */
  function findUser(email) {
    const d = dbOpen();
    const r = d.exec('SELECT * FROM users WHERE email = \'' + normEmail(email).replace(/'/g, "''") + '\' LIMIT 1');
    return (r.rows && r.rows[0]) || null;
  }

  function registerLocal(e, pass, name) {
    let user = findUser(e);
    if (user) return { ok: false, error: 'Este e-mail já está cadastrado. Use Entrar.' };
    const salt = uuid().slice(0, 8);
    user = dbOpen().insert('users', {
      email: e, name: String(name || '').trim() || e.split('@')[0],
      pass_hash: hash(pass, salt), salt: salt, created: now(), last_login: now(), logins: 1, mode: 'simplified'
    });
    current = { email: e, name: user.name, role: 'user', mode: 'simplified', since: now() };
    writeUser();
    logEvent('register', e, 'novo cadastro');
    startSession(current.mode);
    startTracking();
    return { ok: true, user: Object.assign({}, current) };
  }

  function register(email, pass, name) {
    const e = normEmail(email);
    const pw = String(pass || '');
    if (!validEmail(e)) {
      const err = { ok: false, error: 'Informe um e-mail válido.' };
      return server ? Promise.resolve(err) : err;
    }
    if (pw.length < 4) {
      const err = { ok: false, error: 'A senha precisa ter ao menos 4 caracteres.' };
      return server ? Promise.resolve(err) : err;
    }
    if (server) {
      return apiCall('register', {
        email: e, password: pw, name: String(name || '').trim(), client: clientId(),
        screen: screenInfo(), lang: (global.navigator && navigator.language) || ''
      }).then(function (r) {
        if (r.ok) adopt(r);
        return r;
      });
    }
    return registerLocal(e, pw, name);
  }

  function loginLocal(e, pass) {
    const user = findUser(e);
    if (!user) return { ok: false, error: 'E-mail não cadastrado. Crie uma conta.', needRegister: true };
    if (hash(pass, user.salt) !== user.pass_hash) return { ok: false, error: 'Senha incorreta.' };
    dbOpen().update('users', user._id, { last_login: now(), logins: (user.logins || 0) + 1 });
    current = { email: e, name: user.name || e.split('@')[0], role: 'user', mode: user.mode || 'simplified', since: now() };
    delLS(LS_ADMIN);
    writeUser();
    logEvent('login', e, 'entrou');
    startSession(current.mode);
    startTracking();
    return { ok: true, user: Object.assign({}, current) };
  }

  function login(email, pass) {
    const raw = String(email || '').trim();
    const e = normEmail(raw);
    const pw = String(pass || '');
    if (!pw) {
      const err = { ok: false, error: 'Informe a senha.' };
      return server ? Promise.resolve(err) : err;
    }
    if (isAdminEmail(raw)) return loginAdmin(pw);
    if (!validEmail(e)) {
      const err = { ok: false, error: 'Informe um e-mail válido.' };
      return server ? Promise.resolve(err) : err;
    }
    if (server) {
      return apiCall('login', {
        email: e, password: pw, client: clientId(),
        screen: screenInfo(), lang: (global.navigator && navigator.language) || ''
      }).then(function (r) {
        if (r.ok) adopt(r);
        return r;
      });
    }
    return loginLocal(e, pw);
  }

  function applyAdminProfile() {
    current = {
      email: 'admin@local', name: 'Administrador', role: 'admin', mode: 'admin', since: now()
    };
    setLS(LS_USER, JSON.stringify(current));
    setLS(LS_ADMIN, JSON.stringify({ on: 1, since: now() }));
    startTracking();
  }

  function loginAdmin(pass) {
    if (server) {
      return apiCall('login', {
        email: 'admin', password: String(pass || ''), client: clientId(),
        screen: screenInfo(), lang: (global.navigator && navigator.language) || ''
      }).then(function (r) {
        if (r.ok) adopt(r);
        return r;
      });
    }
    if (String(pass || '') !== adminPassword()) {
      return { ok: false, error: 'Senha administrativa incorreta.' };
    }
    logEvent('admin', 'admin@local', 'entrou no painel');
    applyAdminProfile();
    startSession('admin');
    return { ok: true, user: Object.assign({}, current) };
  }

  function logout() {
    const wasAdmin = isAdmin();
    let pending = null;
    if (current) logEvent('logout', current.email, 'saiu');
    try { tick(true); } catch (e) { /* registra o tempo antes de sair */ }
    if (server && getLS(LS_TOKEN, '')) {
      pending = apiCall('logout', {}).then(function () { return true; }).catch(function () { return true; });
    }
    try {
      if (!server) {
        const d = dbOpen();
        if (sessionRow) {
          tick(true);
          d.update('sessions', sessionRow._id, { open: 0, active: 0, last: now() });
        }
      }
    } catch (e) { /* ignore */ }
    stopTracking();
    current = null;
    sessionRow = null;
    activeMs = 0;
    delLS(LS_USER);
    delLS(LS_TOKEN);
    delLS(LS_ADMIN);
    delLS(LS_ADMIN_TOKEN);
    if (wasAdmin) logEvent('admin', 'admin@local', 'saiu do painel');
    return pending || Promise.resolve(true);
  }

  function setMode(mode) {
    if (!mode) return;
    if (current) {
      current.mode = mode;
      writeUser();
      if (!server && sessionRow) {
        try { dbOpen().update('sessions', sessionRow._id, { mode: mode }); } catch (e) { /* ignore */ }
      }
      logEvent('mode', current.email, mode);
    }
    setLS('circuitolab.mode', mode);
  }

  function resume() {
    if (!sessionLoad()) return null;
    startTracking();
    if (server && getLS(LS_TOKEN, '')) {
      apiCall('me', {}, 'GET').then(function (r) {
        if (r && r.ok && r.user) {
          current = {
            email: normEmail(r.user.email || current.email), name: r.user.name || current.name,
            role: r.role || current.role || 'user', mode: r.user.mode || current.mode, since: current.since
          };
          writeUser();
        }
      });
    } else if (!server) {
      try { startSession(current.mode); } catch (e) { /* ignore */ }
    }
    return current;
  }

  /* ================================================================== */
  /* chaves de IA                                                        */
  /* ================================================================== */
  function readKeysAll() {
    const v = readJSON(LS_KEYS, {});
    return v && typeof v === 'object' ? v : {};
  }

  function mergeKeys(keys, email) {
    const e = normEmail(email || (current && current.email) || '');
    if (!e || !keys) return {};
    const all = readKeysAll();
    const mine = Object.assign({}, all[e] || {});
    Object.keys(keys).forEach(function (k) {
      if (keys[k]) mine[k] = keys[k];
      else delete mine[k];
    });
    all[e] = mine;
    setLS(LS_KEYS, JSON.stringify(all));
    return mine;
  }

  function writeKeyCache(email, provider, value) {
    const all = readKeysAll();
    const mine = Object.assign({}, all[email] || {});
    if (value) mine[provider] = value;
    else delete mine[provider];
    all[email] = mine;
    setLS(LS_KEYS, JSON.stringify(all));
  }

  function localKeys(email) {
    const out = {};
    try {
      dbOpen().all('keys').forEach(function (r) {
        if (String(r.email) === email && r.provider) out[r.provider] = r.key || '';
      });
    } catch (err) { /* ignore */ }
    return out;
  }

  function keysFor(email) {
    const e = normEmail(email || (current && current.email) || '');
    if (!e) return {};
    const cached = readKeysAll()[e] || {};
    if (!server) return Object.assign(localKeys(e), cached);
    return Object.assign({}, cached);
  }

  function loadKeys(email) {
    if (!server) return Promise.resolve(keysFor(email));
    return apiCall('keys', {}, 'GET').then(function (r) {
      if (r && r.ok) return mergeKeys(r.keys || {});
      return keysFor(email);
    });
  }

  function keySet(provider, value, email) {
    const e = normEmail(email || (current && current.email) || '');
    if (!e || !provider) return false;
    writeKeyCache(e, provider, value);
    try {
      const d = dbOpen();
      const row = d.all('keys').filter(function (r) {
        return String(r.email) === e && r.provider === provider;
      })[0];
      if (value) {
        if (row) d.update('keys', row._id, { key: value, updated: now() });
        else d.insert('keys', { email: e, provider: provider, key: value, updated: now() });
      } else if (row) {
        d.remove('keys', function (r) { return r._id === row._id; });
      }
    } catch (err) { /* ignore */ }
    if (server) {
      return apiCall('save_key', { provider: provider, key: String(value || '') }).then(function (r) { return !!(r && r.ok); });
    }
    return true;
  }

  /* ================================================================== */
  /* administração                                                       */
  /* ================================================================== */
  function settingGet(k, def) {
    try {
      const rows = dbOpen().all('settings') || [];
      const row = rows.filter(function (r) { return String(r.k) === String(k); })[0];
      return row && row.v !== undefined && row.v !== null && row.v !== '' ? String(row.v) : def;
    } catch (e) { return def; }
  }

  function settingSet(k, v) {
    try {
      const d = dbOpen();
      const row = (d.all('settings') || []).filter(function (r) { return String(r.k) === String(k); })[0];
      if (row) d.update('settings', row._id, { v: String(v), updated: now() });
      else d.insert('settings', { k: String(k), v: String(v), updated: now() });
      return true;
    } catch (e) { return false; }
  }

  function adminPassword() { return settingGet('admin_pass', '1234'); }

  function adminToken() {
    const t = getLS(LS_ADMIN_TOKEN, '');
    if (t) return t;
    if (current && current.role === 'admin') return getLS(LS_TOKEN, '');
    return '';
  }

  function isAdmin() {
    if (current && current.role === 'admin') {
      if (!server) return true;
      return !!(getLS(LS_ADMIN_TOKEN, '') || getLS(LS_TOKEN, ''));
    }
    const a = readJSON(LS_ADMIN, null);
    if (!(a && a.on)) return false;
    // no servidor o painel exige um token administrativo real
    if (server) return !!adminToken();
    return true;
  }

  function adminLoginLocal(pass) {
    if (String(pass || '') !== adminPassword()) {
      return { ok: false, error: 'Senha administrativa incorreta.' };
    }
    setLS(LS_ADMIN, JSON.stringify({ on: 1, since: now() }));
    logEvent('admin', 'admin@local', 'entrou no painel');
    return { ok: true, local: true };
  }

  function adminLoginServer(pass) {
    return apiCall('login', {
      email: 'admin', password: String(pass || ''), client: clientId(),
      screen: screenInfo(), lang: (global.navigator && navigator.language) || ''
    }).then(function (r) {
      if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Senha administrativa incorreta.' };
      const role = r.role || (r.user && r.user.role) || '';
      if (role !== 'admin') return { ok: false, error: 'Esta conta não é administradora.' };
      if (r.token) setLS(LS_ADMIN_TOKEN, r.token);
      setLS(LS_ADMIN, JSON.stringify({ on: 1, since: now() }));
      logEvent('admin', 'admin@local', 'entrou no painel');
      return { ok: true, server: true };
    });
  }

  // Compatibilidade: valida a senha administrativa sem trocar a conta atual.
  // Com PHP, cria uma sessão administrativa própria (token separado da conta).
  function adminLogin(pass) {
    if (server) return adminLoginServer(pass);
    if (detectDone) return adminLoginLocal(pass);
    if (canFetch()) {
      return detect().then(function (on) { return on ? adminLoginServer(pass) : adminLoginLocal(pass); });
    }
    return adminLoginLocal(pass);
  }

  function adminLogout() {
    const tok = getLS(LS_ADMIN_TOKEN, '');
    const mainTok = getLS(LS_TOKEN, '');
    // se o admin entrou pela tela principal, sair do painel encerra a conta
    if (current && current.role === 'admin' && tok && tok === mainTok) {
      return logout();
    }
    const was = isAdmin();
    if (was) logEvent('admin', 'admin@local', 'saiu do painel');
    delLS(LS_ADMIN_TOKEN);
    delLS(LS_ADMIN);
    if (current && current.role === 'admin') {
      current.role = 'user';
      writeUser();
    }
    if (server && tok) {
      return apiCall('logout', {}, 'POST', tok).then(function () { return true; }, function () { return true; });
    }
    return true;
  }

  function users() {
    return dbOpen().all('users').map(function (u) {
      return { email: u.email, name: u.name, created: u.created, last_login: u.last_login, logins: u.logins, mode: u.mode };
    });
  }

  function sessions() {
    return dbOpen().all('sessions').sort(function (a, b) { return (b.last || 0) - (a.last || 0); });
  }

  function events() {
    return dbOpen().all('events').sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
  }

  function localAdminData() {
    let us = [], ss = [], ev = [];
    try { us = users(); } catch (e) { /* ignore */ }
    try { ss = sessions(); } catch (e) { /* ignore */ }
    try { ev = events(); } catch (e) { /* ignore */ }
    const totals = {
      users: us.length, projects: 0, visits: ss.length,
      open: ss.filter(function (s) { return s.open; }).length,
      seconds: ss.reduce(function (a, s) { return a + (s.seconds || 0); }, 0),
      keys: 0
    };
    return {
      ok: true, local: true,
      users: us.map(function (u) { return Object.assign({}, u, { projects: 0 }); }),
      projects: [], visits: ss, events: ev.map(function (e) {
        return { id: e._id, email: e.email, kind: e.kind, detail: e.detail, ip: e.ip, t: Math.round((e.t || 0) / 1000) };
      }),
      keys: [], totals: totals
    };
  }

  function adminData() {
    if (!server) return Promise.resolve(localAdminData());
    const tok = adminToken();
    if (!tok) {
      return Promise.resolve({
        ok: false, needAdmin: true,
        error: 'Entre com a senha administrativa para abrir o painel.'
      });
    }
    return apiCall('admin_data', {}, 'GET', tok).then(function (r) {
      if (r && !r.ok && r.status === 401) { delLS(LS_ADMIN_TOKEN); delLS(LS_ADMIN); }
      return r;
    });
  }

  /* Diagnóstico da hospedagem (PHP, banco, permissões e escrita). */
  function diag() {
    if (!server) {
      return Promise.resolve({ ok: false, offline: true, error: 'Modo navegador: sem servidor PHP para diagnosticar.' });
    }
    return apiCall('diag', {}, 'GET');
  }

  function adminSql(sql) {
    if (server) {
      const tok = adminToken();
      if (!tok) {
        return Promise.resolve({
          ok: false, needAdmin: true,
          error: 'Entre com a senha administrativa para usar o SQL.'
        });
      }
      return apiCall('admin_sql', { sql: String(sql || '') }, 'POST', tok);
    }
    try {
      const r = dbOpen().exec(String(sql || ''));
      return { ok: true, rows: (r && r.rows) || [], changes: (r && r.changes) || 0 };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : 'Erro na consulta.' };
    }
  }

  function adminCloseVisit(id) {
    if (server) {
      const tok = adminToken();
      if (!tok) return Promise.resolve({ ok: false, needAdmin: true, error: 'Sessão administrativa necessária.' });
      return apiCall('admin_close_visit', { id: Number(id) || 0 }, 'POST', tok);
    }
    try {
      const row = dbOpen().all('sessions').filter(function (s) { return String(s.id) === String(id) || String(s._id) === String(id); })[0];
      if (row) dbOpen().update('sessions', row._id, { open: 0, active: 0, last: now() });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : 'Não foi possível encerrar.' };
    }
  }

  function adminChangePassword(oldPass, newPass, confirmPass) {
    if (server) {
      const tok = adminToken();
      if (!tok) {
        return Promise.resolve({
          ok: false, needAdmin: true,
          error: 'Entre com a senha administrativa para trocar a senha.'
        });
      }
      const np = String(newPass || '');
      if (np.length < 4) return Promise.resolve({ ok: false, error: 'A nova senha precisa ter ao menos 4 caracteres.' });
      if (confirmPass !== undefined && np !== String(confirmPass || '')) {
        return Promise.resolve({ ok: false, error: 'A confirmação não confere.' });
      }
      return apiCall('admin_password', {
        old: String(oldPass || ''), new: np, confirm: String(confirmPass || '')
      }, 'POST', tok).then(function (r) {
        if (r && r.ok) {
          // mantém o mesmo segredo no modo offline deste navegador
          try { settingSet('admin_pass', np); } catch (e) { /* ignore */ }
          logEvent('admin', 'admin@local', 'senha administrativa alterada');
        }
        return r;
      });
    }
    if (String(oldPass || '') !== adminPassword()) return { ok: false, error: 'Senha atual incorreta.' };
    const np = String(newPass || '');
    if (np.length < 4) return { ok: false, error: 'A nova senha precisa ter ao menos 4 caracteres.' };
    if (confirmPass !== undefined && np !== String(confirmPass || '')) return { ok: false, error: 'A confirmação não confere.' };
    settingSet('admin_pass', np);
    logEvent('admin', 'admin@local', 'senha administrativa alterada');
    return { ok: true };
  }

  /* ================================================================== */
  /* inicialização                                                       */
  /* ================================================================== */
  detect().then(function (on) {
    if (!on) return;
    const raw = readJSON(LS_USER, null);
    if (raw && raw.email) {
      current = current || {
        email: raw.email, name: raw.name || String(raw.email).split('@')[0],
        role: raw.role || 'user', mode: raw.mode || 'simplified', since: raw.since || now()
      };
      if (getLS(LS_TOKEN, '')) loadKeys(raw.email);
    }
  });

  global.Account = {
    POLL_MS: POLL_MS,
    ready: ready,
    detect: detect,
    serverMode: serverMode,
    api: apiCall,
    token: function () { return getLS(LS_TOKEN, ''); },
    db: dbOpen,
    peek: function () { return readJSON(LS_USER, null); },
    current: function () { return current ? Object.assign({}, current) : null; },
    isLogged: function () { return !!current; },
    resume: resume,
    register: register,
    login: login,
    loginAdmin: loginAdmin,
    logout: logout,
    setMode: setMode,
    flush: function () { return tick(true); },
    tracking: function () { return { interval: timer ? POLL_MS : 0, state: trackState, seconds: Math.round(activeMs / 1000), heartbeat: heartbeat }; },
    users: users,
    sessions: sessions,
    events: events,
    logEvent: logEvent,
    validateEmail: validEmail,
    clientId: clientId,
    keysFor: keysFor,
    loadKeys: loadKeys,
    keySet: keySet,
    adminPassword: adminPassword,
    adminLogin: adminLogin,
    adminLogout: adminLogout,
    adminData: adminData,
    diag: diag,
    adminSql: adminSql,
    adminToken: adminToken,
    adminCloseVisit: adminCloseVisit,
    adminChangePassword: adminChangePassword,
    isAdmin: isAdmin,
    settingGet: settingGet,
    settingSet: settingSet
  };
})(typeof window !== 'undefined' ? window : globalThis);
