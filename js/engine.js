/* CircuitoLab — simulador elétrico (MNA + Newton/PWL) com análise DC e transiente.
   Modelos: R, C, L, diodos/LEDs/zeners (piecewise-linear), BJT/MOSFET chave,
   reguladores, fontes, ponte, motor DC com back-EMF, relé, sensores, MCU. */
(function (global) {
  'use strict';
  const DSL = global.DSL;

  const VT = 0.025852;
  const LED_VF = { red: 1.85, green: 2.05, blue: 2.9, yellow: 2.0, white: 3.05, orange: 2.05, ir: 1.2 };
  const LED_RD = { red: 10, green: 12, blue: 14, yellow: 10, white: 14, orange: 10, ir: 20 };

  function defaultEnv() {
    return {
      temperature: 24.5, humidity: 55, pressure: 1013.2, lux: 320, distance: 35,
      motion: false, gas: 120, air: 150, soil: 45, rain: 0, flame: false,
      current: 1.2, sound: 0.18, pot: 0.5, light: true, acOn: true, usb: true,
      metal: false, presence: false, touch: false, tilt: false, vibration: false,
      magnetic: false, level: 40, weight: 2, flow: 8, voltage: 220, laser: true,
      gps: { lat: -23.5505, lon: -46.6333, sats: 8 }, buttons: {}
    };
  }

  function solveLinear(A, b) {
    const n = b.length;
    if (!n) return [];
    // Caminho rápido: eliminação gaussiana em WebAssembly (js/accel.js).
    // Para sistemas muito grandes o custo de cópia supera o ganho; acima de 64 nós o JS é melhor.
    if (n >= 8 && n <= 64 && global.ACCEL && global.ACCEL.solveLinear) {
      const fast = global.ACCEL.solveLinear(A, b);
      if (fast) return fast;
    }
    const M = new Array(n);
    for (let i = 0; i < n; i++) {
      const row = new Float64Array(n + 1);
      row.set(A[i]);
      row[n] = b[i];
      M[i] = row;
    }
    for (let col = 0; col < n; col++) {
      let piv = col, best = Math.abs(M[col][col]);
      for (let r = col + 1; r < n; r++) {
        const v = Math.abs(M[r][col]);
        if (v > best) { best = v; piv = r; }
      }
      if (best < 1e-18) continue;
      if (piv !== col) { const t = M[col]; M[col] = M[piv]; M[piv] = t; }
      const pv = M[col][col];
      for (let r = col + 1; r < n; r++) {
        const f = M[r][col] / pv;
        if (f === 0) continue;
        const rr = M[r], cc = M[col];
        for (let c = col; c <= n; c++) rr[c] -= f * cc[c];
      }
    }
    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = M[i][n];
      for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
      x[i] = Math.abs(M[i][i]) > 1e-18 ? s / M[i][i] : 0;
    }
    return x;
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  // Corrente máxima que cada componente aceita, em ampères.
  // Usa apenas limites reais do datasheet/catálogo: imax de fontes, reguladores,
  // transistores e diodos; iMax dos LEDs; rating dos fusíveis; stallI dos motores.
  // Resistores ficam de fora (o limite deles é térmico e o modelo não aquece).
  function partCurrentLimit(inst) {
    const m = (inst && inst.part && inst.part.model) || {};
    const kind = m.kind;
    if (!kind || kind === 'resistor' || kind === 'capacitor' || kind === 'inductor') return 0;
    // LED RGB tem três canais em paralelo: o limite do conjunto é 3× o do canal.
    if (kind === 'rgb_led') return (Number(m.iMax) || 0.02) * 3;
    if (kind === 'npn') return Number(m.imax) || 0.8;
    if (kind === 'pnp') return Number(m.imax) || 0.6;
    if (kind === 'mosfet' || kind === 'nmos' || kind === 'pmos' || kind === 'igbt') {
      return Number(m.imax) || 0;
    }
    if (Number(m.imax) > 0) return Number(m.imax);
    if (Number(m.iMax) > 0) return Number(m.iMax);
    if (Number(m.rating) > 0) return Number(m.rating);
    if (Number(m.stallI) > 0) return Number(m.stallI);
    return 0;
  }

  // Diodo real: equação de Shockley com resistência série (bulk).
  // Retorna corrente e condutância incremental em relação à tensão externa.
  // O solver usa a linearização I ≈ I0 + g·(V − V0) a cada iteração de Newton.
  function diodeEval(d, vd) {
    const vt = (d.n || 1.8) * VT;
    const rs = d.rs || 0;
    let vj = vd;
    if (rs > 0) {
      vj = Math.min(vd, 1.6);
      for (let it = 0; it < 24; it++) {
        const ex = Math.exp(Math.min(vj / vt, 60));
        const id = d.is * (ex - 1);
        const g = d.is * ex / vt;
        const f = vj + rs * id - vd;
        const df = 1 + rs * g;
        const step = f / df;
        vj -= step;
        if (Math.abs(step) < 1e-10) break;
      }
    }
    vj = clamp(vj, -20 * vt, 1.9);
    const ex = Math.exp(Math.min(vj / vt, 60));
    const id = d.is * (ex - 1);
    const g = d.is * ex / vt + 1e-12;
    const geq = rs > 0 ? g / (1 + rs * g) : g;
    return { i: id, g: geq };
  }

  function Simulator(project) {
    this.project = project;
    this.netlist = project.netlist || DSL.buildNetlist(project);
    this.nodeNames = Object.keys(this.netlist.nets).filter(function (n) { return n !== 'GND'; });
    this.nodeIndex = {};
    this.nodeNames.forEach(function (n, i) { this.nodeIndex[n] = i; }, this);
    this.devices = [];
    this.partNets = this.netlist.partNets;
    this.mcuParts = [];
    this.sensorParts = [];
    this.lastV = [];
    this.state = { motors: {}, relays: {}, fuses: {}, servo: {}, vfd: {} };
    this.pinStates = project.pinStates || {};
    this.env = Object.assign(defaultEnv(), project.env || {});
    this.time = 0;
    this.warnings = [];
    this.build();
    this.inverter = this.detectInverter();
    // matriz pré-pronta: o padrão de esparsidade da topologia é calculado
    // uma única vez. Os solves seguintes só zeram as posições conhecidas e
    // reestampam os valores, sem alocar N×N a cada iteração de Newton.
    this.prepareSolve();
  }

  /* -------- plano de estampagem (matriz pré-pronta) ------------------- */
  Simulator.prototype.buildPlan = function () {
    const N = this.nodeNames.length;
    const mark = new Uint8Array(N * N);
    const addAll = function (list) {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (a == null || a < 0) continue;
        mark[a * N + a] = 1;
        for (let j = i + 1; j < list.length; j++) {
          const c = list[j];
          if (c == null || c < 0) continue;
          mark[a * N + c] = 1; mark[c * N + a] = 1;
        }
      }
    };
    const NODE_KEYS = ['a', 'b', 'k', 'g', 's', 'd', 'c', 'e', 'in', 'out', 'gnd',
      'vcc', 'vm', 'o1', 'o2', 'in1', 'in2', 'pwm', 'stby', 'ledA', 'ledK',
      'ip', 'im', 'inp', 'outNeg', 'net'];
    this.devices.forEach(function (d) {
      const list = [];
      for (let i = 0; i < NODE_KEYS.length; i++) {
        const v = d[NODE_KEYS[i]];
        if (typeof v === 'number' && v >= 0) list.push(v);
      }
      addAll(list);
    });
    const self = this;
    this.mcuParts.forEach(function (inst) {
      const map = self.partNets[inst.ref] || {};
      const list = [];
      Object.keys(map).forEach(function (logical) {
        const ni = self.N(map[logical]);
        if (ni >= 0 && list.indexOf(ni) < 0) list.push(ni);
      });
      const model = inst.part.model || {};
      const voutNet = self.pinNet(inst.ref, [model.vout]);
      const vinNet = self.pinNet(inst.ref, [model.vin]);
      [voutNet, vinNet].forEach(function (n) {
        const ni = self.N(n);
        if (ni >= 0 && list.indexOf(ni) < 0) list.push(ni);
      });
      addAll(list);
    });
    const pairs = [];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) if (mark[i * N + j]) pairs.push(i, j);
    }
    const A = new Array(N);
    for (let i = 0; i < N; i++) A[i] = new Float64Array(N);
    return { N: N, pairs: new Int32Array(pairs), A: A, b: new Float64Array(N) };
  };
  Simulator.prototype.prepareSolve = function () {
    if (this._plan && this._plan.N === this.nodeNames.length) return this._plan;
    this._plan = this.buildPlan();
    return this._plan;
  };
  Simulator.prototype.clearStamp = function () {
    const p = this._plan, A = p.A, idx = p.pairs;
    for (let i = 0; i < idx.length; i += 2) A[idx[i]][idx[i + 1]] = 0;
    p.b.fill(0);
  };

  // Reconhece um estágio de potência trifásico montado com IGBTs discretos:
  // três meias pontes entre o barramento DC e o motor. A partir daí o
  // simulador calcula a saída do inversor (frequência, tensão, rpm) usando o
  // barramento real e o comando do controlador (inverterSet no firmware).
  Simulator.prototype.detectInverter = function () {
    const ig = this.devices.filter(function (d) { return d.kind === 'mosfet' && d.igbt; });
    if (ig.length < 4) return null;
    const key = function (n) { return n < 0 ? 'GND' : String(n); };
    const cnt = {}, dcnt = {}, scnt = {};
    ig.forEach(function (d) {
      const kd = key(d.d), ks = key(d.s);
      cnt[kd] = (cnt[kd] || 0) + 1;
      cnt[ks] = (cnt[ks] || 0) + 1;
      dcnt[kd] = (dcnt[kd] || 0) + 1;
      scnt[ks] = (scnt[ks] || 0) + 1;
    });
    let busP = null, busN = null;
    Object.keys(cnt).forEach(function (k) {
      if (cnt[k] < 3) return;
      if ((dcnt[k] || 0) > (scnt[k] || 0)) busP = k;
      else if ((scnt[k] || 0) > (dcnt[k] || 0)) busN = k;
    });
    if (busP === null || busN === null) return null;
    const phases = [];
    ig.forEach(function (hi) {
      if (key(hi.d) !== busP) return;
      const p = key(hi.s);
      if (p === busP || p === busN) return;
      const lo = ig.filter(function (x) { return key(x.d) === p && key(x.s) === busN; })[0];
      if (!lo) return;
      if (phases.some(function (q) { return q.net === p; })) return;
      phases.push({ net: p, hi: hi, lo: lo });
    });
    if (phases.length < 2) return null;
    const phaseNets = phases.map(function (p) { return p.net; });
    const motorRefs = [];
    this.devices.forEach(function (d) {
      if (d.kind === 'motor' && (phaseNets.indexOf(key(d.a)) >= 0 || phaseNets.indexOf(key(d.b)) >= 0)) {
        if (motorRefs.indexOf(d.ref) < 0) motorRefs.push(d.ref);
      }
    });
    let poles = 4, vnom = 220, pmax = 1500;
    this.project.parts.forEach(function (inst) {
      const m = inst.part.model || {};
      if (m.kind === 'ac_motor' && motorRefs.indexOf(inst.ref) >= 0) {
        poles = m.poles || 4; vnom = m.vnom || 220; pmax = m.pmax || 370;
      }
    });
    const bp = busP === 'GND' ? -1 : Number(busP);
    const bn = busN === 'GND' ? -1 : Number(busN);
    return {
      busP: bp, busN: bn,
      busPName: bp < 0 ? 'GND' : this.nodeNames[bp],
      busNName: bn < 0 ? 'GND' : this.nodeNames[bn],
      phases: phases, phaseNets: phaseNets,
      motorRefs: motorRefs, poles: poles, vnom: vnom, pmax: pmax
    };
  };

  Simulator.prototype.setInverter = function (ref, cmd) {
    this.state.inverters = this.state.inverters || {};
    cmd = cmd || {};
    this.state.inverters[String(ref || 'MCU').toUpperCase()] = {
      freq: clamp(Number(cmd.freq) || 0, 0, 400),
      run: !!cmd.run,
      dir: Number(cmd.dir) < 0 ? -1 : 1,
      ramp: Math.max(0.5, Number(cmd.ramp) || 20)
    };
  };

  Simulator.prototype.N = function (net) {
    if (!net || net === 'GND') return -1;
    const i = this.nodeIndex[net];
    return i === undefined ? -1 : i;
  };
  Simulator.prototype.pinNet = function (ref, names) {
    const map = this.partNets[ref] || {};
    for (let i = 0; i < names.length; i++) if (map[names[i]]) return map[names[i]];
    return null;
  };
  Simulator.prototype.value = function (inst, fallback) {
    if (inst.valueNum !== undefined && !isNaN(inst.valueNum)) return inst.valueNum;
    if (inst.value) { const v = DSL.parseNumber(inst.value); if (!isNaN(v)) return v; }
    return fallback;
  };

  Simulator.prototype.build = function () {
    const self = this;
    const V = function (ref, names) { return self.pinNet(ref, names); };
    const N = function (net) { return self.N(net); };
    const dev = function (d) { d.id = 'dev' + self.devices.length; self.devices.push(d); return d; };

    this.project.parts.forEach(function (inst) {
      const m = inst.part.model || {};
      const ref = inst.ref;
      const kind = m.kind;
      const pn = self.partNets[ref] || {};
      const has = function (p) { return !!pn[p]; };

      if (kind === 'resistor') {
        const a = V(ref, ['1', 'A', 'IN', '+']);
        const b = V(ref, ['2', 'B', 'OUT', '-']);
        const r = Math.max(0.0005, self.value(inst, 1000));
        if (a && b) dev({ kind: 'res', ref: ref, a: N(a), b: N(b), r: r, label: 'R' });
        return;
      }
      if (kind === 'capacitor') {
        const a = V(ref, ['+', '1', 'A']);
        const b = V(ref, ['-', '2', 'B']);
        const c = Math.max(1e-12, self.value(inst, 1e-7));
        if (a && b) dev({ kind: 'cap', ref: ref, a: N(a), b: N(b), c: c, vprev: 0, label: 'C' });
        return;
      }
      if (kind === 'inductor') {
        const a = V(ref, ['1', 'A', '+']);
        const b = V(ref, ['2', 'B', '-']);
        const l = Math.max(1e-9, self.value(inst, 10e-6));
        if (a && b) dev({ kind: 'ind', ref: ref, a: N(a), b: N(b), l: l, r: 0.02, iprev: 0, label: 'L' });
        return;
      }
      if (kind === 'fuse') {
        // Fusível: resistência série baixíssima (0,02 Ω) enquanto intacto.
        // Se a corrente passar da rating, ele abre (vira circuito aberto) e
        // assim protege o resto do circuito como um fusível real.
        const a = V(ref, ['1', 'A', '+']);
        const b = V(ref, ['2', 'B', '-']);
        const rating = Math.max(0.001, Number(m.rating) || 2);
        if (a && b) {
          const st = self.state.fuses[ref] || (self.state.fuses[ref] = { blown: false, current: 0 });
          st.rating = rating;
          dev({ kind: 'fuse', ref: ref, a: N(a), b: N(b), r: 0.02, rating: rating, st: st });
        }
        return;
      }
      if (kind === 'diode' || kind === 'led' || kind === 'zener' || kind === 'laser') {
        const aNet = V(ref, ['A', 'ANODE', '+', '1']);
        const kNet = V(ref, ['K', 'CATHODE', '-', '2']);
        if (!aNet || !kNet) return;
        let vf = m.vf || 0.75, rd = 0.08, isLed = false;
        if (kind === 'laser') { vf = m.vf || 2.4; rd = 9; isLed = true; }
        if (kind === 'led') {
          const col = inst.color || 'red';
          vf = LED_VF[col] !== undefined ? LED_VF[col] : 2.0;
          rd = LED_RD[col] || 12;
          isLed = true;
        }
        dev({ kind: 'diode', ref: ref, a: N(aNet), k: N(kNet), vf: vf, rd: rd, led: isLed, color: inst.color || 'red' });
        if (m.is > 0 && !isLed) {
          // Diodos reais (1N4148, 1N4007, Schottky...) usam Shockley com Is/n
          // do datasheet e uma pequena resistência série para estabilidade.
          const dd = self.devices[self.devices.length - 1];
          dd.is = m.is; dd.n = m.n || 1.8; dd.imax = m.imax || 1;
          dd.rs = m.rs || (0.15 / Math.max(0.01, dd.imax));
        }
        if (kind === 'zener') {
          dev({
            kind: 'diode', ref: ref, a: N(kNet), k: N(aNet), vf: m.vz || 5.1, rd: 2.5, zener: true
          });
          // junção direta do zener também é um diodo real
          const fwd = self.devices[self.devices.length - 2];
          if (m.is > 0) { fwd.is = m.is; fwd.n = 1.8; fwd.rs = 0.5; fwd.imax = 0.5; }
        }
        return;
      }
      if (kind === 'vsrc') {
        const a = V(ref, ['+', 'V+', 'POS', 'VBUS']);
        const b = V(ref, ['-', 'V-', 'NEG', 'GND']);
        if (!a || !b) return;
        // O valor editado na fonte ("value 3.3", slider) manda na tensão:
        // antes ele só aparecia no desenho e o motor elétrico seguia em 5 V.
        const vset = self.value(inst, m.v || 5);
        dev({
          kind: 'vsrc', ref: ref, a: N(a), b: N(b), v: vset, r: m.r || 0.05,
          imax: m.imax, usb: !!m.usb, solar: /SOLAR/.test(inst.type), ext: true
        });
        return;
      }
      if (kind === 'ldo' || kind === 'buck' || kind === 'boost') {
        const iNet = V(ref, ['IN', 'IN+', 'VIN', 'VCC']);
        const oNet = V(ref, ['OUT', 'OUT+', 'VOUT', '3V3']);
        const gNet = V(ref, ['GND', 'IN-', 'OUT-', '-']);
        if (!oNet) return;
        dev({
          kind: 'reg', ref: ref, in: N(iNet), out: N(oNet), gnd: N(gNet),
          vout: m.vout || (kind === 'ldo' ? 3.3 : 5), dropout: m.dropout || 1,
          iq: m.iq || 0.004, imax: m.imax || 1, eff: m.eff || (kind === 'ldo' ? 1 : 0.9),
          topo: kind
        });
        return;
      }
      if (kind === 'ac_source') {
        const l = V(ref, ['L', 'OUT', 'SIG', '+']);
        const n = V(ref, ['N', 'GND', '-']);
        if (l && n) {
          const vrms = self.value(inst, m.vrms || 220);
          dev({ kind: 'vac', ref: ref, a: N(l), b: N(n), vrms: vrms, r: m.r || 0.4, freq: m.freq || 60 });
          dev({ kind: 'res', ref: ref, a: N(n), b: -1, r: 1e6, label: 'neutro referenciado' });
        }
        return;
      }
      if (kind === 'acdc') {
        const l = V(ref, ['L', 'AC']), n = V(ref, ['N']);
        const op = V(ref, ['+V', 'OUT+', 'VOUT', '+5V', '+12V', '+3V3', '+']);
        const on = V(ref, ['GND', '-V', 'OUT-', '-']);
        if (op && on) dev({ kind: 'vsrc', ref: ref, a: N(op), b: N(on), v: m.vout || 5, r: m.r || 0.15, imax: m.imax, ext: true });
        if (l && n) dev({ kind: 'res', ref: ref, a: N(n), b: N(l), r: 22000, label: 'AC-DC entrada' });
        return;
      }
      if (kind === 'ssr') {
        const ip = V(ref, ['IN+']), im = V(ref, ['IN-']);
        const o1 = V(ref, ['OUT1', 'L1', 'A1']), o2 = V(ref, ['OUT2', 'L2', 'A2']);
        if (ip && im) dev({ kind: 'relayCoil', ref: ref, a: N(ip), b: N(im), in: N(ip), current: 0.012, activeLow: false });
        if (o1 && o2) dev({ kind: 'switch', ref: ref, a: N(o1), b: N(o2), on: false, r: 0.02, sw: ref + ':NO' });
        return;
      }
      if (kind === 'vfd') {
        const l = V(ref, ['L']), n = V(ref, ['N']);
        const u = V(ref, ['U']), vv = V(ref, ['V']), w = V(ref, ['W']);
        const ai = V(ref, ['AI1']), d1 = V(ref, ['DI1']), d2 = V(ref, ['DI2']);
        if (l && n) dev({ kind: 'res', ref: ref, a: N(n), b: N(l), r: 1800, label: 'VFD entrada' });
        if (u && vv) dev({
          kind: 'vac', ref: ref, a: N(u), b: N(vv), vrms: m.vout || 220, r: 0.35, freq: 60,
          vfd: true, ai: ai ? N(ai) : -1, di1: d1 ? N(d1) : -1, di2: d2 ? N(d2) : -1, policy: m
        });
        if (vv && w) dev({ kind: 'res', ref: ref, a: N(vv), b: N(w), r: 0.4, label: 'VFD fase W' });
        return;
      }
      if (kind === 'ac_motor') {
        const u = V(ref, ['U']), vv = V(ref, ['V']), w = V(ref, ['W']);
        const st = self.state.motors[ref] || (self.state.motors[ref] = { omega: 0, angle: 0, current: 0, voltage: 0, rpm: 0 });
        if (u && vv) dev({ kind: 'motor', ref: ref, a: N(u), b: N(vv), r: (m.r || 24) / 2, ke: 0.01, inertia: 0.02, st: st, ac: m });
        if (vv && w) dev({ kind: 'load', ref: ref, a: N(vv), b: N(w), r: (m.r || 24) / 2, loadKind: 'ac_motor' });
        if (w && u) dev({ kind: 'load', ref: ref, a: N(w), b: N(u), r: (m.r || 24) / 2, loadKind: 'ac_motor' });
        return;
      }
      if (kind === 'esc') {
        const bp = V(ref, ['BAT+']), bn = V(ref, ['BAT-']);
        const pwm = V(ref, ['PWM']), a = V(ref, ['A']), b = V(ref, ['B']), c = V(ref, ['C']);
        const st = self.state.motors[ref] || (self.state.motors[ref] = { omega: 0, angle: 0, current: 0, voltage: 0, rpm: 0 });
        if (a && b) dev({ kind: 'motor', ref: ref, a: N(a), b: N(b), r: 0.08, ke: 0.02, inertia: 0.004, st: st, escPwm: pwm ? N(pwm) : -1, vbat: bp ? N(bp) : -1 });
        if (a && c) dev({ kind: 'load', ref: ref, a: N(a), b: N(c), r: 0.08, loadKind: 'esc' });
        return;
      }
      if (kind === 'hbridge_module') {
        const vm = V(ref, ['BAT+', 'VM', 'VCC']);
        const gnd = V(ref, ['BAT-', 'GND']);
        const o1 = V(ref, ['M+', 'OUT1']), o2 = V(ref, ['M-', 'OUT2']);
        const in1 = V(ref, ['RPWM', 'IN1']), in2 = V(ref, ['LPWM', 'IN2']);
        if (vm && o1 && o2) dev({
          kind: 'hbridge', ref: ref, vm: N(vm), in1: in1 ? N(in1) : -1, in2: in2 ? N(in2) : -1,
          pwm: -1, stby: null, o1: N(o1), o2: N(o2), r: m.rds || 0.05, gnd: gnd ? N(gnd) : -1
        });
        return;
      }
      if (kind === 'nmos' || kind === 'igbt' || kind === 'pmos') {
        const g = V(ref, ['G']), d = V(ref, ['D', 'C']), s = V(ref, ['S', 'E']);
        if (g && d && s) dev({ kind: 'mosfet', ref: ref, g: N(g), d: N(d), s: N(s), vth: m.vth || 2, ron: m.ron || 0.02, igbt: kind === 'igbt', pmos: kind === 'pmos' });
        return;
      }
      if (kind === 'npn' || kind === 'pnp') {
        // Modelo comportamental de chave: junção base-emissor + ganho de
        // corrente. O transistor satura se a carga pedir menos que beta·Ib.
        const c = V(ref, ['C', 'COLLECTOR', 'D']), b = V(ref, ['B', 'BASE', 'G']), e = V(ref, ['E', 'EMITTER', 'S']);
        if (c && b && e) dev({
          kind: 'bjt', ref: ref, c: N(c), b: N(b), e: N(e), npn: kind === 'npn',
          beta: m.beta || 100, vsat: m.vsat || 0.2, imax: m.imax || (kind === 'npn' ? 0.8 : 0.6)
        });
        return;
      }
      if (kind === 'mov') {
        const a = V(ref, ['1', 'A']), b = V(ref, ['2', 'B']);
        if (a && b) {
          const vc = m.vclamp || 390;
          dev({ kind: 'diode', ref: ref, a: N(a), k: N(b), vf: vc, rd: 1.5, zener: true, label: 'MOV' });
          dev({ kind: 'diode', ref: ref, a: N(b), k: N(a), vf: vc, rd: 1.5, zener: true, label: 'MOV' });
        }
        return;
      }
      if (kind === 'probe') {
        const sig = V(ref, ['SIG', '1']), gnd = V(ref, ['GND', '2']);
        if (sig && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(sig), r: m.z || 1e6, label: 'probe' });
        return;
      }
      if (kind === 'charger') {
        const iNet = V(ref, ['IN+', 'IN']);
        const oNet = V(ref, ['OUT+', 'OUT']);
        if (iNet && oNet) dev({ kind: 'res', ref: ref, a: N(iNet), b: N(oNet), r: 0.35, label: 'TP4056' });
        return;
      }
      if (kind === 'bridge') {
        const ac1 = V(ref, ['AC1', 'AC', '~']);
        const ac2 = V(ref, ['AC2']);
        const vp = V(ref, ['VP', '+', 'V+']);
        const vn = V(ref, ['VN', '-', 'V-']);
        if (!ac1 || !ac2 || !vp || !vn) return;
        const vf = m.vf || 1.0, rd = m.ron || 0.4;
        dev({ kind: 'diode', ref: ref, a: N(ac1), k: N(vp), vf: vf, rd: rd });
        dev({ kind: 'diode', ref: ref, a: N(ac2), k: N(vp), vf: vf, rd: rd });
        dev({ kind: 'diode', ref: ref, a: N(vn), k: N(ac1), vf: vf, rd: rd });
        dev({ kind: 'diode', ref: ref, a: N(vn), k: N(ac2), vf: vf, rd: rd });
        return;
      }
      if (kind === 'transformer') {
        const a = V(ref, ['S1', 'SEC1', 'OUT']);
        const b = V(ref, ['S2', 'SEC2']);
        if (a && b) dev({ kind: 'vac', ref: ref, a: N(a), b: N(b), vrms: m.vrms || 12, r: m.r || 0.6 });
        return;
      }
      if (kind === 'mcu') {
        self.mcuParts.push(inst);
        const vin = self.pinNet(ref, [m.vin]);
        const vout = self.pinNet(ref, [m.vout]);
        const gnd = self.pinNet(ref, ['GND']);
        if (m.regulator > 0 && vin && vout && vin !== vout) {
          dev({
            kind: 'reg', ref: ref, in: N(vin), out: N(vout), gnd: N(gnd || 'GND'),
            vout: m.vdd, dropout: 0.5, iq: 0.003, imax: m.regulator, eff: 0.9, topo: 'mcu', isMcu: true
          });
        }
        if (vout) dev({ kind: 'mcuLoad', ref: ref, net: N(vout), vdd: m.vdd, current: m.current || 0.08, isMcu: true });
        return;
      }
      if (kind === 'sensor') {
        self.sensorParts.push(inst);
        const vcc = V(ref, ['VCC', 'VDD', '5V', '3V3']);
        const gnd = V(ref, ['GND']);
        const current = m.current || 0.005;
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: Math.max(20, (m.vmin >= 4.5 ? 5 : 3.3) / current), label: 'carga sensor' });
        const out = V(ref, ['OUT', 'AOUT', 'AO', 'DATA', 'DQ', 'SIG', 'ECHO']);
        if (out) {
          let vmax = m.vout || (m.vmin >= 4.5 ? 5 : 3.3);
          // valor do ambiente, com ajuste individual por componente
          // (env.gasRefs[ref], env.distanceRefs[ref]...), usado pelos sliders.
          const rd = function (env, key, dflt) {
            const map = env[key + 'Refs'];
            if (map && map[ref] !== undefined) return map[ref];
            return env[key] !== undefined ? env[key] : dflt;
          };
          const rn = function (env, key, dflt) {
            const v = Number(rd(env, key, dflt));
            return isFinite(v) ? v : dflt;
          };
          const rb = function (env, key, dflt) {
            const v = rd(env, key, dflt);
            if (typeof v === 'string') return /^(1|true|on|yes)$/i.test(v);
            return !!v;
          };
          let getV = null;
          const outName = m.output;
          if (outName === 'motion') getV = function (env) { return rb(env, 'motion', false) ? vmax : 0; };
          else if (outName === 'gas') getV = function (env) { return vmax * clamp(rn(env, 'gas', 120) / 600, 0, 1); };
          else if (outName === 'air') getV = function (env) { return vmax * clamp(rn(env, 'air', 120) / 600, 0, 1); };
          else if (outName === 'soil') getV = function (env) { return vmax * clamp(1 - rn(env, 'soil', 40) / 100, 0, 1); };
          else if (outName === 'rain') getV = function (env) {
            const v = rd(env, 'rain', false);
            if (typeof v === 'boolean') return v ? vmax : 0;
            return vmax * clamp(Number(v) / 100, 0, 1);
          };
          else if (outName === 'flame') getV = function (env) { return rb(env, 'flame', false) ? vmax * 0.2 : vmax; };
          else if (outName === 'sound') getV = function (env) { return vmax * clamp(rn(env, 'sound', 0.2), 0, 1); };
          else if (outName === 'current') getV = function (env) { return 2.5 + 0.066 * rn(env, 'current', 0); };
          else if (outName === 'distance') getV = function (env) { return clamp(rn(env, 'distance', 100) / 400, 0, 1) * vmax; };
          else if (outName === 'light') getV = function (env) { return vmax * clamp(rn(env, 'lux', 350) / 800, 0, 1); };
          else if (outName === 'metal') getV = function (env) { return rb(env, 'metal', false) ? 0 : vmax; };
          else if (outName === 'presence') getV = function (env) {
            const on = rb(env, 'presence', false) || rb(env, 'motion', false);
            return on ? 0 : vmax;
          };
          else if (outName === 'pressure') getV = function (env) { return vmax * clamp((rn(env, 'pressure', 1013) - 950) / 200, 0, 1); };
          else if (outName === 'loop') getV = function (env) { return clamp(0.6 + rn(env, 'current', 0) * 0.12, 0.6, 3.0); };
          else if (outName === 'acvoltage') getV = function (env) { return vmax * 0.5 + vmax * 0.45 * clamp(rn(env, 'voltage', 127) / 250, 0, 1); };
          else if (outName === 'accurent') getV = function (env) { return vmax * 0.5 + vmax * 0.45 * clamp(rn(env, 'current', 0) / 30, 0, 1); };
          else if (outName === 'flow') getV = function (env) { return vmax * clamp(rn(env, 'flow', 0) / 30, 0, 1); };
          else if (outName === 'level') getV = function (env) { return vmax * clamp(rn(env, 'level', 40) / 100, 0, 1); };
          else if (outName === 'weight') getV = function (env) { return vmax * clamp(rn(env, 'weight', 0) / 5, 0, 1); };
          else if (outName === 'touch') getV = function (env) { return rb(env, 'touch', false) ? vmax : 0; };
          else if (outName === 'tilt') getV = function (env) { return rb(env, 'tilt', false) ? 0 : vmax; };
          else if (outName === 'vibration') getV = function (env) { return rb(env, 'vibration', false) ? 0 : vmax; };
          else if (outName === 'magnetic') getV = function (env) { return rb(env, 'magnetic', false) ? 0 : vmax; };
          if (getV) dev({ kind: 'sensorOut', ref: ref, a: N(out), b: -1, vmax: vmax, r: 470, get: getV, vcc: vcc ? N(vcc) : -1, vmin: m.vmin || 3, output: outName });
        }
        return;
      }
      if (kind === 'ldr' || kind === 'ntc') {
        const a = V(ref, ['1', 'A', '+']);
        const b = V(ref, ['2', 'B', '-']);
        if (a && b) dev({ kind: 'varres', ref: ref, a: N(a), b: N(b), mode: kind, r10: m.r10 || 10000, gamma: m.gamma || 0.7, r25: m.r25 || 10000, beta: m.beta || 3950 });
        return;
      }
      if (kind === 'pot') {
        const a = V(ref, ['A', '1']);
        const w = V(ref, ['W', '2', 'WIPER']);
        const b = V(ref, ['B', '3']);
        if (a && b && w) {
          dev({ kind: 'pot', ref: ref, a: N(a), w: N(w), b: N(w), ohms: m.ohms || 10000, which: 'A' });
          dev({ kind: 'pot', ref: ref, a: N(w), w: N(b), b: N(b), ohms: m.ohms || 10000, which: 'B' });
        }
        return;
      }
      if (kind === 'button' || kind === 'switch') {
        const names = kind === 'switch' ? [['A', '1'], ['C', '2'], ['B', '3']] : [['1', 'A', '+'], ['2', 'B', '-']];
        if (kind === 'switch') {
          const a = V(ref, names[0]), c = V(ref, names[1]), b = V(ref, names[2]);
          if (a && c) dev({ kind: 'switch', ref: ref, a: N(a), b: N(c), on: false, r: 0.05, sw: ref + ':A' });
          if (b && c) dev({ kind: 'switch', ref: ref, a: N(c), b: N(b), on: false, r: 0.05, sw: ref + ':B' });
        } else {
          const a = V(ref, names[0]), b = V(ref, names[1]);
          if (a && b) dev({ kind: 'switch', ref: ref, a: N(a), b: N(b), on: false, r: m.ron || 0.05, sw: ref });
        }
        return;
      }
      if (kind === 'relay') {
        const inNet = V(ref, ['IN']);
        const vcc = V(ref, ['VCC']);
        const gnd = V(ref, ['GND']);
        const com = V(ref, ['COM']), no = V(ref, ['NO']), nc = V(ref, ['NC']);
        if (vcc && gnd) dev({ kind: 'relayCoil', ref: ref, a: N(vcc), b: N(gnd), in: N(inNet), current: m.current || 0.005, activeLow: m.activeLow !== false });
        if (com && no) dev({ kind: 'switch', ref: ref, a: N(com), b: N(no), on: false, r: 0.03, sw: ref + ':NO' });
        if (com && nc) dev({ kind: 'switch', ref: ref, a: N(com), b: N(nc), on: true, r: 0.03, sw: ref + ':NC' });
        return;
      }
      if (kind === 'motor') {
        const a = V(ref, ['+', '1', 'A', 'M+']);
        const b = V(ref, ['-', '2', 'B', 'M-']);
        if (a && b) {
          const st = self.state.motors[ref] || (self.state.motors[ref] = { omega: 0, angle: 0, current: 0, voltage: 0, rpm: 0 });
          dev({ kind: 'motor', ref: ref, a: N(a), b: N(b), r: m.r || 6, ke: m.ke || 0.28, inertia: m.inertia || 0.0015, st: st });
        }
        return;
      }
      if (kind === 'fan' || kind === 'lamp' || kind === 'buzzer' || kind === 'speaker' || kind === 'inductive_load') {
        const a = V(ref, ['+', '1', 'A', 'IN']);
        const b = V(ref, ['-', '2', 'B', 'GND']);
        if (a && b) {
          let r = m.r || 100;
          if (kind === 'fan') r = m.r || 45;
          if (kind === 'lamp') r = m.r || 28.8;
          if (kind === 'speaker') r = 8;
          dev({ kind: 'load', ref: ref, a: N(a), b: N(b), r: r, loadKind: kind, freq: m.freq || 2400 });
        }
        return;
      }
      if (kind === 'rgb_led') {
        const k = V(ref, ['K', 'GND', '4']);
        if (!k) return;
        [['R', 0.62], ['G', 0.62], ['B', 0.62]].forEach(function (ch) {
          const a = V(ref, [ch[0]]);
          if (a) dev({ kind: 'diode', ref: ref, a: N(a), k: N(k), vf: ch[0] === 'R' ? 1.9 : (ch[0] === 'G' ? 2.1 : 3.0), rd: 12, led: true, color: ch[0].toLowerCase() });
        });
        return;
      }
      if (kind === 'ws2812') {
        const vdd = V(ref, ['VDD', 'VCC']);
        const gnd = V(ref, ['GND']);
        if (vdd && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vdd), r: 100, label: 'WS2812' });
        return;
      }
      if (kind === 'servo' || kind === 'stepper' || kind === 'sdcard' || kind === 'ethernet' || kind === 'radio' || kind === 'usb_uart' || kind === 'bt' || kind === 'gsm' || kind === 'display' || kind === 'display_driver' || kind === 'adc_external' || kind === 'io_expander') {
        const vcc = V(ref, ['VCC', 'VDD', '5V', '3V3', 'VSYS', 'V+']);
        const gnd = V(ref, ['GND']);
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: Math.max(15, (m.vmin >= 4.5 ? 5 : 3.3) / (m.current || 0.02)), label: kind });
        return;
      }
      if (kind === 'mic') {
        const vcc = V(ref, ['VCC']);
        const gnd = V(ref, ['GND']);
        const out = V(ref, ['OUT']);
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: 3300, label: 'mic' });
        if (out) dev({ kind: 'mic', ref: ref, a: N(out), b: -1, vcc: vcc ? N(vcc) : -1, gain: m.gain || 100 });
        return;
      }
      if (kind === 'motor_driver') {
        const isTB = /TB6612/.test(inst.type);
        const channels = isTB ? [
          { in1: 'AIN1', in2: 'AIN2', pwm: 'PWMA', o1: 'AO1', o2: 'AO2' },
          { in1: 'BIN1', in2: 'BIN2', pwm: 'PWMB', o1: 'BO1', o2: 'BO2' }
        ] : [
          { in1: 'IN1', in2: 'IN2', pwm: 'EN1', o1: 'OUT1', o2: 'OUT2' },
          { in1: 'IN3', in2: 'IN4', pwm: 'EN2', o1: 'OUT3', o2: 'OUT4' }
        ];
        const vm = V(ref, isTB ? ['VM'] : ['VCC2', 'VCC']);
        const stby = isTB ? V(ref, ['STBY']) : null;
        const vcc = V(ref, isTB ? ['VCC'] : ['VCC1', 'VCC']);
        const gnd = V(ref, ['GND']);
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: 330, label: 'driver' });
        channels.forEach(function (ch) {
          const in1 = V(ref, [ch.in1]), in2 = V(ref, [ch.in2]), pwm = V(ref, [ch.pwm]);
          const o1 = V(ref, [ch.o1]), o2 = V(ref, [ch.o2]);
          if (!vm || !o1 || !o2) return;
          dev({
            kind: 'hbridge', ref: ref, vm: N(vm), in1: in1 ? N(in1) : -1, in2: in2 ? N(in2) : -1,
            pwm: pwm ? N(pwm) : -1, o1: N(o1), o2: N(o2), stby: stby ? N(stby) : null,
            r: m.rmotor || 0.5, imax: m.imax || 1.2
          });
        });
        return;
      }
      if (kind === 'darlington') {
        for (let i = 1; i <= 7; i++) {
          const a = V(ref, ['IN' + i]);
          const o = V(ref, ['OUT' + i]);
          if (a && o) dev({ kind: 'sink', ref: ref, a: N(a), out: N(o), r: 0.2, th: 1.5 });
        }
        return;
      }
      if (kind === 'stepper_driver') {
        const vm = V(ref, ['VMOT']);
        const gnd = V(ref, ['GND']);
        if (vm && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vm), r: 120, label: 'driver passo' });
        return;
      }
      if (kind === 'shift_register') {
        const vcc = V(ref, ['VCC']);
        const gnd = V(ref, ['GND']);
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: 1000, label: '74HC595' });
        const bits = (self.external && self.external[ref]) ? self.external[ref] : 0;
        ['QA', 'QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH'].forEach(function (q, i) {
          const o = V(ref, [q]);
          if (o) dev({ kind: 'srOut', ref: ref, a: N(o), b: -1, bit: (bits >> i) & 1, vcc: vcc ? N(vcc) : -1, bitIndex: i });
        });
        return;
      }
      if (kind === 'opamp') {
        const vcc = V(ref, ['VCC']);
        const gnd = V(ref, ['GND']);
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: 2500, label: 'opamp' });
        [['OUT1', 'IN1+', 'IN1-'], ['OUT2', 'IN2+', 'IN2-']].forEach(function (ch) {
          const out = V(ref, [ch[0]]), ip = V(ref, [ch[1]]), im = V(ref, [ch[2]]);
          if (out && ip && im) {
            dev({ kind: 'opamp', ref: ref, out: N(out), ip: N(ip), im: N(im), vcc: vcc ? N(vcc) : -1, gnd: gnd ? N(gnd) : -1, gain: m.gain || 100000, rout: m.rout || 50 });
          }
        });
        return;
      }
      if (kind === 'timer555') {
        const vcc = V(ref, ['VCC']);
        const gnd = V(ref, ['GND']);
        const out = V(ref, ['OUT']);
        const dis = V(ref, ['DIS']);
        const thr = V(ref, ['THR', 'TRIG']);
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: 1000, label: '555' });
        if (out && vcc && gnd) {
          dev({
            kind: 't555', ref: ref, out: N(out), gnd: N(gnd), vcc: N(vcc),
            dis: dis ? N(dis) : -1, rc: thr ? N(thr) : -1, outState: 1
          });
        }
        return;
      }
      if (kind === 'audio_amp') {
        // Aceita os nomes reais de cada CI: PAM8403 (L_IN/R_IN/L_OUT±),
        // LM386 (IN+/IN-/OUT) e TDA2030 (+IN/-IN/OUT).
        const vcc = V(ref, ['VCC', 'V+']);
        const gnd = V(ref, ['GND', 'V-']);
        if (vcc && gnd) dev({ kind: 'res', ref: ref, a: N(gnd), b: N(vcc), r: 75, label: 'amp audio' });
        const lin = V(ref, ['L_IN', 'IN+', '+IN', 'IN']);
        const nin = V(ref, ['IN-', '-IN']);
        const lo1 = V(ref, ['L_OUT+', 'OUT+', 'OUT']);
        const lo2 = V(ref, ['L_OUT-', 'OUT-']);
        if (vcc && lo1) dev({
          kind: 'audamp', ref: ref, inp: lin ? N(lin) : -1, inpNeg: nin ? N(nin) : -1,
          dif: !!nin, out: N(lo1), outNeg: lo2 ? N(lo2) : -1, vcc: N(vcc), gain: m.gain || 20
        });
        return;
      }
      if (kind === 'optocoupler') {
        const a = V(ref, ['A']), k = V(ref, ['K']);
        const c = V(ref, ['C']), e = V(ref, ['E']);
        if (a && k) dev({ kind: 'diode', ref: ref, a: N(a), k: N(k), vf: 1.2, rd: 20, led: true, color: 'ir' });
        if (c && e) dev({ kind: 'opto', ref: ref, ledA: a ? N(a) : -1, ledK: k ? N(k) : -1, c: N(c), e: N(e) });
        return;
      }
      // fallback: todo componente alimentado tem uma carga mínima, mantendo GND e VCC referenciados
      const fv = V(ref, ['VCC', 'VDD', 'V+', 'VIN', '5V', '3V3', 'VCC1', 'VS']);
      const fg = V(ref, ['GND', 'GND1', 'V-', 'GND2', 'COM']);
      if (fv && fg) dev({ kind: 'res', ref: ref, a: N(fg), b: N(fv), r: 4700, label: 'carga ' + kind });
    });

    // resistores internos de pull nos drivers etc. já incluídos
    this.devices.forEach(function (d) { if (d.kind === 'switch') d.on = !!d.on; });
  };

  Simulator.prototype.stamp = function (A, b, V, opts) {
    const n = b.length;
    const addG = function (a, c, g) {
      if (a >= 0) A[a][a] += g;
      if (c >= 0) A[c][c] += g;
      if (a >= 0 && c >= 0) { A[a][c] -= g; A[c][a] -= g; }
    };
    const addI = function (from, to, i) {
      if (from >= 0) b[from] -= i;
      if (to >= 0) b[to] += i;
    };
    const vAt = function (i) { return i >= 0 ? (V[i] || 0) : 0; };
    const self = this;
    const env = opts.env || this.env;
    const t = opts.time || 0;
    // Transiente de verdade (osciloscópio) × integração ao vivo (tela).
    // No modo ao vivo o capacitor continua integrando (companion model), mas
    // as fontes CA ficam no valor DC equivalente — senão, com t fixo em 0,
    // sin(0)=0 e todo circuito com transformador/AC aparecia zerado na tela.
    const transient = !!opts.transient;
    const dynamic = transient || !!opts.live;
    const dt = opts.dt || 0.001;

    this.devices.forEach(function (d) {
      switch (d.kind) {
        case 'res':
          addG(d.a, d.b, 1 / d.r);
          break;
        case 'cap':
          if (dynamic) {
            const g = d.c / dt;
            addG(d.a, d.b, g);
            addI(d.a, d.b, -g * d.vprev);
          }
          break;
        case 'ind':
          if (dynamic) {
            const g = dt / d.l;
            addG(d.a, d.b, g);
            addI(d.a, d.b, d.iprev);
          } else {
            addG(d.a, d.b, 1 / Math.max(0.001, d.r));
          }
          break;
        case 'diode': {
          const vd = vAt(d.a) - vAt(d.k);
          if (d.is > 0) {
            // Limitação de tensão de junção (estilo SPICE) para o Newton
            // não saltar para a região exponencial e divergir.
            const vt = (d.n || 1.8) * VT;
            const vcrit = vt * Math.log(vt / (Math.SQRT2 * Math.max(1e-30, d.is)));
            const vold = d.vlim || 0;
            let vlim = vd;
            if (vd > vcrit && Math.abs(vd - vold) > 2 * vt) {
              if (vold > 0) {
                const arg = 1 + (vd - vold) / vt;
                vlim = arg > 0 ? vold + vt * Math.log(arg) : vcrit;
              } else vlim = vcrit;
            }
            if (!isFinite(vlim)) vlim = vcrit;
            d.vlim = vlim;
            const ev = diodeEval(d, vlim);
            addG(d.a, d.k, ev.g);
            addI(d.a, d.k, ev.i - ev.g * vlim);
          } else if (vd > d.vf) {
            const g = 1 / d.rd;
            addG(d.a, d.k, g);
            addI(d.a, d.k, -g * d.vf);
          } else {
            addG(d.a, d.k, 1e-11);
          }
          break;
        }
        case 'vsrc': {
          let vv = d.v;
          if (env.vsrc && env.vsrc[d.ref] !== undefined) vv = Number(env.vsrc[d.ref]);
          if (d.usb && opts.usb === false) vv = 0;
          if (d.solar) vv = opts.light === false ? 0 : vv;
          addG(d.a, d.b, 1 / d.r);
          addI(d.b, d.a, vv / d.r);
          break;
        }
        case 'vac': {
          let vv, freq = d.freq || 60;
          const tt = t + (d.t0 || 0);
          const vrms = (env.acVolt && env.acVolt[d.ref] !== undefined) ? Number(env.acVolt[d.ref]) : d.vrms;
          if (d.vfd) {
            // VFD: AI1 0–10 V -> 0–50 Hz; DI1 liga em 30 Hz; DI2 inverte o sentido.
            // A rampa é atualizada UMA vez por solve (não a cada iteração de Newton).
            const vfd = self.state.vfd || (self.state.vfd = {});
            const st = vfd[d.ref] || (vfd[d.ref] = { freq: 0, dir: 1, rpm: 0 });
            let f = 0;
            if (env.vfdFreq && env.vfdFreq[d.ref] !== undefined) f = clamp(Number(env.vfdFreq[d.ref]) / 50, 0, 1) * 50;
            else if (d.ai >= 0) f = clamp(vAt(d.ai) / 10, 0, 1) * 50;
            else if (d.di1 >= 0 && vAt(d.di1) > 2) f = 30;
            if (d.vfdSeq !== self.solveSeq) {
              d.vfdSeq = self.solveSeq;
              st.freq += (f - st.freq) * 0.25; // rampa de aceleração
              st.dir = d.di2 >= 0 && vAt(d.di2) > 2 ? -1 : 1;
              const poles = (d.policy && d.policy.poles) || 4;
              st.rpm = st.freq > 0.2 ? (120 * st.freq / poles) * 0.97 * st.dir : 0;
            }
            const vscale = clamp(st.freq / 50, 0, 1);
            freq = Math.max(1, st.freq || 1);
            if (transient) vv = vrms * Math.SQRT2 * vscale * Math.sin(2 * Math.PI * freq * tt);
            else vv = vrms * 0.9 * vscale;
          } else if (opts.acOn === false) vv = 0;
          else if (transient) vv = vrms * Math.SQRT2 * Math.sin(2 * Math.PI * freq * tt);
          else vv = vrms * Math.SQRT2 * 0.9;
          addG(d.a, d.b, 1 / d.r);
          addI(d.b, d.a, vv / d.r);
          d.lastVv = vv;
          break;
        }
        case 'mosfet': {
          const vgs = d.pmos ? vAt(d.s) - vAt(d.g) : vAt(d.g) - vAt(d.s);
          const on = vgs > d.vth;
          addG(d.d, d.s, on ? 1 / d.ron : 1e-9);
          break;
        }
        case 'bjt': {
          // Junção base-emissor como diodo (Vf ~0,62 V, rd 50 Ω) em série com
          // o resistor externo; Ic = beta·Ib limitado pelo Imax. É o modelo
          // comportamental que faz NPN/PNP chavearem cargas reais no DC.
          const vf = 0.62, rd = 50, vbe = d.npn ? vAt(d.b) - vAt(d.e) : vAt(d.e) - vAt(d.b);
          const on = vbe > vf;
          if (on) {
            const g = 1 / rd;
            addG(d.b, d.e, g);
            if (d.npn) addI(d.b, d.e, -g * vf); else addI(d.e, d.b, -g * vf);
          } else addG(d.b, d.e, 1e-7);
          const ib = on ? (vbe - vf) / rd : 0;
          const ic = clamp(d.beta * ib, 0, d.imax || 0.6);
          const ron = on && ic > 1e-9 ? Math.max((d.vsat || 0.2) / ic, 0.35) : 1e9;
          addG(d.c, d.e, 1 / ron);
          break;
        }
        case 'reg': {
          const vin = vAt(d.in) - vAt(d.gnd);
          let vout = (env.vout && env.vout[d.ref] !== undefined) ? Number(env.vout[d.ref]) : d.vout;
          if (d.topo === 'boost') {
            vout = vout;
          } else if (d.topo !== 'mcu' && d.topo !== 'ldo100' && d.topo !== 'ldo') {
            if (vin < vout + d.dropout) vout = Math.max(0, vin - d.dropout);
          } else {
            if (vin < vout + d.dropout) vout = Math.max(0, vin - d.dropout);
          }
          if (d.in < 0) vout = (env.vout && env.vout[d.ref] !== undefined) ? Number(env.vout[d.ref]) : d.vout;
          const vo = clamp(vout, 0, (env.vout && env.vout[d.ref] !== undefined ? Number(env.vout[d.ref]) : d.vout) + 0.2);
          const g = 1 / 0.03;
          addG(d.out, d.gnd, g);
          addI(d.gnd, d.out, vo * g);
          if (d.in >= 0) {
            const voutPrev = vAt(d.out) - vAt(d.gnd);
            const iout = Math.max(0, (vo - voutPrev) * g);
            const iin = d.iq + (d.eff > 0 ? iout * (vo / Math.max(1, vin)) / d.eff : iout);
            if (vin > 0.4) addI(d.in, d.gnd, Math.min(iin, 8));
          }
          break;
        }
        case 'mcuLoad': {
          const cur = (opts.mcuCurrent && opts.mcuCurrent[d.ref]) || d.current;
          addG(d.net, -1, cur / Math.max(0.3, d.vdd));
          break;
        }
        case 'sensorOut': {
          if (d.vcc >= 0 && vAt(d.vcc) < d.vmin * 0.8) break;
          const vv = d.get(env);
          const g = 1 / d.r;
          addG(d.a, d.b, g);
          addI(d.b, d.a, vv * g);
          break;
        }
        case 'mic': {
          const vccv = d.vcc >= 0 ? vAt(d.vcc) : 3.3;
          let vv = vccv / 2;
          if (transient && opts.sound > 0) vv += (opts.sound || 0) * 0.8 * Math.sin(2 * Math.PI * 440 * t);
          addG(d.a, -1, 1 / 1000);
          addI(-1, d.a, vv / 1000);
          break;
        }
        case 'varres': {
          let r;
          const lux = (env.luxRefs && env.luxRefs[d.ref] !== undefined) ? Number(env.luxRefs[d.ref]) : env.lux;
          const temp = (env.tempRefs && env.tempRefs[d.ref] !== undefined) ? Number(env.tempRefs[d.ref]) : env.temperature;
          if (d.mode === 'ldr') r = Math.max(50, d.r10 * Math.pow(10 / Math.max(0.2, lux || 1), d.gamma));
          else r = d.r25 * Math.exp(d.beta * (1 / ((temp || 25) + 273.15) - 1 / 298.15));
          addG(d.a, d.b, 1 / Math.max(10, r));
          break;
        }
        case 'pot': {
          // posição 0..1 do cursor: 0 = terminal B (GND), 1 = terminal A (VCC).
          // env.pots[ref] permite ajustar cada potenciômetro individualmente
          // pelo slider aberto ao clicar no componente.
          const pv = (env.pots && env.pots[d.ref] !== undefined) ? env.pots[d.ref] : env.pot;
          const pos = clamp(pv === undefined ? 0.5 : pv, 0, 1);
          const r = Math.max(1, d.ohms * (d.which === 'A' ? (1 - pos) : pos));
          addG(d.a, d.b, 1 / r);
          break;
        }
        case 'switch': {
          // Chave de 2 pinos (push-button/SPST): o botão do painel é o estado.
          // Chave deslizante SPDT (A-C / B-C): o botão do painel escolhe a
          // posição "B"; sem ele fica em "A". Antes um clique em "Fechada"
          // ligava A e B juntos, curto-circuitando o meio da chave.
          const bset = env.buttons && env.buttons[d.ref];
          const posB = opts.switchPos ? opts.switchPos[d.ref] === 'B'
            : (bset !== undefined ? !!bset : false);
          let on = d.on;
          if (d.sw === d.ref) on = bset !== undefined ? !!bset : on;
          else if (d.sw === d.ref + ':A') on = !posB;
          else if (d.sw === d.ref + ':B') on = posB;
          addG(d.a, d.b, on ? 1 / d.r : 1e-10);
          break;
        }
        case 'fuse': {
          const st = d.st || self.state.fuses[d.ref];
          if (st && st.blown) addG(d.a, d.b, 1e-12);
          else addG(d.a, d.b, 1 / d.r);
          break;
        }
        case 'relayCoil': {
          const st = self.state.relays[d.ref] || (self.state.relays[d.ref] = { energized: false });
          const vin = d.in >= 0 ? vAt(d.in) - vAt(d.b) : 5;
          const want = d.activeLow ? (vin < 1.2) : (vin > 2.2);
          if (st.energized ? vin > 2.6 : want) st.energized = want ? true : st.energized;
          if (!want && vin > 2.6) st.energized = false;
          const cur = st.energized ? d.current : d.current * 0.15;
          addG(d.a, d.b, 1 / Math.max(10, (vAt(d.a) - vAt(d.b) || 5) / cur));
          break;
        }
        case 'motor': {
          const emf = d.ke * d.st.omega;
          const g = 1 / d.r;
          addG(d.a, d.b, g);
          addI(d.b, d.a, emf * g);
          break;
        }
        case 'load':
          addG(d.a, d.b, 1 / d.r);
          break;
        case 'hbridge': {
          const stbyOn = d.stby === null ? true : (vAt(d.stby) > 1.2);
          if (!stbyOn) break;
          const vdd = Math.max(0.1, opts.mcuVdd || 3.3);
          const in1 = d.in1 >= 0 ? vAt(d.in1) : 0;
          const in2 = d.in2 >= 0 ? vAt(d.in2) : 0;
          let duty = d.pwm >= 0 ? clamp(vAt(d.pwm) / vdd, 0, 1) : 1;
          if (d.pwm < 0) duty = 1;
          const vm = vAt(d.vm);
          const fwd = in1 > 1.2 && in2 < 1.2;
          const rev = in2 > 1.2 && in1 < 1.2;
          const brake = in1 > 1.2 && in2 > 1.2;
          if (brake) {
            addG(d.o1, -1, 1 / d.r); addG(d.o2, -1, 1 / d.r);
          } else if (fwd) {
            addG(d.o1, -1, 1 / d.r); addI(-1, d.o1, vm * duty / d.r);
            addG(d.o2, -1, 1 / d.r);
          } else if (rev) {
            addG(d.o2, -1, 1 / d.r); addI(-1, d.o2, vm * duty / d.r);
            addG(d.o1, -1, 1 / d.r);
          }
          break;
        }
        case 'sink':
          if (vAt(d.a) > d.th) addG(d.out, -1, 1 / d.r);
          else addG(d.out, -1, 1e-9);
          break;
        case 'srOut': {
          if (!d.bit) break;
          const vv = d.vcc >= 0 ? vAt(d.vcc) : 3.3;
          addG(d.a, -1, 1 / 50);
          addI(-1, d.a, vv / 50);
          break;
        }
        case 'opamp': {
          // Amplificador operacional com saturação suave:
          //   Vout = centro + meiaFaixa · tanh(A · (Vp − Vn) / meiaFaixa)
          // A curva tanh (linearizada por Newton) converge em laços de
          // realimentação e satura sozinha perto dos trilhos de alimentação,
          // sem precisar de diodos de grampeamento.
          const g = d.gain || 100000, ro = d.rout || 50;
          const vsup = d.vcc >= 0 ? vAt(d.vcc) : 5;
          const vlow = d.gnd >= 0 ? vAt(d.gnd) : 0;
          const meio = (vsup + vlow) / 2;
          const faixa = Math.max(0.05, (vsup - vlow) / 2 - 0.05);
          const vd = (d.ip >= 0 ? vAt(d.ip) : 0) - (d.im >= 0 ? vAt(d.im) : 0);
          const xraw = Math.max(-40, Math.min(40, (g / faixa) * vd));
          // Limite de passo (estilo pnjlim do SPICE): impede o Newton de
          // "pular" por cima da região linear quando sai da saturação.
          if (d.xlim === undefined || !isFinite(d.xlim)) d.xlim = xraw;
          const dx = xraw - d.xlim;
          const x = d.xlim + Math.max(-1.5, Math.min(1.5, dx));
          d.xlim = x;
          const th = Math.tanh(x);
          const alvo = meio + faixa * th;
          addG(d.out, d.gnd, 1 / ro);
          addI(d.gnd, d.out, alvo / ro);
          const gm = (g / ro) * (1 - th * th);
          if (d.out >= 0) {
            if (d.ip >= 0) A[d.out][d.ip] -= gm;
            if (d.im >= 0) A[d.out][d.im] += gm;
          }
          break;
        }
        case 't555': {
          // 555 astável real: comparadores em 1/3 e 2/3 de VCC, descarga por
          // transistor interno no pino DIS. A saída é um estágio push-pull.
          let vccv = d.vcc >= 0 ? vAt(d.vcc) : 0;
          if (!(vccv > 0.5)) vccv = d.vccNom || 5; // 1ª iteração ainda sem solução
          else d.vccNom = vccv;
          const vgnd = vAt(d.gnd);
          if (d.t555seq !== self.solveSeq) {
            d.t555seq = self.solveSeq;
            const vrc = d.rc >= 0 ? vAt(d.rc) : vgnd;
            const hi = vgnd + (vccv - vgnd) * 0.66;
            const lo = vgnd + (vccv - vgnd) * 0.34;
            if (d.outState === undefined) d.outState = 1;
            if (d.outState && vrc >= hi) d.outState = 0;
            else if (!d.outState && vrc <= lo) d.outState = 1;
          }
          const alvo = d.outState ? vccv : vgnd;
          addG(d.out, d.gnd, 1 / 10);
          addI(d.gnd, d.out, alvo / 10);
          if (d.dis >= 0) addG(d.dis, d.gnd, d.outState ? 1e-9 : 1 / 10);
          break;
        }
        case 'osc': {
          let vv = 0;
          if (transient) vv = (Math.sin(2 * Math.PI * d.freq * t) > 0 ? 1 : 0) * 0.9 * (d.vcc >= 0 ? vAt(d.vcc) : 5);
          else vv = 0.5 * (d.vcc >= 0 ? vAt(d.vcc) : 5);
          addG(d.a, -1, 1 / 100);
          addI(-1, d.a, vv / 100);
          break;
        }
        case 'audamp': {
          const mid = (d.vcc >= 0 ? vAt(d.vcc) : 5) / 2;
          // entrada diferencial (LM386/TDA2030) ou referenciada ao mid (PAM)
          const refv = d.dif ? (d.inpNeg >= 0 ? vAt(d.inpNeg) : 0) : mid;
          let drive = 0;
          if (d.inp >= 0) drive = clamp((vAt(d.inp) - refv) * d.gain, -mid + 0.1, mid - 0.1);
          addG(d.out, -1, 1 / 1.2);
          addI(-1, d.out, (mid + drive) / 1.2);
          if (d.outNeg >= 0) {
            addG(d.outNeg, -1, 1 / 1.2);
            addI(-1, d.outNeg, (mid - drive) / 1.2);
          }
          break;
        }
        case 'opto': {
          const vf = 1.2;
          const vled = vAt(d.ledA) - vAt(d.ledK);
          const iLed = vled > vf ? (vled - vf) / 20 : 0;
          const on = iLed > 0.002;
          addG(d.c, d.e, on ? 1 / 10 : 1e-9);
          break;
        }
      }
    });

    // MCU pin drivers / inputs
    this.mcuParts.forEach(function (inst) {
      const model = inst.part.model;
      const ref = inst.ref;
      const map = self.partNets[ref] || {};
      const voutNet = self.pinNet(ref, [model.vout]);
      const vccNode = self.N(voutNet);
      const vccVal = vAt(vccNode);
      const vinNet = self.pinNet(ref, [model.vin]);
      const vinVal = vinNet ? vAt(self.N(vinNet)) : 0;
      // Se o regulador interno do módulo não tem rede de saída declarada
      // (ex.: projeto usa só VIN), o nível lógico acompanha a entrada.
      const vdd = voutNet
        ? Math.min(model.vdd, Math.max(0, vccVal))
        : Math.min(model.vdd, Math.max(0, vinVal - (model.dropout || 0.5)));
      const pins = (opts.pins && opts.pins[ref]) || self.pinStates[ref] || {};
      Object.keys(map).forEach(function (logical) {
        const ni = self.N(map[logical]);
        if (ni < 0) return;
        const st = pins[logical] || { mode: 'input' };
        if (st.mode === 'output' || st.mode === 'pwm') {
          const val = clamp(st.value === undefined ? 0 : st.value, 0, 1);
          const vh = vdd > 0.2 ? vdd : 0;
          addG(ni, -1, 1 / 30);
          addI(-1, ni, vh * val / 30);
        } else {
          addG(ni, -1, 1e-6);
          if (st.pullup && vccNode >= 0) addG(ni, vccNode, 1 / 45000);
        }
      });
    });

    // gmin para evitar singularidade
    for (let i = 0; i < n; i++) A[i][i] += 1e-12;
  };

  Simulator.prototype.dc = function (opts) {
    opts = opts || {};
    const N = this.nodeNames.length;
    this.solveSeq = (this.solveSeq || 0) + 1;
    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (!N) {
      // Tudo no mesmo nó (GND): um curto direto na fonte não gera nó para o
      // MNA resolver, mas é justamente o caso mais grave e precisa aparecer.
      const shortFaults = [];
      const partNets0 = {};
      this.project.nets.forEach(function (n) {
        n.pins.forEach(function (p) {
          const k = String(p.ref).toUpperCase();
          (partNets0[k] || (partNets0[k] = {}))[String(p.logical).toUpperCase()] = n.name;
        });
      });
      this.project.parts.forEach(function (inst) {
        const m = (inst.part && inst.part.model) || {};
        if (m.kind !== 'vsrc' && m.kind !== 'acdc') return;
        const map = partNets0[String(inst.ref).toUpperCase()] || {};
        const nets = Object.keys(map).map(function (k) { return map[k]; });
        if (nets.length < 2) return;
        const first = nets[0];
        if (!nets.every(function (x) { return x === first; })) return;
        const v = Number(m.v || m.vrms || 0);
        const limit = Number(m.imax) || 0;
        if (!(v > 0) || !(limit > 0)) return;
        const current = v / Math.max(0.001, Number(m.r) || 0.05);
        shortFaults.push({
          ref: inst.ref, type: inst.type, kind: 'short', label: inst.part.name || inst.ref,
          current: current, limit: limit, ratio: current / limit, source: true
        });
      });
      return { V: { GND: 0 }, currents: {}, tel: {}, motors: {}, relays: {}, fuses: {}, faults: shortFaults, nodeNames: [], iters: 0, solveMs: 0, converged: true, warnings: [] };
    }
    const self = this;
    const plan = this.prepareSolve();
    const A = plan.A, b = plan.b;
    let V = new Float64Array(N);
    if (this.lastV.length === N) for (let i = 0; i < N; i++) V[i] = this.lastV[i];
    let converged = false, iters = 0;
    let damp = 0.65, prevBest = Infinity;
    for (let iter = 0; iter < 90; iter++) {
      iters = iter + 1;
      this.clearStamp();
      this.stamp(A, b, V, opts);
      const newV = solveLinear(A, b);
      let maxd = 0;
      for (let i = 0; i < N; i++) {
        const d = Math.abs(newV[i] - V[i]);
        if (d > maxd) maxd = d;
      }
      // amortecimento adaptativo: laços realimentados de alto ganho (op-amp)
      // alternam entre os trilhos; reduzir o passo quando o erro para de cair.
      if (maxd > prevBest * 0.95) damp = Math.max(0.22, damp * 0.72);
      else damp = Math.min(1, damp * 1.06);
      if (maxd < prevBest) prevBest = maxd;
      for (let i = 0; i < N; i++) V[i] = V[i] + (newV[i] - V[i]) * damp;
      if (maxd < 2e-5) { converged = true; break; }
    }
    // reavalia uma última vez para consistência
    this.clearStamp();
    this.stamp(A, b, V, opts);
    const Vf = solveLinear(A, b);
    for (let i = 0; i < N; i++) V[i] = isFinite(Vf[i]) ? Vf[i] : V[i];
    this.lastV = new Float64Array(V);

    // Integração ao vivo: cada solve da interface avança C e L como um passo
    // de tempo real (companion model de Euler implícito). É isso que faz o
    // capacitor carregar/descarregar e o LED apagar devagar. O transient()
    // atualiza os estados por conta própria, então não duplicamos lá.
    if (opts.live && !opts.transient) {
      const ldt = Math.max(0.0005, Number(opts.dt) || 0.09);
      this.devices.forEach(function (d) {
        if (d.kind === 'cap') d.vprev = (V[d.a] || 0) - (V[d.b] || 0);
        else if (d.kind === 'ind') d.iprev = (d.iprev || 0) + (ldt / d.l) * ((V[d.a] || 0) - (V[d.b] || 0));
      });
    }

    const Vmap = { GND: 0 };
    this.nodeNames.forEach(function (n, i) { Vmap[n] = V[i]; });
    const vAt = function (i) { return i >= 0 ? (V[i] || 0) : 0; };

    // estágio de potência discreto: integra a rampa do inversor uma vez por
    // solve, usando o barramento DC real e o comando do ESP32.
    if (this.inverter) {
      const info = this.inverter;
      const cmds = this.state.inverters || {};
      const keys = Object.keys(cmds);
      const cmd = keys.length ? cmds[keys[0]] : null;
      const st = this.state.inverter || (this.state.inverter = {
        freq: 0, rpm: 0, dir: 1, run: false, bus: 0, voltage: 0, current: 0
      });
      if (cmd) {
        const target = cmd.run ? cmd.freq : 0;
        // rampa em Hz/s: percorre 0→50 Hz no tempo configurado (padrão 20 s)
        const dtSolve = Math.max(0.001, opts.dt || 0.09);
        const stepHz = Math.max(0.05, 50 * dtSolve / Math.max(0.5, cmd.ramp || 20));
        const df = target - st.freq;
        st.freq += Math.abs(df) <= stepHz ? df : Math.sign(df) * stepHz;
        st.dir = cmd.dir;
        st.run = !!cmd.run;
      }
      const busPv = info.busP >= 0 ? (V[info.busP] || 0) : 0;
      const busNv = info.busN >= 0 ? (V[info.busN] || 0) : 0;
      st.bus = Math.max(0, busPv - busNv);
      const mod = clamp(st.freq / 50, 0, 1);
      st.voltage = st.bus * mod * 0.95;
      st.rpm = st.freq > 0.15 ? 120 * st.freq / (info.poles || 4) * 0.97 * st.dir : 0;
      const iNom = info.pmax / (Math.sqrt(3) * Math.max(24, info.vnom) * 0.85);
      st.current = st.freq > 0.15 ? iNom * clamp(st.freq / 50, 0.3, 1) : 0;
      info.motorRefs.forEach(function (ref) {
        const ms = self.state.motors[ref];
        if (ms) {
          ms.rpm = st.rpm;
          ms.omega = Math.abs(st.rpm) * 2 * Math.PI / 60;
          ms.voltage = st.voltage;
          ms.current = st.current;
          ms.freq = st.freq;
        }
      });
    }

    const currents = {};
    const tel = {};
    const motors = {};
    const relays = {};
    const fuses = {};
    let fuseBlew = false;
    const env = opts.env || this.env;

    this.devices.forEach(function (d) {
      let i = 0;
      if (d.kind === 'res') i = (vAt(d.a) - vAt(d.b)) / d.r;
      else if (d.kind === 'cap' || d.kind === 'ind') i = 0;
      else if (d.kind === 'diode') {
        const vd = vAt(d.a) - vAt(d.k);
        i = d.is > 0 ? diodeEval(d, vd).i : (vd > d.vf ? (vd - d.vf) / d.rd : 0);
        d.lastI = i;
      } else if (d.kind === 'vsrc' || d.kind === 'vac') {
        let vv = d.v;
        if (d.kind === 'vsrc' && d.usb && opts.usb === false) vv = 0;
        if (d.kind === 'vsrc' && d.solar && opts.light === false) vv = 0;
        if (d.kind === 'vac') {
          vv = d.lastVv !== undefined ? d.lastVv :
            (opts.acOn === false ? 0 : (opts.transient ? d.vrms * Math.SQRT2 * Math.sin(2 * Math.PI * (d.freq || 60) * (opts.time || 0)) : d.vrms * Math.SQRT2 * 0.9));
        }
        i = (vv - (vAt(d.a) - vAt(d.b))) / d.r;
        d.lastI = i;
      } else if (d.kind === 'reg') {
        i = Math.max(0, (Math.min(d.vout, Math.max(0, vAt(d.in) - vAt(d.gnd) - (d.topo === 'boost' ? -99 : d.dropout))) - (vAt(d.out) - vAt(d.gnd))) / 0.03);
        if (d.in < 0) i = Math.max(0, (d.vout - (vAt(d.out) - vAt(d.gnd))) / 0.03);
        d.lastI = i;
      } else if (d.kind === 'switch') {
        const bset = env.buttons && env.buttons[d.ref];
        const posB = opts.switchPos ? opts.switchPos[d.ref] === 'B'
          : (bset !== undefined ? !!bset : false);
        let on = d.on;
        if (d.sw === d.ref) on = bset !== undefined ? !!bset : on;
        else if (d.sw === d.ref + ':A') on = !posB;
        else if (d.sw === d.ref + ':B') on = posB;
        i = on ? (vAt(d.a) - vAt(d.b)) / d.r : 0;
      } else if (d.kind === 'fuse') {
        const st = d.st || (self.state.fuses[d.ref] = { blown: false, current: 0 });
        i = st.blown ? 0 : (vAt(d.a) - vAt(d.b)) / d.r;
        st.current = i;
        st.rating = d.rating;
        st.peak = Math.max(st.peak || 0, Math.abs(i));
        if (!st.blown && Math.abs(i) > d.rating) { st.blown = true; fuseBlew = true; }
        fuses[d.ref] = { current: i, rating: d.rating, blown: !!st.blown, peak: st.peak };
      } else if (d.kind === 'mosfet') {
        // O transistor não tem ramo próprio no MNA (é chave resistiva); a
        // corrente é lida pela queda Vds/ron para poder detectar sobrecorrente.
        const vds = vAt(d.d) - vAt(d.s);
        const vgs = d.pmos ? vAt(d.s) - vAt(d.g) : vAt(d.g) - vAt(d.s);
        i = vgs > d.vth ? vds / Math.max(1e-6, d.ron) : 0;
        d.lastI = i;
      } else if (d.kind === 'bjt') {
        // Espelha exatamente o modelo de chave usado no stamp: Ic limitado
        // por beta·Ib e pelo imax do transistor.
        const vbe = d.npn ? vAt(d.b) - vAt(d.e) : vAt(d.e) - vAt(d.b);
        const on = vbe > 0.62;
        const ib = on ? (vbe - 0.62) / 50 : 0;
        const ic = clamp(d.beta * ib, 0, d.imax || 0.6);
        const ron = on && ic > 1e-9 ? Math.max((d.vsat || 0.2) / ic, 0.35) : 1e9;
        i = (vAt(d.c) - vAt(d.e)) / ron;
        d.lastI = i;
      } else if (d.kind === 'motor') {
        i = (vAt(d.a) - vAt(d.b) - d.ke * d.st.omega) / d.r;
        d.lastI = i;
        d.st.current = i;
        d.st.voltage = vAt(d.a) - vAt(d.b);
        d.st.rpm = d.st.omega * 60 / (2 * Math.PI);
        motors[d.ref] = d.st;
      } else if (d.kind === 'load') {
        i = (vAt(d.a) - vAt(d.b)) / d.r;
      } else if (d.kind === 'mcuLoad') {
        const cur = (opts.mcuCurrent && opts.mcuCurrent[d.ref]) || d.current;
        i = d.vdd > 0 ? vAt(d.net) * cur / d.vdd : 0;
      } else if (d.kind === 'hbridge') {
        i = 0;
      } else if (d.kind === 'sink') {
        i = vAt(d.a) > d.th ? vAt(d.out) / d.r : 0;
      } else if (d.kind === 'relayCoil') {
        const st = self.state.relays[d.ref] || { energized: false };
        i = st.energized ? d.current : d.current * 0.15;
        relays[d.ref] = { energized: !!st.energized };
      } else if (d.kind === 'sensorOut' || d.kind === 'srOut' || d.kind === 'mic' || d.kind === 'osc') {
        i = 0;
      } else if (d.kind === 'varres') {
        i = 0;
      } else if (d.kind === 'opto' || d.kind === 'opamp' || d.kind === 'audamp') {
        i = 0;
      }
      currents[d.id] = i;
      if (!tel[d.ref]) tel[d.ref] = { v: 0, i: 0, is: 0, p: 0 };
      tel[d.ref].i += Math.abs(i);
      tel[d.ref].is += i; // corrente com sinal (oscila em CA)
      tel[d.ref].p += Math.abs(i * (vAt(d.a) - vAt(d.b)));
    });

    // pós-processa motores (integra velocidade)
    const dt = opts.dt || 0.016;
    this.devices.forEach(function (d) {
      if (d.kind !== 'motor') return;
      const I = d.lastI || 0;
      const torque = 0.02 * I + (d.ke * I);
      d.st.omega += ((torque - 0.002 * d.st.omega) / d.inertia) * dt;
      if (d.st.omega < 0) d.st.omega = 0;
      const maxRpm = d.ke > 0 ? 9000 : 3000;
      const maxOmega = maxRpm * 2 * Math.PI / 60;
      if (d.st.omega > maxOmega) d.st.omega = maxOmega;
      if (isNaN(d.st.omega)) d.st.omega = 0;
      d.st.angle = (d.st.angle + d.st.omega * dt) % (Math.PI * 2);
      d.st.rpm = d.st.omega * 60 / (2 * Math.PI);
    });

    // contatos do relé
    this.devices.forEach(function (d) {
      if (d.kind !== 'switch' || !/:NO|:NC/.test(String(d.sw))) return;
      const st = self.state.relays[d.ref];
      if (!st) return;
      const isNO = /:NO/.test(d.sw);
      d.on = isNO ? st.energized : !st.energized;
    });

    // PWM: o solver usa a tensão média, mas um LED chaveado acende
    // proporcionalmente ao duty. Mapeia a raiz resistiva de cada pino PWM.
    const pwmRoots = {};
    const pwmFind = (function () {
      const parent = {};
      function key(i) { return i < 0 ? 'GND' : String(i); }
      function find(x) {
        x = key(x);
        if (parent[x] === undefined) parent[x] = x;
        while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
        return x;
      }
      function union(a, b) { a = find(a); b = find(b); if (a !== b) parent[a] = b; }
      self.devices.forEach(function (d) { if (d.kind === 'res') union(d.a, d.b); });
      Object.keys(self.pinStates || {}).forEach(function (ref) {
        const pins = self.pinStates[ref] || {};
        const map = self.partNets[ref] || {};
        Object.keys(pins).forEach(function (logical) {
          const st = pins[logical];
          if (!st || st.mode !== 'pwm' || !map[logical]) return;
          const ni = self.N(map[logical]);
          if (ni < 0) return;
          const root = find(ni);
          pwmRoots[root] = Math.max(pwmRoots[root] || 0, clamp(st.value || 0, 0, 1));
        });
      });
      return find;
    })();

    // telemetria por componente
    this.project.parts.forEach(function (inst) {
      const ref = inst.ref;
      const map = self.partNets[ref] || {};
      let vmax = 0;
      Object.keys(map).forEach(function (p) { const v = Vmap[map[p]]; if (v > vmax) vmax = v; });
      if (!tel[ref]) tel[ref] = { v: vmax, i: 0, is: 0, p: 0 };
      else tel[ref].v = Math.max(tel[ref].v, vmax);
      const m = inst.part.model || {};
      if (m.kind === 'mcu') {
        const vo = self.pinNet(ref, [m.vout]);
        tel[ref].v = vo ? (Vmap[vo] || 0) : 0;
        tel[ref].powered = tel[ref].v > m.vdd * 0.6;
      }
      if (motors[ref]) {
        tel[ref].rpm = motors[ref].rpm;
        tel[ref].omega = motors[ref].omega;
        tel[ref].angle = motors[ref].angle;
        tel[ref].v = motors[ref].voltage;
      }
      if (relays[ref]) tel[ref].energized = relays[ref].energized;
      if (fuses[ref]) {
        tel[ref].blown = fuses[ref].blown;
        tel[ref].rating = fuses[ref].rating;
        tel[ref].i = Math.abs(fuses[ref].current);
        tel[ref].peak = Math.max(Math.abs(fuses[ref].current), fuses[ref].peak || 0);
      }
      if (m.kind === 'vfd') {
        const st = self.state.vfd && self.state.vfd[ref];
        if (st) { tel[ref].freq = st.freq; tel[ref].rpm = Math.abs(st.rpm); tel[ref].dir = st.dir; }
      }
      if (m.kind === 'ac_motor') {
        const keys = Object.keys(self.state.vfd || {});
        const st = keys.length ? self.state.vfd[keys[0]] : null;
        if (st) { tel[ref].rpm = Math.abs(st.rpm); tel[ref].freq = st.freq; }
      }
      if (self.inverter && self.state.inverter) {
        const st = self.state.inverter;
        if (self.inverter.motorRefs.indexOf(ref) >= 0) {
          tel[ref].rpm = Math.abs(st.rpm);
          tel[ref].freq = st.freq;
          tel[ref].dir = st.dir;
          tel[ref].i = st.current;
          tel[ref].v = st.voltage;
          tel[ref].bus = st.bus;
        }
        if (m.kind === 'sensor' && /ACS712/.test(inst.type)) {
          tel[ref].i = st.current;
          tel[ref].current = st.current;
        }
      }
      if (m.kind === 'esc') {
        const pwm = self.pinNet(ref, ['PWM']);
        const duty = pwm ? clamp((Vmap[pwm] || 0) / 3.3, 0, 1) : 0;
        tel[ref].rpm = Math.round(duty * 6000);
        tel[ref].duty = duty;
      }
      if (m.kind === 'led') {
        const bright = clamp(tel[ref].i / (m.iMax || 0.02), 0, 1.4);
        let duty = 0;
        const anode = self.pinNet(ref, ['A', 'ANODE', '+', '1']);
        const ai = anode ? self.N(anode) : -1;
        if (ai >= 0) duty = pwmRoots[pwmFind(ai)] || 0;
        if (duty > 0.01 && bright < duty * 0.95) {
          const vf = LED_VF[inst.color || 'red'] || 2.0;
          const iMax = m.iMax || 0.02;
          let r = 220;
          self.devices.forEach(function (d) {
            if (d.kind !== 'res' || (d.a !== ai && d.b !== ai)) return;
            if (d.r >= 10 && d.r <= 100000) r = d.r;
          });
          const ifull = clamp((3.3 - vf) / r, 0, iMax);
          tel[ref].brightness = clamp(Math.max(bright, duty * ifull / iMax), 0, 1.4);
          tel[ref].pwm = duty;
          tel[ref].i = Math.max(tel[ref].i, duty * ifull);
          tel[ref].p = Math.max(tel[ref].p, duty * ifull * vf);
        } else {
          tel[ref].brightness = bright;
        }
      }
      if (m.kind === 'buzzer') tel[ref].active = tel[ref].v > 1.5;
    });

    // Falhas elétricas: sobrecorrente em um componente e curto/sobrecarga na
    // fonte. O limite de cada peça vem do catálogo (imax/iMax/rating/stallI).
    // A tolerância de 10% evita alarme falso em valores nominais no limite.
    const faults = [];
    this.project.parts.forEach(function (inst) {
      const ref = inst.ref;
      const m = inst.part.model || {};
      const limit = partCurrentLimit(inst);
      if (!(limit > 0)) return;
      const t = tel[ref] || {};
      const current = Math.abs(t.i || 0);
      const isSource = m.kind === 'vsrc' || m.kind === 'acdc';
      if (m.kind === 'fuse') {
        if (t.blown) {
          const peak = Math.max(current, Number(t.peak) || 0, limit);
          faults.push({
            ref: ref, type: inst.type, kind: 'short', label: inst.part.name || ref,
            current: peak, limit: limit, ratio: peak / limit, blown: true, source: false
          });
        }
        return;
      }
      if (!(current > 0) || current <= limit * 1.1) return;
      const ratio = current / limit;
      // "Curto" é carga praticamente zero (R externa menor que o próprio
      // limite de folga da fonte), não qualquer sobrecarga: um motor de 2 A
      // numa fonte de 3 A não pode aparecer como curto-circuito.
      let kind = 'overcurrent';
      if (isSource) {
        const src = self.devices.find(function (d) { return d.ref === ref && d.kind === 'vsrc'; });
        const vsrc = src ? Math.abs(src.v) : 0;
        const rs = src ? Math.abs(src.r || 0) : 0.05;
        const rext = vsrc > 1e-9 ? Math.max(0, vsrc / current - rs) : Infinity;
        if (rext <= Math.max(0.5, rs * 4)) kind = 'short';
      }
      faults.push({
        ref: ref, type: inst.type, kind: kind,
        label: inst.part.name || ref,
        current: current, limit: limit, ratio: ratio, source: isSource
      });
    });

    // pinos do MCU para o firmware
    const pinVoltages = {};
    this.mcuParts.forEach(function (inst) {
      pinVoltages[inst.ref] = {};
      const map = self.partNets[inst.ref] || {};
      Object.keys(map).forEach(function (logical) {
        pinVoltages[inst.ref][logical] = Vmap[map[logical]] || 0;
      });
    });

    // Se um fusível abriu neste solve, recalcula já com ele aberto para a
    // leitura exibida refletir o circuito protegido (sem esperar o próximo solve).
    if (fuseBlew && !opts._fuseRetry) return this.dc(Object.assign({}, opts, { _fuseRetry: true }));

    const solveMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    this.lastResult = {
      V: Vmap, currents: currents, tel: tel, motors: motors, relays: relays, fuses: fuses,
      faults: faults,
      nodeNames: this.nodeNames.slice(), iters: iters, solveMs: solveMs, converged: converged,
      pinVoltages: pinVoltages
    };
    return this.lastResult;
  };

  Simulator.prototype.transient = function (duration, dt, opts) {
    opts = Object.assign({}, opts || {});
    duration = duration || 0.02;
    dt = dt || 0.00005;
    const steps = Math.min(6000, Math.max(10, Math.round(duration / dt)));
    const self = this;
    const wanted = opts.nets || [];
    const series = {};
    wanted.forEach(function (n) { series[n] = []; });
    const wantedI = opts.currents || [];
    wantedI.forEach(function (n) { series['i:' + n] = []; });
    const saveAll = opts.saveAll;
    const allSeries = {};
    const times = [];
    // prepara estados
    this.lastV = [];
    this.devices.forEach(function (d) { if (d.kind === 'cap') d.vprev = d.vprev || 0; if (d.kind === 'ind') d.iprev = d.iprev || 0; });
    let res = null;
    for (let s = 0; s < steps; s++) {
      const t = s * dt;
      opts.transient = true; opts.dt = dt; opts.time = t;
      res = this.dc(opts);
      const V = res.V;
      times.push(t);
      wanted.forEach(function (n) { series[n].push(V[n] === undefined ? 0 : V[n]); });
      wantedI.forEach(function (n) {
        const t = res.tel && res.tel[n];
        series['i:' + n].push(t ? (t.is !== undefined ? t.is : (t.i || 0)) : 0);
      });
      if (saveAll) {
        Object.keys(V).forEach(function (n) { if (!allSeries[n]) allSeries[n] = []; allSeries[n].push(V[n]); });
      }
      self.devices.forEach(function (d) {
        if (d.kind === 'cap') d.vprev = (V[self.nodeNames[d.a]] || 0) - (V[self.nodeNames[d.b]] || 0);
        if (d.kind === 'ind') {
          const v = (V[self.nodeNames[d.a]] || 0) - (V[self.nodeNames[d.b]] || 0);
          d.iprev = d.iprev + (dt / d.l) * v;
        }
      });
      self.time = t;
    }
    return { times: times, series: series, allSeries: allSeries, result: res, dt: dt };
  };

  Simulator.prototype.setEnv = function (env) { this.env = Object.assign(this.env, env || {}); };
  Simulator.prototype.resetFuses = function () {
    const fuses = this.state.fuses || {};
    Object.keys(fuses).forEach(function (k) { fuses[k].blown = false; fuses[k].current = 0; fuses[k].peak = 0; });
    this.lastResult = null;
  };
  Simulator.prototype.setPin = function (ref, logical, mode, value, pullup) {
    ref = String(ref).toUpperCase();
    if (!this.pinStates[ref]) this.pinStates[ref] = {};
    this.pinStates[ref][logical] = { mode: mode || 'output', value: value === undefined ? 0 : value, pullup: !!pullup };
  };
  Simulator.prototype.getPinNet = function (ref, logical) {
    const map = this.partNets[String(ref).toUpperCase()] || {};
    return map[logical] || null;
  };
  Simulator.prototype.tick = function (dt) { this.time += dt; };

  global.SIM = {
    Simulator: Simulator, defaultEnv: defaultEnv, LED_VF: LED_VF, solveLinear: solveLinear
  };
})(typeof window !== 'undefined' ? window : globalThis);
