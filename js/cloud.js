/* CircuitoLab — biblioteca de projetos na nuvem.
   Com o servidor PHP os projetos ficam no SQLite da conta (abrem em qualquer
   navegador). Sem PHP, continuam no localStorage para o app não perder nada. */
(function (global) {
  'use strict';
  const KEY = 'circuitolab.cloud.v1';

  function account() {
    return global.Account && global.Account.current ? global.Account.current() : null;
  }

  function serverReady() {
    return !!(global.Account && global.Account.serverMode && global.Account.serverMode() &&
      global.Account.token && global.Account.token());
  }

  function storageKey() {
    const u = account();
    return u && u.email ? KEY + ':' + String(u.email).toLowerCase() : KEY;
  }

  function parse(raw) {
    try {
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) { return []; }
  }

  function read() {
    try {
      return parse(global.localStorage ? global.localStorage.getItem(storageKey()) : null);
    } catch (e) { return []; }
  }

  function write(list) {
    try { global.localStorage.setItem(storageKey(), JSON.stringify(list)); } catch (e) { return false; }
    return true;
  }

  function uid(name) {
    const base = String(name || 'projeto').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'projeto';
    return base + '-' + Date.now().toString(36);
  }

  function stamp(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) { return iso || ''; }
  }

  function normalize(p) {
    let base = {};
    if (p && typeof p.payload === 'string') {
      try { base = JSON.parse(p.payload) || {}; } catch (e) { base = {}; }
    }
    /* o payload cru é a fonte de verdade do conteúdo (preserva {} vs []),
       por isso ele é aplicado DEPOIS dos campos decodificados pelo servidor. */
    const out = Object.assign({}, p || {}, base);
    delete out.payload;
    out.id = String(out.id || uid(out.name));
    out.name = out.name || 'Projeto';
    if (!out.updatedAt) out.updatedAt = out._ts ? new Date(out._ts * 1000).toISOString() : new Date().toISOString();
    if (!out.createdAt) out.createdAt = out.updatedAt;
    return out;
  }

  function cacheUpsert(item) {
    const all = read();
    const at = all.findIndex(function (p) { return p.id === item.id; });
    if (at >= 0) all[at] = Object.assign({}, all[at], item);
    else all.unshift(item);
    write(all);
    return item;
  }

  function cacheRemove(id) {
    write(read().filter(function (p) { return p.id !== id; }));
  }

  function list() { return read(); }

  function get(id) {
    return read().filter(function (p) { return p.id === id; })[0] || null;
  }

  function statsOf(rec) {
    const robots = rec && rec.robots && Array.isArray(rec.robots.robots) ? rec.robots.robots.length : 0;
    return {
      parts: (rec && rec.stats && rec.stats.parts) || (rec && rec.parts) || 0,
      nets: (rec && rec.stats && rec.stats.nets) || (rec && rec.nets) || 0,
      robots: robots
    };
  }

  function save(rec) {
    if (!rec || (!rec.source && !rec.app)) return { ok: false, error: 'Projeto sem circuito.' };
    const st = statsOf(rec);
    const name = String(rec.name || 'Projeto').trim() || 'Projeto';
    if (serverReady()) {
      return global.Account.api('project_save', {
        id: rec.id || '', name: name,
        parts: st.parts, nets: st.nets, robots: st.robots,
        data: rec
      }).then(function (r) {
        if (!r || !r.ok) return r || { ok: false, error: 'Falha ao salvar no servidor.' };
        const item = normalize(Object.assign({}, rec, r.project || {}, { name: name, stats: { parts: st.parts, nets: st.nets } }));
        cacheUpsert(item);
        return { ok: true, project: item, remote: true };
      });
    }
    const all = read();
    const now = new Date().toISOString();
    let item = null;
    if (rec.id) item = all.filter(function (p) { return p.id === rec.id; })[0] || null;
    if (!item && rec.name) item = all.filter(function (p) { return p.name === rec.name; })[0] || null;
    if (item) {
      Object.assign(item, rec, { id: item.id, updatedAt: now });
    } else {
      item = Object.assign({}, rec, { id: rec.id || uid(rec.name), createdAt: now, updatedAt: now });
      all.unshift(item);
    }
    if (!write(all)) return { ok: false, error: 'Armazenamento cheio ou indisponível.' };
    return { ok: true, project: item };
  }

  function remove(id) {
    if (serverReady()) {
      return global.Account.api('project_delete', { id: id }).then(function (r) {
        if (r && r.ok) cacheRemove(id);
        return !!(r && r.ok);
      });
    }
    const all = read().filter(function (p) { return p.id !== id; });
    return write(all);
  }

  function clear() { return write([]); }

  function refresh() {
    if (!serverReady()) return Promise.resolve(list());
    return global.Account.api('projects', {}, 'GET').then(function (r) {
      if (r && r.ok && Array.isArray(r.projects)) {
        write(r.projects.map(normalize));
      }
      return list();
    });
  }

  function load(id) {
    if (!serverReady()) return Promise.resolve(get(id));
    return global.Account.api('project_get', { id: id }, 'GET').then(function (r) {
      if (r && r.ok && r.project) return cacheUpsert(normalize(r.project));
      return get(id) || { ok: false, error: (r && r.error) || 'Projeto não encontrado.' };
    });
  }

  function stats(p) {
    const parts = p.parts || (p.stats && p.stats.parts) || 0;
    const robots = p.robots && p.robots.robots ? p.robots.robots.length : 0;
    return { parts: parts, robots: robots, nets: p.nets || (p.stats && p.stats.nets) || 0 };
  }

  /* ------------------------------ painel ------------------------------ */
  function itemHtml(p) {
    const st = stats(p);
    return '<div class="cloud-item" data-id="' + esc(p.id) + '">' +
      '<div class="cloud-item-main"><b>' + esc(p.name || 'Projeto') + '</b>' +
      '<small>' + esc(stamp(p.updatedAt)) + (st.parts ? ' · ' + st.parts + ' comp.' : '') + (st.robots ? ' · ' + st.robots + ' robô(s)' : '') +
      (serverReady() ? ' · na conta' : '') + '</small></div>' +
      '<div class="cloud-item-btns">' +
      '<button class="btn small primary" data-cloud="open">abrir</button>' +
      '<button class="btn small" data-cloud="dl" title="Baixar o arquivo completo">baixar</button>' +
      '<button class="btn small ghost" data-cloud="del" title="Excluir">×</button>' +
      '</div></div>';
  }

  function emptyHtml() {
    return '<div class="cloud-empty">Nenhum projeto salvo ainda. Use o seu login para guardar o circuito, a PCB e os robôs.</div>';
  }

  function openPanel() {
    closePanel();
    const el = document.createElement('div');
    el.className = 'robo-wizard';
    el.id = 'cloudPanel';
    el.innerHTML = [
      '<div class="rw-card cloud-card">',
      '  <div class="rw-head"><b>Projetos na nuvem</b><button class="rw-x" id="cloudClose" title="Fechar">×</button></div>',
      '  <div class="cloud-account" id="cloudAccount"></div>',
      '  <div class="cloud-save">',
      '    <input class="input" id="cloudName" placeholder="nome do projeto atual" spellcheck="false">',
      '    <button class="btn small primary" id="cloudSaveBtn">salvar atual</button>',
      '  </div>',
      '  <div class="cloud-list" id="cloudList">',
      read().length ? read().map(itemHtml).join('') : emptyHtml(),
      '  </div>',
      '  <div class="cloud-foot" id="cloudFoot"></div>',
      '</div>'
    ].join('');
    document.body.appendChild(el);
    document.getElementById('cloudName').value = (global.CircuitoLab && global.CircuitoLab.state && global.CircuitoLab.state.project)
      ? (global.CircuitoLab.state.project.name || '') : '';
    const u = account();
    document.getElementById('cloudAccount').innerHTML = u
      ? 'Conta <b>' + esc(u.email) + '</b>' + (serverReady() ? ' — sincronizando com o servidor' : ' — modo offline no navegador')
      : 'Entre na sua conta para guardar os projetos na nuvem.';
    document.getElementById('cloudFoot').textContent = serverReady()
      ? 'Projetos salvos no servidor PHP (SQLite) da sua conta. O arquivo baixado contém circuito, código, PCB e robôs.'
      : 'Salvo no navegador (modo offline). Rode serve.bat para guardar no servidor PHP.';

    const listEl = document.getElementById('cloudList');
    const render = function (all) {
      listEl.innerHTML = all && all.length ? all.map(itemHtml).join('') : emptyHtml();
      bindRows();
    };
    const bindRows = function () {
      Array.prototype.forEach.call(listEl.querySelectorAll('[data-cloud]'), function (btn) {
        if (btn.__bound) return;
        btn.__bound = true;
        btn.addEventListener('click', function () {
          const id = btn.closest('.cloud-item').getAttribute('data-id');
          if (btn.getAttribute('data-cloud') === 'open') {
            Promise.resolve(load(id)).then(function (p) {
              if (p && p.source && typeof api.onLoad === 'function') { api.onLoad(p); closePanel(); }
              else alert((p && p.error) || 'Projeto não encontrado.');
            });
          } else if (btn.getAttribute('data-cloud') === 'dl') {
            Promise.resolve(load(id)).then(function (p) {
              if (p && p.source) api.download(p);
              else alert((p && p.error) || 'Projeto não encontrado.');
            });
          } else if (btn.getAttribute('data-cloud') === 'del') {
            const p = get(id) || {};
            if (confirm('Excluir "' + (p.name || 'projeto') + '" da nuvem?')) {
              Promise.resolve(remove(id)).then(function (ok) {
                if (!ok && serverReady()) { alert('Não foi possível excluir no servidor.'); return; }
                refresh().then(function (all) { render(all); });
              });
            }
          }
        });
      });
    };
    bindRows();

    document.getElementById('cloudClose').addEventListener('click', closePanel);
    el.addEventListener('pointerdown', function (ev) { if (ev.target === el) closePanel(); });
    document.getElementById('cloudSaveBtn').addEventListener('click', function () {
      if (typeof api.onSaveRequest !== 'function') return;
      const name = document.getElementById('cloudName').value.trim();
      const rec = api.onSaveRequest(name);
      if (!rec) { alert('Nada para salvar.'); return; }
      Promise.resolve(save(rec)).then(function (res) {
        if (!res || !res.ok) {
          let msg = (res && res.error) || 'Falha ao salvar.';
          if (serverReady()) {
            msg += '\n\nSe persistir, abra /api/index.php?action=diag para conferir o servidor.';
          }
          alert(msg);
          return;
        }
        refresh().then(function (all) { render(all); });
      });
    });

    if (serverReady()) {
      refresh().then(function (all) { render(all); });
    }
  }

  function closePanel() {
    const el = document.getElementById('cloudPanel');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  const api = {
    KEY: KEY,
    list: list, get: get, save: save, remove: remove, clear: clear,
    refresh: refresh, load: load, server: serverReady, storageKey: storageKey,
    openPanel: openPanel, closePanel: closePanel,
    onLoad: null, onSaveRequest: null,
    download: function (p) {
      const data = JSON.stringify(p, null, 2);
      const name = String(p.name || 'projeto').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'projeto';
      const blob = new Blob([data], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name + '.circuitolab.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.parentNode.removeChild(a); }, 500);
    }
  };

  global.Cloud = api;
})(typeof window !== 'undefined' ? window : globalThis);
