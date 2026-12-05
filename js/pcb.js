/* CircuitoLab — PCB real: layout, ratsnest, autorouter A* 2 camadas com EMC, DRC,
   plano GND hachurado, Gerber RS-274X, Excellon, ZIP, BOM/PnP e SVG 1:1. */
(function (global) {
  'use strict';
  const C = global.CATALOG;

  const TOP = 0, BOT = 1;

  /* ------------------------------------------------------------------ */
  /* utilidades                                                          */
  /* ------------------------------------------------------------------ */
  function rotPad(px, py, rot) {
    const r = (rot || 0) * Math.PI / 180;
    const c = Math.cos(r), s = Math.sin(r);
    return { x: px * c - py * s, y: px * s + py * c };
  }
  function padRadius(p) {
    if (p.shape === 'circle') return (p.w || 1) / 2;
    return Math.max(p.w || 1, p.h || 1) / 2;
  }
  function netWeight(name) {
    const n = String(name || '').toUpperCase();
    if (/^(GND|AGND|DGND|GNDA)$/.test(n)) return { noisy: 0, sensitive: 0, power: 1, width: 0.7 };
    if (/(12V|VM|MOT|PWR|VBAT|RAW|HV|SOLENOID|LAMP|RELAY)/.test(n)) return { noisy: 1.0, sensitive: 0, power: 1, width: 0.8 };
    if (/(5V|VCC|VDD|VBUS|VIN|VSYS|3V3)/.test(n)) return { noisy: 0.65, sensitive: 0, power: 1, width: 0.5 };
    // nó de comutação: saída de meia-ponte e bootstrap acompanham o PWM
    if (/^(PH_|VB_|SW_|LX_|BST)/.test(n)) return { noisy: 0.85, sensitive: 0, power: 1, width: 0.5 };
    if (/(SDA|SCL|ANALOG|ADC|SIG|SENSE|SENS|MIC|AUD|I2S|IO34|IO35|IO36|IO39)/.test(n)) return { noisy: 0, sensitive: 1, power: 0, width: 0.25 };
    return { noisy: 0.18, sensitive: 0.4, power: 0, width: 0.25 };
  }
  function netColor(name) {
    if (/GND/i.test(name)) return '#22c55e';
    if (/3V3/i.test(name)) return '#22d3ee';
    if (/5V|VCC|VDD/i.test(name)) return '#f59e0b';
    if (/12V|VM|VBAT|VIN|VBUS/i.test(name)) return '#ef4444';
    if (/MOT|PWM/i.test(name)) return '#fb923c';
    if (/SDA|SCL|I2C/i.test(name)) return '#a78bfa';
    if (/LED/i.test(name)) return '#fbbf24';
    if (/AUD|MIC|I2S/i.test(name)) return '#f472b6';
    if (/TX|RX|UART/i.test(name)) return '#38bdf8';
    return '#94a3b8';
  }

  /* ------------------------------------------------------------------ */
  /* layout: pads absolutos + ratsnest                                   */
  /* ------------------------------------------------------------------ */
  function layout(project) {
    const pads = [];
    const netlist = project.netlist || (global.DSL && global.DSL.buildNetlist(project));
    const padNets = (netlist && netlist.padNets) || {};
    (project.parts || []).forEach(function (inst) {
      const part = inst.part;
      if (!part) return;
      const rotated = inst.rot % 180 !== 0;
      (part.pads || []).forEach(function (p) {
        const r = rotPad(p.x || 0, p.y || 0, inst.rot);
        const w = rotated ? (p.h || p.w) : (p.w || p.h);
        const h = rotated ? (p.w || p.h) : (p.h || p.w);
        const net = padNets[inst.ref + ':' + p.n] || null;
        pads.push({
          ref: inst.ref, type: inst.type, n: p.n, label: p.label || p.n,
          net: net, x: inst.x + r.x, y: inst.y + r.y,
          w: p.shape === 'circle' ? (p.w || p.h) : w,
          h: p.shape === 'circle' ? (p.w || p.h) : h,
          r: padRadius(p), shape: p.shape || 'circle', drill: p.drill || 0,
          side: p.side || 'top', rot: inst.rot || 0
        });
      });
    });

    const byNet = {};
    pads.forEach(function (p) {
      if (!p.net) return;
      if (!byNet[p.net]) byNet[p.net] = [];
      byNet[p.net].push(p);
    });

    const ratsnest = [];
    Object.keys(byNet).forEach(function (net) {
      if (net === 'GND') return;
      const list = byNet[net];
      if (list.length < 2) return;
      const edges = mst(list);
      edges.forEach(function (e) {
        ratsnest.push({ net: net, a: e.a, b: e.b, len: Math.hypot(e.a.x - e.b.x, e.a.y - e.b.y) });
      });
    });

    // distância mínima de cada pad ao contorno (para DRC)
    return {
      pads: pads, byNet: byNet, ratsnest: ratsnest,
      w: project.w, h: project.h,
      parts: project.parts || [],
      rules: project.rules
    };
  }

  function mst(pads) {
    const n = pads.length;
    const used = new Array(n).fill(false);
    const best = new Array(n).fill(Infinity);
    const from = new Array(n).fill(-1);
    const out = [];
    best[0] = 0;
    for (let k = 0; k < n; k++) {
      let u = -1;
      for (let i = 0; i < n; i++) if (!used[i] && (u < 0 || best[i] < best[u])) u = i;
      if (u < 0) break;
      used[u] = true;
      if (from[u] >= 0) out.push({ a: pads[from[u]], b: pads[u] });
      for (let v = 0; v < n; v++) {
        if (used[v]) continue;
        const d = Math.hypot(pads[u].x - pads[v].x, pads[u].y - pads[v].y);
        if (d < best[v]) { best[v] = d; from[v] = u; }
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* A*                                                                  */
  /* ------------------------------------------------------------------ */
  function Heap() { this.c = []; this.v = []; }
  Heap.prototype.push = function (cost, val) {
    const c = this.c, v = this.v;
    let i = c.length;
    c.push(cost); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p] <= c[i]) break;
      let t = c[p]; c[p] = c[i]; c[i] = t;
      t = v[p]; v[p] = v[i]; v[i] = t;
      i = p;
    }
  };
  Heap.prototype.pop = function () {
    const c = this.c, v = this.v;
    if (!c.length) return null;
    const best = v[0], bc = c[0];
    const lc = c.pop(), lv = v.pop();
    if (c.length) {
      c[0] = lc; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < c.length && c[l] < c[m]) m = l;
        if (r < c.length && c[r] < c[m]) m = r;
        if (m === i) break;
        let t = c[i]; c[i] = c[m]; c[m] = t;
        t = v[i]; v[i] = v[m]; v[m] = t;
        i = m;
      }
    }
    return { cost: bc, val: best };
  };

  function octile(dx, dy) {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    return (ax + ay) + (Math.SQRT2 - 2) * Math.min(ax, ay);
  }

  function Router(layout, opts) {
    const o = this;
    this.layout = layout;
    this.opts = opts || {};
    this.g = Math.max(0.18, this.opts.grid || (layout.w * layout.h > 60000 ? 0.35 : layout.w * layout.h > 18000 ? 0.3 : 0.25));
    this.W = Math.ceil(layout.w / this.g) + 1;
    this.H = Math.ceil(layout.h / this.g) + 1;
    this.N = this.W * this.H;
    this.edge = (layout.rules && layout.rules.edge) || 1;
    this.clear = (layout.rules && layout.rules.clearance) || 0.2;
    this.viaD = (layout.rules && layout.rules.via) || 0.6;
    // modo de fabricação: dupla | simples | acido | jumper | laser
    this.mode = this.opts.mode || 'dupla';
    this.laser = this.mode === 'laser';
    this.oneSide = this.mode === 'simples' || this.mode === 'acido' || this.laser;
    this.jumper = this.mode === 'jumper';
    this.includeGnd = this.mode === 'simples' || this.mode === 'acido'; // sem plano: GND vira trilha
    if (this.mode === 'acido') {
      // ácido/toner: trilhas mais largas e isolamento maior
      this.clear = Math.max(this.clear, 0.35);
      this.g = Math.max(this.g, 0.32);
    }
    if (this.laser) {
      // gravação a laser: canal de isolamento em volta de cada trilha/pad
      this.clear = Math.max(this.clear, 0.18);
      this.g = Math.max(this.g, 0.25);
    }
    if (this.jumper) {
      // furo de jumper marcado por laser é maior que uma via comum
      this.viaD = Math.max(this.viaD, 0.9);
    }
    this.allowBottom = !this.oneSide;
    this.bottomBias = this.jumper ? 4.5 : 0;
    this.viaCost = this.jumper ? 16 : 38;
    // maior trilha da placa: folga extra para que redes grossas não encostem em finas
    this.wMax = this.opts.maxWidth || 0.8;

    this.block = [new Int32Array(this.N), new Int32Array(this.N)];
    this.trace = [new Int32Array(this.N), new Int32Array(this.N)];
    this.halo = [new Int32Array(this.N), new Int32Array(this.N)];
    // distância (mm) e largura do traço dono do halo: permite clearance exato
    // sem desperdiçar corredores com uma margem única superconservadora
    this.haloDist = [new Float32Array(this.N).fill(1e9), new Float32Array(this.N).fill(1e9)];
    this.haloW = [new Float32Array(this.N), new Float32Array(this.N)];
    // segunda referência (outra rede): evita falso "livre" quando a mais
    // próxima é da própria rede e há outra logo atrás
    this.halo2 = [new Int32Array(this.N), new Int32Array(this.N)];
    this.haloDist2 = [new Float32Array(this.N).fill(1e9), new Float32Array(this.N).fill(1e9)];
    this.haloW2 = [new Float32Array(this.N), new Float32Array(this.N)];
    this.viaBlock = [new Int32Array(this.N), new Int32Array(this.N)];
    this.padId = [new Int32Array(this.N).fill(-1), new Int32Array(this.N).fill(-1)];
    this.padNet = [new Int32Array(this.N), new Int32Array(this.N)];
    this.emit = [new Float32Array(this.N), new Float32Array(this.N)];
    this.sens = [new Float32Array(this.N), new Float32Array(this.N)];
    this.edgeBlock = new Uint8Array(this.N);
    this.viaBan = new Uint8Array(this.N);   // 1 = via proibida (pad/furo)
    this.viaOcc = new Uint8Array(this.N);   // 1 = já existe via aqui (qualquer net)
    this.body = [new Uint8Array(this.N), new Uint8Array(this.N)]; // carcaça dos componentes (evitar passar por baixo)

    // bloqueio de borda
    const eg = Math.max(1, Math.round(this.edge / this.g));
    for (let y = 0; y < this.H; y++) {
      for (let x = 0; x < this.W; x++) {
        if (x < eg || y < eg || x >= this.W - eg || y >= this.H - eg) this.edgeBlock[y * this.W + x] = 1;
      }
    }

    // pads
    const self = this;
    layout.pads.forEach(function (p, id) {
      // raio de canto para retângulos: garante clearance também nas diagonais
      const pr = p.shape === 'circle' ? p.r : Math.hypot(p.w || 0, p.h || 0) / 2;
      const half = Math.ceil((pr + self.clear + 0.45) / self.g) + 1;
      const cx = p.x / self.g, cy = p.y / self.g;
      const ix0 = Math.max(0, Math.floor(cx - half)), ix1 = Math.min(self.W - 1, Math.ceil(cx + half));
      const iy0 = Math.max(0, Math.floor(cy - half)), iy1 = Math.min(self.H - 1, Math.ceil(cy + half));
      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
          const dx = (x + 0.5 - cx) * self.g, dy = (y + 0.5 - cy) * self.g;
          const inside = p.shape === 'circle'
            ? Math.hypot(dx, dy) <= p.r + 0.001
            : Math.abs(dx) <= p.w / 2 + 0.001 && Math.abs(dy) <= p.h / 2 + 0.001;
          const idx = y * self.W + x;
          const ni = p.net ? self.netIndex(p.net) : 0;
          if (inside) {
            // SMD só existe na face em que é soldado; PTH atravessa as duas
            const both = !!p.drill;
            if (both || p.side !== 'bottom') {
              self.padId[TOP][idx] = id;
              self.padNet[TOP][idx] = ni;
            }
            if (both || p.side === 'bottom') {
              self.padId[BOT][idx] = id;
              self.padNet[BOT][idx] = ni;
            }
          }
          // folga de pad: mantém corredores curtos entre pads próximos;
          // a folga de redes grossas é tratada no halo das trilhas
          if (Math.hypot(dx, dy) <= pr + self.clear + self.wMax / 2 + 0.08) {
            if (!self.block[TOP][idx]) self.block[TOP][idx] = ni;
            else if (self.block[TOP][idx] !== ni) self.block[TOP][idx] = -2;
            if (!self.block[BOT][idx]) self.block[BOT][idx] = ni;
            else if (self.block[BOT][idx] !== ni) self.block[BOT][idx] = -2;
          }
        }
      }
      // furo sem rede (montagem): bloqueia tudo em volta; furos de pads já têm halo próprio
      if (p.drill && !p.net) self.markHole(p.x, p.y, p.drill / 2 + self.clear / 2);
    });
    // reafirma o interior dos pads (pode ter sido marcado como conflito por halos vizinhos)
    layout.pads.forEach(function (p) {
      const half = Math.ceil((p.r + self.clear) / self.g) + 1;
      const cx = p.x / self.g, cy = p.y / self.g;
      const ix0 = Math.max(0, Math.floor(cx - half)), ix1 = Math.min(self.W - 1, Math.ceil(cx + half));
      const iy0 = Math.max(0, Math.floor(cy - half)), iy1 = Math.min(self.H - 1, Math.ceil(cy + half));
      const ni = p.net ? self.netIndex(p.net) : 0;
      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
          const dx = (x + 0.5 - cx) * self.g, dy = (y + 0.5 - cy) * self.g;
          const inside = p.shape === 'circle'
            ? Math.hypot(dx, dy) <= p.r + 0.001
            : Math.abs(dx) <= p.w / 2 + 0.001 && Math.abs(dy) <= p.h / 2 + 0.001;
          if (!inside) continue;
          const idx = y * self.W + x;
          // mesmo critério da marcação: SMD só no lado soldado, PTH nas duas faces
          if (p.drill || p.side !== 'bottom') {
            self.block[TOP][idx] = ni;
            self.padNet[TOP][idx] = ni;
          }
          if (p.drill || p.side === 'bottom') {
            self.block[BOT][idx] = ni;
            self.padNet[BOT][idx] = ni;
          }
        }
      }
    });

    // mapa de sensibilidade em volta de pads de nets sensíveis
    layout.pads.forEach(function (p) {
      if (!p.net) return;
      const w = netWeight(p.net);
      if (!w.sensitive) return;
      self.addBlob(self.sens, p.x, p.y, 2.2, 2.2);
    });
    // emissividade em volta de pads ruidosos
    layout.pads.forEach(function (p) {
      if (!p.net) return;
      const w = netWeight(p.net);
      if (!w.noisy) return;
      self.addBlob(self.emit, p.x, p.y, 1.2, 0.5);
    });

    // zonas onde NENHUMA via pode ser perfurada: pads, furos e afins
    // (raio do pad + metal da via + clearance + folga de grade)
    const vHalf = this.viaD / 2 + this.clear + 0.25;
    layout.pads.forEach(function (p) {
      const pr = p.shape === 'circle' ? p.r : Math.hypot(p.w || 0, p.h || 0) / 2;
      self.banVia(p.x, p.y, pr + vHalf);
      if (p.drill) self.banVia(p.x, p.y, p.drill / 2 + vHalf);
    });

    // carcaça dos componentes: penalidade suave para não atravessar por baixo
    (layout.parts || []).forEach(function (inst) {
      if (!inst.part) return;
      const hw = inst.part.w / 2 + 0.1, hh = inst.part.h / 2 + 0.1;
      const rot = (inst.rot || 0) * Math.PI / 180;
      const c = Math.cos(rot), s = Math.sin(rot);
      const rad = Math.ceil(Math.hypot(hw, hh) / self.g) + 1;
      const cx = inst.x / self.g, cy = inst.y / self.g;
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const ix = Math.round(cx - 0.5) + dx, iy = Math.round(cy - 0.5) + dy;
          if (ix < 0 || iy < 0 || ix >= self.W || iy >= self.H) continue;
          const wx = (ix + 0.5 - cx) * self.g, wy = (iy + 0.5 - cy) * self.g;
          const lx = wx * c + wy * s, ly = -wx * s + wy * c;
          if (Math.abs(lx) <= hw && Math.abs(ly) <= hh) {
            const idx = iy * self.W + ix;
            self.body[TOP][idx] = 1;
            self.body[BOT][idx] = 1;
          }
        }
      }
    });

    /* matriz-base pronta: a ocupação fixa (pads, borda, furos e carcaças)
       é calculada uma única vez. Cada tentativa de rota reinicia apenas as
       camadas dinâmicas sobre esta base — trocar de ordem, refazer caminhos
       ou testar combinações não custa reconstruir a placa. */
    this.base = {
      block: [new Int32Array(this.block[TOP]), new Int32Array(this.block[BOT])],
      padId: [new Int32Array(this.padId[TOP]), new Int32Array(this.padId[BOT])],
      padNet: [new Int32Array(this.padNet[TOP]), new Int32Array(this.padNet[BOT])],
      edgeBlock: new Uint8Array(this.edgeBlock),
      viaBan: new Uint8Array(this.viaBan)
    };
    this.builds = 1;
  }

  // reinicia a ocupação dinâmica reaproveitando a matriz-base
  Router.prototype.reset = function () {
    for (let l = 0; l < 2; l++) {
      this.trace[l].fill(0);
      this.halo[l].fill(0); this.haloDist[l].fill(1e9); this.haloW[l].fill(0);
      this.halo2[l].fill(0); this.haloDist2[l].fill(1e9); this.haloW2[l].fill(0);
      this.viaBlock[l].fill(0);
    }
    this.viaOcc.fill(0);
    this.viaBan.set(this.base.viaBan);
    // o contador de visitas NÃO volta a zero: os arrays _seen/_closed ainda
    // guardam marcas da rodada anterior e um stamp repetido pareceria válido.
    if (!this._stamp) this._stamp = 1;
    return this;
  };
  // reaplica uma rota já planejada sem refazer A*
  Router.prototype.replay = function (rec) {
    if (!rec || rec.link) return;
    for (let i = 1; i < rec.pts.length; i++) {
      const a = rec.pts[i - 1], b = rec.pts[i];
      if (a.layer === b.layer) this.markSeg(a, b, a.layer, rec.nidx, rec.width);
    }
    (rec.vias || []).forEach(function (v) {
      const c = this.cell(v.x, v.y);
      this.markVia(v.ix === undefined ? c.x : v.ix, v.iy === undefined ? c.y : v.iy, rec.nidx);
    }, this);
  };
  Router.prototype.banVia = function (x, y, radius) {
    const rg = Math.ceil(radius / this.g);
    const cx = Math.round(x / this.g - 0.5), cy = Math.round(y / this.g - 0.5);
    for (let dy = -rg; dy <= rg; dy++) {
      for (let dx = -rg; dx <= rg; dx++) {
        if (Math.hypot(dx, dy) * this.g > radius) continue;
        const ix = cx + dx, iy = cy + dy;
        if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) continue;
        this.viaBan[iy * this.W + ix] = 1;
      }
    }
  };
  Router.prototype.netIndex = function (net) {
    if (!this.netIdx) {
      this.netIdx = {};
      const names = Object.keys(this.layout.byNet).sort();
      names.forEach(function (n, i) { this.netIdx[n] = i + 1; }, this);
    }
    return this.netIdx[net] || 0;
  };
  Router.prototype.cell = function (x, y) {
    const ix = Math.round(x / this.g - 0.5), iy = Math.round(y / this.g - 0.5);
    return { x: Math.max(0, Math.min(this.W - 1, ix)), y: Math.max(0, Math.min(this.H - 1, iy)) };
  };
  Router.prototype.addBlob = function (arr, x, y, radius, amp) {
    const rg = Math.ceil(radius / this.g);
    const cx = Math.round(x / this.g - 0.5), cy = Math.round(y / this.g - 0.5);
    for (let dy = -rg; dy <= rg; dy++) {
      for (let dx = -rg; dx <= rg; dx++) {
        const ix = cx + dx, iy = cy + dy;
        if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) continue;
        const d = Math.hypot(dx, dy) * this.g;
        if (d > radius) continue;
        const idx = iy * this.W + ix;
        arr[TOP][idx] += amp * (1 - d / radius) * (1 - d / radius);
        arr[BOT][idx] += amp * (1 - d / radius) * (1 - d / radius);
      }
    }
  };
  Router.prototype.markHole = function (x, y, radius) {
    const rg = Math.ceil(radius / this.g);
    const cx = Math.round(x / this.g - 0.5), cy = Math.round(y / this.g - 0.5);
    for (let dy = -rg; dy <= rg; dy++) {
      for (let dx = -rg; dx <= rg; dx++) {
        if (dx * dx + dy * dy > rg * rg) continue;
        const ix = cx + dx, iy = cy + dy;
        if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) continue;
        const idx = iy * this.W + ix;
        this.block[TOP][idx] = -1;
        this.block[BOT][idx] = -1;
      }
    }
  };
  Router.prototype.passable = function (idx, layer, netIdx, isTarget, relax) {
    if (!isTarget && this.edgeBlock[idx]) {
      // permite começar/terminar dentro do edge se for pad
      if (this.padNet[layer][idx] !== netIdx) return false;
    }
    const b = this.block[layer][idx];
    if (b && b !== netIdx) return false;
    // cobre de outra rede NUNCA é atravessado, nem no modo relaxado
    const t = this.trace[layer][idx];
    if (t && t !== netIdx) return false;
    const h = this.halo[layer][idx];
    if (h && h !== netIdx && !relax) {
      // clearance real: clear + meia-largura do traço vizinho + meia-largura atual
      const need = this.clear + (this.haloW[layer][idx] + (this._curW || 0.25)) / 2;
      if (this.haloDist[layer][idx] < need - 0.02) return false;
    }
    const h2 = this.halo2[layer][idx];
    if (h2 && h2 !== netIdx && !relax) {
      const need2 = this.clear + (this.haloW2[layer][idx] + (this._curW || 0.25)) / 2;
      if (this.haloDist2[layer][idx] < need2 - 0.02) return false;
    }
    const vb = this.viaBlock[layer][idx];
    if (vb && vb !== netIdx && !relax) return false;
    return true;
  };
  Router.prototype.markTrace = function (ix, iy, layer, netIdx, width) {
    const idx = iy * this.W + ix;
    this.trace[layer][idx] = netIdx;
    const r = Math.ceil((this.clear + width / 2 + this.wMax / 2 + 0.1) / this.g);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        const x = ix + dx, y = iy + dy;
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const j = y * this.W + x;
        if (this.trace[layer][j] && this.trace[layer][j] !== netIdx) continue;
        const d = Math.hypot(dx, dy) * this.g;
        // guarda as duas redes mais próximas: o clearance é decidido no plano
        const h1 = this.halo[layer][j];
        if (!h1) {
          this.halo[layer][j] = netIdx; this.haloDist[layer][j] = d; this.haloW[layer][j] = width;
        } else if (h1 === netIdx) {
          if (d < this.haloDist[layer][j]) { this.haloDist[layer][j] = d; this.haloW[layer][j] = width; }
        } else if (d < this.haloDist[layer][j]) {
          // desloca a primeira para a segunda (se for de outra rede)
          const h2 = this.halo2[layer][j];
          if (!h2 || h1 !== h2) {
            this.halo2[layer][j] = h1; this.haloDist2[layer][j] = this.haloDist[layer][j]; this.haloW2[layer][j] = this.haloW[layer][j];
          }
          this.halo[layer][j] = netIdx; this.haloDist[layer][j] = d; this.haloW[layer][j] = width;
        } else if (h1 !== netIdx && (!this.halo2[layer][j] || this.halo2[layer][j] === netIdx || d < this.haloDist2[layer][j])) {
          this.halo2[layer][j] = netIdx; this.haloDist2[layer][j] = d; this.haloW2[layer][j] = width;
        }
      }
    }
  };
  Router.prototype.viaPlaceable = function (ix, iy, netIdx, relax) {
    const idx = iy * this.W + ix;
    if (this.viaBan[idx] || this.viaOcc[idx]) return false;
    if (this.padId[TOP][idx] !== -1 || this.padId[BOT][idx] !== -1) return false;
    if (this.edgeBlock[idx]) return false;
    if (!this.passable(idx, TOP, netIdx, false, relax)) return false;
    if (!this.passable(idx, BOT, netIdx, false, relax)) return false;
    // clearance de metal: nenhum traço de outra rede perto do anel da via
    const rg = Math.ceil((this.viaD / 2 + this.clear + this.wMax / 2 + 0.42) / this.g);
    for (let dy = -rg; dy <= rg; dy++) {
      for (let dx = -rg; dx <= rg; dx++) {
        if (Math.hypot(dx, dy) * this.g > rg * this.g) continue;
        const x = ix + dx, y = iy + dy;
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const j = y * this.W + x;
        const t0 = this.trace[TOP][j], t1 = this.trace[BOT][j];
        if ((t0 && t0 !== netIdx) || (t1 && t1 !== netIdx)) return false;
      }
    }
    return true;
  };
  Router.prototype.markVia = function (ix, iy, netIdx) {
    if (this.viaOcc[iy * this.W + ix]) return false;
    // raio de ocupação: garante afastamento via-via >= viaD + clearance
    const rOcc = Math.ceil((this.viaD + this.clear + 0.05) / this.g);
    // raio de bloqueio: garante afastamento via-traço >= viaD/2 + clearance + w/2
    const rBlk = Math.ceil((this.viaD / 2 + this.clear + this.wMax / 2 + 0.42) / this.g);
    const rMax = Math.max(rOcc, rBlk);
    for (let dy = -rMax; dy <= rMax; dy++) {
      for (let dx = -rMax; dx <= rMax; dx++) {
        const d = Math.hypot(dx, dy);
        const x = ix + dx, y = iy + dy;
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const j = y * this.W + x;
        if (d <= rOcc) this.viaOcc[j] = 1;
        if (d <= rBlk) {
          if (!this.viaBlock[TOP][j]) this.viaBlock[TOP][j] = netIdx;
          if (!this.viaBlock[BOT][j]) this.viaBlock[BOT][j] = netIdx;
        }
      }
    }
    return true;
  };
  // célula de grade mais próxima DENTRO do pad (evita começar fora da ilha)
  Router.prototype.padCell = function (pad, layer) {
    // SMD só existe na face em que é soldado; PTH atravessa as duas
    if (!pad.drill && (pad.side === 'bottom' ? layer !== BOT : layer !== TOP)) return null;
    const px = pad.x / this.g, py = pad.y / this.g;
    const cx = Math.round(px - 0.5), cy = Math.round(py - 0.5);
    const rad = Math.ceil((pad.r + this.clear + this.g) / this.g) + 2;
    let best = null, bd = Infinity;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const ix = cx + dx, iy = cy + dy;
        if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) continue;
        const idx = iy * this.W + ix;
        if (this.padId[layer][idx] !== pad.id) continue;
        if (this.edgeBlock[idx]) continue;
        const d = Math.hypot(ix + 0.5 - px, iy + 0.5 - py);
        if (d < bd) { bd = d; best = { x: ix, y: iy }; }
      }
    }
    if (!best) {
      for (let dy = -rad; dy <= rad && !best; dy++) {
        for (let dx = -rad; dx <= rad && !best; dx++) {
          const ix = cx + dx, iy = cy + dy;
          if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) continue;
          if (this.padId[layer][iy * this.W + ix] === pad.id) best = { x: ix, y: iy };
        }
      }
    }
    return best || this.cell(pad.x, pad.y);
  };
  // linha reta (0/45/90°) livre entre duas células da mesma camada
  Router.prototype.lineClear = function (a, b, layer, netIdx) {
    const dx = b.ix - a.ix, dy = b.iy - a.iy;
    const adx = Math.abs(dx), ady = Math.abs(dy);
    if (adx && ady && adx !== ady) return false;
    const n = Math.max(adx, ady);
    if (n < 2) return true;
    const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const relax = !!this._relax;
    for (let k = 1; k <= n; k++) {
      const ix = a.ix + sx * k, iy = a.iy + sy * k;
      if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) return false;
      const idx = iy * this.W + ix;
      if (this.viaOcc[idx]) return false; // nunca passar por cima de outra via
      if (!this.passable(idx, layer, netIdx, false, relax)) return false;
      if (sx && sy) {
        if (!this.passable((a.iy + sy * (k - 1)) * this.W + (a.ix + sx * k), layer, netIdx, false, relax)) return false;
        if (!this.passable((a.iy + sy * k) * this.W + (a.ix + sx * (k - 1)), layer, netIdx, false, relax)) return false;
      }
    }
    return true;
  };
  // troca escadas por retas longas em 45°/90° (visual e elétrico mais limpos)
  Router.prototype.simplifyCells = function (cells, netIdx) {
    if (cells.length <= 2) return cells.slice();
    const out = [cells[0]];
    let i = 0;
    while (i < cells.length - 1) {
      const c = cells[i];
      let j = i + 1;
      for (let k = cells.length - 1; k > i + 1; k--) {
        if (cells[k].layer !== c.layer) continue;
        if (this.lineClear(c, cells[k], c.layer, netIdx)) { j = k; break; }
      }
      out.push(cells[j]);
      i = j;
    }
    return out;
  };
  Router.prototype.markSeg = function (a, b, layer, netIdx, width) {
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(L / (this.g * 0.6)));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const ix = Math.max(0, Math.min(this.W - 1, Math.floor((a.x + (b.x - a.x) * t) / this.g)));
      const iy = Math.max(0, Math.min(this.H - 1, Math.floor((a.y + (b.y - a.y) * t) / this.g)));
      this.markTrace(ix, iy, layer, netIdx, width);
    }
  };

  Router.prototype.astar = function (start, goal, netIdx, width, pref) {
    const W = this.W, N = this.N;
    const stamp = ++this._stamp || (this._stamp = 1);
    if (!this._g) {
      this._g = new Float32Array(N * 2);
      this._from = new Int32Array(N * 2);
      this._seen = new Int32Array(N * 2);
      this._closed = new Int32Array(N * 2);
      this._dir = new Int8Array(N * 2);
    }
    const g = this._g, from = this._from, seen = this._seen, closed = this._closed, dirs = this._dir;
    const heap = new Heap();
    const netOff = netIdx;
    const sx = start.x, sy = start.y, gx = goal.x, gy = goal.y;

    function key(ix, iy, layer) { return (iy * W + ix) * 2 + layer; }
    const sk = key(sx, sy, start.layer);
    g[sk] = 0; seen[sk] = stamp; from[sk] = -1; dirs[sk] = -1;
    heap.push(octile(gx - sx, gy - sy), sk);

    const emcWeight = pref === 'sensitive' ? 7.5 : (pref === 'noisy' ? 2.0 : 3.0);
    const bias = pref === 'sensitive' ? [0, 2.5] : (pref === 'noisy' ? [2.2, 0] : [0, 0.45]);
    const viaCost = this.viaCost;
    const bottomBias = this.bottomBias;
    let goalKey = -1, iter = 0;

    while (heap.c.length && iter++ < 1200000) {
      const cur = heap.pop();
      const ck = cur.val;
      if (seen[ck] !== stamp) continue;
      if (closed[ck] === stamp) continue;
      closed[ck] = stamp;
      const layer = ck & 1;
      const idx = ck >> 1;
      const cxi = idx % W, cyi = (idx / W) | 0;
      // pads furados (through-hole) são acessíveis pelas duas faces
      const okLayer = goal.anyLayer || layer === goal.layer;
      if (okLayer && cxi === gx && cyi === gy) { goalKey = ck; break; }
      if (okLayer && this.padId[layer][idx] === goal.id) { goalKey = ck; break; }
      const gc = g[ck];
      const relax = this._relax;

      // troca de camada (só onde a via/jumper é fisicamente legal)
      if (this.allowBottom && this.viaPlaceable(cxi, cyi, netOff, relax)) {
        const nk = key(cxi, cyi, 1 - layer);
        const ncost = gc + viaCost;
        if (seen[nk] !== stamp || ncost < g[nk]) {
          seen[nk] = stamp; g[nk] = ncost; from[nk] = ck; dirs[nk] = -2;
          heap.push(ncost + octile(gx - cxi, gy - cyi), nk);
        }
      }

      for (let d = 0; d < 8; d++) {
        const ox = d === 0 ? 1 : d === 1 ? -1 : d === 2 ? 0 : d === 3 ? 0 : d === 4 ? 1 : d === 5 ? 1 : d === 6 ? -1 : -1;
        const oy = d === 0 ? 0 : d === 1 ? 0 : d === 2 ? 1 : d === 3 ? -1 : d === 4 ? 1 : d === 5 ? -1 : d === 6 ? 1 : -1;
        const nx = cxi + ox, ny = cyi + oy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= this.H) continue;
        const ni = ny * W + nx;
        const isTarget = this.padId[layer][ni] === goal.id;
        if (!this.passable(ni, layer, netOff, isTarget, relax)) continue;
        if (ox && oy) {
          const a1 = cyi * W + nx, a2 = ny * W + cxi;
          if (!this.passable(a1, layer, netOff, false, relax) || !this.passable(a2, layer, netOff, false, relax)) continue;
        }
        const nk = key(nx, ny, layer);
        let step = (ox && oy) ? Math.SQRT2 : 1;
        let turn = 0;
        const pdir = dirs[ck];
        if (pdir >= 0 && pdir !== d && pdir !== -1) turn = 0.35;
        // penalidade EMC
        let emc = 0;
        if (pref === 'sensitive') emc = this.emit[layer][ni] * emcWeight;
        else if (pref === 'noisy') emc = this.sens[layer][ni] * emcWeight;
        else emc = (this.emit[layer][ni] + this.sens[layer][ni]) * 0.6;
        let ncost = gc + step + turn + bias[layer] + emc + this.body[layer][ni] * 0.35 + (this.trace[layer][ni] === netOff ? 0.4 : 0);
        // jumpers (face inferior) são caros: só quando não há caminho na face superior
        if (layer === BOT && bottomBias) ncost += bottomBias;
        // modo ácido/simples: sem cobre na face inferior, nada de descer
        if (!this.allowBottom && layer === BOT) continue;
        if (relax && this.halo[layer][ni] && this.halo[layer][ni] !== netOff) ncost += 26;
        if (relax && this.viaBlock[layer][ni] && this.viaBlock[layer][ni] !== netOff) ncost += 40;
        if (seen[nk] !== stamp || ncost < g[nk] - 1e-6) {
          seen[nk] = stamp; g[nk] = ncost; from[nk] = ck; dirs[nk] = d;
          heap.push(ncost + octile(gx - nx, gy - ny), nk);
        }
      }
    }
    this._lastAstar = { iters: iter, goalKey: goalKey, reached: 0, start: [sx, sy], goal: [gx, gy], stamp: stamp };
    if (goalKey < 0) return null;
    // reconstrói
    const cells = [];
    let k = goalKey, guard = 0;
    while (k >= 0 && guard++ < 200000) {
      cells.push({ ix: (k >> 1) % W, iy: ((k >> 1) / W) | 0, layer: k & 1 });
      k = from[k];
    }
    cells.reverse();
    return cells;
  };

  // planeja um traço (A* + simplificação) sem marcar ocupação
  Router.prototype.planEdge = function (a, b, netIdx, width, pref) {
    this._curW = width;
    // jumper começa sempre na face superior; desce só quando precisa
    const tryLayers = this.mode === 'dupla' ? [TOP, BOT] : [TOP];
    let best = null, relaxed = false, startLayer = TOP;
    // placa de 1 face: nunca relaxa o clearance; se não couber, vira fio de ligação
    const maxPass = this.oneSide ? 1 : 2;
    for (let pass = 0; pass < maxPass && !best; pass++) {
      const rlx = pass === 1;
      this._relax = rlx;
      for (let li = 0; li < tryLayers.length; li++) {
        const sa = this.padCell(a, tryLayers[li]);
        const sb = this.padCell(b, tryLayers[li]);
        if (!sa || !sb) continue;
        const cells = this.astar({ x: sa.x, y: sa.y, layer: tryLayers[li], id: a.id }, { x: sb.x, y: sb.y, layer: tryLayers[li], id: b.id, anyLayer: !!b.drill }, netIdx, width, pref);
        if (cells) { best = cells; startLayer = tryLayers[li]; relaxed = rlx; break; }
      }
    }
    this._relax = false;
    if (!best) {
      const sa = this.cell(a.x, a.y), sb = this.cell(b.x, b.y);
      this._lastFail = { start: [sa.x, sa.y], goal: [sb.x, sb.y], astar: this._lastAstar };
      return null;
    }

    const cells = this.simplifyCells(best, netIdx);
    const pts = [];
    const viaPts = [];
    // matemática arredondada na saída: coordenadas em 0,01 mm (resolução real
    // de fabricação) — números curtos, Gerber/DRC estáveis e desenho leve.
    const q = function (v) { return Math.round(v * 100) / 100; };
    pts.push({ x: q(a.x), y: q(a.y), layer: startLayer });
    let prevLayer = startLayer;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const p = { x: q((c.ix + 0.5) * this.g), y: q((c.iy + 0.5) * this.g), layer: c.layer };
      if (i > 0 && c.layer !== prevLayer) {
        p.via = true;
        viaPts.push({ x: p.x, y: p.y, ix: c.ix, iy: c.iy });
      }
      prevLayer = c.layer;
      const prev = pts[pts.length - 1];
      if (Math.hypot(p.x - prev.x, p.y - prev.y) > this.g * 0.35) pts.push(p);
    }
    // encosta exatamente no centro do pad de destino (conectividade garantida)
    const endLayer = cells[cells.length - 1].layer;
    const lastPt = pts[pts.length - 1];
    if (Math.hypot(lastPt.x - b.x, lastPt.y - b.y) > 0.02) pts.push({ x: q(b.x), y: q(b.y), layer: endLayer });
    else { lastPt.x = q(b.x); lastPt.y = q(b.y); lastPt.layer = endLayer; }
    return { pts: pts, viaPts: viaPts, cells: best, relaxed: relaxed };
  };
  Router.prototype.banViaTemp = function (x, y, radius) {
    const rg = Math.ceil(radius / this.g);
    const cx = Math.round(x / this.g - 0.5), cy = Math.round(y / this.g - 0.5);
    const changed = [];
    for (let dy = -rg; dy <= rg; dy++) {
      for (let dx = -rg; dx <= rg; dx++) {
        const ix = cx + dx, iy = cy + dy;
        if (ix < 0 || iy < 0 || ix >= this.W || iy >= this.H) continue;
        const idx = iy * this.W + ix;
        if (!this.viaBan[idx]) { this.viaBan[idx] = 1; changed.push(idx); }
      }
    }
    return changed;
  };
  Router.prototype.routeEdge = function (a, b, netIdx, width, pref) {
    const minD = this.viaD + this.clear;
    const bans = [];
    let plan = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      plan = this.planEdge(a, b, netIdx, width, pref);
      if (!plan) break;
      // duas vias da MESMA conexão não podem nascer coladas: replaneja
      let bad = null;
      for (let i = 0; i < plan.viaPts.length && !bad; i++) {
        for (let j = i + 1; j < plan.viaPts.length; j++) {
          const d = Math.hypot(plan.viaPts[i].x - plan.viaPts[j].x, plan.viaPts[i].y - plan.viaPts[j].y);
          if (d < minD - 0.01) { bad = plan.viaPts[j]; break; }
        }
      }
      if (!bad) break;
      bans.push(this.banViaTemp(bad.x, bad.y, minD));
    }
    bans.forEach(function (list) { list.forEach(function (idx) { this.viaBan[idx] = 0; }, this); }, this);
    if (!plan) return null;
    // marca ocupação acompanhando a polilinha final
    for (let i = 1; i < plan.pts.length; i++) {
      const p0 = plan.pts[i - 1], p1 = plan.pts[i];
      this.markSeg(p0, p1, p0.layer, netIdx, width);
    }
    const vias = [];
    plan.viaPts.forEach(function (vp) {
      if (this.markVia(vp.ix, vp.iy, netIdx)) vias.push({ x: vp.x, y: vp.y, ix: vp.ix, iy: vp.iy, d: this.viaD, laser: this.jumper });
    }, this);
    return { pts: plan.pts, vias: vias, cells: plan.cells, relaxed: plan.relaxed, jumper: this.jumper };
  };

  /* rota todos os nets; GND fica no plano.
     strategy 0 = ordem natural (ruidosos primeiro, sensíveis por último)
     strategy 1 = varredura por X (barramentos internos primeiro)                */
  function routeOrder(lay, opts, strategy) {
    opts = opts || {};
    const mode = opts.mode || 'dupla';
    const includeGnd = mode === 'simples' || mode === 'acido';
    const netOrder = Object.keys(lay.byNet).filter(function (n) {
      if (n === 'GND' && !includeGnd) return false;
      return lay.byNet[n].length > 1;
    });
    const rules = lay.rules || {};
    const widthOf = function (net) {
      const w = netWeight(net);
      let width = Math.max(w.width, rules.trace || 0.25);
      // ácido/toner: trilhas grossas para não abrir no corrosivo
      if (mode === 'acido') width = Math.max(width, (w.power || net === 'GND') ? 0.8 : 0.6);
      if (net === 'GND') width = Math.max(width, mode === 'acido' ? 0.8 : 0.7);
      return width;
    };
    let maxWidth = rules.trace || 0.25;
    netOrder.forEach(function (n) { maxWidth = Math.max(maxWidth, widthOf(n)); });
    const shared = !!opts._router;
    // a matriz-base é construída uma única vez; tentativas seguintes só
    // reiniciam as camadas dinâmicas (matriz pré-pronta)
    const r = opts._router || new Router(lay, Object.assign({}, opts, { mode: mode, maxWidth: maxWidth }));
    if (shared) { r.reset(); r._relax = false; r._curW = 0.25; }
    const noisy = [], sensitive = [], normal = [];
    netOrder.forEach(function (net) {
      const w = netWeight(net);
      const item = { net: net, w: w };
      if (w.noisy >= 0.6) noisy.push(item);
      else if (w.sensitive) sensitive.push(item);
      else normal.push(item);
    });
    const sweep = function (a, b) {
      const pa = lay.byNet[a.net] || [], pb = lay.byNet[b.net] || [];
      let xa = -Infinity, xb = -Infinity;
      for (let i = 0; i < pa.length; i++) if (pa[i].x > xa) xa = pa[i].x;
      for (let i = 0; i < pb.length; i++) if (pb[i].x > xb) xb = pb[i].x;
      return (xa - xb) || a.net.localeCompare(b.net);
    };
    let ordered;
    if (strategy === 1) {
      ordered = noisy.sort(function (a, b) { return (b.w.noisy - a.w.noisy) || sweep(a, b); })
        .concat(normal.sort(sweep)).concat(sensitive.sort(sweep));
    } else {
      // ruidosos primeiro (evitam pads sensíveis), depois normais, sensíveis por último (evitam traços ruidosos)
      ordered = noisy.sort(function (a, b) { return b.w.noisy - a.w.noisy; })
        .concat(normal).concat(sensitive);
    }
    // sem plano GND: roteia o GND primeiro (trilha larga e limpa), sinais contornam
    const orderMode = opts.order || '';
    if (orderMode) {
      // ordem alternativa para placa de 1 face: redes curtas/compactas primeiro,
      // GND (longo, muitos pads) por último libera corredores apertados
      const spanOf = function (net) {
        const pa = lay.byNet[net] || [];
        if (!pa.length) return 0;
        let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
        pa.forEach(function (p) {
          if (p.x < minx) minx = p.x; if (p.x > maxx) maxx = p.x;
          if (p.y < miny) miny = p.y; if (p.y > maxy) maxy = p.y;
        });
        return Math.hypot(maxx - minx, maxy - miny) + pa.length * 0.5;
      };
      // distância até a borda da placa: as trilhas mais externas saem primeiro e
      // fecham o contorno, deixando os corredores internos livres para as curtas.
      const borderDist = function (p) { return Math.min(p.x, p.y, lay.w - p.x, lay.h - p.y); };
      const netBorder = function (net) {
        let m = Infinity;
        (lay.byNet[net] || []).forEach(function (p) { const d = borderDist(p); if (d < m) m = d; });
        return m === Infinity ? 0 : m;
      };
      if (orderMode === 'compact') ordered.sort(function (a, b) { return spanOf(a.net) - spanOf(b.net); });
      else if (orderMode === 'outward') {
        // de fora para dentro: nets que encostam na borda primeiro, depois os
        // mais longos; o miolo fica com os caminhos curtos e diretos.
        ordered.sort(function (a, b) {
          return (netBorder(a.net) - netBorder(b.net)) || (spanOf(b.net) - spanOf(a.net));
        });
      }
      else if (orderMode === 'longfirst') {
        // redes longas primeiro: sinal crítico atravessa a placa com espaço livre
        ordered.sort(function (a, b) { return spanOf(b.net) - spanOf(a.net); });
      } else if (orderMode === 'critical') {
        // comando de gate (curto e crítico) abre caminho pela placa toda;
        // alimentação depois, GND por último
        const rank = function (item) {
          const n = item.net.toUpperCase();
          if (/^(HIN|LIN|GATE_|GH_|GL_)/.test(n)) return 0;
          if (n === 'GND' || n === 'AGND') return 3;
          if (item.w.power) return 1;
          return 2;
        };
        ordered.sort(function (a, b) { return (rank(a) - rank(b)) || (spanOf(b.net) - spanOf(a.net)); });
      }
      else if (orderMode === 'gndlast') {
        ordered = ordered.filter(function (x) { return x.net !== 'GND'; })
          .concat(ordered.filter(function (x) { return x.net === 'GND'; }));
      } else if (orderMode === 'signal') {
        // sinais (inclui sensíveis) primeiro, alimentação no fim, GND por último
        const rank = function (item) {
          if (item.net === 'GND') return 3;
          return (item.w.power || item.w.noisy >= 0.6) ? 2 : 0;
        };
        ordered.sort(function (a, b) { return (rank(a) - rank(b)) || (spanOf(a.net) - spanOf(b.net)); });
      } else if (orderMode === 'gndfirst') {
        const gi = ordered.findIndex(function (x) { return x.net === 'GND'; });
        if (gi > 0) ordered.unshift(ordered.splice(gi, 1)[0]);
      } else if (orderMode === 'bus') {
        // laser/1 face: barramentos sensíveis primeiro, alimentação 3V3 logo
        // depois e o restante por último (evita SDA/SCL presos no fim)
        const rank = function (item) {
          if (item.w.sensitive) return 0;
          if (/3V3|VCC|VDD|5V|VIN|VBUS/i.test(item.net)) return 1;
          return 2;
        };
        ordered.sort(function (a, b) { return (rank(a) - rank(b)) || (spanOf(a.net) - spanOf(b.net)); });
      } else if (orderMode === 'buspower') {
        // variante: alimentação 3V3 abre o corredor antes dos sinais
        const rank = function (item) {
          if (/3V3|VCC|VDD/i.test(item.net)) return 0;
          if (item.w.sensitive) return 1;
          if (item.w.power || item.w.noisy >= 0.6) return 3;
          return 2;
        };
        ordered.sort(function (a, b) { return (rank(a) - rank(b)) || (spanOf(a.net) - spanOf(b.net)); });
      }
    } else if (includeGnd) {
      const gi = ordered.findIndex(function (x) { return x.net === 'GND'; });
      if (gi > 0) ordered.unshift(ordered.splice(gi, 1)[0]);
    }

    const padIndex = {};
    lay.pads.forEach(function (p, i) { p.id = i; if (p.net) { if (!padIndex[p.net]) padIndex[p.net] = []; padIndex[p.net].push(p); } });

    /* todas as conexões (arestas de MST) num único lote, com comprimento e
       centralidade pré-calculados. A centralidade decide quem sai primeiro:
       as linhas internas abrem caminho antes das linhas de borda. */
    const cx0 = lay.w / 2, cy0 = lay.h / 2;
    const borderOf = function (p) { return Math.min(p.x, p.y, lay.w - p.x, lay.h - p.y); };
    const jobs = [];
    ordered.forEach(function (item) {
      const net = item.net;
      const list = padIndex[net] || [];
      if (list.length < 2) return;
      const nidx = r.netIndex(net);
      const width = widthOf(net);
      const pref = item.w.noisy >= 0.6 ? 'noisy' : (item.w.sensitive ? 'sensitive' : 'normal');
      const tree = mst(list);
      tree.forEach(function (e) {
        const len = Math.hypot(e.a.x - e.b.x, e.a.y - e.b.y);
        if (len < 0.05) return; // pads já encostados: nada a rotear
        const mx = (e.a.x + e.b.x) / 2, my = (e.a.y + e.b.y) / 2;
        jobs.push({
          net: net, nidx: nidx, width: width, pref: pref, e: e, len: len,
          central: Math.hypot(mx - cx0, my - cy0), jid: jobs.length,
          border: Math.min(borderOf(e.a), borderOf(e.b))
        });
      });
    });

    const runJob = function (job) {
      const res = r.routeEdge(job.e.a, job.e.b, job.nidx, job.width, job.pref);
      if (res) {
        return {
          net: job.net, nidx: job.nidx, width: job.width, pref: job.pref,
          from: job.e.a, to: job.e.b, pts: res.pts, vias: res.vias, relaxed: !!res.relaxed,
          job: job, jid: job.jid
        };
      }
      if (r.oneSide && !r.laser) {
        // placa de 1 face: conexão impossível no cobre vira fio de ligação
        // isolado (jumper azul). Não entra no Gerber de cobre, só no desenho.
        return {
          net: job.net, nidx: job.nidx, width: job.width, pref: job.pref,
          from: job.e.a, to: job.e.b,
          pts: [{ x: job.e.a.x, y: job.e.a.y, layer: BOT }, { x: job.e.b.x, y: job.e.b.y, layer: BOT }],
          vias: [], link: true, job: job, jid: job.jid
        };
      }
      return null;
    };
    const rerouteRecord = function (rec) {
      const res = r.routeEdge(rec.from, rec.to, rec.nidx, rec.width, rec.pref);
      if (!res) return null;
      return {
        net: rec.net, nidx: rec.nidx, width: rec.width, pref: rec.pref,
        from: rec.from, to: rec.to, pts: res.pts, vias: res.vias, relaxed: !!res.relaxed,
        job: rec.job, jid: rec.jid
      };
    };
    // reaplica as rotas sobre a matriz-base sem refazer A*
    const replay = function (records) {
      r.reset();
      r._relax = false;
      records.forEach(function (rec) { r.replay(rec); });
    };

    /* ordem: 'inside' liga primeiro as conexões mais centrais (e curtas),
       atravessando a placa antes que as bordas fechem os corredores; as
       demais ordens mantêm os nets agrupados e ordenam as arestas de cada
       net de dentro para fora. */
    const jobsOrdered = jobs.slice();
    if (orderMode === 'inside') {
      jobsOrdered.sort(function (a, b) { return (a.central - b.central) || (a.len - b.len); });
    } else if (orderMode === 'outward') {
      // princípio único do autorouter: começa pelas trilhas de fora (mais
      // próximas da borda e mais longas) para que elas contornem a placa, e só
      // depois liga o miolo — nenhum caminho interno é fechado antes da hora.
      jobsOrdered.sort(function (a, b) {
        return (a.border - b.border) || (b.len - a.len) || (a.central - b.central);
      });
    } else if (orderMode === 'short' || orderMode === 'planar') {
      // conexões curtas primeiro: maximiza a chance de a placa de 1 face
      // continuar planar (menos jumpers), deixando as longas por último
      jobsOrdered.sort(function (a, b) {
        if (orderMode === 'planar') return (a.len - b.len) || (a.central - b.central);
        return (a.len - b.len) || a.net.localeCompare(b.net);
      });
    } else {
      const pos = {};
      ordered.forEach(function (it, i) { pos[it.net] = i; });
      jobsOrdered.sort(function (a, b) {
        return (pos[a.net] - pos[b.net]) || (a.central - b.central) || (a.len - b.len);
      });
    }

    let records = [], failed = [];
    jobsOrdered.forEach(function (job) {
      const rec = runJob(job);
      if (rec) records.push(rec);
      else failed.push({ net: job.net, refA: job.e.a.ref, refB: job.e.b.ref, debug: r._lastFail, job: job });
    });

    /* Rip-up & reroute (negociação local): libera os corredores ao redor de
       uma conexão presa — inclusive na placa de 1 face, onde a falha aparece
       como jumper —, liga a conexão e refaz as trilhas removidas. Se o reparo
       não couber, volta exatamente ao estado anterior. */
    const linkRecords = records.filter(function (rec) { return rec.link; });
    if ((failed.length || linkRecords.length) && !r.laser && r.N <= 1400000) {
      let current = records.slice();

      /* Bloqueadores de uma conexão: trilhas de outras redes que cruzam a
         reta ou passam perto dela. Ordena da mais próxima para a mais
         distante: soltar primeiro o que realmente fecha o corredor. */
      const blockersOf = function (job, cur, maxNear, reach) {
        const cand = [];
        for (let ci = 0; ci < cur.length; ci++) {
          const rec = cur[ci];
          if (rec.link) continue;
          if (rec.jid === job.jid) continue;
          let best = Infinity;
          for (let i = 1; i < rec.pts.length; i++) {
            const p = rec.pts[i - 1], q = rec.pts[i];
            let d = segSegDist(job.e.a, job.e.b, p, q);
            if (segmentsCross(job.e.a, job.e.b, p, q)) d = 0;
            if (d < best) best = d;
            if (best === 0) break;
          }
          if (best < reach) cand.push({ rec: rec, d: best });
        }
        cand.sort(function (a, b) { return a.d - b.d; });
        return cand.slice(0, maxNear).map(function (c) { return c.rec; });
      };

      /* uma rodada de reparo: converte jumpers em cobre liberando vizinhos */
      const repairRound = function () {
        const targets = [];
        failed.forEach(function (f) { if (f.job) targets.push({ job: f.job, rec: null }); });
        current.forEach(function (rec) { if (rec.link) targets.push({ job: rec.job, rec: rec }); });
        // jumpers curtos primeiro: são os que quase sempre cabem no cobre
        targets.sort(function (a, b) {
          return Math.hypot(a.job.e.a.x - a.job.e.b.x, a.job.e.a.y - a.job.e.b.y) -
                 Math.hypot(b.job.e.a.x - b.job.e.b.x, b.job.e.a.y - b.job.e.b.y);
        });
        let done = 0;
        const big = r.N > 480000;
        const limit = Math.min(big ? 10 : 32, targets.length);
        for (let ti = 0; ti < targets.length && done < limit; ti++) {
          const t = targets[ti];
          const job = t.job;
          if (!job) continue;
          const near = blockersOf(job, current, r.oneSide ? 10 : 3, r.oneSide ? 3.0 : 3.2);
          if (!near.length) continue;
          const keep = current.filter(function (rec) { return near.indexOf(rec) < 0 && rec !== t.rec; });
          replay(keep);
          const rec = runJob(job);
          if (!rec || rec.link) { replay(current); continue; }
          const trial = keep.concat([rec]);
          let ok = true;
          for (let ni = 0; ni < near.length; ni++) {
            const rr = rerouteRecord(near[ni]);
            if (!rr) { ok = false; break; }
            trial.push(rr);
          }
          if (ok) {
            current = trial;
            done++;
          } else {
            replay(current);
          }
        }
        return done;
      };

      // duas rodadas na face única: um jumper liberado pode abrir caminho p/ outro
      const rounds = r.oneSide && r.N <= 480000 ? 2 : 1;
      for (let rd = 0; rd < rounds; rd++) {
        if (!repairRound()) break;
      }
      records = current;
      // remove da lista de falhas tudo o que agora tem trilha de cobre
      const done = {};
      records.forEach(function (rec) { if (rec.jid !== undefined && !rec.link) done[rec.jid] = true; });
      failed = failed.filter(function (f) { return !(f.job && done[f.job.jid]); });
    }

    // agrupa as rotas por net preservando a ordem escolhida
    const byNet = {};
    records.forEach(function (rec) {
      if (!byNet[rec.net]) byNet[rec.net] = { net: rec.net, width: rec.width, edges: [], color: netColor(rec.net) };
      byNet[rec.net].edges.push({
        from: rec.from, to: rec.to, pts: rec.pts, vias: rec.vias,
        relaxed: !!rec.relaxed, link: !!rec.link
      });
    });
    const traces = [], vias = [];
    ordered.forEach(function (item) {
      const tr = byNet[item.net];
      if (!tr) return;
      traces.push(tr);
      tr.edges.forEach(function (e) {
        (e.vias || []).forEach(function (v) { vias.push({ x: v.x, y: v.y, net: tr.net, d: v.d || r.viaD, laser: !!v.laser }); });
      });
    });

    // densidade/ruído: exposição de traços sensíveis a ruidosos
    let coupling = 0, lenTotal = 0, jumperCount = 0, jumperLen = 0, linkCount = 0;
    let bottomSegs = 0, bottomLen = 0;
    const isJump = !!r.jumper;
    traces.forEach(function (tr) {
      tr.edges.forEach(function (e) {
        if (e.link) { linkCount++; return; }
        for (let i = 1; i < e.pts.length; i++) {
          const L = Math.hypot(e.pts[i].x - e.pts[i - 1].x, e.pts[i].y - e.pts[i - 1].y);
          lenTotal += L;
          if (e.pts[i].layer === BOT) {
            bottomSegs++; bottomLen += L;
            // numa placa dupla a face inferior é cobre normal; jumper é
            // apenas o fio que atravessa a placa no modo laser/jumper
            if (isJump) { jumperCount++; jumperLen += L; }
          }
        }
      });
    });
    traces.forEach(function (a) {
      if (!netWeight(a.net).sensitive) return;
      traces.forEach(function (b) {
        if (b.net === a.net || !netWeight(b.net).noisy) return;
        a.edges.forEach(function (ea) {
          b.edges.forEach(function (eb) {
            for (let i = 1; i < ea.pts.length; i++) {
              for (let j = 1; j < eb.pts.length; j++) {
                const d = segSegDist(ea.pts[i - 1], ea.pts[i], eb.pts[j - 1], eb.pts[j]);
                if (d < 3) coupling += (3 - d) * 0.5;
              }
            }
          });
        });
      });
    });

    return {
      traces: traces, vias: vias, failed: failed, router: r, mode: mode,
      grid: Math.round(r.g * 100) / 100, stats: {
        nets: ordered.length,
        routed: traces.length,
        failed: failed.length,
        vias: vias.length,
        jumpers: jumperCount,
        links: linkCount,
        jumperLength: Math.round(jumperLen * 100) / 100,
        bottomSegs: bottomSegs,
        bottomLength: Math.round(bottomLen * 100) / 100,
        totalLength: Math.round(lenTotal * 100) / 100,
        coupling: Math.round(coupling * 100) / 100,
        mode: mode,
        oneSide: !!r.oneSide,
        keepout: opts.keepout || 0,
        order: opts.order || 'outward'
      }
    };
  }

  // um traço que dá a volta muito além do retângulo dos próprios pads indica
  // desvio feio em volta de outro pad (ex.: "laço" no fim de um barramento)
  function maxOvershoot(res) {
    let worst = 0;
    res.traces.forEach(function (tr) {
      tr.edges.forEach(function (e) {
        const minx = Math.min(e.from.x, e.to.x) - 0.9, maxx = Math.max(e.from.x, e.to.x) + 0.9;
        const miny = Math.min(e.from.y, e.to.y) - 0.9, maxy = Math.max(e.from.y, e.to.y) + 0.9;
        e.pts.forEach(function (p) {
          const o = Math.max(0, minx - p.x) + Math.max(0, p.x - maxx) +
                    Math.max(0, miny - p.y) + Math.max(0, p.y - maxy);
          if (o > worst) worst = o;
        });
      });
    });
    return worst;
  }

  function routeScore(res) {
    const st = res.stats;
    return (st.failed || 0) * 1e6 + (st.links || 0) * 80 + (st.jumpers || 0) * 14 +
      st.totalLength + st.vias * 5 + st.coupling * 0.1 +
      (st.mode === 'jumper' ? (st.bottomLength || 0) * 0.35 : 0);
  }

  // estágio de potência com drivers de gate: comando é curto, crítico e
  // precisa atravessar a placa antes que alimentação e GND fechem os corredores
  function defaultOrder(project) {
    let drv = 0, sw = 0;
    (project.parts || []).forEach(function (inst) {
      const t = String((inst.part && inst.part.type) || inst.type || '').toUpperCase();
      if (/IR2110|GATE_DRIVER|IRS2|DRV8/.test(t)) drv++;
      if (/IGBT|MOSFET/.test(t)) sw++;
    });
    return (drv >= 2 || sw >= 4) ? 'critical' : '';
  }

  /* organiza os componentes e escolhe a rotação de cada um para encurtar as
     conexões e abrir corredores. Não altera o projeto: devolve posições. */
  function autoPlace(project, opts) {
    opts = opts || {};
    const netlist = project.netlist || (global.DSL && global.DSL.buildNetlist(project));
    const padNets = (netlist && netlist.padNets) || {};
    const list = (project.parts || []).filter(function (p) { return p.part && !p.part.schematicOnly; });
    if (list.length < 2) return { parts: [], moved: false, score: 0 };
    const W = project.w || 100, H = project.h || 80;
    const edge = (project.rules && project.rules.edge) || 1;
    const margin = edge + 0.8;
    const ROTS = [0, 90, 180, 270];
    const step = opts.step || 1.27;
    const gap = opts.gap !== undefined ? opts.gap : 0.7;
    // peso de um cruzamento de ratline no custo do posicionamento: alto o
    // bastante para preferir layouts planarizáveis (menos jumpers em 1 face)
    const crossWeight = opts.crossWeight !== undefined ? opts.crossWeight : 18;
    // placa de 1 face sem plano: GND também vira trilha, então precisa entrar
    // na otimização de posicionamento (na dupla face ele fica no plano)
    const includeGnd = !!opts.includeGnd;

    const entry = {};
    list.forEach(function (inst) {
      const pads = (inst.part.pads || []).map(function (p) {
        return { x: p.x || 0, y: p.y || 0, net: padNets[inst.ref + ':' + p.n] || null };
      });
      entry[inst.ref] = { inst: inst, pads: pads, degree: 0 };
    });

    // adjacência entre componentes; GND fica no plano e não guia posição
    const netRefs = {};
    Object.keys(entry).forEach(function (ref) {
      entry[ref].pads.forEach(function (p) {
        if (!p.net) return;
        if (!includeGnd && /^(A?GND|DGND|GNDA)$/i.test(p.net)) return;
        (netRefs[p.net] = netRefs[p.net] || {})[ref] = 1;
      });
    });
    const adj = {};
    Object.keys(entry).forEach(function (ref) { adj[ref] = {}; });
    Object.keys(netRefs).forEach(function (net) {
      const refs = Object.keys(netRefs[net]);
      if (refs.length < 2) return;
      const w = 1 / (refs.length - 1);
      for (let i = 0; i < refs.length; i++) {
        for (let j = i + 1; j < refs.length; j++) {
          const A = refs[i], B = refs[j];
          adj[A][B] = (adj[A][B] || 0) + w;
          adj[B][A] = (adj[B][A] || 0) + w;
        }
      }
    });
    Object.keys(adj).forEach(function (ref) {
      let d = 0;
      Object.keys(adj[ref]).forEach(function (k) { d += adj[ref][k]; });
      entry[ref].degree = d;
    });

    const boxOf = function (inst, rot, x, y) {
      const r = ((rot || 0) % 180) === 0;
      return { x: x, y: y, rot: (rot + 360) % 360, w: r ? inst.part.w : inst.part.h, h: r ? inst.part.h : inst.part.w };
    };
    const overlapArea = function (a, b, gap) {
      const ox = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
      const oy = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
      if (ox <= -gap || oy <= -gap) return 0;
      return (ox + gap) * (oy + gap);
    };

    const pos = {}; // ref -> {x,y,rot,box}
    const netSum = {}; // net -> {x,y,n} dos pads já posicionados
    const addNetPads = function (ref, sign) {
      const e = entry[ref], p = pos[ref];
      e.pads.forEach(function (pad) {
        if (!pad.net) return;
        const r = rotPad(pad.x, pad.y, p.rot);
        if (!netSum[pad.net]) netSum[pad.net] = { x: 0, y: 0, n: 0 };
        netSum[pad.net].x += sign * (p.x + r.x);
        netSum[pad.net].y += sign * (p.y + r.y);
        netSum[pad.net].n += sign;
      });
    };
    const fits = function (box, ignore) {
      if (box.x - box.w / 2 < margin || box.y - box.h / 2 < margin ||
          box.x + box.w / 2 > W - margin || box.y + box.h / 2 > H - margin) return false;
      for (let i = 0; i < placedList.length; i++) {
        const q = placedList[i];
        if (q.ref === ignore) continue;
        if (overlapArea(box, q.box, gap) > 0) return false;
      }
      return true;
    };
    const placedList = [];

    const placeOne = function (ref, ideal) {
      const e = entry[ref], inst = e.inst;
      let best = null;
      const maxRing = Math.ceil(Math.max(W, H) / step);
      const ringPoints = function (ring) {
        const pts = [];
        for (let dx = -ring; dx <= ring; dx++) { pts.push([dx, -ring]); pts.push([dx, ring]); }
        for (let dy = -ring + 1; dy < ring; dy++) { pts.push([-ring, dy]); pts.push([ring, dy]); }
        return pts;
      };
      const consider = function (cx, cy) {
        ROTS.forEach(function (rot) {
          const box = boxOf(inst, rot, cx, cy);
          if (!fits(box, ref)) return;
          let sc = Math.hypot(cx - ideal.x, cy - ideal.y) * 5;
          if (rot === 90 || rot === 270) sc += 0.35;
          const cos = Math.cos(rot * Math.PI / 180), sin = Math.sin(rot * Math.PI / 180);
          e.pads.forEach(function (pad) {
            if (!pad.net || !netSum[pad.net] || !netSum[pad.net].n) return;
            const ax = cx + pad.x * cos - pad.y * sin;
            const ay = cy + pad.x * sin + pad.y * cos;
            const ns = netSum[pad.net];
            sc += 0.3 * Math.hypot(ax - ns.x / ns.n, ay - ns.y / ns.n);
          });
          if (!best || sc < best.sc) best = { x: cx, y: cy, rot: rot, box: box, sc: sc };
        });
      };
      for (let ring = 0; ring <= maxRing; ring++) {
        const pts = ring === 0 ? [[0, 0]] : ringPoints(ring);
        for (let i = 0; i < pts.length; i++) {
          consider(ideal.x + pts[i][0] * step, ideal.y + pts[i][1] * step);
        }
        if (best && ring >= 2) break;
      }
      if (!best) {
        // varredura grossa de emergência pela placa inteira
        for (let y = margin + 2; y <= H - margin - 2 && !best; y += 2.54) {
          for (let x = margin + 2; x <= W - margin - 2; x += 2.54) consider(x, y);
        }
      }
      if (!best) {
        const box = boxOf(inst, inst.rot || 0, inst.x, inst.y);
        best = { x: inst.x, y: inst.y, rot: inst.rot || 0, box: box, sc: 1e9 };
      }
      return best;
    };

    // âncora: componente mais conectado; os vizinhos crescem ao redor
    const refs = Object.keys(entry);
    refs.sort(function (a, b) {
      return (entry[b].degree - entry[a].degree) ||
        ((entry[b].inst.part.w || 0) * (entry[b].inst.part.h || 0) - (entry[a].inst.part.w || 0) * (entry[a].inst.part.h || 0));
    });
    const remaining = {};
    refs.forEach(function (ref) { remaining[ref] = true; });
    const take = function (ref, ideal) {
      const p = placeOne(ref, ideal);
      pos[ref] = p;
      placedList.push({ ref: ref, box: p.box });
      addNetPads(ref, 1);
      delete remaining[ref];
    };
    const anchor = refs[0];
    const anchorAt = opts.anchor === 'left' ? { x: W * 0.3, y: H * 0.5 } :
      opts.anchor === 'right' ? { x: W * 0.7, y: H * 0.5 } :
      opts.anchor === 'top' ? { x: W * 0.5, y: H * 0.32 } : { x: W / 2, y: H / 2 };
    take(anchor, anchorAt);

    while (Object.keys(remaining).length) {
      let pick = null, bestScore = -1;
      Object.keys(remaining).forEach(function (ref) {
        let num = 0, den = 0;
        Object.keys(adj[ref]).forEach(function (other) {
          if (!pos[other]) return;
          num += adj[ref][other];
          den += adj[ref][other];
        });
        if (den <= 0) return;
        const score = den * 10 + entry[ref].degree;
        if (score > bestScore) { bestScore = score; pick = ref; }
      });
      if (!pick) {
        // nenhum vizinho posicionado: pega o de maior grau restante
        Object.keys(remaining).forEach(function (ref) {
          if (entry[ref].degree > bestScore - 10) { bestScore = entry[ref].degree; pick = ref; }
        });
        if (!pick) pick = Object.keys(remaining)[0];
      }
      let vx = 0, vy = 0, vw = 0;
      Object.keys(adj[pick]).forEach(function (other) {
        if (!pos[other]) return;
        vx += pos[other].x * adj[pick][other];
        vy += pos[other].y * adj[pick][other];
        vw += adj[pick][other];
      });
      const ideal = vw ? { x: vx / vw, y: vy / vw } : { x: W / 2, y: H / 2 };
      take(pick, ideal);
    }

    // refino local: posições e giros que mais encurtam o total dos nets
    const netPads = function () {
      const map = {};
      refs.forEach(function (ref) {
        const p = pos[ref];
        entry[ref].pads.forEach(function (pad) {
          if (!pad.net) return;
          const r = rotPad(pad.x, pad.y, p.rot);
          (map[pad.net] = map[pad.net] || []).push({ x: p.x + r.x, y: p.y + r.y });
        });
      });
      return map;
    };
    // cruzamentos de ratlines (arestas de MST por net) + comprimento. Esse é
    // o objetivo do recozimento: numa placa de 1 face, menos cruzamentos de
    // ratlines significa menos jumpers depois do roteamento.
    const crossPenalty = function (edges) {
      // WASM: mesma varredura O(n²) sem sair do binário (fallback JS abaixo)
      const A = global.ACCEL;
      if (A && A.crossings && edges.length >= 12) {
        if (!crossPenalty._segs || crossPenalty._segs.length < edges.length * 4) {
          crossPenalty._segs = new Float32Array(edges.length * 4);
          crossPenalty._ids = new Int32Array(edges.length);
          crossPenalty._netId = {};
        }
        const segs = crossPenalty._segs, ids = crossPenalty._ids, netId = crossPenalty._netId;
        let next = 1;
        Object.keys(netId).forEach(function (k) { if (netId[k] >= next) next = netId[k] + 1; });
        let w = 0;
        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          segs[w++] = e.a.x; segs[w++] = e.a.y; segs[w++] = e.b.x; segs[w++] = e.b.y;
          let id = netId[e.net];
          if (!id) id = netId[e.net] = next++;
          ids[i] = id;
        }
        const res = A.crossings(segs, ids, edges.length);
        if (res >= 0) return res;
      }
      let cross = 0;
      for (let i = 0; i < edges.length; i++) {
        const a = edges[i];
        const ax0 = Math.min(a.a.x, a.b.x) - 1e-6, ax1 = Math.max(a.a.x, a.b.x) + 1e-6;
        const ay0 = Math.min(a.a.y, a.b.y) - 1e-6, ay1 = Math.max(a.a.y, a.b.y) + 1e-6;
        for (let j = i + 1; j < edges.length; j++) {
          const b = edges[j];
          if (a.net === b.net) continue;
          if (Math.max(b.a.x, b.b.x) < ax0 || Math.min(b.a.x, b.b.x) > ax1) continue;
          if (Math.max(b.a.y, b.b.y) < ay0 || Math.min(b.a.y, b.b.y) > ay1) continue;
          if (segmentsCross(a.a, a.b, b.a, b.b)) cross++;
        }
      }
      return cross;
    };
    const ratEdges = function () {
      const map = netPads();
      const edges = [];
      let len = 0;
      Object.keys(map).forEach(function (net) {
        if (/^(A?GND|DGND|GNDA)$/i.test(net)) return;
        const arr = map[net];
        if (arr.length < 2) return;
        mst(arr).forEach(function (e) {
          len += Math.hypot(e.a.x - e.b.x, e.a.y - e.b.y);
          edges.push({ net: net, a: e.a, b: e.b });
        });
      });
      return { edges: edges, len: len };
    };
    const totalScore = function () {
      const r = ratEdges();
      return r.len + crossPenalty(r.edges) * crossWeight;
    };
    let score = totalScore();
    for (let pass = 0; pass < 2; pass++) {
      refs.forEach(function (ref) {
        const inst = entry[ref].inst;
        const cur = pos[ref];
        const oldBox = cur.box;
        const candidates = [{ x: cur.x, y: cur.y, rot: cur.rot }];
        [[2.54, 0], [-2.54, 0], [0, 2.54], [0, -2.54], [1.27, 1.27], [-1.27, 1.27], [1.27, -1.27], [-1.27, -1.27]]
          .forEach(function (d) { candidates.push({ x: cur.x + d[0], y: cur.y + d[1], rot: cur.rot }); });
        candidates.push({ x: cur.x, y: cur.y, rot: (cur.rot + 90) % 360 });
        let best = null;
        candidates.forEach(function (c) {
          const box = boxOf(inst, c.rot, c.x, c.y);
          if (!fits(box, ref)) return;
          const prevPos = pos[ref], prevBox = placedList.filter(function (q) { return q.ref === ref; })[0];
          pos[ref] = { x: c.x, y: c.y, rot: c.rot, box: box };
          if (prevBox) prevBox.box = box;
          const sc = totalScore();
          pos[ref] = prevPos;
          if (prevBox) prevBox.box = prevBox.oldBox || oldBox;
          if (!best || sc < best.sc - 1e-6) best = { x: c.x, y: c.y, rot: c.rot, box: box, sc: sc };
        });
        if (best && best.sc < score - 0.01) {
          pos[ref] = best;
          score = best.sc;
          const q = placedList.filter(function (x) { return x.ref === ref; })[0];
          if (q) q.box = best.box;
        }
      });
    }

    /* Recozimento simulado (simulated annealing): aceita pioras temporárias
       para escapar de mínimos locais. Objetivo = comprimento das ratlines +
       cruzamentos entre nets (peso alto), o que prepara a placa para o
       roteamento de 1 face com o mínimo de jumpers. */
    if (refs.length >= 3 && refs.length <= 80) {
      const T0 = Math.max(6, score * 0.06), T1 = 0.15;
      const budget = Math.min(650, 90 + refs.length * 18);
      let curScore = score;
      const rnd = (function () { let s = 0x9e3779b9; return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) / 4294967296); }; })();
      const setBox = function (ref, cand) {
        const q = placedList.filter(function (x) { return x.ref === ref; })[0];
        const old = pos[ref];
        pos[ref] = cand;
        if (q) q.box = cand.box;
        return old;
      };
      const restore = function (ref, old) {
        pos[ref] = old;
        const q = placedList.filter(function (x) { return x.ref === ref; })[0];
        if (q) q.box = old.box;
      };
      const moves = [[1.27, 0], [-1.27, 0], [0, 1.27], [0, -1.27], [2.54, 0], [-2.54, 0], [0, 2.54], [0, -2.54], [2.54, 2.54], [-2.54, 2.54], [2.54, -2.54], [-2.54, -2.54]];
      let bestState = null, bestScore = curScore;
      for (let it = 0; it < budget; it++) {
        const T = T0 * Math.pow(T1 / T0, it / budget);
        const ref = refs[(rnd() * refs.length) | 0];
        const inst = entry[ref].inst;
        const cur = pos[ref];
        const mv = moves[(rnd() * moves.length) | 0];
        const cand = {
          x: Math.round((cur.x + mv[0] * (rnd() < 0.35 ? 2 : 1)) / 1.27) * 1.27,
          y: Math.round((cur.y + mv[1] * (rnd() < 0.35 ? 2 : 1)) / 1.27) * 1.27,
          rot: rnd() < 0.22 ? (cur.rot + (rnd() < 0.5 ? 90 : 270)) % 360 : cur.rot
        };
        cand.box = boxOf(inst, cand.rot, cand.x, cand.y);
        if (Math.abs(cand.x - cur.x) < 0.01 && Math.abs(cand.y - cur.y) < 0.01 && cand.rot === cur.rot) continue;
        if (!fits(cand.box, ref)) continue;
        const old = setBox(ref, cand);
        const sc = totalScore();
        const d = sc - curScore;
        if (d <= 0 || rnd() < Math.exp(-d / T)) {
          curScore = sc;
          if (sc < bestScore - 1e-4) { bestScore = sc; bestState = {}; refs.forEach(function (r2) { bestState[r2] = { x: pos[r2].x, y: pos[r2].y, rot: pos[r2].rot, box: pos[r2].box }; }); }
        } else {
          restore(ref, old);
        }
      }
      if (bestState) {
        refs.forEach(function (r2) { setBox(r2, bestState[r2]); });
        score = bestScore;
      } else score = curScore;
    }

    const out = list.map(function (inst) {
      const p = pos[inst.ref];
      return { ref: inst.ref, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, rot: p.rot };
    });
    const moved = out.some(function (p) {
      const inst = entry[p.ref].inst;
      return Math.abs(inst.x - p.x) > 0.05 || Math.abs(inst.y - p.y) > 0.05 || ((inst.rot || 0) + 360) % 360 !== p.rot;
    });
    return { parts: out, moved: moved, score: Math.round(score * 10) / 10 };
  }

  /* rota todos os nets; GND fica no plano */
  function route(project, layoutData, opts) {
    opts = opts || {};
    opts.mode = opts.mode || 'dupla';
    // princípio único: de fora para dentro (outward). As tentativas extras
    // abaixo são só uma rede de segurança para placas muito apertadas.
    if (!opts.order) opts = Object.assign({}, opts, { order: 'outward' });
    const lay = layoutData || layout(project);
    const first = routeOrder(lay, opts, 0);
    const N = first.router.N;
    const oneSide = !!first.stats.oneSide;
    const complete = function (res) {
      // foco em conectividade: sem falhas e sem fios de ligação já é completo.
      // O desvio estético (overshoot) não justifica segundos extras de cálculo.
      return res.failed.length === 0 && (oneSide ? res.stats.links === 0 : true);
    };
    // se a primeira passada fechou tudo, não há por que recalcular
    if (complete(first)) return first;

    /* várias ordens sobre a MESMA matriz-base (o Router é reiniciado, não
       reconstruído). Cada combinação é uma geração; fica a de menor custo. */
    const list = [first];
    const cap = N > 900000 ? 1 : N > 480000 ? 2 : (oneSide ? 7 : 4);
    const maxTries = Math.max(1, Math.min(opts.tries || cap, cap));
    /* numa face só o que importa é reduzir jumpers: testa primeiro as ordens
       que maximizam a planaridade (curtas/planar), depois as de fluxo. */
    const orders = oneSide
      ? ['outward', 'planar', 'short', 'inside', 'longfirst', 'critical', 'signal', 'compact', 'bus']
      : ['outward', 'inside', 'longfirst', 'critical', 'signal', 'compact', 'planar', 'bus'];
    for (let i = 0; i < orders.length && list.length < maxTries; i++) {
      if (orders[i] === opts.order) continue;
      const alt = routeOrder(lay, Object.assign({}, opts, { order: orders[i], _router: first.router }), 0);
      list.push(alt);
      if (complete(alt)) break;
    }
    if (list.length < maxTries && list.every(function (r) { return r.failed.length > 0; })) {
      list.push(routeOrder(lay, Object.assign({}, opts, { _router: first.router }), 1));
    }
    list.sort(function (a, b) { return routeScore(a) - routeScore(b); });
    return list[0];
  }

  function drc(project, layoutData, routeData) {
    const lay = layoutData || layout(project);
    const routed = routeData || route(project, lay);
    const errors = [], warnings = [];
    const clear = (lay.rules && lay.rules.clearance) || 0.2;
    const edge = (lay.rules && lay.rules.edge) || 1;
    const segs = [];
    routed.traces.forEach(function (tr) {
      tr.edges.forEach(function (e) {
        if (e.link) return; // fio de ligação isolado não é cobre: não entra no DRC
        for (let i = 1; i < e.pts.length; i++) {
          const a = e.pts[i - 1], b = e.pts[i];
          if (a.layer !== b.layer) continue;
          segs.push({ net: tr.net, a: a, b: b, w: tr.width, layer: a.layer });
        }
      });
    });
    // distância entre segmentos de nets diferentes
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const sx0 = Math.min(s.a.x, s.b.x) - 4, sx1 = Math.max(s.a.x, s.b.x) + 4;
      const sy0 = Math.min(s.a.y, s.b.y) - 4, sy1 = Math.max(s.a.y, s.b.y) + 4;
      for (let j = i + 1; j < segs.length; j++) {
        const t = segs[j];
        if (s.net === t.net || s.layer !== t.layer) continue;
        const tx0 = Math.min(t.a.x, t.b.x), tx1 = Math.max(t.a.x, t.b.x);
        const ty0 = Math.min(t.a.y, t.b.y), ty1 = Math.max(t.a.y, t.b.y);
        if (tx1 < sx0 || tx0 > sx1 || ty1 < sy0 || ty0 > sy1) continue;
        const d = segSegDist(s.a, s.b, t.a, t.b);
        const need = clear + (s.w + t.w) / 2;
        if (d < need - 0.02) {
          errors.push({ type: 'clearance', msg: 'Clearance ' + d.toFixed(2) + ' mm < ' + need.toFixed(2) + ' mm entre ' + s.net + ' e ' + t.net });
          if (errors.length > 40) break;
        }
      }
      if (errors.length > 40) break;
    }
    // pads vs traços (SMD só na face em que é soldado)
    let padConflicts = 0;
    lay.pads.forEach(function (p) {
      if (!p.net) return;
      const padSide = p.drill ? -1 : (p.side === 'bottom' ? BOT : TOP);
      segs.forEach(function (s) {
        if (s.net === p.net) return;
        if (padSide !== -1 && s.layer !== padSide) return;
        const sx0 = Math.min(s.a.x, s.b.x), sx1 = Math.max(s.a.x, s.b.x);
        const sy0 = Math.min(s.a.y, s.b.y), sy1 = Math.max(s.a.y, s.b.y);
        if (p.x + p.r + 6 < sx0 || p.x - p.r - 6 > sx1 || p.y + p.r + 6 < sy0 || p.y - p.r - 6 > sy1) return;
        const d = padSegDist(p, s.a, s.b);
        const need = clear + s.w / 2;
        if (d < need - 0.02 && padConflicts++ < 12) {
          errors.push({ type: 'padtrace', msg: 'Traço ' + s.net + ' passa a ' + d.toFixed(2) + ' mm da borda do pad ' + p.ref + '.' + p.label + ' (mín ' + need.toFixed(2) + ')' });
        }
      });
    });
    // vias: nunca sobre pads, longe de outras vias, traços e borda
    const viaD = (lay.rules && lay.rules.via) || 0.6;
    const vias = routed.vias || [];
    for (let i = 0; i < vias.length; i++) {
      const v = vias[i];
      const vd = v.d || viaD;
      const m = Math.min(v.x, v.y, lay.w - v.x, lay.h - v.y);
      if (m < edge) warnings.push({ type: 'viaedge', msg: 'Via ' + v.net + ' a ' + m.toFixed(2) + ' mm da borda' });
      lay.pads.forEach(function (p) {
        const d = Math.hypot(v.x - p.x, v.y - p.y);
        if (d < p.r + vd / 2 + clear - 0.02) {
          errors.push({ type: 'viapad', msg: 'Via ' + v.net + ' a ' + (d - p.r - vd / 2).toFixed(2) + ' mm da borda do pad ' + p.ref + '.' + p.label + (p.net === v.net ? ' (mesma rede)' : '') });
        }
      });
      for (let j = i + 1; j < vias.length; j++) {
        const w = vias[j];
        const need = (vd + (w.d || viaD)) / 2 + clear;
        const d = Math.hypot(v.x - w.x, v.y - w.y);
        if (d < need - 0.02) {
          errors.push({ type: 'viavia', msg: 'Vias muito próximas (' + d.toFixed(2) + ' mm < ' + need.toFixed(2) + ' mm) ' + v.net + '/' + w.net });
        }
      }
      segs.forEach(function (s) {
        if (s.net === v.net) return;
        const d = pointSegDist(v.x, v.y, s.a, s.b);
        const need = vd / 2 + s.w / 2 + clear;
        if (d < need - 0.02) {
          errors.push({ type: 'viatrace', msg: 'Via ' + v.net + ' a ' + d.toFixed(2) + ' mm do traço ' + s.net + ' (mín ' + need.toFixed(2) + ')' });
        }
      });
      if (errors.length > 40) break;
    }
    // borda e largura
    segs.forEach(function (s) {
      const m = Math.min(s.a.x, s.a.y, lay.w - s.a.x, lay.h - s.a.y);
      if (m < edge - 0.05) warnings.push({ type: 'edge', msg: 'Traço ' + s.net + ' próximo da borda (' + m.toFixed(2) + ' mm)' });
      if (s.w < (lay.rules.trace || 0.25) - 0.01) warnings.push({ type: 'width', msg: 'Traço ' + s.net + ' abaixo da largura mínima' });
    });
    // componentes sobrepostos (courtyards girados)
    const parts = (project.parts || []).filter(function (p) { return p.part; });
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        const A = parts[i], B = parts[j];
        const aw = A.rot % 180 === 0 ? A.part.w : A.part.h;
        const ah = A.rot % 180 === 0 ? A.part.h : A.part.w;
        const bw = B.rot % 180 === 0 ? B.part.w : B.part.h;
        const bh = B.rot % 180 === 0 ? B.part.h : B.part.w;
        const ox = Math.min(A.x + aw / 2, B.x + bw / 2) - Math.max(A.x - aw / 2, B.x - bw / 2);
        const oy = Math.min(A.y + ah / 2, B.y + bh / 2) - Math.max(A.y - ah / 2, B.y - bh / 2);
        if (ox > 0.05 && oy > 0.05) {
          warnings.push({ type: 'overlap', msg: 'Componentes sobrepostos: ' + A.ref + ' e ' + B.ref + ' (' + (ox * oy).toFixed(1) + ' mm²)' });
        }
      }
    }
    if (routed.failed.length) {
      routed.failed.forEach(function (f) {
        errors.push({ type: 'unrouted', msg: 'Não roteado: ' + f.net + ' (' + f.refA + '→' + f.refB + ')' });
      });
    }
    // conectividade por net (GND pelo plano, exceto em placa de 1 face sem plano)
    const single = routed.mode === 'simples' || routed.mode === 'acido' ||
      (routed.stats && routed.stats.oneSide && routed.mode !== 'laser');
    const nets = Object.keys(lay.byNet).filter(function (n) { return lay.byNet[n].length > 1; });
    let okNets = 0;
    const netStatus = {};
    nets.forEach(function (net) {
      if (net === 'GND' && !single) { okNets++; netStatus[net] = true; return; }
      const tr = routed.traces.filter(function (t) { return t.net === net; })[0];
      const need = lay.byNet[net].length - 1;
      const ok = tr && tr.edges.length >= need;
      netStatus[net] = !!ok;
      if (ok) okNets++;
    });
    const pct = nets.length ? Math.round(okNets / nets.length * 1000) / 10 : 100;
    return {
      errors: errors, warnings: warnings, nets: nets, netStatus: netStatus,
      connectedPct: pct, stats: routed.stats, traces: routed.traces, vias: routed.vias, layout: lay
    };
  }

  function segSegDist(p1, p2, p3, p4) {
    const d1 = pointSegDist(p1.x, p1.y, p3, p4);
    const d2 = pointSegDist(p2.x, p2.y, p3, p4);
    const d3 = pointSegDist(p3.x, p3.y, p1, p2);
    const d4 = pointSegDist(p4.x, p4.y, p1, p2);
    return Math.min(d1, d2, d3, d4);
  }
  // orientação e interseção de segmentos (usadas pelo custo de ratlines e
  // pelo rip-up de bloqueios no roteador)
  function orient(a, b, c) {
    const v = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    return Math.abs(v) < 1e-9 ? 0 : (v > 0 ? 1 : -1);
  }
  function onSeg(a, b, c) {
    return Math.min(a.x, b.x) - 1e-9 <= c.x && c.x <= Math.max(a.x, b.x) + 1e-9 &&
      Math.min(a.y, b.y) - 1e-9 <= c.y && c.y <= Math.max(a.y, b.y) + 1e-9;
  }
  function segmentsCross(p1, p2, p3, p4) {
    const o1 = orient(p1, p2, p3), o2 = orient(p1, p2, p4);
    const o3 = orient(p3, p4, p1), o4 = orient(p3, p4, p2);
    if (o1 !== o2 && o3 !== o4) return true;
    if (o1 === 0 && onSeg(p1, p2, p3)) return true;
    if (o2 === 0 && onSeg(p1, p2, p4)) return true;
    if (o3 === 0 && onSeg(p3, p4, p1)) return true;
    if (o4 === 0 && onSeg(p3, p4, p2)) return true;
    return false;
  }
  function pointSegDist(px, py, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    if (!l2) return Math.hypot(px - a.x, py - a.y);
    let t = ((px - a.x) * dx + (py - a.y) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy));
  }

  // distância da borda de um pad ao segmento (circle/rect)
  function padSegDist(p, a, b) {
    if (p.shape === 'circle') return Math.max(0, pointSegDist(p.x, p.y, a, b) - p.r);
    const x0 = p.x - p.w / 2, x1 = p.x + p.w / 2, y0 = p.y - p.h / 2, y1 = p.y + p.h / 2;
    // se algum ponto do segmento está dentro, distância 0
    const inside = function (x, y) { return x >= x0 && x <= x1 && y >= y0 && y <= y1; };
    if (inside(a.x, a.y) || inside(b.x, b.y)) return 0;
    let best = Infinity;
    const corners = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    for (let i = 0; i < 4; i++) {
      const c1 = corners[i], c2 = corners[(i + 1) % 4];
      best = Math.min(best, segSegDist(a, b, c1, c2));
      if (segmentsIntersect(a, b, c1, c2)) return 0;
    }
    return best;
  }
  function orient(a, b, c) { return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x); }
  function segmentsIntersect(a, b, c, d) {
    const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b);
    return ((o1 > 0) !== (o2 > 0)) && ((o3 > 0) !== (o4 > 0));
  }

  /* ------------------------------------------------------------------ */
  /* plano GND hachurado (bottom)                                        */
  /* ------------------------------------------------------------------ */
  function gndHatch(project, lay, routeData, opts) {
    opts = opts || {};
    const pitch = opts.pitch || 1.1;
    const width = opts.width || 0.35;
    const inset = ((lay.rules && lay.rules.edge) || 1) + 0.2;
    const clear = ((lay.rules && lay.rules.clearance) || 0.2) + 0.15;
    const lines = [];
    const obstacles = [];
    lay.pads.forEach(function (p) { if (p.net !== 'GND') obstacles.push({ x: p.x, y: p.y, r: p.r + clear + width / 2 }); });
    (routeData ? routeData.traces : []).forEach(function (tr) {
      tr.edges.forEach(function (e) {
        for (let i = 1; i < e.pts.length; i++) {
          // o plano fica na face inferior: só traços/jumpers de baixo obstruem
          if (e.pts[i - 1].layer !== BOT && e.pts[i].layer !== BOT) continue;
          obstacles.push({ seg: true, a: e.pts[i - 1], b: e.pts[i], r: tr.width / 2 + clear + width / 2 });
        }
      });
    });
    // vias de outras redes também precisam de clearance no plano
    (routeData ? routeData.vias : []).forEach(function (v) {
      if (v.net === 'GND') return;
      obstacles.push({ x: v.x, y: v.y, r: (v.d || 0.6) / 2 + clear + width / 2 });
    });
    const samples = Math.ceil(lay.w / 0.3);
    for (let y = inset + 0.55; y <= lay.h - inset; y += pitch) {
      let run = null;
      for (let i = 0; i <= samples; i++) {
        const x = inset + (i / samples) * (lay.w - inset * 2);
        let blocked = false;
        for (let k = 0; k < obstacles.length; k++) {
          const o = obstacles[k];
          const d = o.seg ? pointSegDist(x, y, o.a, o.b) : Math.hypot(x - o.x, y - o.y);
          if (d < o.r) { blocked = true; break; }
        }
        if (!blocked) {
          if (!run) run = { x0: x, y: y };
          run.x1 = x;
        } else if (run) {
          if (run.x1 - run.x0 > 1.2) lines.push(run);
          run = null;
        }
      }
      if (run && run.x1 - run.x0 > 1.2) lines.push(run);
    }
    return { lines: lines, pitch: pitch, width: width, inset: inset };
  }

  /* ------------------------------------------------------------------ */
  /* gravado a laser: plano GND em toda a placa + canais de isolamento   */
  /* ------------------------------------------------------------------ */
  // A placa inteira é cobre de GND. O laser abre canais escuros em volta de
  // cada trilha, pad e via de sinal, deixando ilhas de cobre isoladas.
  function laserIsolation(project, lay, routeData, opts) {
    opts = opts || {};
    const clear = opts.clear || Math.max(0.28, ((lay.rules && lay.rules.clearance) || 0.2) + 0.08);
    const inset = opts.inset || Math.max(0.5, ((lay.rules && lay.rules.edge) || 1) * 0.55);
    const channels = [], pads = [], vias = [];
    ((routeData && routeData.traces) || []).forEach(function (tr) {
      if (String(tr.net).toUpperCase() === 'GND') return;
      (tr.edges || []).forEach(function (e) {
        if (e.link) return;
        for (let i = 1; i < e.pts.length; i++) {
          const a = e.pts[i - 1], b = e.pts[i];
          if (a.layer !== b.layer) continue;
          channels.push({ a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y }, w: (tr.width || 0.25) + clear * 2 });
        }
      });
    });
    lay.pads.forEach(function (p) {
      if (String(p.net).toUpperCase() === 'GND') return;
      pads.push({
        x: p.x, y: p.y, w: (p.w || 0.8) + clear * 2, h: (p.h || 0.8) + clear * 2,
        r: (p.shape === 'circle' ? (p.w || 0.8) / 2 : p.r || Math.max(p.w || 0.8, p.h || 0.8) / 2) + clear,
        shape: p.shape, drill: p.drill || 0
      });
    });
    ((routeData && routeData.vias) || []).forEach(function (v) {
      if (String(v.net).toUpperCase() === 'GND') return;
      vias.push({ x: v.x, y: v.y, d: (v.d || 0.6) + clear * 2 });
    });
    return { laser: true, clear: clear, inset: inset, channels: channels, pads: pads, vias: vias, w: lay.w, h: lay.h };
  }

  /* ------------------------------------------------------------------ */
  /* Gerber                                                              */
  /* ------------------------------------------------------------------ */
  function ff(v) { return Math.round(v * 1e6); }
  function gx(v) { return 'X' + ff(v); }
  function gy(v) { return 'Y' + ff(v); }

  function apertureCollector() {
    const defs = [], map = {};
    return {
      get: function (key, def) {
        if (map[key] === undefined) {
          const d = 10 + defs.length;
          map[key] = d;
          defs.push('%ADD' + d + def + '*%');
        }
        return map[key];
      },
      defs: defs,
      map: map
    };
  }

  function gerberLaser(lay, routeData, iso) {
    const ap = apertureCollector();
    const o = [];
    o.push('G04 CircuitoLab laser etch — plano GND total ' + lay.w.toFixed(2) + 'x' + lay.h.toFixed(2) + 'mm*');
    o.push('%FSLAX46Y46*%');
    o.push('%MOMM*%');
    o.push('G01*');
    const bod = 0.08;
    const dEdge = ap.get('edge', 'C,' + bod.toFixed(6));
    o.push(...ap.defs.splice(0));
    // contorno da placa
    o.push('D' + dEdge + '*');
    o.push(gx(0) + gy(0) + 'D02*');
    o.push(gx(lay.w) + gy(0) + 'D01*');
    o.push(gx(lay.w) + gy(lay.h) + 'D01*');
    o.push(gx(0) + gy(lay.h) + 'D01*');
    o.push(gx(0) + gy(0) + 'D01*');
    const flushDefs = function () { if (ap.defs.length) o.push(...ap.defs.splice(0)); };
    const x0 = iso.inset, y0 = iso.inset, x1 = lay.w - iso.inset, y1 = lay.h - iso.inset;
    // 1) cobre positivo cobrindo toda a placa (plano GND)
    o.push('%LPD*%');
    o.push(gx(x0) + gy(lay.h - y0) + 'D02*');
    o.push('G36*');
    o.push(gx(x1) + gy(lay.h - y0) + 'D01*');
    o.push(gx(x1) + gy(lay.h - y1) + 'D01*');
    o.push(gx(x0) + gy(lay.h - y1) + 'D01*');
    o.push(gx(x0) + gy(lay.h - y0) + 'D01*');
    o.push('G37*');
    // 2) canais de isolamento gravados a laser (polaridade negativa)
    o.push('%LPC*%');
    iso.channels.forEach(function (ch) {
      const d = ap.get('lc' + ch.w.toFixed(3), 'C,' + ch.w.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      o.push(gx(ch.a.x) + gy(lay.h - ch.a.y) + 'D02*');
      o.push(gx(ch.b.x) + gy(lay.h - ch.b.y) + 'D01*');
    });
    iso.pads.forEach(function (p) {
      let d;
      if (p.shape === 'circle') d = ap.get('lpc' + p.w.toFixed(3), 'C,' + p.w.toFixed(6));
      else d = ap.get('lpr' + p.w.toFixed(3) + 'x' + p.h.toFixed(3), 'R,' + p.w.toFixed(6) + 'X' + p.h.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      o.push(gx(p.x) + gy(lay.h - p.y) + 'D03*');
    });
    iso.vias.forEach(function (v) {
      const d = ap.get('lpv' + v.d.toFixed(3), 'C,' + v.d.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      o.push(gx(v.x) + gy(lay.h - v.y) + 'D03*');
    });
    // 3) repinta o cobre das trilhas, pads e vias (positivo)
    o.push('%LPD*%');
    lay.pads.forEach(function (p) {
      let d;
      if (p.shape === 'circle') d = ap.get('c' + p.w.toFixed(3), 'C,' + p.w.toFixed(6));
      else d = ap.get('r' + p.w.toFixed(3) + 'x' + p.h.toFixed(3), 'R,' + p.w.toFixed(6) + 'X' + p.h.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      o.push(gx(p.x) + gy(lay.h - p.y) + 'D03*');
    });
    (routeData ? routeData.traces : []).forEach(function (tr) {
      tr.edges.forEach(function (e) {
        if (e.link) return;
        let cur = null;
        e.pts.forEach(function (pt) {
          if (pt.layer !== TOP) { cur = null; return; }
          if (cur === null) {
            const d = ap.get('t' + tr.width.toFixed(3), 'C,' + tr.width.toFixed(6));
            flushDefs();
            o.push('D' + d + '*');
            o.push(gx(pt.x) + gy(lay.h - pt.y) + 'D02*');
            cur = pt;
          } else {
            o.push(gx(pt.x) + gy(lay.h - pt.y) + 'D01*');
            cur = pt;
          }
        });
      });
    });
    (routeData ? routeData.vias : []).forEach(function (v) {
      const d = ap.get('v' + v.d.toFixed(3), 'C,' + v.d.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      o.push(gx(v.x) + gy(lay.h - v.y) + 'D03*');
    });
    o.push('M02*');
    return o.join('\n');
  }

  function gerberFile(lay, routeData, pour, layer) {
    if (routeData && routeData.mode === 'laser' && layer === TOP) {
      return gerberLaser(lay, routeData, (pour && pour.laser) ? pour : laserIsolation(null, lay, routeData));
    }
    const ap = apertureCollector();
    const o = [];
    o.push('G04 CircuitoLab ' + lay.w.toFixed(2) + 'x' + lay.h.toFixed(2) + 'mm*');
    o.push('%FSLAX46Y46*%');
    o.push('%MOMM*%');
    o.push('G01*');
    const bod = 0.08;
    const dEdge = ap.get('edge', 'C,' + bod.toFixed(6));
    o.push(...ap.defs.splice(0));
    // contorno
    o.push('D' + dEdge + '*');
    o.push(gx(0) + gy(0) + 'D02*');
    o.push(gx(lay.w) + gy(0) + 'D01*');
    o.push(gx(lay.w) + gy(lay.h) + 'D01*');
    o.push(gx(0) + gy(lay.h) + 'D01*');
    o.push(gx(0) + gy(0) + 'D01*');

    function flushDefs() { if (ap.defs.length) o.push(...ap.defs.splice(0)); }

    // pads
    lay.pads.forEach(function (p) {
      const onLayer = p.drill ? true : (p.side === 'bottom' ? layer === BOT : layer === TOP);
      if (!onLayer) return;
      let d;
      if (p.shape === 'circle') d = ap.get('c' + p.w.toFixed(3), 'C,' + p.w.toFixed(6));
      else d = ap.get('r' + p.w.toFixed(3) + 'x' + p.h.toFixed(3), 'R,' + p.w.toFixed(6) + 'X' + p.h.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      o.push(gx(p.x) + gy(lay.h - p.y) + 'D03*');
    });

    // traços
    (routeData ? routeData.traces : []).forEach(function (tr) {
      tr.edges.forEach(function (e) {
        let cur = null;
        e.pts.forEach(function (pt) {
          if (pt.layer !== layer) { cur = null; return; }
          if (cur === null) {
            const d = ap.get('t' + tr.width.toFixed(3), 'C,' + tr.width.toFixed(6));
            flushDefs();
            o.push('D' + d + '*');
            o.push(gx(pt.x) + gy(lay.h - pt.y) + 'D02*');
            cur = pt;
          } else {
            o.push(gx(pt.x) + gy(lay.h - pt.y) + 'D01*');
            cur = pt;
          }
        });
      });
    });

    // vias
    (routeData ? routeData.vias : []).forEach(function (v) {
      const d = ap.get('v' + v.d.toFixed(3), 'C,' + v.d.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      o.push(gx(v.x) + gy(lay.h - v.y) + 'D03*');
    });

    // malha GND na face inferior
    if (layer === BOT && pour) {
      const d = ap.get('pour' + pour.width.toFixed(3), 'C,' + pour.width.toFixed(6));
      flushDefs();
      o.push('D' + d + '*');
      pour.lines.forEach(function (l) {
        o.push(gx(l.x0) + gy(lay.h - l.y) + 'D02*');
        o.push(gx(l.x1) + gy(lay.h - l.y) + 'D01*');
      });
    }
    o.push('M02*');
    return o.join('\n');
  }

  function silkFile(lay) {
    const ap = apertureCollector();
    const o = ['G04 CircuitoLab silkscreen*', '%FSLAX46Y46*%', '%MOMM*%', 'G01*'];
    const d = ap.get('silk', 'C,0.15');
    o.push(...ap.defs.splice(0));
    o.push('D' + d + '*');
    const parts = {};
    lay.pads.forEach(function (p) {
      if (!parts[p.ref]) parts[p.ref] = { ref: p.ref, type: p.type, xs: [], ys: [] };
      parts[p.ref].xs.push(p.x); parts[p.ref].ys.push(p.y);
    });
    Object.keys(parts).forEach(function (ref) {
      const p = parts[ref];
      const minX = Math.max(0, Math.min(...p.xs) - 0.8), maxX = Math.min(lay.w, Math.max(...p.xs) + 0.8);
      const minY = Math.max(0, Math.min(...p.ys) - 0.8), maxY = Math.min(lay.h, Math.max(...p.ys) + 0.8);
      o.push(gx(minX) + gy(lay.h - minY) + 'D02*');
      o.push(gx(maxX) + gy(lay.h - minY) + 'D01*');
      o.push(gx(maxX) + gy(lay.h - maxY) + 'D01*');
      o.push(gx(minX) + gy(lay.h - maxY) + 'D01*');
      o.push(gx(minX) + gy(lay.h - minY) + 'D01*');
    });
    o.push('M02*');
    return o.join('\n');
  }

  function edgeFile(lay) {
    const ap = apertureCollector();
    const o = ['G04 CircuitoLab edge cuts*', '%FSLAX46Y46*%', '%MOMM*%', 'G01*'];
    const d = ap.get('edge', 'C,0.1');
    o.push(...ap.defs.splice(0));
    o.push('D' + d + '*');
    o.push(gx(0) + gy(0) + 'D02*');
    o.push(gx(lay.w) + gy(0) + 'D01*');
    o.push(gx(lay.w) + gy(lay.h) + 'D01*');
    o.push(gx(0) + gy(lay.h) + 'D01*');
    o.push(gx(0) + gy(0) + 'D01*');
    o.push('M02*');
    return o.join('\n');
  }

  function maskFile(lay) {
    const ap = apertureCollector();
    const o = ['G04 CircuitoLab solder mask top*', '%FSLAX46Y46*%', '%MOMM*%', 'G01*'];
    lay.pads.forEach(function (p) {
      const w = (p.w || 1) + 0.1, h = (p.h || 1) + 0.1;
      let d = p.shape === 'circle'
        ? ap.get('m' + w.toFixed(3), 'C,' + w.toFixed(6))
        : ap.get('mr' + w.toFixed(3) + 'x' + h.toFixed(3), 'R,' + w.toFixed(6) + 'X' + h.toFixed(6));
      o.push(...ap.defs.splice(0));
      o.push('D' + d + '*');
      o.push(gx(p.x) + gy(lay.h - p.y) + 'D03*');
    });
    o.push('M02*');
    return o.join('\n');
  }

  function drillFile(lay, routeData) {
    const tools = {};
    const holes = [];
    lay.pads.forEach(function (p) {
      if (!p.drill) return;
      const d = Math.round(p.drill * 1000) / 1000;
      if (!tools[d]) tools[d] = [];
      tools[d].push({ x: p.x, y: lay.h - p.y });
      holes.push(d);
    });
    (routeData ? routeData.vias : []).forEach(function (v) {
      const d = Math.round((v.d || 0.6) * 1000) / 1000;
      if (!tools[d]) tools[d] = [];
      tools[d].push({ x: v.x, y: lay.h - v.y });
    });
    const ds = Object.keys(tools).map(parseFloat).sort(function (a, b) { return a - b; });
    const o = ['M48', '; CircuitoLab — Excellon', 'METRIC,TZ', 'FMAT,2'];
    const tn = {};
    ds.forEach(function (d, i) {
      tn[d] = i + 1;
      o.push('T' + (i + 1) + 'C' + d.toFixed(3));
    });
    o.push('%', 'G90', 'G05');
    ds.forEach(function (d) {
      o.push('T' + tn[d]);
      tools[d].forEach(function (h) {
        o.push('X' + h.x.toFixed(3) + 'Y' + h.y.toFixed(3));
      });
    });
    o.push('M30');
    return o.join('\n');
  }

  /* ZIP store-only */
  function crc32(buf) {
    if (!crc32.table) {
      crc32.table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        crc32.table[n] = c >>> 0;
      }
    }
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = crc32.table[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function zipFiles(files) {
    const enc = new TextEncoder();
    const locals = [], centrals = [];
    let offset = 0;
    Object.keys(files).forEach(function (name) {
      const data = enc.encode(files[name]);
      const nameBuf = enc.encode(name);
      const crc = crc32(data);
      const lh = new Uint8Array(30 + nameBuf.length);
      const dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint16(10, 0, true);
      dv.setUint16(12, 0x21, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nameBuf.length, true);
      lh.set(nameBuf, 30);
      locals.push(lh, data);
      const ch = new Uint8Array(46 + nameBuf.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0x21, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBuf.length, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBuf, 46);
      centrals.push(ch);
      offset += lh.length + data.length;
    });
    let cdSize = 0;
    centrals.forEach(function (c) { cdSize += c.length; });
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, Object.keys(files).length, true);
    ev.setUint16(10, Object.keys(files).length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, offset, true);
    const total = offset + cdSize + 22;
    const out = new Uint8Array(total);
    let p = 0;
    locals.forEach(function (b) { out.set(b, p); p += b.length; });
    centrals.forEach(function (b) { out.set(b, p); p += b.length; });
    out.set(eocd, p);
    return out;
  }

  /* BOM / PnP */
  function bom(project) {
    const groups = {};
    (project.parts || []).forEach(function (p) {
      const key = p.type + '|' + (p.value || '');
      if (!groups[key]) groups[key] = { qty: 0, refs: [], type: p.type, value: p.value || '', mpn: (p.part && p.part.mpn) || p.type, pkg: (p.part && p.part.pkg) || '', desc: (p.part && p.part.desc) || '' };
      groups[key].qty++;
      groups[key].refs.push(p.ref);
    });
    const rows = ['Qtd,Referências,Fabricante/MPN,Valor,Pacote,Descrição'];
    Object.keys(groups).sort().forEach(function (k) {
      const g = groups[k];
      rows.push([g.qty, g.refs.join(' '), g.mpn, g.value, g.pkg, '"' + (g.desc || '').replace(/"/g, '""') + '"'].join(','));
    });
    return rows.join('\n');
  }
  function pnp(project) {
    const rows = ['Ref,Tipo,Valor,X(mm),Y(mm),Rotação,Lado'];
    (project.parts || []).forEach(function (p) {
      rows.push([p.ref, p.type, p.value || '', p.x.toFixed(3), p.y.toFixed(3), p.rot || 0, 'top'].join(','));
    });
    return rows.join('\n');
  }

  function svgLaser(project, lay, routeData, iso, opts) {
    opts = opts || {};
    const print = opts.theme === 'print';
    const w = project.w, h = project.h;
    const bg = print ? '#ffffff' : '#160f09';
    const plane = print ? '#f59e0b' : '#b96a1f';
    const plane2 = print ? '#fbbf24' : '#dc9435';
    const gap = print ? '#ffffff' : '#120c07';
    const copper = print ? '#b45309' : '#f6ad46';
    const padCol = print ? '#92400e' : '#ffc65c';
    const silkCol = print ? '#111827' : 'rgba(52, 32, 12, .75)';
    const o = [];
    o.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + 'mm" height="' + h + 'mm" viewBox="0 0 ' + w + ' ' + h + '">');
    o.push('<defs><linearGradient id="cu" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + plane2 + '"/><stop offset=".55" stop-color="' + plane + '"/><stop offset="1" stop-color="' + plane2 + '"/></linearGradient></defs>');
    o.push('<style>text{font-family:monospace;fill:' + silkCol + '} .silk{fill:none;stroke:' + silkCol + ';stroke-width:.15;opacity:' + (print ? '.9' : '.8') + '}</style>');
    o.push('<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="1.5" fill="' + bg + '"/>');
    // plano de cobre GND em toda a placa
    const i = iso.inset;
    o.push('<rect x="' + i.toFixed(3) + '" y="' + i.toFixed(3) + '" width="' + (w - 2 * i).toFixed(3) + '" height="' + (h - 2 * i).toFixed(3) + '" rx="1" fill="url(#cu)"/>');
    // canais de isolamento
    o.push('<g stroke="' + gap + '" stroke-linecap="round" stroke-linejoin="round" fill="none">');
    iso.channels.forEach(function (ch) {
      o.push('<line x1="' + ch.a.x.toFixed(3) + '" y1="' + ch.a.y.toFixed(3) + '" x2="' + ch.b.x.toFixed(3) + '" y2="' + ch.b.y.toFixed(3) + '" stroke-width="' + ch.w.toFixed(3) + '"/>');
    });
    o.push('</g>');
    iso.pads.forEach(function (p) {
      if (p.shape === 'circle') o.push('<circle cx="' + p.x.toFixed(3) + '" cy="' + p.y.toFixed(3) + '" r="' + p.r.toFixed(3) + '" fill="' + gap + '"/>');
      else o.push('<rect x="' + (p.x - p.w / 2).toFixed(3) + '" y="' + (p.y - p.h / 2).toFixed(3) + '" width="' + p.w.toFixed(3) + '" height="' + p.h.toFixed(3) + '" rx="0.15" fill="' + gap + '"/>');
    });
    iso.vias.forEach(function (v) {
      o.push('<circle cx="' + v.x.toFixed(3) + '" cy="' + v.y.toFixed(3) + '" r="' + (v.d / 2).toFixed(3) + '" fill="' + gap + '"/>');
    });
    // cobre dos trilhos e pads por cima dos canais
    o.push('<g stroke="' + copper + '" fill="none" stroke-linecap="round" stroke-linejoin="round">');
    (routeData ? routeData.traces : []).forEach(function (tr) {
      if (String(tr.net).toUpperCase() === 'GND') return;
      tr.edges.forEach(function (e) {
        if (e.link) return;
        let d = '', open = false;
        e.pts.forEach(function (pt) {
          if (pt.layer !== TOP) { open = false; return; }
          d += (open ? 'L' : 'M') + pt.x.toFixed(3) + ' ' + pt.y.toFixed(3);
          open = true;
        });
        if (d) o.push('<path d="' + d + '" stroke-width="' + (tr.width || 0.25).toFixed(3) + '"/>');
      });
    });
    o.push('</g>');
    lay.pads.forEach(function (p) {
      if (p.shape === 'circle') o.push('<circle cx="' + p.x.toFixed(3) + '" cy="' + p.y.toFixed(3) + '" r="' + (p.w / 2).toFixed(3) + '" fill="' + padCol + '"/>');
      else o.push('<rect x="' + (p.x - p.w / 2).toFixed(3) + '" y="' + (p.y - p.h / 2).toFixed(3) + '" width="' + p.w.toFixed(3) + '" height="' + p.h.toFixed(3) + '" rx="0.12" fill="' + padCol + '"/>');
      if (p.drill) o.push('<circle cx="' + p.x.toFixed(3) + '" cy="' + p.y.toFixed(3) + '" r="' + (p.drill / 2).toFixed(3) + '" fill="' + bg + '"/>');
    });
    (routeData ? routeData.vias : []).forEach(function (v) {
      const r = (v.d || 0.6) / 2;
      o.push('<circle cx="' + v.x.toFixed(3) + '" cy="' + v.y.toFixed(3) + '" r="' + r.toFixed(3) + '" fill="' + padCol + '"/>');
      o.push('<circle cx="' + v.x.toFixed(3) + '" cy="' + v.y.toFixed(3) + '" r="' + (r * 0.45).toFixed(3) + '" fill="' + bg + '"/>');
    });
    // serigrafia + referências
    const parts = {};
    lay.pads.forEach(function (p) {
      if (!parts[p.ref]) parts[p.ref] = { xs: [], ys: [], type: p.type };
      parts[p.ref].xs.push(p.x); parts[p.ref].ys.push(p.y);
    });
    Object.keys(parts).forEach(function (ref) {
      const p = parts[ref];
      const x0 = Math.min(...p.xs) - 0.6, y0 = Math.min(...p.ys) - 0.6;
      const x1 = Math.max(...p.xs) + 0.6, y1 = Math.max(...p.ys) + 0.6;
      o.push('<rect class="silk" x="' + x0.toFixed(3) + '" y="' + y0.toFixed(3) + '" width="' + (x1 - x0).toFixed(3) + '" height="' + (y1 - y0).toFixed(3) + '" rx="0.4"/>');
      o.push('<text x="' + ((x0 + x1) / 2).toFixed(3) + '" y="' + (y0 - 0.7).toFixed(3) + '" font-size="1.7" text-anchor="middle">' + ref + '</text>');
    });
    o.push('<text x="1.5" y="' + (h - 1.2) + '" font-size="1.8">' + project.name + ' — ' + w + '×' + h + ' mm — 1:1 — gravado a laser (GND total)</text>');
    if (print) {
      const ry = h - 3.6;
      o.push('<g stroke="#111827" stroke-width="0.18"><path d="M1.5 ' + ry + ' h20"/><path d="M1.5 ' + (ry - 1) + ' v2M6.5 ' + (ry - 1) + ' v2M11.5 ' + (ry - 1) + ' v2M16.5 ' + (ry - 1) + ' v2M21.5 ' + (ry - 1) + ' v2"/></g>');
      o.push('<text x="23" y="' + (ry + 0.6) + '" font-size="1.5" fill="#111827">régua 20 mm — imprima em 100%</text>');
    }
    o.push('</svg>');
    return o.join('\n');
  }

  function svg(project, lay, routeData, pour, opts) {
    opts = opts || {};
    const print = opts.theme === 'print';
    const w = project.w, h = project.h;
    const mode = opts.mode || (routeData && routeData.mode) || 'dupla';
    if (mode === 'laser') {
      return svgLaser(project, lay, routeData, (pour && pour.laser) ? pour : laserIsolation(project, lay, routeData), opts);
    }
    const single = mode === 'simples' || mode === 'acido';
    const bg = print ? '#ffffff' : '#0b3b2e';
    const copper = print ? '#b91c1c' : '#dc2626';
    const jumper = print ? '#1d4ed8' : '#3b82f6';
    const pourCol = print ? '#15803d' : '#047857';
    const padCol = print ? '#c2410c' : '#d97706';
    const gndCol = print ? '#166534' : '#059669';
    const silkCol = print ? '#111827' : '#f1f5f9';
    const o = [];
    o.push('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + 'mm" height="' + h + 'mm" viewBox="0 0 ' + w + ' ' + h + '">');
    o.push('<style>text{font-family:monospace;fill:' + (print ? '#111827' : '#f8fafc') + '} .pad{fill:' + padCol + ';stroke:' + (print ? '#7c2d12' : '#fbbf24') + ';stroke-width:.08} .gnd{fill:' + gndCol + ';stroke:' + (print ? '#052e16' : '#34d399') + ';stroke-width:.08} .silk{fill:none;stroke:' + silkCol + ';stroke-width:.15;opacity:' + (print ? '.9' : '.75') + '}</style>');
    o.push('<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="1.5" fill="' + bg + '"/>');
    o.push('<rect x="0" y="0" width="' + w + '" height="' + h + '" rx="1.5" fill="none" stroke="' + (print ? '#111827' : '#d7a749') + '" stroke-width="0.2" stroke-dasharray="2 1.5"/>');
    if (pour) {
      o.push('<g stroke="' + pourCol + '" stroke-width="' + pour.width + '" stroke-linecap="round" opacity="' + (print ? '.9' : '.85') + '">');
      pour.lines.forEach(function (l) { o.push('<line x1="' + l.x0.toFixed(3) + '" y1="' + l.y.toFixed(3) + '" x2="' + l.x1.toFixed(3) + '" y2="' + l.y.toFixed(3) + '"/>'); });
      o.push('</g>');
    }
    // cobre: face superior em vermelho; face inferior/jumpers em azul
    (routeData ? routeData.traces : []).forEach(function (tr) {
      tr.edges.forEach(function (e) {
        let seg = [];
        const flush = function () {
          if (seg.length > 1) {
            let d = '';
            seg.forEach(function (pt, i) { d += (i ? 'L' : 'M') + pt.x.toFixed(3) + ' ' + pt.y.toFixed(3); });
            const bot = seg[0].layer === BOT;
            o.push('<path d="' + d + '" fill="none" stroke="' + (bot ? jumper : copper) + '" stroke-width="' + tr.width + '" stroke-linecap="round" stroke-linejoin="round"/>');
          }
          seg = [];
        };
        e.pts.forEach(function (pt) {
          if (seg.length && seg[seg.length - 1].layer !== pt.layer) {
            const last = seg[seg.length - 1];
            flush();
            seg = [last];
          }
          seg.push(pt);
        });
        flush();
      });
    });
    (routeData ? routeData.vias : []).forEach(function (v) {
      const r = (v.d || 0.6) / 2;
      if (v.laser) {
        // furo de jumper marcado a laser: anel azul + furo
        o.push('<circle cx="' + v.x.toFixed(3) + '" cy="' + v.y.toFixed(3) + '" r="' + r.toFixed(3) + '" fill="' + jumper + '" stroke="' + (print ? '#1e3a8a' : '#93c5fd') + '" stroke-width="0.1"/>');
        o.push('<circle cx="' + v.x.toFixed(3) + '" cy="' + v.y.toFixed(3) + '" r="' + (r * 0.45).toFixed(3) + '" fill="' + bg + '"/>');
      } else {
        o.push('<circle cx="' + v.x.toFixed(3) + '" cy="' + v.y.toFixed(3) + '" r="' + r.toFixed(3) + '" fill="' + (print ? '#c2410c' : '#e2e8f0') + '" stroke="' + (print ? '#7c2d12' : '#94a3b8') + '" stroke-width="0.08"/>');
        o.push('<circle cx="' + v.x.toFixed(3) + '" cy="' + v.y.toFixed(3) + '" r="' + (r * 0.5).toFixed(3) + '" fill="' + (print ? '#ffffff' : '#0f172a') + '"/>');
      }
    });
    lay.pads.forEach(function (p) {
      const gnd = p.net === 'GND' ? ' gnd' : '';
      if (p.shape === 'circle') o.push('<circle class="pad' + gnd + '" cx="' + p.x.toFixed(3) + '" cy="' + p.y.toFixed(3) + '" r="' + (p.w / 2).toFixed(3) + '"/>');
      else o.push('<rect class="pad' + gnd + '" x="' + (p.x - p.w / 2).toFixed(3) + '" y="' + (p.y - p.h / 2).toFixed(3) + '" width="' + p.w.toFixed(3) + '" height="' + p.h.toFixed(3) + '" rx="0.12"/>');
      if (p.drill) o.push('<circle cx="' + p.x.toFixed(3) + '" cy="' + p.y.toFixed(3) + '" r="' + (p.drill / 2).toFixed(3) + '" fill="' + (print ? '#ffffff' : '#0b3b2e') + '" stroke="' + (print ? '#111827' : 'none') + '" stroke-width="0.06"/>');
    });
    // serigrafia + referências
    const parts = {};
    lay.pads.forEach(function (p) {
      if (!parts[p.ref]) parts[p.ref] = { xs: [], ys: [], type: p.type };
      parts[p.ref].xs.push(p.x); parts[p.ref].ys.push(p.y);
    });
    Object.keys(parts).forEach(function (ref) {
      const p = parts[ref];
      const x0 = Math.min(...p.xs) - 0.6, y0 = Math.min(...p.ys) - 0.6;
      const x1 = Math.max(...p.xs) + 0.6, y1 = Math.max(...p.ys) + 0.6;
      o.push('<rect class="silk" x="' + x0.toFixed(3) + '" y="' + y0.toFixed(3) + '" width="' + (x1 - x0).toFixed(3) + '" height="' + (y1 - y0).toFixed(3) + '" rx="0.4"/>');
      o.push('<text x="' + ((x0 + x1) / 2).toFixed(3) + '" y="' + (y0 - 0.7).toFixed(3) + '" font-size="1.7" text-anchor="middle">' + ref + '</text>');
    });
    const modeName = { dupla: 'dupla face', simples: '1 face', acido: 'ácido (fios únicos)', jumper: 'jumpers + GND placa' }[mode] || mode;
    o.push('<text x="1.5" y="' + (h - 1.2) + '" font-size="1.8">' + project.name + ' — ' + w + '×' + h + ' mm — 1:1 — ' + modeName + '</text>');
    if (print) {
      // régua de calibração: o usuário confere se os 20 mm estão corretos
      const ry = h - 3.6;
      o.push('<g stroke="#111827" stroke-width="0.18"><path d="M1.5 ' + ry + ' h20"/><path d="M1.5 ' + (ry - 1) + ' v2M6.5 ' + (ry - 1) + ' v2M11.5 ' + (ry - 1) + ' v2M16.5 ' + (ry - 1) + ' v2M21.5 ' + (ry - 1) + ' v2"/></g>');
      o.push('<text x="23" y="' + (ry + 0.6) + '" font-size="1.5">régua 20 mm — imprima em 100%</text>');
    }
    o.push('</svg>');
    return o.join('\n');
  }

  // documento de impressão: SVG em milímetros no tamanho real
  function printHtml(project, lay, routeData, pour, opts) {
    opts = opts || {};
    const mode = opts.mode || (routeData && routeData.mode) || 'dupla';
    const board = svg(project, lay, routeData, pour, { theme: 'print', mode: mode });
    const w = project.w, h = project.h;
    return '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>' + (project.name || 'PCB') + ' 1:1</title>' +
      '<style>@page{size:auto;margin:0}html,body{margin:0;padding:0;background:#fff;color:#111}' +
      'body{font:11pt/1.35 "Segoe UI",Arial,sans-serif;padding:8mm}' +
      '.tip{max-width:190mm;margin:0 0 4mm}.tip h1{font-size:14pt;margin:0 0 1.5mm}.tip p{margin:0 0 1mm}' +
      '.sheet{width:' + w + 'mm;height:' + h + 'mm}.sheet svg{display:block;width:' + w + 'mm;height:' + h + 'mm}' +
      '@media print{body{padding:0}.tip{display:none}}</style></head><body>' +
      '<div class="tip"><h1>' + (project.name || 'Placa') + ' — 1:1</h1>' +
      '<p>Imprima em <b>100%</b> (sem “ajustar à página”). Confira a régua de 20 mm na placa.</p>' +
      (mode === 'laser'
        ? '<p>Laranja = cobre (GND em toda a placa). Faixas escuras = canais de isolamento gravados a laser em volta das trilhas e pads de sinal. Os pads de GND ficam ligados ao plano.</p>'
        : '<p>Vermelho = cobre impresso na face superior. Azul = jumpers (face inferior) ou fios de ligação da placa de 1 face. Verde = GND.</p>') + '</div>' +
      '<div class="sheet">' + board + '</div></body></html>';
  }

  function fabricate(project, lay, routeData, opts) {
    opts = opts || {};
    const mode = opts.mode || (routeData && routeData.mode) || 'dupla';
    const laser = mode === 'laser';
    const two = mode === 'dupla' || mode === 'jumper';
    const pour = laser ? laserIsolation(project, lay, routeData)
      : (two ? gndHatch(project, lay, routeData, mode === 'jumper' ? { pitch: 1.0, width: 0.42 } : {}) : null);
    const files = {};
    const base = (project.name || 'board').replace(/[^\w\-]+/g, '_');
    const modeName = { dupla: 'dupla face (2 lados)', simples: 'face simples (1 lado)', acido: 'face simples para ácido (fios únicos, GND roteado)', jumper: 'face simples com jumpers e GND em toda a placa', laser: 'gravado a laser (plano GND em toda a placa)' }[mode] || mode;
    files[base + '.F_Cu.gbr'] = gerberFile(lay, routeData, pour, TOP);
    if (two) files[base + '.B_Cu.gbr'] = gerberFile(lay, routeData, pour, BOT);
    files[base + '.F_Mask.gbr'] = maskFile(lay);
    files[base + '.F_SilkS.gbr'] = silkFile(lay);
    files[base + '.Edge_Cuts.gbr'] = edgeFile(lay);
    files[base + '.drl'] = drillFile(lay, routeData);
    files[base + '_BOM.csv'] = bom(project);
    files[base + '_PnP.csv'] = pnp(project);
    files[base + '.svg'] = svg(project, lay, routeData, pour, { mode: mode });
    files[base + '_1to1_print.svg'] = svg(project, lay, routeData, pour, { mode: mode, theme: 'print' });
    files[base + '_1to1_print.html'] = printHtml(project, lay, routeData, pour, { mode: mode });
    const jumpers = (routeData && routeData.stats && routeData.stats.jumpers) || 0;
    const links = (routeData && routeData.stats && routeData.stats.links) || 0;
    files[base + '_README.txt'] = 'CircuitoLab — pacote de fabricação\n' +
      'Projeto: ' + project.name + '\nDimensões: ' + project.w + ' x ' + project.h + ' mm\n' +
      'Modo: ' + modeName + '\nCamadas de cobre: ' + (two ? '2 (F_Cu / B_Cu)' : '1 (F_Cu)') + '\n' +
      (laser
        ? 'Face superior: plano GND contínuo; o laser abre canais de isolamento em volta de cada trilha, pad e via de sinal. Pads de GND já estão ligados ao plano.\nFace inferior: sem cobre.\n'
        : (two ? 'Face inferior: ' + (mode === 'jumper' ? 'jumpers (fios) + plano GND hachurado; furos de jumper marcados a laser' : 'trilhas e plano GND hachurado') + '\n' : 'GND roteado como trilha na face superior; sem cobre na face inferior\n')) +
      'Acabamento sugerido: ' + (laser ? 'cobertura de proteção (ou deixar o cobre exposto)' : 'HASL') + '\n' +
      'Impressão 1:1: use ' + base + '_1to1_print.html e imprima em 100% (régua de 20 mm incluída).\n' +
      (laser ? 'Cores: laranja = cobre/GND; faixas escuras = isolamento gravado a laser.\n'
        : 'Cores: vermelho = cobre impresso; azul = jumpers/fios de ligação; verde = GND.\n') +
      'Arquivos: Gerber RS-274X (mm), Excellon (mm), BOM e PnP.\n' +
      (jumpers ? 'Jumpers roteados: ' + jumpers + ' trecho(s) na face inferior.\n' : '') +
      (links ? 'Fios de ligação: ' + links + ' trecho(s) — soldar fio isolado nos pads indicados em azul (não vai no Gerber de cobre).\n' : '') +
      'DRC: ' + (routeData && routeData.stats ? routeData.stats.routed + '/' + routeData.stats.nets + ' nets roteados' : 'n/a') + '\n';
    return { files: files, zip: zipFiles(files), pour: pour, mode: mode };
  }

  global.PCB = {
    layout: layout, route: route, autoPlace: autoPlace, drc: drc, gndHatch: gndHatch, laserIsolation: laserIsolation,
    gerberFile: gerberFile, drillFile: drillFile, maskFile: maskFile, silkFile: silkFile, edgeFile: edgeFile,
    fabricate: fabricate, zipFiles: zipFiles, bom: bom, pnp: pnp, svg: svg, printHtml: printHtml,
    netWeight: netWeight, netColor: netColor, segSegDist: segSegDist, pointSegDist: pointSegDist, padSegDist: padSegDist,
    _Router: Router
  };
})(typeof window !== 'undefined' ? window : globalThis);
