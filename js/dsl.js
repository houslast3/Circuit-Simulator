/* CircuitoLab — DSL de projeto: project/place/net/rules, validação e netlist. */
(function (global) {
  'use strict';
  const C = global.CATALOG;

  const POWER_RE = /^(GND|GNDA|GNDD|AGND|VCC|VDD|VBUS|VSYS|VIN|VM|VMOT|3V3|3\.3V|5V|12V|VBAT|B\+|V\+|V-|V\-|PWR|RAW|HV|LV)/i;

  function parseNumber(txt) {
    if (txt === undefined || txt === null || txt === '') return NaN;
    let s = String(txt).trim().replace(',', '.').replace(/\s+/g, '');
    const m = /^(-?\d+(?:\.\d+)?)([pnuµmkKMGT]?)(\d*)$/.exec(s);
    if (!m) return NaN;
    const base = parseFloat(m[1]);
    const suf = m[2];
    const rest = m[3];
    let mult = 1;
    if (suf === 'p') mult = 1e-12;
    else if (suf === 'n') mult = 1e-9;
    else if (suf === 'u' || suf === 'µ') mult = 1e-6;
    else if (suf === 'm') mult = 1e-3;
    else if (suf === 'k' || suf === 'K') mult = 1e3;
    else if (suf === 'M') mult = 1e6;
    else if (suf === 'G') mult = 1e9;
    else if (suf === 'T') mult = 1e12;
    if (suf && rest) {
      const extra = parseFloat(base.toString().split('.')[0] + '.' + rest);
      return extra * mult;
    }
    return base * mult;
  }

  function fmtValue(v, kind) {
    if (v === undefined || v === null || isNaN(v)) return '';
    if (kind === 'capacitor' || kind === 'inductor') {
      if (v >= 1e-6) return +(v * 1e6).toFixed(3) + 'uF';
      if (v >= 1e-9) return +(v * 1e9).toFixed(2) + 'nF';
      return +(v * 1e12).toFixed(1) + 'pF';
    }
    if (v >= 1e6) return +(v / 1e6).toFixed(2) + 'MΩ';
    if (v >= 1e3) return +(v / 1e3).toFixed(v % 1000 === 0 ? 0 : 2) + 'kΩ';
    return +v.toFixed(v < 1 ? 3 : 1) + 'Ω';
  }

  function stripComments(line) {
    let out = '';
    let inStr = false, q = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inStr) {
        out += ch;
        if (ch === q && line[i - 1] !== '\\') inStr = false;
      } else if (ch === '"' || ch === "'") {
        inStr = true; q = ch; out += ch;
      } else if (ch === '#') {
        break;
      } else if (ch === '/' && line[i + 1] === '/') {
        break;
      } else {
        out += ch;
      }
    }
    return out;
  }

  function splitWS(s) {
    return s.trim().split(/[\s,]+/).filter(Boolean);
  }

  function normalizeRef(s) { return String(s || '').toUpperCase(); }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : (isNaN(v) ? 0 : v)); }

  function parse(source) {
    const project = {
      name: 'Novo projeto', w: 100, h: 70,
      rules: { clearance: 0.2, trace: 0.25, via: 0.6, edge: 1.0 },
      pinStates: {},
      env: {},
      parts: [], nets: [], errors: [], warnings: []
    };
    const partByRef = {};
    const netsByName = {};
    const rawNets = [];
    const lines = String(source || '').split(/\r?\n/);

    function err(line, msg) { project.errors.push({ line: line + 1, msg: msg }); }
    function warn(line, msg) { project.warnings.push({ line: line + 1, msg: msg }); }

    lines.forEach(function (raw, idx) {
      const line = stripComments(raw).trim();
      if (!line) return;
      try {
        const head = line.match(/^([a-zA-Z_]+)\b(.*)$/);
        if (!head) { err(idx, 'Linha não reconhecida: ' + line); return; }
        const cmd = head[1].toLowerCase();
        const rest = head[2].trim();

        if (cmd === 'project' || cmd === 'board') {
          let name = null, dims = null;
          const quoted = /^(?:"([^"]*)"|'([^']*)'|(\S+))\s+(.+)$/.exec(rest);
          if (quoted) {
            name = quoted[1] !== undefined ? quoted[1] : (quoted[2] !== undefined ? quoted[2] : quoted[3]);
            dims = quoted[4].trim();
            // nome vazio entre aspas não deve engolir as dimensões
            if (!dims && /^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/i.test(name)) { dims = name; name = null; }
          }
          if (!name && !dims) { err(idx, 'Dimensões inválidas. Use project "Nome" 120x80'); return; }
          if (!dims) {
            // formato antigo: project 120x80
            if (name && /^\d+(?:\.\d+)?x\d+(?:\.\d+)?$/i.test(name)) { dims = name; name = null; }
          }
          const dm = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)$/i.exec(String(dims || '').replace(/[,\s]+/g, ''));
          if (!dm) { err(idx, 'Dimensões inválidas. Use project "Nome" 120x80'); return; }
          project.name = name || (cmd === 'project' ? 'Projeto sem nome' : 'Placa');
          project.w = parseFloat(dm[1]);
          project.h = parseFloat(dm[2]);
          if (project.w < 20 || project.h < 20 || project.w > 500 || project.h > 500) {
            warn(idx, 'Dimensões fora da faixa usual (20–500 mm): ' + project.w + '×' + project.h + ' mm');
          }
          return;
        }

        if (cmd === 'rules') {
          const toks = splitWS(rest);
          toks.forEach(function (t) {
            const m = /^(\w+)=(.+)$/.exec(t);
            if (!m) return;
            const k = m[1].toLowerCase(), v = parseFloat(m[2].replace(',', '.'));
            if (!isNaN(v)) {
              if (k === 'clearance') project.rules.clearance = v;
              else if (k === 'trace' || k === 'width') project.rules.trace = v;
              else if (k === 'via') project.rules.via = v;
              else if (k === 'edge') project.rules.edge = v;
            }
          });
          return;
        }

        if (cmd === 'place') {
          const toks = splitWS(rest);
          if (toks.length < 4) { err(idx, 'Uso: place REF TIPO at X,Y rot 0 value 10k color red'); return; }
          const ref = normalizeRef(toks[0]);
          const typeId = toks[1];
          let i = 2;
          if ((toks[i] || '').toLowerCase() === 'at') i++;
          let x, y;
          const at = (toks[i] || '').match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/);
          if (at) { x = parseFloat(at[1]); y = parseFloat(at[2]); i++; }
          else { x = parseFloat(toks[i++]); y = parseFloat(toks[i++]); }
          if (isNaN(x) || isNaN(y)) { err(idx, 'Coordenadas inválidas para ' + ref); return; }
          let rot = 0, value = null, color = null;
          while (i < toks.length) {
            const k = (toks[i] || '').toLowerCase();
            if (k === 'rot' || k === 'rotation') { rot = parseFloat(toks[i + 1]) || 0; i += 2; }
            else if (k === 'value') { value = toks[i + 1]; i += 2; }
            else if (k === 'color' || k === 'cor') { color = (toks[i + 1] || '').toLowerCase(); i += 2; }
            else i++;
          }
          if (!C.get(typeId)) { err(idx, 'Componente desconhecido: ' + typeId); return; }
          if (partByRef[ref]) { err(idx, 'Referência duplicada: ' + ref); return; }
          rot = ((Math.round(rot / 90) * 90) % 360 + 360) % 360;
          const part = C.get(typeId);
          const inst = {
            ref: ref, type: typeId, x: x, y: y, rot: rot,
            value: value !== null ? value : (part.defaultValue || null),
            color: color || (typeId.indexOf('LED') === 0 ? (part.defaultValue || 'red') : null),
            part: part
          };
          // normaliza caracteres especiais
          const cat = part;
          if (inst.color === 'azul') inst.color = 'blue';
          if (inst.color === 'verde') inst.color = 'green';
          if (inst.color === 'vermelho') inst.color = 'red';
          if (inst.color === 'amarelo') inst.color = 'yellow';
          if (inst.color === 'branco') inst.color = 'white';
          if (value) inst.valueNum = parseNumber(value);
          project.parts.push(inst);
          partByRef[ref] = inst;
          return;
        }

        if (cmd === 'net' || cmd === 'wire' || cmd === 'connect') {
          const toks = splitWS(rest);
          const name = toks.shift();
          if (!name) { err(idx, 'Rede sem nome.'); return; }
          if (!/^[A-Za-z0-9_+\-]+$/.test(name)) { err(idx, 'Nome de rede inválido: ' + name); return; }
          if (!toks.length) { err(idx, 'Rede ' + name + ' sem pinos.'); return; }
          if (!netsByName[name]) { netsByName[name] = { name: name, pins: [], line: idx + 1 }; rawNets.push(netsByName[name]); }
          toks.forEach(function (tok) {
            const m = /^([A-Za-z0-9_]+)\.([A-Za-z0-9_+\-]+)$/.exec(tok);
            if (!m) { err(idx, 'Pino inválido "' + tok + '". Use REF.PINO'); return; }
            const ref = normalizeRef(m[1]);
            const pinTok = m[2];
            const inst = partByRef[ref];
            if (!inst) { err(idx, 'Componente não colocado: ' + ref); return; }
            const res = resolvePin(inst.part, pinTok);
            if (!res) { err(idx, 'Pino inexistente: ' + ref + '.' + pinTok + ' (tipo ' + inst.type + ')'); return; }
            netsByName[name].pins.push({ ref: ref, pin: pinTok, logical: res.logical, pads: res.pads });
          });
          return;
        }

        if (cmd === 'pins' || cmd === 'pin' || cmd === 'gpio') {
          // pins U1.IO2 output high | pins U1.IO4 input pullup | pins U1.IO5 pwm 0.4
          const toks = splitWS(rest);
          if (toks.length < 2) { err(idx, 'Uso: pins U1.IO2 output high'); return; }
          const target = toks.shift();
          const m = /^([A-Za-z0-9_]+)\.([A-Za-z0-9_+\-]+)$/.exec(target);
          if (!m) { err(idx, 'Uso: pins REF.PINO ...'); return; }
          if ((toks[0] || '') === '=') toks.shift();
          const ref = normalizeRef(m[1]);
          const inst = partByRef[ref];
          if (!inst) { err(idx, 'Componente não colocado: ' + ref); return; }
          const rp = resolvePin(inst.part, m[2]);
          if (!rp) { err(idx, 'Pino inexistente: ' + target); return; }
          const logical = rp.logical;
          const modeTok = (toks[0] || '').toLowerCase();
          let state;
          if (modeTok === 'output' || modeTok === 'out' || modeTok === 'saida' || modeTok === 'saída') {
            const vTok = (toks[1] || 'high').toLowerCase();
            const value = (vTok === 'high' || vTok === 'alto' || vTok === '1' || vTok === 'on' || vTok === 'true') ? 1 : 0;
            state = { mode: 'output', value: value };
          } else if (modeTok === 'pwm') {
            state = { mode: 'pwm', value: clamp01(parseFloat(toks[1]) || 0) };
          } else if (modeTok === 'input' || modeTok === 'in' || modeTok === 'entrada') {
            const pu = /pull_?up/i.test(toks.join(' ')) || (toks[1] || '').toLowerCase() === 'pullup';
            state = { mode: 'input', pullup: pu };
          } else if (modeTok === 'analog' || modeTok === 'adc') {
            state = { mode: 'input' };
          } else { err(idx, 'Modo de pino inválido: ' + modeTok); return; }
          if (!project.pinStates[ref]) project.pinStates[ref] = {};
          project.pinStates[ref][logical] = state;
          return;
        }

        if (cmd === 'env') {
          // env temperature=24.5 humidity=55 light=1 usb=1
          splitWS(rest).forEach(function (t) {
            const m = /^([\w.]+)=(.+)$/.exec(t);
            if (!m) return;
            const k = m[1].toLowerCase();
            let v = m[2].replace(',', '.');
            if (/^(1|0|true|false|on|off)$/i.test(v)) v = /^(1|true|on)$/i.test(v);
            else if (!isNaN(parseFloat(v))) v = parseFloat(v);
            project.env[k] = v;
          });
          return;
        }

        if (cmd === 'gnd' || cmd === 'gndpour') {
          return; // opção de fabricação tratada na UI
        }

        err(idx, 'Comando desconhecido: ' + cmd);
      } catch (e) {
        err(idx, 'Erro de sintaxe: ' + e.message);
      }
    });

    project.nets = rawNets.filter(function (n) { return n.pins.length > 0; });

    // valida se a mesma porta lógica aparece em duas redes
    const pinNet = {};
    project.nets.forEach(function (n) {
      const seen = {};
      n.pins.forEach(function (p) {
        const key = p.ref + '.' + p.logical;
        if (seen[key]) warn(n.line - 1, 'Pino ' + key + ' repetido na rede ' + n.name);
        seen[key] = true;
        if (pinNet[key] && pinNet[key] !== n.name) {
          err(n.line - 1, 'Curto-circuito: ' + key + ' está em ' + pinNet[key] + ' e ' + n.name);
        }
        pinNet[key] = n.name;
      });
    });

    const gnd = project.nets.filter(function (n) { return n.name === 'GND'; })[0];
    if (!gnd) project.errors.push({ line: 0, msg: 'Nenhuma rede GND declarada. GND é a referência do simulador.' });
    else if (gnd.pins.length < 2) project.warnings.push({ line: gnd.line, msg: 'A rede GND tem só um pino — revise o retorno de corrente.' });

    // avisos de alimentação desconectada
    project.parts.forEach(function (inst) {
      const supplyPins = Object.keys(inst.part.pins).filter(function (p) {
        return /^(VCC|VDD|VIN|5V|3V3|GND|VBUS|VSYS|VM|VMOT|V\+|V-|B\+|B-)$/i.test(p);
      });
      supplyPins.forEach(function (p) {
        if (!pinNet[inst.ref + '.' + p]) {
          project.warnings.push({ line: 0, msg: 'Alimentação não conectada: ' + inst.ref + '.' + p + ' (' + inst.type + ')' });
        }
      });
      // partes fora da placa
      if (inst.x < 0 || inst.y < 0 || inst.x > project.w || inst.y > project.h) {
        project.errors.push({ line: 0, msg: 'Componente ' + inst.ref + ' fora da placa (' + inst.x + ', ' + inst.y + ')' });
      }
    });

    // colisão de courtyard (aproximada)
    for (let i = 0; i < project.parts.length; i++) {
      for (let j = i + 1; j < project.parts.length; j++) {
        const a = project.parts[i], b = project.parts[j];
        const aw = a.rot % 180 === 0 ? a.part.w : a.part.h;
        const ah = a.rot % 180 === 0 ? a.part.h : a.part.w;
        const bw = b.rot % 180 === 0 ? b.part.w : b.part.h;
        const bh = b.rot % 180 === 0 ? b.part.h : b.part.w;
        const overlapX = Math.abs(a.x - b.x) < (aw + bw) / 2 - 0.5;
        const overlapY = Math.abs(a.y - b.y) < (ah + bh) / 2 - 0.5;
        if (overlapX && overlapY) {
          project.warnings.push({ line: 0, msg: 'Sobreposição de corpo: ' + a.ref + ' × ' + b.ref + ' (mova um deles no PCB).' });
        }
      }
    }

    project.netlist = buildNetlist(project);
    project.errors = project.errors.concat(project.netlist.errors);
    project.warnings = project.warnings.concat(project.netlist.warnings);
    return project;
  }

  function resolvePin(cat, token) {
    if (!cat || !token) return null;
    let logical = null;
    if (cat.pins[token]) logical = token;
    else if (cat.aliases && cat.aliases[token]) logical = cat.aliases[token];
    else {
      // busca por label de pad ou número do pad
      const found = cat.pads.find(function (p) { return p.label === token || p.n === token; });
      if (found) {
        // tenta achar o pino lógico que contém esse pad
        const keys = Object.keys(cat.pins);
        for (let i = 0; i < keys.length; i++) {
          if (cat.pins[keys[i]].indexOf(found.n) !== -1) { logical = keys[i]; break; }
        }
        if (!logical) return { logical: found.label, pads: [found.n] };
      }
    }
    if (!logical) return null;
    const pads = cat.pins[logical] || [];
    if (!pads.length) return null;
    return { logical: logical, pads: pads.slice() };
  }

  function buildNetlist(project) {
    const errors = [], warnings = [];
    const nets = {};
    const partNets = {};
    const padNets = {};
    const pinsByNet = {};

    project.parts.forEach(function (p) { partNets[p.ref] = {}; });

    project.nets.forEach(function (net) {
      if (!nets[net.name]) { nets[net.name] = []; pinsByNet[net.name] = []; }
      net.pins.forEach(function (pin) {
        const inst = project.parts.filter(function (p) { return p.ref === pin.ref; })[0];
        if (!inst) return;
        const res = resolvePin(inst.part, pin.pin);
        if (!res) { errors.push({ line: net.line, msg: 'Pino ' + pin.ref + '.' + pin.pin + ' não existe' }); return; }
        const log = res.logical;
        if (partNets[pin.ref][log] && partNets[pin.ref][log] !== net.name) {
          errors.push({ line: net.line, msg: 'Pino ' + pin.ref + '.' + log + ' em duas redes (' + partNets[pin.ref][log] + ' / ' + net.name + ')' });
        }
        partNets[pin.ref][log] = net.name;
        pinsByNet[net.name].push({ ref: pin.ref, logical: log, pads: res.pads });
        res.pads.forEach(function (padName) {
          const key = pin.ref + ':' + padName;
          if (padNets[key] && padNets[key] !== net.name) {
            errors.push({ line: net.line, msg: 'Pad ' + key + ' em duas redes' });
          }
          padNets[key] = net.name;
          nets[net.name].push({ ref: pin.ref, pad: padName, logical: log });
        });
      });
    });

    // pinos elétricos de alimentação sem conexão já foram avisados no parse
    return { nets: nets, partNets: partNets, padNets: padNets, pinsByNet: pinsByNet, errors: errors, warnings: warnings };
  }

  function isPowerNet(name) { return POWER_RE.test(String(name || '')); }
  // Cores de rede: as alimentações têm cor fixa e "semântica" (5 V âmbar,
  // 3V3 ciano, 12 V vermelho, GND verde) e os sinais ganham uma cor estável
  // tirada de uma paleta — assim cada fio do esquema tem identidade própria,
  // como nas bancadas do Tinkercad, em vez de todos virarem o mesmo cinza.
  const NET_PALETTE = ['#0ea5e9', '#a855f7', '#ec4899', '#14b8a6', '#84cc16',
    '#f97316', '#6366f1', '#eab308', '#f43f5e', '#06b6d4', '#8b5cf6', '#d946ef'];
  function netColor(name) {
    const n = String(name || '');
    if (n === 'GND' || /GND/i.test(n)) return '#22c55e';
    if (/3V3|3\.3V/i.test(n)) return '#22d3ee';
    if (/5V/i.test(n)) return '#f59e0b';
    if (/12V|VM|VBAT|VIN|VCC/i.test(n)) return '#ef4444';
    if (/SDA|SCL|MOSI|MISO|SCK|TX|RX|UART/i.test(n)) return '#a78bfa';
    if (/LED/i.test(n)) return '#fbbf24';
    if (/MOTOR|MOT|PWM/i.test(n)) return '#fb923c';
    let h = 0;
    for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    return NET_PALETTE[h % NET_PALETTE.length];
  }

  function serialize(project) {
    const out = [];
    out.push('# CircuitoLab — projeto gerado');
    out.push('project "' + project.name + '" ' + project.w + 'x' + project.h);
    out.push('rules clearance=' + project.rules.clearance + ' trace=' + project.rules.trace + ' via=' + project.rules.via + ' edge=' + project.rules.edge);
    out.push('');
    project.parts.forEach(function (p) {
      let line = 'place ' + p.ref + ' ' + p.type + ' at ' + +p.x.toFixed(1) + ',' + +p.y.toFixed(1) + ' rot ' + p.rot;
      if (p.value !== null && p.value !== undefined) line += ' value ' + p.value;
      if (p.color) line += ' color ' + p.color;
      out.push(line);
    });
    out.push('');
    project.nets.forEach(function (n) {
      out.push('net ' + n.name + ' ' + n.pins.map(function (p) { return p.ref + '.' + p.pin; }).join(' '));
    });
    const refs = Object.keys(project.pinStates || {});
    if (refs.length) {
      out.push('');
      refs.forEach(function (ref) {
        Object.keys(project.pinStates[ref]).forEach(function (pin) {
          const st = project.pinStates[ref][pin];
          let line = 'pins ' + ref + '.' + pin + ' ';
          if (st.mode === 'output') line += 'output ' + (st.value ? 'high' : 'low');
          else if (st.mode === 'pwm') line += 'pwm ' + st.value;
          else line += 'input' + (st.pullup ? ' pullup' : '');
          out.push(line);
        });
      });
    }
    return out.join('\n');
  }

  function movePart(source, ref, x, y) {
    const rx = new RegExp('^(\\s*place\\s+' + ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+\\S+\\s+(?:at\\s+)?)(-?\\d+(?:\\.\\d+)?)(,|\\s+)(-?\\d+(?:\\.\\d+)?)(.*)$', 'mi');
    let changed = false;
    const out = String(source).split(/\r?\n/).map(function (line) {
      const m = rx.exec(line);
      if (!m) return line;
      changed = true;
      return m[1] + (+x.toFixed(1)) + m[3] + (+y.toFixed(1)) + m[5];
    });
    return changed ? out.join('\n') : source;
  }

  function addPlaceLine(source, ref, type, x, y) {
    const inst = C.get(type);
    if (!inst) return source;
    return source.replace(/\s*$/, '\n') + 'place ' + ref + ' ' + type + ' at ' + +x.toFixed(1) + ',' + +y.toFixed(1) + ' rot 0' +
      (inst.defaultValue ? ' value ' + inst.defaultValue : '') + '\n';
  }

  // Prefixo de designador conforme a simbologia de eletrônica:
  // R resistor, C capacitor, L indutor, D diodo/LED, Q transistor,
  // RV potenciômetro/varistor, U CI/módulo, J conector, K relé,
  // M motor, BZ buzzer, LS alto-falante, S sensor, PS fonte.
  function refPrefix(inst) {
    const m = (inst && inst.model) || {};
    switch (m.kind) {
      case 'resistor': return 'R';
      case 'capacitor': return 'C';
      case 'inductor': return 'L';
      case 'diode': case 'zener': return 'D';
      case 'led': case 'rgb_led': case 'laser': case 'ws2812': return 'D';
      case 'npn': case 'pnp': case 'nmos': case 'pmos': case 'igbt': return 'Q';
      case 'pot': return 'RV';
      case 'mov': return 'RV';
      case 'ldr': case 'ntc': return 'R';
      case 'mcu': return 'U';
      case 'relay': case 'ssr': return 'K';
      case 'motor': case 'fan': case 'servo': case 'stepper': case 'vfd':
      case 'esc': case 'ac_motor': return 'M';
      case 'buzzer': return 'BZ';
      case 'speaker': case 'audio_amp': return 'LS';
      case 'lamp': case 'heater': return 'H';
      case 'button': case 'switch': return 'SW';
      case 'sensor': return 'S';
      case 'display': return 'DS';
      case 'vsrc': case 'ac_source': case 'acdc': case 'solar': return 'PS';
      case 'ldo': case 'buck': case 'boost': return 'U';
      case 'bridge': return 'D';
      case 'transformer': return 'T';
      case 'connector': return 'J';
      case 'fuse': return 'F';
      case 'probe': return 'TP';
      case 'gnd_term': return 'GND';
      case 'net_term': return 'L';
      case 'optocoupler': case 'timer555': case 'shift_register':
      case 'adc_external': case 'dac': case 'dds': case 'io_expander':
      case 'charger': case 'module': case 'usb_uart': case 'radio': case 'bt':
      case 'can': case 'can_transceiver': case 'rs485': case 'ethernet': case 'gsm':
      case 'modbus_gateway': case 'ir_rx': case 'pwm_driver': case 'display_driver':
      case 'gate_driver':
      case 'hbridge_module': case 'motor_driver': case 'stepper_driver':
      case 'opamp': case 'darlington': case 'sdcard': return 'U';
    }
    switch (inst && inst.cat) {
      case 'mcu': return 'U';
      case 'sensor': return 'S';
      case 'connector': return 'J';
      case 'power': return 'PS';
      case 'actuator': return 'A';
      case 'display': return 'DS';
      default: return 'X';
    }
  }

  function nextRef(project, type) {
    const inst = C.get(type);
    const prefix = refPrefix(inst);
    let i = 1;
    while (project.parts.some(function (p) { return p.ref === prefix + i; })) i++;
    return prefix + i;
  }

  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function mapLines(source, fn) {
    return String(source).split(/\r?\n/).map(fn).join('\n');
  }

  function rotatePart(source, ref, rot) {
    const rx = new RegExp('^(\\s*place\\s+' + escapeRe(ref) + '\\s+\\S+\\s+.+?)(\\s+rot\\s+\\d+)?(\\s*)$', 'i');
    return mapLines(source, function (line) {
      const m = rx.exec(line);
      if (!m) return line;
      let base = m[1];
      base = base.replace(/\s+rot\s+\d+/i, '');
      return base + ' rot ' + (((Math.round(rot / 90) * 90) % 360) + 360) % 360;
    });
  }

  function setPlaceProp(source, ref, key, value) {
    const rx = new RegExp('^(\\s*place\\s+' + escapeRe(ref) + '\\s+\\S+\\s+.+?)$', 'i');
    let done = false;
    const out = mapLines(source, function (line) {
      const m = rx.exec(line);
      if (!m || done) return line;
      done = true;
      let base = line.replace(new RegExp('\\s+' + key + '\\s+\\S+', 'i'), '');
      if (value === null || value === undefined || value === '') return base;
      return base + ' ' + key + ' ' + value;
    });
    return out;
  }

  function removePart(source, ref) {
    const inst = '\\b' + escapeRe(ref) + '\\.';
    const lines = String(source).split(/\r?\n/).filter(function (line) {
      if (new RegExp('^\\s*place\\s+' + escapeRe(ref) + '\\s', 'i').test(line)) return false;
      return true;
    }).map(function (line) {
      const m = /^(\s*net\s+\S+)\s+(.*)$/i.exec(line);
      if (!m) return line;
      const pins = m[2].split(/[\s,]+/).filter(function (p) { return p && !new RegExp('^' + inst + '[^\\s]*$', 'i').test(p); });
      return pins.length ? m[1] + ' ' + pins.join(' ') : '';
    });
    return lines.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  function addNet(source, name, pins) {
    // O parser resolve REF.PINO na ordem do arquivo: um pino só entra na rede
    // se o "place" do componente já apareceu. Por isso a linha da rede é
    // SEMPRE reescrita no fim do arquivo — antes, ao ligar um componente
    // colocado depois, o pino era silenciosamente descartado e a ligação
    // simplesmente "não acontecia".
    const existing = [];
    const seen = {};
    const addTok = function (p) {
      const k = String(p).toUpperCase();
      if (!seen[k]) { seen[k] = 1; existing.push(p); }
    };
    const kept = String(source).split(/\r?\n/).filter(function (line) {
      const m = /^\s*net\s+(\S+)\s+(.*)$/i.exec(line);
      if (!m || m[1] !== name) return true;
      m[2].trim().split(/[\s,]+/).filter(Boolean).forEach(addTok);
      return false;
    });
    pins.forEach(function (p) { addTok(String(p).toUpperCase()); });
    const out = kept.join('\n').replace(/\s*$/, '');
    return (out ? out + '\n' : '') + 'net ' + name + ' ' + existing.join(' ') + '\n';
  }

  function removePinFromNets(source, ref, pin) {
    const inst = '\\b' + escapeRe(ref) + '\\.' + escapeRe(pin) + '\\b';
    return String(source).split(/\r?\n/).map(function (line) {
      const m = /^(\s*net\s+\S+)\s+(.*)$/i.exec(line);
      if (!m) return line;
      const pins = m[2].split(/[\s,]+/).filter(function (p) { return p && !new RegExp('^' + inst + '$', 'i').test(p); });
      return pins.length ? m[1] + ' ' + pins.join(' ') : '';
    }).join('\n');
  }

  function netOfPin(project, ref, pin) {
    ref = normalizeRef(ref);
    const res = resolvePin((project.parts.find(function (p) { return p.ref === ref; }) || {}).part, pin);
    const logical = res ? res.logical : String(pin).toUpperCase();
    const pads = (res && res.pads) || [];
    // O mesmo pad pode ter dois nomes (VDD/VCC, DGND/GND). Uma rede gravada
    // como U1.VDD também precisa responder a U1.VCC — a ligação é a mesma.
    const sharesPad = function (np) {
      if (!pads.length || !np.pads || !np.pads.length) return false;
      for (let k = 0; k < np.pads.length; k++) if (pads.indexOf(np.pads[k]) !== -1) return true;
      return false;
    };
    for (let i = 0; i < project.nets.length; i++) {
      const n = project.nets[i];
      for (let j = 0; j < n.pins.length; j++) {
        if (n.pins[j].ref !== ref) continue;
        if (n.pins[j].logical === logical) return n.name;
        if (String(n.pins[j].pin).toUpperCase() === String(pin).toUpperCase()) return n.name;
        if (sharesPad(n.pins[j])) return n.name;
      }
    }
    return null;
  }

  function setEnv(source, key, value) {
    const rx = new RegExp('(^|\\s)' + escapeRe(key) + '=\\S+');
    let found = false;
    let out = mapLines(source, function (line) {
      if (!/^\s*env\b/.test(line) || found) return line;
      if (rx.test(line)) { found = true; return line.replace(rx, '$1' + key + '=' + value); }
      return line;
    });
    if (!found) out = out.replace(/\s*$/, '\n') + 'env ' + key + '=' + value + '\n';
    return out;
  }

  function pinStatesOf(project) {
    return project.pinStates || {};
  }

  global.DSL = {
    parse: parse, buildNetlist: buildNetlist, resolvePin: resolvePin, parseNumber: parseNumber,
    fmtValue: fmtValue, serialize: serialize, movePart: movePart, addPlaceLine: addPlaceLine,
    nextRef: nextRef, refPrefix: refPrefix, isPowerNet: isPowerNet, netColor: netColor, POWER_RE: POWER_RE,
    rotatePart: rotatePart, setPlaceProp: setPlaceProp, removePart: removePart, addNet: addNet,
    removePinFromNets: removePinFromNets, netOfPin: netOfPin, setEnv: setEnv, pinStatesOf: pinStatesOf
  };
})(typeof window !== 'undefined' ? window : globalThis);
