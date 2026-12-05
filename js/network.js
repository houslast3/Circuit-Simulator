/* CircuitoLab — rede virtual: roteador Wi-Fi com DHCP, HTTP local, Wi-Fi/Ethernet,
   broker MQTT, hub WebSocket e barramento de rádio (nRF24/LoRa/ESP-NOW)
   compartilhado entre dispositivos. */
(function (global) {
  'use strict';

  function now() { return Date.now(); }

  function parseUrl(url, defaultHost) {
    let s = String(url || '').trim();
    if (!/^https?:\/\//i.test(s)) {
      if (/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/|$)/i.test(s)) s = 'http://' + s;
      else s = 'http://' + (defaultHost || '192.168.4.100') + (s.charAt(0) === '/' ? s : '/' + s);
    }
    const m = /^https?:\/\/([^\/:]+)(?::(\d+))?(\/[^?#]*)?(?:\?([^#]*))?/i.exec(s);
    if (!m) return null;
    const query = {};
    (m[4] || '').split('&').forEach(function (kv) {
      if (!kv) return;
      const i = kv.indexOf('=');
      const k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i));
      query[k] = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' '));
    });
    return {
      url: s, host: m[1], port: parseInt(m[2] || '80', 10),
      path: m[3] || '/', query: query
    };
  }

  function parseWsUrl(url) {
    let s = String(url || '').trim();
    if (!/^wss?:\/\//i.test(s)) s = 'ws://' + s;
    const m = /^wss?:\/\/([^\/:]+)(?::(\d+))?(\/[^?#]*)?/i.exec(s);
    if (!m) return null;
    return { url: s, host: m[1], port: parseInt(m[2] || '81', 10), path: m[3] || '/' };
  }

  function gatewayPrefix(gw) {
    const s = String(gw || '192.168.4.1').split('.');
    if (s.length !== 4) return '192.168.4.';
    return s[0] + '.' + s[1] + '.' + s[2] + '.';
  }

  /* Wildcards MQTT: '+' = um nível, '#' = todos os níveis restantes. */
  function topicMatch(filter, topic) {
    const f = String(filter || '').split('/');
    const t = String(topic || '').split('/');
    for (let i = 0; i < f.length; i++) {
      if (f[i] === '#') return true;
      if (i >= t.length) return false;
      if (f[i] === '+' || f[i] === t[i]) continue;
      return false;
    }
    return f.length === t.length;
  }

  function World() {
    this.routers = {};
    this.services = {};
    this.devices = {};
    this.events = [];
    this.radioPackets = [];
    this.radioInbox = {};
    this.radioListeners = [];
    this.mqttBrokers = {};
    this.wsHubs = {};
    this.time = 0;
    this.seq = 1;
    // Nenhuma rede nasce pronta: a lista mostra apenas o que o usuário criou
    // (formulário do painel) ou o que o firmware de um dispositivo criou
    // (WiFi.softAP) / pediu para entrar (WiFi.begin).
  }

  World.prototype.log = function (type, msg, extra) {
    const ev = Object.assign({ t: now(), type: type, msg: msg }, extra || {});
    this.events.push(ev);
    if (this.events.length > 400) this.events.shift();
    return ev;
  };

  World.prototype.addRouter = function (ssid, pass, opts) {
    opts = opts || {};
    let r = this.routers[ssid];
    if (!r) {
      const gw = opts.gateway || '192.168.4.1';
      r = {
        ssid: ssid, pass: pass || '', gateway: gw, prefix: gatewayPrefix(gw),
        clients: {}, nextIp: 100, created: now(), owner: opts.owner || null,
        ap: opts.ap !== false, note: opts.note || '',
        hostname: opts.hostname || String(ssid).toLowerCase().replace(/[^a-z0-9]+/g, '')
      };
      this.routers[ssid] = r;
      this.log('wifi', (r.ap ? 'AP "' : 'Rede "') + ssid + '" ativo em ' + r.gateway);
    } else {
      if (opts.owner) r.owner = opts.owner;
      if (opts.ap !== undefined) r.ap = !!opts.ap;
      if (opts.gateway && opts.gateway !== r.gateway) {
        r.gateway = opts.gateway;
        r.prefix = gatewayPrefix(opts.gateway);
      }
      if (pass !== undefined && pass !== null && pass !== '') r.pass = String(pass);
    }
    return r;
  };

  World.prototype.stopRouter = function (ssid, owner) {
    const r = this.routers[ssid];
    if (!r) return false;
    if (owner && r.owner && String(r.owner) !== String(owner)) return false;
    const self = this;
    Object.keys(r.clients).forEach(function (ip) {
      const c = r.clients[ip];
      const d = self.devices[c.device];
      if (d && d.router === ssid) delete self.devices[c.device];
    });
    delete this.routers[ssid];
    this.log('wifi', 'Rede "' + ssid + '" encerrada');
    return true;
  };

  World.prototype.connect = function (deviceId, ssid, pass, opts) {
    opts = opts || {};
    if (!ssid) return { ok: false, ip: '0.0.0.0', reason: 'SSID vazio' };
    let r = this.routers[ssid];
    if (!r) {
      // O programa pediu uma rede que ainda não existia (WiFi.begin). Ela passa
      // a existir a partir daqui — antes disso não aparecia em lugar nenhum.
      r = this.addRouter(ssid, pass, { ap: false, note: 'criada ao conectar' });
      this.log('wifi', 'Rede "' + ssid + '" criada por ' + deviceId);
    }
    if (r.pass && pass !== r.pass) {
      this.log('wifi', deviceId + ' senha incorreta em "' + ssid + '"');
      return { ok: false, ip: '0.0.0.0', reason: 'senha incorreta' };
    }
    let dev = Object.keys(r.clients).filter(function (k) { return r.clients[k].device === deviceId; })[0];
    if (dev) return { ok: true, ip: dev, ssid: ssid, gateway: r.gateway };
    const prefix = r.prefix || gatewayPrefix(r.gateway);
    let ip = prefix + (r.nextIp++);
    for (let guard = 0; guard < 200 && (r.clients[ip] || ip === r.gateway); guard++) ip = prefix + (r.nextIp++);
    const hostname = opts.hostname || String(deviceId).toLowerCase();
    r.clients[ip] = { device: deviceId, since: now(), hostname: hostname };
    this.devices[deviceId] = { ip: ip, ssid: ssid, router: ssid, hostname: hostname };
    this.log('wifi', deviceId + ' conectado a "' + ssid + '" — DHCP ' + ip);
    return { ok: true, ip: ip, ssid: ssid, gateway: r.gateway };
  };

  World.prototype.connectByIp = function (deviceId, ip, ssid, opts) {
    const r = this.routers[ssid];
    if (!r) return this.connect(deviceId, ssid, undefined, opts);
    if (r.clients[ip]) return { ok: false, ip: ip, reason: 'IP em uso' };
    const hostname = (opts && opts.hostname) || String(deviceId).toLowerCase();
    r.clients[ip] = { device: deviceId, since: now(), hostname: hostname };
    this.devices[deviceId] = { ip: ip, ssid: ssid, router: ssid, hostname: hostname };
    this.log('wifi', deviceId + ' conectado a "' + ssid + '" — IP fixo ' + ip);
    return { ok: true, ip: ip, ssid: ssid, gateway: r.gateway };
  };

  World.prototype.disconnect = function (deviceId) {
    const d = this.devices[deviceId];
    if (!d) return;
    const r = this.routers[d.router];
    if (r) delete r.clients[d.ip];
    delete this.devices[deviceId];
    this.log('wifi', deviceId + ' desconectado');
  };

  World.prototype.clientsOf = function (ssid) {
    const r = this.routers[ssid];
    if (!r) return [];
    return Object.keys(r.clients).map(function (ip) { return Object.assign({ ip: ip }, r.clients[ip]); });
  };

  World.prototype.routerOf = function (deviceId) {
    const d = this.devices[deviceId];
    return d ? this.routers[d.router] || null : null;
  };

  World.prototype.publish = function (ip, port, handler, meta) {
    const key = ip + ':' + port;
    this.services[key] = { handler: handler, meta: meta || {}, since: now() };
    this.log('http', 'Servidor HTTP publicado em http://' + key);
    return key;
  };
  World.prototype.unpublish = function (ip, port) { delete this.services[ip + ':' + port]; };

  World.prototype.resolveHost = function (host) {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
    const h = String(host).toLowerCase().replace(/\.local$/, '');
    const self = this;
    const keys = Object.keys(this.devices);
    const found = keys.filter(function (k) {
      const d = self.devices[k];
      return k.toLowerCase() === h || (d.hostname || '').toLowerCase() === h;
    })[0];
    if (found) return this.devices[found].ip;
    const rkeys = Object.keys(this.routers);
    for (let i = 0; i < rkeys.length; i++) {
      const r = this.routers[rkeys[i]];
      const name = String(r.ssid).toLowerCase().replace(/[^a-z0-9]+/g, '');
      if (name && (name === h || String(r.hostname || '') === h)) return r.gateway;
    }
    if (/(localhost|circuitolab|router|gateway)/.test(h)) return '192.168.4.1';
    return host;
  };

  World.prototype.httpSync = function (req) {
    const t0 = now();
    const u = parseUrl(req.url, req.fromIp || '192.168.4.100');
    if (!u) return { status: 400, body: 'URL inválida', headers: {} };
    const ip = this.resolveHost(u.host);
    const svc = this.services[ip + ':' + u.port] || this.services[ip + ':80'];
    if (!svc) {
      this.log('http', (req.method || 'GET') + ' ' + u.url + ' → 404 (sem servidor em ' + ip + ')');
      return { status: 404, body: '404 — nenhum servidor em ' + ip + ':' + u.port + '\nServiços: ' + (Object.keys(this.services).join(', ') || '(nenhum)'), headers: { 'content-type': 'text/plain' }, ms: now() - t0 };
    }
    const query = Object.assign({}, u.query, req.query || {});
    const r = svc.handler({
      method: (req.method || 'GET').toUpperCase(), host: ip, port: u.port, path: u.path,
      url: u.url, query: query, headers: req.headers || {}, body: req.body || '', fromIp: req.fromIp || '192.168.4.2'
    }) || { status: 200, body: '' };
    r.ms = now() - t0;
    this.log('http', (req.method || 'GET') + ' ' + u.path + (Object.keys(query).length ? '?' + Object.keys(query).map(function (k) { return k + '=' + query[k]; }).join('&') : '') + ' → ' + r.status + ' (' + r.body.length + ' B)');
    return r;
  };

  World.prototype.http = function (url, opts) {
    const self = this;
    return new Promise(function (resolve) {
      const r = self.httpSync(Object.assign({ url: url, method: 'GET' }, opts || {}));
      resolve({ ok: r.status < 400, status: r.status, headers: r.headers || {}, text: function () { return Promise.resolve(r.body || ''); }, body: r.body || '' });
    });
  };

  /* ------------------------------- MQTT -------------------------------- */
  World.prototype.mqttBroker = function (host, port) {
    const ip = this.resolveHost(host || 'broker.local');
    const p = parseInt(port || 1883, 10);
    const key = ip + ':' + p;
    if (!this.mqttBrokers[key]) {
      this.mqttBrokers[key] = {
        key: key, ip: ip, port: p, clients: {}, retained: {},
        log: [], seq: 1, created: now()
      };
      this.log('mqtt', 'Broker MQTT ativo em ' + key);
    }
    return this.mqttBrokers[key];
  };

  World.prototype.startMqtt = function (host, port) { return this.mqttBroker(host, port); };

  World.prototype.mqttFindClient = function (clientId) {
    const keys = Object.keys(this.mqttBrokers);
    for (let i = 0; i < keys.length; i++) {
      const b = this.mqttBrokers[keys[i]];
      if (b.clients[clientId]) return { b: b, c: b.clients[clientId] };
    }
    return null;
  };

  World.prototype.mqttConnect = function (opts) {
    opts = opts || {};
    const b = this.mqttBroker(opts.host || 'broker.local', opts.port || 1883);
    const clientId = String(opts.clientId || ('mqtt' + (this.seq++)));
    const old = b.clients[clientId];
    const c = old || { id: clientId, inbox: [], subs: [], connected: false };
    c.connected = true;
    c.fromIp = opts.fromIp || c.fromIp || '';
    c.user = opts.user || '';
    c.connectedAt = now();
    if (!old) c.inbox = [];
    b.clients[clientId] = c;
    this.log('mqtt', clientId + ' conectou em ' + b.key);
    return { ok: true, key: b.key, broker: b, clientId: clientId };
  };

  World.prototype.mqttDisconnect = function (clientId) {
    const f = this.mqttFindClient(clientId);
    if (!f) return false;
    f.c.connected = false;
    f.c.subs = [];
    delete f.b.clients[clientId];
    this.log('mqtt', clientId + ' desconectou de ' + f.b.key);
    return true;
  };

  World.prototype.mqttSubscribe = function (clientId, filter) {
    const f = this.mqttFindClient(clientId);
    if (!f) return false;
    const topic = String(filter || '#');
    if (f.c.subs.indexOf(topic) < 0) f.c.subs.push(topic);
    Object.keys(f.b.retained).forEach(function (t) {
      if (!topicMatch(topic, t)) return;
      f.c.inbox.push({ topic: t, payload: f.b.retained[t], retain: true, t: now() });
    });
    this.log('mqtt', clientId + ' assinou ' + topic);
    return true;
  };

  World.prototype.mqttUnsubscribe = function (clientId, filter) {
    const f = this.mqttFindClient(clientId);
    if (!f) return false;
    f.c.subs = f.c.subs.filter(function (s) { return s !== String(filter); });
    return true;
  };

  World.prototype.mqttPublish = function (clientId, topic, payload, retain) {
    const t = String(topic || '');
    const body = payload === undefined || payload === null ? '' : String(payload);
    let ok = false;
    const self = this;
    Object.keys(this.mqttBrokers).forEach(function (key) {
      const b = self.mqttBrokers[key];
      if (!b.clients[clientId]) return;
      ok = true;
      const msg = { topic: t, payload: body, retain: !!retain, from: clientId, t: now() };
      b.log.push(msg);
      if (b.log.length > 300) b.log.shift();
      if (retain) b.retained[t] = body;
      Object.keys(b.clients).forEach(function (cid) {
        const c = b.clients[cid];
        if (!c.connected) return;
        if (c.subs.some(function (f) { return topicMatch(f, t); })) {
          c.inbox.push({ topic: t, payload: body, retain: !!retain, from: clientId, t: now() });
        }
      });
      self.log('mqtt', clientId + ' publicou ' + t + ' = ' + body);
    });
    return ok;
  };

  World.prototype.mqttMessages = function (clientId) {
    const out = [];
    const keys = Object.keys(this.mqttBrokers);
    for (let i = 0; i < keys.length; i++) {
      const c = this.mqttBrokers[keys[i]].clients[clientId];
      if (c && c.inbox.length) out.push.apply(out, c.inbox.splice(0));
    }
    return out;
  };

  /* ----------------------------- WebSocket ----------------------------- */
  World.prototype.wsHub = function (host, port) {
    const ip = this.resolveHost(host || 'ws.local');
    const p = parseInt(port || 81, 10);
    const key = ip + ':' + p;
    if (!this.wsHubs[key]) {
      this.wsHubs[key] = { key: key, ip: ip, port: p, clients: {}, server: null, log: [], seq: 1, created: now() };
      this.log('ws', 'Hub WebSocket em ws://' + key);
    }
    return this.wsHubs[key];
  };

  World.prototype.wsServe = function (host, port, handlers) {
    const h = this.wsHub(host, port);
    h.server = Object.assign(h.server || {}, handlers || {});
    this.log('ws', 'Servidor WebSocket escutando ws://' + h.key);
    return h;
  };

  World.prototype.wsConnect = function (url, opts) {
    opts = opts || {};
    const u = parseWsUrl(url);
    if (!u) return { ok: false, reason: 'URL WebSocket inválida' };
    const h = this.wsHub(u.host, u.port);
    const id = 'ws' + (h.seq++);
    const c = {
      id: id, path: u.path, url: u.url, fromIp: opts.fromIp || '192.168.4.2',
      inbox: [], open: true, since: now()
    };
    h.clients[id] = c;
    h.log.push({ type: 'open', id: id, t: now() });
    if (h.log.length > 200) h.log.shift();
    if (h.server && typeof h.server.onOpen === 'function') {
      try { h.server.onOpen({ id: id, num: Object.keys(h.clients).indexOf(id), fromIp: c.fromIp, path: c.path }); } catch (e) {}
    }
    this.log('ws', id + ' conectou em ' + u.url);
    return { ok: true, id: id, key: h.key, hub: h };
  };

  World.prototype.wsFind = function (clientId) {
    const keys = Object.keys(this.wsHubs);
    for (let i = 0; i < keys.length; i++) {
      const h = this.wsHubs[keys[i]];
      if (h.clients[clientId]) return { h: h, c: h.clients[clientId] };
    }
    return null;
  };

  World.prototype.wsClose = function (clientId) {
    const f = this.wsFind(clientId);
    if (!f) return false;
    const num = Object.keys(f.h.clients).indexOf(clientId);
    delete f.h.clients[clientId];
    f.h.log.push({ type: 'close', id: clientId, t: now() });
    if (f.h.server && typeof f.h.server.onClose === 'function') {
      try { f.h.server.onClose({ id: clientId, num: num }); } catch (e) {}
    }
    this.log('ws', clientId + ' fechou');
    return true;
  };

  World.prototype.wsSend = function (clientId, data) {
    const f = this.wsFind(clientId);
    if (!f) return false;
    const text = String(data === undefined || data === null ? '' : data);
    f.h.log.push({ type: 'msg', id: clientId, data: text, t: now() });
    if (f.h.log.length > 200) f.h.log.shift();
    if (f.h.server && typeof f.h.server.onMessage === 'function') {
      const num = Object.keys(f.h.clients).indexOf(clientId);
      try { f.h.server.onMessage({ id: clientId, num: num, fromIp: f.c.fromIp, data: text }); } catch (e) {}
    }
    Object.keys(f.h.clients).forEach(function (id) {
      if (id === clientId) return;
      const c = f.h.clients[id];
      if (!c.open) return;
      c.inbox.push({ type: 'message', from: clientId, data: text, t: now() });
    });
    return true;
  };

  World.prototype.wsBroadcast = function (host, port, data) {
    const h = this.wsHub(host, port);
    const text = String(data === undefined || data === null ? '' : data);
    h.log.push({ type: 'broadcast', data: text, t: now() });
    if (h.log.length > 200) h.log.shift();
    Object.keys(h.clients).forEach(function (id) {
      const c = h.clients[id];
      if (!c.open) return;
      c.inbox.push({ type: 'message', from: 'server', data: text, t: now() });
    });
    this.log('ws', 'broadcast em ' + h.key + ': ' + text);
    return Object.keys(h.clients).length;
  };

  World.prototype.wsSendTo = function (clientId, data) {
    const f = this.wsFind(clientId);
    if (!f) return false;
    f.c.inbox.push({ type: 'message', from: 'server', data: String(data === undefined ? '' : data), t: now() });
    return true;
  };

  World.prototype.wsMessages = function (clientId) {
    const f = this.wsFind(clientId);
    if (!f) return [];
    return f.c.inbox.splice(0);
  };

  World.prototype.wsClients = function (host, port) {
    const h = this.wsHub(host, port);
    return Object.keys(h.clients).map(function (id) {
      const c = h.clients[id];
      return { id: id, fromIp: c.fromIp, path: c.path, since: c.since, open: c.open };
    });
  };

  /* ---------------- rádio ---------------- */
  World.prototype.radioSend = function (pkt) {
    const p = Object.assign({ id: this.seq++, t: now() }, pkt);
    if (p.payload && p.payload.length > (p.maxLen || 32)) p.payload = p.payload.slice(0, p.maxLen || 32);
    this.radioPackets.push(p);
    if (this.radioPackets.length > 300) this.radioPackets.shift();
    const addr = String(p.address || 'base');
    if (!this.radioInbox[addr]) this.radioInbox[addr] = [];
    this.radioInbox[addr].push(p);
    if (this.radioInbox[addr].length > 60) this.radioInbox[addr].shift();
    this.radioListeners.forEach(function (fn) { try { fn(p); } catch (e) {} });
    this.log('radio', p.from + ' → ' + addr + ' [' + (p.channel || 76) + '] ' + JSON.stringify(p.payload));
    return p;
  };
  World.prototype.radioPoll = function (address, channel) {
    const addr = String(address || 'base');
    const list = this.radioInbox[addr] || [];
    const i = list.findIndex(function (p) { return !channel || !p.channel || p.channel === channel; });
    if (i < 0) return null;
    return list.splice(i, 1)[0];
  };
  World.prototype.radioPeek = function (address, channel) {
    const list = this.radioInbox[String(address || 'base')] || [];
    return list.some(function (p) { return !channel || !p.channel || p.channel === channel; });
  };
  World.prototype.radioOff = function (listener) {
    const i = this.radioListeners.indexOf(listener);
    if (i >= 0) this.radioListeners.splice(i, 1);
    return i >= 0;
  };

  World.prototype.summary = function () {
    const self = this;
    return {
      routers: Object.keys(this.routers).map(function (k) {
        const r = self.routers[k];
        return {
          ssid: r.ssid, gateway: r.gateway, owner: r.owner, ap: !!r.ap,
          hostname: r.hostname, pass: r.pass,
          clients: Object.keys(r.clients).map(function (ip) {
            return { ip: ip, device: r.clients[ip].device, hostname: r.clients[ip].hostname, since: r.clients[ip].since };
          })
        };
      }),
      services: Object.keys(this.services),
      servicesDetail: Object.keys(this.services).map(function (key) {
        const s = self.services[key];
        return { key: key, ip: s.ip, port: s.port, ref: (s.meta && s.meta.ref) || null, kind: (s.meta && s.meta.kind) || 'http' };
      }),
      mqtt: Object.keys(this.mqttBrokers).map(function (key) {
        const b = self.mqttBrokers[key];
        return {
          key: key, ip: b.ip, port: b.port,
          clients: Object.keys(b.clients).map(function (id) {
            return { id: id, fromIp: b.clients[id].fromIp, subs: b.clients[id].subs.slice(), connected: b.clients[id].connected };
          }),
          retained: Object.keys(b.retained).length,
          messages: b.log.length
        };
      }),
      ws: Object.keys(this.wsHubs).map(function (key) {
        const h = self.wsHubs[key];
        return {
          key: key, ip: h.ip, port: h.port, server: !!h.server,
          clients: Object.keys(h.clients).map(function (id) {
            return { id: id, fromIp: h.clients[id].fromIp, open: h.clients[id].open };
          })
        };
      }),
      devices: Object.assign({}, this.devices),
      radioPackets: this.radioPackets.length,
      events: this.events.slice(-30)
    };
  };

  global.NET = {
    World: World,
    createWorld: function () { return new World(); },
    parseUrl: parseUrl,
    parseWsUrl: parseWsUrl,
    topicMatch: topicMatch
  };
})(typeof window !== 'undefined' ? window : globalThis);
