/* CircuitoLab — MiniSQL: banco relacional pequeno, persistido no localStorage.
   Suporta o subconjunto usado pelo painel /admin:
   CREATE TABLE, INSERT, SELECT (WHERE/ORDER BY/LIMIT), UPDATE e DELETE. */
(function (global) {
  'use strict';

  const PREFIX = 'circuitolab.sql.';
  const TYPES = { text: 'TEXT', integer: 'INTEGER', real: 'REAL', numeric: 'NUMERIC', blob: 'BLOB' };

  function clone(v) {
    if (v === null || v === undefined) return v;
    return typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
  }
  function nowMs() { return Date.now(); }
  function uid() {
    return 'r' + nowMs().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function normName(n) { return String(n || '').replace(/[^\w$]+/g, '_'); }

  // Divide um comando por ';' respeitando strings e parênteses.
  function splitStatements(sql) {
    const out = [];
    let buf = '', q = null, depth = 0;
    for (let i = 0; i < sql.length; i++) {
      const c = sql[i];
      if (q) {
        buf += c;
        if (c === q) {
          if (sql[i + 1] === q) { buf += sql[++i]; } else q = null;
        }
        continue;
      }
      if (c === "'" || c === '"') { q = c; buf += c; continue; }
      if (c === '-' && sql[i + 1] === '-') { while (i < sql.length && sql[i] !== '\n') i++; buf += '\n'; continue; }
      if (c === '(') depth++;
      if (c === ')') depth = Math.max(0, depth - 1);
      if (c === ';' && depth === 0) { if (buf.trim()) out.push(buf.trim()); buf = ''; continue; }
      buf += c;
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  // Divide argumentos por vírgula no nível zero.
  function splitList(s) {
    const out = [];
    let buf = '', q = null, depth = 0;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) {
        buf += c;
        if (c === q) {
          if (s[i + 1] === q) { buf += s[++i]; } else q = null;
        }
        continue;
      }
      if (c === "'" || c === '"') { q = c; buf += c; continue; }
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (c === ',' && depth === 0) { out.push(buf.trim()); buf = ''; continue; }
      buf += c;
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  function parseValue(tok) {
    const s = String(tok).trim();
    if (!s) return null;
    if (/^null$/i.test(s)) return null;
    if (/^true$/i.test(s)) return 1;
    if (/^false$/i.test(s)) return 0;
    if (/^[+-]?\d+(\.\d+)?$/.test(s)) return Number(s);
    if ((s[0] === "'" && s[s.length - 1] === "'") || (s[0] === '"' && s[s.length - 1] === '"')) {
      return s.slice(1, -1).replace(/''/g, "'").replace(/""/g, '"');
    }
    if (/^[A-Za-z_][\w$]*$/.test(s)) return { col: s }; // referência a coluna
    return s;
  }

  function compare(a, b) {
    if (a === b) return 0;
    if (a === null || a === undefined) return -1;
    if (b === null || b === undefined) return 1;
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    const sa = String(a), sb = String(b);
    const na = Number(sa), nb = Number(sb);
    if (sa !== '' && sb !== '' && !isNaN(na) && !isNaN(nb)) return na - nb;
    return sa.localeCompare(sb);
  }

  function matchLike(value, pattern) {
    const rx = '^' + String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$';
    return new RegExp(rx, 'i').test(String(value === null || value === undefined ? '' : value));
  }

  // Avalia WHERE simples: col op valor [AND|OR ...], com parênteses externos opcionais.
  function compileWhere(text) {
    let s = String(text || '').trim();
    if (!s) return function () { return true; };
    if (s[0] === '(' && s[s.length - 1] === ')') s = s.slice(1, -1).trim();
    const tokens = [];
    let rest = s;
    const re = /^\s*([\w$.]+)\s*(>=|<=|!=|<>|=|>|<|LIKE|NOT\s+LIKE|IS\s+NOT|IS)\s*((?:'(?:[^']|'')*')|(?:"(?:[^"]|"")*")|[\w$.%+-]+)\s*(AND|OR)?/i;
    while (rest.trim()) {
      const m = re.exec(rest);
      if (!m) break;
      tokens.push({ col: m[1], op: m[2].toUpperCase().replace(/\s+/g, ' '), val: parseValue(m[3]), join: (m[4] || 'AND').toUpperCase() });
      rest = rest.slice(m[0].length);
    }
    return function (row) {
      if (!tokens.length) return true;
      let acc = null;
      tokens.forEach(function (t, i) {
        let a = row[t.col];
        if (t.col.indexOf('.') > 0) a = row[t.col.split('.').pop()];
        let b = t.val && t.val.col ? row[t.val.col] : t.val;
        let ok;
        switch (t.op) {
          case '=': ok = compare(a, b) === 0; break;
          case '!=': case '<>': ok = compare(a, b) !== 0; break;
          case '>': ok = compare(a, b) > 0; break;
          case '<': ok = compare(a, b) < 0; break;
          case '>=': ok = compare(a, b) >= 0; break;
          case '<=': ok = compare(a, b) <= 0; break;
          case 'LIKE': ok = matchLike(a, b); break;
          case 'NOT LIKE': ok = !matchLike(a, b); break;
          case 'IS': ok = b === null ? (a === null || a === undefined) : compare(a, b) === 0; break;
          case 'IS NOT': ok = b === null ? !(a === null || a === undefined) : compare(a, b) !== 0; break;
          default: ok = true;
        }
        if (i === 0) acc = ok;
        else if (t.join === 'OR') acc = acc || ok;
        else acc = acc && ok;
      });
      return !!acc;
    };
  }

  function DB(name) {
    this.name = normName(name || 'circuitolab');
    this.key = PREFIX + this.name;
    this.data = { tables: {}, version: 1, updated: 0 };
    this.load();
  }

  DB.prototype.load = function () {
    try {
      const raw = global.localStorage && global.localStorage.getItem(this.key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.tables) this.data = parsed;
      }
    } catch (e) { /* armazenamento indisponível: mantém em memória */ }
    return this;
  };

  DB.prototype.save = function () {
    this.data.updated = nowMs();
    try {
      global.localStorage.setItem(this.key, JSON.stringify(this.data));
      return true;
    } catch (e) { return false; }
  };

  DB.prototype.table = function (name, create) {
    const n = normName(name);
    if (!this.data.tables[n]) {
      if (!create) return null;
      this.data.tables[n] = { name: n, cols: [], rows: [], auto: 1 };
    }
    return this.data.tables[n];
  };

  DB.prototype.createTable = function (name, cols) {
    const n = normName(name);
    const list = (cols || []).map(function (c) {
      if (typeof c === 'string') return { name: normName(c), type: 'TEXT' };
      return { name: normName(c.name), type: String(c.type || 'TEXT').toUpperCase() };
    });
    const t = this.table(n, true);
    list.forEach(function (c) {
      if (!t.cols.some(function (x) { return x.name === c.name; })) t.cols.push(c);
    });
    if (!t.cols.some(function (x) { return x.name === '_id'; })) t.cols.unshift({ name: '_id', type: 'TEXT' });
    this.save();
    return t;
  };

  DB.prototype.insert = function (table, obj) {
    const t = this.table(table, true);
    const row = { _id: (obj && obj._id) || uid() };
    Object.keys(obj || {}).forEach(function (k) { row[normName(k)] = obj[k]; });
    t.rows.push(row);
    this.save();
    return clone(row);
  };

  DB.prototype.update = function (table, where, patch) {
    const t = this.table(table, false);
    if (!t) return 0;
    const test = typeof where === 'function' ? where : (typeof where === 'string' ? compileWhere(where) : function (r) { return r._id === where; });
    let n = 0;
    t.rows.forEach(function (r) {
      if (!test(r)) return;
      Object.keys(patch || {}).forEach(function (k) { r[normName(k)] = patch[k]; });
      n++;
    });
    if (n) this.save();
    return n;
  };

  DB.prototype.remove = function (table, where) {
    const t = this.table(table, false);
    if (!t) return 0;
    const test = typeof where === 'function' ? where : (typeof where === 'string' ? compileWhere(where) : function (r) { return r._id === where; });
    const before = t.rows.length;
    t.rows = t.rows.filter(function (r) { return !test(r); });
    const n = before - t.rows.length;
    if (n) this.save();
    return n;
  };

  DB.prototype.all = function (table) {
    const t = this.table(table, false);
    return t ? t.rows.map(clone) : [];
  };

  DB.prototype.count = function (table) {
    const t = this.table(table, false);
    return t ? t.rows.length : 0;
  };

  DB.prototype.drop = function (table) {
    delete this.data.tables[normName(table)];
    this.save();
  };

  DB.prototype.exec = function (sql) {
    const stmts = splitStatements(String(sql || ''));
    const results = [];
    let last = { rows: [], changes: 0, statement: '' };
    for (let i = 0; i < stmts.length; i++) {
      last = this._execOne(stmts[i]);
      results.push(last);
    }
    if (stmts.length) this.save();
    return stmts.length === 1 ? last : { results: results, rows: last.rows, changes: last.changes, statement: 'multiple' };
  };

  DB.prototype._execOne = function (sql) {
    const s = sql.replace(/--[^\n]*/g, ' ').trim().replace(/\s+/g, ' ');
    let m;
    if ((m = /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w$]+)\s*\((.*)\)$/i.exec(s))) {
      const cols = splitList(m[2]).map(function (c) {
        const parts = c.trim().split(/\s+/);
        return { name: parts[0], type: (parts[1] || 'TEXT').toUpperCase() };
      });
      this.createTable(m[1], cols);
      return { rows: [], changes: 0, statement: 'create', table: normName(m[1]) };
    }
    if ((m = /^INSERT\s+INTO\s+([\w$]+)\s*(?:\(([^)]*)\))?\s*VALUES\s*\((.*)\)$/i.exec(s))) {
      const t = this.table(m[1], true);
      const names = m[2] ? splitList(m[2]).map(normName) : t.cols.map(function (c) { return c.name; }).filter(function (n) { return n !== '_id'; });
      const vals = splitList(m[3]).map(parseValue);
      const row = {};
      names.forEach(function (n, i) { row[n] = vals[i] === undefined ? null : vals[i]; });
      const ins = this.insert(m[1], row);
      return { rows: [ins], changes: 1, statement: 'insert', table: normName(m[1]) };
    }
    if ((m = /^SELECT\s+(.+?)\s+FROM\s+([\w$]+)(?:\s+WHERE\s+(.+?))?(?:\s+ORDER\s+BY\s+([\w$]+)(?:\s+(ASC|DESC))?)?(?:\s+LIMIT\s+(\d+))?$/i.exec(s))) {
      const t = this.table(m[2], false);
      if (!t) throw new Error('Tabela não encontrada: ' + m[2]);
      let rows = t.rows.slice();
      if (m[3]) {
        const test = compileWhere(m[3]);
        rows = rows.filter(test);
      }
      if (m[4]) {
        const col = normName(m[4]), dir = (m[5] || 'ASC').toUpperCase() === 'DESC' ? -1 : 1;
        rows.sort(function (a, b) { return compare(a[col], b[col]) * dir; });
      }
      if (m[6]) rows = rows.slice(0, parseInt(m[6], 10));
      const cols = String(m[1]).trim();
      let out = rows;
      if (cols !== '*' && cols.toUpperCase() !== 'COUNT(*)') {
        const names = splitList(cols).map(function (c) {
          const mm = /([\w$]+)(?:\s+AS\s+([\w$]+))?$/i.exec(c.trim());
          return { col: normName(mm ? mm[1] : c), as: normName(mm && mm[2] ? mm[2] : (mm ? mm[1] : c)) };
        });
        out = rows.map(function (r) {
          const o = {};
          names.forEach(function (n) { o[n.as] = r[n.col]; });
          return o;
        });
      }
      if (cols.toUpperCase() === 'COUNT(*)' || /^COUNT\(\*\)/i.test(cols)) {
        return { rows: [{ count: rows.length }], changes: 0, statement: 'select', table: normName(m[2]) };
      }
      return { rows: out.map(clone), changes: 0, statement: 'select', table: normName(m[2]) };
    }
    if ((m = /^UPDATE\s+([\w$]+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/i.exec(s))) {
      const patch = {};
      splitList(m[2]).forEach(function (pair) {
        const mm = /^([\w$]+)\s*=\s*(.+)$/.exec(pair.trim());
        if (mm) patch[normName(mm[1])] = parseValue(mm[2]);
      });
      const n = this.update(m[1], m[3] ? compileWhere(m[3]) : function () { return true; }, patch);
      return { rows: [], changes: n, statement: 'update', table: normName(m[1]) };
    }
    if ((m = /^DELETE\s+FROM\s+([\w$]+)(?:\s+WHERE\s+(.+))?$/i.exec(s))) {
      const n = this.remove(m[1], m[2] ? compileWhere(m[2]) : function () { return true; });
      return { rows: [], changes: n, statement: 'delete', table: normName(m[1]) };
    }
    if ((m = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([\w$]+)$/i.exec(s))) {
      this.drop(m[1]);
      return { rows: [], changes: 1, statement: 'drop', table: normName(m[1]) };
    }
    if (/^(PRAGMA|BEGIN|COMMIT|ROLLBACK)/i.test(s)) return { rows: [], changes: 0, statement: 'noop' };
    throw new Error('SQL não suportado: ' + s.slice(0, 80));
  };

  DB.prototype.schema = function () {
    const self = this;
    return Object.keys(this.data.tables).map(function (n) {
      return { name: n, cols: self.data.tables[n].cols, rows: self.data.tables[n].rows.length };
    });
  };

  function open(name) { return new DB(name); }

  global.MiniSQL = {
    open: open,
    DB: DB,
    splitStatements: splitStatements,
    list: function () {
      const out = [];
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.indexOf(PREFIX) === 0) out.push(k.slice(PREFIX.length));
        }
      } catch (e) { /* ignore */ }
      return out;
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
