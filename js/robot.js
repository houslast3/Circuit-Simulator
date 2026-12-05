/* CircuitoLab — Modo Robô.
   Simulação física (diferencial), sensores reais de robótica, energia solar,
   IR, áudio, rede Wi-Fi simulada e cena 3D em three.js.

   O núcleo (World/Robot) roda sem DOM — os testes em Node usam direto.
   A cena 3D e a interface só são montadas quando a aba Robô é aberta. */
(function (global) {
  'use strict';

  const ARENA = { w: 2.4, h: 1.6 };
  const BODY_R = 0.075;          // raio do chassi (m)
  const TRACK = 0.092;           // distância entre rodas (m)
  const WHEEL_R = 0.021;         // raio da roda TT (m)
  const MAX_V = 0.46;            // m/s por roda a 100%
  const CAP_WH = 1.8;            // capacidade da bateria (Wh)
  const WIRE_MAX = 360;          // torção máxima do fio antes de travar
  const BOARD_Y = 0.0571;        // face superior da placa sobre o chassi (m)
  const BOARD_T = 0.0016;        // espessura da placa (m)

  const clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  const normAng = function (a) { return Math.atan2(Math.sin(a), Math.cos(a)); };
  const DEG = Math.PI / 180;
  // amostras do osciloscópio são arredondadas na origem: números curtos,
  // leitura estável e menos lixo no desenho (nunca precisa de 15 casas).
  const r1 = function (v) { return Math.round((Number(v) || 0) * 10) / 10; };
  const r2 = function (v) { return Math.round((Number(v) || 0) * 100) / 100; };
  const r3 = function (v) { return Math.round((Number(v) || 0) * 1000) / 1000; };

  function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
    t = clamp(t, 0, 1);
    const qx = x1 + dx * t, qy = y1 + dy * t;
    return { d: Math.hypot(px - qx, py - qy), x: qx, y: qy, t: t };
  }

  function rayHit(x, y, dx, dy, x1, y1, x2, y2) {
    const ex = x2 - x1, ey = y2 - y1;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) return null;
    const t = ((x1 - x) * ey - (y1 - y) * ex) / den;
    const u = ((x1 - x) * dy - (y1 - y) * dx) / den;
    if (t >= 0 && u >= -0.001 && u <= 1.001) return t;
    return null;
  }

  function rayCircle(x, y, dx, dy, cx, cy, r) {
    const ox = x - cx, oy = y - cy;
    const b = 2 * (ox * dx + oy * dy);
    const c = ox * ox + oy * oy - r * r;
    const disc = b * b - 4 * c;
    if (disc < 0) return null;
    const s = Math.sqrt(disc);
    const t1 = (-b - s) / 2, t2 = (-b + s) / 2;
    if (t1 > 0) return t1;
    if (t2 > 0) return t2;
    return null;
  }

  /* ---------------- controle IR (NEC simplificado) ---------------- */
  const IR_CODES = {
    POWER: 0x45, UP: 0x46, DOWN: 0x15, LEFT: 0x44, RIGHT: 0x43, OK: 0x40,
    1: 0x16, 2: 0x19, 3: 0x0D, 4: 0x18, 5: 0x1C, 6: 0x5E, 7: 0x08,
    8: 0x1E, 9: 0x1A, 0: 0x52, VOLUP: 0x02, VOLDOWN: 0x03,
    MUTE: 0x0C, PLAY: 0x5A, STOP: 0x47, EQ: 0x07
  };
  const IR_NAMES = {};
  Object.keys(IR_CODES).forEach(function (k) { IR_NAMES[IR_CODES[k]] = k; });

  /* ---------------- músicas (frequência:duração em ms) ---------------- */
  const NOTE_FREQ = {
    'C4': 262, 'C#4': 277, 'D4': 294, 'D#4': 311, 'E4': 330, 'F4': 349,
    'F#4': 370, 'G4': 392, 'G#4': 415, 'A4': 440, 'A#4': 466, 'B4': 494,
    'C5': 523, 'C#5': 554, 'D5': 587, 'D#5': 622, 'E5': 659, 'F5': 698,
    'F#5': 740, 'G5': 784, 'G#5': 831, 'A5': 880, 'A#5': 932, 'B5': 988,
    'C6': 1047, 'D6': 1175, 'E6': 1319, 'G6': 1568, 'R': 0
  };
  const SONGS = {
    'Ode à Alegria': 'E4:300 E4:300 F4:300 G4:300 G4:300 F4:300 E4:300 D4:300 C4:300 C4:300 D4:300 E4:300 E4:450 D4:150 D4:600 R:150 E4:300 E4:300 F4:300 G4:300 G4:300 F4:300 E4:300 D4:300 C4:300 C4:300 D4:300 E4:300 D4:450 C4:150 C4:600 R:200',
    'Parabéns': 'C4:250 C4:250 D4:500 C4:500 F4:500 E4:800 C4:250 C4:250 D4:500 C4:500 G4:500 F4:800 C4:250 C4:250 C5:500 A4:500 F4:500 E4:500 D4:800 A#4:250 A#4:250 A4:500 F4:500 G4:500 F4:800',
    'Star Wars': 'G4:400 G4:400 G4:400 C5:250 G5:700 F5:200 E5:200 D5:200 C6:700 G5:400 F5:200 E5:200 D5:200 C6:700 G5:400 F5:200 E5:200 F5:500 D5:700 R:100',
    'Mário': 'E5:150 E5:150 R:100 E5:150 R:100 C5:150 E5:150 R:100 G5:250 R:150 G4:250 R:150 C5:200 G4:200 R:150 E4:200 A4:200 B4:200 A#4:150 A4:200 G4:200 E5:200 G5:200 A5:250 F5:200 G5:150 R:100 E5:150 C5:150 D5:150 B4:200 R:200'
  };

  /* ---------------- emissores de campo (fontes no ringue) ----------------
     Cada emissor cria uma região que interfere nas leituras reais dos
     sensores: luz, cor, campo magnético, som, calor, umidade e pressão.
     Quanto mais perto o robô chega, mais forte é a interferência. */
  const EMITTERS = {
    light: { label: 'Luz', icon: 'bulb', color: '#fde047', radius: 0.42, strength: 0.9, unit: 'lux' },
    color: { label: 'Luz colorida', icon: 'palette', color: '#f472b6', radius: 0.34, strength: 1, unit: 'cor' },
    magnet: { label: 'Campo magnético', icon: 'magnet', color: '#a78bfa', radius: 0.38, strength: 60, unit: 'mT' },
    sound: { label: 'Som', icon: 'sound', color: '#34d399', radius: 0.46, strength: 78, unit: 'dB' },
    heat: { label: 'Calor', icon: 'heat', color: '#fb923c', radius: 0.40, strength: 22, unit: '°C' },
    humidity: { label: 'Umidade', icon: 'drop', color: '#38bdf8', radius: 0.42, strength: 45, unit: '%' },
    pressure: { label: 'Pressão', icon: 'wave', color: '#94a3b8', radius: 0.46, strength: 60, unit: 'hPa' }
  };
  const ENV_BASE = { temperature: 24, humidity: 52, pressure: 1013, magnet: 0, sound: 34 };

  function parseSong(txt) {
    const out = [];
    String(txt || '').split(/[\s,;]+/).forEach(function (tok) {
      if (!tok) return;
      const m = /^([A-Ga-gRr][#b]?\d?|R):(\d+)$/.exec(tok);
      if (m) {
        let n = m[1].toUpperCase();
        if (n.length === 1) n += '4';
        out.push({ note: n, freq: NOTE_FREQ[n] || 0, ms: clamp(parseInt(m[2], 10) || 100, 20, 4000) });
        return;
      }
      const f = /^(\d+):(\d+)$/.exec(tok);
      if (f) out.push({ note: String(f[1]), freq: clamp(parseInt(f[1], 10), 0, 8000), ms: clamp(parseInt(f[2], 10) || 100, 20, 4000) });
    });
    return out;
  }

  /* ================================================================== */
  /*  MUNDO                                                              */
  /* ================================================================== */
  function World(opts) {
    opts = opts || {};
    this.arena = opts.arena || 'line';
    this.net = (global.NET && global.NET.createWorld) ? global.NET.createWorld() : null;
    this.robots = [];
    this.human = { present: false, x: 1.8, y: 1.25, angle: -Math.PI / 2 };
    this.light = 1;
    this.time = 0;
    this.running = false;
    this.ir = { code: 0, name: '', t: -10 };
    this.bus = [];
    this.busSeq = 1;
    this.logs = [];
    this.emitters = [];
    this.emitterSeq = 1;
    this.sumo = null;
    this.scores = {};
    this.roundWinner = null;
    this.roundDone = false;
    this.mazeSeed = 20261117;
    this.buildArena(this.arena);
  }

  World.prototype.log = function (kind, msg) {
    this.logs.push({ t: this.time, kind: kind, msg: String(msg) });
    if (this.logs.length > 300) this.logs.shift();
  };

  World.prototype.addRobot = function (opts) {
    const r = new Robot(this, opts || {});
    this.robots.push(r);
    this.spawnRobot(r, this.robots.length - 1);
    return r;
  };

  World.prototype.removeRobot = function (ref) {
    const i = this.robots.findIndex(function (r) { return r.ref === ref; });
    if (i < 0) return false;
    if (this.robots[i].rt) { this.robots[i].rt.running = false; }
    this.robots.splice(i, 1);
    return true;
  };

  World.prototype.spawnRobot = function (r, index) {
    const list = this.starts && this.starts.length ? this.starts : [{ x: 0.35, y: 0.8, h: 0 }];
    const start = list[index] || list[0];
    // mais robôs que posições de largada: abre em leque para não sobrepor
    let ox = 0, oy = 0;
    if (index >= list.length) {
      const a = (index - list.length + 1) * 2.399;
      ox = Math.cos(a) * 0.055; oy = Math.sin(a) * 0.055;
    }
    r.x = start.x + ox; r.y = start.y + oy; r.heading = start.h || 0;
    r.cmd = { l: 0, r: 0 };
    r.speed = 0; r.omega = 0; r.status = 'pronto'; r.out = false;
    r.wheelL = 0; r.wheelR = 0;
    r.scope = [];
    if (r.rt) { r.rt.running = false; r.rt = null; }
  };

  World.prototype.spawnAll = function () {
    const self = this;
    this.roundWinner = null;
    this.roundDone = false;
    this.robots.forEach(function (r, i) { self.spawnRobot(r, i); });
  };

  World.prototype.addLine = function (x1, y1, x2, y2, w) {
    this.lines.push({ x1: x1, y1: y1, x2: x2, y2: y2, w: w || 0.02 });
  };

  World.prototype.sampleEllipse = function (cx, cy, rx, ry, n) {
    let px = cx + rx, py = cy;
    for (let i = 1; i <= n; i++) {
      const a = i / n * Math.PI * 2;
      const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
      this.addLine(px, py, x, y, 0.022);
      px = x; py = y;
    }
  };

  function mazeRng(seed) {
    let s = seed >>> 0 || 1;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  World.prototype.buildArena = function (kind) {
    this.arena = kind;
    this.lines = [];
    this.walls = [];
    this.colors = [];
    this.sumo = null;
    this.starts = [];
    const W = ARENA.w, H = ARENA.h;

    if (kind === 'line') {
      this.sampleEllipse(1.2, 0.8, 0.82, 0.42, 110);
      // reta técnica no meio da pista (linha de referência)
      this.addLine(0.52, 0.8, 0.78, 0.8, 0.022);
      this.starts = [
        { x: 1.2, y: 0.39, h: 0 }, { x: 1.2, y: 1.21, h: Math.PI },
        { x: 0.4, y: 0.8, h: Math.PI / 2 }, { x: 2.0, y: 0.8, h: -Math.PI / 2 }
      ];
    } else if (kind === 'cross') {
      this.sampleEllipse(0.94, 0.8, 0.34, 0.34, 70);
      this.sampleEllipse(1.46, 0.8, 0.34, 0.34, 70);
      this.starts = [
        { x: 0.94, y: 0.47, h: 0 }, { x: 1.46, y: 1.13, h: Math.PI },
        { x: 0.66, y: 0.8, h: Math.PI / 2 }, { x: 1.74, y: 0.8, h: -Math.PI / 2 }
      ];
    } else if (kind === 'maze') {
      const cols = 9, rows = 6;
      const cw = 2.34 / cols, ch = 1.56 / rows;
      const mx = (W - cw * cols) / 2, my = (H - ch * rows) / 2;
      const rng = mazeRng(this.mazeSeed);
      const openE = {}, openS = {};
      const seen = {};
      const stack = [[0, 0]];
      seen['0,0'] = 1;
      while (stack.length) {
        const cur = stack[stack.length - 1];
        const c = cur[0], r = cur[1];
        const opts = [];
        if (c > 0 && !seen[(c - 1) + ',' + r]) opts.push([-1, 0]);
        if (c < cols - 1 && !seen[(c + 1) + ',' + r]) opts.push([1, 0]);
        if (r > 0 && !seen[c + ',' + (r - 1)]) opts.push([0, -1]);
        if (r < rows - 1 && !seen[c + ',' + (r + 1)]) opts.push([0, 1]);
        if (!opts.length) { stack.pop(); continue; }
        const pick = opts[Math.floor(rng() * opts.length)];
        const nc = c + pick[0], nr = r + pick[1];
        if (pick[0] === 1) openE[c + ',' + r] = 1;
        if (pick[0] === -1) openE[nc + ',' + nr] = 1;
        if (pick[1] === 1) openS[c + ',' + r] = 1;
        if (pick[1] === -1) openS[nc + ',' + nr] = 1;
        seen[nc + ',' + nr] = 1;
        stack.push([nc, nr]);
      }
      // paredes internas
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (c < cols - 1 && !openE[c + ',' + r]) {
            const x = mx + (c + 1) * cw;
            this.walls.push({ x1: x, y1: my + r * ch, x2: x, y2: my + (r + 1) * ch, h: 0.16, maze: true });
          }
          if (r < rows - 1 && !openS[c + ',' + r]) {
            const y = my + (r + 1) * ch;
            this.walls.push({ x1: mx + c * cw, y1: y, x2: mx + (c + 1) * cw, y2: y, h: 0.16, maze: true });
          }
        }
      }
      // contorno
      this.walls.push({ x1: mx, y1: my, x2: mx + cols * cw, y2: my, h: 0.16, maze: true });
      this.walls.push({ x1: mx, y1: my + rows * ch, x2: mx + cols * cw, y2: my + rows * ch, h: 0.16, maze: true });
      this.walls.push({ x1: mx, y1: my, x2: mx, y2: my + rows * ch, h: 0.16, maze: true });
      this.walls.push({ x1: mx + cols * cw, y1: my, x2: mx + cols * cw, y2: my + rows * ch, h: 0.16, maze: true });
      this.starts = [{ x: mx + cw / 2, y: my + ch / 2, h: 0 }];
    } else if (kind === 'sumo') {
      this.sumo = { cx: 1.2, cy: 0.8, r: 0.56, border: 0.04 };
      this.starts = [
        { x: 0.98, y: 0.8, h: 0 }, { x: 1.52, y: 0.8, h: Math.PI },
        { x: 1.2, y: 0.55, h: Math.PI / 2 }, { x: 1.2, y: 1.25, h: -Math.PI / 2 }
      ];
    } else if (kind === 'colors') {
      this.colors = [
        { x: 0.55, y: 0.42, w: 0.26, h: 0.26, color: '#ef4444', index: 1 },
        { x: 1.85, y: 0.42, w: 0.26, h: 0.26, color: '#22c55e', index: 2 },
        { x: 0.55, y: 1.18, w: 0.26, h: 0.26, color: '#3b82f6', index: 3 },
        { x: 1.85, y: 1.18, w: 0.26, h: 0.26, color: '#eab308', index: 4 }
      ];
      this.starts = [
        { x: 1.06, y: 1.42, h: -Math.PI / 2 }, { x: 1.34, y: 1.42, h: -Math.PI / 2 },
        { x: 1.06, y: 1.2, h: -Math.PI / 2 }, { x: 1.34, y: 1.2, h: -Math.PI / 2 }
      ];
    } else {
      this.starts = [
        { x: 0.5, y: 0.5, h: 0 }, { x: 1.9, y: 0.5, h: Math.PI },
        { x: 0.5, y: 1.1, h: 0 }, { x: 1.9, y: 1.1, h: Math.PI }
      ];
    }
    // limites da sala para o sensor ultrassônico e colisões
    this.bounds = { x0: 0.03, y0: 0.03, x1: W - 0.03, y1: H - 0.03 };
  };

  World.prototype.lineAt = function (x, y) {
    if (this.arena === 'sumo' && this.sumo) {
      const d = Math.hypot(x - this.sumo.cx, y - this.sumo.cy);
      // borda preta circular do ringue
      if (d > this.sumo.r - 0.09 && d < this.sumo.r + 0.03) return 1;
      return 0;
    }
    for (let i = 0; i < this.lines.length; i++) {
      const s = this.lines[i];
      if (segDist(x, y, s.x1, s.y1, s.x2, s.y2).d < s.w / 2 + 0.008) return 1;
    }
    return 0;
  };

  World.prototype.colorAt = function (x, y) {
    for (let i = 0; i < this.colors.length; i++) {
      const c = this.colors[i];
      if (Math.abs(x - c.x) <= c.w / 2 && Math.abs(y - c.y) <= c.h / 2) return c.index;
    }
    return 0;
  };

  /* ---------------- emissores: fontes que interferem nos sensores ---------- */
  World.prototype.addEmitter = function (type, x, y, opts) {
    opts = opts || {};
    const spec = EMITTERS[type] || EMITTERS.light;
    const e = {
      id: 'E' + (this.emitterSeq++),
      type: EMITTERS[type] ? type : 'light',
      x: Number(x) || 0, y: Number(y) || 0,
      radius: opts.radius !== undefined ? Number(opts.radius) : spec.radius,
      strength: opts.strength !== undefined ? Number(opts.strength) : spec.strength,
      color: opts.color || spec.color,
      colorIndex: opts.colorIndex === undefined ? 2 : Number(opts.colorIndex),
      label: opts.label || spec.label,
      on: opts.on === false ? false : true
    };
    this.emitters.push(e);
    if (this.log) this.log('emit', 'Emissor ' + e.label + ' criado');
    return e;
  };

  World.prototype.removeEmitter = function (id) {
    const before = this.emitters.length;
    this.emitters = this.emitters.filter(function (e) { return e.id !== id; });
    return this.emitters.length !== before;
  };

  World.prototype.emitterAt = function (x, y, extra) {
    let best = null, bd = Infinity;
    const reach = extra === undefined ? 0.055 : extra;
    for (let i = 0; i < this.emitters.length; i++) {
      const e = this.emitters[i];
      const d = Math.hypot(e.x - x, e.y - y);
      if (d < (e.radius || 0.3) + reach && d < bd) { bd = d; best = e; }
    }
    return best;
  };

  // Intensidade 0..1 de um emissor num ponto: cheio no centro, cai até a borda.
  World.prototype.emitterField = function (type, x, y) {
    let total = 0;
    for (let i = 0; i < this.emitters.length; i++) {
      const e = this.emitters[i];
      if (!e.on || e.type !== type) continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > e.radius) continue;
      const k = 1 - d / e.radius;
      total += (e.strength || 0) * (0.35 + 0.65 * k * k);
    }
    return total;
  };

  // Luz local (0..1): base da sala + emissores de luz.
  World.prototype.lightAt = function (x, y) {
    const add = this.emitterField('light', x, y);
    return clamp(this.light + add, 0, 1.6);
  };

  // Mesma luz, mas olhando para uma direção: quem está atrás do sensor chega
  // mais fraco (fotoresistor tem resposta direcional). Sem direção = ambiente.
  World.prototype.lightAtAim = function (x, y, dx, dy, hasDir) {
    let total = this.light;
    for (let i = 0; i < this.emitters.length; i++) {
      const e = this.emitters[i];
      if (!e.on || e.type !== 'light') continue;
      const ex = e.x - x, ey = e.y - y;
      const d = Math.hypot(ex, ey);
      if (d > e.radius) continue;
      const k = 1 - d / e.radius;
      let facing = 1;
      if (hasDir && d > 0.01) {
        const cos = (dx * ex + dy * ey) / d;
        facing = 0.18 + 0.82 * Math.max(0, cos);
      }
      total += (e.strength || 0) * (0.35 + 0.65 * k * k) * facing;
    }
    return clamp(total, 0, 1.6);
  };

  // Som percebido pelo microfone na direção da visada.
  World.prototype.soundAtAim = function (x, y, dx, dy, hasDir) {
    let total = ENV_BASE.sound;
    for (let i = 0; i < this.emitters.length; i++) {
      const e = this.emitters[i];
      if (!e.on || e.type !== 'sound') continue;
      const ex = e.x - x, ey = e.y - y;
      const d = Math.hypot(ex, ey);
      if (d > e.radius) continue;
      const k = 1 - d / e.radius;
      let facing = 1;
      if (hasDir && d > 0.01) {
        const cos = (dx * ex + dy * ey) / d;
        facing = 0.2 + 0.8 * Math.max(0, cos);
      }
      total += (e.strength || 0) * (0.35 + 0.65 * k * k) * facing;
    }
    return clamp(total, 0, 130);
  };

  // Cor percebida sob o sensor: piso colorido ou luz colorida dominante.
  World.prototype.colorAtEmitter = function (x, y) {
    const floor = this.colorAt(x, y);
    let best = floor, bestK = 0;
    for (let i = 0; i < this.emitters.length; i++) {
      const e = this.emitters[i];
      if (!e.on || e.type !== 'color') continue;
      const d = Math.hypot(e.x - x, e.y - y);
      if (d > e.radius) continue;
      const k = 1 - d / e.radius;
      if (k > bestK) { bestK = k; best = e.colorIndex; }
    }
    return best;
  };

  World.prototype.envAt = function (x, y) {
    return {
      temperature: ENV_BASE.temperature + this.emitterField('heat', x, y),
      humidity: clamp(ENV_BASE.humidity + this.emitterField('humidity', x, y), 0, 100),
      pressure: Math.round(ENV_BASE.pressure + this.emitterField('pressure', x, y)),
      magnet: this.emitterField('magnet', x, y),
      sound: clamp(ENV_BASE.sound + this.emitterField('sound', x, y), 0, 130),
      light: this.lightAt(x, y)
    };
  };

  World.prototype.insideHuman = function (x, y) {
    return this.human.present && Math.hypot(x - this.human.x, y - this.human.y) < 0.16;
  };

  // Feixe horizontal a partir de um ponto (x,y) em qualquer direção. Devolve a
  // distância até paredes/bordas, outros robôs e o humano (4 m se nada houver).
  World.prototype.distanceAlong = function (robot, ox, oy, dx, dy, reach) {
    const max = reach || 4.0;
    let best = max;
    const segments = this.walls;
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      const t = rayHit(ox, oy, dx, dy, s.x1, s.y1, s.x2, s.y2);
      if (t !== null && t < best) best = t;
    }
    const b = this.bounds;
    const bx = [
      [b.x0, b.y0, b.x1, b.y0], [b.x1, b.y0, b.x1, b.y1],
      [b.x1, b.y1, b.x0, b.y1], [b.x0, b.y1, b.x0, b.y0]
    ];
    for (let i = 0; i < bx.length; i++) {
      const t = rayHit(ox, oy, dx, dy, bx[i][0], bx[i][1], bx[i][2], bx[i][3]);
      if (t !== null && t < best) best = t;
    }
    for (let i = 0; i < this.robots.length; i++) {
      const r = this.robots[i];
      if (r === robot) continue;
      const t = rayCircle(ox, oy, dx, dy, r.x, r.y, BODY_R);
      if (t !== null && t < best) best = t;
    }
    if (this.human.present) {
      const t = rayCircle(ox, oy, dx, dy, this.human.x, this.human.y, 0.15);
      if (t !== null && t < best) best = t;
    }
    return best;
  };

  World.prototype.distanceAhead = function (robot) {
    if (!robot.has('ultrasonic')) return 0;
    const ox = robot.x + Math.cos(robot.heading) * 0.072;
    const oy = robot.y + Math.sin(robot.heading) * 0.072;
    return this.distanceAlong(robot, ox, oy, Math.cos(robot.heading), Math.sin(robot.heading));
  };

  World.prototype.irSend = function (codeOrName) {
    const code = typeof codeOrName === 'number' ? codeOrName : (IR_CODES[String(codeOrName).toUpperCase()] || 0);
    this.ir = { code: code, name: IR_NAMES[code] || String(codeOrName), t: this.time };
    this.log('ir', 'Controle IR enviou ' + (this.ir.name || code));
    return code;
  };

  World.prototype.busSend = function (fromRef, msg, to) {
    const m = { id: this.busSeq++, from: fromRef, to: to ? String(to).toUpperCase() : null, msg: String(msg), t: this.time };
    this.bus.push(m);
    if (this.bus.length > 300) this.bus.shift();
    this.log('wifi', fromRef + ' → ' + (m.to || 'todos') + ': ' + m.msg);
    return m;
  };

  World.prototype.busRead = function (ref, sinceId) {
    const id = String(ref).toUpperCase();
    for (let i = 0; i < this.bus.length; i++) {
      const m = this.bus[i];
      if (m.id <= (sinceId || 0)) continue;
      if (m.from === id) continue;
      if (m.to && m.to !== id) continue;
      return m;
    }
    return null;
  };

  World.prototype.connectRobot = function (ref, ssid, pass) {
    if (!this.net) return { ok: false, reason: 'sem rede' };
    const r = this.net.connect(String(ref).toUpperCase(), ssid || 'ROBOCUP', pass === undefined ? '12345678' : pass);
    const robot = this.robots.filter(function (x) { return x.ref === ref; })[0];
    if (robot && robot.rt && r.ok) {
      robot.rt.wifi = { connected: true, ip: r.ip, ssid: ssid, status: 3, ap: false, rssi: -46 };
      if (typeof robot.rt.republishWeb === 'function') robot.rt.republishWeb();
    }
    return r;
  };

  World.prototype.update = function (dt) {
    if (dt <= 0) return;
    this.time += dt;
    const self = this;
    this.robots.forEach(function (r) { r.step(dt); });
    // colisão robô × robô (sumô empurra de verdade)
    for (let i = 0; i < this.robots.length; i++) {
      for (let j = i + 1; j < this.robots.length; j++) {
        const a = this.robots[i], b = this.robots[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = BODY_R * 2;
        if (d > 0.0001 && d < min) {
          const nx = dx / d, ny = dy / d, push = (min - d) / 2 + 0.0005;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          if (this.arena === 'sumo') {
            b.vx = (b.vx || 0) + nx * Math.max(0, a.speed) * 0.55;
            b.vy = (b.vy || 0) + ny * Math.max(0, a.speed) * 0.55;
            a.vx = (a.vx || 0) - nx * Math.max(0, b.speed) * 0.35;
            a.vy = (a.vy || 0) - ny * Math.max(0, b.speed) * 0.35;
          }
        }
      }
    }
    // empurrão residual do sumô
    if (this.arena === 'sumo') {
      this.robots.forEach(function (r) {
        if (r.vx || r.vy) {
          r.x += (r.vx || 0) * dt; r.y += (r.vy || 0) * dt;
          r.vx = (r.vx || 0) * Math.pow(0.02, dt);
          r.vy = (r.vy || 0) * Math.pow(0.02, dt);
          if (Math.abs(r.vx) < 1e-4) r.vx = 0;
          if (Math.abs(r.vy) < 1e-4) r.vy = 0;
          r.clampBody();
        }
      });
      const sm = this.sumo;
      this.robots.forEach(function (r) {
        const d = Math.hypot(r.x - sm.cx, r.y - sm.cy);
        if (d > sm.r + 0.015 && !r.out) { r.out = true; r.status = 'fora do ringue'; }
      });
      // placar: sobra um no ringue → vencedor da rodada
      if (!this.roundDone && this.robots.length > 1) {
        const alive = this.robots.filter(function (r) { return !r.out; });
        if (alive.length === 1 && this.robots.some(function (r) { return r.out; })) {
          this.roundWinner = alive[0].ref;
          this.scores[alive[0].ref] = (this.scores[alive[0].ref] || 0) + 1;
          this.roundDone = true;
          this.log('sumo', alive[0].ref + ' venceu a rodada');
        } else if (alive.length === 0) {
          this.roundDone = true;
          this.log('sumo', 'rodada empatada — todos fora');
        }
      }
    }
    self.robots.forEach(function (r) { r.sense(); });
  };

  /* ================================================================== */
  /*  ROBÔ                                                               */
  /* ================================================================== */
  const MODULES = [
    { id: 'battery', name: 'Bateria 18650 (3,7 V)' },
    { id: 'solar', name: 'Placa solar 6 V / 1 W' },
    { id: 'line', name: 'Array de linha (3× TCRT5000)' },
    { id: 'ultrasonic', name: 'Ultrassônico HC-SR04' },
    { id: 'color', name: 'Sensor de cor TCS3200' },
    { id: 'ldr', name: 'LDR GL5528' },
    { id: 'pir', name: 'PIR HC-SR501 (corpo humano)' },
    { id: 'ir', name: 'Receptor IR VS1838B' },
    { id: 'rgb', name: 'LED RGB 5 mm' },
    { id: 'speaker', name: 'Alto-falante 8 Ω' },
    { id: 'magnet', name: 'Sensor Hall A3144 (campo magnético)' },
    { id: 'temp', name: 'BME280 — temperatura' },
    { id: 'humidity', name: 'BME280 — umidade' },
    { id: 'pressure', name: 'BME280 — pressão' },
    { id: 'sound', name: 'Sensor de som KY-038' }
  ];

  // Componente real usado quando o usuário marca um módulo na página do robô.
  // Cada "@" vira um pino livre do MCU; "@3V3"/"@GND"/"@5V" vão para a rede
  // de alimentação que já existe no circuito.
  const ADD_SPECS = {
    ultrasonic: { part: 'HC_SR04', label: 'Ultrassônico HC-SR04', pins: { VCC: '@3V3', GND: '@GND', TRIG: '@', ECHO: '@' } },
    line: { part: 'TCRT5000_ARRAY3', label: 'Array de linha 3× TCRT5000', pins: { VCC: '@3V3', GND: '@GND', L: '@', C: '@', R: '@' } },
    color: { part: 'TCS3200', label: 'Sensor de cor TCS3200', pins: { VCC: '@3V3', GND: '@GND', S0: '@GND', S1: '@GND', S2: '@GND', S3: '@3V3', OUT: '@' } },
    ldr: { part: 'LDR_GL5528', label: 'LDR GL5528 + resistor 10k', pins: { '1': '@', '2': '@GND' }, divider: true },
    pir: { part: 'PIR_HC_SR501', label: 'PIR HC-SR501', pins: { VCC: '@5V', GND: '@GND', OUT: '@' } },
    ir: { part: 'IR_VS1838', label: 'Receptor IR VS1838B', pins: { VCC: '@3V3', GND: '@GND', OUT: '@' } },
    rgb: { part: 'WS2812B_5050', label: 'LED endereçável WS2812B', pins: { VDD: '@3V3', GND: '@GND', DIN: '@' } },
    speaker: { part: 'BUZZER_12MM', label: 'Buzzer ativo 5 V', pins: { '+': '@', '-': '@GND' } },
    magnet: { part: 'A3144_HALL', label: 'Sensor Hall A3144', pins: { VCC: '@3V3', GND: '@GND', OUT: '@' } },
    temp: { part: 'BME280_MODULE', label: 'BME280 (temperatura/umidade/pressão)', covers: ['temp', 'humidity', 'pressure'], pins: { VCC: '@3V3', GND: '@GND', SDA: '@', SCL: '@' } },
    humidity: { part: 'BME280_MODULE', label: 'BME280 (temperatura/umidade/pressão)', covers: ['temp', 'humidity', 'pressure'], pins: { VCC: '@3V3', GND: '@GND', SDA: '@', SCL: '@' } },
    pressure: { part: 'BME280_MODULE', label: 'BME280 (temperatura/umidade/pressão)', covers: ['temp', 'humidity', 'pressure'], pins: { VCC: '@3V3', GND: '@GND', SDA: '@', SCL: '@' } },
    sound: { part: 'SOUND_KY038', label: 'Sensor de som KY-038', pins: { VCC: '@3V3', GND: '@GND', AOUT: '@' } },
    servo: { part: 'SERVO_SG90', label: 'Servo SG90 (eixo giratório)', pins: { VCC: '@5V', GND: '@GND', PWM: '@' }, covers: ['servo'], multiple: true, actuator: true },
    stepper: { part: 'STEPPER_28BYJ48', label: 'Motor de passo 28BYJ-48 (ULN2003)', pins: { VCC: '@5V', IN1: '@', IN2: '@', IN3: '@', IN4: '@' }, covers: ['stepper'], multiple: true, actuator: true }
  };

  function Robot(world, opts) {
    this.world = world;
    this.ref = String(opts.ref || ('R' + (world.robots.length + 1))).toUpperCase();
    this.name = opts.name || ('Robô ' + this.ref);
    this.board = opts.board || 'ARDUINO_UNO_R3';
    this.color = opts.color || '#22d3ee';
    this.x = 0.5; this.y = 0.8; this.heading = 0;
    this.speed = 0; this.omega = 0;
    this.cmd = { l: 0, r: 0 };
    this.wheelL = 0; this.wheelR = 0;
    this.battery = opts.battery === false ? 0 : 100;
    this.hasBattery = opts.battery !== false;
    this.unlimitedPower = false;
    this.solar = 0; // 0..1 eficiência da placa
    this.modules = {};
    const def = { battery: opts.battery !== false, solar: !!opts.solar, line: true, ultrasonic: true, color: false, ldr: true, pir: true, ir: true, rgb: true, speaker: true, magnet: false, temp: false, humidity: false, pressure: false, sound: false };
    Object.keys(def).forEach(function (k) { this.modules[k] = def[k]; }, this);
    if (opts.modules) Object.keys(opts.modules).forEach(function (k) { this.modules[k] = !!opts.modules[k]; }, this);
    this.sensor = { line: [0, 0, 0], distance: 4, color: 0, light: 100, pir: 0, battery: 4.2, current: 0, temperature: 24, humidity: 52, pressure: 1013, magnet: 0, sound: 34 };
    this.irSeen = { code: 0, name: '', at: -10 };
    this.led = { r: 0, g: 0, b: 0 };
    this.tangled = false;
    this.attachment = { type: 'ultrasonic', motorized: false, angle: 0, max: WIRE_MAX };
    this.autoSpin = false;
    this.song = null;
    this.code = opts.code !== undefined ? opts.code : defaultCode();
    this.rt = null;
    this.compile = null;
    this.serial = [];
    this.scope = [];
    this.scopeT = 0;
    this.webHtml = null;
    this.busSince = 0;
    this.status = 'pronto';
    this.out = false;
    this.vx = 0; this.vy = 0;
    this.odom = 0;
    this.lastIR = 0;
    this.chassis = opts.chassis || '2wd';
    this.circuit = opts.circuit || null;
    this.hardware = null;
    this.project = opts.project || null;
    this.sim = opts.sim || null;
    this.runtime = opts.runtime || null;
    this.mcuRef = opts.mcuRef || null;
    this.mcuType = null;
    this.mounts = [];
    this.axes = [];
    this.controls = [];
    this.controlScreen = opts.controlScreen || null;
    this.inputs = {};
    this.outputs = {};
    this.keypad = {};
    this.encoder = 0;
    this.encoderDir = 0;
    this.analog = null;
    this.pinMap = null;
    this._pin = {
      ENA: 'D5', IN1: 'D7', IN2: 'D8',
      ENB: 'D6', IN3: 'D9', IN4: 'D10',
      IR: 'D2', BUZZER: 'D3', TRIG: 'D12', ECHO: 'D13',
      LINE_L: 'A0', LINE_C: 'A1', LINE_R: 'A2',
      LDR: 'A3', PIR: 'A4', BAT: 'A5'
    };
    this.pwm = { ena: 0, enb: 0 };
    this.dirs = { in1: 0, in2: 0, in3: 0, in4: 0 };
    if (opts.hardware) this.applyHardware(opts.hardware);
  }

  /* Hardware real vindo da netlist do circuito. */
  Robot.prototype.applyHardware = function (hw) {
    if (!hw) return;
    this.hardware = hw;
    this.board = hw.board || this.board;
    if (hw.mcu) {
      this.mcuRef = hw.mcu.ref || this.mcuRef;
      this.mcuType = hw.mcu.type || this.mcuType;
    }
    this.chassis = hw.chassis || this.chassis;
    this.pinMap = Object.assign({}, hw.pinMap || {});
    this._pin = this.pinMap;
    this._roles = null;
    Object.keys(this.modules).forEach(function (k) { this.modules[k] = !!hw.modules[k]; }, this);
    this.modules.battery = !!hw.modules.battery;
    this.hasBattery = !!hw.modules.battery;
    this.unlimitedPower = !!(hw.power && !hw.power.battery && hw.power.external);
    this.solar = hw.modules.solar ? 1 : 0;
    this.mounts = (hw.sensors || []).map(function (s, i) {
      const m = s.mount || {};
      return {
        id: s.kind + ':' + s.ref, kind: s.kind, ref: s.ref, name: s.name,
        az: m.az === undefined ? 0 : m.az, tilt: m.tilt === undefined ? 0 : m.tilt,
        where: m.where || 'top', dir: m.dir || 'front', fixed: false,
        angle: 0, motorized: s.kind === 'servo' || s.kind === 'stepper'
      };
    });
    // o eixo mantém o lugar/escala/orientação que o usuário ajustou no 3D
    const prevAxes = {};
    (this.axes || []).forEach(function (a) { prevAxes[a.ref] = a; });
    this.axes = (hw.axes || []).map(function (a) {
      const p = prevAxes[a.ref] || {};
      return {
        ref: a.ref, kind: a.kind, name: a.name, mode: a.mode || null,
        angle: Number(p.angle) || 0, tangled: !!p.tangled, motorized: true,
        pin: a.pin || null, pins: (a.pins || []).slice(),
        u: typeof p.u === 'number' ? p.u : undefined,
        v: typeof p.v === 'number' ? p.v : undefined,
        arm: typeof p.arm === 'number' ? p.arm : undefined,
        flat: !!p.flat,
        rot: typeof p.rot === 'number' ? p.rot : 0
      };
    });
    this.controls = hw.controls || [];
    this.analog = hw.analog || null;
    if (hw.chassis === '4wd') this.chassis = '4wd';
  };

  /* ---------- modelo da placa física que veio do circuito ---------- */
  // Layout em milímetros (x ao longo do robô, y na largura) + pads roteados.
  function spreadParts(parts, W, H) {
    const out = [];
    const margin = 1.2;
    const gap = 0.9;
    const sorted = parts.slice().sort(function (a, b) {
      const ka = (a.cat === 'mcu' ? 3 : 0) + (a.w || 0) * (a.h || 0);
      const kb = (b.cat === 'mcu' ? 3 : 0) + (b.w || 0) * (b.h || 0);
      return kb - ka;
    });
    function rectOf(p, x, y) {
      const rot = (p.rot || 0) % 180 !== 0;
      const w = rot ? p.h : p.w, h = rot ? p.w : p.h;
      const hw = Math.min(w, W - 2 * margin) / 2, hh = Math.min(h, H - 2 * margin) / 2;
      return { x0: x - hw, x1: x + hw, y0: y - hh, y1: y + hh };
    }
    function fits(r) {
      if (r.x0 < margin || r.y0 < margin || r.x1 > W - margin || r.y1 > H - margin) return false;
      for (let i = 0; i < out.length; i++) {
        const o = out[i].rect;
        if (r.x0 < o.x1 + gap && r.x1 > o.x0 - gap && r.y0 < o.y1 + gap && r.y1 > o.y0 - gap) return false;
      }
      return true;
    }
    sorted.forEach(function (p) {
      let x = clamp(p.x, 2, W - 2), y = clamp(p.y, 2, H - 2);
      let r = rectOf(p, x, y);
      if (!fits(r)) {
        const step = 2;
        let found = null;
        for (let ring = 1; ring < 40 && !found; ring++) {
          for (let k = 0; k < 16 && !found; k++) {
            const ang = k / 16 * Math.PI * 2;
            const nx = x + Math.cos(ang) * ring * step;
            const ny = y + Math.sin(ang) * ring * step;
            const rr = rectOf(p, nx, ny);
            if (fits(rr)) { found = { x: nx, y: ny, rect: rr }; }
          }
        }
        if (found) { x = found.x; y = found.y; r = found.rect; }
      }
      const moved = Object.assign({}, p, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
      out.push({ part: moved, rect: r });
    });
    return out.map(function (e) { return e.part; });
  }

  function pcbModel(r) {
    if (!r || !r.hardware || !r.hardware.layout) return null;
    if (r._pcb && r._pcbHw === r.hardware) return r._pcb;
    const lay = r.hardware.layout;
    const w = lay.w || 120, h = lay.h || 80;
    // cabe no chassi de 132 × 108 mm, deixando margem para as rodas
    const s = Math.min(0.001, 0.120 / w, 0.090 / h);
    const raw = (lay.parts || []).filter(function (p) {
      // motores ficam presos ao chassi, não sobre a placa
      return !(p.cat === 'actuator' && /motor|servo|stepper/i.test(p.type + ' ' + p.name));
    });
    const parts = spreadParts(raw, w, h);
    // pads acompanham a posição organizada de cada componente (para o fio sair certo)
    const pads = [];
    if (r.project && r.project.parts) {
      const byRef = {};
      parts.forEach(function (p) { byRef[p.ref] = p; });
      const nets = (r.project.netlist && r.project.netlist.padNets) || {};
      r.project.parts.forEach(function (inst) {
        const sp = byRef[inst.ref];
        if (!sp || !inst.part || !inst.part.pads) return;
        const rot = (inst.rot || 0) * Math.PI / 180;
        const cs = Math.cos(rot), sn = Math.sin(rot);
        inst.part.pads.forEach(function (pad) {
          const px = pad.x || 0, py = pad.y || 0;
          pads.push({
            ref: inst.ref, n: pad.n, label: pad.label || pad.n,
            net: nets[inst.ref + ':' + pad.n] || null,
            x: sp.x + px * cs - py * sn, y: sp.y + px * sn + py * cs,
            w: pad.w || 1.6, h: pad.h || 1.6, shape: pad.shape || 'circle'
          });
        });
      });
    }
    r._pcb = { w: w, h: h, s: s, pads: pads, mcuRef: lay.mcuRef || (r.mcuRef || ''), parts: parts };
    r._pcb._sig = parts.map(function (p) {
      return p.ref + '@' + p.x + ',' + p.y + (p.rot ? 'r' + p.rot : '');
    }).join('|');
    r._pcbHw = r.hardware;
    return r._pcb;
  }

  function boardCoord(pcb, u, v) {
    return { x: (u - pcb.w / 2) * pcb.s, z: (v - pcb.h / 2) * pcb.s };
  }

  /* Dimensões reais (mm) dos módulos que podem ser presos na placa. */
  const MOUNT_FOOTPRINT = {
    ultrasonic: { w: 45, h: 20, body: 12, upright: true },
    pir: { w: 32, h: 24, body: 22, upright: true },
    ir: { w: 7.6, h: 5.8, body: 8, upright: true },
    sound: { w: 30, h: 20, body: 9, upright: true },
    line: { w: 42, h: 14, body: 8, upright: false },
    color: { w: 30, h: 20, body: 8, upright: false },
    ldr: { w: 5, h: 5, body: 6, upright: false },
    rgb: { w: 5, h: 5, body: 4, upright: false },
    magnet: { w: 5, h: 4.1, body: 4, upright: false },
    env: { w: 15, h: 12, body: 5, upright: false },
    speaker: { w: 12, h: 12, body: 10, upright: false },
    servo: { w: 23, h: 12.2, body: 22.5, upright: false },
    stepper: { w: 28, h: 28, body: 20, upright: false }
  };

  function mountFoot(kind) {
    const f = MOUNT_FOOTPRINT[kind] || { w: 20, h: 15, body: 8, upright: false };
    return { w: f.w, h: f.h, body: f.body, upright: !!f.upright };
  }

  function mountUnder(m) { return m.where === 'under'; }

  /* LEDs do circuito: cada componente vira uma luz própria no 3D. */
  const LED_COLORS = {
    red: 0xff2d20, green: 0x27e06a, blue: 0x2f7bff, yellow: 0xffd21e,
    white: 0xf2f7ff, orange: 0xff8a00, purple: 0xb14cff
  };
  function ledKindOf(type) {
    const t = String(type || '').toUpperCase();
    if (t === 'WS2812B_5050' || t === 'WS2812B') return 'ws2812';
    if (t === 'RGB_LED_5MM' || t === 'RGB_LED') return 'rgb';
    if (/^LED_[0-9]/.test(t)) return 'led';
    return null;
  }
  function ledColorOf(color) {
    return LED_COLORS[String(color || '').toLowerCase()] || LED_COLORS.red;
  }

  function mountDirOf(m) {
    const az = (clamp(Number(m.az) || 0, -180, 180)) * DEG;
    const tilt = (clamp(Number(m.tilt) || 0, -90, 90)) * DEG;
    const ct = Math.cos(tilt);
    return {
      x: Math.cos(az) * ct,
      y: -Math.sin(tilt),
      z: Math.sin(az) * ct
    };
  }

  function pcbPartRect(p) {
    const rotated = (p.rot || 0) % 180 !== 0;
    const w = rotated ? p.h : p.w, h = rotated ? p.w : p.h;
    return { x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - h / 2, y1: p.y + h / 2, ref: p.ref };
  }
  function rectsHit(a, b, gap) {
    const g = gap || 0;
    return a.x0 < b.x1 + g && a.x1 > b.x0 - g && a.y0 < b.y1 + g && a.y1 > b.y0 - g;
  }
  function mountRectAt(u, v, foot) {
    return { x0: u - foot.w / 2, x1: u + foot.w / 2, y0: v - foot.h / 2, y1: v + foot.h / 2 };
  }

  // Posição real do sensor: o próprio componente da placa. Só procura um vão
  // quando o sensor não tem footprint no circuito (ex.: módulo extra).
  function mountPlaceOf(r, m, depth) {
    depth = depth || 0;
    const pcb = pcbModel(r);
    const w = pcb ? pcb.w : 120, h = pcb ? pcb.h : 80;
    const foot = mountFoot(m.kind);
    if (typeof m.u === 'number' && typeof m.v === 'number') {
      return { u: clamp(m.u, 2, w - 2), v: clamp(m.v, 2, h - 2) };
    }
    if (pcb) {
      const part = (pcb.parts || []).filter(function (p) { return p.ref === m.ref; })[0];
      if (part) return { u: part.x, v: part.y };
    }
    // sem componente no layout: acha um vão livre, sem repetir a busca a cada quadro
    const sig = (pcb ? pcb.w + 'x' + pcb.h + ':' + (pcb._sig || '') : 'nopcb') +
      ':' + m.kind + ':' + (m.where || 'top') + ':' + (m.dir || 'front');
    if (m._placeSig === sig && m._place) return m._place;
    const target = mountTargetOf(m, { w: w, h: h }, foot);
    const under = mountUnder(m);
    const others = [];
    if (depth < 4) (r.mounts || []).forEach(function (o) {
      if (o === m) return;
      if (typeof o.u === 'number' && typeof o.v === 'number') {
        others.push(mountRectAt(clamp(o.u, 2, w - 2), clamp(o.v, 2, h - 2), mountFoot(o.kind)));
      } else if ((r.mounts || []).indexOf(o) < (r.mounts || []).indexOf(m)) {
        const p = mountPlaceOf(r, o, depth + 1);
        others.push(mountRectAt(p.u, p.v, mountFoot(o.kind)));
      }
    });
    const parts = (!under && pcb) ? pcb.parts.map(pcbPartRect).filter(function (p) {
      return p.ref !== pcb.mcuRef && p.ref !== m.ref;
    }) : [];
    const mcu = (!under && pcb) ? pcb.parts.filter(function (p) { return p.ref === pcb.mcuRef; }).map(pcbPartRect)[0] : null;
    let best = null, bestScore = Infinity;
    const stepU = Math.max(1, Math.min(4, foot.w / 4)), stepV = Math.max(1, Math.min(4, foot.h / 4));
    for (let v = Math.min(foot.h / 2 + 1, h * 0.5); v <= h - Math.min(foot.h / 2 + 1, h * 0.5) + 0.01; v += stepV) {
      for (let u = Math.min(foot.w / 2 + 1, w * 0.5); u <= w - Math.min(foot.w / 2 + 1, w * 0.5) + 0.01; u += stepU) {
        const rect = mountRectAt(u, v, foot);
        let bad = false;
        for (let i = 0; i < others.length; i++) if (rectsHit(rect, others[i], 1.2)) { bad = true; break; }
        if (bad) continue;
        let onPart = false;
        if (mcu && rectsHit(rect, mcu, 1.0)) onPart = true;
        for (let i = 0; i < parts.length && !onPart; i++) if (rectsHit(rect, parts[i], 0.8)) onPart = true;
        const score = Math.hypot(u - target.u, v - target.v) + (onPart ? 22 : 0);
        if (score < bestScore) { bestScore = score; best = { u: u, v: v }; }
      }
    }
    best = best || { u: clamp(target.u, 3, w - 3), v: clamp(target.v, 3, h - 3) };
    if (!depth) { m._placeSig = sig; m._place = best; }
    return best;
  }

  function mountTargetOf(m, pcb, foot) {
    if (mountUnder(m) || m.dir === 'down' || m.kind === 'line' || m.kind === 'color') {
      return { u: pcb.w - foot.w / 2 - 1, v: pcb.h * 0.62 };
    }
    if (m.where === 'front' || m.dir === 'front' || m.kind === 'ultrasonic' ||
      m.kind === 'pir' || m.kind === 'ir' || m.kind === 'sound') {
      return { u: pcb.w - foot.w / 2 - 1, v: pcb.h * 0.5 };
    }
    return { u: pcb.w * 0.55, v: pcb.h * 0.32 };
  }

  // Assento de um eixo (servo/stepper) na placa: usa a posição salva pelo
  // usuário no 3D; sem posição, faixa traseira longe do MCU.
  const AXIS_ARM_MM = 19;
  function axisArmMm(a) { return clamp(Number(a && a.arm) || AXIS_ARM_MM, 6, 60); }
  function axisSeat(pcb, i, a) {
    if (a && typeof a.u === 'number' && typeof a.v === 'number') {
      return { u: clamp(a.u, 10, pcb.w - 10), v: clamp(a.v, 10, pcb.h - 10) };
    }
    return { u: clamp(20 + i * 30, 16, pcb.w - 16), v: Math.max(16, pcb.h - 17) };
  }

  function axisPoseOf(r, ref) {
    const pcb = pcbModel(r);
    const idx = (r.axes || []).map(function (a) { return a.ref; }).indexOf(ref);
    if (!pcb || idx < 0) return null;
    const a = r.axes[idx];
    const seat = axisSeat(pcb, idx, a);
    const c = boardCoord(pcb, seat.u, seat.v);
    return {
      x: c.x, z: c.z, y: BOARD_Y, angle: (a.angle || 0) * DEG, index: idx,
      flat: !!a.flat, rot: (Number(a.rot) || 0) * DEG,
      arm: axisArmMm(a) * 0.001, u: seat.u, v: seat.v
    };
  }

  function mountLocalOf(r, m) {
    const pcb = pcbModel(r);
    if (m.axisRef) {
      const ax = axisPoseOf(r, m.axisRef);
      if (ax) {
        // preso no chifre do servo/eixo, no raio escolhido: acompanha o giro
        const rad = clamp(typeof m.axisDist === 'number' ? m.axisDist : axisArmMm(r.axes[ax.index]), 4, 60) * 0.001;
        if (ax.flat) {
          // eixo deitado: o chifre gira no plano vertical e o sensor sobe/desce
          const hx = Math.sin(ax.rot), hz = Math.cos(ax.rot);
          return {
            x: ax.x + hx * Math.cos(ax.angle) * rad,
            y: BOARD_Y + 0.013 + Math.sin(ax.angle) * rad,
            z: ax.z + hz * Math.cos(ax.angle) * rad,
            axisRef: m.axisRef, axisAngle: ax.angle, axisRot: ax.rot,
            onAxis: true, flat: true, axisDist: rad * 1000
          };
        }
        return {
          x: ax.x + Math.cos(ax.angle) * rad,
          y: BOARD_Y + 0.0165,
          z: ax.z - Math.sin(ax.angle) * rad,
          axisRef: m.axisRef, axisAngle: ax.angle, axisRot: 0,
          onAxis: true, flat: false, axisDist: rad * 1000
        };
      }
    }
    const place = mountPlaceOf(r, m);
    const c = pcb ? boardCoord(pcb, place.u, place.v) : { x: 0, z: 0 };
    const under = mountUnder(m);
    return {
      x: c.x, y: under ? BOARD_Y - BOARD_T : BOARD_Y, z: c.z,
      u: place.u, v: place.v, under: under
    };
  }

  // Gira um vetor em Y/X com a mesma convenção do three.js (usado para levar a
  // visada do sensor até o mundo quando ele está preso a um eixo).
  function rotYVec(d, a) {
    const c = Math.cos(a), s = Math.sin(a);
    return { x: d.x * c + d.z * s, y: d.y || 0, z: -d.x * s + d.z * c };
  }
  function rotXVec(d, a) {
    const c = Math.cos(a), s = Math.sin(a);
    return { x: d.x, y: (d.y || 0) * c - (d.z || 0) * s, z: (d.y || 0) * s + (d.z || 0) * c };
  }

  // Direção local da visada do sensor, incluindo o giro do eixo quando preso.
  function mountAimLocal(r, m) {
    let d = mountDirOf(m);
    if (!m.axisRef) return d;
    const ax = axisPoseOf(r, m.axisRef);
    if (!ax) return d;
    if (ax.flat) {
      d = rotXVec(d, ax.angle);
      d = rotYVec(d, ax.rot);
    } else {
      d = rotYVec(d, ax.angle);
    }
    return d;
  }

  // Posição no piso (x,y), altura e direção no mundo do sensor preso à placa.
  // É isso que a detecção usa: mira desviada = leitura desviada.
  function mountWorldSense(r, m) {
    const pose = mountLocalOf(r, m);
    const d = mountAimLocal(r, m);
    const c = Math.cos(r.heading), s = Math.sin(r.heading);
    return {
      x: r.x + pose.x * c - pose.z * s,
      y: r.y + pose.x * s + pose.z * c,
      h: pose.y,
      dirX: d.x * c - d.z * s,
      dirY: d.x * s + d.z * c,
      up: d.y,
      pose: pose
    };
  }

  function firstMountOf(r, kind) {
    return (r.mounts || []).filter(function (m) { return m.kind === kind; })[0] || null;
  }

  // Direção horizontal normalizada de uma leitura (null se aponta p/ cima/baixo).
  function flatAim(p) {
    const mag = Math.hypot(p.dirX, p.dirY);
    if (mag < 0.18 || Math.abs(p.up) > 0.97) return null;
    return { x: p.dirX / mag, y: p.dirY / mag, mag: mag };
  }

  function boardLocalOfWorld(r, px, pz) {
    const dx = px - r.x, dz = pz - r.y;
    const c = Math.cos(r.heading), s = Math.sin(r.heading);
    return { x: dx * c + dz * s, z: -dx * s + dz * c };
  }

  Robot.prototype.hwRoleOf = function (pin) {
    const id = this.pinId(pin);
    const key = global.HW ? global.HW.canon(id) : id;
    const roles = this.pinMap ? this.pinRolesMap() : null;
    if (roles && roles[key]) return roles[key][0];
    return null;
  };

  Robot.prototype.pinRolesMap = function () {
    if (this._roles) return this._roles;
    const map = {};
    Object.keys(this.pinMap || {}).forEach(function (role) {
      const key = global.HW ? global.HW.canon(this.pinMap[role]) : this.pinMap[role];
      if (!key) return;
      if (!map[key]) map[key] = [];
      map[key].push(role);
    }, this);
    this._roles = map;
    return map;
  };


  Robot.prototype.has = function (m) { return !!this.modules[m]; };

  Robot.prototype.pinId = function (pin) {
    if (typeof pin === 'number' && isFinite(pin)) {
      const p = String(pin).toUpperCase();
      return /^[0-9]+$/.test(p) ? 'D' + p : p;
    }
    const s = String(pin || '').trim().toUpperCase();
    if (/^[0-9]+$/.test(s)) return 'D' + s;
    return s;
  };

  Robot.prototype.roleOf = function (pin) {
    const id = this.pinId(pin);
    if (this.pinMap) {
      const role = this.hwRoleOf(id);
      if (role) return role;
      return null;
    }
    const keys = Object.keys(this._pin);
    for (let i = 0; i < keys.length; i++) if (this._pin[keys[i]] === id) return keys[i];
    return null;
  };

  Robot.prototype.pinWrite = function (pin, value, mode, max) {
    const pid = this.pinId(pin);
    this.outputs[pid] = Number(value) || 0;
    const role = this.roleOf(pin);
    if (!role) return false;
    const v = Number(value) || 0;
    const duty = mode === 'pwm' ? clamp(v / (max || (this.board === 'ARDUINO_UNO_R3' ? 255 : 255)) * 255, 0, 255) : (v ? 255 : 0);
    if (role === 'ENA') { this.pwm.ena = duty; this.applyPins(); return true; }
    if (role === 'ENB') { this.pwm.enb = duty; this.applyPins(); return true; }
    if (role === 'IN1') { this.dirs.in1 = v ? 1 : 0; this.applyPins(); return true; }
    if (role === 'IN2') { this.dirs.in2 = v ? 1 : 0; this.applyPins(); return true; }
    if (role === 'IN3') { this.dirs.in3 = v ? 1 : 0; this.applyPins(); return true; }
    if (role === 'IN4') { this.dirs.in4 = v ? 1 : 0; this.applyPins(); return true; }
    if (role === 'RGB_R' || role === 'RGB_G' || role === 'RGB_B') {
      this.led[role === 'RGB_R' ? 'r' : role === 'RGB_G' ? 'g' : 'b'] = duty;
      return true;
    }
    if (role === 'RGB_DATA') {
      this.led = { r: v ? 255 : 0, g: v ? 255 : 0, b: v ? 255 : 0 };
      return true;
    }
    if (role === 'BUZZER' && v && this.has('speaker')) { this.tone(1000, 80); return true; }
    return false;
  };


  Robot.prototype.applyPins = function () {
    const dirL = this.dirs.in1 - this.dirs.in2;
    const dirR = this.dirs.in3 - this.dirs.in4;
    const hasEnA = !this.pinMap || this.pinMap.ENA !== undefined;
    const hasEnB = !this.pinMap || this.pinMap.ENB !== undefined;
    const pwmL = hasEnA ? this.pwm.ena / 255 : 1;
    const pwmR = hasEnB ? this.pwm.enb / 255 : 1;
    this.cmd.l = dirL * pwmL;
    this.cmd.r = dirR * pwmR;
  };

  Robot.prototype.pinRead = function (pin, kind) {
    const pid = this.pinId(pin);
    // botões, chaves e potenciômetros da placa (controles físicos)
    if (this.inputs && this.inputs[pid] !== undefined && this.inputs[pid] !== null) {
      const raw = Number(this.inputs[pid]) || 0;
      return kind === 'analog' ? Math.round(clamp(raw, 0, 1023)) : (raw ? 1 : 0);
    }
    // teclado matricial: uma tecla pressionada puxa a coluna quando a linha é varrida
    if (this.keypad && Object.keys(this.keypad).length) {
      for (let ci = 0; ci < (this.controls || []).length; ci++) {
        const c = this.controls[ci];
        if (c.kind !== 'keypad') continue;
        const colIdx = (c.cols || []).indexOf(pid);
        if (colIdx < 0) continue;
        for (let ri = 0; ri < (c.rows || []).length; ri++) {
          if (this.keypad[c.ref + ':' + ri + ',' + colIdx] && !Number(this.outputs[this.pinId(c.rows[ri])] || 0)) {
            return kind === 'analog' ? 0 : 0;
          }
        }
        // coluna com pull-up: solta = 1
        return kind === 'analog' ? 1023 : 1;
      }
    }
    // encoder: leituras de quadratura simplificadas
    if (this.controls) {
      for (let i = 0; i < this.controls.length; i++) {
        const c = this.controls[i];
        if (c.kind !== 'encoder' || !c.pins) continue;
        const clk = this.pinId(c.pins.clk), dt = this.pinId(c.pins.dt), sw = this.pinId(c.pins.sw);
        if (pid === sw) return this.inputs['ENC:' + c.ref] ? 0 : 1;
        if (pid === clk || pid === dt) {
          const step = this.encoder || 0;
          if (pid === clk) return Math.abs(step) % 2 ? 1 : 0;
          return step < 0 ? 1 : 0;
        }
      }
    }
    const role = this.roleOf(pin);
    if (!role) return null;
    if (kind === 'analog') {
      if (role === 'LINE_L') return Math.round(this.sensor.line[1] * 1023);
      if (role === 'LINE_C') return Math.round(this.sensor.line[0] * 1023);
      if (role === 'LINE_R') return Math.round(this.sensor.line[2] * 1023);
      if (role === 'LDR') return Math.round(this.sensor.light / 100 * 1023);
      if (role === 'PIR') return Math.round(this.sensor.pir * 1023);
      if (role === 'BAT') return Math.round(clamp(this.sensor.battery / 5, 0, 1) * 1023);
      if (role === 'ECHO') return Math.round(clamp(this.sensor.distance / 2, 0, 1) * 1023);
      if (role === 'COLOR') return this.sensor.color;
      if (role === 'TEMP') return Math.round(clamp((this.sensor.temperature + 20) / 100, 0, 1) * 1023);
      if (role === 'HUM') return Math.round(clamp(this.sensor.humidity / 100, 0, 1) * 1023);
      if (role === 'PRESS') return Math.round(clamp((this.sensor.pressure - 900) / 200, 0, 1) * 1023);
      if (role === 'MAG') return Math.round(clamp(this.sensor.magnet / 100, 0, 1) * 1023);
      if (role === 'SOUND') return Math.round(clamp(this.sensor.sound / 130, 0, 1) * 1023);
      return 0;
    }
    // digital
    if (role === 'LINE_L') return this.sensor.line[1] > 0.5 ? 1 : 0;
    if (role === 'LINE_C') return this.sensor.line[0] > 0.5 ? 1 : 0;
    if (role === 'LINE_R') return this.sensor.line[2] > 0.5 ? 1 : 0;
    if (role === 'PIR') return this.sensor.pir ? 1 : 0;
    if (role === 'IR') return this.irSeen.code ? 1 : 0;
    if (role === 'ECHO') return this.sensor.distance < 0.2 ? 1 : 0;
    if (role === 'MAG') return this.sensor.magnet > 25 ? 1 : 0;
    if (role === 'SOUND') return this.sensor.sound > 60 ? 1 : 0;
    return 0;
  };

  Robot.prototype.setMotors = function (l, r) {
    const ok = this.unlimitedPower || (this.hasBattery && this.battery > 0);
    this.cmd.l = ok ? clamp(Number(l) || 0, -1, 1) : 0;
    this.cmd.r = ok ? clamp(Number(r) || 0, -1, 1) : 0;
    if (ok) { this.dirs.in1 = this.cmd.l >= 0 ? 1 : 0; this.dirs.in2 = this.cmd.l < 0 ? 1 : 0; }
  };
  Robot.prototype.forward = function (s) { this.setMotors(s === undefined ? 0.6 : s, s === undefined ? 0.6 : s); return this; };
  Robot.prototype.backward = function (s) { this.setMotors(-(s === undefined ? 0.6 : s), -(s === undefined ? 0.6 : s)); return this; };
  Robot.prototype.turnLeft = function (s) { this.setMotors(-(s === undefined ? 0.5 : s), s === undefined ? 0.5 : s); return this; };
  Robot.prototype.turnRight = function (s) { this.setMotors(s === undefined ? 0.5 : s, -(s === undefined ? 0.5 : s)); return this; };
  Robot.prototype.stop = function () { this.setMotors(0, 0); return this; };

  Robot.prototype.step = function (dt) {
    // mantém as bibliotecas do firmware com a leitura real de cada passo
    if (this.rt && this.rt.env) {
      this.rt.env.lux = Math.round(this.sensor.light * 1000);
      this.rt.env.ir = this.irSeen.code || 0;
      this.rt.env.color = this.sensor.color || 0;
    }
    // controle analógico com fio: sem programa, os botões ligam os motores
    if (this.analog && this.analog.switches && this.analog.switches.length) {
      let l = 0, r = 0;
      this.analog.switches.forEach(function (sw) {
        const refs = sw.refs || [sw.ref];
        const pressed = refs.every(function (ref) { return !!this.inputs['SW:' + ref]; }, this);
        if (!pressed) return;
        if (sw.side === 'left') l += sw.dir;
        else r += sw.dir;
      }, this);
      this.cmd.l = clamp(l, -1, 1);
      this.cmd.r = clamp(r, -1, 1);
    }
    // bateria e placa solar (integração em Wh)
    let load = 0.25;
    if (this.hasBattery && this.battery > 0) {
      load += Math.abs(this.cmd.l) * 1.1 + Math.abs(this.cmd.r) * 1.1;
      if (this.tangled) load += 0.35;
      if (this.song) load += 0.15;
      this.battery = clamp(this.battery - load * dt / 3600 / CAP_WH * 100, 0, 100);
      if (this.has('solar')) {
        const p = 0.32 * clamp(this.world.light, 0, 1);
        this.battery = clamp(this.battery + p * dt / 3600 / CAP_WH * 100, 0, 100);
      }
    }
    const alive = this.unlimitedPower ? true : (this.hasBattery ? this.battery > 0 : true);
    const l = alive ? clamp(this.cmd.l, -1, 1) : 0;
    const r = alive ? clamp(this.cmd.r, -1, 1) : 0;
    const vL = l * MAX_V, vR = r * MAX_V;
    this.speed = (vL + vR) / 2;
    this.omega = (vR - vL) / TRACK;
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.y += Math.sin(this.heading) * this.speed * dt;
    this.heading = normAng(this.heading + this.omega * dt);
    this.wheelL += vL / WHEEL_R * dt;
    this.wheelR += vR / WHEEL_R * dt;
    this.odom += Math.abs(this.speed) * dt;
    this.clampBody();
    if (this.autoSpin && this.attachment.motorized) this.spinAttachment(60 * dt);
    if (this.autoSpin && this.axes && this.axes.length) {
      for (let i = 0; i < this.axes.length; i++) this.spinAxis(this.axes[i], 60 * dt);
    }
    if (this.tangled) this.autoSpin = false;
    // amostras de osciloscópio a 20 Hz (valores já arredondados)
    this.scopeT += dt;
    if (this.scopeT >= 0.05) {
      this.scopeT = 0;
      let hdg = this.heading / DEG;
      hdg = ((hdg % 360) + 360) % 360;
      const led = this.led || { r: 0, g: 0, b: 0 };
      this.scope.push({
        t: Math.round(this.world.time * 1000),
        left: r2(l), right: r2(r),
        speed: r3(this.speed), omega: r2(this.omega),
        heading: r1(hdg), odom: r2(this.odom),
        distance: r1(this.sensor.distance * 100),
        light: Math.round(this.sensor.light),
        lineL: Math.round(this.sensor.line[1] * 100),
        lineC: Math.round(this.sensor.line[0] * 100),
        lineR: Math.round(this.sensor.line[2] * 100),
        battery: r2(this.sensor.battery),
        current: r2(this.sensor.current),
        pir: this.sensor.pir ? 1 : 0,
        temperature: r1(this.sensor.temperature),
        humidity: Math.round(this.sensor.humidity),
        pressure: Math.round(this.sensor.pressure),
        magnet: r1(this.sensor.magnet),
        sound: Math.round(this.sensor.sound),
        color: Math.round(this.sensor.color) || 0,
        ir: this.irSeen && this.irSeen.code ? 1 : 0,
        servo: Math.round(this.attachment ? this.attachment.angle : 0),
        ledR: Math.round(led.r || 0), ledG: Math.round(led.g || 0), ledB: Math.round(led.b || 0)
      });
      if (this.scope.length > 400) this.scope.shift();
    }
    if (this.out) this.status = 'fora do ringue';
    else if (this.rt && this.rt.error) this.status = 'erro';
    else if (this.rt && this.rt.running) this.status = 'rodando';
    else if (this.speed !== 0) this.status = 'movendo';
    else if (this.status !== 'pronto') this.status = 'parado';
  };

  Robot.prototype.clampBody = function () {
    const b = this.world.bounds;
    this.x = clamp(this.x, b.x0 + BODY_R, b.x1 - BODY_R);
    this.y = clamp(this.y, b.y0 + BODY_R, b.y1 - BODY_R);
    if (this.world.arena === 'sumo') {
      // sem parede no ringue: apenas a sala limita
      for (let i = 0; i < this.world.walls.length; i++) {
        const s = this.world.walls[i];
        const d = segDist(this.x, this.y, s.x1, s.y1, s.x2, s.y2);
        if (d.d < BODY_R + 0.008) {
          const nx = (this.x - d.x) / (d.d || 1), ny = (this.y - d.y) / (d.d || 1);
          this.x = d.x + nx * (BODY_R + 0.008);
          this.y = d.y + ny * (BODY_R + 0.008);
        }
      }
      return;
    }
    const walls = this.world.walls;
    for (let i = 0; i < walls.length; i++) {
      const s = walls[i];
      const d = segDist(this.x, this.y, s.x1, s.y1, s.x2, s.y2);
      if (d.d < BODY_R + 0.008) {
        const nx = (this.x - d.x) / (d.d || 0.001), ny = (this.y - d.y) / (d.d || 0.001);
        this.x = d.x + nx * (BODY_R + 0.008);
        this.y = d.y + ny * (BODY_R + 0.008);
      }
    }
  };

  Robot.prototype.sensorPoint = function (fwd, lat) {
    return {
      x: this.x + Math.cos(this.heading) * fwd - Math.sin(this.heading) * lat,
      y: this.y + Math.sin(this.heading) * fwd + Math.cos(this.heading) * lat
    };
  };

  // Leitura do ultrassônico: parte da posição real do sensor e segue a visada.
  // - apontado para o lado: distância até parede/robô/humano naquela direção;
  // - inclinado para baixo: o feixe encontra o piso antes (altura / sen θ);
  // - apontado para a placa/piso: poucos centímetros.
  Robot.prototype.sonarDistance = function () {
    if (!this.has('ultrasonic')) return 0;
    const m = firstMountOf(this, 'ultrasonic');
    if (!m) return this.world.distanceAhead(this);
    const p = mountWorldSense(this, m);
    const aim = flatAim(p);
    if (!aim) {
      // apontando para baixo: se a placa está sob o sensor, o eco volta dela;
      // fora da placa, volta do piso. Apontando para cima, nada é medido.
      if (p.up < -0.1) {
        const pcb = pcbModel(this);
        const loc = boardLocalOfWorld(this, p.x, p.y);
        const overBoard = pcb && Math.abs(loc.x) < pcb.w * pcb.s / 2 && Math.abs(loc.z) < pcb.h * pcb.s / 2;
        return overBoard ? 0.02 : Math.min(4.0, Math.max(0.02, p.h));
      }
      return 4.0;
    }
    const wall = this.world.distanceAlong(this, p.x, p.y, aim.x, aim.y, 4.0 / aim.mag);
    let dist = wall / aim.mag;
    if (p.up < -0.03) {
      const floor = (p.h + 0.01) / (-p.up);
      if (floor < dist) dist = floor;
    }
    return Math.min(dist, 4.0);
  };

  Robot.prototype.sense = function () {
    const w = this.world;
    const has = this.has.bind(this);
    // Array de linha: mede o piso sob cada sensor real da placa.
    const lineM = firstMountOf(this, 'line');
    let linePts, colorPt;
    if (lineM) {
      const p = mountWorldSense(this, lineM);
      const c = Math.cos(this.heading), s = Math.sin(this.heading);
      const at = function (dz) { return { x: p.x - dz * s, y: p.y + dz * c }; };
      const pl = at(-0.032), pr = at(0.032);
      linePts = [w.lineAt(p.x, p.y), w.lineAt(pl.x, pl.y), w.lineAt(pr.x, pr.y)];
      colorPt = { x: p.x, y: p.y };
    } else {
      const pc = this.sensorPoint(0.065, 0);
      const pl = this.sensorPoint(0.055, -0.032);
      const pr = this.sensorPoint(0.055, 0.032);
      linePts = [w.lineAt(pc.x, pc.y), w.lineAt(pl.x, pl.y), w.lineAt(pr.x, pr.y)];
      colorPt = pc;
    }
    this.sensor.line = has('line') ? linePts : [0, 0, 0];
    // Sensor de cor olha para o piso no ponto em que está preso.
    const colorM = firstMountOf(this, 'color');
    if (has('color') && colorM) {
      const cp = mountWorldSense(this, colorM);
      colorPt = { x: cp.x, y: cp.y };
    }
    this.sensor.color = has('color') ? w.colorAtEmitter(colorPt.x, colorPt.y) : 0;
    // Distância: feixe real do ultrassônico na direção da visada.
    this.sensor.distance = this.sonarDistance();
    // LDR: luz na direção apontada (atrás do sensor chega mais fraca).
    if (has('ldr')) {
      const lm = firstMountOf(this, 'ldr');
      let light = w.lightAt(this.x, this.y);
      if (lm) {
        const p = mountWorldSense(this, lm);
        const aim = flatAim(p);
        light = w.lightAtAim(p.x, p.y, aim ? aim.x : 0, aim ? aim.y : 0, !!aim);
      }
      this.sensor.light = Math.round(clamp(light * 100, 0, 160));
    } else this.sensor.light = 0;
    // sensores de ambiente — a base é o ar da sala; os emissores somam perto.
    // Temperatura/umidade/pressão não têm direção: seguem valendo no robô.
    const env = w.envAt ? w.envAt(this.x, this.y) : { temperature: 24, humidity: 52, pressure: 1013, magnet: 0, sound: 34 };
    this.sensor.temperature = Math.round(env.temperature * 10) / 10;
    this.sensor.humidity = Math.round(env.humidity);
    this.sensor.pressure = Math.round(env.pressure);
    this.sensor.magnet = Math.round(env.magnet * 10) / 10;
    this.sensor.sound = Math.round(env.sound);
    // Hall: campo no ponto onde o sensor está preso (não no centro do robô).
    const hallM = firstMountOf(this, 'magnet');
    if (has('magnet') && hallM && w.envAt) {
      const hp = mountWorldSense(this, hallM);
      this.sensor.magnet = Math.round(w.envAt(hp.x, hp.y).magnet * 10) / 10;
    }
    // Microfone KY-038: som na direção da visada.
    const soundM = firstMountOf(this, 'sound');
    if (has('sound') && soundM) {
      const sp = mountWorldSense(this, soundM);
      const aim = flatAim(sp);
      this.sensor.sound = Math.round(w.soundAtAim(sp.x, sp.y, aim ? aim.x : 0, aim ? aim.y : 0, !!aim));
    }
    this.sensor.env = env;
    // PIR: cone na direção apontada, saindo do sensor.
    let pir = 0;
    if (has('pir') && w.human.present) {
      const pm = firstMountOf(this, 'pir');
      let ox = this.x, oy = this.y;
      let ax = Math.cos(this.heading), ay = Math.sin(this.heading);
      let vertical = 0;
      if (pm) {
        const p = mountWorldSense(this, pm);
        ox = p.x; oy = p.y; ax = p.dirX; ay = p.dirY; vertical = p.up;
      }
      const dx = w.human.x - ox, dy = w.human.y - oy;
      const dist = Math.hypot(dx, dy);
      const mag = Math.hypot(ax, ay);
      if (dist < 1.45 && mag > 0.25 && Math.abs(vertical) < 0.85) {
        const ang = normAng(Math.atan2(dy, dx) - Math.atan2(ay, ax));
        if (Math.abs(ang) < 1.0) pir = 1;
      }
    }
    this.sensor.pir = pir;
    this.sensor.battery = this.hasBattery ? (3.3 + 0.9 * clamp(this.battery / 100, 0, 1)) : 0;
    this.sensor.current = 0.12 + (Math.abs(this.cmd.l) + Math.abs(this.cmd.r)) * 0.55 + (this.tangled ? 0.45 : 0);
    const irFresh = this.world.time - this.world.ir.t < 0.28;
    if (this.has('ir') && irFresh) {
      this.irSeen = { code: this.world.ir.code, name: this.world.ir.name, at: this.world.time };
    } else if (!irFresh && this.irSeen.code) {
      this.irSeen = { code: 0, name: '', at: -10 };
    }
    if (!this.rt || !this.rt.running) {
      // físico continua; status de programa é atualizado no passo do runtime
    }
  };

  Robot.prototype.spinAttachment = function (deg) {
    if (!this.attachment.motorized) return this.attachment.angle;
    const next = this.attachment.angle + deg;
    if (Math.abs(next) >= WIRE_MAX) {
      this.attachment.angle = Math.sign(next) * WIRE_MAX;
      this.tangled = true;
    } else {
      this.attachment.angle = next;
      this.tangled = false;
    }
    return this.attachment.angle;
  };

  // eixos que vieram do circuito (servo/stepper): o fio limita a volta
  Robot.prototype.spinAxis = function (axis, deg) {
    if (!axis) return 0;
    const next = (axis.angle || 0) + deg;
    if (Math.abs(next) >= WIRE_MAX) {
      axis.angle = Math.sign(next) * WIRE_MAX;
      axis.tangled = true;
      if (this.tangled !== undefined) this.tangled = true;
    } else {
      axis.angle = next;
      axis.tangled = false;
    }
    return axis.angle;
  };

  // Liga um pino do firmware (servo/stepper) ao eixo físico do chassi.
  Robot.prototype.axisByPin = function (pin) {
    if (pin === undefined || pin === null) return null;
    const key = global.HW ? global.HW.canon(pin) : String(pin).toUpperCase();
    return (this.axes || []).filter(function (a) {
      const list = [a.pin].concat(a.pins || []);
      return list.some(function (p) {
        const k = (global.HW ? global.HW.canon(p) : String(p || '').toUpperCase());
        return k && k === key;
      });
    })[0] || null;
  };
  // Servo.write(ângulo): 90° é o centro, então o eixo gira para (ângulo-90).
  Robot.prototype.onServoMove = function (pin, angle) {
    const axis = this.axisByPin(pin);
    if (!axis) return;
    const target = (Number(angle) || 0) - 90;
    this.spinAxis(axis, target - (axis.angle || 0));
    if (this.attachment && this.attachment.ref === axis.ref) {
      this.attachment.angle = axis.angle;
      this.attachment.motorized = true;
    }
  };
  // Motor de passo: converte passos em graus no eixo preso ao componente.
  Robot.prototype.onStepperMove = function (obj, steps) {
    const axis = this.axisByPin(obj && obj.pin1) || this.axisByPin(obj && obj.pins && obj.pins[0]);
    if (!axis) return;
    const perRev = (obj && Number(obj.stepsPerRev)) || 200;
    const deg = (Number(steps) || 0) * 360 / perRev;
    this.spinAxis(axis, deg);
    if (this.attachment && this.attachment.ref === axis.ref) {
      this.attachment.angle = axis.angle;
      this.attachment.motorized = true;
    }
  };

  Robot.prototype.addMount = function (spec) {
    spec = spec || {};
    const hw = this.hardware || {};
    const sensor = (hw.sensors || []).filter(function (s) { return s.kind === spec.kind || s.ref === spec.ref; })[0] || null;
    const base = (sensor && sensor.mount) || {};
    const m = {
      id: spec.id || (spec.kind + ':' + (spec.ref || (sensor && sensor.ref) || ('M' + (this.mounts.length + 1)))),
      kind: spec.kind || (sensor && sensor.kind) || 'ultrasonic',
      ref: spec.ref || (sensor && sensor.ref) || '',
      name: spec.name || (sensor && sensor.name) || String(spec.kind || 'sensor'),
      az: spec.az === undefined ? (base.az || 0) : Number(spec.az) || 0,
      tilt: spec.tilt === undefined ? (base.tilt === undefined ? 0 : Number(base.tilt)) : Number(spec.tilt) || 0,
      where: spec.where || base.where || 'top',
      dir: spec.dir || base.dir || 'front',
      u: spec.u, v: spec.v, axisRef: spec.axisRef || null,
      axisDist: typeof spec.axisDist === 'number' ? spec.axisDist : undefined,
      fixed: true,
      angle: 0, motorized: false
    };
    // sensor já preso: reposiciona em vez de duplicar o id
    const same = this.mounts.filter(function (x) { return x.id === m.id; })[0];
    if (same) { Object.assign(same, m); return same; }
    this.mounts.push(m);
    return m;
  };

  Robot.prototype.removeMount = function (id) {
    const before = this.mounts.length;
    this.mounts = this.mounts.filter(function (m) { return m.id !== id; });
    return this.mounts.length !== before;
  };

  Robot.prototype.tone = function (freq, ms) {
    if (!this.has('speaker')) return;
    this.song = { freq: Math.max(0, Number(freq) || 0), until: this.world.time + (Number(ms) || 120) / 1000, started: this.world.time };
    audioTone(this, this.song.freq, Number(ms) || 120);
  };

  Robot.prototype.playSong = function (nameOrText) {
    if (!this.has('speaker')) return false;
    let notes;
    if (SONGS[nameOrText]) notes = parseSong(SONGS[nameOrText]);
    else if (typeof nameOrText === 'string' && /:/.test(nameOrText)) notes = parseSong(nameOrText);
    else return false;
    if (!notes.length) return false;
    this.songSeq = notes;
    this.songStart = this.world.time;
    this.songName = SONGS[nameOrText] ? nameOrText : 'personalizada';
    audioSong(this, notes);
    return true;
  };

  Robot.prototype.buildApi = function () {
    const self = this;
    const w = this.world;
    const api = {};
    api.robot = api;
    api.ROBOT_SIDE_LEFT = 0; api.ROBOT_SIDE_RIGHT = 1;
    api.COLOR_NONE = 0; api.COLOR_RED = 1; api.COLOR_GREEN = 2; api.COLOR_BLUE = 3; api.COLOR_YELLOW = 4;
    api.COLOR_BLACK = 5; api.COLOR_WHITE = 0;

    api.forward = function (s) { const v = s === undefined ? 0.6 : Number(s); self.setMotors(v, v); return self; };
    api.backward = function (s) { const v = s === undefined ? 0.6 : Number(s); self.setMotors(-v, -v); return self; };
    api.turnLeft = function (s) { const v = s === undefined ? 0.5 : Number(s); self.setMotors(-v, v); return self; };
    api.turnRight = function (s) { const v = s === undefined ? 0.5 : Number(s); self.setMotors(v, -v); return self; };
    api.spinLeft = function (s) { const v = s === undefined ? 0.6 : Number(s); self.setMotors(-v, v); return self; };
    api.spinRight = function (s) { const v = s === undefined ? 0.6 : Number(s); self.setMotors(v, -v); return self; };
    api.stop = function () { self.setMotors(0, 0); return self; };
    api.stopRobot = api.stop;
    api.setMotors = function (l, r) { self.setMotors(l, r); return self; };
    api.motorLeft = function (v) { self.setMotors(v, self.cmd.r); return self; };
    api.motorRight = function (v) { self.setMotors(self.cmd.l, v); return self; };
    api.move = function (v, w2) { self.setMotors(Number(v) - Number(w2), Number(v) + Number(w2)); return self; };

    api.distanceCm = function () { return Math.round(self.sensor.distance * 100); };
    api.readDistance = api.distanceCm;
    api.ultrasonic = api.distanceCm;
    api.lineCenter = function () { return Math.round(self.sensor.line[0] * 1000); };
    api.lineLeft = function () { return Math.round(self.sensor.line[1] * 1000); };
    api.lineRight = function () { return Math.round(self.sensor.line[2] * 1000); };
    api.readLine = function (which) {
      const i = which === 0 || which === 'L' ? 1 : which === 2 || which === 'R' ? 2 : 0;
      return self.sensor.line[i];
    };
    api.colorIndex = function () { return self.sensor.color; };
    api.readColor = api.colorIndex;
    api.colorName = function () {
      return ['nenhuma', 'vermelho', 'verde', 'azul', 'amarelo'][self.sensor.color] || 'nenhuma';
    };
    api.lightLevel = function () { return self.sensor.light; };
    api.readLight = api.lightLevel;
    api.temperature = function () { return self.sensor.temperature; };
    api.readTemperature = api.temperature;
    api.humidity = function () { return self.sensor.humidity; };
    api.readHumidity = api.humidity;
    api.pressure = function () { return self.sensor.pressure; };
    api.readPressure = api.pressure;
    api.magneticField = function () { return self.sensor.magnet; };
    api.readMagnet = api.magneticField;
    api.soundLevel = function () { return self.sensor.sound; };
    api.readSound = api.soundLevel;
    api.emittersNear = function () {
      const w = self.world;
      return (w.emitters || []).filter(function (e) {
        return e.on && Math.hypot(e.x - self.x, e.y - self.y) <= e.radius;
      }).map(function (e) { return e.type; });
    };
    api.pir = function () { return self.sensor.pir; };
    api.readPIR = api.pir;
    api.motionDetected = api.pir;
    api.batteryVolts = function () { return Math.round(self.sensor.battery * 100) / 100; };
    api.batteryPercent = function () { return Math.round(self.battery); };
    api.readBattery = api.batteryVolts;
    api.motorCurrent = function () { return Math.round(self.sensor.current * 100) / 100; };
    api.irAvailable = function () { return self.irSeen.code ? 1 : 0; };
    api.irCode = function () { return self.irSeen.code; };
    api.readIR = api.irCode;
    api.irName = function () { return self.irSeen.name; };
    api.remoteCommand = api.irName;
    api.irClear = function () { self.irSeen = { code: 0, name: '', at: -10 }; };

    api.rgb = function (r, g, b) {
      self.led = { r: clamp(Number(r) || 0, 0, 255), g: clamp(Number(g) || 0, 0, 255), b: clamp(Number(b) || 0, 0, 255) };
      return self;
    };
    api.setRGB = api.rgb; api.ledColor = api.rgb; api.setLed = api.rgb;
    api.ledOff = function () { self.led = { r: 0, g: 0, b: 0 }; return self; };
    api.beep = function (freq, ms) { self.tone(freq === undefined ? 880 : freq, ms === undefined ? 120 : ms); };
    api.tone = api.beep;
    api.playNote = function (note, ms) {
      const f = NOTE_FREQ[String(note).toUpperCase()];
      if (f !== undefined) self.tone(f, ms || 300);
    };
    api.playSong = function (name) { return self.playSong(name) ? 1 : 0; };
    api.playTune = function (txt) { return self.playSong(txt) ? 1 : 0; };

    api.spinAttachment = function (deg) { return Math.round(self.spinAttachment(Number(deg) || 0)); };
    api.attachmentAngle = function () { return Math.round(self.attachment.angle); };
    api.wireTangled = function () { return self.tangled ? 1 : 0; };
    api.wireLimit = function () { return WIRE_MAX; };

    api.wifiBegin = function (ssid, pass) {
      const r = self.world.connectRobot(self.ref, ssid || 'ROBOCUP', pass);
      return r && r.ok ? 1 : 0;
    };
    api.wifiIp = function () { return (self.rt && self.rt.wifi && self.rt.wifi.ip) || '0.0.0.0'; };
    api.netBroadcast = function (msg) { self.world.busSend(self.ref, msg, null); return 1; };
    api.netSend = function (to, msg) { self.world.busSend(self.ref, msg, to); return 1; };
    api.netRead = function () {
      const m = self.world.busRead(self.ref, self.busSince);
      if (!m) return '';
      self.busSince = m.id;
      return m.from + ':' + m.msg;
    };
    api.robotId = function () { return self.ref; };
    api.webPage = function (html) { self.webHtml = String(html); return 1; };
    api.odometer = function () { return Math.round(self.odom * 100); };
    api.heading = function () { return Math.round(normAng(self.heading) / DEG); };
    api.randomSeed = function (s) { self._seed = s >>> 0; return self._seed; };
    api.random = function (max) {
      self._seed = ((self._seed || 1) * 1664525 + 1013904223) >>> 0;
      const v = self._seed / 4294967296;
      return max === undefined ? v : Math.floor(v * max);
    };
    api.COLOR = { NONE: 0, RED: 1, GREEN: 2, BLUE: 3, YELLOW: 4 };
    return api;
  };

  /* ================================================================== */
  /*  PROGRAMA / COMPILAÇÃO                                              */
  /* ================================================================== */
  function installRobotHooks(robot, rt) {
    if (!rt || !robot) return rt;
    rt._robot = robot;
    if (rt._robotHooked) return rt;
    rt._robotHooked = true;
    const dw = rt.digitalWrite.bind(rt), aw = rt.analogWrite.bind(rt);
    const dr = rt.digitalRead.bind(rt), ar = rt.analogRead.bind(rt);
    rt.digitalWrite = function (pin, v) {
      dw(pin, v);
      if (rt._robot) rt._robot.pinWrite(pin, v ? 1 : 0, 'digital');
    };
    rt.analogWrite = function (pin, v, max) {
      aw(pin, v, max);
      if (rt._robot) rt._robot.pinWrite(pin, Number(v) || 0, 'pwm', max);
    };
    rt.digitalRead = function (pin) {
      const x = rt._robot ? rt._robot.pinRead(pin, 'digital') : null;
      return x === null || x === undefined ? dr(pin) : x;
    };
    rt.analogRead = function (pin) {
      const x = rt._robot ? rt._robot.pinRead(pin, 'analog') : null;
      return x === null || x === undefined ? ar(pin) : x;
    };
    // Bibliotecas reais: NewPing/TCS34725/Stepper/Servo leem e acionam o
    // hardware físico do robô (sensores do chassi e eixos presos na placa).
    rt.sonarCm = function () { return Math.round(robot.sensor.distance * 100); };
    rt.hcsr04cm = rt.sonarCm;
    rt.api.NewPing = function (trigger, echo, maxCm) {
      this.trigger_pin = trigger; this.echo_pin = echo; this.max_cm = maxCm || 200;
      this.ping_cm = function () { return Math.round(robot.sensor.distance * 100); };
      this.ping_in = function () { return Math.round(robot.sensor.distance * 100 / 2.54); };
      this.ping = function () { return Math.round(robot.sensor.distance * 100 * 58); };
      this.ping_median = function () { return Math.round(robot.sensor.distance * 100); };
      this.timer_stop = function () {};
    };
    // O pulso do ECHO equivale a 58 µs por centímetro (ida e volta).
    rt.api.pulseIn = function (pin, state, timeout) {
      const role = robot.roleOf(pin);
      if (role === 'ECHO') return Math.round(robot.sensor.distance * 100 * 58);
      if (role === 'IR') return robot.irSeen.code ? 560 : 0;
      if (role === 'COLOR') {
        // mesmas bandas do TCS3200 usadas no firmware gerado (µs)
        const idx = Number(robot.sensor.color) || 0;
        return idx === 1 ? 40 : idx === 2 ? 57 : idx === 3 ? 73 : idx === 4 ? 65 : 0;
      }
      return 0;
    };
    rt.colorData = function () {
      const idx = Number(robot.sensor.color) || 0;
      const base = robot.sensor.light;
      const map = [
        [0, 0, 0],
        [255, 24, 24],
        [24, 220, 48],
        [32, 64, 255],
        [240, 224, 32]
      ];
      const v = map[idx] || map[0];
      const k = 0.35 + 0.65 * Math.max(0, Math.min(1, base));
      const r = Math.round(v[0] * k), g = Math.round(v[1] * k), b = Math.round(v[2] * k);
      return { r: r, g: g, b: b, c: Math.max(1, r + g + b) };
    };
    rt.colorLux = function () { return Math.round(robot.sensor.light * 1000); };
    rt.colorTemperature = function () { return robot.sensor.color === 4 ? 3000 : 5500; };
    rt.irCodeValue = function () { return robot.irSeen.code || 0; };
    rt.onServoMove = function (pin, angle) { robot.onServoMove(pin, angle); };
    rt.onStepperMove = function (obj, steps) { robot.onStepperMove(obj, steps); };
    // Propaga a leitura de luz/IR para as bibliotecas que não usam pinos.
    rt.env = rt.env || {};
    if (rt.env) {
      rt.env.lux = Math.round(robot.sensor.light * 1000);
      rt.env.ir = robot.irSeen.code || 0;
      rt.env.color = robot.sensor.color || 0;
    }
    const baseLine = rt.serial.onLine;
    rt.serial.onLine = function (line) {
      if (baseLine) { try { baseLine(line); } catch (e) {} }
      const r = rt._robot;
      if (r) { r.serial.push(line); if (r.serial.length > 250) r.serial.shift(); }
    };
    return rt;
  }

  function compileAndRun(robot) {
    if (!robot) return { ok: false, error: 'sem robô' };
    if (!global.FW || !global.CATALOG) return { ok: false, error: 'motor de firmware indisponível' };
    const boardType = robot.mcuType || robot.board;
    const part = global.CATALOG.get(boardType);
    const model = (part && part.model) || {};
    const ref = robot.mcuRef || robot.ref;
    const prof = global.FW.profileFor({ ref: ref, type: boardType, part: part });
    const opts = {
      lang: prof.lang === 'c' ? 'c' : prof.lang === 'python' ? 'python' : 'auto',
      family: model.family || '', toolchain: prof, profile: prof
    };
    let c, rt;
    // Mesmo runtime do circuito: o robô executa exatamente o código gravado no MCU.
    const shared = robot.runtime && (!robot.code || robot.code === robot.runtime.sourceCode);
    if (shared) {
      rt = robot.runtime;
      c = {
        ok: true, code: robot.code || rt.sourceCode || '', lang: rt._lang || 'cpp', warnings: []
      };
      robot.compile = {
        ok: true, error: null, line: 0, column: 0, frame: '', hint: '',
        code: c.code, warnings: [], lang: c.lang, toolchain: prof, native: null
      };
    } else {
      try { c = global.FW.compile(robot.code, opts); }
      catch (e) { return { ok: false, error: e.message }; }
      robot.compile = {
        ok: c.ok, error: c.error || null, line: c.line || 0, column: c.column || 0,
        frame: c.frame || '', hint: c.hint || '', code: c.code || '', warnings: c.warnings || [],
        lang: c.lang || 'cpp', toolchain: c.toolchain || prof, native: c.native || null
      };
      if (!c.ok) { robot.rt = null; robot.status = 'erro de compilação'; return c; }
      const mcu = { ref: ref, type: boardType, part: part };
      rt = new global.FW.Runtime({
        ref: ref, sim: robot.sim || null, project: robot.project || null,
        world: robot.world.net, mcu: mcu
      });
      rt.sourceCode = robot.code;
      robot.rt = null;
      robot.serial = [];
      rt.start(c);
      if (rt.error) robot.status = 'erro';
    }
    Object.assign(rt.api, robot.buildApi());
    rt.api.robot = rt.api;
    installRobotHooks(robot, rt);
    robot.rt = rt;
    return c;
  }

  function robotPins(r) {
    const raw = (r && r.pinMap) || (r && r._pin) || {};
    const lit = function (v, fb) {
      if (v === undefined || v === null || v === '') return fb;
      try { return global.HW && global.HW.pinLiteral ? global.HW.pinLiteral(v) : v; } catch (e) { return v; }
    };
    return {
      ena: lit(raw.ENA, '5'), in1: lit(raw.IN1, '7'), in2: lit(raw.IN2, '8'),
      enb: lit(raw.ENB, '6'), in3: lit(raw.IN3, '9'), in4: lit(raw.IN4, '10'),
      linL: lit(raw.LINE_L, 'A0'), linC: lit(raw.LINE_C, 'A1'), linR: lit(raw.LINE_R, 'A2'),
      trig: lit(raw.TRIG, '12'), echo: lit(raw.ECHO, '13'),
      ldr: lit(raw.LDR, 'A3'), mag: lit(raw.MAG, '2'), buzzer: lit(raw.BUZZER, 'A4'),
      ir: lit(raw.IR, '2'), color: lit(raw.COLOR, '4'),
      rgbR: lit(raw.RGB_R, '3'), rgbG: lit(raw.RGB_G, '5'), rgbB: lit(raw.RGB_B, '6')
    };
  }

  function motorBase(r) {
    const P = robotPins(r);
    return {
      P: P,
      lines: [
        'const int ENA = ' + P.ena + ', IN1 = ' + P.in1 + ', IN2 = ' + P.in2 + ';',
        'const int ENB = ' + P.enb + ', IN3 = ' + P.in3 + ', IN4 = ' + P.in4 + ';',
        '',
        'void setMotor(int esq, int dir) {',
        '  int e = constrain(esq, -255, 255), d = constrain(dir, -255, 255);',
        '  digitalWrite(IN1, e >= 0 ? HIGH : LOW); digitalWrite(IN2, e >= 0 ? LOW : HIGH);',
        '  digitalWrite(IN3, d >= 0 ? HIGH : LOW); digitalWrite(IN4, d >= 0 ? LOW : HIGH);',
        '  analogWrite(ENA, abs(e)); analogWrite(ENB, abs(d));',
        '}',
        'void parar() { setMotor(0, 0); }',
        '',
        'void setup() {',
        '  Serial.begin(9600);',
        '  pinMode(ENA, OUTPUT); pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT);',
        '  pinMode(ENB, OUTPUT); pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);'
      ]
    };
  }

  // Programa padrão: pinos do circuito, sem nenhum helper fictício.
  function defaultCode(r) {
    const made = motorBase(r), P = made.P, L = made.lines;
    L.push('  pinMode(' + P.linL + ', INPUT); pinMode(' + P.linC + ', INPUT); pinMode(' + P.linR + ', INPUT);');
    L.push('  Serial.println("Robo do circuito pronto");');
    L.push('}');
    L.push('');
    L.push('void loop() {');
    L.push('  int e = analogRead(' + P.linL + ');');
    L.push('  int c = analogRead(' + P.linC + ');');
    L.push('  int d = analogRead(' + P.linR + ');');
    L.push('  if (e > 500 && d <= 500) setMotor(60, 190);');
    L.push('  else if (d > 500 && e <= 500) setMotor(190, 60);');
    L.push('  else if (c > 500) setMotor(190, 190);');
    L.push('  else setMotor(110, 110);');
    L.push('  delay(15);');
    L.push('}');
    return L.join('\n');
  }

  const EXAMPLE_CODES = {
    'Seguidor de linha': defaultCode,
    'Desviar de obstáculos': function (r) {
      const made = motorBase(r), P = made.P, L = made.lines;
      L.push('  pinMode(' + P.trig + ', OUTPUT); pinMode(' + P.echo + ', INPUT);');
      L.push('}');
      L.push('');
      L.push('#include <NewPing.h>');
      L.push('NewPing sonar(' + P.trig + ', ' + P.echo + ', 200);');
      L.push('');
      L.push('void loop() {');
      L.push('  long us = sonar.ping();');
      L.push('  int cm = us > 0 ? (int)(us / 58) : 999;');
      L.push('  Serial.print("dist "); Serial.println(cm);');
      L.push('  if (cm < 18) { setMotor(-180, -180); delay(280); setMotor(-170, 170); delay(360); }');
      L.push('  else if (cm < 35) { setMotor(120, 190); delay(90); }');
      L.push('  else setMotor(190, 190);');
      L.push('  delay(20);');
      L.push('}');
      return L.join('\n');
    },
    'Sumô': function (r) {
      const made = motorBase(r), P = made.P, L = made.lines;
      L.push('  pinMode(' + P.trig + ', OUTPUT); pinMode(' + P.echo + ', INPUT);');
      L.push('  pinMode(' + P.linC + ', INPUT);');
      L.push('}');
      L.push('');
      L.push('#include <NewPing.h>');
      L.push('NewPing sonar(' + P.trig + ', ' + P.echo + ', 200);');
      L.push('');
      L.push('void loop() {');
      L.push('  int borda = analogRead(' + P.linC + ');');
      L.push('  long us = sonar.ping();');
      L.push('  int cm = us > 0 ? (int)(us / 58) : 999;');
      L.push('  if (borda > 500) { setMotor(-200, -200); delay(220); setMotor(-170, 170); delay(240); }');
      L.push('  else if (cm < 40) setMotor(255, 255);');
      L.push('  else setMotor(170, -60);');
      L.push('  delay(15);');
      L.push('}');
      return L.join('\n');
    },
    'Dança (LED + música)': function (r) {
      const made = motorBase(r), P = made.P, L = made.lines;
      if (P.buzzer) L.push('  pinMode(' + P.buzzer + ', OUTPUT);');
      L.push('}');
      L.push('');
      L.push('void loop() {');
      L.push('  analogWrite(' + P.rgbR + ', 255); analogWrite(' + P.rgbG + ', 0); analogWrite(' + P.rgbB + ', 0);');
      if (P.buzzer) L.push('  tone(' + P.buzzer + ', 523, 180);');
      L.push('  setMotor(140, 140); delay(420);');
      L.push('  analogWrite(' + P.rgbR + ', 0); analogWrite(' + P.rgbG + ', 255); analogWrite(' + P.rgbB + ', 0);');
      if (P.buzzer) L.push('  tone(' + P.buzzer + ', 659, 180);');
      L.push('  setMotor(-70, 170); delay(420);');
      L.push('  analogWrite(' + P.rgbR + ', 0); analogWrite(' + P.rgbG + ', 0); analogWrite(' + P.rgbB + ', 255);');
      if (P.buzzer) L.push('  tone(' + P.buzzer + ', 784, 180);');
      L.push('  setMotor(170, -70); delay(420);');
      L.push('  setMotor(0, 0); delay(500);');
      L.push('}');
      return L.join('\n');
    },
    'Caça com IR': function (r) {
      const made = motorBase(r), P = made.P, L = made.lines;
      L.push('  pinMode(' + P.ir + ', INPUT);');
      L.push('}');
      L.push('');
      L.push('// VS1838B: repouso HIGH; rajada 38 kHz puxa a saída para LOW.');
      L.push('void loop() {');
      L.push('  long pulso = pulseIn(' + P.ir + ', LOW, 30000);');
      L.push('  if (pulso > 0) {');
      L.push('    Serial.print("IR "); Serial.println(pulso);');
      L.push('    if (pulso > 900) { setMotor(180, 180); delay(200); }');
      L.push('    else if (pulso > 500) { setMotor(-160, -160); delay(200); }');
      L.push('    else if (pulso > 200) { setMotor(-140, 140); delay(200); }');
      L.push('  } else setMotor(0, 0);');
      L.push('  delay(20);');
      L.push('}');
      return L.join('\n');
    },
    'Wi-Fi entre robôs': function (r) {
      if (r && r.hardware && r.hardware.network && global.HW) return global.HW.program(r.hardware);
      return defaultCode(r);
    }
  };

  /* ================================================================== */
  /*  ÁUDIO                                                              */
  /* ================================================================== */
  let audioCtx = null;
  function getAudio() {
    if (typeof window === 'undefined') return null;
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }
  function audioTone(robot, freq, ms) {
    const ctx = getAudio();
    if (!ctx || !freq) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square';
    o.frequency.value = clamp(freq, 30, 8000);
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + ms / 1000 + 0.02);
  }
  function audioFilePlay(robot, file) {
    const ctx = getAudio();
    if (!ctx || !file) return Promise.resolve(false);
    return file.arrayBuffer().then(function (buf) {
      return ctx.decodeAudioData(buf);
    }).then(function (audio) {
      const src = ctx.createBufferSource();
      src.buffer = audio;
      const g = ctx.createGain(); g.gain.value = 0.55;
      src.connect(g); g.connect(ctx.destination);
      src.start();
      robot.songName = file.name;
      robot.songSeq = [{ freq: 0, ms: Math.round(audio.duration * 1000) }];
      robot.songStart = robot.world.time;
      return true;
    }).catch(function () { return false; });
  }

  function audioSong(robot, notes) {
    const ctx = getAudio();
    if (!ctx) return;
    let when = ctx.currentTime + 0.02;
    notes.forEach(function (n) {
      if (n.freq > 0) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'square'; o.frequency.value = n.freq;
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(0.1, when + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, when + n.ms / 1000);
        o.connect(g); g.connect(ctx.destination);
        o.start(when); o.stop(when + n.ms / 1000 + 0.02);
      }
      when += n.ms / 1000;
    });
  }

  /* ================================================================== */
  /*  CENA 3D (three.js)                                                 */
  /* ================================================================== */
  function Viewer(world, canvas) {
    this.world = world;
    this.canvas = canvas;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0a1520');
    this.scene.fog = new THREE.Fog('#0a1520', 3.4, 6.5);
    this.camera = new THREE.PerspectiveCamera(46, 2, 0.05, 40);
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, (global.devicePixelRatio || 1)));
    this.renderer.shadowMap.enabled = false;
    if (this.renderer.outputColorSpace !== undefined && THREE.SRGBColorSpace) this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.target = { x: ARENA.w / 2, y: 0.05, z: ARENA.h / 2 };
    this.orbit = { theta: -Math.PI / 2, phi: 0.98, dist: 2.9 };
    this.robotGroups = {};
    this.wallMeshes = [];
    this.emitterMeshes = [];
    this.emitterGroup = new THREE.Group();
    this.scene.add(this.emitterGroup);
    this.humanGroup = null;
    this.irLine = null;
    this.tool = null;
    this._buildLights();
    this._buildFloor();
    this._buildHuman();
    this._bindPointer();
    this.resize();
    this.syncArena();
  }

  Viewer.prototype._buildLights = function () {
    const hemi = new THREE.HemisphereLight(0xdfefff, 0x1b2a38, 1.05);
    this.scene.add(hemi);
    const dir = new THREE.DirectionalLight(0xffffff, 1.4);
    dir.position.set(1.8, 3.2, 1.2);
    this.scene.add(dir);
    const fill = new THREE.DirectionalLight(0x9fd8ff, 0.5);
    fill.position.set(-2, 1.6, -1.6);
    this.scene.add(fill);
    const amb = new THREE.AmbientLight(0xffffff, 0.25);
    this.scene.add(amb);
  };

  Viewer.prototype._buildFloor = function () {
    this.floorCanvas = document.createElement('canvas');
    this.floorCanvas.width = 1024;
    this.floorCanvas.height = Math.round(1024 * ARENA.h / ARENA.w);
    const tex = new THREE.CanvasTexture(this.floorCanvas);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy ? this.renderer.capabilities.getMaxAnisotropy() : 1;
    this.floorTex = tex;
    const geo = new THREE.PlaneGeometry(ARENA.w, ARENA.h);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0.02 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(ARENA.w / 2, 0, ARENA.h / 2);
    this.floorMesh = mesh;
    this.scene.add(mesh);
    // moldura da mesa
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(ARENA.w + 0.06, 0.035, ARENA.h + 0.06),
      new THREE.MeshStandardMaterial({ color: 0x1d2f40, roughness: 0.6, metalness: 0.4 })
    );
    frame.position.set(ARENA.w / 2, -0.022, ARENA.h / 2);
    this.frameMesh = frame;
    this.scene.add(frame);
    const grid = new THREE.GridHelper(ARENA.w, 24, 0x33506a, 0x24384a);
    grid.position.set(ARENA.w / 2, 0.001, ARENA.h / 2);
    grid.scale.z = ARENA.h / ARENA.w;
    this.gridMesh = grid;
    this.scene.add(grid);
  };

  Viewer.prototype._buildHuman = function () {
    const g = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0xd9a06b, roughness: 0.7 });
    const shirt = new THREE.MeshStandardMaterial({ color: 0x3f7fd9, roughness: 0.75 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x27364a, roughness: 0.85 });
    const legGeo = new THREE.CylinderGeometry(0.038, 0.045, 0.32, 10);
    const l1 = new THREE.Mesh(legGeo, pants); l1.position.set(-0.055, 0.16, 0);
    const l2 = new THREE.Mesh(legGeo, pants); l2.position.set(0.055, 0.16, 0);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.24, 6, 12), shirt);
    torso.position.set(0, 0.53, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 18, 14), skin);
    head.position.set(0, 0.82, 0);
    const armGeo = new THREE.CylinderGeometry(0.024, 0.028, 0.28, 8);
    const a1 = new THREE.Mesh(armGeo, skin); a1.position.set(-0.145, 0.55, 0); a1.rotation.z = 0.22;
    const a2 = new THREE.Mesh(armGeo, skin); a2.position.set(0.145, 0.55, 0); a2.rotation.z = -0.22;
    g.add(l1, l2, torso, head, a1, a2);
    g.visible = false;
    this.humanGroup = g;
    this.scene.add(g);
  };

  Viewer.prototype._floorPoint = function (e) {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: nx, y: ny }, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const pt = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, pt)) return null;
    return { x: clamp(pt.x, 0.08, ARENA.w - 0.08), z: clamp(pt.z, 0.08, ARENA.h - 0.08) };
  };

  Viewer.prototype._showPreview = function (a, b) {
    if (!a || !b) return;
    if (!this.preview) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xfbbf24, linewidth: 2 });
      this.preview = new THREE.Line(geo, mat);
      this.preview.frustumCulled = false;
      this.scene.add(this.preview);
    }
    const pos = this.preview.geometry.getAttribute('position');
    pos.setXYZ(0, a.x, 0.02, a.z);
    pos.setXYZ(1, b.x, 0.02, b.z);
    pos.needsUpdate = true;
    this.preview.visible = true;
  };

  Viewer.prototype._clearPreview = function () {
    if (this.preview) this.preview.visible = false;
  };

  Viewer.prototype._eraseAt = function (p) {
    const w = this.world;
    let best = null, bestD = 0.075;
    w.walls.forEach(function (s, i) {
      const d = segDist(p.x, p.z, s.x1, s.y1, s.x2, s.y2).d;
      if (d < bestD) { bestD = d; best = { type: 'wall', i: i }; }
    });
    w.lines.forEach(function (s, i) {
      const d = segDist(p.x, p.z, s.x1, s.y1, s.x2, s.y2).d;
      if (d < Math.max(0.04, (s.w || 0.02) / 2 + 0.02) && d < bestD) { bestD = d; best = { type: 'line', i: i }; }
    });
    if (!best) return false;
    if (best.type === 'wall') w.walls.splice(best.i, 1); else w.lines.splice(best.i, 1);
    this.syncArena();
    return true;
  };

  Viewer.prototype._emitChanged = function () {
    this.syncEmitters();
    if (global.ROBOT && global.ROBOT.onEmitters) global.ROBOT.onEmitters();
  };

  Viewer.prototype._openEmitterMenu = function (p, clientX, clientY) {
    const w = this.world;
    const ctx = global.ContextMenu || global.CTX;
    if (!ctx || !w) return;
    const self = this;
    const near = w.emitterAt(p.x, p.z, 0.07);
    const items = [];
    if (near) {
      const spec = EMITTERS[near.type] || EMITTERS.light;
      items.push({ label: near.label + ' (' + near.strength.toFixed(0) + ' ' + spec.unit + ')', icon: spec.icon, disabled: true });
      items.push({ label: 'Aumentar intensidade', icon: 'plus', action: function () { near.strength = Math.min(999, near.strength * 1.35); self._emitChanged(); setStatus('Emissor reforçado.', 'ok'); } });
      items.push({ label: 'Diminuir intensidade', icon: 'rotate', action: function () { near.strength = Math.max(1, near.strength / 1.35); self._emitChanged(); setStatus('Emissor reduzido.', 'ok'); } });
      items.push({ label: 'Aumentar alcance', icon: 'expand', action: function () { near.radius = Math.min(1.2, near.radius * 1.2); self._emitChanged(); } });
      items.push('-');
      items.push({ label: (near.on ? 'Desligar' : 'Ligar') + ' emissor', icon: 'eye', action: function () { near.on = !near.on; self._emitChanged(); } });
      items.push({ label: 'Remover emissor', icon: 'trash', danger: true, action: function () { w.removeEmitter(near.id); self._emitChanged(); setStatus('Emissor removido.', 'ok'); } });
    } else {
      items.push({ label: 'Criar emissor neste ponto', icon: 'plus', disabled: true });
      Object.keys(EMITTERS).forEach(function (type) {
        const spec = EMITTERS[type];
        items.push({
          label: spec.label, icon: spec.icon, hint: spec.unit,
          action: function () {
            const e = w.addEmitter(type, p.x, p.z, {});
            self._emitChanged();
            setStatus(spec.label + ' criado. Aproxime o robô para interferir nas leituras.', 'ok');
            return e;
          }
        });
      });
      if (w.emitters.length) {
        items.push('-');
        items.push({ label: 'Limpar todos os emissores', icon: 'trash', danger: true, action: function () { w.emitters = []; self._emitChanged(); setStatus('Emissores removidos.', 'ok'); } });
      }
    }
    ctx.open(clientX, clientY, items);
  };

  Viewer.prototype.syncEmitters = function () {
    const self = this;
    if (!this.emitterGroup) return;
    this.emitterMeshes.forEach(function (m) {
      m.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
      });
      self.emitterGroup.remove(m);
    });
    this.emitterMeshes = [];
    (this.world.emitters || []).forEach(function (e) {
      const spec = EMITTERS[e.type] || EMITTERS.light;
      const g = new THREE.Group();
      const col = new THREE.Color(e.color || spec.color);
      // anel no chão indicando o alcance real do campo
      const ringGeo = new THREE.RingGeometry(Math.max(0.02, e.radius - 0.006), e.radius, 48);
      const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: e.on ? 0.55 : 0.18, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(e.x, 0.006, e.y);
      ring.userData.noPick = true;
      g.add(ring);
      // coluna/baliza
      const poleGeo = new THREE.CylinderGeometry(0.008, 0.012, 0.16, 8);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6, metalness: 0.4 });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(e.x, 0.08, e.y);
      pole.userData.noPick = true;
      g.add(pole);
      const bulbGeo = new THREE.SphereGeometry(0.022, 12, 10);
      const bulbMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: e.on ? 1.4 : 0.05, roughness: 0.35 });
      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.set(e.x, 0.175, e.y);
      bulb.userData.noPick = true;
      g.add(bulb);
      // marcador de tipo no topo (cilindro baixo colorido)
      const capGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.004, 16);
      const capMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.5 });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(e.x, 0.006, e.y);
      cap.userData.noPick = true;
      g.add(cap);
      self.emitterGroup.add(g);
      self.emitterMeshes.push(g);
    });
  };

  Viewer.prototype._bindPointer = function () {
    const self = this;
    let down = null, moved = 0;
    const cv = this.canvas;
    cv.addEventListener('pointerdown', function (e) {
      const draw = self.tool === 'wall' || self.tool === 'line';
      down = { x: e.clientX, y: e.clientY, phi: self.orbit.phi, theta: self.orbit.theta, draw: draw, tool: self.tool };
      moved = 0;
      if (draw) {
        const p = self._floorPoint(e);
        if (p) { down.start = p; self._showPreview(p, p); }
      }
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    });
    cv.addEventListener('pointermove', function (e) {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      moved += Math.abs(dx) + Math.abs(dy);
      if (down.draw) {
        if (down.start) {
          const p = self._floorPoint(e);
          if (p) self._showPreview(down.start, p);
        }
        return;
      }
      if (moved > 4) {
        self.orbit.theta = down.theta - dx * 0.006;
        self.orbit.phi = clamp(down.phi + dy * 0.005, -1.35, 1.45);
      }
    });
    cv.addEventListener('pointerup', function (e) {
      const d = down;
      down = null;
      if (d && d.draw) {
        self._clearPreview();
        const p = self._floorPoint(e);
        if (d.start && p) {
          const len = Math.hypot(p.x - d.start.x, p.z - d.start.z);
          if (len > 0.04) {
            if (d.tool === 'wall') {
              self.world.walls.push({ x1: d.start.x, y1: d.start.z, x2: p.x, y2: p.z, h: 0.16, manual: true });
              setStatus('Parede adicionada (' + len.toFixed(2) + ' m).', 'ok');
            } else {
              self.world.lines.push({ x1: d.start.x, y1: d.start.z, x2: p.x, y2: p.z, w: 0.024, manual: true });
              setStatus('Linha/caminho adicionado (' + len.toFixed(2) + ' m).', 'ok');
            }
            self.syncArena();
          }
        }
        return;
      }
      if (moved <= 6) self._click(e);
    });
    cv.addEventListener('wheel', function (e) {
      e.preventDefault();
      self.orbit.dist = clamp(self.orbit.dist * (1 + Math.sign(e.deltaY) * 0.09), 0.3, 6.5);
    }, { passive: false });
    cv.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      const p = self._floorPoint(e);
      const rect = cv.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: nx, y: ny }, self.camera);
      const groups = Object.keys(self.robotGroups).map(function (k) { return self.robotGroups[k]; });
      const hit = pickRobotHit(ray, groups);
      const ref = hit ? robotRefOf(hit.object) : null;
      if (ref && global.CTX) {
        global.CTX.open(e.clientX, e.clientY, [
          { label: 'Selecionar ' + ref, icon: 'settings', action: function () { selectRobot(ref); } },
          { label: 'Clonar robô', icon: 'clone', action: function () { cloneRobot(ref); } },
          { label: 'Remover robô', icon: 'trash', danger: true, action: function () { removeRobot(ref); } },
          '-',
          { label: 'Focar câmera', icon: 'eye', action: function () { self.setPreset('focus', ref); } },
          { label: 'Criar emissor aqui', icon: 'plus', action: function () { if (p) self._openEmitterMenu(p, e.clientX, e.clientY); } }
        ]);
        return;
      }
      if (p) self._openEmitterMenu(p, e.clientX, e.clientY);
    });
    cv.addEventListener('dblclick', function (e) {
      const rect = cv.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const ray = new THREE.Raycaster();
      ray.setFromCamera({ x: nx, y: ny }, self.camera);
      const groups = Object.keys(self.robotGroups).map(function (k) { return self.robotGroups[k]; });
      const hit = pickRobotHit(ray, groups);
      if (!hit) return;
      const ref = robotRefOf(hit.object);
      if (ref) {
        self.setPreset('focus', ref);
        if (global.ROBOT) global.ROBOT.onSelect(ref);
      }
    });
  };

  // Só malhas contam como alvo: fios (Line) têm limiar de raio enorme e
  // roubavam o clique da placa em pontos sem relação com o desenho.
  function pickRobotHit(ray, groups) {
    const hits = ray.intersectObjects(groups, true);
    for (let i = 0; i < hits.length; i++) {
      const o = hits[i].object;
      if (!o || !o.isMesh) continue;
      if (o.userData && o.userData.noPick && !(o.userData && o.userData.axisPick)) continue;
      if (o.material && o.material.transparent && o.material.opacity < 0.3) continue;
      return hits[i];
    }
    return null;
  }

  // Sobe a árvore até o grupo do robô (o servo/eixo também tem "ref" próprio,
  // então não dá para parar no primeiro userData.ref).
  function robotRefOf(o) {
    while (o) {
      if (o.userData && o.userData.isRobot && o.userData.ref) return o.userData.ref;
      o = o.parent;
    }
    return null;
  }

  // Um clique sobre o servo/motor de passo devolve o eixo atingido.
  function pickAxisAt(ray, group) {
    const root = group && group.userData && group.userData.axisRoot;
    if (!root || !root.visible) return null;
    const hits = ray.intersectObjects(root.children, true);
    for (let i = 0; i < hits.length; i++) {
      const obj = hits[i].object;
      // fio é Line: o limiar de raio do three.js é 1 e roubaria qualquer clique
      if (!obj || !obj.isMesh) continue;
      let o = obj;
      while (o && o.parent !== root) o = o.parent;
      if (o && o.userData && o.userData.ref) return { ref: o.userData.ref, point: hits[i].point };
    }
    return null;
  }

  // Raio (mm) do ponto clicado em relação ao assento do eixo, no plano da placa.
  function axisRadiusMm(r, axis, point) {
    const arm = axisArmMm(axis);
    const pcb = pcbModel(r);
    if (!pcb || !point) return arm;
    const idx = (r.axes || []).indexOf(axis);
    const seat = axisSeat(pcb, idx, axis);
    const c = boardCoord(pcb, seat.u, seat.v);
    const local = boardLocalOfWorld(r, point.x, point.z);
    const d = Math.hypot(local.x - c.x, local.z - c.z) * 1000;
    // clique no corpo do servo: o sensor vai para a ponta do chifre
    return d < 8 ? clamp(arm, 4, 60) : clamp(d, 4, 60);
  }

  // Converte o clique em um ponto (u,v) da placa do robô. Usa o plano da
  // placa (em cima ou embaixo, conforme a câmera), sem exigir acertar uma
  // malha — assim dá para soltar o sensor em qualquer lugar sobre o robô.
  Viewer.prototype._placeOnBoard = function (ray, ref) {
    const g = this.robotGroups[ref];
    const r = this.world.robots.filter(function (x) { return x.ref === ref; })[0];
    if (!g || !r) return null;
    const pcb = pcbModel(r);
    if (!pcb) return null;
    g.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    const origin = ray.ray.origin.clone().applyMatrix4(inv);
    const dir = ray.ray.direction.clone().transformDirection(inv).normalize();
    const cam = this.camera.position.clone().applyMatrix4(inv);
    const top = cam.y >= BOARD_Y;
    const y = top ? BOARD_Y : BOARD_Y - BOARD_T;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y);
    const pt = new THREE.Vector3();
    if (!new THREE.Ray(origin, dir).intersectPlane(plane, pt)) return null;
    const u = pt.x / pcb.s + pcb.w / 2;
    const v = pt.z / pcb.s + pcb.h / 2;
    // clicou longe da placa? ainda dá para prender na borda mais próxima
    if (u < -8 || v < -8 || u > pcb.w + 8 || v > pcb.h + 8) return null;
    return {
      ref: ref, u: clamp(u, 2, pcb.w - 2), v: clamp(v, 2, pcb.h - 2),
      where: top ? 'top' : 'under'
    };
  };

  Viewer.prototype._click = function (e) {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: nx, y: ny }, this.camera);
    // borracha: apaga paredes/linhas antes de qualquer seleção
    if (this.tool === 'erase') {
      const plane0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const pt0 = new THREE.Vector3();
      if (ray.ray.intersectPlane(plane0, pt0)) {
        const p = { x: clamp(pt0.x, 0.08, ARENA.w - 0.08), z: clamp(pt0.z, 0.08, ARENA.h - 0.08) };
        if (this._eraseAt(p)) setStatus('Item apagado. Clique de novo para remover outros.', 'ok');
        else setStatus('Nada perto o suficiente para apagar.', 'warn');
      }
      return;
    }
    const groups = Object.keys(this.robotGroups).map(function (k) { return this.robotGroups[k]; }, this);
    if (this.tool === 'sensor') {
      const moving = UI.move && UI.move.ref ? UI.move : null;
      let ref = moving ? moving.ref : null;
      if (!ref) {
        const hit = pickRobotHit(ray, groups);
        if (hit) ref = robotRefOf(hit.object);
      }
      if (!ref) ref = UI.selected;
      const r = this.world.robots.filter(function (x) { return x.ref === ref; })[0];
      if (!r || !r.hardware) { setStatus('Esse robô não tem placa do circuito. Use "usar circuito" primeiro.', 'warn'); return; }
      // clique direto no servo/eixo: prende o sensor ali (sem passar pela placa)
      if (!(moving && moving.kind === 'axis')) {
        const hitAxis = pickAxisAt(ray, this.robotGroups[ref]);
        if (hitAxis) {
          const axis = (r.axes || []).filter(function (a) { return a.ref === hitAxis.ref; })[0];
          if (axis) {
            const dist = Math.round(axisRadiusMm(r, axis, hitAxis.point));
            const self2 = this;
            function finishAxis() {
              UI.move = null;
              UI.place = null;
              UI.pendingSensor = null;
              self2.tool = null;
              if (global.ROBOT) global.ROBOT.setTool(null);
              if (UI.view) UI.view.sync();
              selectRobot(ref);
              showDock('board');
              renderBoardDock();
              renderHud();
              touchProject();
            }
            if (moving && moving.kind === 'mount') {
              const m = (r.mounts || []).filter(function (x) { return x.id === moving.id; })[0];
              if (m) {
                m.axisRef = axis.ref;
                m.axisDist = dist;
                m.where = 'top';
                m.u = undefined; m.v = undefined;
                m._placeSig = null; m._place = null;
              }
              finishAxis();
              setStatus((m ? (m.name || m.ref) : 'Sensor') + ' preso ao eixo ' + (axis.name || axis.ref) +
                ' a ' + dist + ' mm. Gire o eixo para ver o sensor acompanhar.', 'ok');
              return;
            }
            if (UI.pendingSensor) {
              const s = UI.pendingSensor;
              const azEl = $('#roboPlaceAz'), tiltEl = $('#roboPlaceTilt');
              r.addMount({
                kind: s.kind, ref: s.ref, name: s.name,
                az: Number(azEl ? azEl.value : 0), tilt: Number(tiltEl ? tiltEl.value : 0),
                where: 'top', axisRef: axis.ref, axisDist: dist, dir: 'front'
              });
              finishAxis();
              setStatus(s.name + ' preso ao eixo ' + (axis.name || axis.ref) + ' a ' + dist +
                ' mm. Gire o eixo para ver o sensor acompanhar.', 'ok');
              return;
            }
            setStatus('Eixo ' + (axis.name || axis.ref) + ': use "mover" em um sensor (ou "prender") e clique aqui para fixá-lo no eixo.', 'warn');
            return;
          }
        }
      }
      const p = this._placeOnBoard(ray, ref);
      if (!p) { setStatus('Clique sobre a placa/robô para escolher a posição.', 'warn'); return; }
      this.tool = null;
      if (global.ROBOT) global.ROBOT.setTool(null);
      if (moving && moving.kind === 'axis') {
        const ax = (r.axes || []).filter(function (a) { return a.ref === moving.axisRef; })[0];
        if (ax) { ax.u = p.u; ax.v = p.v; }
        UI.move = null;
        if (UI.view) UI.view.sync();
        selectRobot(ref);
        showDock('board');
        renderBoardDock();
        setStatus((ax ? (ax.name || ax.ref) : 'Eixo') + ' movido para ' + p.u.toFixed(0) + '×' + p.v.toFixed(0) + ' mm.', 'ok');
        return;
      }
      if (moving && moving.kind === 'mount') {
        const m = (r.mounts || []).filter(function (x) { return x.id === moving.id; })[0];
        UI.move = null;
        if (m) {
          m.u = p.u; m.v = p.v; m.where = p.where;
          m.axisRef = null; m.axisDist = undefined;
          if (m.where === 'under') m.dir = 'down';
        }
        if (UI.view) UI.view.sync();
        selectRobot(ref);
        showDock('board');
        renderBoardDock();
        setStatus((m ? (m.name || m.ref) : 'Sensor') + ' movido para ' + p.u.toFixed(0) + '×' + p.v.toFixed(0) + ' mm. Ajuste a visada se precisar.', 'ok');
        return;
      }
      UI.place = { ref: ref, u: p.u, v: p.v, where: p.where };
      selectRobot(ref);
      showDock('board');
      renderBoardDock();
      setStatus('Ponto escolhido em ' + ref + ' (' + p.u.toFixed(0) + ',' + p.v.toFixed(0) + ' mm). Ajuste o ângulo e fixe o sensor.', 'ok');
      return;
    }
    const hitRobot = pickRobotHit(ray, groups);
    if (hitRobot) {
      const hitRef = robotRefOf(hitRobot.object);
      if (hitRef && global.ROBOT && global.ROBOT.onSelect) global.ROBOT.onSelect(hitRef);
      return;
    }
    if (!this.tool) return;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const pt = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, pt)) {
      const x = clamp(pt.x, 0.1, ARENA.w - 0.1);
      const z = clamp(pt.z, 0.1, ARENA.h - 0.1);
      if (this.tool === 'erase') {
        if (this._eraseAt({ x: x, z: z })) setStatus('Item apagado. Clique de novo para remover outros.', 'ok');
        else setStatus('Nada perto o suficiente para apagar.', 'warn');
        return;
      }
      if (this.tool === 'human') {
        this.world.human.present = true;
        this.world.human.x = x; this.world.human.y = z;
      } else if (this.tool === 'robot') {
        const r = this.world.addRobot({});
        if (global.ROBOT) global.ROBOT.afterAdd(r);
        r.x = x; r.y = z;
      }
      this.tool = null;
      if (global.ROBOT) global.ROBOT.setTool(null);
    }
  };

  Viewer.prototype.syncArena = function () {
    this._drawFloor();
    this.syncEmitters();
    this.wallMeshes.forEach(function (m) {
      m.geometry.dispose(); m.material.dispose();
      if (m.parent) m.parent.remove(m);
    });
    this.wallMeshes = [];
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x2b4a66, roughness: 0.65, metalness: 0.25 });
    this.world.walls.forEach(function (s) {
      const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
      const geo = new THREE.BoxGeometry(len, s.h || 0.16, 0.018);
      const mesh = new THREE.Mesh(geo, wallMat);
      mesh.position.set((s.x1 + s.x2) / 2, (s.h || 0.16) / 2, (s.y1 + s.y2) / 2);
      mesh.rotation.y = -Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
      this.scene.add(mesh);
      this.wallMeshes.push(mesh);
    }, this);
    // remove robôs que não existem mais
    const self = this;
    Object.keys(this.robotGroups).forEach(function (ref) {
      if (!self.world.robots.some(function (r) { return r.ref === ref; })) {
        const g = self.robotGroups[ref];
        self.scene.remove(g);
        delete self.robotGroups[ref];
      }
    });
    this.world.robots.forEach(function (r) { self.ensureRobot(r); });
  };

  Viewer.prototype._drawFloor = function () {
    const cv = this.floorCanvas, ctx = cv.getContext('2d');
    const sc = cv.width / ARENA.w;
    const w = this.world;
    ctx.fillStyle = '#e8e2d3';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.strokeStyle = 'rgba(120,110,92,0.16)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= ARENA.w; x += 0.2) {
      ctx.beginPath(); ctx.moveTo(x * sc, 0); ctx.lineTo(x * sc, cv.height); ctx.stroke();
    }
    for (let y = 0; y <= ARENA.h; y += 0.2) {
      ctx.beginPath(); ctx.moveTo(0, y * sc); ctx.lineTo(cv.width, y * sc); ctx.stroke();
    }
    // borda da sala
    ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, cv.width - 3, cv.height - 3);

    if (w.arena === 'sumo' && w.sumo) {
      const s = w.sumo;
      ctx.beginPath();
      ctx.arc(s.cx * sc, s.cy * sc, s.r * sc, 0, Math.PI * 2);
      ctx.fillStyle = '#f4efe3';
      ctx.fill();
      ctx.lineWidth = 0.07 * sc;
      ctx.strokeStyle = '#141414';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s.cx * sc, s.cy * sc, 0.1 * sc, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(20,20,20,0.25)';
      ctx.lineWidth = 2; ctx.stroke();
      ctx.font = 'bold ' + Math.round(0.06 * sc) + 'px system-ui';
      ctx.fillStyle = 'rgba(20,20,20,0.55)';
      ctx.textAlign = 'center';
      ctx.fillText('DOJO', s.cx * sc, (s.cy - 0.34) * sc);
      ctx.font = Math.round(0.045 * sc) + 'px system-ui';
      ctx.fillText('borda preta = saída', s.cx * sc, (s.cy + 0.42) * sc);
    }
    // linhas / pista
    ctx.lineCap = 'round';
    w.lines.forEach(function (s) {
      ctx.strokeStyle = '#101010';
      ctx.lineWidth = Math.max(3, s.w * sc);
      ctx.beginPath();
      ctx.moveTo(s.x1 * sc, s.y1 * sc);
      ctx.lineTo(s.x2 * sc, s.y2 * sc);
      ctx.stroke();
    });
    if (w.arena === 'manual') {
      ctx.fillStyle = 'rgba(20,20,20,0.55)';
      ctx.textAlign = 'left';
      ctx.font = '600 ' + Math.round(0.045 * sc) + 'px system-ui';
      ctx.fillText('SALA VAZIA — desenhe paredes e caminhos com as ferramentas acima', 0.1 * sc, 0.14 * sc);
    }
    if (w.arena === 'line' || w.arena === 'cross') {
      ctx.fillStyle = 'rgba(20,20,20,0.55)';
      ctx.textAlign = 'left';
      ctx.font = '600 ' + Math.round(0.045 * sc) + 'px system-ui';
      ctx.fillText('PISTA DE LINHA — siga o traço preto', 0.1 * sc, 0.14 * sc);
    }
    // paredes do labirinto (vista de cima)
    if (w.walls.length) {
      ctx.strokeStyle = '#25475f';
      ctx.lineWidth = Math.max(4, 0.02 * sc);
      w.walls.forEach(function (s) {
        ctx.beginPath(); ctx.moveTo(s.x1 * sc, s.y1 * sc); ctx.lineTo(s.x2 * sc, s.y2 * sc); ctx.stroke();
      });
      ctx.fillStyle = 'rgba(20,50,70,0.6)';
      ctx.textAlign = 'right';
      ctx.font = '600 ' + Math.round(0.045 * sc) + 'px system-ui';
      ctx.fillText('LABIRINTO', (ARENA.w - 0.1) * sc, 0.14 * sc);
    }
    // tapetes de cor
    w.colors.forEach(function (c) {
      ctx.fillStyle = c.color;
      ctx.fillRect((c.x - c.w / 2) * sc, (c.y - c.h / 2) * sc, c.w * sc, c.h * sc);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 2;
      ctx.strokeRect((c.x - c.w / 2) * sc, (c.y - c.h / 2) * sc, c.w * sc, c.h * sc);
    });
    if (w.arena === 'colors') {
      ctx.fillStyle = 'rgba(30,30,30,0.6)';
      ctx.font = '600 ' + Math.round(0.045 * sc) + 'px system-ui';
      ctx.textAlign = 'center';
      w.colors.forEach(function (c) {
        const name = ['', 'VERMELHO', 'VERDE', 'AZUL', 'AMARELO'][c.index];
        ctx.fillText(name, c.x * sc, (c.y + 0.02) * sc);
      });
    }
    this.floorTex.needsUpdate = true;
  };

  Viewer.prototype.ensureRobot = function (r) {
    if (this.robotGroups[r.ref]) return this.robotGroups[r.ref];
    const g = new THREE.Group();
    g.userData.ref = r.ref;
    const col = new THREE.Color(r.color || '#22d3ee');
    const bodyMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.55 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x151c24, roughness: 0.8, metalness: 0.2 });
    const boardMat = new THREE.MeshStandardMaterial({ color: 0x0f6b3f, roughness: 0.7, metalness: 0.1 });
    const chipMat = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.5, metalness: 0.3 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0c0f12, roughness: 0.95 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x8b95a3, roughness: 0.35, metalness: 0.8 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.132, 0.026, 0.108), bodyMat);
    chassis.position.y = 0.038;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.005, 0.086), darkMat);
    plate.position.y = 0.053;
    g.add(chassis, plate);
    const hasBoard = !!(r.hardware && r.hardware.layout);
    if (!hasBoard) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.005, 0.05), boardMat);
      board.position.set(-0.012, 0.058, 0.006);
      const chip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.008, 0.014), chipMat);
      chip.position.set(-0.012, 0.064, 0.006);
      g.add(board, chip);
    }
    let batteryMesh = null;
    if (!hasBoard || r.modules.battery || r.hasBattery) {
      batteryMesh = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.02, 0.052), new THREE.MeshStandardMaterial({ color: 0x274b7a, roughness: 0.6 }));
      batteryMesh.position.set(0.044, 0.061, 0.002);
      g.add(batteryMesh);
    }

    const wgeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.024, 18);
    // eixo da roda ao longo de Z (travessa do chassi); gira em torno de Z
    wgeo.rotateX(Math.PI / 2);
    const wl = new THREE.Mesh(wgeo, wheelMat);
    wl.position.set(0.001, 0.023, -TRACK / 2 - 0.001);
    const wr = new THREE.Mesh(wgeo, wheelMat);
    wr.position.set(0.001, 0.023, TRACK / 2 + 0.001);
    const hubGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.026, 10);
    hubGeo.rotateX(Math.PI / 2);
    const hl = new THREE.Mesh(hubGeo, rimMat); hl.position.copy(wl.position);
    const hr = new THREE.Mesh(hubGeo, rimMat); hr.position.copy(wr.position);
    g.add(wl, wr, hl, hr);
    const caster = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), rimMat);
    caster.position.set(0.055, 0.009, 0);
    g.add(caster);

    if (!hasBoard && r.has('ultrasonic')) {
      const eyeMat = new THREE.MeshStandardMaterial({ color: 0xbfc7d1, roughness: 0.4, metalness: 0.7 });
      const e1 = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 12), eyeMat);
      e1.rotation.x = Math.PI / 2; e1.position.set(0.066, 0.05, -0.012);
      const e2 = e1.clone(); e2.position.z = 0.012;
      g.add(e1, e2);
    }
    if (!hasBoard && r.has('line')) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.008, 0.07), darkMat);
      bar.position.set(0.06, 0.012, 0);
      g.add(bar);
      for (let i = -1; i <= 1; i++) {
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff3344, emissive: 0x992233 }));
        led.position.set(0.065, 0.012, i * 0.032);
        g.add(led);
      }
    }
    if (!hasBoard && r.has('ir')) {
      const ir = new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8), new THREE.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.3 }));
      ir.position.set(-0.04, 0.064, 0.028);
      g.add(ir);
    }
    if (!hasBoard && r.has('speaker')) {
      const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.008, 18), new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.9 }));
      spk.position.set(-0.042, 0.062, -0.028);
      g.add(spk);
    }
    let solarMesh = null;
    if (r.has('solar')) {
      solarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.004, 0.07), new THREE.MeshStandardMaterial({ color: 0x14366b, roughness: 0.15, metalness: 0.9 }));
      solarMesh.position.set(-0.005, 0.075, -0.005);
      solarMesh.rotation.x = -0.08;
      g.add(solarMesh);
    }
    const statusLed = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 12, 10), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x000000, emissiveIntensity: 2 }));
    statusLed.position.set(0.0, 0.0575, 0.038);
    g.add(statusLed);

    // sensor acoplado a um motorzinho (colado com cola)
    const att = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.05, 10), rimMat);
    post.position.y = 0.025;
    const module = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.012, 0.02), new THREE.MeshStandardMaterial({ color: 0x2ea3b8, roughness: 0.5 }));
    module.position.set(0.016, 0.056, 0);
    const glue = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), new THREE.MeshStandardMaterial({ color: 0xe7d98a, roughness: 0.9 }));
    glue.position.set(0.005, 0.032, 0);
    att.add(post, module, glue);
    att.position.set(-0.035, 0.06, -0.038);
    att.visible = false;
    g.add(att);

    // fio do chassi até o conjunto colado (tuba com folga)
    const wireGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.045, 0.065, 0.0),
      new THREE.Vector3(-0.05, 0.11, -0.02),
      new THREE.Vector3(-0.035, 0.12, -0.038)
    ]);
    const wire = new THREE.Line(wireGeo, new THREE.LineBasicMaterial({ color: 0xffb020 }));
    wire.visible = false;
    g.add(wire);

    g.userData = {
      ref: r.ref, isRobot: true, wl: wl, wr: wr, hl: hl, hr: hr, led: statusLed, statusLed: statusLed,
      att: att, wire: wire, ledMat: statusLed.material, attModule: module, bodyMat: bodyMat,
      battery: batteryMesh, solar: solarMesh, leds: []
    };
    const label = makeLabel(r.name, r.color);
    label.position.set(0, 0.22, 0);
    g.add(label);
    g.userData.label = label;
    this.scene.add(g);
    this.robotGroups[r.ref] = g;
    g.userData.boardToken = null;
    this.syncBoard(g, r);
    return g;
  };

  /* Placa real do circuito em 3D: substrato, trilhas, componentes e silk. */
  Viewer.prototype.syncBoard = function (g, r) {
    const pcb = pcbModel(r);
    const token = r.hardware
      ? (r.hardware.projectName || 'hw') + ':' + (r.hardware.mcu && r.hardware.mcu.ref) + ':' +
        (r.hardware.layout ? r.hardware.layout.w + 'x' + r.hardware.layout.h : '') + ':' +
        (pcb ? pcb._sig : '')
      : null;
    if (g.userData.boardToken === token) return g.userData.boardGroup;
    if (g.userData.boardGroup) {
      g.remove(g.userData.boardGroup);
      g.userData.boardGroup = null;
    }
    g.userData.leds = [];
    g.userData.boardToken = token;
    if (!pcb) return null;
    const grp = new THREE.Group();
    grp.name = 'placa';
    const s = pcb.s, W = pcb.w * s, H = pcb.h * s;
    // substrato de fibra de vidro
    const tex = boardTexture(r, pcb);
    const green = new THREE.MeshStandardMaterial({ color: 0x0c5c36, roughness: 0.72, metalness: 0.08 });
    const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.12 });
    const mats = [green, green, top, green, green, green];
    const sub = new THREE.Mesh(new THREE.BoxGeometry(W, BOARD_T, H), mats);
    sub.position.set(0, BOARD_Y - BOARD_T / 2, 0);
    sub.userData.pickBoard = true;
    grp.add(sub);
    // grade de 10 mm sobre a placa: referência para prender sensores no ponto certo
    (function () {
      const pts = [];
      const y = BOARD_Y + 0.0008;
      for (let u = 0; u <= pcb.w + 0.01; u += 10) {
        const x = (u - pcb.w / 2) * s;
        pts.push(x, y, -H / 2, x, y, H / 2);
      }
      for (let v = 0; v <= pcb.h + 0.01; v += 10) {
        const z = (v - pcb.h / 2) * s;
        pts.push(-W / 2, y, z, W / 2, y, z);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const grid = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
        color: 0x22d3ee, transparent: true, opacity: 0.22, depthWrite: false
      }));
      grid.raycast = function () {};
      grid.userData.noPick = true;
      grp.add(grid);
    })();
    // furos de montagem
    const holeMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0b, roughness: 0.9 });
    [[2, 2], [pcb.w - 2, 2], [2, pcb.h - 2], [pcb.w - 2, pcb.h - 2]].forEach(function (hv) {
      const c = boardCoord(pcb, hv[0], hv[1]);
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, BOARD_T * 1.2, 10), holeMat);
      hole.position.set(c.x, BOARD_Y - BOARD_T / 2, c.z);
      grp.add(hole);
    });
    // componentes com altura real (mm → m)
    const palette = {
      mcu: 0x14306b, driver: 0x14683f, sensor: 0x1f4f7a, actuator: 0x2b3038,
      power: 0x5c1f1f, passive: 0x9a7b4f, led: 0xb91c1c, connector: 0x2f3a46,
      logic: 0x111318, other: 0x26343f
    };
    pcb.parts.forEach(function (p) {
      // LEDs têm geometria própria (lente, difusor) logo abaixo
      if (ledKindOf(p.type)) return;
      const rotated = (p.rot || 0) % 180 !== 0;
      const pw = (rotated ? p.h : p.w) * s, ph = (rotated ? p.w : p.h) * s;
      const hmm = clamp(p.height || 3, 1.2, 14) * s;
      const col = palette[p.cat] || palette.other;
      const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.62, metalness: 0.28 });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(pw, hmm, ph), mat);
      const c = boardCoord(pcb, p.x, p.y);
      mesh.position.set(c.x, BOARD_Y + hmm / 2, c.z);
      mesh.userData.partRef = p.ref;
      grp.add(mesh);
      // topo escuro dos CIs (cápsula plástica)
      if (p.cat === 'mcu' || p.cat === 'logic' || p.cat === 'driver') {
        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(pw * 0.62, 0.026), hmm * 0.22, Math.min(ph * 0.62, 0.018)),
          new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 0.4, metalness: 0.35 })
        );
        cap.position.set(c.x, BOARD_Y + hmm + hmm * 0.1, c.z);
        grp.add(cap);
      }
    });
    // ------------------- LEDs realmente definidos pela placa -------------------
    const instByRef = {};
    ((r.project && r.project.parts) || []).forEach(function (p) { instByRef[p.ref] = p; });
    pcb.parts.forEach(function (p) {
      const lk = ledKindOf(p.type);
      if (!lk) return;
      const inst = instByRef[p.ref] || {};
      const c = boardCoord(pcb, p.x, p.y);
      const color = ledColorOf(inst.color || (p.type === 'LED_0805' ? 'green' : 'red'));
      const item = { ref: p.ref, type: p.type, kind: lk, pin: null, color: new THREE.Color(color), x: c.x, y: BOARD_Y, z: c.z };
      if (lk === 'led') {
        const smd = /0805|0603|1206/.test(String(p.type).toUpperCase());
        const mat = new THREE.MeshStandardMaterial({
          color: 0x2a0a08, emissive: color, emissiveIntensity: 0.08, roughness: 0.25, metalness: 0.15
        });
        if (smd) {
          const body = new THREE.Mesh(new THREE.BoxGeometry(1.6 * s, 0.5 * s, 0.9 * s), mat);
          body.position.set(c.x, BOARD_Y + 0.35 * s, c.z);
          grp.add(body);
        } else {
          const base = new THREE.Mesh(new THREE.CylinderGeometry(2.5 * s, 2.5 * s, 4.8 * s, 18), mat);
          base.position.set(c.x, BOARD_Y + 3.2 * s, c.z);
          const dome = new THREE.Mesh(new THREE.SphereGeometry(2.5 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat);
          dome.position.set(c.x, BOARD_Y + 5.6 * s, c.z);
          grp.add(base, dome);
        }
        item.mat = mat;
      } else if (lk === 'rgb') {
        // lente clara com três pastilhas R/G/B dentro
        const lensMat = new THREE.MeshStandardMaterial({ color: 0xdfe9f5, transparent: true, opacity: 0.28, roughness: 0.08, metalness: 0.1 });
        const lens = new THREE.Mesh(new THREE.SphereGeometry(2.6 * s, 18, 12), lensMat);
        lens.position.set(c.x, BOARD_Y + 3.2 * s, c.z);
        const dieGeo = new THREE.BoxGeometry(1.3 * s, 0.5 * s, 1.3 * s);
        const mkDie = function (col) {
          return new THREE.MeshStandardMaterial({ color: 0x101010, emissive: col, emissiveIntensity: 0.06, roughness: 0.4 });
        };
        const mr = mkDie(0xff2020), mg = mkDie(0x20ff60), mb = mkDie(0x2050ff);
        [[-1.2, mr], [0, mg], [1.2, mb]].forEach(function (e) {
          const die = new THREE.Mesh(dieGeo, e[1]);
          die.position.set(c.x + e[0] * s, BOARD_Y + 3.0 * s, c.z - 1.0 * s);
          grp.add(die);
        });
        grp.add(lens);
        item.dies = { r: mr, g: mg, b: mb };
        item.mat = lensMat;
      } else {
        // WS2812: pastilha 5050 com lente difusa
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.6 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(5 * s, 1.4 * s, 5 * s), bodyMat);
        body.position.set(c.x, BOARD_Y + 0.7 * s, c.z);
        const mat = new THREE.MeshStandardMaterial({ color: 0xe9eef5, emissive: color, emissiveIntensity: 0.08, roughness: 0.15 });
        const dome = new THREE.Mesh(new THREE.SphereGeometry(1.9 * s, 14, 10), mat);
        dome.position.set(c.x, BOARD_Y + 1.9 * s, c.z);
        grp.add(body, dome);
        item.mat = mat;
      }
      g.userData.leds.push(item);
    });
    // liga cada LED digital ao pino do MCU (quem define é o circuito)
    const acts = (r.hardware && r.hardware.actuators) || [];
    g.userData.leds.forEach(function (L) {
      const a = acts.filter(function (x) { return x.kind === 'led' && x.ref === L.ref; })[0];
      if (a) L.pin = a.pin;
    });
    g.add(grp);
    g.userData.boardGroup = grp;
    g.userData.pcb = pcb;
    return grp;
  };

  function boardTexture(r, pcb) {
    const ppm = 8; // pixels por milímetro
    const cv = document.createElement('canvas');
    cv.width = Math.max(64, Math.round(pcb.w * ppm));
    cv.height = Math.max(64, Math.round(pcb.h * ppm));
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0b5a35';
    ctx.fillRect(0, 0, cv.width, cv.height);
    // variação sutil do soldermask
    const grd = ctx.createLinearGradient(0, 0, cv.width, cv.height);
    grd.addColorStop(0, 'rgba(255,255,255,0.05)');
    grd.addColorStop(1, 'rgba(0,0,0,0.10)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, cv.width, cv.height);
    // trilhas: ratlines do layout viram cobre
    ctx.strokeStyle = 'rgba(196,148,74,0.55)';
    ctx.lineWidth = Math.max(1, ppm * 0.22);
    const byNet = {};
    (pcb.pads || []).forEach(function (pad) {
      if (!pad.net || /GND/i.test(pad.net)) return;
      (byNet[pad.net] = byNet[pad.net] || []).push(pad);
    });
    Object.keys(byNet).forEach(function (net) {
      const list = byNet[net];
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1], b = list[i];
        ctx.beginPath();
        ctx.moveTo(a.x * ppm, a.y * ppm);
        ctx.lineTo(b.x * ppm, b.y * ppm);
        ctx.stroke();
      }
    });
    // pads dourados
    ctx.fillStyle = '#d8b465';
    (pcb.pads || []).forEach(function (pad) {
      const w = Math.max(1.5, (pad.w || 1.6) * ppm * 0.5), h = Math.max(1.5, (pad.h || 1.6) * ppm * 0.5);
      ctx.beginPath();
      if (pad.shape === 'rect') ctx.rect(pad.x * ppm - w / 2, pad.y * ppm - h / 2, w, h);
      else ctx.arc(pad.x * ppm, pad.y * ppm, Math.max(1, w / 2), 0, Math.PI * 2);
      ctx.fill();
    });
    // silk: contornos e nomes
    ctx.strokeStyle = 'rgba(235,245,255,0.85)';
    ctx.fillStyle = 'rgba(235,245,255,0.92)';
    ctx.lineWidth = 1;
    ctx.font = 'bold ' + Math.round(ppm * 1.8) + 'px system-ui';
    pcb.parts.forEach(function (p) {
      const rotated = (p.rot || 0) % 180 !== 0;
      const pw = (rotated ? p.h : p.w) * ppm, ph = (rotated ? p.w : p.h) * ppm;
      ctx.strokeRect(p.x * ppm - pw / 2, p.y * ppm - ph / 2, pw, ph);
      ctx.fillText(p.ref, p.x * ppm - pw / 2 + 2, p.y * ppm - ph / 2 - 2);
    });
    const tex = new THREE.CanvasTexture(cv);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  /* Sensor/atuador preso à placa, com seta de direção e fio até o pad. */
  Viewer.prototype.syncMounts = function (g, r) {
    const pcb = pcbModel(r);
    if (!pcb) {
      if (g.userData.mountRoot) g.userData.mountRoot.visible = false;
      return;
    }
    let root = g.userData.mountRoot;
    if (!root) {
      root = new THREE.Group();
      root.name = 'sensores';
      g.add(root);
      g.userData.mountRoot = root;
    }
    root.visible = true;
    const seen = {};
    const mounted = {};
    r.mounts.forEach(function (m) {
      const key = m.id;
      seen[key] = true;
      mounted[m.ref] = true;
      const under = mountUnder(m);
      let mg = root.userData[key];
      // embaixo/em cima muda a geometria: reconstrói o grupo
      if (mg && mg.userData.under !== under) {
        root.remove(mg);
        delete root.userData[key];
        mg = null;
      }
      if (!mg) {
        mg = buildMountGroup(m);
        mg.userData.id = key;
        mg.userData.under = under;
        root.add(mg);
        root.userData[key] = mg;
      }
      const pose = mountLocalOf(r, m);
      mg.position.set(pose.x, pose.y, pose.z);
      // sensor preso ao eixo gira inteiro junto com o chifre:
      // em pé gira em Y; deitado tomba no plano vertical (Y * X)
      if (pose.onAxis && pose.flat) {
        mg.rotation.order = 'YXZ';
        mg.rotation.set(pose.axisAngle, pose.axisRot || 0, 0);
      } else if (pose.onAxis) {
        mg.rotation.order = 'YXZ';
        mg.rotation.set(0, pose.axisAngle, 0);
      } else {
        mg.rotation.order = 'XYZ';
        mg.rotation.set(0, 0, 0);
      }
      const d = mountDirOf(m);
      const aim = mg.userData.aim;
      if (aim) {
        aim.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(d.x, d.y, d.z).normalize());
        const beam = aim.userData.beam;
        if (beam) {
          const foot = mountFoot(m.kind);
          const overhang = pose.u !== undefined && (pose.u + foot.w / 2 > pcb.w + 1 || pose.u - foot.w / 2 < -1);
          // placa opaca: feixe apontando para dentro dela não aparece
          beam.visible = !(!under && !overhang && d.y < -0.05);
        }
      }
      // fio do pad da placa até o sensor (coordenadas locais do grupo).
      // Sensor preso a um servo/stepper não mostra fio: ele gira junto com o eixo.
      if (mg.userData.wire) {
        const onAxis = !!(pose.onAxis || m.axisRef);
        mg.userData.wire.visible = !onAxis;
        if (!onAxis) {
          const pad = (pcb.pads || []).filter(function (p) { return p.ref === m.ref; })[0] ||
            (pcb.pads || []).filter(function (p) { return p.net && p.net.indexOf(m.ref) >= 0; })[0];
          const from = pad ? { x: pad.x, z: pad.y } : { x: pcb.w / 2, z: pcb.h / 2 };
          const c0 = boardCoord(pcb, from.x, from.z);
          const fy = under ? BOARD_Y - BOARD_T : BOARD_Y;
          const pts = [
            new THREE.Vector3(c0.x - pose.x, fy - pose.y, c0.z - pose.z),
            new THREE.Vector3((c0.x - pose.x) * 0.6, fy - pose.y + (under ? -0.012 : 0.012), (c0.z - pose.z) * 0.6),
            new THREE.Vector3((c0.x - pose.x) * 0.2, fy - pose.y + (under ? -0.003 : 0.003), (c0.z - pose.z) * 0.2),
            new THREE.Vector3(0, 0.001, 0)
          ];
          mg.userData.wire.geometry.dispose();
          mg.userData.wire.geometry = new THREE.BufferGeometry().setFromPoints(pts);
        }
      }
      mg.visible = true;
    });
    Object.keys(root.userData).forEach(function (k) {
      if (k === 'id') return;
      const mg = root.userData[k];
      if (!seen[k]) {
        root.remove(mg);
        delete root.userData[k];
      }
    });
    // o componente que já ganhou módulo 3D não é desenhado duas vezes na placa
    const bg = g.userData.boardGroup;
    if (bg) bg.children.forEach(function (ch) {
      if (ch.userData.partRef) ch.visible = !mounted[ch.userData.partRef];
    });
  };

  /* Constrói o módulo com dimensões reais (mm), em pé na frente da placa ou
     deitado sobre ela. O grupo "shell" é invertido quando fica por baixo. */
  function buildMountGroup(m) {
    const mm = 0.001;
    const foot = mountFoot(m.kind);
    const under = mountUnder(m);
    const grp = new THREE.Group();
    const shell = new THREE.Group();
    if (under) shell.rotation.z = Math.PI;
    grp.add(shell);
    const dark = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7, metalness: 0.2 });
    const pcbBlue = new THREE.MeshStandardMaterial({ color: 0x1b4f8a, roughness: 0.6, metalness: 0.2 });
    const blue = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.5, metalness: 0.3 });
    const metal = new THREE.MeshStandardMaterial({ color: 0xc7d2db, roughness: 0.35, metalness: 0.85 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0d1014, roughness: 0.5, metalness: 0.25 });
    const whiteLens = new THREE.MeshStandardMaterial({ color: 0xf2f6fb, roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.55 });
    const clearLens = new THREE.MeshStandardMaterial({ color: 0xdde8f5, roughness: 0.06, metalness: 0.05, transparent: true, opacity: 0.32 });
    const ceramic = new THREE.MeshStandardMaterial({ color: 0xd8b978, roughness: 0.8 });
    const ledRed = new THREE.MeshStandardMaterial({ color: 0xff3344, emissive: 0x8a1018, emissiveIntensity: 1.2, roughness: 0.35 });

    function add(mesh, x, y, z) {
      mesh.position.set(x || 0, y || 0, z || 0);
      mesh.userData.noPick = true;
      shell.add(mesh);
      return mesh;
    }
    function box(bw, bh, bd, x, y, z, mat) {
      return add(new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat || pcbBlue), x, y, z);
    }
    function cyl(r, h, x, y, z, mat, axis) {
      const geo = new THREE.CylinderGeometry(r, r, h, 16);
      if (axis === 'x') geo.rotateZ(Math.PI / 2);
      else if (axis === 'z') geo.rotateX(Math.PI / 2);
      return add(new THREE.Mesh(geo, mat || metal), x, y, z);
    }
    function sphere(r, x, y, z, mat, half) {
      const geo = half ? new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2) : new THREE.SphereGeometry(r, 16, 12);
      return add(new THREE.Mesh(geo, mat), x, y, z);
    }

    const t = 1.6 * mm;
    const w = foot.w * mm, d = foot.h * mm, bodyH = foot.body * mm;
    let aimX = 0, aimY = bodyH + mm, aimZ = 0;
    const kind = m.kind;
    const upright = foot.upright && !under;

    if (kind === 'rgb') {
      // o LED já existe na placa (ledRoot): aqui só a seta de emissão
      shell.visible = false;
      aimY = 6 * mm;
    } else if (upright) {
      const br = 2.2 * mm;                         // suporte em pé na borda
      box(8 * mm, br, Math.min(w + 4 * mm, 0.036), 0, br / 2, 0);
      box(t, bodyH, w, 0, br + bodyH / 2, 0);
      aimX = t / 2 + 3 * mm;
      aimY = br + bodyH / 2;
      if (kind === 'ultrasonic') {
        const eyeR = 8 * mm, eyeH = 3.6 * mm;
        [-11.5, 11.5].forEach(function (zz) {
          cyl(eyeR, eyeH, t / 2 + eyeH / 2 - mm, br + bodyH / 2, zz * mm, metal, 'x');
          cyl(eyeR * 0.82, 0.4 * mm, t / 2 + eyeH - 0.2 * mm, br + bodyH / 2, zz * mm, black, 'x');
        });
        box(4 * mm, 3 * mm, 4 * mm, -t / 2 - 1 * mm, br + 3 * mm, 0, black); // cristal
        aimX = t / 2 + eyeH + mm;
      } else if (kind === 'pir') {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(10.5 * mm, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), whiteLens);
        dome.rotation.z = -Math.PI / 2;
        add(dome, t / 2, br + bodyH / 2, 0);
        box(4.2 * mm, 4.2 * mm, 4.2 * mm, t / 2 + 1.2 * mm, br + bodyH - 3 * mm, 0, black);
        aimX = t / 2 + 11 * mm;
      } else if (kind === 'ir') {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(3.6 * mm, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), black);
        dome.rotation.z = -Math.PI / 2;
        add(dome, t / 2, br + bodyH / 2, 0);
        aimX = t / 2 + 3 * mm;
      } else {
        // microfone/som: cápsula preta virada para a frente
        cyl(3.4 * mm, 2.4 * mm, t / 2 + 1 * mm, br + bodyH / 2, 0, black, 'x');
        box(3 * mm, 3 * mm, 3 * mm, -2 * mm, br + bodyH - 3 * mm, 7 * mm, metal);
        aimX = t / 2 + 2 * mm;
      }
    } else if (kind === 'line' || kind === 'color') {
      box(w, t, d, 0, t / 2, 0);
      const n = kind === 'line' ? 3 : 4;
      for (let i = 0; i < n; i++) {
        const x = n === 3 ? (i - 1) * 12 * mm : (i - 1.5) * 6.5 * mm;
        sphere(1.5 * mm, x, t + 0.2 * mm, 0, ledRed);
        if (kind === 'line') box(3.2 * mm, 1.2 * mm, 2.2 * mm, x - 2.6 * mm, t + 0.4 * mm, 0, black);
      }
      // face óptica embaixo do módulo
      aimY = under ? -(bodyH + mm) : -0.002;
    } else if (kind === 'ldr') {
      box(w, t, d, 0, t / 2, 0);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.3 * mm, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), ceramic);
      add(dome, 0, t, 0);
      aimY = t + 2.5 * mm;
    } else if (kind === 'speaker') {
      cyl(6 * mm, 9.5 * mm, 0, 4.75 * mm, 0, dark);
      cyl(5.2 * mm, 0.6 * mm, 0, 9.6 * mm, 0, black);
      cyl(1.6 * mm, 0.4 * mm, 0, 9.9 * mm, 0, metal);
      aimY = 11 * mm;
    } else if (kind === 'servo') {
      box(12.2 * mm, 22.5 * mm, 23 * mm, 0, 11.25 * mm, 0, blue);
      box(4 * mm, 2.6 * mm, 16 * mm, 0, 23 * mm, 0, metal);
      cyl(2.4 * mm, 3 * mm, 0, 24.5 * mm, 0, whiteLens);
      aimY = 25 * mm;
    } else if (kind === 'stepper') {
      box(28 * mm, 20 * mm, 28 * mm, 0, 10 * mm, 0, dark);
      cyl(2.6 * mm, 8 * mm, 0, 24 * mm, 0, metal);
      box(9 * mm, 1.6 * mm, 9 * mm, 0, 19.2 * mm, 0, new THREE.MeshStandardMaterial({ color: 0x30465c, roughness: 0.5 }));
      aimY = 25 * mm;
    } else {
      // módulos genéricos (magnetômetro, ambiente, etc.)
      box(w, t, d, 0, t / 2, 0);
      box(w * 0.42, 2.6 * mm, d * 0.5, 0, t + 1.5 * mm, 0, black);
      aimY = t + 3 * mm;
    }

    if (under) aimY = -Math.abs(aimY);
    // ---------- seta de visada, presa ao topo/face do módulo ----------
    const aim = new THREE.Group();
    const color = kind === 'line' || kind === 'color' ? 0xff4d6d :
      kind === 'ultrasonic' ? 0xffd166 : kind === 'pir' ? 0x93c5fd : 0x7dd3fc;
    const arrowMat = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.95, depthTest: false });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0009, 0.0009, 0.011, 8), arrowMat);
    shaft.position.y = 0.0055;
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.0032, 0.009, 12), arrowMat);
    head.position.y = 0.0155;
    shaft.userData.noPick = true; head.userData.noPick = true;
    shaft.renderOrder = 4; head.renderOrder = 4;
    aim.add(shaft, head);
    if (kind === 'ultrasonic' || kind === 'line' || kind === 'color' || kind === 'pir' || kind === 'ir') {
      const len = 0.05;
      const bgeo = new THREE.CylinderGeometry(0.0014, kind === 'ultrasonic' ? 0.028 : 0.02, len, 16, 1, true);
      bgeo.translate(0, len / 2, 0);
      const beam = new THREE.Mesh(bgeo, new THREE.MeshBasicMaterial({
        color: color, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide
      }));
      beam.position.y = 0.02;
      beam.userData.noPick = true;
      beam.renderOrder = 3;
      aim.add(beam);
      aim.userData.beam = beam;
    }
    aim.position.set(aimX, aimY + (under ? -0.0005 : 0.0005), aimZ);
    aim.userData.arrow = aim;
    grp.add(aim);
    const wire = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: 0xffb020 })
    );
    wire.userData.noPick = true;
    grp.add(wire);
    grp.userData = { kind: kind, aim: aim, wire: wire, id: m.id, under: under, bodyRoot: shell };
    return grp;
  }

  /* Eixos de servo/stepper do circuito, com o fio se enroscando na volta.
     O eixo pode ficar em pé (chifre gira no plano da placa) ou deitado
     (chifre gira no plano vertical), com comprimento de chifre ajustável. */
  Viewer.prototype.syncAxes = function (g, r) {
    let root = g.userData.axisRoot;
    const pcb = pcbModel(r);
    if (!r.axes || !r.axes.length) {
      if (root) root.visible = false;
      return;
    }
    if (!root) {
      root = new THREE.Group();
      root.name = 'eixos';
      g.add(root);
      g.userData.axisRoot = root;
    }
    root.visible = true;
    const seen = {};
    r.axes.forEach(function (a, i) {
      seen[a.ref] = true;
      const arm = axisArmMm(a) * 0.001;
      const flat = !!a.flat;
      let ag = root.userData[a.ref];
      if (!ag || ag.userData.flat !== flat) {
        if (ag) { root.remove(ag); delete root.userData[a.ref]; }
        ag = new THREE.Group();
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.012, 0.014, 14), new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.6, metalness: 0.3 }));
        if (flat) { base.rotation.z = Math.PI / 2; base.position.set(0.004, 0.013, 0); }
        else base.position.y = 0.007;
        const spinner = new THREE.Group();
        spinner.position.y = flat ? 0.013 : 0.0165;
        const hornGeo = new THREE.BoxGeometry(1, 0.003, 0.006);
        hornGeo.translate(0.5, 0, 0);
        const horn = new THREE.Mesh(hornGeo, new THREE.MeshStandardMaterial({ color: 0xc7d2db, roughness: 0.4, metalness: 0.8 }));
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.014), new THREE.MeshStandardMaterial({ color: 0x2ea3b8, roughness: 0.5 }));
        spinner.add(horn, tip);
        const wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xffb020 }));
        // alvo invisível generoso: clicar no servo/eixo prende o sensor nele
        const pick = new THREE.Mesh(new THREE.SphereGeometry(0.015, 10, 8),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
        pick.position.set(0, 0.012, 0);
        pick.userData.axisPick = true;
        pick.userData.noPick = true;
        ag.add(base, spinner, wire, pick);
        ag.userData = { horn: horn, tip: tip, spinner: spinner, wire: wire, ref: a.ref, flat: flat, arm: 0 };
        root.add(ag);
        root.userData[a.ref] = ag;
      }
      const pm = pcb ? axisSeat(pcb, i, a) : { u: 60, v: 20 };
      const c = pcb ? boardCoord(pcb, pm.u, pm.v) : { x: 0, z: 0 };
      const rot = (Number(a.rot) || 0) * DEG;
      const ang = (a.angle || 0) * DEG;
      ag.position.set(c.x, BOARD_Y, c.z);
      ag.rotation.y = flat ? rot : 0;
      if (ag.userData.arm !== arm) {
        ag.userData.arm = arm;
        ag.userData.horn.scale.set(arm, 1, 1);
      }
      // chifre em pé: cresce em X e gira em Y; deitado: cresce em Y e gira em X
      const sp = ag.userData.spinner;
      if (flat) {
        ag.userData.horn.rotation.z = Math.PI / 2;
        ag.userData.tip.position.set(0, arm, 0);
        ag.userData.tip.rotation.z = Math.PI / 2;
        sp.rotation.set(ang, 0, 0);
      } else {
        ag.userData.horn.rotation.z = 0;
        ag.userData.tip.position.set(arm, 0.0005, 0);
        ag.userData.tip.rotation.z = 0;
        sp.rotation.set(0, ang, 0);
      }
      const pts = [];
      const turns = (a.angle || 0) / 90;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        const tAng = turns * Math.PI / 2 * t;
        pts.push(new THREE.Vector3(
          Math.cos(tAng) * (0.004 + 0.012 * t) * 0.5,
          0.002 + 0.013 * t,
          Math.sin(tAng) * (0.004 + 0.012 * t) * 0.5
        ));
      }
      ag.userData.wire.geometry.dispose();
      ag.userData.wire.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    });
    Object.keys(root.userData).forEach(function (k) {
      if (!seen[k]) { root.remove(root.userData[k]); delete root.userData[k]; }
    });
  };

  function makeLabel(text, color) {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = 'rgba(6,14,22,0.78)';
    ctx.beginPath();
    const rr = 14;
    ctx.roundRect ? ctx.roundRect(4, 8, 248, 46, rr) : ctx.rect(4, 8, 248, 46);
    ctx.fill();
    ctx.strokeStyle = color || '#22d3ee';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#e8f6ff';
    ctx.font = 'bold 26px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(text).slice(0, 18), 128, 32);
    const tex = new THREE.CanvasTexture(cv);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(0.19, 0.0475, 1);
    return sp;
  }

  /* Estado de cada LED que a placa define (não existe um LED só). */
  Viewer.prototype.syncLeds = function (g, r) {
    const leds = g.userData.leds || [];
    if (!leds.length) return;
    const rgbOn = (r.led.r || 0) + (r.led.g || 0) + (r.led.b || 0) > 0;
    const rgbCol = new THREE.Color((r.led.r || 0) / 255, (r.led.g || 0) / 255, (r.led.b || 0) / 255);
    const off = new THREE.Color(0x050505);
    leds.forEach(function (L) {
      if (L.kind === 'rgb') {
        if (L.dies) {
          const ch = [r.led.r || 0, r.led.g || 0, r.led.b || 0];
          [L.dies.r, L.dies.g, L.dies.b].forEach(function (mat, i) {
            const k = ch[i] / 255;
            mat.emissiveIntensity = 0.05 + k * 2.4;
            mat.color.setRGB(0.05 + k * 0.75, 0.05 + k * 0.75, 0.05 + k * 0.75);
          });
          if (L.mat) {
            L.mat.emissive.copy(rgbOn ? rgbCol : off);
            L.mat.emissiveIntensity = rgbOn ? 0.6 : 0.02;
          }
        } else if (L.mat) {
          L.mat.emissive.copy(rgbOn ? rgbCol : off);
          L.mat.emissiveIntensity = rgbOn ? 1.6 : 0.02;
        }
        return;
      }
      let on = false;
      if (L.kind === 'ws2812') on = rgbOn;
      else if (L.pin) {
        const pid = r.pinId ? r.pinId(L.pin) : String(L.pin);
        on = Number((r.outputs || {})[pid] || 0) > 0;
        const role = r.pinMap ? r.pinMap : null;
        if (!on && role) {
          const key = Object.keys(role).filter(function (k) { return r.pinId(role[k]) === pid; })[0];
          if (key && /^RGB_/.test(key)) on = (r.led[(key === 'RGB_R' ? 'r' : key === 'RGB_G' ? 'g' : 'b')] || 0) > 0;
        }
      }
      if (!L.mat) return;
      L.mat.emissive.copy(on ? L.color : off);
      L.mat.emissiveIntensity = on ? 1.8 : 0.04;
    });
  };

  Viewer.prototype.sync = function () {
    const self = this;
    this.world.robots.forEach(function (r) {
      const g = self.ensureRobot(r);
      g.position.set(r.x, 0, r.y);
      g.rotation.y = -r.heading;
      // roda para frente quando o PWM é positivo (topo da roda avança em +X)
      g.userData.wl.rotation.z = -r.wheelL;
      g.userData.wr.rotation.z = -r.wheelR;
      g.userData.hl.rotation.z = -r.wheelL;
      g.userData.hr.rotation.z = -r.wheelR;
      if (g.userData.bodyMat) g.userData.bodyMat.color.set(r.color || '#22d3ee');
      self.syncBoard(g, r);
      self.syncMounts(g, r);
      self.syncAxes(g, r);
      self.syncLeds(g, r);
      // peças soltas do chassi somem quando a placa real já representa tudo
      const hasBoardGroup = !!g.userData.boardGroup;
      if (g.userData.statusLed) g.userData.statusLed.visible = !hasBoardGroup;
      if (g.userData.battery) g.userData.battery.visible = !hasBoardGroup;
      if (g.userData.solar) g.userData.solar.visible = !hasBoardGroup;
      if (!hasBoardGroup) {
        const lc = r.led;
        g.userData.ledMat.emissive.setRGB(lc.r / 255, lc.g / 255, lc.b / 255);
        g.userData.ledMat.color.setRGB(0.08 + lc.r / 300, 0.08 + lc.g / 300, 0.08 + lc.b / 300);
      }
      const att = g.userData.att;
      att.visible = !!r.attachment.motorized;
      g.userData.wire.visible = !!r.attachment.motorized;
      if (r.attachment.motorized) {
        att.rotation.y = r.attachment.angle * DEG;
        // fio torcido: pontos em espiral conforme o ângulo
        const pts = [];
        const turns = r.attachment.angle / 90;
        for (let i = 0; i <= 10; i++) {
          const t = i / 10;
          const ang = turns * Math.PI / 2 * t;
          const rad = 0.012 + t * 0.008;
          pts.push(new THREE.Vector3(-0.045 + 0.012 * Math.sin(ang) * rad * 40, 0.065 + t * 0.055, -0.02 + 0.018 * Math.cos(ang)));
        }
        g.userData.wire.geometry.dispose();
        g.userData.wire.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      }
      if (g.userData.label && g.userData.label.userData.text !== r.name) {
        g.remove(g.userData.label);
        const lb = makeLabel(r.name, r.color);
        lb.position.set(0, 0.22, 0);
        g.add(lb);
        g.userData.label = lb;
      }
    });
    const h = this.world.human;
    this.humanGroup.visible = !!h.present;
    this.humanGroup.position.set(h.x, 0, h.y);
    this.humanGroup.rotation.y = -h.angle;
    // feixe IR
    if (this.world.ir && this.world.time - this.world.ir.t < 0.22) {
      if (!this.irLine) {
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
        this.irLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xff4d6d, transparent: true, opacity: 0.85 }));
        this.scene.add(this.irLine);
      }
      const target = this.world.robots[0];
      if (target) {
        const pos = this.irLine.geometry.attributes.position;
        pos.setXYZ(0, target.x, 1.5, target.y + 0.5);
        pos.setXYZ(1, target.x, 0.1, target.y);
        pos.needsUpdate = true;
      }
      this.irLine.visible = true;
    } else if (this.irLine) this.irLine.visible = false;
    this.updateCamera();
  };

  Viewer.prototype.updateCamera = function () {
    const o = this.orbit;
    if (this.focusRef) {
      const r = this.world.robots.filter(function (x) { return x.ref === this.focusRef; }, this)[0];
      if (r) {
        this.target.x += (r.x - this.target.x) * 0.35;
        this.target.z += (r.y - this.target.z) * 0.35;
      } else this.focusRef = null;
    } else {
      this.target.x += (ARENA.w / 2 - this.target.x) * 0.2;
      this.target.z += (ARENA.h / 2 - this.target.z) * 0.2;
    }
    const cx = this.target.x + Math.cos(o.theta) * Math.cos(o.phi) * o.dist;
    const cy = this.target.y + Math.sin(o.phi) * o.dist;
    const cz = this.target.z + Math.sin(o.theta) * Math.cos(o.phi) * o.dist;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(this.target.x, this.target.y, this.target.z);
    // com a câmera por baixo da mesa, esconde o piso para enxergar o chassi
    const above = cy > 0.002;
    if (this.floorMesh) this.floorMesh.visible = above;
    if (this.frameMesh) this.frameMesh.visible = above;
    if (this.gridMesh) this.gridMesh.visible = above;
    // de perto o rótulo do robô atrapalha a visão da placa
    const showLabels = o.dist > 0.95;
    Object.keys(this.robotGroups).forEach(function (ref) {
      const lb = this.robotGroups[ref].userData.label;
      if (lb) lb.visible = showLabels;
    }, this);
  };

  Viewer.prototype.setPreset = function (name, ref) {
    if (name === 'under') { this.focusRef = ref || null; this.orbit.phi = -0.72; this.orbit.dist = ref ? 0.42 : 2.7; }
    else if (name === 'top') { this.focusRef = ref || null; this.orbit.phi = 1.32; this.orbit.dist = ref ? 0.42 : 2.7; }
    else if (name === 'focus') { this.focusRef = ref || null; this.orbit.phi = 0.55; this.orbit.dist = 0.42; }
    else { this.focusRef = null; this.resetCamera(); return; }
    if (ref) { this.target.x = 0; this.target.z = 0; }
    this.updateCamera();
  };

  Viewer.prototype.resetCamera = function () {
    this.focusRef = null;
    this.orbit = { theta: -Math.PI / 2, phi: 0.98, dist: 2.9 };
    this.target.x = ARENA.w / 2; this.target.z = ARENA.h / 2; this.target.y = 0.05;
    this.updateCamera();
  };

  Viewer.prototype.resize = function () {
    const rect = this.canvas.getBoundingClientRect ? this.canvas.getBoundingClientRect() : { width: 800, height: 500 };
    const w = Math.max(200, rect.width || 800), h = Math.max(160, rect.height || 500);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  Viewer.prototype.render = function () {
    this.renderer.render(this.scene, this.camera);
  };

  /* ================================================================== */
  /*  INTERFACE                                                          */
  /* ================================================================== */
  const UI = {
    mounted: false, world: null, view: null, selected: null, raf: 0,
    last: 0, dock: 'scope', running: false, hold: false, lastHud: 0,
    openWeb: {}, tools: null, scopeRobot: null, scopeChannel: 'lineC', scopeChannels: null,
    place: null, lastSerial: ''
  };

  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function ensureWorld() {
    if (UI.world) return UI.world;
    UI.world = new World({ arena: 'line' });
    let r = null;
    // Projeto vazio ou apenas um demo (sem driver de motor): quem entra no modo
    // Robô pela primeira vez recebe o projeto completo ESP32 de fábrica.
    const S = circuitState();
    const parts = S && S.project && S.project.parts ? S.project.parts.length : 0;
    let drive = 0;
    if (parts && global.HW) {
      try { drive = global.HW.fromProject(S.project).channels.length; } catch (e) { drive = 0; }
    }
    if (!parts || (parts < 8 && !drive)) ensureStarterCircuit(true);
    try {
      const made = createRobotFromCircuit(UI.world, {
        ref: 'R1', name: 'Seguidor', color: '#22d3ee', chassis: '2wd', requireDrive: true
      });
      if (made.ok) r = made.robot;
    } catch (e) { r = null; }
    if (!r) {
      r = UI.world.addRobot({ ref: 'R1', name: 'Seguidor', color: '#22d3ee', code: defaultCode() });
      r.modules.color = true;
    }
    UI.selected = r.ref;
    UI.scopeRobot = r.ref;
    return UI.world;
  }

  function selectedRobot() {
    const w = ensureWorld();
    return w.robots.filter(function (r) { return r.ref === UI.selected; })[0] || w.robots[0] || null;
  }

  /* ---------- circuito → robô ---------- */
  function circuitState() {
    const CL = global.CircuitoLab;
    return CL && CL.state ? CL.state : null;
  }

  function cloudCircuits() {
    try {
      const c = global.Cloud;
      if (c && typeof c.list === 'function') return c.list() || [];
    } catch (e) {}
    return [];
  }

  // Circuito completo para quem começa do zero: ESP32, driver TB6612, dois
  // motores TT, bateria 3S com buck, ultrassônico, array de linha, PIR, LDR,
  // Hall, BME280, TCS3200, WS2812B, buzzer, servo no eixo da cabeça e motor
  // de passo NEMA17 com A4988. Todas as ligações são reais.
  // No modo simplificado o robô continua vindo completo, mas na placa
  // ESP32-S3. O DevKit V1 de 30 pinos já usa todos os GPIOs neste circuito
  // inicial, e não sobraria pino para colocar sensores, servos e motores
  // extras direto na aba Placa 3D. O S3 roda o mesmo firmware Wi-Fi e mantém
  // 10 GPIOs livres. As trocas abaixo levam cada sinal para um pino que sai
  // de verdade nos conectores do DevKitC-1 (fora da flash e da PSRAM octal):
  // I2C vai para IO8/IO9, que é o padrão do S3 no Arduino.
  const STARTER_S3_PINS = {
    IO21: 'IO8', IO22: 'IO9', IO23: 'IO48', IO25: 'IO38', IO26: 'IO39',
    IO27: 'IO40', IO32: 'IO7', IO33: 'IO47', IO34: 'IO41', IO35: 'IO42',
    IO19: 'IO6', VP: 'IO1', VN: 'IO10', VIN: '5V'
  };
  function simplifyToS3(src) {
    return src
      .replace('place U1 ESP32_DEVKIT_V1 at 15,40', 'place U1 ESP32_S3_DEVKITC at 15,40')
      .replace(/\bU1\.([A-Z0-9]+)\b/g, function (all, pin) {
        return STARTER_S3_PINS[pin] ? 'U1.' + STARTER_S3_PINS[pin] : all;
      });
  }
  function starterCircuitSource(opts) {
    let src = [
      'project "Robo ESP32 completo" 200x140',
      'rules clearance=0.25 trace=0.4 via=0.6 edge=1',
      'place M1 DC_MOTOR_TT at 90,10',
      'place M2 DC_MOTOR_TT at 90,34',
      'place U1 ESP32_DEVKIT_V1 at 15,40',
      'place DRV TB6612FNG_MODULE at 135,26',
      'place BAT1 BATTERY_3S_18650 at 45,108',
      'place BUCK MP1584_MODULE at 170,108',
      'place S1 HC_SR04 at 105,62',
      'place S2 TCRT5000_ARRAY3 at 55,62',
      'place S3 PIR_HC_SR501 at 172,60',
      'place S4 LDR_GL5528 at 95,90',
      'place R1 R0805 at 87,90 value 10k',
      'place S5 A3144_HALL at 104,90',
      'place S6 BME280_MODULE at 118,90',
      'place S7 TCS3200 at 165,10',
      'place S8 IR_VS1838 at 62,30',
      'place D1 WS2812B_5050 at 95,106',
      'place BZ1 BUZZER_12MM at 108,108',
      'place SV1 SERVO_SG90 at 30,64',
      'place DRV2 A4988_MODULE at 126,106',
      'place N1 NEMA17 at 150,96',
      'net VBAT BAT1.+ BUCK.IN+ DRV.VM DRV2.VMOT',
      'net GND BAT1.- BUCK.IN- BUCK.OUT- U1.GND DRV.GND S1.GND S2.GND S3.GND S4.2 S5.GND S6.GND S7.GND S7.S0 S7.S1 S7.S2 S8.GND D1.GND BZ1.- SV1.GND DRV2.GND DRV2.EN',
      'net 5V BUCK.OUT+ U1.VIN S1.VCC S3.VCC SV1.VCC',
      'net 3V3 U1.3V3 DRV.VCC DRV.STBY S2.VCC S5.VCC S6.VCC S7.VCC S7.S3 S8.VCC D1.VDD R1.1 DRV2.VDD DRV2.RST DRV2.SLP',
      'net SDA U1.IO21 S6.SDA',
      'net SCL U1.IO22 S6.SCL',
      'net PWMA U1.IO25 DRV.PWMA',
      'net AIN1 U1.IO26 DRV.AIN1',
      'net AIN2 U1.IO27 DRV.AIN2',
      'net PWMB U1.IO16 DRV.PWMB',
      'net BIN1 U1.IO17 DRV.BIN1',
      'net BIN2 U1.IO18 DRV.BIN2',
      'net MA1 DRV.AO1 M1.+',
      'net MA2 DRV.AO2 M1.-',
      'net MB1 DRV.BO1 M2.+',
      'net MB2 DRV.BO2 M2.-',
      'net TRIG U1.IO12 S1.TRIG',
      'net ECHO U1.IO13 S1.ECHO',
      'net LINE_L U1.IO34 S2.L',
      'net LINE_C U1.IO35 S2.C',
      'net LINE_R U1.VP S2.R',
      'net LUZ U1.IO33 S4.1 R1.2',
      'net PIR U1.IO15 S3.OUT',
      'net HALL U1.IO23 S5.OUT',
      'net COR U1.IO4 S7.OUT',
      'net IR U1.VN S8.OUT',
      'net RGB U1.IO2 D1.DIN',
      'net SOM U1.IO5 BZ1.+',
      'net SERVO U1.IO14 SV1.PWM',
      'net ST_STEP U1.IO19 DRV2.STEP',
      'net ST_DIR U1.IO32 DRV2.DIR',
      'net N1A DRV2.1A N1.1A',
      'net N1B DRV2.1B N1.1B',
      'net N2A DRV2.2A N1.2A',
      'net N2B DRV2.2B N1.2B',
      'env temperature=24 humidity=55 lux=380'
    ].join('\n');
    if (opts && opts.simplified) src = simplifyToS3(src);
    return src;
  }

  // Cria (uma única vez) o circuito inicial quando a pessoa ainda não tem nada.
  function ensureStarterCircuit(force) {
    const S = circuitState();
    if (!force && S && S.project) return S.source;
    const CL = global.CircuitoLab;
    if (!CL || !CL.applySource || !global.DSL || !global.HW) return null;
    const src = starterCircuitSource();
    let nodes = {};
    try {
      const proj = global.DSL.parse(src);
      const hw = global.HW.fromProject(proj, { chassis: '2wd' });
      if (hw && hw.mcu) nodes[hw.mcu.ref] = global.HW.program(hw);
    } catch (e) { nodes = {}; }
    try { CL.applySource(src, { restart: true, keepView: true, nodes: nodes }); }
    catch (e) { return null; }
    return src;
  }

  function circuitChoices() {
    const S = circuitState();
    const out = [];
    let usable = false;
    if (S && S.project) {
      out.push({
        id: '__current', current: true,
        name: (S.project.name || 'Circuito atual') + ' (aberto)',
        source: S.source
      });
      const parts = S.project.parts ? S.project.parts.length : 0;
      let drive = 0;
      if (global.HW) { try { drive = global.HW.fromProject(S.project).channels.length; } catch (e) { drive = 0; } }
      usable = parts >= 8 && drive > 0;
    }
    cloudCircuits().forEach(function (p) {
      out.push({ id: p.id, name: p.name, source: p.source, nodes: p.nodes, cloud: true });
    });
    // Sem circuito de robô aproveitável: oferece o projeto completo ESP32.
    if (!usable && !cloudCircuits().length) {
      out.push({
        id: '__starter', starter: true,
        name: 'Novo projeto completo — ESP32 + 2 motores + sensores + eixos',
        source: starterCircuitSource()
      });
    }
    return out;
  }

  function projectForChoice(choice) {
    const S = circuitState();
    if (!choice || choice.current) {
      if (!S || !S.project) return { error: 'Nenhum circuito aberto na aba Circuito.' };
      return { project: S.project, sim: S.sim, nodes: S.nodes || {}, source: S.source, current: true };
    }
    if (!global.DSL) return { error: 'DSL indisponível.' };
    let project;
    try { project = global.DSL.parse(choice.source); }
    catch (e) { return { error: 'Circuito inválido: ' + e.message }; }
    return { project: project, sim: null, nodes: choice.nodes || {}, source: choice.source, current: false };
  }

  function hardwareForChoice(choice, chassis, mcuRef) {
    if (!global.HW) return { error: 'Módulo de hardware indisponível.' };
    const ctx = projectForChoice(choice);
    if (ctx.error) return ctx;
    const hw = global.HW.fromProject(ctx.project, { chassis: chassis || '2wd', mcuRef: mcuRef && mcuRef !== 'auto' ? mcuRef : null });
    if (!hw.mcu && hw.mode !== 'analog') return { error: hw.errors[0] || 'Circuito sem microcontrolador.', hw: hw, ctx: ctx, mcus: projectMcus(ctx) };
    return { hw: hw, ctx: ctx, mcus: projectMcus(ctx) };
  }

  function projectMcus(ctx) {
    if (!ctx || !ctx.project) return [];
    return (ctx.project.parts || []).filter(function (p) {
      return p.part && p.part.model && p.part.model.kind === 'mcu';
    }).map(function (p) {
      return { ref: p.ref, type: p.type, name: p.part.name };
    });
  }

  /* ---------- formas de controle do robô ---------- */
  const CONTROL_MODES = [
    { id: 'wifi', label: 'Wi-Fi — página web no próprio robô' },
    { id: 'ir', label: 'Controle IR — receptor VS1838B' },
    { id: 'board', label: 'Placa de controle — botões/painel' },
    { id: 'none', label: 'Só autônomo — sem controle remoto' }
  ];
  const REMOTE_BOARDS = ['ARDUINO_NANO', 'ARDUINO_UNO_R3', 'ESP32_DEVKIT_V1', 'ESP8266_NODEMCU', 'RPI_PICO'];

  function hwMotorized(hw) {
    return !!hw && !!((hw.channels && hw.channels.length) || (hw.motors && hw.motors.length));
  }

  function availableControlModes(hw) {
    return CONTROL_MODES.filter(function (m) {
      if (m.id === 'wifi') return !!(hw && hw.network);
      if (m.id === 'ir') return !!(hw && hw.modules && hw.modules.ir);
      if (m.id === 'board') return hwMotorized(hw);
      return true;
    }).map(function (m) { return m.id; });
  }

  function defaultControlMode(hw) {
    if (hw && hw.network) return 'wifi';
    if (hw && hw.modules && hw.modules.ir) return 'ir';
    if (hwMotorized(hw)) return 'board';
    return 'none';
  }

  function remoteBoardOptions(sel) {
    if (!global.CATALOG) return '';
    const list = REMOTE_BOARDS.map(function (id) { return global.CATALOG.get(id); }).filter(Boolean);
    if (!list.length) return '<option value="">botoeira direta (sem placa)</option>';
    return '<option value="">botoeira direta (sem placa)</option>' + list.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
  }

  function controlLinkLabel(r) {
    if (!r) return '';
    const mode = controlModeOf(r);
    if (mode === 'wifi') return 'controle pela página web (Wi-Fi)';
    if (mode === 'ir') return 'controle remoto IR (NEC 38 kHz)';
    if (mode === 'none') return 'sem controle remoto';
    const rem = r.remote;
    return rem && rem.name ? 'controle remoto: ' + rem.name : 'placa de controle / botoeira do circuito';
  }

  // Grava no projeto o MESMO programa que o robô usa. Assim a aba Firmware,
  // o circuito criado e o robô exibem exatamente o mesmo código — nada de um
  // sketch genérico só no robô.
  function adoptProjectCode(ctx, hw, code) {
    if (!ctx || !ctx.current || !hw || !hw.mcu || typeof code !== 'string' || !code.trim()) return;
    const nodes = ctx.nodes;
    if (!nodes) return;
    if (nodes[hw.mcu.ref] === code) return;
    nodes[hw.mcu.ref] = code;
    try {
      const fw = $('#codeEditor');
      const CL = global.CircuitoLab;
      if (fw && CL && CL.state && CL.state.editRef === hw.mcu.ref && document.activeElement !== fw) fw.value = code;
      if (typeof UI.syncNodes === 'function') UI.syncNodes();
      if (CL && typeof CL.persist === 'function') CL.persist();
    } catch (e) {}
  }

  function codeForHardware(hw, ctx) {
    if (!hw || !hw.mcu) return '';
    const nodes = (ctx && ctx.nodes) || {};
    const code = nodes[hw.mcu.ref];
    if (typeof code === 'string' && code.trim()) {
      // código que já conversa com os pinos reais do circuito é preservado
      const pins = ['ENA', 'IN1', 'IN2', 'ENB', 'IN3', 'IN4', 'LINE_C', 'TRIG', 'LDR'].map(function (k) { return hw.pinMap[k]; }).filter(Boolean);
      const mentionsPin = pins.some(function (p) { return new RegExp('(^|[^A-Za-z0-9_])' + String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_]|$)').test(code); });
      const robotCode = /analogWrite\s*\(|digitalWrite\s*\(|NewPing|AccelStepper|WebServer|WiFi\.|pulseIn\s*\(/.test(code);
      if (mentionsPin || robotCode) return code;
      // template padrão (blink) ou helpers antigos: gera o firmware real do circuito
      if (hw.channels && hw.channels.length && global.HW) return global.HW.program(hw);
      return code;
    }
    return global.HW ? global.HW.program(hw) : defaultCode();
  }

  function createRobotFromCircuit(world, opts) {
    opts = opts || {};
    const made = hardwareForChoice(opts.choice, opts.chassis, opts.mcuRef);
    if (made.error) return { ok: false, error: made.error, hw: made.hw };
    const hw = made.hw, ctx = made.ctx;
    if (opts.requireDrive && !hw.ok) {
      return { ok: false, error: 'Circuito sem dois canais de motor ligados ao MCU.', hw: hw, ctx: ctx };
    }
    let code = opts.code !== undefined ? opts.code
      : (opts.preferGenerated && global.HW && hw.mcu ? global.HW.program(hw) : codeForHardware(hw, ctx));
    // Bibliotecas + dicas entram no código gerado. Se o programa veio pronto do
    // projeto (código do usuário), ele é preservado exatamente como está: o
    // assistente de "adicionar componente" é quem complementa esse código.
    if (opts.preferGenerated && global.HW && typeof global.HW.ensureLibraries === 'function' && hw.mcu) {
      try { code = global.HW.ensureLibraries(code, hw); } catch (e) { /* mantém o código */ }
    }
    const r = world.addRobot({
      ref: opts.ref, name: opts.name, color: opts.color,
      hardware: hw, project: ctx.project, sim: ctx.current ? ctx.sim : null,
      mcuRef: hw.mcu ? hw.mcu.ref : null, chassis: opts.chassis, code: code,
      battery: hw.modules.battery
    });
    r.circuitSource = ctx.source || null;
    r.hardware.projectName = ctx.project.name || '';
    r.hardware.current = !!ctx.current;
    r.controlMode = opts.controlMode || defaultControlMode(hw);
    r.remote = opts.remote || null;
    adoptProjectCode(ctx, hw, code);
    return { ok: true, robot: r, hw: hw, ctx: ctx, warnings: hw.warnings.slice() };
  }

  function applyCircuitToRobot(r, choice, opts) {
    opts = opts || {};
    const made = hardwareForChoice(choice, (opts.chassis || r.chassis), opts.mcuRef || r.mcuRef);
    if (made.error) return made;
    const hw = made.hw, ctx = made.ctx;
    r.project = ctx.project;
    r.sim = ctx.current ? ctx.sim : null;
    if (hw.mcu) { r.mcuRef = hw.mcu.ref; r.mcuType = hw.mcu.type; }
    else { r.mcuRef = null; r.mcuType = null; }
    r.chassis = opts.chassis || hw.chassis || r.chassis;
    // preserva o posicionamento que o usuário já ajustou nos sensores antigos
    const prevMounts = {};
    (r.mounts || []).forEach(function (m) { prevMounts[m.id] = m; });
    r.applyHardware(hw);
    (r.mounts || []).forEach(function (m) {
      const p = prevMounts[m.id];
      if (!p) return;
      m.u = p.u; m.v = p.v; m.az = p.az; m.tilt = p.tilt;
      m.where = p.where; m.dir = p.dir; m.axisRef = p.axisRef;
      m.angle = p.angle; m.motorized = p.motorized;
    });
    r.code = opts.preferGenerated && global.HW && hw.mcu ? global.HW.program(hw)
      : (opts.keepCode && r.code ? r.code : codeForHardware(hw, ctx));
    // componente novo no circuito: biblioteca + dicas entram no código atual
    if (global.HW && typeof global.HW.ensureLibraries === 'function' && hw.mcu) {
      try { r.code = global.HW.ensureLibraries(r.code, hw); } catch (e) { /* mantém o código */ }
    }
    r.rt = null;
    r.compile = null;
    r.hardware.projectName = ctx.project.name || '';
    r.hardware.current = !!ctx.current;
    r.circuitSource = ctx.source || null;
    r.controlMode = opts.controlMode || defaultControlMode(hw);
    if (opts.remote !== undefined) r.remote = opts.remote;
    else if (r.controlMode !== 'board') r.remote = null;
    if (!opts.keepCode) adoptProjectCode(ctx, hw, r.code);
    // O circuito mudou: revalida as ligações da tela de controle.
    if (r.controlScreen) { ensureControlScreen(r); }
    const ed = $('#roboCode');
    if (ed) ed.value = codeForRobot(r);
    return { ok: true, hw: hw, ctx: ctx };
  }

  /* ---------- assistente de criação ---------- */
  let wizardState = null;

  function nextRobotRef(w) {
    for (let i = 1; i <= 8; i++) {
      if (!w.robots.some(function (r) { return r.ref === 'R' + i; })) return 'R' + i;
    }
    return 'R' + (w.robots.length + 1);
  }

  function destroyWizard() {
    const el = document.getElementById('roboWizard');
    if (el) el.parentNode.removeChild(el);
    wizardState = null;
  }

  function openRobotWizard(mode, robot) {
    destroyWizard();
    const choices = circuitChoices();
    if (!choices.length) {
      setStatus('Abra ou crie um circuito na aba Circuito antes de montar o robô.', 'warn');
      return;
    }
    const w = ensureWorld();
    const n = w.robots.length + 1;
    const colors = ['#22d3ee', '#f472b6', '#fbbf24', '#4ade80', '#a78bfa', '#fb923c', '#38bdf8', '#f87171'];
    wizardState = {
      mode: mode === 'replace' ? 'replace' : 'create',
      robot: robot || null, choices: choices,
      ref: robot ? robot.ref : nextRobotRef(w),
      color: robot ? robot.color : colors[(n - 1) % colors.length]
    };
    const el = document.createElement('div');
    el.className = 'robo-wizard';
    el.id = 'roboWizard';
    el.innerHTML = [
      '<div class="rw-card">',
      '  <div class="rw-head"><b>' + (wizardState.mode === 'replace' ? 'Trocar circuito de ' + esc(wizardState.ref) : 'Novo robô a partir do circuito') + '</b><button class="rw-x" id="rwClose" title="Fechar">×</button></div>',
      wizardState.mode === 'replace' ? '' : '<label class="rw-field"><span>Nome</span><input class="input" id="rwName" value="' + esc(robot ? robot.name : ('Robô ' + n)) + '" spellcheck="false"></label>',
      '  <label class="rw-field"><span>Chassi</span><select class="input select" id="rwChassis">' +
        '<option value="2wd"' + ((robot ? robot.chassis : '2wd') === '4wd' ? '' : ' selected') + '>2 rodas (diferencial)</option>' +
        '<option value="4wd"' + ((robot ? robot.chassis : '2wd') === '4wd' ? ' selected' : '') + '>4 rodas</option></select></label>',
      '  <label class="rw-field"><span>Circuito</span><select class="input select" id="rwCircuit">' +
        choices.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('') +
        '</select></label>',
      '  <label class="rw-field"><span>Placa do robô</span><select class="input select" id="rwBoard">' +
        '<option value="auto">automática — o MCU com mais ligações</option></select></label>',
      '  <label class="rw-field"><span>Programa do robô</span><select class="input select" id="rwProgram">' +
        '<option value="mcu">Código já gravado no microcontrolador</option>' +
        '<option value="gen">Gerar seguidor/desvio a partir do circuito</option>' +
        '</select></label>',
      '  <label class="rw-field"><span>Como controlar</span><select class="input select" id="rwControl"></select></label>',
      '  <label class="rw-field" id="rwRemoteField" hidden><span>Placa do controle remoto</span><select class="input select" id="rwRemote">' +
        remoteBoardOptions('') + '</select></label>',
      '  <div class="rw-summary" id="rwSummary"></div>',
      '  <div class="rw-actions"><button class="btn small" id="rwCancel">cancelar</button>' +
        '<button class="btn small primary" id="rwCreate">' + (wizardState.mode === 'replace' ? 'aplicar circuito' : 'criar robô') + '</button></div>',
      '</div>'
    ].join('');
    document.body.appendChild(el);
    const selC = $('#rwCircuit'), selCh = $('#rwChassis');
    if (selC) selC.addEventListener('change', updateWizardSummary);
    if (selCh) selCh.addEventListener('change', updateWizardSummary);
    const selB = $('#rwBoard'), selCt = $('#rwControl'), selR = $('#rwRemote');
    if (selB) selB.addEventListener('change', updateWizardSummary);
    if (selCt) selCt.addEventListener('change', updateWizardSummary);
    if (selR) selR.addEventListener('change', updateWizardSummary);
    $('#rwClose').addEventListener('click', destroyWizard);
    $('#rwCancel').addEventListener('click', destroyWizard);
    $('#rwCreate').addEventListener('click', confirmWizard);
    el.addEventListener('pointerdown', function (ev) { if (ev.target === el) destroyWizard(); });
    updateWizardSummary();
  }

  function updateWizardSummary() {
    if (!wizardState) return;
    const sel = $('#rwCircuit'), ch = $('#rwChassis'), box = $('#rwSummary'), btn = $('#rwCreate');
    if (!sel || !box) return;
    const choice = wizardState.choices.filter(function (c) { return c.id === sel.value; })[0] || wizardState.choices[0];
    const chassis = ch ? ch.value : '2wd';

    // Placa do robô: todos os MCUs do circuito escolhido.
    const ctx = projectForChoice(choice);
    const mcus = ctx.error ? [] : projectMcus(ctx);
    const boardSel = $('#rwBoard');
    const wantBoard = boardSel ? boardSel.value : (wizardState.mcuRef || 'auto');
    if (boardSel) {
      boardSel.innerHTML = '<option value="auto">automática — o MCU com mais ligações</option>' +
        mcus.map(function (m) {
          return '<option value="' + esc(m.ref) + '">' + esc(m.name) + ' (' + esc(m.ref) + ')</option>';
        }).join('');
      boardSel.value = mcus.some(function (m) { return m.ref === wantBoard; }) ? wantBoard : 'auto';
    }
    const mcuRef = boardSel ? boardSel.value : 'auto';
    const made = hardwareForChoice(choice, chassis, mcuRef);
    if (made.error) {
      box.innerHTML = '<div class="rw-err">' + esc(made.error) + '</div>';
      if (btn) btn.disabled = true;
      return;
    }
    const hw = made.hw;
    if (btn) btn.disabled = false;

    // Como controlar: só oferece o que o hardware permite.
    const ctl = $('#rwControl');
    const allowed = availableControlModes(hw);
    let mode = ctl ? ctl.value : (wizardState.controlMode || '');
    if (allowed.indexOf(mode) < 0) mode = defaultControlMode(hw);
    if (ctl) {
      ctl.innerHTML = CONTROL_MODES.filter(function (m) { return allowed.indexOf(m.id) >= 0; }).map(function (m) {
        return '<option value="' + m.id + '">' + esc(m.label) + '</option>';
      }).join('');
      ctl.value = mode;
    }
    wizardState.controlMode = mode;
    const remoteField = $('#rwRemoteField');
    if (remoteField) remoteField.hidden = mode !== 'board';

    const rows = (hw.summary || []).map(function (row) {
      return '<div class="rw-row"><span>' + esc(row.label) + '</span><b>' + esc(row.value) + '</b></div>';
    }).join('');
    const controlRow = '<div class="rw-row"><span>Controle</span><b>' +
      esc((CONTROL_MODES.filter(function (m) { return m.id === mode; })[0] || {}).label || mode) + '</b></div>';
    const warns = (hw.warnings || []).map(function (x) { return '<div class="rw-warn">' + esc(x) + '</div>'; }).join('');
    box.innerHTML = '<div class="rw-ok">' + esc(hw.boardName || hw.board) + ' · ' + esc(hw.projectName || '') +
      (hw.network ? ' · Wi-Fi' : '') + '</div>' + rows + controlRow + warns;
  }

  function confirmWizard() {
    if (!wizardState) return;
    const sel = $('#rwCircuit'), ch = $('#rwChassis'), pr = $('#rwProgram');
    const boardSel = $('#rwBoard'), ctl = $('#rwControl'), rem = $('#rwRemote');
    let choice = wizardState.choices.filter(function (c) { return c.id === sel.value; })[0] || wizardState.choices[0];
    const chassis = ch && ch.value === '4wd' ? '4wd' : '2wd';
    const mcuRef = boardSel ? boardSel.value : 'auto';
    const controlMode = ctl ? ctl.value : '';
    let remote = null;
    if (controlMode === 'board' && rem && rem.value) {
      const part = global.CATALOG && global.CATALOG.get(rem.value);
      remote = { board: rem.value, name: part ? part.name : rem.value };
    }
    const preferGenerated = pr && pr.value === 'gen';
    const w = ensureWorld();
    if (choice && choice.starter) {
      const src = ensureStarterCircuit(true);
      const S = circuitState();
      if (!src || !S || !S.project) { setStatus('Não foi possível montar o circuito inicial.', 'err'); return; }
      choice = { id: '__current', current: true, name: S.project.name, source: src, nodes: S.nodes };
    }
    if (wizardState.mode === 'replace') {
      const r = wizardState.robot;
      const res = applyCircuitToRobot(r, choice, {
        chassis: chassis, preferGenerated: preferGenerated, mcuRef: mcuRef,
        controlMode: controlMode, remote: remote
      });
      if (res.error) { setStatus(res.error, 'err'); return; }
      destroyWizard();
      renderList(); renderConfig(); loadCode(); renderHud();
      if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
      if (res.hw && res.hw.mode === 'analog') {
        setStatus(r.ref + ' agora é controle analógico: as chaves do circuito ligam os motores direto na bateria. ' +
          'Aponte as chaves na aba Controle.', 'ok');
        return;
      }
      setStatus('Circuito aplicado em ' + r.ref + ' — compile para rodar com o novo hardware.', 'ok');
      return;
    }
    if (w.robots.length >= 8) { setStatus('Limite de 8 robôs.', 'warn'); return; }
    const nameEl = $('#rwName');
    const made = createRobotFromCircuit(w, {
      ref: wizardState.ref, name: (nameEl && nameEl.value.trim()) || ('Robô ' + w.robots.length),
      color: wizardState.color, chassis: chassis, choice: choice, mcuRef: mcuRef,
      controlMode: controlMode, remote: remote,
      preferGenerated: preferGenerated
    });
    if (!made.ok) { setStatus(made.error, 'err'); return; }
    destroyWizard();
    if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
    selectRobot(made.robot.ref);
    renderHud();
    if (made.hw && made.hw.mode === 'analog') {
      setStatus(made.robot.ref + ' montado como controle analógico: os botões do circuito ligam os motores direto na bateria. ' +
        'Aponte as chaves na aba Controle.', 'ok');
      return;
    }
    const c = compileAndRun(made.robot);
    renderCompileInfo();
    if (c.ok) {
      setStatus(made.robot.ref + ' montado com ' + (made.hw.boardName || made.hw.board) +
        ' — programa do MCU carregado. ' + (made.hw.warnings[0] || ''), made.hw.warnings.length ? 'warn' : 'ok');
    } else {
      setStatus(made.robot.ref + ' montado, mas o programa não compilou: ' + c.error, 'err');
    }
  }

  function setStatus(msg, kind) {
    const el = $('#roboStatus');
    if (!el) return;
    el.textContent = msg;
    el.className = 'robo-stage-status ' + (kind || '');
  }

  function refreshTools() {
    const tool = UI.view && UI.view.tool;
    [['#roboToolWall', 'wall'], ['#roboToolLine', 'line'], ['#roboToolErase', 'erase'], ['#roboToolSensor', 'sensor']].forEach(function (x) {
      const el = $(x[0]);
      if (el) el.classList.toggle('on', tool === x[1]);
    });
    if (UI.view && UI.view.canvas) UI.view.canvas.style.cursor = tool ? 'crosshair' : '';
  }

  function toggleEditTool(tool) {
    if (!UI.view) return;
    UI.view.tool = UI.view.tool === tool ? null : tool;
    if (UI.view.tool !== 'sensor') UI.move = null;
    refreshTools();
    if (UI.view.tool === 'wall') setStatus('Parede: arraste no chão do palco para desenhar.', 'ok');
    else if (UI.view.tool === 'line') setStatus('Linha: arraste no chão para desenhar um caminho.', 'ok');
    else if (UI.view.tool === 'erase') setStatus('Apagar: clique perto de uma parede ou linha.', 'ok');
    else setStatus('Ferramenta de construção desligada.', '');
  }

  function boardOptions(sel) {
    if (!global.CATALOG) return '';
    const mcus = global.CATALOG.list().filter(function (p) { return p.model && p.model.kind === 'mcu'; });
    return mcus.map(function (p) {
      return '<option value="' + p.id + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
  }

  function touchProject() {
    try {
      if (global.CircuitoLab && typeof global.CircuitoLab.persist === 'function') global.CircuitoLab.persist();
    } catch (e) {}
  }

  function renderList() {
    const w = ensureWorld();
    const box = $('#roboList');
    if (!box) return;
    touchProject();
    box.innerHTML = w.robots.map(function (r) {
      const batt = r.hasBattery ? Math.round(r.battery) + '%' : 'sem bateria';
      const cls = r.ref === UI.selected ? ' on' : '';
      const out = r.out ? ' fora' : '';
      return '<button class="robo-item' + cls + '" data-ref="' + esc(r.ref) + '">' +
        '<span class="robo-dot" style="background:' + esc(r.color) + '"></span>' +
        '<span class="robo-item-main"><b>' + esc(r.name) + '</b><small>' + esc(r.ref) + ' · ' + esc(batteryShort(r.board)) + '</small></span>' +
        '<span class="robo-batt' + (r.battery < 25 ? ' low' : '') + '">' + batt + '</span>' +
        (out ? '<span class="robo-out">fora</span>' : '') +
        '</button>';
    }).join('');
    $('#roboCount').textContent = w.robots.length;
    $$('#roboList .robo-item').forEach(function (b) {
      b.addEventListener('click', function () {
        selectRobot(b.dataset.ref);
      });
    });
    const count = $('#roboCount');
    if (count) count.textContent = String(w.robots.length);
    refreshDockTabs();
  }

  function batteryShort(type) {
    const part = global.CATALOG && global.CATALOG.get(type);
    return part ? String(part.name).replace(/\s*\(.*$/, '') : type;
  }

  /* ------------------------------------------------------------------ */
  /* adicionar componente ao circuito a partir da página do robô         */
  /* ------------------------------------------------------------------ */
  function circuitNetOfPin(project, ref, pin) {
    const want = String(pin).toUpperCase();
    for (let i = 0; i < project.nets.length; i++) {
      const n = project.nets[i];
      for (let j = 0; j < n.pins.length; j++) {
        if (n.pins[j].ref === ref && String(n.pins[j].pin).toUpperCase() === want) return n.name;
      }
    }
    return null;
  }

  function powerNetOf(project, mcuRef, names) {
    for (let i = 0; i < names.length; i++) {
      const n = circuitNetOfPin(project, mcuRef, names[i]);
      if (n) return n;
    }
    return null;
  }

  function freeBoardSpot(project, w, h) {
    const margin = 2;
    const pads = project.parts.map(function (p) {
      const pw = (p.part && p.part.w) || 8, ph = (p.part && p.part.h) || 6;
      const rot = (p.rot || 0) % 180 !== 0;
      return { x: p.x, y: p.y, w: rot ? ph : pw, h: rot ? pw : ph };
    });
    const overl = function (x, y) {
      return pads.some(function (p) {
        return !(x + w / 2 + 1 < p.x - p.w / 2 || x - w / 2 - 1 > p.x + p.w / 2 ||
                 y + h / 2 + 1 < p.y - p.h / 2 || y - h / 2 - 1 > p.y + p.h / 2);
      });
    };
    for (let y = margin + h / 2; y + h / 2 <= project.h - margin; y += 2) {
      for (let x = margin + w / 2; x + w / 2 <= project.w - margin; x += 2) {
        if (!overl(x, y)) return { x: x, y: y };
      }
    }
    return { x: Math.max(margin + w / 2, project.w - w / 2 - margin), y: Math.max(margin + h / 2, project.h - h / 2 - margin) };
  }

  // Monta o plano (novo source + pinos usados) sem alterar nada ainda.
  function planModule(r, id) {
    const spec = ADD_SPECS[id];
    if (!spec) return { error: 'Este módulo não tem componente associado.' };
    const CL = global.CircuitoLab;
    const src0 = r.circuitSource || (CL && CL.state && CL.state.source) || null;
    if (!src0) return { error: 'Este robô não tem circuito para editar.' };
    let project;
    try { project = global.DSL.parse(src0); } catch (e) { return { error: 'Circuito inválido: ' + e.message }; }
    const hw0 = global.HW && global.HW.fromProject(project);
    if (!hw0 || !hw0.mcu) return { error: 'O circuito não tem microcontrolador.' };
    const covers = spec.covers || [id];
    // no modo simplificado pode repetir sensores/atuadores à vontade (vários
    // servos, vários ultrassônicos...). Servo e passo são sempre múltiplos.
    const mode = (global.document && document.body && document.body.dataset.mode) || '';
    const repeat = !!spec.multiple || mode === 'simplified';
    if (!repeat && covers.every(function (k) { return r.modules[k]; })) return { error: spec.label + ' já está no circuito.' };
    const mcuRef = hw0.mcu.ref;
    const mcu = project.parts.filter(function (p) { return p.ref === mcuRef; })[0];
    if (!mcu) return { error: 'MCU não encontrado no circuito.' };
    const used = {};
    project.nets.forEach(function (n) {
      n.pins.forEach(function (p) { if (p.ref === mcuRef) used[String(p.pin).toUpperCase()] = true; });
    });
    const block = /^(GND|AGND|DGND|VCC|VDD|3V3|3\.3V|5V|VIN|VBUS|VSYS|EN|RESET|RST|AREF|NC|RAW|RX0|TX0|RX|TX|VP|VN)$/i;
    const prio = function (p) {
      // no S3, IO0/IO3/IO45/IO46 são strapping/entrada-só: ficam por último
      if (/^(IO0|IO3|IO34|IO35|IO45|IO46)$/i.test(p)) return 4;
      if (/^IO\d+$/i.test(p)) return 0;
      if (/^[GA]\d+$/i.test(p)) return 1;
      if (/^D\d+$/i.test(p)) return 2;
      return 3;
    };
    let free = Object.keys(mcu.part.pins).filter(function (p) {
      return !used[p.toUpperCase()] && !block.test(p);
    });
    free.sort(function (a, b) { return prio(a) - prio(b) || a.localeCompare(b); });
    const slots = [];
    Object.keys(spec.pins).forEach(function (pin) { if (spec.pins[pin] === '@') slots.push(pin); });
    if (free.length < slots.length) {
      return { error: 'Sem pinos livres no ' + (hw0.boardName || mcuRef) + ' (precisa de ' + slots.length + ').' };
    }
    const net3 = powerNetOf(project, mcuRef, ['3V3', '3.3V', 'VDD']);
    const net5 = powerNetOf(project, mcuRef, ['5V', 'VIN', 'VUSB']) || net3;
    const netG = powerNetOf(project, mcuRef, ['GND']);
    if (!netG) return { error: 'O circuito não tem GND ligado ao MCU.' };
    if (!net3) return { error: 'O circuito não tem 3V3 ligado ao MCU.' };

    const type = spec.part;
    const inst = global.CATALOG.get(type);
    if (!inst) return { error: 'Componente ' + type + ' não está no catálogo.' };
    const refs = {};
    project.parts.forEach(function (p) { refs[p.ref] = true; });
    let ref = global.DSL.nextRef(project, type);
    while (refs[ref]) ref = ref + 'X';
    refs[ref] = true;
    const spot = freeBoardSpot(project, inst.w || 8, inst.h || 6);
    let src = global.DSL.addPlaceLine(src0, ref, type, spot.x, spot.y);
    const usedPins = [];
    const nets = [];
    let slotIdx = 0;
    const addWire = function (net, tokens) {
      let entry = nets.filter(function (n) { return n.name === net; })[0];
      if (!entry) { entry = { name: net, pins: [] }; nets.push(entry); }
      tokens.forEach(function (t) { if (entry.pins.indexOf(t) < 0) entry.pins.push(t); });
    };
    Object.keys(spec.pins).forEach(function (pin) {
      const role = spec.pins[pin];
      if (role === '@GND') addWire(netG, [ref + '.' + pin]);
      else if (role === '@3V3') addWire(net3, [ref + '.' + pin]);
      else if (role === '@5V') addWire(net5, [ref + '.' + pin]);
      else if (role === '@') {
        const mcuPin = free[slotIdx++];
        usedPins.push(mcuPin);
        const base = 'N_' + ref + '_' + pin;
        let net = base, k = 2;
        while (project.nets.some(function (n) { return n.name === net; })) net = base + '_' + (k++);
        project.nets.push({ name: net, pins: [] });
        addWire(net, [mcuRef + '.' + mcuPin, ref + '.' + pin]);
      }
    });
    // divisor do LDR: resistor de 10k entre 3V3 e o nó do sinal
    if (spec.divider) {
      let rref = global.DSL.nextRef(project, 'R0805');
      while (refs[rref]) rref = rref + 'X';
      refs[rref] = true;
      src = global.DSL.addPlaceLine(src, rref, 'R0805', Math.min(project.w - 4, spot.x + (inst.w || 5) + 4), spot.y);
      const sig = nets.filter(function (n) { return n.name === 'N_' + ref + '_1'; })[0];
      if (sig) sig.pins.push(rref + '.2');
      addWire(net3, [rref + '.1']);
    }
    nets.forEach(function (n) { src = global.DSL.addNet(src, n.name, n.pins); });
    let check;
    try { check = global.DSL.parse(src); } catch (e) { return { error: 'Não foi possível gerar o circuito: ' + e.message }; }
    if (check.errors && check.errors.length) {
      const e0 = check.errors[0];
      const msg = typeof e0 === 'string' ? e0 : (e0 && (e0.message || e0.msg)) || JSON.stringify(e0);
      return { error: 'Circuito gerado com erro: ' + msg };
    }
    return {
      ok: true, source: src, project: check, ref: ref, label: spec.label,
      pins: usedPins, covers: covers
    };
  }

  function addModuleToRobot(r, id) {
    const plan = planModule(r, id);
    if (plan.error) { setStatus(plan.error, 'err'); return false; }
    UI.moduleAsk = null;
    const CL = global.CircuitoLab;
    if (CL && CL.applySource) {
      try { CL.applySource(plan.source, { keepView: true, keepRuntimes: false }); } catch (e) { /* segue com o robô */ }
    }
    const nodes = (CL && CL.state && CL.state.nodes) || {};
    const res = applyCircuitToRobot(r, { id: 'current', source: plan.source, nodes: nodes }, { keepCode: true });
    if (res.error) { setStatus(res.error, 'err'); return false; }
    // replica o componente em cima do robô, apontando para o lado certo
    (r.hardware.sensors || []).forEach(function (s) {
      if (plan.covers.indexOf(s.kind) < 0) return;
      if ((r.mounts || []).some(function (m) { return m.ref === s.ref; })) return;
      const d = s.mount || {};
      r.addMount({
        kind: s.kind, ref: s.ref, name: s.name,
        az: d.az || 0, tilt: d.tilt === undefined ? 0 : d.tilt,
        where: d.where || 'top', dir: d.dir || 'front'
      });
    });
    if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
    renderConfig(); renderList(); renderHud();
    if (UI.dock === 'board') renderBoardDock();
    const c = compileAndRun(r);
    setStatus(plan.label + ' adicionado ao circuito' +
      (plan.pins.length ? ' e ligado em ' + plan.pins.join(', ') : '') +
      (c.ok ? ' — programa recompilado.' : ' — compile o programa.'), c.ok ? 'ok' : 'warn');
    return true;
  }


  function renderConfig() {
    const r = selectedRobot();
    const box = $('#roboCfg');
    if (!box) return;
    if (!r) { box.innerHTML = '<p class="robo-muted">Nenhum robô. Clique em + robô.</p>'; return; }
    const caps = robotCaps(r);
    const hwMods = (r.hardware && r.hardware.modules) || null;
    const cmodes = availableControlModes(r.hardware || {});
    const cmode = controlModeOf(r);
    const mods = MODULES.map(function (m) {
      const phys = !!(hwMods && hwMods[m.id]);
      const on = hwMods ? phys : !!r.modules[m.id];
      const lock = hwMods && phys ? ' checked disabled title="Vem do circuito — para tirar, remova o componente no editor"' : '';
      return '<label class="robo-check' + (hwMods && phys ? ' locked' : '') + '"><input type="checkbox" data-mod="' + m.id + '"' + (on ? ' checked' : '') + lock + '> ' + esc(m.name) + '</label>';
    }).join('');
    let ask = '';
    if (UI.moduleAsk && r.hardware) {
      const spec = ADD_SPECS[UI.moduleAsk];
      const plan = spec ? planModule(r, UI.moduleAsk) : { error: 'Componente desconhecido.' };
      if (spec) {
        ask = '<div class="robo-addask">' +
          '<b>Adicionar ' + esc(spec.label) + ' ao circuito?</b>' +
          (plan.ok
            ? '<p>Vou colocar o componente na placa, ligar <b>3V3/GND</b> e usar ' +
              (plan.pins.length ? '<b>' + esc(plan.pins.join(', ')) + '</b>' : 'as portas livres') +
              '. Ele também aparece montado no robô.</p>'
            : '<p class="err">' + esc(plan.error) + '</p>') +
          '<div class="robo-addask-btns">' +
          '<button class="btn small primary" id="roboAddYes"' + (plan.ok ? '' : ' disabled') + '>adicionar e ligar</button>' +
          '<button class="btn small ghost" id="roboAddNo">cancelar</button></div></div>';
      }
    }
    let extra = '';
    if (r.has('speaker')) extra += '<button class="btn small" id="roboBeep">buzina</button>';
    if (r.has('rgb')) extra += '<button class="btn small" id="roboLed">LED</button>';
    if (caps.web) extra += '<button class="btn small" id="roboOpenWeb">página web</button>';
    box.innerHTML = [
      '<details class="robo-group" open><summary>Robô</summary>',
      '<div class="robo-field"><label>Nome</label><input class="input" id="roboName" value="' + esc(r.name) + '"></div>',
      '<div class="robo-field robo-circuit-field"><label>Circuito</label><div class="robo-circuit">' +
        (r.hardware
          ? '<span title="' + esc(r.hardware.boardName || '') + '">' + esc(r.hardware.projectName || r.hardware.boardName || 'placa do circuito') +
            ' · ' + esc(r.mcuRef || '') + '</span>'
          : '<span class="robo-muted">modo legado (sem circuito)</span>') +
        ' <button class="btn small" id="roboChangeCircuit">' + (r.hardware ? 'trocar' : 'usar circuito') + '</button></div></div>',
      '<div class="robo-field"><label>Chassi</label><select class="input select" id="roboChassis">' +
        '<option value="2wd"' + (r.chassis === '4wd' ? '' : ' selected') + '>2 rodas</option>' +
        '<option value="4wd"' + (r.chassis === '4wd' ? ' selected' : '') + '>4 rodas</option></select></div>',
      '<div class="robo-field robo-board-field"><label>Placa</label><select class="input select" id="roboBoard"' + (r.hardware ? ' disabled title="Definida pelo circuito"' : '') + '>' + boardOptions(r.board) + '</select></div>',
      '<div class="robo-field"><label>Como controlar</label><select class="input select" id="roboControlMode">' +
        CONTROL_MODES.filter(function (m) { return cmodes.indexOf(m.id) >= 0; }).map(function (m) {
          return '<option value="' + m.id + '"' + (m.id === cmode ? ' selected' : '') + '>' + esc(m.label) + '</option>';
        }).join('') + '</select></div>',
      cmode === 'board'
        ? '<div class="robo-field"><label>Placa do controle</label><select class="input select" id="roboRemoteBoard">' +
          remoteBoardOptions((r.remote && r.remote.board) || '') + '</select></div>'
        : '',
      '<div class="robo-field"><label>Cor</label><input type="color" id="roboColor" value="' + esc(r.color) + '"></div>',
      '</details>',
      '<details class="robo-group" open><summary>Módulos <span class="robo-badge">' + (hwMods ? 'do circuito' : 'livres') + '</span></summary>',
      '<div class="robo-mods">' + mods + '</div>' + ask,
      '<p class="robo-muted robo-mini">' + (hwMods
        ? 'Marque um sensor que falta: o software pergunta e coloca o componente real no circuito, ligado às portas livres.'
        : 'Sem circuito, os módulos são virtuais. Use "usar circuito" para trabalhar com peças reais.') + '</p>',
      '</details>',
      '<details class="robo-group"><summary>Sensor no motorzinho</summary>',
      '<div class="robo-attach">',
      '  <select class="input select" id="roboAttachType">' + MODULES.filter(function (m) { return ['ultrasonic', 'color', 'ldr', 'ir', 'line'].indexOf(m.id) >= 0; }).map(function (m) {
        return '<option value="' + m.id + '"' + (r.attachment.type === m.id ? ' selected' : '') + '>' + esc(m.name) + '</option>';
      }).join('') + '</select>',
      '  <label class="robo-check"><input type="checkbox" id="roboAttachOn"' + (r.attachment.motorized ? ' checked' : '') + '> colar no eixo</label>',
      '</div>',
      '<div class="robo-attach-btns">',
      '  <button class="btn small" id="roboSpinL">−90°</button>',
      '  <button class="btn small" id="roboSpinR">+90°</button>',
      '  <label class="robo-check"><input type="checkbox" id="roboAutoSpin"' + (r.autoSpin ? ' checked' : '') + '> girar</label>',
      '</div>',
      '<div class="robo-wire" id="roboWire">fio: 0° · limite ' + WIRE_MAX + '°</div>',
      '</details>',
      '<details class="robo-group" open><summary>Direção manual</summary>',
      '<div class="robo-dpad">',
      '  <span></span><button data-dpad="forward" title="Frente">▲</button><span></span>',
      '  <button data-dpad="left" title="Esquerda">◀</button><button data-dpad="stop" title="Parar">■</button><button data-dpad="right" title="Direita">▶</button>',
      '  <span></span><button data-dpad="backward" title="Ré">▼</button><span></span>',
      '</div>',
      '<p class="robo-muted robo-mini">O programa do MCU continua no comando; o botão vira comando manual até o próximo passo do firmware.</p>',
      '</details>',
      '<div class="robo-extra">' + extra + '</div>'
    ].join('');
    bindConfig(r);
  }

  function bindConfig(r) {
    const name = $('#roboName'), board = $('#roboBoard'), color = $('#roboColor');
    if (name) name.addEventListener('input', function () { r.name = name.value || r.ref; renderList(); if (UI.view) UI.view.sync(); });
    const chassis = $('#roboChassis');
    if (chassis) chassis.addEventListener('change', function () {
      r.chassis = chassis.value === '4wd' ? '4wd' : '2wd';
      if (r.hardware) r.hardware.chassis = r.chassis;
      if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
      renderList();
      setStatus('Chassi ' + (r.chassis === '4wd' ? '4 rodas' : '2 rodas') + '.', 'ok');
    });
    const changeCircuit = $('#roboChangeCircuit');
    if (changeCircuit) changeCircuit.addEventListener('click', function () { openRobotWizard('replace', r); });
    const ctlMode = $('#roboControlMode');
    if (ctlMode) ctlMode.addEventListener('change', function () {
      r.controlMode = ctlMode.value;
      if (r.controlMode === 'board' && !r.remote) r.remote = { board: '', name: 'botoeira do circuito' };
      renderConfig();
      refreshDockTabs();
      setStatus('Controle: ' + controlLinkLabel(r) + '.', 'ok');
    });
    const remBoard = $('#roboRemoteBoard');
    if (remBoard) remBoard.addEventListener('change', function () {
      r.remote = remBoard.value ? {
        board: remBoard.value,
        name: (global.CATALOG && global.CATALOG.get(remBoard.value) ? global.CATALOG.get(remBoard.value).name : remBoard.value)
      } : { board: '', name: 'botoeira do circuito' };
      refreshDockTabs();
      setStatus('Placa do controle: ' + r.remote.name + '.', 'ok');
    });
    if (board) board.addEventListener('change', function () {
      r.board = board.value;
      if (!r.code || r.code === defaultCode()) r.code = defaultCode();
      const ed = $('#roboCode'); if (ed) ed.value = r.code;
      renderList(); setStatus('Placa alterada para ' + batteryShort(r.board) + ' — compile para reiniciar.', '');
    });
    if (color) color.addEventListener('input', function () { r.color = color.value; renderList(); if (UI.view) { const g = UI.view.robotGroups[r.ref]; if (g) g.userData.bodyMat.color.set(r.color); } });
    $$('#roboCfg input[data-mod]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        const id = cb.dataset.mod;
        if (r.hardware) {
          if (!cb.checked) {
            const hwMods = r.hardware.modules || {};
            cb.checked = !!hwMods[id];
            setStatus('Este módulo existe fisicamente no circuito. Para removê-lo, apague o componente no editor de circuito.', 'warn');
            return;
          }
          if (r.modules[id]) return;
          UI.moduleAsk = id;
          renderConfig();
          return;
        }
        r.modules[id] = cb.checked;
        if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
        renderList();
      });
    });
    const addYes = $('#roboAddYes'), addNo = $('#roboAddNo');
    if (addYes) addYes.addEventListener('click', function () { addModuleToRobot(r, UI.moduleAsk); });
    if (addNo) addNo.addEventListener('click', function () { UI.moduleAsk = null; renderConfig(); });
    const attType = $('#roboAttachType'), attOn = $('#roboAttachOn');
    if (attType) attType.addEventListener('change', function () { r.attachment.type = attType.value; if (UI.view) UI.view.sync(); });
    if (attOn) attOn.addEventListener('change', function () { r.attachment.motorized = attOn.checked; if (UI.view) { UI.view.syncArena(); UI.view.sync(); } });
    const spinL = $('#roboSpinL'), spinR = $('#roboSpinR'), auto = $('#roboAutoSpin');
    if (spinL) spinL.addEventListener('click', function () { r.spinAttachment(-90); updateWire(r); });
    if (spinR) spinR.addEventListener('click', function () { r.spinAttachment(90); updateWire(r); });
    if (auto) auto.addEventListener('change', function () { r.autoSpin = auto.checked; });
    $$('#roboCfg [data-dpad]').forEach(function (b) {
      b.addEventListener('click', function () { manual(r.ref, b.dataset.dpad); });
    });
    const beep = $('#roboBeep'); if (beep) beep.addEventListener('click', function () { r.tone(1200, 140); });
    const led = $('#roboLed'); if (led) led.addEventListener('click', function () { r.led = { r: 40, g: 220, b: 255 }; });
    const ow = $('#roboOpenWeb'); if (ow) ow.addEventListener('click', function () { toggleWeb(r.ref, true); });
    updateWire(r);
  }

  function updateWire(r) {
    const el = $('#roboWire');
    if (!el) return;
    el.textContent = 'fio: ' + Math.round(r.attachment.angle) + '° · limite ' + WIRE_MAX + '°' +
      (r.tangled ? ' — TRAVADO (fio enroscado)' : '');
    el.className = 'robo-wire' + (r.tangled ? ' tangle' : Math.abs(r.attachment.angle) > 270 ? ' warn' : '');
  }

  /* ---------- dock da placa: componentes, sensores presos e eixos ---------- */
  function sensorChoices(r) {
    const hw = (r && r.hardware) || {};
    const out = [];
    (hw.sensors || []).forEach(function (s) {
      out.push({ kind: s.kind, ref: s.ref, name: s.name, pins: s.pins || {}, mount: s.mount || null });
    });
    // servos/steppers têm seção própria (eixo) — não aparecem como sensor
    (hw.axes || []).forEach(function (a) {
      if (a.kind !== 'servo' && a.kind !== 'stepper') {
        out.push({ kind: a.kind, ref: a.ref, name: a.name, axis: true });
      }
    });
    return out;
  }

  function addPartOptions() {
    const seen = {};
    return Object.keys(ADD_SPECS).filter(function (k) {
      const s = ADD_SPECS[k];
      if (!s || !s.part) return false;
      // temp/umidade/pressão são o mesmo BME280: uma opção só na lista
      const key = s.part + '|' + (s.covers || [k]).join(',');
      if (seen[key]) return false;
      seen[key] = true;
      return true;
    }).map(function (k) {
      return '<option value="' + k + '">' + esc(ADD_SPECS[k].label) + '</option>';
    }).join('');
  }

  function mountOf(r, sensor) {
    return (r.mounts || []).filter(function (m) { return m.ref === sensor.ref || (!sensor.ref && m.kind === sensor.kind); })[0] || null;
  }

  /* -------- controles físicos da placa (mini visualizador) -------- */
  function controlsPanelHtml(r) {
    const list = r.controls || [];
    if (!list.length) return '';
    let html = '<div class="robo-board-sec">Controles físicos da placa</div><div class="robo-buttons-view">';
    let keypadSeen = false;
    list.forEach(function (c) {
      if (c.kind === 'button' && c.analog) {
        const refs = c.refs || [c.ref];
        const on = refs.every(function (ref) { return !!r.inputs['SW:' + ref]; });
        html += '<div class="robo-buttons-grid"><button class="robo-btn-chip' + (on ? ' on' : '') + '" data-sw="' + esc(refs.join(',')) + '" title="Segure para acionar o motor ' + esc(c.side || '') + '">' +
          '<b>' + esc(c.name) + '</b><span>' + esc(refs.join(' + ')) + '</span></button></div>';
      } else if (c.kind === 'button') {
        const on = !!r.inputs[c.pin];
        html += '<div class="robo-buttons-grid"><button class="robo-btn-chip' + (on ? ' on' : '') + '" data-btn="' + esc(c.ref) + '" data-pin="' + esc(c.pin) + '" title="Segure para pressionar · ' + esc(c.type) + ' em ' + esc(c.pin) + '">' +
          '<b>' + esc(c.name) + '</b><span>' + esc(c.ref) + ' · ' + esc(c.pin) + '</span></button></div>';
      } else if (c.kind === 'pot') {
        html += '<div class="robo-board-item"><div class="robo-board-item-head"><b>' + esc(c.name) + '</b><span class="robo-muted">' + esc(c.ref) + ' · ' + esc(c.pin) + '</span></div>' +
          '<div class="robo-board-row"><input type="range" data-pot="' + esc(c.pin) + '" min="0" max="1023" step="1" value="' + (r.inputs[c.pin] || 512) + '"></div></div>';
      } else if (c.kind === 'keypad') {
        keypadSeen = true;
        html += '<div class="robo-board-item"><div class="robo-board-item-head"><b>' + esc(c.name) + '</b><span class="robo-muted">' + esc(c.ref) + ' · teclado matricial</span>' +
          '<span style="flex:1"></span><button class="btn small ghost" data-keypad-clear="' + esc(c.ref) + '" title="Limpar visor">limpar</button></div>' +
          '<div class="robo-keypad-display" id="roboKeypadOut">' + esc(r.keypadText || '—') + '</div>' +
          '<div class="robo-keypad" style="grid-template-columns:repeat(' + (c.cols ? c.cols.length : 4) + ',34px)">';
        const keys = c.map || [];
        for (let ri = 0; ri < (c.rows || []).length; ri++) {
          for (let ci = 0; ci < (c.cols || []).length; ci++) {
            const k = keys[ri * (c.cols.length) + ci] || '';
            html += '<button data-key="' + esc(c.ref + ':' + ri + ',' + ci) + '" data-keylabel="' + esc(k) + '">' + esc(k) + '</button>';
          }
        }
        html += '</div></div>';
      } else if (c.kind === 'encoder') {
        html += '<div class="robo-board-item"><div class="robo-board-item-head"><b>' + esc(c.name) + '</b><span class="robo-muted">' + esc(c.ref) + ' · encoder</span></div>' +
          '<div class="robo-board-actions"><button class="btn small" data-enc="' + esc(c.ref) + '" data-dir="-1">−</button>' +
          '<span class="robo-board-angle" id="roboEncVal">' + Math.round(r.encoder || 0) + '</span>' +
          '<button class="btn small" data-enc="' + esc(c.ref) + '" data-dir="1">+</button>' +
          '<button class="btn small ghost" data-encsw="' + esc(c.ref) + '">apertar</button></div></div>';
      } else if (c.kind === 'sound') {
        html += '<div class="robo-board-item"><div class="robo-board-item-head"><b>' + esc(c.name) + '</b><span class="robo-muted">' + esc(c.pin) + '</span></div>' +
          '<div class="robo-board-row"><label>nível <i id="roboSoundVal">' + Math.round(r.sensor.sound) + ' dB</i></label><input type="range" id="roboSoundIn" min="0" max="120" value="' + Math.round(r.sensor.sound) + '"></div></div>';
      }
    });
    html += '</div>';
    if (keypadSeen) html += '<p class="robo-muted" style="font-size:9.5px">As teclas seguram a coluna enquanto você pressiona — igual ao teclado real sendo varrido pelo programa.</p>';
    return html;
  }

  function bindControlsPanel(r) {
    const panel = $('#roboBoardPanel');
    if (!panel) return;
    $$('#roboBoardPanel [data-btn]').forEach(function (b) {
      const pin = b.dataset.pin;
      const down = function (ev) {
        ev.preventDefault();
        r.inputs[pin] = 1;
        b.classList.add('on');
        try { b.setPointerCapture(ev.pointerId); } catch (e) {}
      };
      const up = function () {
        r.inputs[pin] = 0;
        b.classList.remove('on');
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
    });
    $$('#roboBoardPanel [data-sw]').forEach(function (b) {
      const refs = String(b.dataset.sw || '').split(',');
      const down = function (ev) {
        ev.preventDefault();
        refs.forEach(function (ref) { r.inputs['SW:' + ref] = 1; });
        b.classList.add('on');
        try { b.setPointerCapture(ev.pointerId); } catch (e) {}
      };
      const up = function () {
        refs.forEach(function (ref) { r.inputs['SW:' + ref] = 0; });
        b.classList.remove('on');
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
    });
    $$('#roboBoardPanel [data-pot]').forEach(function (el) {
      el.addEventListener('input', function () { r.inputs[el.dataset.pot] = Number(el.value); });
    });
    $$('#roboBoardPanel [data-key]').forEach(function (b) {
      const id = b.dataset.key;
      const label = b.dataset.keylabel || '';
      const down = function (ev) {
        ev.preventDefault();
        r.keypad[id] = 1;
        b.style.background = '#22d3ee';
        r.keypadText = (r.keypadText || '') + label;
        if (r.keypadText.length > 24) r.keypadText = r.keypadText.slice(-24);
        const out = $('#roboKeypadOut');
        if (out) out.textContent = r.keypadText || '—';
        try { b.setPointerCapture(ev.pointerId); } catch (e) {}
      };
      const up = function () {
        delete r.keypad[id];
        b.style.background = '';
      };
      b.addEventListener('pointerdown', down);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('pointerleave', up);
    });
    $$('#roboBoardPanel [data-keypad-clear]').forEach(function (b) {
      b.addEventListener('click', function () { r.keypadText = ''; const out = $('#roboKeypadOut'); if (out) out.textContent = '—'; });
    });
    $$('#roboBoardPanel [data-enc]').forEach(function (b) {
      b.addEventListener('click', function () {
        r.encoder = (r.encoder || 0) + Number(b.dataset.dir || 0);
        const v = $('#roboEncVal');
        if (v) v.textContent = Math.round(r.encoder);
      });
    });
    $$('#roboBoardPanel [data-encsw]').forEach(function (b) {
      const ref = b.dataset.encsw;
      const set = function (v) { r.inputs['ENC:' + ref] = v; };
      b.addEventListener('pointerdown', function (e) { e.preventDefault(); set(1); b.classList.add('on'); });
      b.addEventListener('pointerup', function () { set(0); b.classList.remove('on'); });
      b.addEventListener('pointerleave', function () { set(0); b.classList.remove('on'); });
    });
    const snd = $('#roboSoundIn');
    if (snd) snd.addEventListener('input', function () {
      r.sensor.sound = Number(snd.value);
      const out = $('#roboSoundVal');
      if (out) out.textContent = Math.round(r.sensor.sound) + ' dB';
    });
  }

  function renderBoardDock() {
    const box = $('#roboBoardPanel');
    const r = selectedRobot();
    if (!box) return;
    if (!r) { box.innerHTML = '<p class="robo-muted">Nenhum robô selecionado.</p>'; return; }
    const pcb = pcbModel(r);
    if (!pcb) {
      box.innerHTML = '<p class="robo-muted">Este robô está em modo legado (sem circuito). Monte com "usar circuito" para ver a placa em 3D.</p>';
      return;
    }
    const sensors = sensorChoices(r);
    const pending = UI.place && UI.place.ref === r.ref ? UI.place : null;
    const spec = UI.pendingSensor || sensors[0] || null;
    let html = '';
    html += '<div class="robo-board-head"><b>Placa do circuito</b>' +
      '<span class="robo-muted">' + pcb.w + ' × ' + pcb.h + ' mm · ' + pcb.parts.length + ' componentes · ' + esc(r.mcuRef || '') + '</span>' +
      '<span style="flex:1"></span>' +
      '<button class="btn small" id="roboBoardUnder" title="Câmera por baixo da placa">por baixo</button>' +
      '<button class="btn small" id="roboBoardTop" title="Câmera em cima da placa">topo</button>' +
      '<button class="btn small" id="roboBoardFocus" title="Aproxima a placa do robô selecionado">focar</button></div>';
    html += '<div class="robo-board-parts">' + pcb.parts.map(function (p) {
      return '<span title="' + esc(p.name) + '"><b>' + esc(p.ref) + '</b> ' + esc(p.name) + '</span>';
    }).join('') + '</div>';
    html += '<div class="robo-board-add"><select class="input select" id="roboAddPart" title="Sensor ou atuador para incluir no circuito e no robô">' +
      addPartOptions() + '</select><button class="btn small primary" id="roboAddPartGo" title="Inclui no circuito, liga nos pinos livres e recompila">+ adicionar</button></div>';
    if (pending) {
      html += '<div class="robo-board-place">' +
        '<b>Ponto escolhido</b> <span class="robo-muted">' + pending.u.toFixed(0) + ' × ' + pending.v.toFixed(0) + ' mm · ' + (pending.where === 'under' ? 'embaixo' : 'em cima') + '</span>' +
        '<div class="robo-board-row"><label>Sensor</label><select class="input select" id="roboPlaceSensor">' +
        sensors.map(function (s, i) {
          const used = !!mountOf(r, s);
          return '<option value="' + i + '"' + (spec && spec.ref === s.ref ? ' selected' : '') + '>' + esc(s.name) + (used ? ' (já preso)' : '') + '</option>';
        }).join('') + '</select></div>' +
        '<div class="robo-board-row"><label>Azimute <i id="roboPlaceAzVal">' + Math.round(spec && spec.mount && spec.mount.az || 0) + '°</i></label>' +
        '<input type="range" id="roboPlaceAz" min="-180" max="180" step="5" value="' + Math.round(spec && spec.mount && spec.mount.az || 0) + '"></div>' +
        '<div class="robo-board-row"><label>Inclinação <i id="roboPlaceTiltVal">' + Math.round(spec && spec.mount && spec.mount.tilt || 0) + '°</i></label>' +
        '<input type="range" id="roboPlaceTilt" min="-90" max="90" step="5" value="' + Math.round(spec && spec.mount && spec.mount.tilt || 0) + '"></div>' +
        (r.axes && r.axes.length ? '<div class="robo-board-row"><label>Eixo</label><select class="input select" id="roboPlaceAxis"><option value="">fixo na placa</option>' +
          r.axes.map(function (a) { return '<option value="' + esc(a.ref) + '"' + (pending.axisRef === a.ref ? ' selected' : '') + '>' + esc(a.name || a.ref) + ' (gira)</option>'; }).join('') +
          '</select></div>' : '') +
        '<div class="robo-board-actions"><button class="btn small primary" id="roboPlaceFix">fixar sensor</button>' +
        '<button class="btn small" id="roboPlacePick">escolher outro ponto</button>' +
        '<button class="btn small ghost" id="roboPlaceCancel">cancelar</button></div></div>';
    }
    html += '<div class="robo-board-sec">Sensores e atuadores do circuito</div><div class="robo-board-list">';
    if (!sensors.length) html += '<p class="robo-muted">O circuito não tem sensores nem atuadores mapeados.</p>';
    sensors.forEach(function (s, i) {
      const m = mountOf(r, s);
      if (m) {
        const blocked = m.where !== 'under' && Number(m.tilt) > 4;
        const ax = m.axisRef ? (r.axes || []).filter(function (a) { return a.ref === m.axisRef; })[0] : null;
        const dist = typeof m.axisDist === 'number' ? Math.round(m.axisDist) : (ax ? Math.round(axisArmMm(ax)) : 19);
        html += '<div class="robo-board-item on"><div class="robo-board-item-head"><b>' + esc(s.name) + '</b><span class="robo-muted">' + esc(s.ref) + ' · ' + (m.axisRef ? 'eixo ' + esc(m.axisRef) : esc(m.where)) + '</span>' +
          '<span style="flex:1"></span><button class="btn small" data-mountmove="' + esc(m.id) + '" title="Mover para outro ponto da placa">mover</button>' +
          '<button class="btn small ghost" data-mountdel="' + esc(m.id) + '" title="Soltar da placa">×</button></div>' +
          (m.axisRef ? '<div class="robo-board-row"><label>Raio no eixo <i>' + dist + ' mm</i></label><input type="range" data-mradius="' + esc(m.id) + '" min="4" max="60" step="1" value="' + dist + '"></div>' : '') +
          '<div class="robo-board-row"><label>Az <i>' + Math.round(m.az) + '°</i></label><input type="range" data-maz="' + esc(m.id) + '" min="-180" max="180" step="5" value="' + Math.round(m.az) + '"></div>' +
          '<div class="robo-board-row"><label>Tilt <i>' + Math.round(m.tilt) + '°</i></label><input type="range" data-mtilt="' + esc(m.id) + '" min="-90" max="90" step="5" value="' + Math.round(m.tilt) + '"></div>' +
          '<div class="robo-aim-btns">' +
          '<button class="btn small" data-aim="down:' + esc(m.id) + '" title="Apontar para baixo (90°)">↓ baixo</button>' +
          '<button class="btn small" data-aim="front:' + esc(m.id) + '" title="Apontar para a frente (0°)">→ frente</button>' +
          '<button class="btn small" data-aim="up:' + esc(m.id) + '" title="Apontar para cima (−90°)">↑ cima</button>' +
          (blocked ? '<span class="robo-aim-warn">placa bloqueia o feixe</span>' : '') +
          '</div></div>';
      } else {
        const pins = Object.keys(s.pins || {}).filter(function (k) { return s.pins[k]; }).map(function (k) { return k + ' ' + s.pins[k]; }).join(' · ');
        html += '<div class="robo-board-item"><div class="robo-board-item-head"><b>' + esc(s.name) + '</b><span class="robo-muted">' + esc(pins || s.ref) + '</span>' +
          '<span style="flex:1"></span><button class="btn small" data-mountpick="' + i + '">prender</button></div></div>';
      }
    });
    html += '</div>';
    html += controlsPanelHtml(r);
    if (r.axes && r.axes.length) {
      html += '<div class="robo-board-sec">Eixos rotativos (fio limita a volta)</div><div class="robo-board-list">';
      r.axes.forEach(function (a, i) {
        const arm = Math.round(axisArmMm(a));
        const seat = axisSeat(pcb, i, a);
        html += '<div class="robo-board-item"><div class="robo-board-item-head"><b>' + esc(a.name || a.ref) + '</b><span class="robo-muted">' + esc(a.kind) + ' · ' + Math.round(seat.u) + '×' + Math.round(seat.v) + ' mm</span>' +
          '<span style="flex:1"></span><span class="robo-board-angle">' + Math.round(a.angle || 0) + '°</span>' +
          '<button class="btn small" data-axismove="' + i + '" title="Mover o servo/motor para outro ponto da placa">mover</button>' +
          '<button class="btn small" data-axisflat="' + i + '" title="Deitar o eixo (chifre gira no plano vertical)">' + (a.flat ? 'em pé' : 'deitado') + '</button></div>' +
          '<div class="robo-board-row"><label>Chifre <i>' + arm + ' mm</i></label><input type="range" data-axisarm="' + i + '" min="6" max="60" step="1" value="' + arm + '"></div>' +
          (a.flat ? '<div class="robo-board-row"><label>Base <i>' + Math.round(Number(a.rot) || 0) + '°</i></label><input type="range" data-axisrot="' + i + '" min="-90" max="90" step="5" value="' + Math.round(Number(a.rot) || 0) + '"></div>' : '') +
          '<div class="robo-board-row robo-axis-spin"><button class="btn small" data-axis="' + i + '" data-deg="-45">−45°</button>' +
          '<button class="btn small" data-axis="' + i + '" data-deg="45">+45°</button></div>' +
          '<div class="robo-wire' + (a.tangled ? ' tangle' : '') + '">fio do eixo: ' + Math.round(a.angle || 0) + '° · limite ' + WIRE_MAX + '°' + (a.tangled ? ' — TRAVADO' : '') + '</div></div>';
      });
      html += '</div>';
    }
    html += '<p class="robo-board-hint">"mover" deixa o mouse em cruz: clique em qualquer ponto sobre o robô para levar o sensor ou o eixo até lá — clicando direto no servo/eixo o sensor já fica preso a ele e gira junto. Depois ajuste a visada com azimute (giro) e inclinação (0° = frente, 90° = baixo, −90° = cima). Prenda um sensor no eixo para ele girar junto; o raio e o tamanho do chifre são ajustáveis aqui.</p>';
    box.innerHTML = html;
    bindBoardDock(r, sensors);
  }

  function bindBoardDock(r, sensors) {
    const under = $('#roboBoardUnder'), top = $('#roboBoardTop'), focus = $('#roboBoardFocus');
    if (under) under.addEventListener('click', function () { if (UI.view) UI.view.setPreset('under', r.ref); });
    if (top) top.addEventListener('click', function () { if (UI.view) UI.view.setPreset('top', r.ref); });
    if (focus) focus.addEventListener('click', function () { if (UI.view) UI.view.setPreset('focus', r.ref); });
    const addPart = $('#roboAddPart'), addGo = $('#roboAddPartGo');
    if (addGo) addGo.addEventListener('click', function () {
      const id = addPart ? addPart.value : '';
      if (!id) return;
      addModuleToRobot(r, id);
    });
    $$('#roboBoardPanel [data-mountpick]').forEach(function (b) {
      b.addEventListener('click', function () {
        const s = sensors[parseInt(b.dataset.mountpick, 10)];
        if (!s) return;
        UI.pendingSensor = s;
        UI.place = null;
        UI.move = null;
        if (UI.view) UI.view.tool = 'sensor';
        refreshTools();
        showDock('board');
        renderBoardDock();
        setStatus('Clique no robô ' + r.ref + ' para escolher o ponto do sensor ' + s.name + ' — ou clique direto em um servo/eixo.', 'ok');
      });
    });
    $$('#roboBoardPanel [data-mountmove]').forEach(function (b) {
      b.addEventListener('click', function () {
        const m = r.mounts.filter(function (x) { return x.id === b.dataset.mountmove; })[0];
        if (!m) return;
        UI.place = null;
        UI.move = { ref: r.ref, kind: 'mount', id: m.id };
        if (UI.view) UI.view.tool = 'sensor';
        refreshTools();
        renderBoardDock();
        setStatus('Mover ' + (m.name || m.ref) + ': clique em qualquer ponto sobre o robô — ou no servo/eixo para prendê-lo nele.', 'ok');
      });
    });
    $$('#roboBoardPanel [data-axismove]').forEach(function (b) {
      b.addEventListener('click', function () {
        const a = r.axes[parseInt(b.dataset.axismove, 10)];
        if (!a) return;
        UI.place = null;
        UI.move = { ref: r.ref, kind: 'axis', axisRef: a.ref };
        if (UI.view) UI.view.tool = 'sensor';
        refreshTools();
        renderBoardDock();
        setStatus('Mover ' + (a.name || a.ref) + ': clique em qualquer ponto sobre o robô.', 'ok');
      });
    });
    $$('#roboBoardPanel [data-axisflat]').forEach(function (b) {
      b.addEventListener('click', function () {
        const a = r.axes[parseInt(b.dataset.axisflat, 10)];
        if (!a) return;
        a.flat = !a.flat;
        if (a.flat && !Number(a.rot)) a.rot = 0;
        if (UI.view) UI.view.sync();
        renderBoardDock();
        touchProject();
        setStatus((a.name || a.ref) + (a.flat ? ' deitado: o chifre gira no plano vertical.' : ' em pé: o chifre gira no plano da placa.'), 'ok');
      });
    });
    $$('#roboBoardPanel [data-axisarm]').forEach(function (el) {
      el.addEventListener('input', function () {
        const a = r.axes[parseInt(el.dataset.axisarm, 10)];
        if (!a) return;
        a.arm = Number(el.value);
        const out = el.parentNode && el.parentNode.querySelector('i');
        if (out) out.textContent = Math.round(a.arm) + ' mm';
        if (UI.view) UI.view.sync();
        touchProject();
      });
    });
    $$('#roboBoardPanel [data-axisrot]').forEach(function (el) {
      el.addEventListener('input', function () {
        const a = r.axes[parseInt(el.dataset.axisrot, 10)];
        if (!a) return;
        a.rot = Number(el.value);
        const out = el.parentNode && el.parentNode.querySelector('i');
        if (out) out.textContent = Math.round(a.rot) + '°';
        if (UI.view) UI.view.sync();
        touchProject();
      });
    });
    $$('#roboBoardPanel [data-mradius]').forEach(function (el) {
      el.addEventListener('input', function () {
        const m = r.mounts.filter(function (x) { return x.id === el.dataset.mradius; })[0];
        if (!m) return;
        m.axisDist = Number(el.value);
        const out = el.parentNode && el.parentNode.querySelector('i');
        if (out) out.textContent = Math.round(m.axisDist) + ' mm';
        if (UI.view) UI.view.sync();
        touchProject();
      });
    });
    const sel = $('#roboPlaceSensor'), az = $('#roboPlaceAz'), tilt = $('#roboPlaceTilt');
    if (sel) sel.addEventListener('change', function () {
      const s = sensors[parseInt(sel.value, 10)];
      UI.pendingSensor = s || UI.pendingSensor;
      renderBoardDock();
    });
    function syncSliderValues() {
      const av = $('#roboPlaceAzVal'), tv = $('#roboPlaceTiltVal');
      if (av) av.textContent = Math.round(Number(az ? az.value : 0)) + '°';
      if (tv) tv.textContent = Math.round(Number(tilt ? tilt.value : 0)) + '°';
    }
    if (az) az.addEventListener('input', syncSliderValues);
    if (tilt) tilt.addEventListener('input', syncSliderValues);
    const axSel = $('#roboPlaceAxis');
    if (axSel) axSel.addEventListener('change', function () {
      if (UI.place) UI.place.axisRef = axSel.value || null;
    });
    const fix = $('#roboPlaceFix');
    if (fix) fix.addEventListener('click', function () {
      const p = UI.place;
      if (!p) return;
      const s = sensors[parseInt(sel ? sel.value : '0', 10)];
      if (!s) { setStatus('Escolha um sensor da placa.', 'warn'); return; }
      const robot = ensureWorld().robots.filter(function (x) { return x.ref === p.ref; })[0] || r;
      robot.addMount({
        kind: s.kind, ref: s.ref, name: s.name,
        az: Number(az ? az.value : 0), tilt: Number(tilt ? tilt.value : 0),
        where: p.where, u: p.u, v: p.v, axisRef: p.axisRef || null,
        dir: p.where === 'under' ? 'down' : (s.kind === 'line' || s.kind === 'color' ? 'down' : 'front')
      });
      UI.place = null;
      UI.pendingSensor = null;
      if (UI.view) UI.view.sync();
      renderBoardDock();
      renderHud();
      touchProject();
      setStatus(s.name + ' preso em ' + p.ref + '. Fio ligado ao pad da placa.', 'ok');
    });
    const pick = $('#roboPlacePick');
    if (pick) pick.addEventListener('click', function () {
      UI.place = null;
      if (UI.view) UI.view.tool = 'sensor';
      refreshTools();
      renderBoardDock();
      setStatus('Clique em outro ponto da placa.', 'ok');
    });
    const cancel = $('#roboPlaceCancel');
    if (cancel) cancel.addEventListener('click', function () {
      UI.place = null; UI.pendingSensor = null; UI.move = null;
      if (UI.view && UI.view.tool === 'sensor') UI.view.tool = null;
      refreshTools();
      renderBoardDock();
    });
    $$('#roboBoardPanel [data-mountdel]').forEach(function (b) {
      b.addEventListener('click', function () {
        r.removeMount(b.dataset.mountdel);
        if (UI.view) UI.view.sync();
        renderBoardDock();
        renderHud();
        touchProject();
      });
    });
    $$('#roboBoardPanel [data-maz]').forEach(function (el) {
      el.addEventListener('input', function () {
        const m = r.mounts.filter(function (x) { return x.id === el.dataset.maz; })[0];
        if (!m) return;
        m.az = Number(el.value);
        const out = el.parentNode && el.parentNode.querySelector('i');
        if (out) out.textContent = Math.round(m.az) + '°';
        if (UI.view) UI.view.sync();
        touchProject();
      });
    });
    $$('#roboBoardPanel [data-mtilt]').forEach(function (el) {
      el.addEventListener('input', function () {
        const m = r.mounts.filter(function (x) { return x.id === el.dataset.mtilt; })[0];
        if (!m) return;
        m.tilt = Number(el.value);
        const out = el.parentNode && el.parentNode.querySelector('i');
        if (out) out.textContent = Math.round(m.tilt) + '°';
        if (UI.view) UI.view.sync();
        touchProject();
      });
    });
    $$('#roboBoardPanel [data-aim]').forEach(function (b) {
      b.addEventListener('click', function () {
        const parts = String(b.dataset.aim || '').split(':');
        const mode = parts[0], id = parts.slice(1).join(':');
        const m = r.mounts.filter(function (x) { return x.id === id; })[0];
        if (!m) return;
        if (mode === 'down') { m.az = 0; m.tilt = 90; }
        else if (mode === 'front') { m.az = 0; m.tilt = 0; }
        else if (mode === 'up') { m.az = 0; m.tilt = -90; }
        if (UI.view) UI.view.sync();
        renderBoardDock();
      });
    });
    $$('#roboBoardPanel [data-axis]').forEach(function (b) {
      b.addEventListener('click', function () {
        const a = r.axes[parseInt(b.dataset.axis, 10)];
        if (!a) return;
        r.spinAxis(a, Number(b.dataset.deg));
        if (UI.view) UI.view.sync();
        renderBoardDock();
      });
    });
    bindControlsPanel(r);
  }

  function selectRobot(ref) {
    UI.selected = ref;
    UI.scopeRobot = ref;
    renderList();
    renderConfig();
    loadCode();
    renderScopeSelect();
    renderSerial();
    if (UI.dock === 'board') renderBoardDock();
    if (UI.dock === 'control') { bindControlDock(); renderControlDock(); }
    if (UI.dock === 'web') renderWebDock();
    if (UI.dock === 'wifi') renderWifi();
    setStatus('Selecionado ' + ref, '');
  }

  function cloneRobot(ref) {
    const w = ensureWorld();
    const src = w.robots.filter(function (x) { return x.ref === ref; })[0];
    if (!src) return null;
    if (w.robots.length >= 8) { setStatus('Limite de 8 robôs.', 'warn'); return null; }
    let n = w.robots.length + 1, ref2 = 'R' + n;
    while (w.robots.some(function (x) { return x.ref === ref2; })) { n++; ref2 = 'R' + n; }
    const copy = w.addRobot({
      ref: ref2, name: src.name + ' 2', color: src.color,
      hardware: src.hardware, project: src.project, sim: null,
      mcuRef: src.mcuRef, chassis: src.chassis, code: src.code,
      battery: src.hasBattery
    });
    copy.circuitSource = src.circuitSource;
    copy.mounts = (src.mounts || []).map(function (m) { return Object.assign({}, m); });
    copy.axes = (src.axes || []).map(function (a) { return Object.assign({}, a); });
    copy.attachment = Object.assign({}, src.attachment);
    copy.x = clamp(src.x + 0.08, 0.2, 1.8);
    copy.y = clamp(src.y + 0.08, 0.2, 1.8);
    selectRobot(ref2);
    if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
    renderHud();
    setStatus(ref + ' clonado em ' + ref2 + '.', 'ok');
    return copy;
  }

  function removeRobot(ref) {
    const w = ensureWorld();
    if (!w.robots.some(function (x) { return x.ref === ref; })) return false;
    w.removeRobot(ref);
    if (UI.selected === ref) UI.selected = w.robots.length ? w.robots[0].ref : null;
    if (UI.scopeRobot === ref) UI.scopeRobot = UI.selected;
    renderList(); renderConfig(); loadCode(); renderHud(); renderScopeSelect();
    if (UI.dock === 'board') renderBoardDock();
    if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
    setStatus(ref + ' removido.', 'ok');
    return true;
  }

  // Código compartilhado: o robô montado com o circuito aberto usa exatamente
  // o mesmo texto da aba Firmware (S.nodes[mcuRef]).
  function sharedNodesFor(r) {
    const S = circuitState();
    if (!r || !r.hardware || !r.hardware.current || !S || !S.nodes) return null;
    return S.nodes;
  }

  function codeForRobot(r) {
    if (!r) return '';
    const nodes = sharedNodesFor(r);
    if (nodes && typeof nodes[r.mcuRef] === 'string' && nodes[r.mcuRef].trim()) return nodes[r.mcuRef];
    return r.code || '';
  }

  function syncCodeBothWays(mcuRef, code) {
    const w = UI.world;
    if (!w || !w.robots) return;
    w.robots.forEach(function (r) {
      if (r.mcuRef !== mcuRef || !r.hardware || !r.hardware.current) return;
      r.code = code;
      r.compile = null;
    });
    const r = selectedRobot();
    if (r && r.mcuRef === mcuRef) {
      const ed = $('#roboCode');
      if (ed && document.activeElement !== ed) ed.value = code;
      renderCompileInfo();
    }
  }

  function loadCode() {
    const r = selectedRobot();
    const ed = $('#roboCode');
    if (!ed) return;
    ed.value = codeForRobot(r);
    $('#roboCodeName').textContent = r ? r.ref + ' · ' + batteryShort(r.board) : '';
    renderCompileInfo();
  }

  function renderCompileInfo() {
    const r = selectedRobot();
    const el = $('#roboCompileStatus');
    if (!el) return;
    const c = r && r.compile;
    if (!c) { el.textContent = '—'; el.className = 'robo-status'; return; }
    if (c.ok) {
      el.textContent = (c.lang === 'python' ? 'Python' : c.lang === 'c' ? 'C/XC8' : 'C++') +
        ' compilado' + (c.toolchain ? ' · ' + c.toolchain.compiler : '') +
        ' — ' + String(c.code || '').split('\n').length + ' linhas';
      el.className = 'robo-status ok';
      $('#roboDiag').hidden = true;
    } else {
      el.textContent = 'erro · ' + (c.error || 'compilação');
      el.className = 'robo-status err';
      const d = $('#roboDiag');
      d.hidden = false;
      d.innerHTML = '<b>Erro de compilação' + (c.line ? ' · linha ' + c.line : '') + '</b>' +
        (c.frame ? '<pre>' + esc(c.frame) + '</pre>' : '') +
        (c.hint ? '<div class="robo-hint">' + esc(c.hint) + '</div>' : '');
    }
  }

  function updateLineNums() {
    const ed = $('#roboCode'), box = $('#roboLineNums');
    if (!ed || !box) return;
    const n = ed.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= n; i++) html += String(i) + (i < n ? '\n' : '');
    box.textContent = html;
    box.scrollTop = ed.scrollTop;
  }

  function manual(ref, cmd) {
    const w = ensureWorld();
    const r = w.robots.filter(function (x) { return x.ref === ref; })[0];
    if (!r) return;
    cmd = ({ f: 'forward', b: 'backward', l: 'left', r: 'right', fr: 'forward', re: 'backward' })[cmd] || cmd;
    // Enquanto o usuário segura um botão, o comando manual manda: o loop do
    // firmware fica suspenso para não sobrescrever o motor a cada quadro.
    r.manualOverride = cmd !== 'stop';
    if (cmd === 'forward') r.setMotors(0.65, 0.65);
    else if (cmd === 'backward') r.setMotors(-0.6, -0.6);
    else if (cmd === 'left') r.setMotors(-0.55, 0.55);
    else if (cmd === 'right') r.setMotors(0.55, -0.55);
    else r.setMotors(0, 0);
    setStatus(r.ref + ': ' + ({ forward: 'frente', backward: 'ré', left: 'esquerda', right: 'direita', stop: 'parado' }[cmd] || cmd), '');
  }

  /* ---------- docks ---------- */
  /* ---------- tela de controle editável (botões do circuito) ---------- */
  // Nenhum botão da tela move o robô por conta própria: cada um precisa estar
  // ligado a uma chave/botão REAL do circuito (SW: par analógico, PIN: pino do
  // MCU, ENC: encoder). Sem chave ligada, o botão é decorativo e avisa.
  const CONTROL_DPAD = [
    { id: 'cmd-f', label: '▲', color: '#22d3ee', x: 38, y: 3, w: 58, h: 36, action: 'none', value: '' },
    { id: 'cmd-l', label: '◀', color: '#22d3ee', x: 20, y: 32, w: 58, h: 36, action: 'none', value: '' },
    { id: 'cmd-stop', label: '■', color: '#f87171', x: 38, y: 32, w: 58, h: 36, action: 'none', value: '' },
    { id: 'cmd-r', label: '▶', color: '#22d3ee', x: 56, y: 32, w: 58, h: 36, action: 'none', value: '' },
    { id: 'cmd-b', label: '▼', color: '#22d3ee', x: 38, y: 61, w: 58, h: 36, action: 'none', value: '' }
  ];

  function analogSwitchesOf(r) {
    return ((r && r.controls) || []).filter(function (c) {
      return c && c.kind === 'button' && c.analog && (c.refs || [c.ref]).filter(Boolean).length;
    });
  }

  function switchRefsFor(r, side, dir) {
    const out = [];
    analogSwitchesOf(r).forEach(function (c) {
      if (c.side !== side || Number(c.dir) !== Number(dir)) return;
      (c.refs || [c.ref]).forEach(function (ref) {
        if (ref && out.indexOf(ref) < 0) out.push(ref);
      });
    });
    return out;
  }

  // PWM/direção analógica: cada lado tem um par de botões por sentido.
  // Frente = frente-esquerda + frente-direita; esquerda = ré-esquerda + frente-direita.
  function autoBindControlButtons(r) {
    if (!r || !r.controlScreen) return 0;
    const sets = {
      'cmd-f': switchRefsFor(r, 'left', 1).concat(switchRefsFor(r, 'right', 1)),
      'cmd-b': switchRefsFor(r, 'left', -1).concat(switchRefsFor(r, 'right', -1)),
      'cmd-l': switchRefsFor(r, 'left', 1).concat(switchRefsFor(r, 'right', -1)),
      'cmd-r': switchRefsFor(r, 'left', -1).concat(switchRefsFor(r, 'right', 1))
    };
    let n = 0;
    (r.controlScreen.buttons || []).forEach(function (b) {
      if (b.action !== 'none' && b.action !== 'cmd') return;
      if (!sets[b.id]) return;
      const refs = sets[b.id].filter(function (v, i, a) { return a.indexOf(v) === i; });
      if (!refs.length) return;
      b.action = 'sw';
      b.value = refs.join(',');
      b.autoBound = true;
      n++;
    });
    return n;
  }

  function controlBindingExists(r, b) {
    if (!r || !b) return false;
    if (b.action === 'route') return true;
    const list = (r.controls || []);
    if (b.action === 'sw') {
      const refs = String(b.value || '').split(',').filter(Boolean);
      if (!refs.length) return false;
      const live = {};
      analogSwitchesOf(r).forEach(function (c) {
        (c.refs || [c.ref]).forEach(function (ref) { live[ref] = true; });
      });
      return refs.every(function (ref) { return !!live[ref]; });
    }
    if (b.action === 'pin') {
      return list.some(function (c) { return c.kind === 'button' && !c.analog && String(c.pin) === String(b.value); });
    }
    if (b.action === 'enc') {
      return list.some(function (c) { return c.kind === 'encoder' && String(c.ref) === String(b.value); });
    }
    return false;
  }

  function controlBindingText(r, b) {
    if (!b || b.action === 'none') return 'sem chave real ligada';
    if (b.action === 'route') return 'comando de modo';
    if (b.action === 'sw') return 'chave(s) ' + String(b.value || '').split(',').filter(Boolean).join(' + ');
    if (b.action === 'pin') return 'botão no pino ' + b.value;
    if (b.action === 'enc') return 'encoder ' + b.value;
    return b.action;
  }

  function detectedControls(r) {
    const out = [];
    const mods = (r && r.modules) || {};
    if (mods.line) out.push({ id: 'mode-linha', label: 'seguir linha', color: '#a78bfa', action: 'route', value: '/mode?m=linha' });
    if (mods.ultrasonic) out.push({ id: 'mode-desviar', label: 'desviar', color: '#a78bfa', action: 'route', value: '/mode?m=desviar' });
    if (mods.color) out.push({ id: 'mode-cor', label: 'procurar cor', color: '#fbbf24', action: 'route', value: '/mode?m=cor&c=1' });
    if (mods.ldr) out.push({ id: 'mode-luz', label: 'procurar luz', color: '#fbbf24', action: 'route', value: '/mode?m=luz' });
    if (mods.magnet) out.push({ id: 'mode-ima', label: 'campo B', color: '#fbbf24', action: 'route', value: '/mode?m=ima' });
    if (mods.pir || mods.ir || mods.sound) out.push({ id: 'mode-emissor', label: 'fonte emissora', color: '#fbbf24', action: 'route', value: '/mode?m=emissor' });
    if ((r && r.axes || []).length) out.push({ id: 'mode-scan', label: 'varrer eixos', color: '#4ade80', action: 'route', value: '/mode?m=scan' });
    out.push({ id: 'mode-manual', label: 'manual', color: '#8aa4bb', action: 'route', value: '/mode?m=manual' });
    const list = (r && r.controls) || [];
    list.forEach(function (c) {
      if (c.kind === 'button' && c.analog) {
        out.push({ id: 'sw-' + c.ref, label: c.name || c.ref, color: '#f472b6', action: 'sw', value: (c.refs || [c.ref]).join(',') });
      } else if (c.kind === 'button') {
        out.push({ id: 'pin-' + c.ref, label: c.name || c.ref, color: '#38bdf8', action: 'pin', value: c.pin });
      } else if (c.kind === 'encoder') {
        out.push({ id: 'enc-' + c.ref, label: 'encoder ' + c.ref, color: '#38bdf8', action: 'enc', value: c.ref });
      }
    });
    (r && r.axes || []).forEach(function (a) {
      out.push({ id: 'axis-' + a.ref, label: 'eixo ' + a.ref + ' 90°', color: '#4ade80', action: 'route', value: '/axis?id=' + a.ref + '&v=90' });
    });
    return out;
  }

  function layoutExtra(list, start) {
    // Controles detectados ficam em duas colunas na direita, sem cobrir o D-pad.
    let i = start || 0;
    list.forEach(function (b) {
      if (b.x !== undefined) return;
      b.w = 92; b.h = 26;
      b.x = i % 2 === 0 ? 66 : 82;
      b.y = 3 + Math.floor(i / 2) * 21;
      i++;
    });
  }

  function resetControlScreen(r) {
    const buttons = CONTROL_DPAD.map(function (b) { return Object.assign({}, b); });
    r.controlScreen = { buttons: buttons };
    autoBindControlButtons(r);
    const extra = detectedControls(r);
    extra.forEach(function (b) {
      buttons.push(Object.assign({}, b));
    });
    layoutExtra(buttons.slice(5), 0);
    return r.controlScreen;
  }

  function ensureControlScreen(r) {
    if (!r) return null;
    if (!r.controlScreen || !Array.isArray(r.controlScreen.buttons) || !r.controlScreen.buttons.length) resetControlScreen(r);
    const cs = r.controlScreen;
    let upgraded = false;
    // Telas antigas podiam ter botões "cmd" que moviam o robô sem nenhuma
    // chave no circuito. Eles viram botões reais (ou ficam sem ligação).
    cs.buttons.forEach(function (b) {
      if (b.action === 'cmd') { b.action = 'none'; b.value = ''; b.autoBound = false; upgraded = true; }
      if ((b.action === 'sw' || b.action === 'pin' || b.action === 'enc') && !controlBindingExists(r, b)) {
        b.action = 'none'; b.value = ''; b.autoBound = false; upgraded = true;
      }
    });
    if (upgraded) autoBindControlButtons(r);
    // Telas antigas podiam ter botões detectados sem posição: recoloca.
    let i = 0;
    cs.buttons.forEach(function (b) {
      if (/^cmd-/.test(b.id)) return;
      if (!isFinite(b.x) || !isFinite(b.y)) {
        b.w = b.w || 92; b.h = b.h || 26;
        b.x = i % 2 === 0 ? 66 : 82;
        b.y = 3 + Math.floor(i / 2) * 21;
      }
      i++;
    });
    return cs;
  }

  function addDetectedControls(r) {
    const cs = ensureControlScreen(r);
    const have = {};
    cs.buttons.forEach(function (b) { have[b.id] = true; });
    const add = detectedControls(r).filter(function (b) { return !have[b.id]; });
    const extras = cs.buttons.filter(function (b) { return !/^cmd-/.test(b.id); }).length;
    add.forEach(function (b) { cs.buttons.push(b); });
    layoutExtra(add, extras);
    // Aproveita as chaves recém-detectadas para ligar as setas que estavam soltas.
    const bound = autoBindControlButtons(r);
    return { added: add.length, bound: bound };
  }

  function routeRobot(r, path) {
    if (!r || !path) return null;
    const w = ensureWorld();
    const ip = r.rt && r.rt.wifi && r.rt.wifi.ip;
    if (ip && w.net) {
      try { return w.net.httpSync({ url: 'http://' + ip + path, fromIp: '192.168.4.2' }); } catch (e) {}
    }
    return null;
  }

  function ensureRunning() {
    if (UI.running) return;
    const w = ensureWorld();
    UI.running = true;
    w.running = true;
    const btn = $('#roboRun');
    if (btn) { btn.textContent = 'Pausar'; btn.classList.remove('primary'); }
  }

  function controlDown(r, b) {
    if (!r || !b) return;
    if (b.action === 'none' || !controlBindingExists(r, b)) {
      setStatus('"' + (b.label || b.id) + '" não está ligado a nenhuma chave real do circuito. ' +
        'Coloque um botão/chave no circuito (ligado à bateria/motor ou a um pino do MCU) e escolha-o na ação do botão.', 'warn');
      return;
    }
    if (b.action === 'route') {
      const res = routeRobot(r, b.value);
      setStatus(res && res.status < 400 ? r.ref + ' · ' + controlBindingText(r, b) : 'Sem WebServer ativo para este comando — compile o firmware com Wi-Fi.', res && res.status < 400 ? 'ok' : 'warn');
      return;
    }
    ensureRunning();
    if (b.action === 'pin') r.inputs[b.value] = 1;
    else if (b.action === 'sw') String(b.value || '').split(',').filter(Boolean).forEach(function (ref) { r.inputs['SW:' + ref] = 1; });
    else if (b.action === 'enc') r.inputs['ENC:' + b.value] = 1;
    setStatus(r.ref + ': ' + (b.label || b.id) + ' — ' + controlBindingText(r, b), '');
  }

  function controlUp(r, b) {
    if (!r || !b) return;
    if (b.action === 'pin') r.inputs[b.value] = 0;
    else if (b.action === 'sw') String(b.value || '').split(',').filter(Boolean).forEach(function (ref) { r.inputs['SW:' + ref] = 0; });
    else if (b.action === 'enc') r.inputs['ENC:' + b.value] = 0;
  }

  function controlActionOptions(r) {
    // Nada de "mover" direto: só o que realmente existe no circuito.
    const opts = [['none', 'nenhuma — botão sem ligação real']];
    detectedControls(r).forEach(function (b) {
      if (b.action === 'route') opts.push([b.action + '|' + b.value, b.label]);
      else if (b.action === 'pin') opts.push(['pin|' + b.value, 'botão ' + b.label + ' (pino ' + b.value + ')']);
      else if (b.action === 'sw') opts.push(['sw|' + b.value, 'chave ' + b.label + ' (' + String(b.value).split(',').join('+') + ')']);
      else if (b.action === 'enc') opts.push(['enc|' + b.value, 'encoder ' + b.value]);
    });
    return opts;
  }

  function renderControlInspector(r, b) {
    const box = $('#roboControlInspector');
    if (!box) return;
    if (!b) {
      box.innerHTML = '<div class="robo-control-empty">Clique num botão para editar o texto, a cor e a ligação real. Arraste para reposicionar. ' +
        'Só funciona ligado a uma chave do circuito — igual ao controle físico.</div>';
      return;
    }
    const opts = controlActionOptions(r);
    const cur = b.action + '|' + b.value;
    const bound = b.action !== 'none' && controlBindingExists(r, b);
    let html = '<label>texto <input class="input" id="ctlLabel" maxlength="18" value="' + esc(b.label) + '"></label>';
    html += '<div class="ctl-symbols" title="Clique para escrever no botão">' +
      ['▲', '▼', '◀', '▶', '■', '●', '⏻', '↑', '↓', '←', '→', '↺', '↻', '+', '−'].map(function (s) {
        return '<button type="button" data-sym="' + s + '">' + s + '</button>';
      }).join('') + '</div>';
    html += '<label>cor <input type="color" id="ctlColor" value="' + esc(/^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#22d3ee') + '"></label>';
    html += '<label>ligação real <select class="input select" id="ctlAction">' + opts.map(function (o) {
      return '<option value="' + esc(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('') + '</select></label>';
    html += '<div class="robo-control-bind ' + (bound ? 'ok' : 'warn') + '">' +
      (bound ? '✓ ' + esc(controlBindingText(r, b)) : '⚠ ' + esc(controlBindingText(r, b))) + '</div>';
    html += '<div class="robo-muted">' + esc(b.id) + ' · ' + Math.round(b.x) + '%, ' + Math.round(b.y) + '%</div>';
    html += '<div class="robo-control-actions"><button class="btn small ghost" id="ctlDel">apagar botão</button></div>';
    box.innerHTML = html;
    const label = $('#ctlLabel'), color = $('#ctlColor'), action = $('#ctlAction');
    if (label) label.addEventListener('input', function () { b.label = label.value; renderControlStage(r); });
    const GLYPHS = '▲▼◀▶■●⏻↑↓←→↺↻+−';
    box.querySelectorAll('[data-sym]').forEach(function (symBtn) {
      symBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
      symBtn.addEventListener('click', function () {
        const sym = symBtn.getAttribute('data-sym') || '';
        let v = b.label || '';
        if (v.length === 1 && GLYPHS.indexOf(v) >= 0) v = '';
        const el = $('#ctlLabel');
        let at = v.length;
        if (el && document.activeElement === el && el.selectionStart !== null && el.selectionStart !== undefined) {
          at = el.selectionStart;
          v = v.slice(0, at) + sym + v.slice(el.selectionEnd);
        } else {
          v = v + sym;
        }
        v = v.slice(0, 18);
        b.label = v;
        if (el) {
          el.value = v;
          try { el.focus(); el.setSelectionRange(at + sym.length, at + sym.length); } catch (err) {}
        }
        renderControlStage(r);
      });
    });
    if (color) color.addEventListener('input', function () { b.color = color.value; renderControlStage(r); });
    if (action) action.addEventListener('change', function () {
      const parts = action.value.split('|');
      b.action = parts[0]; b.value = parts.slice(1).join('|');
      b.autoBound = false;
      renderControlStage(r);
      renderControlInspector(r, b);
      if (b.action === 'none') setStatus('Botão "' + b.label + '" sem ligação real — não aciona o robô.', 'warn');
      renderList();
    });
    const del = $('#ctlDel');
    if (del) del.addEventListener('click', function () {
      const cs = ensureControlScreen(r);
      cs.buttons = cs.buttons.filter(function (x) { return x.id !== b.id; });
      UI.ctlSel = null;
      renderControlDock();
      renderList();
    });
  }

  function renderControlStage(r) {
    const stage = $('#roboControlStage');
    if (!stage) return;
    const cs = ensureControlScreen(r);
    if (!cs) { stage.innerHTML = ''; return; }
    stage.innerHTML = cs.buttons.map(function (b) {
      const col = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : '#22d3ee';
      const bound = b.action !== 'none' && controlBindingExists(r, b);
      return '<button class="robo-control-btn' + (bound ? '' : ' unbound') + (UI.ctlSel === b.id ? ' sel' : '') + '" data-ctl="' + esc(b.id) + '"' +
        ' title="' + esc(controlBindingText(r, b)) + '"' +
        ' style="left:' + b.x + '%;top:' + b.y + '%;width:' + b.w + 'px;height:' + b.h + 'px;background:' + col + '">' +
        esc(b.label) + '</button>';
    }).join('');
  }

  function renderControlDock() {
    const r = selectedRobot();
    if (!r) {
      const stage = $('#roboControlStage');
      if (stage) stage.innerHTML = '<div class="robo-control-empty">Adicione um robô para montar a tela de controle.</div>';
      const insp = $('#roboControlInspector');
      if (insp) insp.innerHTML = '';
      return;
    }
    ensureControlScreen(r);
    const link = $('#roboControlLink');
    if (link) link.textContent = 'Controle: ' + controlLinkLabel(r);
    const warn = $('#roboControlWarn');
    if (warn) {
      const reals = (r.controls || []).filter(function (c) {
        return c.kind === 'button' || c.kind === 'encoder' || c.kind === 'pot';
      }).length;
      if (!reals) {
        warn.hidden = false;
        warn.innerHTML = '<b>Sem chaves reais no circuito.</b> Os botões desta tela não movem o robô. ' +
          'Coloque botões no circuito (ligados à bateria/motor ou a um pino do MCU), volte ao circuito e use ' +
          '<b>detectar do circuito</b> — ou escolha a ligação no inspetor de cada botão.';
      } else {
        warn.hidden = false;
        const unbound = (r.controlScreen.buttons || []).filter(function (b) { return b.action === 'none' && /^cmd-/.test(b.id); }).length;
        if (unbound) {
          warn.innerHTML = '<b>' + unbound + ' direção(ões) sem ligação.</b> Ligue cada seta a uma chave real do circuito no inspetor.';
        } else {
          warn.hidden = true;
          warn.innerHTML = '';
        }
      }
    }
    renderControlStage(r);
    const sel = (r.controlScreen.buttons || []).filter(function (b) { return b.id === UI.ctlSel; })[0];
    renderControlInspector(r, sel || null);
  }

  function bindControlDock() {
    const stage = $('#roboControlStage');
    if (stage && !stage._ctlBound) {
      stage._ctlBound = true;
      let drag = null;
      stage.addEventListener('pointerdown', function (e) {
        const el = e.target && e.target.closest ? e.target.closest('[data-ctl]') : null;
        const r = selectedRobot();
        if (!el || !r) return;
        const cs = ensureControlScreen(r);
        const b = cs.buttons.filter(function (x) { return x.id === el.dataset.ctl; })[0];
        if (!b) return;
        const rect = stage.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        const ox = e.clientX - box.left, oy = e.clientY - box.top;
        UI.ctlSel = b.id;
        renderControlStage(r);
        renderControlInspector(r, b);
        const live = stage.querySelector('[data-ctl="' + b.id + '"]') || el;
        drag = { el: live, b: b, r: r, rect: rect, sx: e.clientX, sy: e.clientY, ox: ox, oy: oy, moved: false };
        try { live.setPointerCapture(e.pointerId); } catch (err) {}
        controlDown(r, b);
        live.classList.add('on');
        e.preventDefault();
      });
      stage.addEventListener('pointermove', function (e) {
        if (!drag) return;
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) > 3) {
          drag.moved = true;
          drag.el.classList.add('drag');
          controlUp(drag.r, drag.b);
        }
        if (!drag.moved) return;
        drag.b.x = clamp((e.clientX - drag.rect.left - drag.ox) / drag.rect.width * 100, 0, 96);
        drag.b.y = clamp((e.clientY - drag.rect.top - drag.oy) / drag.rect.height * 100, 0, 90);
        drag.el.style.left = drag.b.x + '%';
        drag.el.style.top = drag.b.y + '%';
      });
      const end = function () {
        if (!drag) return;
        if (!drag.moved) controlUp(drag.r, drag.b);
        drag.el.classList.remove('on', 'drag');
        if (drag.moved) { renderControlInspector(drag.r, drag.b); renderList(); }
        drag = null;
      };
      stage.addEventListener('pointerup', end);
      stage.addEventListener('pointercancel', end);
    }
    const add = $('#roboControlAdd');
    if (add && !add._ctlBound) {
      add._ctlBound = true;
      add.addEventListener('click', function () {
        const r = selectedRobot();
        if (!r) return;
        const cs = ensureControlScreen(r);
        const b = { id: 'custom-' + Date.now().toString(36), label: 'novo', color: '#22d3ee', action: 'none', value: '', x: 4, y: 76, w: 62, h: 26 };
        cs.buttons.push(b);
        layoutExtra([b], cs.buttons.length - 1);
        b.x = 4; b.y = 76;
        UI.ctlSel = b.id;
        renderControlDock();
        renderList();
      });
    }
    const auto = $('#roboControlAuto');
    if (auto && !auto._ctlBound) {
      auto._ctlBound = true;
      auto.addEventListener('click', function () {
        const r = selectedRobot();
        if (!r) return;
        const n = addDetectedControls(r);
        renderControlDock();
        renderList();
        setStatus(n.added ? n.added + ' controle(s) detectado(s) no circuito' + (n.bound ? ' — ' + n.bound + ' seta(s) ligada(s)' : '') + '.' :
          (n.bound ? n.bound + ' seta(s) ligada(s) às chaves do circuito.' : 'Todos os controles do circuito já estão na tela.'), (n.added || n.bound) ? 'ok' : '');
      });
    }
    const reset = $('#roboControlReset');
    if (reset && !reset._ctlBound) {
      reset._ctlBound = true;
      reset.addEventListener('click', function () {
        const r = selectedRobot();
        if (!r) return;
        UI.ctlSel = null;
        resetControlScreen(r);
        renderControlDock();
        renderList();
        setStatus('Tela de controle no layout padrão.', 'ok');
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* o que este robô realmente tem                                        */
  /* ------------------------------------------------------------------ */
  const DOCK_KEYS = ['scope', 'serial', 'web', 'wifi', 'ir', 'songs', 'board', 'control'];

  function robotMotorized(r) {
    const hw = r && r.hardware;
    if (!hw) return false;
    return !!((hw.channels && hw.channels.length) || (hw.motors && hw.motors.length));
  }

  // A página web só existe se o programa realmente sobe um servidor HTTP.
  function programHasWeb(r) {
    if (!r) return false;
    if (r.webHtml) return true;
    const code = codeForRobot(r);
    return /WebServer\s+[\w$]+\s*\(|server\.on\s*\(|server\.begin\s*\(|R"HTML\(/.test(code);
  }

  // Como o robô é comandado: página web (Wi-Fi), controle IR, painel/placa
  // física ou nenhum (só autônomo).
  function controlModeOf(r) {
    if (!r) return 'none';
    const hw = r.hardware || {};
    const allowed = availableControlModes(hw);
    if (r.controlMode) return allowed.indexOf(r.controlMode) >= 0 ? r.controlMode : defaultControlMode(hw);
    return defaultControlMode(hw);
  }

  function robotCaps(r) {
    const hw = (r && r.hardware) || null;
    const mode = controlModeOf(r);
    const web = !!(hw && hw.network) && programHasWeb(r);
    const control = robotMotorized(r) && (mode === 'board' || (mode === 'wifi' && !web));
    return {
      scope: !!r,
      serial: !!r,
      board: !!hw,
      web: web,
      wifi: !!(hw && hw.network),
      control: control,
      ir: !!(r && r.has && r.has('ir')),
      songs: !!(r && r.has && r.has('speaker'))
    };
  }

  function dockCaps() {
    return robotCaps(selectedRobot());
  }

  function refreshDockTabs() {
    const caps = dockCaps();
    $$('.robo-overlay-tabs button').forEach(function (b) {
      b.hidden = caps[b.dataset.rdock] === false;
    });
    // o painel aberto deixou de existir (trocou de robô/circuito): abre o
    // osciloscópio em vez de deixar a área do dock vazia e ambígua
    if (UI.dock && caps[UI.dock] === false) showDock('scope');
  }

  function showDock(name) {
    const caps = dockCaps();
    if (name && caps[name] === false) name = 'scope';
    UI.dock = name;
    $$('.robo-overlay-tabs button').forEach(function (b) {
      b.hidden = caps[b.dataset.rdock] === false;
      b.classList.toggle('on', b.dataset.rdock === name);
    });
    DOCK_KEYS.forEach(function (k) {
      const el = $('#roboDock' + k.charAt(0).toUpperCase() + k.slice(1));
      if (el) el.hidden = k !== name;
    });
    if (name === 'scope') drawScope();
    if (name === 'serial') renderSerial();
    if (name === 'wifi') renderWifi();
    if (name === 'web') renderWebDock();
    if (name === 'songs') renderSongs();
    if (name === 'board') renderBoardDock();
    if (name === 'control') { bindControlDock(); renderControlDock(); }
    if (name) placeDock(name, $('#roboDock' + name.charAt(0).toUpperCase() + name.slice(1)));
  }

  /* ---------- painéis flutuantes (mover, redimensionar, trocar de lugar) ---------- */
  const DOCK_TITLES = {
    scope: 'Osciloscópio', serial: 'Serial', web: 'Web', wifi: 'Wi-Fi',
    board: 'Placa 3D', control: 'Controle', ir: 'Controle IR', songs: 'Música'
  };
  const DOCK_LAYOUT_KEY = 'circolab.robotDocks.v1';
  const DOCK_ORDER_KEY = 'circolab.robotTabs.v1';

  function readStore(key, fallback) {
    try {
      const raw = global.localStorage && global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function writeStore(key, value) {
    try { if (global.localStorage) global.localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
  }

  function dockEl(key) {
    return $('#roboDock' + key.charAt(0).toUpperCase() + key.slice(1));
  }
  function dockWrap() { return $('.robo-canvas-wrap'); }

  function defaultDockRect(wrap, key) {
    // janela de tamanho confortável (não ocupa a largura toda) para poder ser
    // arrastada em qualquer direção desde o primeiro uso. A Placa 3D tem
    // sensores, eixos e o "adicionar", então abre mais alta.
    const w = Math.max(300, Math.min(760, (wrap.clientWidth || 800) - 16));
    const wh = wrap.clientHeight || 500;
    const h = key === 'board' ? Math.max(300, Math.min(540, Math.round(wh * 0.64))) : 200;
    return { left: 8, top: Math.max(8, wh - h - 8), width: w, height: h };
  }

  function clampDockRect(rect, wrap) {
    const ww = wrap.clientWidth || 800, wh = wrap.clientHeight || 500;
    const width = Math.max(240, Math.min(rect.width || 400, ww - 8));
    const height = Math.max(120, Math.min(rect.height || 200, wh - 8));
    return {
      left: Math.max(4, Math.min(rect.left || 4, ww - width - 4)),
      top: Math.max(4, Math.min(rect.top || 4, wh - height - 4)),
      width: width, height: height
    };
  }

  function applyDockRect(el, rect) {
    el.style.left = Math.round(rect.left) + 'px';
    el.style.top = Math.round(rect.top) + 'px';
    el.style.width = Math.round(rect.width) + 'px';
    el.style.height = Math.round(rect.height) + 'px';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
  }

  function bringDockFront(el) {
    if (!el) return;
    UI.dockZ = Math.min(39, (UI.dockZ || 10) + 1);
    el.style.zIndex = String(UI.dockZ);
  }

  function placeDock(key, el) {
    if (!el) return;
    const wrap = dockWrap();
    if (!wrap || !wrap.clientWidth) return;
    bindDockFloat(key, el);
    const saved = (UI.dockLayouts || {})[key];
    const rect = clampDockRect(saved || defaultDockRect(wrap, key), wrap);
    el.classList.add('robo-float');
    applyDockRect(el, rect);
  }

  function saveDockLayout(key, el) {
    if (!el) return;
    UI.dockLayouts = UI.dockLayouts || {};
    const wrap = dockWrap();
    if (!wrap) return;
    // offsets inteiros: o mesmo número que o usuário vê, sem deriva de subpixel
    UI.dockLayouts[key] = clampDockRect({
      left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight
    }, wrap);
    writeStore(DOCK_LAYOUT_KEY, UI.dockLayouts);
  }

  function resetDockLayout(key, el) {
    if (!el) return;
    UI.dockLayouts = UI.dockLayouts || {};
    delete UI.dockLayouts[key];
    writeStore(DOCK_LAYOUT_KEY, UI.dockLayouts);
    const wrap = dockWrap();
    if (wrap) applyDockRect(el, clampDockRect(defaultDockRect(wrap, key), wrap));
    bringDockFront(el);
    setStatus((DOCK_TITLES[key] || key) + ' voltou ao lugar padrão.', 'ok');
  }

  function dockBar(key, el) {
    let bar = el.querySelector('.robo-dock-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'robo-dock-bar';
      bar.innerHTML = '<b>' + esc(DOCK_TITLES[key] || key) + '</b><span style="flex:1"></span>';
      el.insertBefore(bar, el.firstChild);
    }
    bar.classList.add('robo-dock-drag');
    bar.title = 'Arraste para mover este painel · use o canto para redimensionar';
    if (!bar.querySelector('[data-dock-home]')) {
      const home = document.createElement('button');
      home.type = 'button';
      home.className = 'btn small ghost robo-dock-home';
      home.setAttribute('data-dock-home', '1');
      home.title = 'Voltar ao tamanho e à posição padrão';
      home.textContent = 'encaixar';
      home.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      home.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        resetDockLayout(key, el);
      });
      bar.appendChild(home);
    }
    return bar;
  }

  function bindDockFloat(key, el) {
    if (!el || el._floatBound) return;
    el._floatBound = true;
    const bar = dockBar(key, el);
    bar.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest('button,input,select,textarea,a,label')) return;
      startDockGesture(e, key, el, 'move');
    });
    if (!el.querySelector('.robo-dock-grip')) {
      const grip = document.createElement('span');
      grip.className = 'robo-dock-grip';
      grip.title = 'Arraste para redimensionar este painel';
      el.appendChild(grip);
      grip.addEventListener('pointerdown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        startDockGesture(e, key, el, 'resize');
      });
    }
    el.addEventListener('pointerdown', function () { bringDockFront(el); }, true);
  }

  function startDockGesture(e, key, el, mode) {
    const wrap = dockWrap();
    if (!wrap) return;
    el.classList.add('robo-float');
    const wr = wrap.getBoundingClientRect();
    const br = el.getBoundingClientRect();
    const box = {
      left: br.left - wr.left, top: br.top - wr.top,
      width: br.width, height: br.height
    };
    applyDockRect(el, box);
    bringDockFront(el);
    el.classList.add('robo-dragging');
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    function onMove(ev) {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 2) return;
      moved = true;
      ev.preventDefault();
      const next = Object.assign({}, box);
      if (mode === 'move') {
        next.left = box.left + dx;
        next.top = box.top + dy;
      } else {
        next.width = box.width + dx;
        next.height = box.height + dy;
      }
      const clamped = clampDockRect(next, wrap);
      next.left = clamped.left; next.top = clamped.top;
      next.width = clamped.width; next.height = clamped.height;
      applyDockRect(el, next);
    }
    function onUp() {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp, true);
      document.removeEventListener('pointercancel', onUp, true);
      el.classList.remove('robo-dragging');
      if (moved) {
        saveDockLayout(key, el);
        setStatus((DOCK_TITLES[key] || key) + ': painel em ' + Math.round(el.offsetLeft) + ',' + Math.round(el.offsetTop) +
          ' · ' + Math.round(el.offsetWidth) + '×' + Math.round(el.offsetHeight) + ' px — arraste a barra para mover, o canto para redimensionar.', '');
      }
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp, true);
    document.addEventListener('pointercancel', onUp, true);
  }

  function applyTabOrder() {
    const box = $('.robo-overlay-tabs');
    if (!box) return;
    const order = readStore(DOCK_ORDER_KEY, null);
    if (!Array.isArray(order) || !order.length) return;
    const map = {};
    $$('.robo-overlay-tabs button').forEach(function (b) { map[b.dataset.rdock] = b; });
    order.forEach(function (key) { if (map[key]) box.appendChild(map[key]); });
    Object.keys(map).forEach(function (key) { if (order.indexOf(key) < 0) box.appendChild(map[key]); });
  }

  function bindFloatingDocks() {
    if (UI.floatBound) return;
    UI.floatBound = true;
    UI.dockLayouts = readStore(DOCK_LAYOUT_KEY, {}) || {};
    UI.dockZ = 10;
    // cada painel ganha barra de arraste, alça de tamanho e botão "encaixar"
    DOCK_KEYS.forEach(function (key) { bindDockFloat(key, dockEl(key)); });
    // arrastar as abas troca a ordem dos painéis
    $$('.robo-overlay-tabs button').forEach(function (b) {
      b.draggable = true;
      b.title = 'Clique para abrir · arraste para trocar a ordem das abas';
      b.addEventListener('dragstart', function (e) {
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', b.dataset.rdock); } catch (err) {} }
        UI.tabDrag = b;
      });
      b.addEventListener('dragover', function (e) { if (UI.tabDrag && UI.tabDrag !== b) e.preventDefault(); });
      b.addEventListener('drop', function (e) {
        e.preventDefault();
        if (!UI.tabDrag || UI.tabDrag === b) return;
        const box = b.parentNode;
        // Arrastar A sobre B coloca A no lugar de B: se A vem antes, desce para
        // depois de B; se vem depois, sobe para antes. Assim qualquer aba pode
        // trocar de lugar, não só as que já estão à direita.
        const dragBefore = !!(UI.tabDrag.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        box.insertBefore(UI.tabDrag, dragBefore ? b.nextSibling : b);
        const order = Array.prototype.map.call(box.querySelectorAll('button'), function (x) { return x.dataset.rdock; });
        writeStore(DOCK_ORDER_KEY, order);
        UI.tabDrag = null;
        setStatus('Abas reordenadas.', 'ok');
      });
      b.addEventListener('dragend', function () { UI.tabDrag = null; });
    });
    applyTabOrder();
    // mantém os painéis dentro da área quando a janela muda de tamanho
    const wrap = dockWrap();
    if (wrap && global.ResizeObserver && !UI.dockRO) {
      UI.dockRO = new ResizeObserver(function () {
        DOCK_KEYS.forEach(function (key) {
          const el = dockEl(key);
          if (!el || el.hidden || el.classList.contains('robo-dragging')) return;
          const saved = (UI.dockLayouts || {})[key];
          if (!saved) return;
          applyDockRect(el, clampDockRect(saved, wrap));
        });
      });
      UI.dockRO.observe(wrap);
    }
  }

  /* ---------- osciloscópio: catálogo de sinais medíveis ---------- */
  const SCOPE_META = {
    lineC: { label: 'Linha centro', short: 'linha C', min: 0, max: 100, color: '#fbbf24', unit: '%', digits: 0 },
    lineL: { label: 'Linha esquerda', short: 'linha E', min: 0, max: 100, color: '#f87171', unit: '%', digits: 0 },
    lineR: { label: 'Linha direita', short: 'linha D', min: 0, max: 100, color: '#34d399', unit: '%', digits: 0 },
    distance: { label: 'Distância ultrassônica', short: 'ultrassom', min: 0, max: 200, color: '#38bdf8', unit: ' cm', digits: 0 },
    light: { label: 'Luz (LDR)', short: 'LDR', min: 0, max: 160, color: '#facc15', unit: '%', digits: 0 },
    left: { label: 'PWM motor esquerdo', short: 'PWM E', min: -1, max: 1, color: '#22d3ee', unit: '', digits: 2 },
    right: { label: 'PWM motor direito', short: 'PWM D', min: -1, max: 1, color: '#a78bfa', unit: '', digits: 2 },
    speed: { label: 'Velocidade', short: 'velocidade', min: -0.5, max: 0.5, color: '#5eead4', unit: ' m/s', digits: 2 },
    omega: { label: 'Rotação (giro)', short: 'giro', min: -8, max: 8, color: '#c084fc', unit: ' rad/s', digits: 2 },
    heading: { label: 'Direção (heading)', short: 'direção', min: 0, max: 360, color: '#fb923c', unit: '°', digits: 0 },
    odom: { label: 'Odômetro', short: 'odômetro', min: 0, max: 0, auto: true, color: '#4ade80', unit: ' m', digits: 2 },
    battery: { label: 'Bateria', short: 'bateria', min: 3.2, max: 4.3, color: '#22c55e', unit: ' V', digits: 2 },
    current: { label: 'Corrente dos motores', short: 'corrente', min: 0, max: 2, color: '#ef4444', unit: ' A', digits: 2 },
    pir: { label: 'Presença (PIR)', short: 'PIR', min: 0, max: 1, color: '#f472b6', unit: '', digits: 0 },
    temperature: { label: 'Temperatura', short: 'temp.', min: -10, max: 60, color: '#f97316', unit: ' °C', digits: 1 },
    humidity: { label: 'Umidade', short: 'umidade', min: 0, max: 100, color: '#60a5fa', unit: '%', digits: 0 },
    pressure: { label: 'Pressão', short: 'pressão', min: 950, max: 1050, color: '#818cf8', unit: ' hPa', digits: 0 },
    magnet: { label: 'Campo magnético', short: 'campo B', min: 0, max: 100, color: '#e879f9', unit: ' mT', digits: 1 },
    sound: { label: 'Som (KY-038)', short: 'som', min: 0, max: 120, color: '#eab308', unit: ' dB', digits: 0 },
    color: { label: 'Cor lida (índice)', short: 'cor', min: 0, max: 4, color: '#fb7185', unit: '', digits: 0 },
    ir: { label: 'Controle IR', short: 'IR', min: 0, max: 1, color: '#fca5a5', unit: '', digits: 0 },
    servo: { label: 'Ângulo do servo', short: 'servo', min: 0, max: 180, color: '#2dd4bf', unit: '°', digits: 0 },
    ledR: { label: 'LED RGB vermelho', short: 'LED R', min: 0, max: 255, color: '#ef4444', unit: '', digits: 0 },
    ledG: { label: 'LED RGB verde', short: 'LED G', min: 0, max: 255, color: '#22c55e', unit: '', digits: 0 },
    ledB: { label: 'LED RGB azul', short: 'LED B', min: 0, max: 255, color: '#3b82f6', unit: '', digits: 0 }
  };
  const SCOPE_ORDER = ['lineC', 'lineL', 'lineR', 'distance', 'light', 'left', 'right', 'speed', 'omega', 'heading', 'odom',
    'battery', 'current', 'temperature', 'humidity', 'pressure', 'magnet', 'sound', 'pir', 'color', 'ir', 'servo', 'ledR', 'ledG', 'ledB'];
  const SCOPE_KEY = 'circuitolab.robot.scope';
  const SCOPE_DEFAULT = ['lineC', 'distance', 'left'];
  const SCOPE_MAX = 8;

  function scopeKeys() {
    if (!Array.isArray(UI.scopeChannels)) {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(SCOPE_KEY) || 'null'); } catch (e) { saved = null; }
      UI.scopeChannels = Array.isArray(saved) ? saved.filter(function (k) { return !!SCOPE_META[k]; }) : SCOPE_DEFAULT.slice();
    }
    return UI.scopeChannels;
  }

  function scopeSave() {
    try { localStorage.setItem(SCOPE_KEY, JSON.stringify(scopeKeys())); } catch (e) { /* modo privado */ }
  }

  function scopeFmt(key, v) {
    const m = SCOPE_META[key] || {};
    if (v === undefined || v === null || !isFinite(v)) return '—';
    const n = Number(v);
    return (m.digits === 0 ? String(Math.round(n)) : n.toFixed(m.digits === undefined ? 2 : m.digits)) + (m.unit || '');
  }

  function renderScopeChips() {
    const box = $('#scopeChips');
    if (!box) return;
    const keys = scopeKeys();
    box.innerHTML = keys.map(function (k) {
      const m = SCOPE_META[k];
      return '<span class="robo-scope-chip" data-scope-key="' + esc(k) + '" title="' + esc(m.label) + '">' +
        '<i class="robo-scope-dot" style="background:' + m.color + '"></i><b>' + esc(m.short || m.label) + '</b>' +
        '<span class="val" data-scope-val="' + esc(k) + '">—</span>' +
        '<span class="x" data-scope-del="' + esc(k) + '" title="Remover ' + esc(m.label) + '">×</span></span>';
    }).join('');
    updateScopeChips();
  }

  function updateScopeChips() {
    const r = scopeRobotObj();
    const last = r && r.scope.length ? r.scope[r.scope.length - 1] : null;
    $$('#scopeChips [data-scope-val]').forEach(function (el) {
      const k = el.getAttribute('data-scope-val');
      el.textContent = last ? scopeFmt(k, last[k]) : '—';
    });
  }

  function addScopeChannel(k) {
    if (!SCOPE_META[k]) return false;
    const keys = scopeKeys();
    UI.scopeChannel = k;
    if (keys.indexOf(k) >= 0) return false;
    if (keys.length >= SCOPE_MAX) { setStatus('O osciloscópio mostra até ' + SCOPE_MAX + ' sinais. Remova um para adicionar outro.', 'warn'); return false; }
    keys.push(k);
    scopeSave();
    renderScopeChips();
    return true;
  }

  function scopeRobotObj() {
    const w = ensureWorld();
    let r = w.robots.filter(function (x) { return x.ref === UI.scopeRobot; })[0];
    if (!r) {
      r = w.robots.filter(function (x) { return x.ref === UI.selected; })[0] || w.robots[0] || null;
      if (r) UI.scopeRobot = r.ref;
    }
    return r;
  }

  function renderScopeSelect() {
    const w = ensureWorld();
    const sel = $('#scopeRobot');
    if (!sel) return;
    if (!scopeRobotObj()) return;
    sel.innerHTML = w.robots.map(function (r) {
      return '<option value="' + esc(r.ref) + '"' + (r.ref === UI.scopeRobot ? ' selected' : '') + '>' + esc(r.name) + '</option>';
    }).join('');
    const ch = $('#scopeChannel');
    if (ch) {
      ch.innerHTML = '<option value="">+ sinal…</option>' + SCOPE_ORDER.map(function (k) {
        return '<option value="' + k + '">' + esc(SCOPE_META[k].label) + '</option>';
      }).join('');
      ch.value = '';
    }
    const keys = scopeKeys();
    if (!UI.scopeChannel || keys.indexOf(UI.scopeChannel) < 0) UI.scopeChannel = keys[0] || null;
    renderScopeChips();
  }

  function drawScope() {
    const cv = $('#roboScopeCanvas');
    if (!cv || !cv.getContext) return;
    const dpr = global.devicePixelRatio || 1;
    const rect = cv.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width * dpr)), h = Math.max(80, Math.round(rect.height * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#071019';
    ctx.fillRect(0, 0, w, h);
    const read = $('#scopeReadout');
    const keys = scopeKeys();
    if (!keys.length) {
      ctx.fillStyle = 'rgba(140,170,195,0.65)';
      ctx.font = Math.round(10 * dpr) + 'px system-ui';
      ctx.fillText('Sem sinal. Escolha o que medir no seletor "+ sinal…".', 10 * dpr, 24 * dpr);
      if (read) read.textContent = 'sem sinal';
      return;
    }
    const r = scopeRobotObj();
    if (!r) return;
    // grade vertical comum a todas as faixas
    ctx.strokeStyle = 'rgba(80,110,140,0.18)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const x = Math.round(w * i / 8) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    const data = r.scope.slice(-240);
    const last = data.length ? data[data.length - 1] : null;
    const top = 3 * dpr, bottom = h - 3 * dpr;
    const laneH = (bottom - top) / keys.length;
    keys.forEach(function (key, i) {
      const m = SCOPE_META[key] || { label: key, short: key, min: 0, max: 100, color: '#22d3ee', unit: '', digits: 2 };
      const y0 = top + i * laneH + 1.5 * dpr;
      const y1 = y0 + laneH - 3 * dpr;
      if (i > 0) {
        ctx.strokeStyle = 'rgba(80,110,140,0.22)';
        ctx.beginPath(); ctx.moveTo(0, Math.round(y0) + 0.5); ctx.lineTo(w, Math.round(y0) + 0.5); ctx.stroke();
      }
      // escala: fixa por grandeza; odômetro cresce junto com o robô
      let lo = m.min, hi = m.max;
      if (m.auto) {
        lo = Infinity; hi = -Infinity;
        data.forEach(function (d) {
          const v = Number(d[key]);
          if (!isFinite(v)) return;
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        });
        if (!isFinite(lo)) { lo = 0; hi = 1; }
        if (hi - lo < 0.5) { hi += 0.5; lo = Math.max(0, lo - 0.5); }
        lo = Math.floor(lo * 10) / 10;
        hi = Math.ceil(hi * 10) / 10;
      }
      const span = (hi - lo) || 1;
      if (data.length > 1) {
        ctx.beginPath();
        let lastX = 0, lastY = y0;
        data.forEach(function (d, k2) {
          let v = Number(d[key]);
          if (!isFinite(v)) v = lo;
          if (v < lo) v = lo;
          if (v > hi) v = hi;
          const x = k2 / (data.length - 1) * (w - 2) + 1;
          const y = y1 - ((v - lo) / span) * (y1 - y0);
          if (k2 === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          if (k2 === data.length - 1) { lastX = x; lastY = y; }
        });
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 1.5 * dpr;
        ctx.stroke();
        // marca a amostra mais recente
        ctx.fillStyle = m.color;
        ctx.beginPath(); ctx.arc(lastX, lastY, 2.2 * dpr, 0, Math.PI * 2); ctx.fill();
      }
      // rótulo + valor atual da faixa, com fundo para não sumir sobre o traço
      const label = (m.short || m.label) + '  ' + (last ? scopeFmt(key, last[key]) : '—');
      ctx.font = 'bold ' + Math.round(9.5 * dpr) + 'px system-ui';
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(7,16,25,0.78)';
      ctx.fillRect(5 * dpr, y0, tw + 8 * dpr, 12 * dpr);
      ctx.fillStyle = m.color;
      ctx.fillText(label, 8 * dpr, y0 + 9 * dpr);
    });
    if (read) {
      const pk = UI.scopeChannel && keys.indexOf(UI.scopeChannel) >= 0 ? UI.scopeChannel : keys[0];
      const m = SCOPE_META[pk] || {};
      read.textContent = (m.label || pk) + ': ' + (last ? scopeFmt(pk, last[pk]) : '—');
    }
    updateScopeChips();
  }

  function renderSerial() {
    const box = $('#roboSerial');
    const r = selectedRobot();
    if (!box || !r) return;
    const lines = r.rt && r.rt.serial ? r.rt.serial.lines : (r.serial || []);
    const tail = lines.slice(-160).map(function (l) {
      return '<div class="robo-line ' + esc(l.kind || 'out') + '"><span>' + Math.round(l.t || 0) + ' ms</span> ' + esc(l.text) + '</div>';
    }).join('');
    box.innerHTML = tail || '<div class="robo-muted">Sem saída serial. Use Serial.println() no programa.</div>';
    box.scrollTop = box.scrollHeight;
  }

  function serialSend(txt) {
    const r = selectedRobot();
    if (!r || !r.rt) { setStatus('Compile o programa antes de enviar pela serial.', 'warn'); return; }
    r.rt.serial.input = String(txt || '');
    if (r.rt.serial.onLine) r.rt.serial.onLine({ kind: 'in', text: '> ' + txt, t: r.rt.virtualTime });
    r.serial.push({ kind: 'in', text: '> ' + txt, t: r.rt.virtualTime });
    if (r.rt.serial.inputHandler) r.rt.serial.inputHandler(txt);
    renderSerial();
  }

  function robotForRuntime(w, ref) {
    if (!ref) return null;
    const key = String(ref);
    return w.robots.filter(function (r) {
      return r.ref === key || (r.mcuRef || '') === key || (r.hardware && r.hardware.mcu && r.hardware.mcu.ref === key);
    })[0] || null;
  }

  function joinAp(ssid) {
    const w = ensureWorld();
    const sum = w.net && w.net.summary ? w.net.summary() : { routers: [] };
    const ap = sum.routers.filter(function (r) { return r.ssid === ssid; })[0];
    if (!ap) return;
    const pass = ap.pass || '';
    const ownerRobot = robotForRuntime(w, ap.owner);
    let n = 0, fail = 0;
    w.robots.forEach(function (r) {
      // o dono do AP não entra nele; os outros robôs entram mesmo que usem o
      // mesmo tipo de MCU (mcuRef igual) do dono
      if (ownerRobot && ownerRobot.ref === r.ref) return;
      const res = w.connectRobot(r.ref, ssid, pass);
      if (res && res.ok) {
        n++;
        if (r.rt) r.rt.wifi = { connected: true, ip: res.ip, ssid: ssid, status: 3, ap: false, rssi: -46 };
        r.serial.push({ kind: 'sys', text: 'Wi-Fi: ' + ssid + ' → ' + res.ip, t: 0 });
      } else fail++;
    });
    renderWifi(); renderSerial();
    setStatus(n + ' robô(s) na rede "' + ssid + '"' + (fail ? ' — ' + fail + ' falhou(aram)' : '') + '.', n ? 'ok' : 'warn');
  }

  function renderWifi() {
    const w = ensureWorld();
    const box = $('#roboWifiList');
    const net = w.net;
    if (!box) return;
    const sum = net && net.summary ? net.summary() : { routers: [], mqtt: [], ws: [], servicesDetail: [] };
    if (!sum.routers.length && !(sum.servicesDetail || []).length && !(sum.mqtt || []).length && !(sum.ws || []).length && !w.bus.length) {
      box.innerHTML = '<div class="robo-wifi-empty"><b>Nenhuma rede criada</b>' +
        '<span>Crie uma rede abaixo ou grave <code>WiFi.softAP(...)</code> / <code>WiFi.begin(...)</code> no programa. ' +
        'Só aparece aqui o que você ou o firmware criaram.</span></div>';
      return;
    }
    const pageOf = {};
    w.robots.forEach(function (r) { pageOf[r.ref] = robotPage(r); });
    let html = '<div class="robo-wifi-row robo-wifi-row4"><b>Rede</b><b>IP</b><b>Protocolo</b><b></b></div>';
    sum.routers.forEach(function (rt) {
      const owner = robotForRuntime(w, rt.owner);
      const apTag = rt.ap ? (rt.owner ? ' · AP de ' + (owner ? owner.name : rt.owner) : ' · AP') : '';
      const nCli = rt.clients.length;
      html += '<div class="robo-wifi-row robo-wifi-row4"><span>' + esc(rt.ssid) + apTag +
        ' <em>(' + nCli + ' cliente' + (nCli === 1 ? '' : 's') + ')</em></span><span>' + esc(rt.gateway) +
        '</span><span>' + (rt.ap ? 'Wi-Fi AP' : 'Wi-Fi') + '</span><span class="robo-wifi-act">' +
        (rt.ap ? '<button class="mini" data-joinap="' + esc(rt.ssid) + '">conectar</button>' : '') + '</span></div>';
      rt.clients.forEach(function (c) {
        const robot = robotForRuntime(w, c.device);
        html += '<div class="robo-wifi-row robo-wifi-row4 robo-subrow"><span>' + esc(c.device) + (robot ? ' · ' + esc(robot.name) : '') +
          ' @ ' + esc(rt.ssid) + '</span><span>' + esc(c.ip) + '</span><span>' +
          (robot && robot.rt && robot.rt.wifi ? 'HTTP/ESP-NOW' : 'Wi-Fi') + '</span><span class="robo-wifi-act">' +
          (robot && pageOf[robot.ref] ? '<button class="mini" data-wpage="' + esc(robot.ref) + '">página</button>' : '') + '</span></div>';
      });
    });
    if (sum.servicesDetail && sum.servicesDetail.length) {
      html += '<div class="robo-sub">Serviços</div>';
      sum.servicesDetail.forEach(function (s) {
        const robot = robotForRuntime(w, s.ref);
        html += '<div class="robo-wifi-row robo-wifi-row4 robo-proto"><span>HTTP ' + (robot ? esc(robot.name) : esc(s.ref || '')) +
          '</span><span>' + esc(s.key) + '</span><span>HTTP</span><span class="robo-wifi-act">' +
          (robot && pageOf[robot.ref] ? '<button class="mini" data-wpage="' + esc(robot.ref) + '">abrir</button>' : '') + '</span></div>';
      });
    }
    (sum.mqtt || []).forEach(function (b) {
      html += '<div class="robo-wifi-row robo-wifi-row4 robo-proto"><span>Broker MQTT · ' + b.clients.length +
        ' cliente(s) · ' + b.retained + ' retido(s)</span><span>' + esc(b.key) + '</span><span>MQTT</span><span></span></div>';
      b.clients.forEach(function (c) {
        html += '<div class="robo-wifi-row robo-wifi-row4 robo-subrow"><span>↳ ' + esc(c.id) + ' — ' +
          esc((c.subs || []).join(', ') || 'sem assinatura') + '</span><span>' + esc(c.fromIp || '') +
          '</span><span>MQTT</span><span></span></div>';
      });
    });
    (sum.ws || []).forEach(function (h) {
      html += '<div class="robo-wifi-row robo-wifi-row4 robo-proto"><span>WebSocket · ' + (h.server ? 'servidor' : 'hub') +
        ' · ' + h.clients.length + ' aberto(s)</span><span>' + esc(h.key) + '</span><span>WS</span><span></span></div>';
      h.clients.forEach(function (c) {
        html += '<div class="robo-wifi-row robo-wifi-row4 robo-subrow"><span>↳ ' + esc(c.id) + ' · ' + esc(c.fromIp || '') +
          '</span><span>—</span><span>WS</span><span></span></div>';
      });
    });
    const bus = w.bus.slice(-6).reverse().map(function (m) {
      return '<div class="robo-line"><span>' + Math.round(m.t * 1000) + ' ms</span> ' + esc(m.from) + ' → ' + esc(m.to || 'todos') + ': ' + esc(m.msg) + '</div>';
    }).join('');
    box.innerHTML = html + (bus ? '<div class="robo-sub">Mensagens</div>' + bus : '');
    $$('#roboWifiList [data-joinap]').forEach(function (b) {
      b.addEventListener('click', function () { joinAp(b.dataset.joinap); });
    });
    $$('#roboWifiList [data-wpage]').forEach(function (b) {
      b.addEventListener('click', function () { toggleWeb(b.dataset.wpage, true); });
    });
  }

  function renderWebDock() {
    const wrap = $('#roboWebPages');
    const w = ensureWorld();
    if (!wrap) return;
    UI.webCards = UI.webCards || {};
    // Só entra no painel quem realmente tem WebServer/página no programa.
    const pages = {};
    const webRobots = [];
    w.robots.forEach(function (r) {
      const p = robotPage(r);
      if (p) { pages[r.ref] = p; webRobots.push(r); }
    });
    if (!webRobots.length) {
      wrap.innerHTML = '<div class="robo-web-empty"><b>Nenhuma página para abrir</b>' +
        '<span>O WebServer deste robô ainda não respondeu com HTML e o programa não tem uma ' +
        'página gravada (<code>R"HTML(... )HTML"</code>). Compile/rode o robô ou grave a página ' +
        'no WebServer para abri-la aqui.</span></div>';
      return;
    }
    const open = Object.keys(UI.openWeb).filter(function (k) { return !!pages[k] && UI.openWeb[k]; });
    let html = '<div class="robo-web-bar">';
    webRobots.forEach(function (r) {
      const on = !!UI.openWeb[r.ref];
      html += '<button class="btn small ' + (on ? 'primary' : 'ghost') + '" data-web="' + esc(r.ref) + '">' + esc(r.ref) + (on ? ' ✓' : ' abrir') + '</button>';
    });
    html += '<button class="btn small ghost" id="roboWebRefresh" title="Recarrega as páginas">↻ atualizar</button>' +
      '<span class="robo-muted" style="margin-left:auto;font-size:9.5px">arraste pelo cabeçalho · ⤢ tela cheia · × fechar</span></div>';
    html += '<div class="robo-web-stage">';
    if (!open.length) {
      html += '<div class="robo-muted" style="padding:16px">Abra uma ou várias páginas — cada robô tem a sua, e todas controlam ao vivo. Arraste os cards e use ⤢ para tela cheia.</div>';
    }
    open.forEach(function (ref, i) {
      const r = w.robots.filter(function (x) { return x.ref === ref; })[0];
      const card = UI.webCards[ref] || (UI.webCards[ref] = { x: 10 + i * 26, y: 10 + i * 26, w: 300, h: 268, max: false });
      const htmlPage = pages[ref];
      // conteúdo real do firmware; o comentário só identifica a origem no DOM
      const doc = htmlPage.indexOf('página embutida') >= 0 ? htmlPage :
        '<!-- página embutida no WebServer do robô -->\n' + htmlPage;
      const live = r && r.rt && r.rt.wifi && r.rt.wifi.ip;
      html += '<div class="robo-web-cell' + (card.max ? ' max' : '') + '" data-card="' + esc(ref) + '" style="left:' + card.x + 'px;top:' + card.y + 'px;width:' + card.w + 'px;height:' + card.h + 'px">' +
        '<div class="robo-web-cell-head"><span class="robo-web-grip" title="Arraste para mover">⠿</span>' +
        '<b>' + esc(r.name) + '</b><span>' + esc(ref) + (live ? ' · ' + esc(r.rt.wifi.ip) : ' · página gravada no firmware') + '</span>' +
        '<span class="robo-web-head-actions">' +
        '<button data-webmax="' + esc(ref) + '" title="Tela cheia">⤢</button>' +
        '<button data-webreload="' + esc(ref) + '" title="Recarregar">↻</button>' +
        '<button data-webclose="' + esc(ref) + '" title="Fechar">×</button></span></div>' +
        '<iframe data-webif="' + esc(ref) + '" sandbox="allow-scripts allow-forms" srcdoc="' + esc(doc) + '"></iframe>' +
        '<div class="robo-web-resize" data-webresize="' + esc(ref) + '" title="Redimensionar"></div></div>';
    });
    html += '</div>';
    wrap.innerHTML = html;
    $$('#roboWebPages [data-web]').forEach(function (b) {
      b.addEventListener('click', function () { toggleWeb(b.dataset.web); });
    });
    const rf = $('#roboWebRefresh');
    if (rf) rf.addEventListener('click', renderWebDock);
    $$('#roboWebPages [data-webreload]').forEach(function (b) {
      b.addEventListener('click', function () { renderWebDock(); });
    });
    $$('#roboWebPages [data-webclose]').forEach(function (b) {
      b.addEventListener('click', function () {
        UI.openWeb[b.dataset.webclose] = false;
        const c = UI.webCards[b.dataset.webclose];
        if (c) c.max = false;
        document.body.classList.remove('robo-web-max');
        renderWebDock();
      });
    });
    $$('#roboWebPages [data-webmax]').forEach(function (b) {
      b.addEventListener('click', function () {
        const ref = b.dataset.webmax;
        const card = UI.webCards[ref] || (UI.webCards[ref] = { x: 10, y: 10, w: 300, h: 268, max: false });
        const next = !card.max;
        Object.keys(UI.webCards).forEach(function (k) { UI.webCards[k].max = false; });
        card.max = next;
        const el = wrap.querySelector('[data-card="' + ref + '"]');
        if (el) el.classList.toggle('max', next);
        document.body.classList.toggle('robo-web-max', next);
      });
    });
    // arrastar pelo cabeçalho (a alça ⠿ também move)
    $$('#roboWebPages .robo-web-grip').forEach(function (grip) {
      grip.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        const cell = grip.closest('.robo-web-cell');
        if (!cell || cell.classList.contains('max')) return;
        const ref = cell.dataset.card;
        const card = UI.webCards[ref];
        if (!card) return;
        const stage = cell.parentNode;
        const sr = stage.getBoundingClientRect();
        const cr = cell.getBoundingClientRect();
        const offX = ev.clientX - cr.left, offY = ev.clientY - cr.top;
        cell.classList.add('dragging');
        grip.setPointerCapture(ev.pointerId);
        function move(e) {
          const x = clamp(e.clientX - sr.left - offX + stage.scrollLeft, 0, Math.max(0, stage.clientWidth - 40));
          const y = clamp(e.clientY - sr.top - offY + stage.scrollTop, 0, Math.max(0, stage.clientHeight - 30));
          card.x = Math.round(x); card.y = Math.round(y);
          cell.style.left = card.x + 'px'; cell.style.top = card.y + 'px';
        }
        function up() {
          cell.classList.remove('dragging');
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('pointerup', up);
          grip.removeEventListener('pointercancel', up);
        }
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up);
        grip.addEventListener('pointercancel', up);
      });
    });
    // redimensionar pelo canto inferior direito
    $$('#roboWebPages [data-webresize]').forEach(function (h) {
      h.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        const cell = h.closest('.robo-web-cell');
        if (!cell || cell.classList.contains('max')) return;
        const ref = cell.dataset.card;
        const card = UI.webCards[ref];
        if (!card) return;
        const sx = ev.clientX, sy = ev.clientY, ow = card.w, oh = card.h;
        h.setPointerCapture(ev.pointerId);
        function move(e) {
          card.w = Math.round(clamp(ow + (e.clientX - sx), 200, 900));
          card.h = Math.round(clamp(oh + (e.clientY - sy), 160, 700));
          cell.style.width = card.w + 'px';
          cell.style.height = card.h + 'px';
        }
        function up() {
          h.removeEventListener('pointermove', move);
          h.removeEventListener('pointerup', up);
          h.removeEventListener('pointercancel', up);
        }
        h.addEventListener('pointermove', move);
        h.addEventListener('pointerup', up);
        h.addEventListener('pointercancel', up);
      });
    });
  }

  // Esc fecha o card em tela cheia
  if (!global.__roboWebEsc && typeof global.addEventListener === 'function') {
    global.__roboWebEsc = true;
    global.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !document.body.classList.contains('robo-web-max')) return;
      document.body.classList.remove('robo-web-max');
      Object.keys(UI.webCards || {}).forEach(function (k) { UI.webCards[k].max = false; });
      $$('#roboWebPages .robo-web-cell.max').forEach(function (c) { c.classList.remove('max'); });
    });
  }

  // Página servida pelo firmware REAL do robô. Nunca inventa uma página:
  // devolve o que o WebServer responde ou o HTML gravado no próprio programa.
  function robotPage(r) {
    if (!r || !r.hardware || !r.hardware.network) return null;
    if (r.webHtml) return r.webHtml;
    const ip = r.rt && r.rt.wifi && r.rt.wifi.ip;
    const net = (UI.world && UI.world.net) || (r.world && r.world.net);
    if (ip && net) {
      try {
        const res = net.httpSync({ url: 'http://' + ip + '/', fromIp: '192.168.4.2' });
        if (res && res.status < 400 && res.body) return res.body;
      } catch (e) {}
    }
    // ainda sem servidor ativo: mostra exatamente o HTML que está no firmware
    const code = codeForRobot(r);
    const m = /R"HTML\(([\s\S]*?)\)HTML"/.exec(code);
    if (m) return m[1];
    return null;
  }

  function toggleWeb(ref, force) {
    const w = ensureWorld();
    const r = w.robots.filter(function (x) { return x.ref === ref; })[0];
    if (!r || !robotPage(r)) {
      setStatus('Este robô não tem página web no programa (nenhum WebServer).', 'warn');
      return;
    }
    UI.openWeb[ref] = force === true ? true : !UI.openWeb[ref];
    showDock('web');
    renderWebDock();
  }

  function renderSongs() {
    const box = $('#roboSongs');
    if (!box) return;
    let html = '<div class="robo-song-row"><select class="input select" id="roboSongSel">' +
      Object.keys(SONGS).map(function (k) { return '<option>' + esc(k) + '</option>'; }).join('') +
      '</select><button class="btn small primary" id="roboSongPlay">tocar</button></div>';
    html += '<div class="robo-song-row"><input type="file" id="roboSongFile" accept=".txt,.csv,.mid,.midi,audio/*" title="Carregue um áudio (mp3/wav/ogg) ou um .txt de notas"><span class="robo-muted">áudio ou .txt de notas (C5:300, R:200)</span></div>';
    html += '<textarea class="input" id="roboSongText" rows="3" placeholder="C5:300,E5:300,G5:300,R:200" spellcheck="false"></textarea>';
    html += '<div class="robo-song-row"><button class="btn small" id="roboSongCustom">tocar texto</button><span class="robo-muted" id="roboSongInfo"></span></div>';
    box.innerHTML = html;
    const play = $('#roboSongPlay');
    if (play) play.addEventListener('click', function () {
      const r = selectedRobot();
      const name = $('#roboSongSel').value;
      if (r && r.playSong(name)) setStatus(r.ref + ' tocando "' + name + '"', 'ok');
    });
    const file = $('#roboSongFile');
    if (file) file.addEventListener('change', function () {
      const f = file.files && file.files[0];
      if (!f) return;
      const isAudio = /^audio\//.test(f.type) || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(f.name);
      if (isAudio) {
        const r = selectedRobot();
        $('#roboSongInfo').textContent = 'áudio: ' + f.name;
        if (r) {
          audioFilePlay(r, f).then(function (ok) {
            setStatus(ok ? r.ref + ' tocando o arquivo ' + f.name : 'Não foi possível tocar este áudio.', ok ? 'ok' : 'warn');
          });
        }
        return;
      }
      const rd = new FileReader();
      rd.onload = function () {
        $('#roboSongText').value = String(rd.result || '').trim();
        $('#roboSongInfo').textContent = 'carregado: ' + f.name;
      };
      rd.readAsText(f);
    });
    const custom = $('#roboSongCustom');
    if (custom) custom.addEventListener('click', function () {
      const r = selectedRobot();
      const txt = $('#roboSongText').value;
      const notes = parseSong(txt);
      if (!r || !notes.length) { setStatus('Texto sem notas válidas (ex.: C5:300,E5:300).', 'warn'); return; }
      r.songSeq = notes; r.songStart = r.world.time; r.songName = 'personalizada';
      audioSong(r, notes);
      setStatus('Tocando ' + notes.length + ' notas em ' + r.ref, 'ok');
    });
  }

  function renderHud() {
    const w = ensureWorld();
    const hud = $('#roboHud');
    if (!hud) return;
    let html = '';
    const selR = w.robots.filter(function (x) { return x.ref === UI.selected; })[0];
    if (selR) {
      const colorName = ['—', 'vermelho', 'verde', 'azul', 'amarelo'][selR.sensor.color] || '—';
      const lineBits = (selR.sensor.line || []).map(function (v) { return v ? '●' : '○'; }).join('');
      const g = [
        ['distância', selR.has('ultrasonic') ? Math.round(selR.sensor.distance * 100) + ' cm' : '—'],
        ['luz', selR.has('ldr') ? Math.round(clamp(selR.sensor.light || 0, 0, 100)) + '%' : '—'],
        ['cor', selR.has('color') ? colorName : '—'],
        ['campo B', selR.has('magnet') ? selR.sensor.magnet.toFixed(1) + ' mT' : '—'],
        ['linha', selR.has('line') ? lineBits : '—']
      ];
      html += '<div class="robo-gauges">' + g.map(function (x) {
        return '<div class="robo-gauge"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b></div>';
      }).join('') + '</div>';
      const modes = [];
      if (selR.has('line')) modes.push(['linha', 'seguir linha']);
      if (selR.has('ultrasonic')) modes.push(['desviar', 'desviar']);
      if (selR.has('color')) modes.push(['cor', 'procurar cor']);
      if (selR.has('ldr')) modes.push(['luz', 'procurar luz']);
      if (selR.has('magnet')) modes.push(['ima', 'campo B']);
      if (selR.has('pir') || selR.has('ir') || selR.has('sound')) modes.push(['emissor', 'fonte emissora']);
      if ((selR.axes || []).length) modes.push(['scan', 'varrer eixos']);
      modes.push(['manual', 'manual']);
      html += '<div class="robo-mode-row">' + modes.map(function (m) {
        return '<button data-rmode="' + m[0] + '">' + esc(m[1]) + '</button>';
      }).join('') + '</div>';
    }
    w.robots.forEach(function (r) {
      const batt = r.hasBattery ? Math.round(r.battery) : 0;
      const sensorBits = [];
      if (r.has('line')) sensorBits.push('L' + (r.sensor.line[0] ? '●' : '○'));
      if (r.has('ultrasonic')) sensorBits.push('D' + Math.round(r.sensor.distance * 100));
      if (r.has('pir') && r.sensor.pir) sensorBits.push('PIR');
      if (r.has('color') && r.sensor.color) sensorBits.push(['', 'R', 'G', 'B', 'Y'][r.sensor.color]);
      if (r.has('temp')) sensorBits.push(r.sensor.temperature.toFixed(0) + '°C');
      if (r.has('humidity')) sensorBits.push(r.sensor.humidity + '%UR');
      if (r.has('magnet') && r.sensor.magnet > 1) sensorBits.push('B' + r.sensor.magnet.toFixed(0) + 'mT');
      if (r.has('sound') && r.sensor.sound > 40) sensorBits.push(r.sensor.sound + 'dB');
      if (r.tangled) sensorBits.push('FIO!');
      html += '<div class="robo-chip' + (r.ref === UI.selected ? ' on' : '') + '" data-ref="' + esc(r.ref) + '">' +
        '<span class="robo-dot" style="background:' + esc(r.color) + '"></span>' +
        '<b>' + esc(r.ref) + '</b>' +
        '<span class="robo-chip-status">' + esc(r.out ? 'fora' : r.status) + '</span>' +
        '<span class="robo-chip-sensors">' + esc(sensorBits.join(' ')) + '</span>' +
        '<span class="robo-battbar"><i style="width:' + batt + '%"></i></span>' +
        '</div>';
    });
    if (w.human.present) {
      html += '<div class="robo-chip human">humano · PIR ativo</div>';
    }
    if (w.emitters && w.emitters.length) {
      const near = w.robots.some(function (r) {
        return w.emitters.some(function (e) { return e.on && Math.hypot(e.x - r.x, e.y - r.y) <= e.radius; });
      });
      html += '<div class="robo-chip emitter' + (near ? ' on' : '') + '" title="Clique direito no ringue para criar ou remover emissores">emissores ' + w.emitters.length + ' · clique direito</div>';
    }
    if (w.arena === 'sumo') {
      const score = w.robots.map(function (r) { return esc(r.ref) + ' ' + (w.scores[r.ref] || 0); }).join(' · ');
      html += '<div class="robo-sumo robo-rank">placar · ' + score +
        (w.roundWinner ? ' — vencedor ' + esc(w.roundWinner) : '') +
        '<button data-score-reset="1" title="Zerar o placar">zerar</button></div>';
    }
    hud.innerHTML = html;
    const dh = $('#roboDelHuman');
    if (dh) dh.hidden = !w.human.present;
    const ph = $('#roboPlaceHuman');
    if (ph) ph.textContent = w.human.present ? 'mover humano' : 'humano';
    const rs = hud.querySelector('[data-score-reset]');
    if (rs) rs.addEventListener('click', function (e) {
      e.stopPropagation();
      w.scores = {}; w.roundWinner = null; w.roundDone = false;
      renderHud();
    });
    $$('#roboHud .robo-chip[data-ref]').forEach(function (b) {
      b.addEventListener('click', function () { selectRobot(b.dataset.ref); });
    });
    $$('#roboHud [data-rmode]').forEach(function (b) {
      b.addEventListener('click', function () {
        const r = selR;
        if (!r) return;
        const m = b.dataset.rmode;
        if (m === 'manual') { manual(r.ref, 'stop'); setStatus(r.ref + ' em manual.', 'ok'); return; }
        const res = routeRobot(r, '/mode?m=' + m + (m === 'cor' ? '&c=1' : ''));
        setStatus(res && res.status < 400 ? r.ref + ' · modo ' + m : 'Compile o firmware com Wi-Fi para usar o modo ' + m + '.', res && res.status < 400 ? 'ok' : 'warn');
      });
    });
    // configuração do fio
    const sel = selectedRobot();
    if (sel && $('#roboWire')) updateWire(sel);
  }

  function tick(now) {
    if (!UI.view) return;
    UI.raf = requestAnimationFrame(tick);
    if (UI.panelVisible === false) return;
    const dt = UI.last ? Math.min(0.06, Math.max(0, (now - UI.last) / 1000)) : 0.016;
    UI.last = now;
    if (UI.running) {
      const w = ensureWorld();
      w.update(dt);
      w.robots.forEach(function (r) {
        if (r.rt && r.rt.running && !r.manualOverride) {
          try { r.rt.step(dt * 1000); } catch (e) { /* runtime registra o erro */ }
        }
      });
      // status de programa
      w.robots.forEach(function (r) {
        if (r.rt && r.rt.running && !r.manualOverride) r.status = r.out ? 'fora do ringue' : 'rodando';
      });
      UI.scopeT = (UI.scopeT || 0) + dt;
      if (UI.scopeT > 0.1) {
        UI.scopeT = 0;
        if (!UI.hold) drawScope();
        renderSerial();
        if (UI.dock === 'wifi' && Math.round(UI.world.time * 10) % 20 === 0) renderWifi();
      }
      if (!UI.lastHud || now - UI.lastHud > 350) { UI.lastHud = now; renderHud(); renderList(); }
    }
    UI.view.sync();
    UI.view.render();
  }

  function startLoop() {
    if (!UI.view || UI.raf) return;
    UI.last = 0;
    UI.raf = requestAnimationFrame(tick);
  }
  function stopLoop() {
    if (UI.raf) { cancelAnimationFrame(UI.raf); UI.raf = 0; }
  }

  function mount() {
    if (UI.mounted) return;
    const canvas = $('#roboCanvas');
    if (!canvas || typeof THREE === 'undefined') return;
    UI.mounted = true;
    // ponte das páginas web embutidas (iframe com sandbox): postMessage → comando manual
    if (!UI.msgBound) {
      UI.msgBound = true;
      window.addEventListener('message', function (e) {
        const d = e.data;
        if (!d || d.circolab4 !== 1) return;
        // página embutida no firmware: pede uma rota HTTP real do WebServer
        if (d.http) {
          const w = UI.world || ensureWorld();
          const r = (w.robots || []).filter(function (x) {
            return x.ref === d.ref || x.mcuRef === d.ref;
          })[0];
          const ip = r && r.rt && r.rt.wifi && r.rt.wifi.ip;
          let status = 0, body = '';
          if (ip && w.net) {
            try {
              const res = w.net.httpSync({ url: 'http://' + ip + String(d.http || '/'), fromIp: '192.168.4.2' });
              if (res) { status = res.status || 200; body = res.body || ''; }
            } catch (err) { status = 500; body = String((err && err.message) || err); }
          }
          if (!status) {
            // sem WebServer ativo não existe comando: a página não pode mover
            // o robô por um atalho escondido, como se fosse mágica.
            status = 404; body = 'sem WebServer ativo no robô';
          }
          try {
            if (e.source) e.source.postMessage({ circolab4res: 1, id: d.id, path: d.http, status: status, body: body }, '*');
          } catch (err) {}
          return;
        }
        // beep/LED das páginas antigas continuam sendo atuadores reais
        if (d.cmd === 'beep') buzzer(d.ref);
        else if (d.cmd === 'led') toggleBeacon(d.ref);
      });
    }
    const w = ensureWorld();
    UI.view = new Viewer(w, canvas);
    UI.tools = UI.view;
    // barra superior
    $('#roboArena').value = w.arena;
    $('#roboArena').addEventListener('change', function () {
      w.buildArena($('#roboArena').value);
      w.spawnAll();
      restartRobots();
      UI.view.syncArena();
      UI.view.sync();
      renderHud();
      setStatus('Arena: ' + $('#roboArena').selectedOptions[0].textContent, '');
    });
    $('#roboAdd').addEventListener('click', function () {
      if (w.robots.length >= 8) { setStatus('Limite de 8 robôs.', 'warn'); return; }
      const n = w.robots.length + 1;
      const colors = ['#22d3ee', '#f472b6', '#fbbf24', '#4ade80', '#a78bfa', '#fb923c', '#38bdf8', '#f87171'];
      const ref = nextRobotRef(w);
      let made = null;
      try {
        made = createRobotFromCircuit(w, {
          ref: ref, name: 'Robô ' + n, color: colors[(n - 1) % colors.length],
          chassis: selectedRobot() ? selectedRobot().chassis : '2wd',
          requireDrive: true
        });
      } catch (e) { made = null; }
      let r, msg, kind = 'ok';
      if (made && made.ok && made.hw.ok) {
        r = made.robot;
        msg = 'Robô ' + r.ref + ' montado com ' + (made.hw.boardName || made.hw.board) + ' e o código do MCU.';
        if (made.hw.warnings.length) { msg += ' ' + made.hw.warnings[0]; kind = 'warn'; }
      } else {
        r = w.addRobot({ ref: ref, name: 'Robô ' + n, color: colors[(n - 1) % colors.length], code: defaultCode() });
        msg = 'Robô ' + r.ref + ' adicionado sem circuito — use "usar circuito" para montar a placa.';
        kind = 'warn';
      }
      if (UI.view) UI.view.syncArena();
      selectRobot(r.ref);
      renderHud();
      setStatus(msg, kind);
    });
    const buildBtn = $('#roboBuild');
    if (buildBtn) buildBtn.addEventListener('click', function () { openRobotWizard('create', null); });
    $('#roboDel').addEventListener('click', function () {
      if (w.robots.length <= 1) { setStatus('Mantenha pelo menos um robô.', 'warn'); return; }
      w.removeRobot(UI.selected);
      UI.selected = w.robots[0].ref;
      UI.view.syncArena();
      selectRobot(UI.selected);
      renderHud();
    });
    $('#roboRun').addEventListener('click', toggleRun);
    $('#roboStep').addEventListener('click', function () { stepOnce(); });
    $('#roboReset').addEventListener('click', function () {
      w.spawnAll();
      restartRobots();
      w.robots.forEach(function (r) { if (r.rt) r.rt.virtualTime = 0; });
      UI.view.sync();
      renderHud();
      setStatus('Posições reiniciadas.', 'ok');
    });
    $('#roboLight').addEventListener('input', function () {
      w.light = clamp(parseInt(this.value, 10) / 100, 0, 1);
    });
    $('#roboPlaceHuman').addEventListener('click', function () {
      if (!w.human.present) {
        w.human.present = true;
        w.human.x = 1.8; w.human.y = 1.2;
        setStatus('Clique no chão para posicionar o humano.', 'ok');
      } else {
        setStatus('Clique no chão para mover o humano de lugar.', 'ok');
      }
      UI.view.tool = 'human';
      refreshTools();
      UI.view.sync();
      renderHud();
    });
    $('#roboDelHuman').addEventListener('click', function () {
      w.human.present = false;
      if (UI.view.tool === 'human') UI.view.tool = null;
      refreshTools();
      UI.view.sync();
      renderHud();
      setStatus('Humano removido da sala.', '');
    });
    [['#roboToolWall', 'wall'], ['#roboToolLine', 'line'], ['#roboToolErase', 'erase']].forEach(function (x) {
      const b = $(x[0]);
      if (b) b.addEventListener('click', function () { toggleEditTool(x[1]); });
    });
    $('#roboClearBuild').addEventListener('click', function () {
      w.walls = [];
      w.lines = [];
      UI.view.syncArena();
      UI.view.sync();
      setStatus('Arena limpa: paredes e linhas removidas.', 'ok');
    });
    $('#roboCam').addEventListener('click', function () { UI.view.resetCamera(); });
    const camUnder = $('#roboCamUnder'), camTop = $('#roboCamTop'), camFocus = $('#roboCamFocus');
    if (camUnder) camUnder.addEventListener('click', function () { UI.view.setPreset('under', UI.selected); });
    if (camTop) camTop.addEventListener('click', function () { UI.view.setPreset('top', UI.selected); });
    if (camFocus) camFocus.addEventListener('click', function () { UI.view.setPreset('focus', UI.selected); });
    const sensorBtn = $('#roboToolSensor');
    if (sensorBtn) sensorBtn.addEventListener('click', function () {
      const r = selectedRobot();
      if (!r || !r.hardware) { setStatus('Monte o robô com um circuito para prender sensores na placa.', 'warn'); return; }
      UI.view.tool = UI.view.tool === 'sensor' ? null : 'sensor';
      refreshTools();
      if (UI.view.tool === 'sensor') {
        showDock('board');
        renderBoardDock();
        setStatus('Escolha "prender" no sensor e clique no ponto da placa em 3D.', 'ok');
      } else {
        setStatus('Colocação de sensor desligada.', '');
      }
    });
    // abas do dock
    $$('.robo-overlay-tabs button').forEach(function (b) {
      b.title = 'Clique de novo para recolher este painel';
      b.addEventListener('click', function () {
        showDock(UI.dock === b.dataset.rdock ? null : b.dataset.rdock);
      });
    });
    bindFloatingDocks();
    showDock(UI.dock || 'scope');
    $('#scopeRobot').addEventListener('change', function () { UI.scopeRobot = this.value; drawScope(); });
    $('#scopeChannel').addEventListener('change', function () {
      const k = this.value;
      this.value = '';
      if (!k) return;
      addScopeChannel(k);
      drawScope();
    });
    const scopeClear = $('#scopeClear');
    if (scopeClear) scopeClear.addEventListener('click', function () {
      const keys = scopeKeys();
      keys.length = 0;
      UI.scopeChannel = null;
      scopeSave();
      renderScopeChips();
      drawScope();
    });
    const scopeChips = $('#scopeChips');
    if (scopeChips) scopeChips.addEventListener('click', function (e) {
      const del = e.target.closest ? e.target.closest('[data-scope-del]') : null;
      if (!del) return;
      const k = del.getAttribute('data-scope-del');
      const keys = scopeKeys();
      const i = keys.indexOf(k);
      if (i >= 0) keys.splice(i, 1);
      if (UI.scopeChannel === k) UI.scopeChannel = keys[0] || null;
      scopeSave();
      renderScopeChips();
      drawScope();
    });
    $('#scopeHold').addEventListener('click', function () {
      UI.hold = !UI.hold;
      this.classList.toggle('on', UI.hold);
      this.textContent = UI.hold ? 'retomar' : 'segurar';
    });
    // serial
    const sin = $('#roboSerialIn');
    if (sin) {
      sin.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { serialSend(sin.value); sin.value = ''; }
      });
      $('#roboSerialSend').addEventListener('click', function () { serialSend(sin.value); sin.value = ''; });
      $('#roboSerialClear').addEventListener('click', function () {
        const r = selectedRobot();
        if (r && r.rt) r.rt.serial.lines = [];
        renderSerial();
      });
    }
    // wifi
    const wf = $('#roboWifiForm');
    if (wf) {
      wf.addEventListener('submit', function (e) {
        e.preventDefault();
        const ssid = $('#roboWifiSsid').value.trim();
        const pass = $('#roboWifiPass').value;
        if (!ssid) { setStatus('Digite o nome (SSID) da rede que você quer criar.', 'warn'); return; }
        if (w.net.routers[ssid]) { setStatus('A rede "' + ssid + '" já existe.', 'warn'); renderWifi(); return; }
        w.net.addRouter(ssid, pass, { ap: true });
        setStatus('Rede "' + ssid + '" criada.', 'ok');
        renderWifi();
      });
      $('#roboWifiJoin').addEventListener('click', function () {
        const ssid = $('#roboWifiSsid').value.trim();
        if (!ssid) { setStatus('Digite o nome da rede para conectar os robôs.', 'warn'); return; }
        const existed = !!w.net.routers[ssid];
        const pass = $('#roboWifiPass').value || '12345678';
        let n = 0, denied = 0, noradio = 0;
        w.robots.forEach(function (r) {
          if (!r.hardware || !r.hardware.network) { noradio++; return; }
          const res = w.connectRobot(r.ref, ssid, pass);
          if (res && res.ok) {
            n++;
            if (r.rt) r.rt.wifi = { connected: true, ip: res.ip, ssid: ssid, status: 3, ap: false, rssi: -46 };
            if (r.serial) r.serial.push({ kind: 'sys', text: 'Wi-Fi: ' + ssid + ' → ' + res.ip, t: 0 });
          } else denied++;
        });
        renderWifi(); renderSerial();
        if (!n) {
          if (!noradio) setStatus('0 robô(s) conectados — senha incorreta para a rede "' + ssid + '".', 'warn');
          else setStatus('Nenhum robô com Wi-Fi para conectar' + (noradio ? ' (' + noradio + ' sem rádio)' : '') + '.', 'warn');
          return;
        }
        setStatus((existed ? '' : 'Rede "' + ssid + '" criada · ') + n + ' robô(s) na rede' +
          (denied ? ' — senha incorreta em ' + denied : '') +
          (noradio ? ' — ' + noradio + ' sem Wi-Fi' : '') + '.', 'ok');
      });
    }
    // IR
    $$('#roboIrPad [data-ir]').forEach(function (b) {
      b.addEventListener('click', function () {
        const code = w.irSend(b.dataset.ir);
        const name = b.dataset.ir;
        if ($('#roboIrLast')) $('#roboIrLast').textContent = name + ' (0x' + code.toString(16).toUpperCase() + ')';
        w.robots.forEach(function (r) { if (r.has('ir')) r.lastIR = w.time; });
      });
    });
    // música
    // código
    const ed = $('#roboCode');
    ed.addEventListener('input', function () {
      const r = selectedRobot();
      if (!r) return;
      r.code = ed.value;
      r.compile = null;
      const nodes = sharedNodesFor(r);
      if (nodes) {
        nodes[r.mcuRef] = ed.value;
        const fw = $('#codeEditor');
        const CL = global.CircuitoLab;
        if (fw && CL && CL.state && CL.state.editRef === r.mcuRef && document.activeElement !== fw) fw.value = ed.value;
        if (typeof UI.syncNodes === 'function') UI.syncNodes();
      }
      updateLineNums();
      touchProject();
    });
    ed.addEventListener('scroll', function () {
      const box = $('#roboLineNums');
      if (box) box.scrollTop = ed.scrollTop;
    });
    $('#roboCompile').addEventListener('click', function () { compileSelected(); });
    const exSel = $('#roboExample');
    if (exSel) exSel.addEventListener('change', function () {
      const fn = EXAMPLE_CODES[exSel.value];
      const r = selectedRobot();
      if (fn && r) {
        r.code = fn(r);
        ed.value = r.code;
        updateLineNums();
        setStatus('Exemplo "' + exSel.value + '" carregado — compile para rodar.', 'ok');
      }
      exSel.value = '';
    });
    $('#roboHud').addEventListener('click', function () {});
    selectRobot(UI.selected);
    renderCompileInfo();
    renderSerial();
    renderWifi();
    renderSongs();
    renderScopeSelect();
    drawScope();
    renderHud();
    setStatus('Pronto. Escolha a arena, compile e inicie.', '');
    UI.panelVisible = true;
    startLoop();
    window.addEventListener('resize', function () {
      if (UI.view) UI.view.resize();
    });
  }

  function toggleRun() {
    const w = ensureWorld();
    UI.running = !UI.running;
    w.running = UI.running;
    $('#roboRun').textContent = UI.running ? 'Pausar' : 'Iniciar';
    $('#roboRun').classList.toggle('primary', !UI.running);
    if (UI.running) {
      if (!w.robots.some(function (r) { return r.rt; })) {
        w.robots.forEach(function (r) { if (r.compile && r.compile.ok && !r.rt) compileAndRun(r); });
      }
      setStatus('Simulação rodando.', 'ok');
    } else {
      setStatus('Simulação pausada.', '');
    }
  }

  function stepOnce() {
    const w = ensureWorld();
    w.update(1 / 30);
    w.robots.forEach(function (r) { if (r.rt && r.rt.running) r.rt.step(1000 / 30); });
    if (UI.view) { UI.view.sync(); UI.view.render(); }
    renderHud();
    drawScope();
    renderSerial();
  }

  function compileSelected() {
    const r = selectedRobot();
    if (!r) return null;
    const shared = sharedNodesFor(r);
    if (shared && typeof shared[r.mcuRef] === 'string' && shared[r.mcuRef].trim()) r.code = shared[r.mcuRef];
    const hadRun = UI.running;
    const c = compileAndRun(r);
    renderCompileInfo();
    renderList();
    renderHud();
    if (c.ok) {
      if (!hadRun) { UI.running = true; ensureWorld().running = true; $('#roboRun').textContent = 'Pausar'; $('#roboRun').classList.remove('primary'); }
      setStatus(UI.running ? 'Compilado. Rodando…' : 'Compilado. Clique em Iniciar para rodar.', 'ok');
    } else {
      setStatus('Erro de compilação: ' + c.error, 'err');
    }
    return c;
  }

  // trocar de arena/reiniciar não pode matar os programas: recompila e reinicia
  function restartRobots() {
    const w = ensureWorld();
    w.robots.forEach(function (r) {
      if (r.compile && r.compile.ok) compileAndRun(r);
    });
    renderList();
    renderHud();
  }

  /* ---------- serialização do projeto robô ---------- */
  function snapshotRobots() {
    if (!UI.world) return null;
    const w = UI.world;
    return {
      arena: w.arena,
      light: w.light,
      human: { present: !!w.human.present, x: w.human.x, y: w.human.y, angle: w.human.angle },
      sumoSeed: w.mazeSeed,
      emitters: (w.emitters || []).map(function (e) {
        return { id: e.id, type: e.type, x: e.x, y: e.y, radius: e.radius, strength: e.strength, color: e.color, colorIndex: e.colorIndex, on: e.on, label: e.label };
      }),
      emitterSeq: w.emitterSeq,
      robots: w.robots.map(function (r) {
        let src = r.circuitSource;
        if (!src && r.hardware && r.project && global.DSL && global.DSL.serialize) {
          try { src = global.DSL.serialize(r.project); } catch (e) { src = null; }
        }
        return {
          ref: r.ref, name: r.name, color: r.color, chassis: r.chassis,
          mcuRef: r.mcuRef || null, code: r.code, x: r.x, y: r.y, heading: r.heading,
          battery: r.battery, modules: Object.assign({}, r.modules),
          mounts: r.mounts.map(function (m) {
            return { id: m.id, kind: m.kind, ref: m.ref, name: m.name, az: m.az, tilt: m.tilt, where: m.where, dir: m.dir, u: m.u, v: m.v, axisRef: m.axisRef || null, axisDist: m.axisDist };
          }),
          controlScreen: r.controlScreen ? JSON.parse(JSON.stringify(r.controlScreen)) : null,
          controlMode: r.controlMode || null,
          remote: r.remote ? { board: r.remote.board || '', name: r.remote.name || '' } : null,
          axes: (r.axes || []).map(function (a) {
            return { ref: a.ref, angle: a.angle || 0, u: a.u, v: a.v, arm: a.arm, flat: !!a.flat, rot: a.rot || 0 };
          }),
          circuitSource: src || null
        };
      })
    };
  }

  function restoreRobots(data) {
    if (!data || !Array.isArray(data.robots)) return false;
    if (!UI.world) UI.world = new World({ arena: data.arena || 'line' });
    const w = UI.world;
    w.robots.forEach(function (r) { if (r.rt) r.rt.running = false; });
    w.robots = [];
    if (data.arena) { w.arena = data.arena; w.buildArena(data.arena); }
    w.emitters = Array.isArray(data.emitters) ? data.emitters.map(function (e) {
      return {
        id: e.id || ('E' + (w.emitterSeq++)), type: EMITTERS[e.type] ? e.type : 'light',
        x: num(e.x, 0), y: num(e.y, 0), radius: num(e.radius, 0.4), strength: num(e.strength, 1),
        color: e.color || (EMITTERS[e.type] || EMITTERS.light).color,
        colorIndex: num(e.colorIndex, 2), on: e.on !== false,
        label: e.label || (EMITTERS[e.type] || EMITTERS.light).label
      };
    }) : [];
    if (typeof data.emitterSeq === 'number') w.emitterSeq = Math.max(w.emitterSeq, data.emitterSeq);
    if (typeof data.light === 'number') w.light = clamp(data.light, 0, 1);
    if (data.human) {
      w.human.present = !!data.human.present;
      w.human.x = num(data.human.x, 1.8); w.human.y = num(data.human.y, 1.25);
      w.human.angle = num(data.human.angle, -Math.PI / 2);
    }
    const S = circuitState();
    data.robots.forEach(function (item) {
      let project = null, sim = null, hw = null;
      if (item.circuitSource && global.DSL && global.HW) {
        if (S && S.source === item.circuitSource && S.project) { project = S.project; sim = S.sim; }
        else {
          try { project = global.DSL.parse(item.circuitSource); } catch (e) { project = null; }
        }
        if (project) { try { hw = global.HW.fromProject(project, { chassis: item.chassis || '2wd' }); } catch (e) { hw = null; } }
      }
      let r;
      try {
        r = w.addRobot({
          ref: item.ref, name: item.name, color: item.color, chassis: item.chassis,
          project: project, sim: sim, code: item.code,
          hardware: hw || null,
          mcuRef: hw && hw.mcu ? hw.mcu.ref : null,
          battery: item.battery !== 0,
          controlScreen: item.controlScreen || null
        });
      } catch (e) {
        r = w.addRobot({ ref: item.ref, name: item.name, color: item.color, code: item.code, controlScreen: item.controlScreen || null });
      }
      if (!hw || !hw.mcu) {
        if (item.modules) Object.keys(item.modules).forEach(function (k) { if (r.modules[k] !== undefined) r.modules[k] = !!item.modules[k]; });
      }
      if (Array.isArray(item.mounts)) {
        r.mounts = item.mounts.map(function (m) {
          return {
            id: m.id || ((m.kind || 'sensor') + ':' + (m.ref || '')), kind: m.kind || 'ultrasonic',
            ref: m.ref || '', name: m.name || m.kind || 'sensor',
            az: num(m.az, 0), tilt: num(m.tilt, 0), where: m.where || 'top', dir: m.dir || 'front',
            u: typeof m.u === 'number' ? m.u : undefined, v: typeof m.v === 'number' ? m.v : undefined,
            axisRef: m.axisRef || null,
            axisDist: typeof m.axisDist === 'number' ? m.axisDist : undefined,
            fixed: true, angle: 0, motorized: false
          };
        });
      }
      if (Array.isArray(item.axes) && r.axes) {
        item.axes.forEach(function (a) {
          const ax = r.axes.filter(function (x) { return x.ref === a.ref; })[0];
          if (!ax) return;
          ax.angle = num(a.angle, 0);
          ax.tangled = Math.abs(ax.angle) >= WIRE_MAX;
          if (typeof a.u === 'number') ax.u = a.u;
          if (typeof a.v === 'number') ax.v = a.v;
          if (typeof a.arm === 'number') ax.arm = a.arm;
          ax.flat = !!a.flat;
          if (typeof a.rot === 'number') ax.rot = a.rot;
        });
      }
      if (hw && hw.mcu && global.HW && typeof global.HW.ensureLibraries === 'function') {
        try { r.code = global.HW.ensureLibraries(r.code || item.code || '', hw); } catch (e) { /* mantém */ }
      }
      r.circuitSource = item.circuitSource || null;
      r.controlMode = item.controlMode || null;
      r.remote = item.remote ? { board: item.remote.board || '', name: item.remote.name || '' } : null;
      if (typeof item.battery === 'number') { r.battery = item.battery; r.hasBattery = r.hasBattery && item.battery >= 0; }
      r.x = num(item.x, r.x); r.y = num(item.y, r.y); r.heading = num(item.heading, 0);
      r.cmd = { l: 0, r: 0 }; r.speed = 0; r.omega = 0;
    });
    UI.selected = w.robots.length ? w.robots[0].ref : null;
    UI.scopeRobot = UI.selected;
    if (UI.view) { UI.view.syncArena(); UI.view.sync(); }
    return true;
  }

  function num(v, fb) { const n = Number(v); return isFinite(n) ? n : fb; }

  function enter() {
    ensureWorld();
    mount();
    if (!UI.view) {
      // sem three.js: ainda assim a física funciona (teste/ambiente sem WebGL)
      if (!UI.mounted) {
        UI.panelVisible = true;
        startHeadlessPainter();
      }
    }
    UI.panelVisible = true;
    const w = ensureWorld();
    if (UI.view) {
      UI.view.resize();
      UI.view.syncArena();
      UI.view.sync();
      startLoop();
    }
    renderList(); renderConfig(); loadCode(); renderHud();
    // garante que o dock atual (osciloscópio por padrão) seja desenhado ao entrar
    if (!UI.scopeRobot) UI.scopeRobot = UI.selected;
    showDock(UI.dock || 'scope');
  }

  // se WebGL não estiver disponível, um painel 2D simples desenha a arena
  function startHeadlessPainter() {
    const cv = document.getElementById('roboCanvas');
    if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d');
    const paint = function () {
      const rect = cv.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.max(300, Math.round(rect.width * dpr));
      cv.height = Math.max(200, Math.round(rect.height * dpr));
      const sc = Math.min(cv.width / ARENA.w, cv.height / ARENA.h) * 0.94;
      const ox = (cv.width - ARENA.w * sc) / 2, oy = (cv.height - ARENA.h * sc) / 2;
      ctx.fillStyle = '#0a1520'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = '#e8e2d3'; ctx.fillRect(ox, oy, ARENA.w * sc, ARENA.h * sc);
      const w = ensureWorld();
      if (w.sumo) {
        ctx.beginPath(); ctx.arc(ox + w.sumo.cx * sc, oy + w.sumo.cy * sc, w.sumo.r * sc, 0, Math.PI * 2);
        ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(4, 0.05 * sc); ctx.stroke();
      }
      ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(2, 0.022 * sc);
      w.lines.forEach(function (s) {
        ctx.beginPath(); ctx.moveTo(ox + s.x1 * sc, oy + s.y1 * sc); ctx.lineTo(ox + s.x2 * sc, oy + s.y2 * sc); ctx.stroke();
      });
      ctx.strokeStyle = '#2b4a66'; w.walls.forEach(function (s) {
        ctx.beginPath(); ctx.moveTo(ox + s.x1 * sc, oy + s.y1 * sc); ctx.lineTo(ox + s.x2 * sc, oy + s.y2 * sc); ctx.stroke();
      });
      w.robots.forEach(function (r) {
        ctx.save();
        ctx.translate(ox + r.x * sc, oy + r.y * sc); ctx.rotate(r.heading);
        ctx.fillStyle = r.color; ctx.fillRect(-0.066 * sc, -0.054 * sc, 0.132 * sc, 0.108 * sc);
        ctx.fillStyle = '#111'; ctx.fillRect(-0.02 * sc, -0.06 * sc, 0.04 * sc, 0.12 * sc);
        ctx.restore();
        ctx.fillStyle = '#dbe7f3'; ctx.font = '11px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(r.ref, ox + r.x * sc, oy + r.y * sc - 0.1 * sc);
      });
      if (w.human.present) {
        ctx.beginPath(); ctx.arc(ox + w.human.x * sc, oy + w.human.y * sc, 0.09 * sc, 0, Math.PI * 2);
        ctx.fillStyle = '#3f7fd9'; ctx.fill();
      }
      requestAnimationFrame(paint);
    };
    requestAnimationFrame(paint);
  }

  // comandos externos (páginas web embutidas)
  function buzzer(ref) {
    const w = ensureWorld();
    const r = w.robots.filter(function (x) { return x.ref === ref; })[0];
    if (r) r.tone(1400, 180);
  }
  function toggleBeacon(ref) {
    const w = ensureWorld();
    const r = w.robots.filter(function (x) { return x.ref === ref; })[0];
    if (r) r.led = (r.led.r || r.led.g || r.led.b) ? { r: 0, g: 0, b: 0 } : { r: 40, g: 220, b: 255 };
  }

  /* ================================================================== */
  /*  EXPORTAÇÃO                                                         */
  /* ================================================================== */
  global.ROBOT = {
    ARENA: ARENA, WHEEL_R: WHEEL_R, TRACK: TRACK, MAX_V: MAX_V,
    World: World, Robot: Robot, MODULES: MODULES, SONGS: SONGS,
    IR_CODES: IR_CODES, IR_NAMES: IR_NAMES, parseSong: parseSong,
    compileAndRun: compileAndRun, defaultCode: defaultCode, EXAMPLE_CODES: EXAMPLE_CODES,
    starterCircuit: starterCircuitSource,
    enter: enter, mount: mount, showDock: showDock, select: selectRobot,
    get world() { return ensureWorld(); },
    get ui() { return UI; },
    addRobot: function (opts) { const r = ensureWorld().addRobot(opts || {}); if (UI.view) UI.view.syncArena(); renderList(); return r; },
    afterAdd: function (r) { if (!UI.view) return; UI.view.syncArena(); selectRobot(r.ref); renderHud(); },
    selectRef: function (ref) { selectRobot(ref); },
    onSelect: function (ref) { selectRobot(ref); },
    cloneRobot: cloneRobot, removeRobot: removeRobot,
    planModule: planModule,
    manual: manual, buzzer: buzzer, toggleBeacon: toggleBeacon,
    setTool: function (tool) {
      if (!UI.view) return;
      UI.view.tool = tool || null;
      if (UI.view.tool !== 'sensor') UI.move = null;
      refreshTools();
    },
    setRunning: function (on) { const w = ensureWorld(); UI.running = !!on; w.running = !!on; },
    compileSelected: compileSelected,
    codeFor: function (ref) { return codeForRobot((UI.world && UI.world.robots || []).filter(function (r) { return r.ref === ref; })[0]); },
    codeEdited: syncCodeBothWays,
    renderHud: renderHud,
    EMITTERS: EMITTERS,
    addEmitter: function (type, x, y, opts) {
      const w = ensureWorld();
      const e = w.addEmitter(type, x, y, opts);
      if (UI.view) UI.view.syncEmitters();
      return e;
    },
    removeEmitter: function (id) {
      const w = ensureWorld();
      const ok = w.removeEmitter(id);
      if (UI.view) UI.view.syncEmitters();
      return ok;
    },
    emitters: function () { return ensureWorld().emitters.slice(); },
    onEmitters: function () {
      if (UI.view) UI.view.syncEmitters();
      renderHud();
      if (UI.dock === 'board') renderBoardDock();
    },
    snapshot: snapshotRobots, restore: restoreRobots,
    boardModel: pcbModel,
    mountPose: function (ref, id) {
      const r = ensureWorld().robots.filter(function (x) { return x.ref === ref; })[0];
      if (!r) return null;
      const m = r.mounts.filter(function (x) { return x.id === id; })[0];
      return m ? mountLocalOf(r, m) : null;
    },
    createFromCircuit: function (choice, opts) { return createRobotFromCircuit(ensureWorld(), Object.assign({ choice: choice }, opts || {})); },
    openWizard: openRobotWizard
  };
})(typeof window !== 'undefined' ? window : globalThis);
