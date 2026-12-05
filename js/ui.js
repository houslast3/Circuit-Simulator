/* CircuitoLab — interface: canvas do circuito/PCB, editores, simulação viva, rede, fabricação e IA. */
(function (global) {
  'use strict';

  const CATALOG = global.CATALOG, DSL = global.DSL, SIM = global.SIM, PCB = global.PCB;
  const NET = global.NET, FW = global.FW, EXAMPLES = global.EXAMPLES, AI = global.AI;
  const $ = function (sel) { return document.querySelector(sel); };
  const $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  const STORE = 'circuitolab.project.v2';
  const KEYSTORE = 'circuitolab.openrouter.key';
  const AIKEYS = 'circuitolab.ai.keys';
  const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  const esc = function (s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  const fmt = function (v, d) { return (Number(v) || 0).toFixed(d === undefined ? 2 : d); };

  const LED_COLORS = { red: '#ff3b30', green: '#3dff8b', blue: '#3b82f6', yellow: '#fde047', white: '#f8fafc', orange: '#fb923c', azul: '#3b82f6', verde: '#3dff8b', vermelho: '#ff3b30', amarelo: '#fde047', branco: '#f8fafc' };
  const CAT_COLORS = {
    mcu: '#7dd3fc', power: '#fbbf24', sensor: '#34d399', actuator: '#f472b6',
    driver: '#c084fc', comm: '#38bdf8', display: '#a3e635', passive: '#cbd5e1', connector: '#fca5a5'
  };

  const S = {
    source: '', project: null, sim: null, world: null, runtimes: [], result: null,
    nodes: {}, compile: {}, env: {}, probes: [], scope: [], serialLines: [], serialDirty: false,
    selected: null, hover: null, wiring: false, pendingPin: null, termTool: null,
    placeRot: 0, panTool: false, pcbPanTool: false,
    controls: { pots: {}, buttons: {}, lux: {}, temp: {}, vsrc: {}, vout: {}, acVolt: {}, vfdFreq: {}, sensor: {} },
    running: false, speed: 1, tab: 'circuit',
    layout: null, cvView: { scale: 0, ox: 0, oy: 0 }, pcbView: { scale: 0, ox: 0, oy: 0 },
    routed: null, drc: null, pour: null, fab: null, showGrid: true, showLabels: true,
    pcbMode: 'dupla',
    pcbLayers: { top: true, bottom: true, rats: true, pour: true }, pointer: null, drag: null, pan: null,
    pcbTool: 'sel', pcbTraceHi: null, pcbDraft: null, pcbManual: false, pcbUndo: [],
    pcbDragSeg: null, pcbDragVert: null, pcbCursor: null, laserIso: null,
    pcbShow: 'all',
    pcbWorker: null, pcbRouteSeq: 0, pcbRouting: false,
    editRef: null, editTimer: null, lastSolve: 0, solveTimer: 0, fps: 0, lastFrame: 0,
    lastPanelRender: 0, noticeTimer: null, browserUrl: 'http://192.168.4.100/', aiModels: null,
    faults: [], faultByRef: {}, faultSig: '',
    theme: 'light', webDock: false, scopeOpen: false,
    scopeChannels: null, scopeSamples: [], scopePaused: false, scopeDrawnAt: 0,
    scopeLast: null, webHtml: '', webActive: 'main'
  };

  /* ------------------------------------------------------------------ */
  /* utilidades                                                          */
  /* ------------------------------------------------------------------ */
  function toast(msg, kind, ms) {
    const box = $('#toasts');
    const t = document.createElement('div');
    t.className = 'toast ' + (kind || '');
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .25s'; setTimeout(function () { t.remove(); }, 260); }, ms || 3200);
  }
  function status(msg, kind) {
    const el = $('#statusMsg');
    el.textContent = msg;
    el.className = 'msg ' + (kind || '');
  }
  function updateAccelTag() {
    const tag = $('#accelTag');
    if (!tag) return;
    const a = window.ACCEL;
    const wasm = !!(a && a.info && a.info.wasm);
    const gpu = !!(window.GPU_SCOPE && window.GPU_SCOPE.state && window.GPU_SCOPE.state.ready);
    tag.textContent = (wasm ? 'WASM' : 'JS') + (gpu ? ' · GPU' : '');
    tag.classList.toggle('on', wasm);
    tag.classList.toggle('gpu', gpu);
    tag.title = (wasm ? 'Solver linear em WebAssembly' : 'Solver linear em JavaScript (WebAssembly indisponível)') +
      (gpu ? ' · osciloscópio renderizado por WebGPU' : '');
  }
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function sizeCanvas(cv) {
    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    const w = Math.max(10, cv.clientWidth), h = Math.max(10, cv.clientHeight);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h, dpr: dpr };
  }
  function powerOfNet(name) { return DSL.isPowerNet(String(name || '')); }
  function netVolt(net) {
    if (!S.result || !S.result.V) return 0;
    return S.result.V[net] || 0;
  }
  function partById(ref) { return (S.project && S.project.parts || []).filter(function (p) { return p.ref === ref; })[0] || null; }
  function mcuParts() { return (S.project && S.project.parts || []).filter(function (p) { return p.part.model && p.part.model.kind === 'mcu'; }); }
  function mcuType(mcu) { return mcu && mcu.part && (mcu.part.model.family || mcu.part.name) || 'MCU'; }
  function compileOpts(mcu) {
    const m = (mcu && mcu.part && mcu.part.model) || {};
    // Cada família compila com o seu dialeto/toolchain original:
    // PIC→XC8 (C), STM32→HAL (C), Raspberry Pi/Pico→Python, resto→Arduino C++.
    const prof = FW.profileFor(mcu);
    const lang = prof.lang === 'c' ? 'c' : prof.lang === 'python' ? 'python' : 'auto';
    return { lang: lang, family: m.family || '', toolchain: prof, profile: prof };
  }

  /* ------------------------------------------------------------------ */
  /* persistência e projeto                                              */
  /* ------------------------------------------------------------------ */
  function defaultNodeCode(mcu) {
    const model = (mcu.part && mcu.part.model) || {};
    const prof = FW.profileFor(mcu);
    if (prof.id === 'rpi') {
      return [
        '# ' + mcu.ref + ' — ' + mcu.part.name,
        '# Linux + Python 3 (RPi.GPIO / gpiozero) — linguagem original do Pi.',
        'from gpiozero import LED',
        'import time',
        '',
        'led = LED(17)',
        'print("' + mcu.ref + ' iniciado")',
        '',
        'while True:',
        '    led.on()',
        '    time.sleep(0.5)',
        '    led.off()',
        '    time.sleep(0.5)'
      ].join('\n');
    }
    if (prof.id === 'rp2040') {
      return [
        '# ' + mcu.ref + ' — ' + mcu.part.name,
        '# MicroPython (firmware oficial do Pico) — máquina.Pin/ADC/PWM.',
        'from machine import Pin',
        'import time',
        '',
        'led = Pin(25, Pin.OUT)',
        'print("' + mcu.ref + ' iniciado")',
        '',
        'while True:',
        '    led.value(1)',
        '    time.sleep(0.5)',
        '    led.value(0)',
        '    time.sleep(0.5)'
      ].join('\n');
    }
    if (prof.id === 'pic') {
      return [
        '// ' + mcu.ref + ' — ' + mcu.part.name,
        '// XC8 (C original do PIC): TRISxbits/LATxbits, __delay_ms e main().',
        'void main() {',
        '  TRISBbits.TRISB0 = 0;   // RB0 como saída',
        '  while (1) {',
        '    PORTBbits.RB0 = 1;',
        '    __delay_ms(500);',
        '    PORTBbits.RB0 = 0;',
        '    __delay_ms(500);',
        '  }',
        '}'
      ].join('\n');
    }
    if (prof.id === 'stm32') {
      return [
        '// ' + mcu.ref + ' — ' + mcu.part.name,
        '// STM32Cube HAL (arm-none-eabi-gcc) — o C original do STM32.',
        '// Configure PC13 como saída push-pull no CubeMX (LED da Blue Pill).',
        'int main(void) {',
        '  HAL_Init();',
        '  SystemClock_Config();',
        '  __HAL_RCC_GPIOC_CLK_ENABLE();',
        '  while (1) {',
        '    HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET);',
        '    HAL_Delay(500);',
        '    HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_RESET);',
        '    HAL_Delay(500);',
        '  }',
        '}'
      ].join('\n');
    }
    if (prof.id === 'avr') {
      return [
        '// ' + mcu.ref + ' — ' + mcu.part.name,
        '// Arduino C++ (avr-g++). Pode usar também registradores: DDRB/PORTB.',
        'const int LED = ' + (model.family === 'ATmega328P' ? '13' : '2') + ';',
        '',
        'void setup() {',
        '  pinMode(LED, OUTPUT);',
        '  Serial.begin(115200);',
        '  Serial.println("' + mcu.ref + ' iniciado");',
        '}',
        '',
        'void loop() {',
        '  digitalWrite(LED, HIGH);',
        '  delay(500);',
        '  digitalWrite(LED, LOW);',
        '  delay(500);',
        '}'
      ].join('\n');
    }
    if (model.lang === 'python') {
      return [
        '# ' + mcu.ref + ' — ' + mcu.part.name,
        '# Python embarcado simulado (MicroPython).',
        'import time',
        'from machine import Pin',
        '',
        'led = Pin(15, Pin.OUT)',
        'print("' + mcu.ref + ' iniciado")',
        '',
        'while True:',
        '    led.value(1)',
        '    time.sleep(0.5)',
        '    led.value(0)',
        '    time.sleep(0.5)'
      ].join('\n');
    }
    return [
      '// ' + mcu.ref + ' — ' + mcu.part.name,
      '// ' + prof.label + ' — escreva o firmware aqui.',
      '// O app transpila C++ Arduino para o simulador.',
      'const int LED = ' + (model.family === 'ATmega328P' ? '13' : '2') + ';',
      '',
      'void setup() {',
      '  pinMode(LED, OUTPUT);',
      '  Serial.begin(115200);',
      '  Serial.println("' + mcu.ref + ' iniciado");',
      '}',
      '',
      'void loop() {',
      '  digitalWrite(LED, HIGH);',
      '  delay(500);',
      '  digitalWrite(LED, LOW);',
      '  delay(500);',
      '}'
    ].join('\n');
  }

  function normalizeNodes(nodes) {
    const out = {};
    mcuParts().forEach(function (m) { out[m.ref] = typeof nodes[m.ref] === 'string' ? nodes[m.ref] : defaultNodeCode(m); });
    return out;
  }

  function applySource(src, opts) {
    opts = opts || {};
    S.source = String(src || '');
    S.project = DSL.parse(S.source);
    S.env = Object.assign({ usb: true, light: true }, S.project.env || {});
    S.layout = PCB.layout(S.project);
    S.selected = (opts.keepSelection && partById(S.selected)) ? S.selected : null;
    S.pendingPin = null;
    if (opts.nodes) S.nodes = normalizeNodes(opts.nodes);
    else if (opts.restart) {
      // Mantém o código apenas quando o MCU do mesmo ref continua sendo o mesmo
      // componente; ao trocar ESP32 por Raspberry/PIC o editor abre com o
      // código padrão da nova linguagem.
      const prevParts = {};
      (S.runtimes || []).forEach(function (rt) {
        if (rt.mcu && rt.mcu.part) prevParts[rt.ref] = rt.mcu.part.id;
      });
      const fresh = {};
      mcuParts().forEach(function (m) {
        const same = prevParts[m.ref] === m.part.id;
        fresh[m.ref] = same && S.nodes[m.ref] !== undefined ? S.nodes[m.ref] : defaultNodeCode(m);
      });
      S.nodes = fresh;
    } else {
      S.nodes = normalizeNodes(S.nodes);
    }
    rebuildSim(!!opts.keepRuntimes);
    if (!opts.keepView) fitCircuit();
    if (opts.probes) S.probes = opts.probes.slice();
    ensureProbes();
    ensureProbesUI();
    S.routed = null; S.drc = null; S.pour = null; S.fab = null; S.laserIso = null;
    // Os pinos do esquema são reconstruídos; descarta o hover antigo para não
    // exibir rede/tensão desatualizada depois de ligar ou desligar fios.
    S.hover = null;
    S.pcbManual = false; S.pcbUndo = []; S.pcbDraft = null; S.pcbTraceHi = null;
    resetWebFrame();
    resetScopeDock();
    S.pcbView.scale = 0;
    $('#projName').value = S.project.name || 'Projeto';
    $('#boardInfo').textContent = S.project.w + ' × ' + S.project.h + ' mm';
    $('#partCount').textContent = S.project.parts.length + ' componentes · ' + S.project.nets.length + ' redes';
    renderNodeSelect();
    renderInspector(true);
    renderEnvPanel();
    updatePcbInfo();
    updateProblems();
    solve();
    renderAllPanels();
    persist();
    if (S.project.errors.length) status(S.project.errors.length + ' erro(s) de projeto — veja "Problemas".', 'err');
    else status('Projeto carregado: ' + S.project.parts.length + ' componentes, ' + S.project.nets.length + ' redes.', 'ok');
  }

  function rebuildSim(keepRuntimes) {
    const oldWorld = S.world;
    if (!keepRuntimes) S.world = NET.createWorld();
    S.sim = new SIM.Simulator(S.project);
    S.scopeSim = null;
    S.sim.setEnv(Object.assign({ usb: true }, S.env));
    const prev = {};
    if (keepRuntimes) S.runtimes.forEach(function (rt) { prev[rt.ref] = rt; });
    S.runtimes = mcuParts().map(function (mcu) {
      const rt = prev[mcu.ref];
      if (rt) {
        rt.sim = S.sim; rt.project = S.project; rt.mcu = mcu; rt.env = S.sim.env;
        if (S.nodes[mcu.ref] !== undefined) rt.sourceCode = S.nodes[mcu.ref];
        Object.keys(rt.pinState || {}).forEach(function (k) {
          const st = rt.pinState[k];
          S.sim.setPin(rt.ref, k, st.mode, st.value, st.pullup);
        });
        return rt;
      }
      return createRuntime(mcu);
    });
    if (!keepRuntimes) {
      S.serialLines = [];
    }
    S.compile = S.compile || {};
  }

  function createRuntime(mcu, compiled) {
    const code = S.nodes[mcu.ref] || defaultNodeCode(mcu);
    const c = compiled || FW.compile(code, compileOpts(mcu));
    const rt = new FW.Runtime({ ref: mcu.ref, sim: S.sim, project: S.project, world: S.world, mcu: mcu });
    S.compile[mcu.ref] = {
      ok: c.ok, error: c.error || null, rawError: c.rawError || null,
      line: c.line || 0, column: c.column || 0, frame: c.frame || '', hint: c.hint || '',
      sourceLine: c.sourceLine || '', code: c.code || '', warnings: c.warnings || [],
      lang: c.lang || 'cpp', toolchain: c.toolchain || null
    };
    rt.sourceCode = code;
    rt.serial.onLine = function (line) {
      S.serialLines.push({ ref: rt.ref, kind: line.kind, text: line.text, t: rt.virtualTime });
      if (S.serialLines.length > 800) S.serialLines.shift();
      S.serialDirty = true;
    };
    if (c.ok) rt.start(c);
    else { rt.compileError = c; rt.logError('Compile: ' + c.error); }
    return rt;
  }

  function focusEditorLine(line) {
    const ed = $('#codeEditor');
    if (!ed || !line) return;
    const lines = ed.value.split('\n');
    if (line > lines.length) return;
    let pos = 0;
    for (let i = 0; i < line - 1; i++) pos += lines[i].length + 1;
    ed.focus();
    ed.setSelectionRange(pos, pos + (lines[line - 1] || '').length);
    const lh = parseFloat(getComputedStyle(ed).lineHeight) || 19;
    ed.scrollTop = Math.max(0, (line - 4) * lh);
  }

  function renderCompileDiag(st) {
    const box = $('#compileDiag');
    if (!box) return;
    if (!st || st.ok) { box.style.display = 'none'; box.innerHTML = ''; return; }
    box.style.display = 'block';
    box.innerHTML = '<div class="diag-title">Erro de compilação' +
      (st.line ? ' · linha ' + st.line + (st.column ? ':' + st.column : '') : '') + '</div>' +
      (st.frame ? '<pre class="diag-frame">' + esc(st.frame) + '</pre>' : '') +
      (st.hint ? '<div class="diag-hint"><b>Dica:</b> ' + esc(st.hint) + '</div>' : '');
  }

  function setCompileStatus(ref) {
    const st = S.compile[ref];
    const el = $('#compileStatus');
    if (!el) return;
    const tool = st && st.toolchain ? (' · ' + st.toolchain.compiler) : '';
    el.textContent = st && st.ok
      ? (st.lang === 'python' ? 'Python' : st.lang === 'c' ? (st.toolchain && st.toolchain.id === 'stm32' ? 'C/HAL' : 'C/XC8') : 'C++') +
        ' compilado' + tool + ' — ' + String(st.code || '').split('\n').length + ' linhas'
      : ('erro · ' + ((st && st.error) || 'compilação'));
    el.className = st && st.ok ? 'compile-ok' : 'compile-err';
    renderCompileDiag(st);
  }

  function recompileRuntime(ref, focus) {
    const mcu = mcuParts().filter(function (m) { return m.ref === ref; })[0];
    if (!mcu) return false;
    const code = S.nodes[ref] || defaultNodeCode(mcu);
    const c = FW.compile(code, compileOpts(mcu));
    S.compile[ref] = {
      ok: c.ok, error: c.error || null, rawError: c.rawError || null,
      line: c.line || 0, column: c.column || 0, frame: c.frame || '', hint: c.hint || '',
      sourceLine: c.sourceLine || '', code: c.code || '', warnings: c.warnings || [],
      lang: c.lang || 'cpp', toolchain: c.toolchain || null
    };
    updateLineNumbers();
    if (!c.ok) {
      setCompileStatus(ref);
      if (focus) focusEditorLine(c.line);
      status('Falha ao compilar ' + ref + ': ' + c.error, 'err');
      updateProblems();
      return false;
    }
    const idx = S.runtimes.findIndex(function (r) { return r.ref === ref; });
    const rt = createRuntime(mcu, c);
    if (idx >= 0) S.runtimes[idx] = rt; else S.runtimes.push(rt);
    setCompileStatus(ref);
    status('Firmware ' + ref + ' compilado.', 'ok');
    solve(); updateProblems();
    return true;
  }

  function persist() {
    clearTimeout(S.editTimer);
    S.editTimer = setTimeout(function () {
      try {
        localStorage.setItem(STORE, JSON.stringify({
          v: 3, source: S.source, nodes: S.nodes, env: S.env, probes: S.probes,
          robots: global.ROBOT ? global.ROBOT.snapshot() : null, ts: Date.now()
        }));
      } catch (e) {}
    }, 350);
  }

  function restore() {
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return null;
      const j = JSON.parse(raw);
      if (!j || !j.source) return null;
      return j;
    } catch (e) { return null; }
  }

  /* ------------------------------------------------------------------ */
  /* simulação                                                           */
  /* ------------------------------------------------------------------ */
  function controlEnv() {
    const c = S.controls || {};
    const out = {};
    if (Object.keys(c.pots || {}).length) out.pots = c.pots;
    if (Object.keys(c.buttons || {}).length) out.buttons = c.buttons;
    if (Object.keys(c.lux || {}).length) out.luxRefs = c.lux;
    if (Object.keys(c.temp || {}).length) out.tempRefs = c.temp;
    if (Object.keys(c.vsrc || {}).length) out.vsrc = c.vsrc;
    if (Object.keys(c.vout || {}).length) out.vout = c.vout;
    if (Object.keys(c.acVolt || {}).length) out.acVolt = c.acVolt;
    if (Object.keys(c.vfdFreq || {}).length) out.vfdFreq = c.vfdFreq;
    Object.keys(c.sensor || {}).forEach(function (k) {
      if (c.sensor[k] && Object.keys(c.sensor[k]).length) out[k + 'Refs'] = c.sensor[k];
    });
    return out;
  }

  function solve() {
    if (!S.sim || !S.project) return;
    try {
      const opts = { usb: S.env.usb !== false, light: S.env.light !== false, acOn: true, dt: 0.09, live: true };
      S.sim.setEnv(controlEnv());
      const r = S.sim.dc(opts);
      S.result = r;
      S.lastSolve = r.solveMs || 0;
      const t = S.runtimes.length ? S.runtimes[0].virtualTime : performance.now() / 1000;
      const vals = S.probes.map(function (n) { return r.V[n] || 0; });
      S.scope.push({ t: t, v: vals });
      if (S.scope.length > 400) S.scope.shift();
      sampleScopeDock(r, t);
      refreshFaultUI();
    } catch (e) {
      status('Solver: ' + e.message, 'err');
    }
  }

  /* ---- falhas elétricas: sobrecorrente, curto e correção automática ---- */
  function fmtAmp(a) {
    const x = Math.abs(Number(a) || 0);
    if (x >= 1) return (x >= 10 ? x.toFixed(1) : x.toFixed(2)) + ' A';
    if (x >= 0.001) return (x * 1000 >= 100 ? (x * 1000).toFixed(0) : (x * 1000).toFixed(1)) + ' mA';
    if (x >= 1e-6) return (x * 1e6).toFixed(0) + ' µA';
    return '0 A';
  }

  const FAULT_FLAME_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.4 1.9c.5 3.4-1.3 4.8-2.9 6.6C7.9 10.3 6.6 12 6.6 14.4A5.5 5.5 0 0 0 12.1 20a5.6 5.6 0 0 0 5.5-5.6c0-2.3-1.2-3.9-2.5-5.5-1.2-1.5-2.4-3-1.9-5.9-1 .4-1.8 1-2.4 1.9-.4-1.1-.1-2.2.9-3.5-.1 0-.2 0-.3.1-.1 0-.1 0 0 0z"/><path fill="#fde68a" d="M12 21a2.9 2.9 0 0 1-2.9-2.9c0-1.5 1-2.4 1.9-3.5.6-.7 1-1.4.9-2.4 1.2.7 1.8 1.8 2 3 .1.7.6 1.3.6 2.2A2.9 2.9 0 0 1 12 21z"/></svg>';

  function refreshFaultUI() {
    const faults = (S.result && S.result.faults) || [];
    const byRef = {};
    faults.forEach(function (f) {
      if (!byRef[f.ref] || (byRef[f.ref].ratio || 0) < (f.ratio || 0)) byRef[f.ref] = f;
    });
    S.faults = faults;
    S.faultByRef = byRef;
    const sig = faults.map(function (f) {
      return f.ref + ':' + f.kind + ':' + Math.round(f.current * 1e5) + ':' + Math.round(f.limit * 1e5) + ':' + (f.blown ? 1 : 0);
    }).join('|');
    const dock = $('#faultDock');
    if (!dock) return;
    if (sig === S.faultSig) return;
    S.faultSig = sig;
    if (!faults.length) {
      dock.hidden = true;
      dock.innerHTML = '';
      updateProblems();
      return;
    }
    const hasShort = faults.some(function (f) { return f.kind === 'short'; });
    let html = '<div class="fault-card"><div class="fault-card-head">' +
      '<span class="fault-ico">' + FAULT_FLAME_SVG + '</span><b>' +
      (hasShort ? 'Curto ou sobrecorrente' : 'Sobrecorrente detectada') + '</b>' +
      '<span class="fault-count">' + faults.length + '</span></div>';
    let fixable = 0;
    faults.slice(0, 6).forEach(function (f, i) {
      const plan = f.blown ? null : faultFixPlan(f);
      let action = '';
      if (f.blown) {
        action = '<button class="fault-fix" data-fault-rearm="' + esc(f.ref) + '">rearmar</button>';
      } else if (plan) {
        fixable++;
        action = '<button class="fault-fix" data-fault-fix="' + i + '" title="Inserir ' + esc(plan.label) + ' em série com ' + esc(f.ref) + '">+ ' + esc(plan.label) + '</button>';
      }
      const desc = f.blown ? 'fusível abriu' : (f.kind === 'short' ? 'curto / fonte sobrecarregada' : 'corrente acima do limite');
      const nums = f.kind === 'short'
        ? 'passa <em>' + fmtAmp(f.current) + '</em> · máx ' + fmtAmp(f.limit)
        : 'suporta ' + fmtAmp(f.limit) + ' · passa <em>' + fmtAmp(f.current) + '</em>';
      html += '<div class="fault-row"><span class="fault-ico">' + FAULT_FLAME_SVG + '</span>' +
        '<div class="fault-body"><b>' + esc(f.ref) + '</b> ' + desc +
        '<span class="fault-nums">' + nums + '</span></div>' + action + '</div>';
    });
    if (faults.length > 6) html += '<div class="fault-note">+ ' + (faults.length - 6) + ' outra(s) falha(s) no circuito.</div>';
    if (fixable) {
      html += '<div class="fault-card-foot"><button class="primary" data-fault-all="1">Corrigir todos com resistor</button></div>';
    }
    html += '</div>';
    dock.innerHTML = html;
    dock.hidden = false;
    updateProblems();
  }

  function faultPinList(inst) {
    const pins = Object.keys((inst.part && inst.part.pins) || {});
    const out = [], seen = {};
    pins.forEach(function (p) {
      const net = DSL.netOfPin(S.project, inst.ref, p);
      if (!net || seen[net]) return;
      seen[net] = 1;
      out.push({ pin: p, net: net });
    });
    return out;
  }

  const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
  function e12Ceil(r) {
    if (!(r > 0) || !isFinite(r)) return 100;
    const e = Math.floor(Math.log10(r));
    const base = Math.pow(10, e);
    const m = r / base;
    for (let i = 0; i < E12.length; i++) if (E12[i] >= m - 1e-9) return E12[i] * base;
    return 10 * base;
  }
  function ohmToken(r) {
    if (r >= 1000) {
      const k = r / 1000;
      return (Math.abs(k - Math.round(k)) < 1e-9 ? k.toFixed(0) : k.toFixed(1)) + 'k';
    }
    return String(Math.round(r));
  }
  function ohmLabel(r) { return DSL.fmtValue(r); }

  function nextFaultNet(ref) {
    const names = {};
    ((S.project && S.project.nets) || []).forEach(function (n) { names[n.name] = 1; });
    let base = 'SER_' + ref, name = base, i = 2;
    while (names[name]) name = base + '_' + (i++);
    return name;
  }

  function faultFixPlan(f) {
    if (!S.project || !f || !f.ref) return null;
    const inst = S.project.parts.filter(function (p) { return p.ref === f.ref; })[0];
    if (!inst) return null;
    const m = inst.part.model || {};
    const isSource = m.kind === 'vsrc' || m.kind === 'acdc';
    const conn = faultPinList(inst);
    if (conn.length !== 2) return null;
    const V = (S.result && S.result.V) || {};
    const isPos = function (p) {
      return /(\+|POS|VBUS|V\+|OUT\+)/i.test(p) && !/(^|-|GND|NEG)/i.test(p);
    };
    let hot, cold;
    if (isSource) {
      hot = conn.filter(function (c) { return isPos(c.pin); })[0];
      if (!hot) hot = conn.slice().sort(function (a, b) { return (Number(V[b.net]) || 0) - (Number(V[a.net]) || 0); })[0];
      cold = conn.filter(function (c) { return c !== hot; })[0];
    } else {
      const sorted = conn.slice().sort(function (a, b) { return (Number(V[b.net]) || 0) - (Number(V[a.net]) || 0); });
      hot = sorted[0]; cold = sorted[1];
    }
    if (!hot || !cold || hot.net === cold.net) return null;
    const vh = Number(V[hot.net]) || 0, vc = Number(V[cold.net]) || 0;
    let vsrc, rExisting, target;
    if (isSource) {
      vsrc = Number(m.v || m.vout) || Math.max(0.5, vh - vc);
      target = Math.max(0.0005, f.limit * 0.6);
      rExisting = Number(m.r) || 0.05;
    } else {
      vsrc = vh - vc;
      if (!(vsrc > 0.05)) return null;
      target = Math.max(0.00005, f.limit * 0.75);
      rExisting = f.current > 0 ? vsrc / f.current : 0;
    }
    let r = vsrc / target - rExisting;
    if (!(r > 0) || !isFinite(r)) r = vsrc / target;
    r = e12Ceil(r);
    if (!(r > 0) || r > 4.7e6) return null;
    return {
      pin: hot.pin, hotNet: hot.net, coldNet: cold.net,
      value: r, valueToken: ohmToken(r), label: ohmLabel(r),
      package: isSource ? 'R2512' : 'R0805', inst: inst,
      target: target, newNet: nextFaultNet(f.ref)
    };
  }

  function placeNearPart(inst, part) {
    const bw = S.project.w, bh = S.project.h;
    // prefere o lado voltado para o centro da folha: um resistor novo colado
    // na borda direita (ou fora da área visível) esconde o símbolo e o valor.
    const cx = bw / 2, cy = bh / 2;
    const dist = function (c) {
      const x = clamp(inst.x + c[0], part.w / 2 + 1, bw - part.w / 2 - 1);
      const y = clamp(inst.y + c[1], part.h / 2 + 1, bh - part.h / 2 - 1);
      return Math.abs(x - cx) + Math.abs(y - cy);
    };
    const cands = [[8, -7], [-8, 7], [8, 7], [-8, -7], [10, 0], [-10, 0], [0, 10], [0, -10], [13, -12], [-13, 12]]
      .sort(function (a, b) { return dist(a) - dist(b); });
    for (let i = 0; i < cands.length; i++) {
      const x = clamp(inst.x + cands[i][0], part.w / 2 + 1, bw - part.w / 2 - 1);
      const y = clamp(inst.y + cands[i][1], part.h / 2 + 1, bh - part.h / 2 - 1);
      let ok = true;
      for (let k = 0; k < S.project.parts.length; k++) {
        const p = S.project.parts[k];
        if (p === inst) continue;
        const pw = p.rot % 180 === 0 ? p.part.w : p.part.h;
        const ph = p.rot % 180 === 0 ? p.part.h : p.part.w;
        if (Math.abs(x - p.x) < (part.w + pw) / 2 + 1 && Math.abs(y - p.y) < (part.h + ph) / 2 + 1) { ok = false; break; }
      }
      if (ok) return { x: x, y: y };
    }
    return findFreeSpot(part.w, part.h);
  }

  function applyFaultFix(f, silent) {
    const plan = faultFixPlan(f);
    if (!plan) {
      if (!silent) toast('Não encontrei um caminho de dois terminais em ' + f.ref + ' para inserir o resistor.', 'err');
      return false;
    }
    const part = CATALOG.get(plan.package);
    if (!part) return false;
    const pos = placeNearPart(plan.inst, part);
    const rref = DSL.nextRef(S.project, plan.package);
    let src = String(S.source || '');
    if (src && !/\n$/.test(src)) src += '\n';
    src = DSL.addPlaceLine(src, rref, plan.package, pos.x, pos.y);
    src = DSL.setPlaceProp(src, rref, 'value', plan.valueToken);
    src = DSL.removePinFromNets(src, f.ref, plan.pin);
    src = DSL.addNet(src, plan.newNet, [f.ref + '.' + plan.pin, rref + '.1']);
    src = DSL.addNet(src, plan.hotNet, [rref + '.2']);
    applySource(src, { keepRuntimes: true, keepView: true, keepSelection: true, probes: S.probes });
    if (!silent) {
      toast('Sugestão aplicada: ' + rref + ' de ' + plan.label + ' em série com ' + f.ref + ' (corrente alvo ' + fmtAmp(plan.target) + ').', 'ok', 5200);
    }
    return true;
  }

  function fixAllFaults() {
    const done = {};
    let n = 0;
    for (let guard = 0; guard < 10; guard++) {
      const list = (S.result && S.result.faults) || [];
      const f = list.filter(function (x) { return !done[x.ref] && !x.blown; })[0];
      if (!f) break;
      done[f.ref] = 1;
      if (applyFaultFix(f, true)) n++;
    }
    if (n) toast(n + ' resistor(es) inserido(s) para limitar a corrente.', 'ok', 4800);
    else toast('Nenhuma correção automática possível: verifique o curto-circuito e as cargas.', 'err');
  }

  function rearmFuse(ref) {
    if (!S.sim) return;
    S.sim.resetFuses();
    solve();
    renderCircuit();
    updateProblems();
    toast('Fusível ' + ref + ' rearmado. Se o curto continuar, ele abre de novo.', 'ok', 4200);
  }

  function ensureProbes() {
    const nets = (S.project && S.project.nets || []).map(function (n) { return n.name; });
    if (!S.probes.length) {
      const prefer = ['DRV', 'PWMA', 'LUZ', 'PIR', '3V3', '5V'];
      prefer.forEach(function (n) { if (nets.indexOf(n) >= 0 && S.probes.indexOf(n) < 0 && S.probes.length < 4) S.probes.push(n); });
      if (!S.probes.length) S.probes = nets.filter(function (n) { return n !== 'GND'; }).slice(0, 3);
    }
    S.probes = S.probes.filter(function (n) { return nets.indexOf(n) >= 0; });
    if (!S.probes.length) S.probes = nets.slice(0, 3);
  }

  function tick(dtMs) {
    const vdt = dtMs * S.speed;
    S.runtimes.forEach(function (rt) { rt.step(vdt); });
    S.solveTimer += dtMs;
    if (S.solveTimer >= 90) { solve(); S.solveTimer = 0; }
  }

  /* ------------------------------------------------------------------ */
  /* paleta                                                              */
  /* ------------------------------------------------------------------ */
  /* desenhos vetoriais dos componentes para a paleta */
  const ICON_WRAP = function (inner, color) {
    return '<span class="picon" style="color:' + (color || '#9fb6c9') + '"><svg viewBox="0 0 48 30" fill="none" ' +
      'stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg></span>';
  };
  function partIcon(part) {
    const m = part.model || {}, k = m.kind || 'none', id = part.id || '';
    const color = CAT_COLORS[part.cat] || '#9fb6c9';
    const chipBody = '<rect x="15" y="6" width="18" height="18" rx="2"/><rect x="20" y="11" width="8" height="8" rx="1" opacity=".45"/>' +
      '<path d="M12 9h3M12 13h3M12 17h3M12 21h3M33 9h3M33 13h3M33 17h3M33 21h3"/>';
    if (/NFC|RFID|PN532|RC522/.test(id)) return ICON_WRAP('<rect x="7" y="6" width="20" height="18" rx="2"/><path d="M12 10h4v4h-4zM18 10h4v4h-4zM12 16h4v4h-4z"/><path d="M32 12c3 1 4 4 0 7M36 9c5 3 5 9 0 13M40 7c7 5 7 12 0 17"/>', color);
    if (/KEYPAD|TECLADO/.test(id)) return ICON_WRAP('<rect x="8" y="4" width="24" height="22" rx="2"/><path d="M12 9h4M18 9h4M24 9h4M12 14h4M18 14h4M24 14h4M12 19h4M18 19h4M24 19h4"/>', color);
    if (/LASER/.test(id)) return ICON_WRAP('<rect x="6" y="10" width="16" height="10" rx="2"/><path d="M22 15h16" stroke-dasharray="2 2"/><path d="M38 12l3 3-3 3M8 10V7h8"/>', color);
    if (/GAS|MQ|CCS|SGP|SCD|MHZ|MICS/.test(id)) return ICON_WRAP('<circle cx="18" cy="15" r="7"/><path d="M18 8v14M11 15h14M13 10l10 10M23 10L13 20"/><path d="M28 9c4 2 4 10 0 12M32 7c6 3 6 13 0 16"/>', color);
    if (/PIR|PRESEN|RADAR|LD2410|RCWL/.test(id)) return ICON_WRAP('<path d="M8 22c0-8 6-14 14-14s14 6 14 14"/><circle cx="22" cy="20" r="2"/><path d="M15 20c1-4 4-6 7-6s6 2 7 6" opacity=".5"/>', color);
    if (/HUM|TEMP|DHT|SHT|AHT|BME|DS18|MAX6675|PT100|LM35|THERMO/.test(id)) return ICON_WRAP('<path d="M19 4v15a5 5 0 1 0 6 0V4a3 3 0 0 0-6 0z"/><path d="M22 9v12"/><path d="M29 8h9M29 12h7M29 16h9"/>', color);
    if (/LDR|BH1750|TSL|LUZ|LIGHT|FOTOD/.test(id)) return ICON_WRAP('<circle cx="18" cy="15" r="6"/><path d="M18 4v3M18 23v3M7 15h3M26 15h3M10 7l2 2M24 21l2 2M26 7l-2 2M12 21l-2 2"/>', color);
    if (m.kind === 'mcu') return ICON_WRAP(chipBody + '<path d="M20 2v3M23 2v3M26 2v3M20 25v3M23 25v3M26 25v3"/>', color);
    if (k === 'led') return ICON_WRAP('<path d="M17 6v13l9-6.5z"/><path d="M17 19h9M26 15h7M27 11l4-4M29 16l6 3"/>', color);
    if (k === 'rgb_led' || k === 'ws2812') return ICON_WRAP('<rect x="14" y="5" width="16" height="16" rx="2"/><circle cx="18" cy="9" r="1.5"/><circle cx="22" cy="9" r="1.5"/><circle cx="26" cy="9" r="1.5"/><path d="M14 21v4M30 21v4"/>', color);
    if (k === 'motor') return ICON_WRAP('<circle cx="19" cy="15" r="9"/><text x="19" y="18" text-anchor="middle" font-size="8" stroke="none" fill="currentColor">M</text><path d="M28 15h12M34 9v12"/>', color);
    if (k === 'fan') return ICON_WRAP('<circle cx="19" cy="15" r="10"/><path d="M19 15c-5-1-7-6-4-8s7 2 5 8zM19 15c5-1 7-6 4-8s-7 2-5 8zM19 15c0 5-4 8-6 6s1-7 6-6z"/>', color);
    if (k === 'servo') return ICON_WRAP('<rect x="8" y="7" width="20" height="15" rx="2"/><circle cx="18" cy="14" r="3"/><path d="M18 11V5M18 5h10M28 5v4"/>', color);
    if (k === 'relay') return ICON_WRAP('<rect x="7" y="6" width="24" height="18" rx="2"/><path d="M11 10v10M15 10v10M21 15h7M24 12l3 3-3 3"/><path d="M36 10v10M32 13l4-3 4 3"/>', color);
    if (k === 'buzzer') return ICON_WRAP('<circle cx="20" cy="15" r="8"/><circle cx="20" cy="15" r="2"/><path d="M30 9c4 3 4 9 0 12M34 7c6 4 6 12 0 16"/>', color);
    if (k === 'speaker') return ICON_WRAP('<path d="M10 11h6l8-6v20l-8-6h-6z"/><path d="M29 11c3 3 3 7 0 10M33 8c5 5 5 11 0 16"/>', color);
    if (k === 'display') return ICON_WRAP('<rect x="6" y="5" width="36" height="20" rx="2"/><path d="M10 10h12M10 14h8M10 18h14" opacity=".7"/><path d="M26 9h12v12H26z" opacity=".45"/>', color);
    if (k === 'transformer') return ICON_WRAP('<path d="M8 7h10v16H8zM30 7h10v16H30zM18 10h5M18 20h5M18 15h5"/><path d="M23 9c2 2 2 4 0 6M25 15c-2 2-2 4 0 6"/>', color);
    if (k === 'bridge') return ICON_WRAP('<path d="M8 10h10l4-4 4 4h10M24 6v18M12 22l6-6M36 22l-6-6"/><path d="M16 15l-4-4M32 15l4-4" opacity=".55"/>', color);
    if (k === 'vsrc' || k === 'charger') return ICON_WRAP('<rect x="8" y="8" width="30" height="14" rx="2"/><path d="M14 15h5M17 12v6M26 15h6M33 12v6"/><path d="M4 12v6M42 12v6"/>', color);
    if (k === 'ldo' || k === 'buck' || k === 'boost' || k === 'vfd') return ICON_WRAP('<rect x="10" y="7" width="24" height="16" rx="2"/><path d="M14 11h4v8h-4zM22 11h8M22 15h8M22 19h5"/><path d="M6 12h4M6 18h4M34 12h4M34 18h4"/>', color);
    if (k === 'sensor') return ICON_WRAP('<rect x="8" y="7" width="20" height="16" rx="3"/><circle cx="16" cy="15" r="3"/><path d="M24 12h6M24 15h9M24 18h6"/><path d="M32 8c4 3 4 11 0 14"/>', color);
    if (k === 'mic') return ICON_WRAP('<rect x="16" y="4" width="8" height="14" rx="4"/><path d="M12 14c0 5 4 8 8 8s8-3 8-8M20 22v4M16 26h8"/>', color);
    if (k === 'connector') return ICON_WRAP('<rect x="8" y="8" width="32" height="14" rx="2"/><path d="M12 8v14M18 8v14M24 8v14M30 8v14M36 8v14"/>', color);
    if (k === 'pot') return ICON_WRAP('<path d="M8 15h8l4-4h8l4 4h8M24 22v-7M19 22h10"/><path d="M24 8l4 3h-8z" opacity=".7"/>', color);
    if (k === 'resistor') return ICON_WRAP('<path d="M4 15h8l2-5 4 10 4-10 4 10 2-5h12" />', color);
    if (k === 'capacitor') return ICON_WRAP('<path d="M4 15h16M28 15h16"/><path d="M20 6v18M28 6v18"/>', color);
    if (k === 'inductor') return ICON_WRAP('<path d="M4 15h5M39 15h5"/><path d="M9 15c0-6 6-6 6 0s6 6 6 0 6-6 6 0 6 6 6 0"/>', color);
    if (k === 'diode' || k === 'zener') return ICON_WRAP('<path d="M4 15h14M30 15h14"/><path d="M18 8v14l12-7zM30 8v14"/><path d="M30 8h4M30 22h4" opacity=".5"/>', color);
    if (k === 'npn' || k === 'nmos') return ICON_WRAP('<circle cx="22" cy="15" r="11"/><path d="M14 8v14M18 15h6M24 10v10M24 10l6-4M24 20l6 4M30 6v3M30 21v3"/>', color);
    if (/motor_driver|stepper_driver|shift_register|opamp|timer555|audio_amp|optocoupler|darlington/.test(k)) return ICON_WRAP(chipBody, color);
    if (part.cat === 'driver') return ICON_WRAP(chipBody, color);
    if (part.cat === 'comm') return ICON_WRAP('<path d="M24 25V8M24 8l-7 7M24 8l7 7"/><path d="M8 25c0-4 3-7 7-7M40 25c0-4-3-7-7-7" opacity=".55"/>', color);
    return ICON_WRAP('<rect x="10" y="8" width="28" height="14" rx="2"/><path d="M14 12h6M14 16h10M30 12h4M30 16h4"/>', color);
  }

  function renderPalette() {
    const box = $('#paletteCats');
    box.innerHTML = '';
    CATALOG.cats.forEach(function (cat) {
      const group = document.createElement('div');
      group.className = 'cat-group';
      const head = document.createElement('div');
      head.className = 'cat-title';
      head.dataset.cat = cat.id;
      head.innerHTML = '<span>' + esc(cat.name) + '</span><span class="n">' + CATALOG.byCat(cat.id).length + '</span>';
      const body = document.createElement('div');
      body.className = 'cat-body';
      body.dataset.cat = cat.id;
      CATALOG.byCat(cat.id).forEach(function (part) {
        const b = document.createElement('button');
        b.className = 'part-btn';
        b.dataset.type = part.id;
        b.title = part.name + ' — ' + part.desc + (part.mpn ? ' · ' + part.mpn : '') + ' · ' + part.w + '×' + part.h + ' mm';
        b.innerHTML = partIcon(part) + '<span class="nm">' + esc(part.name) + '</span><span class="ds">' + esc(part.pkg || (part.w + '×' + part.h + ' mm')) + '</span>';
        b.addEventListener('click', function () { addPart(part.id); });
        body.appendChild(b);
      });
      head.addEventListener('click', function () { body.classList.toggle('collapsed'); });
      group.appendChild(head); group.appendChild(body);
      box.appendChild(group);
    });
    const saved = localStorage.getItem('circuitolab.collapsed');
    const collapsed = saved ? saved.split(',') : [];
    $$('.cat-body').forEach(function (b) { if (collapsed.indexOf(b.dataset.cat) >= 0) b.classList.add('collapsed'); });
  }

  /* ------------------------------------------------------------------ */
  /* Catálogo comercial: fornecedores e protocolos                       */
  /* ------------------------------------------------------------------ */
  const catFilter = { vendor: '' };

  function protoLabel(p) {
    const m = p.model || {};
    if (!m.iface) return '—';
    const addr = m.addr !== undefined && m.addr !== null ? '@0x' + Number(m.addr).toString(16).toUpperCase() : '';
    return m.iface + addr;
  }

  function renderCatalog() {
    const q = String(($('#catalogSearch') && $('#catalogSearch').value) || '').toLowerCase().trim();
    const proto = ($('#catalogProto') && $('#catalogProto').value) || '';
    const cat = ($('#catalogCat') && $('#catalogCat').value) || '';
    const all = CATALOG.list();
    const list = all.filter(function (p) {
      if (cat && p.cat !== cat) return false;
      if (proto && protoLabel(p).split('@')[0] !== proto) return false;
      if (catFilter.vendor && (p.vendor || 'Genérico') !== catFilter.vendor) return false;
      if (!q) return true;
      const pins = Object.keys(p.pins || {}).join(' ');
      const m = p.model || {};
      const hay = [p.id, p.name, p.vendor, p.cat, p.pkg, p.desc, pins, protoLabel(p), (m.measures || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
    const vendors = {};
    all.forEach(function (p) { const v = p.vendor || 'Genérico'; vendors[v] = (vendors[v] || 0) + 1; });
    const vlist = Object.keys(vendors).sort(function (a, b) { return vendors[b] - vendors[a] || a.localeCompare(b); });
    const cnt = $('#catalogCount');
    if (cnt) cnt.textContent = list.length + ' de ' + all.length + ' componentes · ' + vlist.length + ' fornecedores · ' + Object.keys(CATALOG.parts).length + ' IDs';
    const vbox = $('#catalogVendors');
    if (vbox) {
      vbox.innerHTML = vlist.map(function (v) {
        return '<button data-vendor="' + esc(v) + '" class="' + (catFilter.vendor === v ? 'on' : '') + '">' + esc(v) + ' <b>' + vendors[v] + '</b></button>';
      }).join('');
      vbox.querySelectorAll('[data-vendor]').forEach(function (b) {
        b.addEventListener('click', function () {
          catFilter.vendor = catFilter.vendor === b.dataset.vendor ? '' : b.dataset.vendor;
          renderCatalog();
        });
      });
    }
    const rows = $('#catalogRows');
    if (!rows) return;
    if (!list.length) { rows.innerHTML = '<tr><td colspan="7" style="color:var(--dim);padding:18px">Nenhum componente com esses filtros.</td></tr>'; return; }
    rows.innerHTML = list.map(function (p) {
      const m = p.model || {};
      const pins = Object.keys(p.pins || {}).map(function (k) { return p.pins[k].length > 1 ? k + '(' + p.pins[k].length + 'x)' : k; }).join(' ');
      const catInfo = (CATALOG.cats || []).filter(function (c) { return c.id === p.cat; })[0];
      const extra = [p.pkg, p.w + '×' + p.h + ' mm'].filter(Boolean).join(' · ');
      return '<tr>' +
        '<td><span class="id">' + esc(p.id) + '</span><span class="nm">' + esc(p.name) + '</span></td>' +
        '<td>' + esc(p.vendor || 'Genérico') + '</td>' +
        '<td>' + esc(catInfo ? catInfo.name : p.cat) + '</td>' +
        '<td>' + esc(extra) + '</td>' +
        '<td><span class="pr">' + esc(protoLabel(p)) + '</span>' + (m.measures && m.measures.length ? '<div style="color:var(--dim);font-size:9.5px">mede ' + esc(m.measures.join('/')) + '</div>' : '') + '</td>' +
        '<td class="pins">' + esc(pins || '—') + '</td>' +
        '<td class="add"><button class="btn small ghost" data-cat-add="' + esc(p.id) + '" title="Adicionar ao circuito">+</button></td>' +
        '</tr>';
    }).join('');
    rows.querySelectorAll('[data-cat-add]').forEach(function (b) {
      b.addEventListener('click', function () {
        addPart(b.dataset.catAdd);
      });
    });
  }

  function openCatalog() {
    const dlg = $('#dlgCatalog');
    if (!dlg) return;
    const protoSel = $('#catalogProto');
    if (protoSel && protoSel.options.length <= 1) {
      const set = {};
      CATALOG.list().forEach(function (p) { const k = protoLabel(p).split('@')[0]; if (k !== '—') set[k] = 1; });
      Object.keys(set).sort().forEach(function (k) {
        const o = document.createElement('option'); o.value = k; o.textContent = k; protoSel.appendChild(o);
      });
    }
    const catSel = $('#catalogCat');
    if (catSel && catSel.options.length <= 1) {
      (CATALOG.cats || []).forEach(function (c) {
        const o = document.createElement('option'); o.value = c.id; o.textContent = c.name + ' (' + CATALOG.byCat(c.id).length + ')'; catSel.appendChild(o);
      });
    }
    renderCatalog();
    dlg.showModal();
  }

  function bindCatalog() {
    const btn = $('#btnCatalog');
    if (btn) btn.addEventListener('click', openCatalog);
    const search = $('#catalogSearch');
    if (search) search.addEventListener('input', renderCatalog);
    const proto = $('#catalogProto');
    if (proto) proto.addEventListener('change', renderCatalog);
    const cat = $('#catalogCat');
    if (cat) cat.addEventListener('change', renderCatalog);
  }

  function bindPaletteResize() {    const main = document.querySelector('main');
    const rz = $('#paletteResizer');
    if (!main || !rz) return;
    const setW = function (w, save) {
      w = clamp(Math.round(w), 180, 560);
      main.style.setProperty('--palette-w', w + 'px');
      if (save) localStorage.setItem('circuitolab.paletteW', String(w));
    };
    const saved = parseInt(localStorage.getItem('circuitolab.paletteW') || '', 10);
    if (saved >= 180 && saved <= 560) setW(saved, false);
    let drag = null;
    rz.addEventListener('pointerdown', function (ev) {
      const pal = document.querySelector('aside.palette');
      drag = { x: ev.clientX, w: pal ? pal.getBoundingClientRect().width : 238 };
      rz.setPointerCapture(ev.pointerId);
      rz.classList.add('dragging');
      document.body.classList.add('resizing-palette');
      ev.preventDefault();
    });
    rz.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      setW(drag.w + (ev.clientX - drag.x), true);
      fitCircuitIfNeeded(); renderCircuit();
    });
    const end = function () {
      if (!drag) return;
      drag = null;
      rz.classList.remove('dragging');
      document.body.classList.remove('resizing-palette');
      fitCircuit(); renderCircuit();
      if (S.tab === 'pcb') { fitPcb(); renderPcb(); }
    };
    rz.addEventListener('pointerup', end);
    rz.addEventListener('pointercancel', end);
    rz.addEventListener('dblclick', function () {
      main.style.setProperty('--palette-w', '238px');
      localStorage.removeItem('circuitolab.paletteW');
      fitCircuit(); renderCircuit();
    });
  }

  function filterPalette(q) {
    q = String(q || '').toLowerCase().trim();
    $$('.cat-group').forEach(function (g) {
      let any = false;
      g.querySelectorAll('.part-btn').forEach(function (b) {
        const hit = !q || b.textContent.toLowerCase().indexOf(q) >= 0 || b.dataset.type.toLowerCase().indexOf(q) >= 0;
        b.style.display = hit ? '' : 'none';
        if (hit) any = true;
      });
      g.style.display = any ? '' : 'none';
      if (q && any) g.querySelector('.cat-body').classList.remove('collapsed');
    });
  }

  // Nome de rede seguro para o DSL: sem espaços nem caracteres que quebrem
  // a linha "net NOME pino pino".
  function sanitizeNetName(v) {
    let s = String(v || '').trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_.+\-]/g, '');
    if (!s) s = 'VCC';
    return s.slice(0, 16);
  }

  // Cria um símbolo de GND ou uma etiqueta de rede no ponto clicado. O pino do
  // terminal entra na rede na hora: assim a etiqueta já existe para ser ligada
  // por fio e duas etiquetas com o mesmo nome ficam ligadas entre si.
  function placeTerminalAt(kind, x, y, name) {
    const typeId = kind === 'gnd_term' ? 'GND_TERM' : 'NET_LABEL';
    const part = CATALOG.get(typeId);
    if (!part) return;
    const ref = DSL.nextRef(S.project, typeId);
    const net = kind === 'gnd_term' ? 'GND' : sanitizeNetName(name || 'VCC');
    let src = S.source;
    if (src && !/\n$/.test(src)) src += '\n';
    src += 'place ' + ref + ' ' + typeId + ' at ' + x.toFixed(1) + ',' + y.toFixed(1) +
      ' rot 0 value ' + net + '\n';
    src = DSL.addNet(src, net, [ref + '.1']);
    applySource(src, { keepRuntimes: false, keepView: true, probes: S.probes });
    S.selected = ref;
    S.selectedNet = net;
    // inserção é de um só uso: o próximo clique no esquema já é para fiar,
    // arrastar ou selecionar, como o usuário espera
    clearTermTool();
    renderInspector(true);
    renderCircuit();
    toast(kind === 'gnd_term'
      ? 'GND criado como ' + ref + '. Ligue os pinos a ele com o modo fio.'
      : 'Etiqueta ' + ref + ' criada na rede ' + net + '. Edite o nome no inspetor; etiquetas com o mesmo nome ficam ligadas.', 'ok');
  }

  function setTermTool(kind) {
    S.termTool = S.termTool === kind ? null : kind;
    if (S.termTool) {
      S.pendingPin = null;
      if (S.wiring) setWiring(false);
    }
    const g = $('#btnGndTool'), l = $('#btnLabelTool');
    if (g) g.classList.toggle('on', S.termTool === 'gnd_term');
    if (l) l.classList.toggle('on', S.termTool === 'net_term');
    if (S.termTool === 'gnd_term') status('Ferramenta GND: clique no esquema para criar um símbolo de terra.', 'ok');
    else if (S.termTool === 'net_term') status('Ferramenta etiqueta: clique no esquema para criar uma etiqueta de rede.', 'ok');
    else status('Ferramenta de inserção desligada.', 'ok');
    renderCircuit();
  }
  function clearTermTool() {
    if (!S.termTool) return;
    S.termTool = null;
    const g = $('#btnGndTool'), l = $('#btnLabelTool');
    if (g) g.classList.remove('on');
    if (l) l.classList.remove('on');
  }

  function addPart(typeId) {
    const part = CATALOG.get(typeId);
    if (!part) return;
    const ref = DSL.nextRef(S.project, typeId);
    const rot = ((S.placeRot || 0) % 360 + 360) % 360;
    const rw = rot % 180 === 0 ? part.w : part.h;
    const rh = rot % 180 === 0 ? part.h : part.w;
    const pos = findFreeSpot(rw, rh);
    let src = S.source;
    if (src && !/\n$/.test(src)) src += '\n';
    src += 'place ' + ref + ' ' + typeId + ' at ' + pos.x.toFixed(1) + ',' + pos.y.toFixed(1) + ' rot ' + rot + (part.defaultValue ? ' value ' + part.defaultValue : '') + '\n';
    if (!S.nodes[ref]) S.nodes[ref] = undefined;
    applySource(src, { keepRuntimes: false, probes: S.probes });
    S.selected = ref;
    fitCircuit();
    renderInspector(true);
    toast('Adicionado ' + ref + ' (' + part.name + ') rot ' + rot + '°. Conecte os pinos no modo fio.', 'ok');
  }

  // rotação usada ao colocar novos componentes (0/90/180/270)
  function cyclePlaceRot(delta) {
    S.placeRot = (((S.placeRot || 0) + (delta || 90)) % 360 + 360) % 360;
    const txt = $('#placeRotTxt');
    if (txt) txt.textContent = S.placeRot + '°';
    const btn = $('#btnPlaceRot');
    if (btn) btn.classList.toggle('on', S.placeRot !== 0);
    status('Próximos componentes serão colocados a ' + S.placeRot + '°.', 'ok');
  }

  function findFreeSpot(w, h) {
    const bw = S.project ? S.project.w : 100, bh = S.project ? S.project.h : 70;
    const step = 2.5;
    for (let y = 6; y < bh - 4; y += step) {
      for (let x = 6; x < bw - 4; x += step) {
        let ok = x + w / 2 < bw - 1 && y + h / 2 < bh - 1;
        if (ok) {
          for (let i = 0; i < S.project.parts.length; i++) {
            const p = S.project.parts[i];
            const pw = p.rot % 180 === 0 ? p.part.w : p.part.h;
            const ph = p.rot % 180 === 0 ? p.part.h : p.part.w;
            if (Math.abs(x - p.x) < (w + pw) / 2 + 1.5 && Math.abs(y - p.y) < (h + ph) / 2 + 1.5) { ok = false; break; }
          }
        }
        if (ok) return { x: x, y: y };
      }
    }
    return { x: bw / 2, y: bh / 2 };
  }

  /* ------------------------------------------------------------------ */
  /* cabeçalho, abas, status                                             */
  /* ------------------------------------------------------------------ */
  function renderNodeSelect() {
    const sel = $('#nodeSel');
    const mcus = mcuParts();
    if (!mcus.length) {
      sel.innerHTML = '<option value="">(sem MCU)</option>';
      $('#codeEditor').value = '// Adicione um microcontrolador pela paleta.';
      $('#codeEditor').disabled = true;
      return;
    }
    $('#codeEditor').disabled = false;
    if (!S.editRef || !mcus.some(function (m) { return m.ref === S.editRef; })) S.editRef = mcus[0].ref;
    sel.innerHTML = mcus.map(function (m) {
      const prof = FW.profileFor(m);
      const tag = prof.lang === 'python' ? 'Python' : prof.id === 'pic' ? 'C/XC8' : prof.id === 'stm32' ? 'C/HAL' : 'C++';
      return '<option value="' + m.ref + '"' + (m.ref === S.editRef ? ' selected' : '') + '>' + m.ref + ' — ' + esc(m.part.name) + ' · ' + tag + '</option>';
    }).join('');
    loadEditor();
  }

  function loadEditor() {
    const ed = $('#codeEditor');
    if (!S.editRef) { updateLineNumbers(); return; }
    ed.value = S.nodes[S.editRef] || '';
    updateLineNumbers();
    setCompileStatus(S.editRef);
    const mcu = mcuParts().filter(function (m) { return m.ref === S.editRef; })[0];
    const hint = $('#fwHint');
    if (hint && mcu) {
      const prof = FW.profileFor(mcu);
      hint.textContent = prof.lang === 'python'
        ? (prof.id === 'rpi' ? 'Python do Raspberry Pi: gpiozero/RPi.GPIO disponíveis (script Linux, sem setup/loop).'
          : 'MicroPython: from machine import Pin/ADC/PWM; time.sleep() vira pausa cooperativa.')
        : prof.id === 'pic'
          ? 'C/XC8 (PIC): TRISxbits/PORTxbits viram pinMode/digitalWrite; main() roda no simulador.'
          : prof.id === 'stm32'
            ? 'STM32 HAL: HAL_GPIO_WritePin/ReadPin, HAL_Delay e GPIO_PIN_x são traduzidos para o esquema.'
            : 'C++ Arduino (' + prof.compiler + '): delay() vira pausa cooperativa; chamadas viram geradores.';
    }
  }

  function updateLineNumbers() {
    const ed = $('#codeEditor');
    const st = S.editRef && S.compile ? S.compile[S.editRef] : null;
    const errLine = st && !st.ok ? (st.line || 0) : 0;
    const n = ed.value.split('\n').length;
    let html = '';
    for (let i = 1; i <= n; i++) {
      html += (i === errLine ? '<span class="ln-err">' + i + ' ▶</span>' : String(i)) + (i < n ? '\n' : '');
    }
    const box = $('#lineNums');
    box.innerHTML = html;
    box.scrollTop = ed.scrollTop;
  }

  function setTab(name) {
    // No modo simplificado existe só a área do robô: qualquer outro destino
    // (atalho, exemplo ou código antigo) cai nela em vez de abrir PCB/circuito.
    if (document.body && document.body.dataset.mode === 'simplified') name = 'robot';
    if (name !== 'circuit' && S.webDock) setWebDock(false);
    S.tab = name;
    document.body.classList.toggle('robot-tab', name === 'robot');
    $$('.tabbtn').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === name); });
    $$('.panel').forEach(function (p) { p.classList.toggle('on', p.id === 'panel-' + name); });
    if (name === 'circuit') { fitCircuitIfNeeded(); renderCircuit(); }
    if (name === 'pcb') { fitPcbIfNeeded(); renderPcb(); }
    if (name === 'firmware') { loadEditor(); }
    if (name === 'robot' && window.ROBOT) { ROBOT.enter(); }
    if (name === 'network') refreshNetwork();
    if (name === 'web') renderWeb();
    if (name === 'data') { renderData(); }
    if (name === 'fab') renderFab();
    renderAllPanels();
  }

  function renderAllPanels() {
    if (S.tab === 'circuit') renderCircuit();
    if (S.tab === 'pcb') renderPcb();
    if (S.tab === 'network') refreshNetwork();
    if (S.tab === 'web') renderWeb();
    if (S.tab === 'data') renderData();
  }

  /* ------------------------------------------------------------------ */
  /* tema do editor de circuitos                                         */
  /* ------------------------------------------------------------------ */
  function setTheme(name, quiet) {
    const next = name === 'dark' ? 'dark' : 'light';
    S.theme = next;
    try { localStorage.setItem('circuitolab.theme', next); } catch (e) {}
    document.body.classList.toggle('theme-dark', next === 'dark');
    // mantém a pele da interface (landing/painéis) igual à do esquema
    if (global.Start && global.Start.applySkin) {
      try { global.Start.applySkin(next, true); } catch (e) { /* ignore */ }
    }
    const btn = $('#btnTheme');
    if (btn) {
      btn.classList.toggle('on', next === 'dark');
      // mantém o botão como ícone (não troca por texto): a barra flutuante
      // fica sempre com uma linha só e o estado é dado pelo desenho.
      btn.innerHTML = next === 'dark'
        ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg>'
        : '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg>';
      btn.title = 'Tema do esquema: ' + (next === 'dark' ? 'escuro' : 'claro') + ' — clique para alternar';
      btn.setAttribute('aria-label', 'Alternar tema do esquema (atual: ' + (next === 'dark' ? 'escuro' : 'claro') + ')');
    }
    if (S.project) renderCircuit();
    if (!quiet) status('Tema ' + (next === 'dark' ? 'escuro' : 'claro') + ' aplicado ao editor de circuitos.', 'ok');
  }

  function updateHeaderStatus() {
    const dot = $('#statusDot');
    if (!S.running) { dot.className = 'status-dot'; $('#btnRun').classList.add('go'); }
    else { dot.className = 'status-dot run'; $('#btnRun').classList.remove('go'); }
    const err = S.project && (S.project.errors.length + S.runtimes.filter(function (r) { return r.error; }).length);
    if (err) dot.className = 'status-dot err';
    const stat = $('#statusStats');
    const p = S.project;
    if (!p) { stat.textContent = '—'; return; }
    const drcTxt = S.drc ? (' · DRC ' + S.drc.errors.length + 'e/' + S.drc.warnings.length + 'w') : '';
    stat.textContent = p.parts.length + ' comp · ' + p.nets.length + ' redes · ' + (S.lastSolve ? S.lastSolve.toFixed(1) + ' ms' : '—') + drcTxt;
    $('#tabMeta').textContent = (S.running ? 'simulando' : 'pausado') + ' · ' + (S.runtimes.length ? Math.round((S.runtimes[0].virtualTime || 0)) + ' ms virtuais' : 'sem MCU');
  }

  function setRunning(on) {
    S.running = !!on;
    if (on) {
      S.runtimes.forEach(function (rt) { if (rt.error && S.compile[rt.ref]) recompileRuntime(rt.ref); });
      status('Simulação executando. Arraste componentes, edite o firmware ou abra a Rede.', 'ok');
    } else status('Simulação pausada.');
    updateHeaderStatus();
    renderCircuit();
  }

  /* ------------------------------------------------------------------ */
  /* desenho do circuito                                                 */
  /* ------------------------------------------------------------------ */
  function fitCircuit() {
    const cv = $('#circuitCanvas');
    if (!cv || !S.project) return;
    const w = cv.clientWidth || 600, h = cv.clientHeight || 400;
    // enquadra o conteúdo (símbolos + pinos), não a folha inteira: sobra
    // menos espaço vazio e o esquema aparece maior na tela
    let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
    try {
      const sh = getSchematic();
      if (sh && sh.specs.length) {
        x0 = Infinity; y0 = Infinity; x1 = -Infinity; y1 = -Infinity;
        sh.specs.forEach(function (s) {
          x0 = Math.min(x0, s.x - s.ext.w / 2); x1 = Math.max(x1, s.x + s.ext.w / 2);
          y0 = Math.min(y0, s.y - s.ext.h / 2); y1 = Math.max(y1, s.y + s.ext.h / 2);
        });
      }
    } catch (e) { x0 = y0 = 0; x1 = S.project.w; y1 = S.project.h; }
    if (!isFinite(x0) || x1 <= x0) { x0 = 0; y0 = 0; x1 = S.project.w; y1 = S.project.h; }
    const pad = 8;
    const bw = Math.max(20, x1 - x0 + pad * 2), bh = Math.max(15, y1 - y0 + pad * 2);
    // Reserva a área do osciloscópio: com o dock aberto o esquema é enquadrado
    // no espaço livre — escolhe a opção que deixa o desenho maior (empilhar
    // acima do dock ou usar a faixa à esquerda dele), nunca atrás dele.
    let aw = w, ah = h, ax = 0, ay = 0;
    const dock = $('#scopeDock');
    if (dock && !dock.hidden && S.tab === 'circuit') {
      const dw = dock.offsetWidth || 0, dh = dock.offsetHeight || 0;
      const stacked = { w: w, h: Math.max(210, h - dh - 58), x: 0, y: 0 };
      const side = { w: Math.max(260, w - dw - 18), h: h, x: 0, y: 0 };
      const sc = function (r) { return Math.min((r.w - 50) / bw, (r.h - 46) / bh); };
      const pick = (dw && w > dw + 320 && sc(side) > sc(stacked)) ? side : stacked;
      aw = pick.w; ah = pick.h; ax = pick.x; ay = pick.y;
    }
    S.cvView.scale = clamp(Math.min((aw - 50) / bw, (ah - 46) / bh), 0.4, 40);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    S.cvView.ox = ax + aw / 2 - cx * S.cvView.scale;
    S.cvView.oy = ay + ah / 2 - cy * S.cvView.scale;
  }
  function fitCircuitIfNeeded() { if (!S.cvView.scale || !isFinite(S.cvView.scale)) fitCircuit(); }
  function fitPcbIfNeeded() {
    if (S.pcbView.scale) return;
    const cv = $('#pcbCanvas');
    if (!cv || !S.project) return;
    const w = cv.clientWidth || 600, h = cv.clientHeight || 400;
    S.pcbView.scale = clamp(Math.min((w - 70) / S.project.w, (h - 70) / S.project.h), 0.5, 40);
    S.pcbView.ox = (w - S.project.w * S.pcbView.scale) / 2;
    S.pcbView.oy = (h - S.project.h * S.pcbView.scale) / 2;
  }
  function fitPcb() { S.pcbView.scale = 0; fitPcbIfNeeded(); renderPcb(); }

  /* ------------------------------------------------------------------ */
  /* esquema elétrico (estilo Proteus)                                    */
  /* ------------------------------------------------------------------ */
  // A aba Circuito é uma FOLHA DE ESQUEMA, não uma placa: papel claro,
  // símbolos normalizados, pinos com nome/número e fios ortogonais que não
  // se sobrepõem. As posições físicas do projeto continuam valendo para a PCB.
  const SCH_LIGHT = {
    paper: '#f4eeda', paper2: '#fbf7ea', grid: '#ddd2b8', gridMajor: '#cbbd9d',
    ink: '#7c1f1f', ink2: '#9a3434', text: '#392f23', soft: '#6b5b45',
    wire: '#0a7a3c', wire2: '#0d8f46', wireCasing: '#f4eeda', sel: '#0b62c4', pin: '#7c1f1f',
    gnd: '#0a7a3c', boxFill: '#fffdf5', boxHead: '#f3e6c6',
    frame: 'rgba(110, 84, 50, .55)', frameSoft: 'rgba(110, 84, 50, .28)',
    stampFill: 'rgba(255, 253, 245, .92)', detail: '#e8e2d2', connDetail: '#d8c391'
  };
  const SCH_DARK = {
    paper: '#0d1524', paper2: '#111c2e', grid: '#1b2a42', gridMajor: '#263b59',
    ink: '#e2e8f0', ink2: '#c3cede', text: '#e6edf7', soft: '#93a4bd',
    wire: '#34d399', wire2: '#10b981', wireCasing: '#0d1524', sel: '#60a5fa', pin: '#f87171',
    gnd: '#34d399', boxFill: '#16233a', boxHead: '#1e3050',
    frame: 'rgba(148, 178, 214, .55)', frameSoft: 'rgba(148, 178, 214, .25)',
    stampFill: 'rgba(14, 24, 40, .92)', detail: '#0b1526', connDetail: '#22324c'
  };
  const SCH = {};
  Object.keys(SCH_LIGHT).forEach(function (k) {
    Object.defineProperty(SCH, k, {
      enumerable: true,
      get: function () { return (S.theme === 'dark' ? SCH_DARK : SCH_LIGHT)[k]; }
    });
  });
  const SCH_G = 1.27;

  function snapSch(v) { return Math.round(v / SCH_G) * SCH_G; }
  function railNet(name) {
    return /^(GND|AGND|DGND|GNDA|GNDD|VCC|VDD|3V3|3\.3V|5V|12V|24V|VBUS|VSYS|V\+|V-)$/i.test(String(name || ''));
  }
  // Só o terra pode virar símbolo (reduz fios na tela). VCC/3V3/5V/VIN etc.
  // continuam como fio de verdade ligando pino a pino.
  function gndNet(name) {
    return /^(GND|AGND|DGND|GNDA|GNDD|VSS|0V|GROUND)$/i.test(String(name || ''));
  }
  // Símbolo de barramento SÓ para pinos que já pertencem de verdade a uma rede
  // de terra (definida por clique ou pela DSL). Pino solto não ganha
  // bandeira: antes o rótulo VCC/GND fazia o componente parecer conectado.
  function pinRailName(p) {
    if (!p) return null;
    return p.net && gndNet(p.net) ? p.net : null;
  }
  // Terra para efeito de nomenclatura manual: ao clicar num GND/VSS e num
  // pino de sinal, a rede criada vira GND e usa o símbolo de terra.
  function pinGroundRail(p) {
    if (!p) return null;
    const lbl = String(p.label || '');
    if (/^(GND|AGND|DGND|GNDA|GNDD|VSS|0V|GROUND)$/i.test(lbl)) return 'GND';
    const inst = p.ref && partById(p.ref);
    const model = inst && inst.part && inst.part.model;
    if (model && /^(vsrc|psu|charger|solar)$/.test(model.kind || '') && lbl === '-') return 'GND';
    return null;
  }
  function pinPowerRail(p) {
    if (!p) return null;
    const lbl = String(p.label || '');
    if (/^(VCC|VDD|3V3|3\.3V|5V|12V|24V|VBUS|VSYS|VIN|VBAT\d*|V\+|V-)$/i.test(lbl)) return lbl;
    const inst = p.ref && partById(p.ref);
    const model = inst && inst.part && inst.part.model;
    if (model && /^(vsrc|psu|charger|solar)$/.test(model.kind || '') && lbl === '+') return '+';
    return null;
  }
  function schFontSize(n) { return n > 20 ? 1.15 : n > 12 ? 1.35 : 1.6; }
  function schPitch(n) { return n > 22 ? 1.27 : 2.54; }
  function schLabelOf(p) { return String(p.label || p.n || ''); }
  function schRefText(inst) {
    let v = inst.value;
    if (v === undefined || v === null || v === '') v = inst.part.defaultValue || '';
    const r = inst.ref + (v ? '  ' + String(v) : '');
    return r.length > 26 ? r.slice(0, 25) + '…' : r;
  }

  // Constrói a geometria do símbolo: corpo, pinos e lados. Tudo em mm e
  // alinhado à grade de 1,27 mm para o roteador não precisar de rampas.
  function schSpec(inst) {
    const part = inst.part || {}, model = part.model || {};
    const phys = part.pads || [];
    // O esquema mostra pinos lógicos (GND, VBUS, IO21...), não cada pad
    // físico repetido — é assim que o Proteus desenha conectores e módulos.
    const byId = {};
    phys.forEach(function (p) { byId[String(p.n)] = p; });
    // Um mesmo pad pode ter mais de um nome no mapa `pins` (ex.: o MCP3008
    // declara o pad 16 como VDD e também como VCC, e os pads 9/14 como DGND/
    // AGND e GND). Sem isso o símbolo desenhava dois pinos empilhados no mesmo
    // ponto — o clique escolhia um deles e o outro nome ficava "sem rede".
    // Aqui cada pad vira UM pino; o último nome declarado é o que aparece
    // (o alias explícito VCC/GND ganha do nome do pad).
    const logical = [];
    const logIdx = {};
    Object.keys(part.pins || {}).forEach(function (name) {
      const ids = part.pins[name] || [];
      const id = ids.length ? String(ids[0]) : name;
      const pp = byId[id] || phys[0] || { n: id, label: name, x: 0, y: 0 };
      if (logIdx[id] !== undefined) { logical[logIdx[id]].label = name; return; }
      logIdx[id] = logical.length;
      logical.push({ n: id, label: name, x: pp.x, y: pp.y });
    });
    const pads = logical.length ? logical : phys;
    const kind = model.kind, cat = part.cat, n = pads.length;
    if (kind === 'gnd_term' || kind === 'net_term') {
      const gnd = kind === 'gnd_term';
      const label = gnd ? 'GND' : String(inst.value || 'REDE');
      return {
        cls: 'term', w: gnd ? 6 : 9, h: 4, pitch: 0,
        pins: [{ n: '1', label: label, side: gnd ? 'T' : 'L', x: gnd ? 0 : -6, y: gnd ? -3.6 : 0 }],
        groups: { L: [], R: [], T: [], B: [] }
      };
    }
    let cls = 'ic';
    if (cat === 'display' || kind === 'display') cls = 'display';
    else if (kind === 'mcu') cls = 'mcu';
    else if (/USB|CONN|JACK|TERMINAL|HEADER|BORNE|PLUG|BARREL/i.test(inst.type) && n > 2) cls = 'conn';
    else if (kind === 'bridge') cls = 'bridge';
    else if (kind === 'transformer') cls = 'transformer';
    else if (kind === 'ac_motor') cls = 'motor3';
    else if (kind === 'motor' || kind === 'fan' || kind === 'servo') cls = 'motor2';
    else if (kind === 'relay' || kind === 'ssr') cls = 'relay';
    else if (kind === 'pot') cls = 'pot';
    else if (kind === 'npn' || kind === 'pnp' || kind === 'nmos' || kind === 'pmos' || kind === 'igbt') cls = 'trans';
    else if (kind === 'ldo') cls = 'reg';
    else if (n === 2) {
      if (kind === 'capacitor') cls = 'cap';
      else if (kind === 'resistor' || kind === 'ntc' || kind === 'mov' || kind === 'ldr') cls = 'res';
      else if (kind === 'inductor') cls = 'ind';
      else if (kind === 'fuse') cls = 'fuse';
      else if (kind === 'diode' || kind === 'zener' || kind === 'led' || kind === 'rgb_led' || kind === 'ws2812') cls = 'diode';
      else if (kind === 'ac_source' || kind === 'vsrc' || kind === 'solar' || kind === 'charger') cls = 'source';
      else if (kind === 'button' || kind === 'switch') cls = 'switch';
      else if (kind === 'speaker' || kind === 'buzzer') cls = 'speaker';
      else cls = 'passive2';
    } else if (n === 3 && kind === 'connector') cls = 'conn3';
    else if (cat === 'connector') cls = 'conn';
    else if (n <= 1) cls = 'ic';

    const spec = { cls: cls, w: 18, h: 14, pitch: 2.54, pins: [], groups: { L: [], R: [], T: [], B: [] } };
    const put = function (p, side, x, y) {
      spec.groups[side].push(p);
      spec.pins.push({ n: p.n, label: schLabelOf(p), side: side, x: x, y: y });
    };
    // Alguns modelos (servo, chave deslizante, motor de 3 fios, USB-C) têm
    // mais de dois pinos. Antes as classes "source/switch/motor2" mostravam
    // só dois e o GND ficava invisível/inclicável. Aqui todos aparecem.
    const putColumn = function () {
      spec.pitch = 2.54;
      spec.h = Math.max(10, (n - 1) * spec.pitch + 8);
      const y0 = -(n - 1) * spec.pitch / 2;
      pads.forEach(function (p, i) { put(p, 'L', -(spec.w / 2 + 2.54), snapSch(y0 + i * spec.pitch)); });
    };

    if (cls === 'display' || cls === 'conn') {
      const isLcd = /LCD|1602|2004/.test(inst.type);
      spec.w = cls === 'display' ? (isLcd ? 38 : 30) : 16;
      const pitch = n > 8 ? 1.27 : 2.54;
      spec.pitch = pitch;
      spec.h = Math.max(cls === 'display' ? (isLcd ? 20 : 17) : 10, (Math.max(1, n) - 1) * pitch + 9);
      const y0 = -(n - 1) * pitch / 2;
      // display: pinos na borda esquerda, virados para o microcontrolador
      pads.forEach(function (p, i) {
        if (cls === 'display') put(p, 'L', -(spec.w / 2 + 2.54), snapSch(y0 + i * pitch));
        else put(p, 'R', spec.w / 2 + 2.54, snapSch(y0 + i * pitch));
      });
      return spec;
    }

    if (cls === 'source') {
      spec.w = 10; spec.h = 10; spec.pitch = 0;
      if (pads.length > 2) putColumn();
      else pads.slice(0, 2).forEach(function (p, i) { put(p, i ? 'R' : 'L', (i ? 1 : -1) * (spec.w / 2 + 2.54), 0); });
      return spec;
    }
    if (cls === 'speaker') {
      spec.w = 9; spec.h = 9;
      if (pads.length > 2) putColumn();
      else pads.slice(0, 2).forEach(function (p, i) { put(p, i ? 'R' : 'L', (i ? 1 : -1) * (spec.w / 2 + 2.54), 0); });
      return spec;
    }
    if (cls === 'switch') {
      spec.w = 7; spec.h = 5;
      if (pads.length > 2) putColumn();
      else pads.slice(0, 2).forEach(function (p, i) { put(p, i ? 'R' : 'L', (i ? 1 : -1) * (spec.w / 2 + 2.54), 0); });
      return spec;
    }
    if (cls === 'transformer') {
      spec.w = 14; spec.h = 12;
      const left = pads.filter(function (p) { return p.x <= 0; });
      const right = pads.filter(function (p) { return p.x > 0; });
      [left, right].forEach(function (arr, gi) {
        arr.forEach(function (p, i) {
          put(p, gi ? 'R' : 'L', (gi ? 1 : -1) * (spec.w / 2 + 2.54), snapSch((i - (arr.length - 1) / 2) * 2.54));
        });
      });
      return spec;
    }
    if (cls === 'motor2') {
      spec.w = 12; spec.h = 12;
      if (pads.length > 2) putColumn();
      else pads.slice(0, 2).forEach(function (p, i) { put(p, i ? 'R' : 'L', (i ? 1 : -1) * (spec.w / 2 + 2.54), 0); });
      return spec;
    }
    if (cls === 'motor3') {
      spec.w = 15; spec.h = 15;
      const order = { U: -3.81, V: 0, W: 3.81, PE: 0 };
      pads.forEach(function (p) {
        const lab = schLabelOf(p).toUpperCase();
        if (lab === 'PE') put(p, 'B', 0, spec.h / 2 + 2.54);
        else put(p, 'L', -(spec.w / 2 + 2.54), order[lab] === undefined ? 0 : order[lab]);
      });
      return spec;
    }
    if (cls === 'trans') {
      spec.w = 8; spec.h = 10;
      const by = {};
      pads.forEach(function (p) { by[schLabelOf(p).toUpperCase()] = p; });
      const gate = by.G || by.B || by.IN || pads[0];
      const d = by.D || by.C || by.OUT || pads[1];
      const s = by.S || by.E || by.GND || pads[2];
      put(gate, 'L', -(spec.w / 2 + 2.54), 0);
      put(d, 'R', spec.w / 2 + 2.54, -3.81);
      put(s, 'R', spec.w / 2 + 2.54, 3.81);
      return spec;
    }
    if (cls === 'pot') {
      spec.w = 8; spec.h = 8;
      const by = {};
      pads.forEach(function (p) { by[schLabelOf(p).toUpperCase()] = p; });
      const a = by.A || pads[0], b = by.B || pads[1], w = by.W || pads[2];
      put(a, 'L', -(spec.w / 2 + 2.54), 0);
      put(b, 'R', spec.w / 2 + 2.54, 0);
      put(w, 'B', 0, spec.h / 2 + 2.54);
      return spec;
    }
    if (cls === 'bridge') {
      spec.w = 10; spec.h = 10;
      const by = {};
      pads.forEach(function (p) { by[schLabelOf(p).toUpperCase()] = p; });
      const ac1 = by.AC1 || pads[0], ac2 = by.AC2 || pads[1], vp = by.VP || by['+'] || pads[2], vn = by.VN || by['-'] || pads[3];
      put(ac1, 'L', -(spec.w / 2 + 2.54), -3.81);
      put(ac2, 'L', -(spec.w / 2 + 2.54), 3.81);
      put(vp, 'R', spec.w / 2 + 2.54, -3.81);
      put(vn, 'R', spec.w / 2 + 2.54, 3.81);
      return spec;
    }
    if (cls === 'relay') {
      spec.w = 17; spec.h = 13;
      pads.forEach(function (p, i) {
        const side = p.x < 0 ? 'L' : 'R';
        put(p, side, (side === 'L' ? -1 : 1) * (spec.w / 2 + 2.54), snapSch((i - (pads.length - 1) / 2) * 3.81));
      });
      return spec;
    }
    if (cls === 'passive2' || cls === 'res' || cls === 'cap' || cls === 'ind' ||
        cls === 'fuse' || cls === 'diode') {
      spec.w = 6.35; spec.h = 4.5;
      let a = pads[0], b = pads[1] || pads[0];
      const la = schLabelOf(a).toUpperCase(), lb = schLabelOf(b).toUpperCase();
      if (/^(A|\+)$/.test(lb) || /^(K|-)$/.test(la)) { const t = a; a = b; b = t; }
      if (a !== b) {
        put(a, 'L', -(spec.w / 2 + 2.54), 0);
        put(b, 'R', spec.w / 2 + 2.54, 0);
      } else {
        put(a, 'L', -(spec.w / 2 + 2.54), 0);
      }
      return spec;
    }

    // blocos genéricos: CI, módulos, MCU, VFD monolítico
    const xs = pads.map(function (p) { return p.x || 0; });
    const ys = pads.map(function (p) { return p.y || 0; });
    const minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs);
    const minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
    const xSpread = maxX - minX, ySpread = maxY - minY;
    const ux = new Set(xs.map(function (v) { return Math.round(v * 10); })).size;
    const uy = new Set(ys.map(function (v) { return Math.round(v * 10); })).size;
    let layout = 'LR';
    if (uy <= 2 && ux > 2) layout = 'TB';
    else if (ux <= 2 && uy > 2) layout = 'LR';
    else if (xSpread > ySpread * 0.6) layout = 'LR';
    else if (ySpread > 0) layout = 'TB';
    if (n <= 3) layout = 'LR';

    const groups = { L: [], R: [], T: [], B: [] };
    pads.forEach(function (p, i) {
      let side;
      if (layout === 'TB') side = p.y <= (minY + maxY) / 2 ? 'T' : 'B';
      else side = p.x <= (minX + maxX) / 2 ? 'L' : 'R';
      if (n === 1) side = 'L';
      groups[side].push(p);
    });
    ['L', 'R'].forEach(function (s) {
      groups[s].sort(function (a, b) { return (a.y || 0) - (b.y || 0); });
    });
    ['T', 'B'].forEach(function (s) {
      groups[s].sort(function (a, b) { return (a.x || 0) - (b.x || 0); });
    });
    const nV = Math.max(groups.L.length, groups.R.length);
    const nH = Math.max(groups.T.length, groups.B.length);
    const pitch = schPitch(Math.max(nV, nH));
    spec.pitch = pitch;
    let maxLenL = 3, maxLenR = 3, maxLenT = 3;
    groups.L.forEach(function (p) { maxLenL = Math.max(maxLenL, schLabelOf(p).length); });
    groups.R.forEach(function (p) { maxLenR = Math.max(maxLenR, schLabelOf(p).length); });
    groups.T.forEach(function (p) { maxLenT = Math.max(maxLenT, schLabelOf(p).length); });
    groups.B.forEach(function (p) { maxLenT = Math.max(maxLenT, schLabelOf(p).length); });

    if (layout === 'LR') {
      spec.h = Math.max(11.43, (Math.max(1, nV) - 1) * pitch + 6.35);
      spec.w = Math.max(cls === 'mcu' ? 33.02 : 22.86, Math.ceil(((maxLenL + maxLenR) * 1.05 + 14) / 2.54) * 2.54);
    } else {
      spec.w = Math.max(24.13, (Math.max(1, nH) - 1) * pitch + 10.16);
      spec.h = Math.max(11.43, Math.min(28, maxLenT * 1.6 + 10.16));
    }
    spec.w = Math.min(spec.w, 72);
    spec.h = Math.min(spec.h, 74);
    spec.layout = layout;

    const placeRow = function (arr, side) {
      const span = (arr.length - 1) * pitch;
      arr.forEach(function (p, i) {
        const off = snapSch((i - (arr.length - 1) / 2) * pitch);
        if (side === 'L') put(p, 'L', -(spec.w / 2 + 2.54), off);
        else if (side === 'R') put(p, 'R', spec.w / 2 + 2.54, off);
        else if (side === 'T') put(p, 'T', off, -(spec.h / 2 + 2.54));
        else put(p, 'B', off, spec.h / 2 + 2.54);
      });
    };
    placeRow(groups.L, 'L');
    placeRow(groups.R, 'R');
    placeRow(groups.T, 'T');
    placeRow(groups.B, 'B');
    return spec;
  }

  function rectsOverlap(a, b, m) {
    m = m || 0;
    return a.x - a.w / 2 < b.x + b.w / 2 + m && a.x + a.w / 2 > b.x - b.w / 2 - m &&
      a.y - a.h / 2 < b.y + b.h / 2 + m && a.y + a.h / 2 > b.y - b.h / 2 - m;
  }
  function schExtent(spec) {
    let w = spec.w, h = spec.h;
    if (spec.groups.L.length || spec.groups.R.length) w += 5.08;
    if (spec.groups.T.length || spec.groups.B.length) h += 5.08;
    return { w: w + 1.6, h: h + 1.6 };
  }

  // A folha do esquema é maior que a placa: o desenho elétrico precisa de
  // espaço para os símbolos e para os fios, como numa folha A4 do Proteus.
  function schSheetInfo() {
    const p = S.project;
    if (!p) return { w: 210, h: 148, k: 1, ox: 0, oy: 0 };
    const k = clamp(Math.min(2.4, 180 / Math.max(1, p.w), 128 / Math.max(1, p.h)), 1, 2.4);
    const w = Math.max(210, Math.ceil((p.w * k + 52) / 12.7) * 12.7);
    const h = Math.max(148, Math.ceil((p.h * k + 52) / 12.7) * 12.7);
    return { w: w, h: h, k: k, ox: (w - p.w * k) / 2, oy: (h - p.h * k) / 2 };
  }

  function buildSchematic(sig) {
    const p = S.project, lay = S.layout;
    const sheet = schSheetInfo();
    const netByPad = {};
    Object.keys((lay && lay.byNet) || {}).forEach(function (net) {
      lay.byNet[net].forEach(function (q) { netByPad[q.ref + '.' + q.n] = net; });
    });
    // Terminais (GND / etiqueta) não têm pad na PCB, então não aparecem no
    // layout. Mesmo assim o pino do esquema precisa mostrar a rede dele —
    // senão o clique no terminal não sabe a que rede está ligado.
    (p.nets || []).forEach(function (net) {
      net.pins.forEach(function (np) {
        const inst = np.ref && partById(np.ref);
        if (inst && inst.part && inst.part.schematicOnly) {
          const pad = (np.pads && np.pads[0]) || np.logical;
          netByPad[np.ref + '.' + pad] = net.name;
        }
      });
    });
    const specs = p.parts.map(function (inst) {
      const sp = schSpec(inst);
      sp.inst = inst;
      sp.ref = inst.ref;
      sp.ext = schExtent(sp);
      // gira os pinos (e os lados) junto com o corpo: antes só o desenho
      // girava e o terminal continuava no lugar, então "não girava".
      const rot = (((inst.rot || 0) % 360) + 360) % 360;
      if (rot) {
        const rad = rot * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
        const turn = { L: 'T', T: 'R', R: 'B', B: 'L' };
        sp.pins.forEach(function (lp) {
          const nx = lp.x * c - lp.y * s;
          const ny = lp.x * s + lp.y * c;
          lp.x = nx; lp.y = ny;
          for (let k = 0; k < rot / 90; k++) lp.side = turn[lp.side] || lp.side;
        });
        if (rot % 180 !== 0) { const t = sp.ext.w; sp.ext.w = sp.ext.h; sp.ext.h = t; }
      }
      sp.x = snapSch(sheet.ox + inst.x * sheet.k);
      sp.y = snapSch(sheet.oy + inst.y * sheet.k);
      return sp;
    });
    // afasta símbolos que encostariam, sem mexer na posição real usada pela PCB
    const margin = 5.08;
    for (let it = 0; it < 60; it++) {
      let moved = false;
      for (let i = 0; i < specs.length; i++) {
        for (let j = i + 1; j < specs.length; j++) {
          const a = specs[i], b = specs[j];
          const ar = { x: a.x, y: a.y, w: a.ext.w, h: a.ext.h };
          const br = { x: b.x, y: b.y, w: b.ext.w, h: b.ext.h };
          if (!rectsOverlap(ar, br, margin)) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          const ox = (ar.w + br.w) / 2 + margin - Math.abs(dx);
          const oy = (ar.h + br.h) / 2 + margin - Math.abs(dy);
          let sx = dx === 0 ? (j % 2 ? 1 : -1) : Math.sign(dx);
          let sy = dy === 0 ? (i % 2 ? 1 : -1) : Math.sign(dy);
          if (ox / 2 < oy / 2) {
            a.x -= sx * ox / 2; b.x += sx * ox / 2;
          } else {
            a.y -= sy * oy / 2; b.y += sy * oy / 2;
          }
          moved = true;
        }
      }
      specs.forEach(function (s) { s.x = snapSch(s.x); s.y = snapSch(s.y); });
      if (!moved) break;
    }
    // a folha cresce para caber o esquema afastado; nada é espremido na borda
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    specs.forEach(function (s) {
      minX = Math.min(minX, s.x - s.ext.w / 2); maxX = Math.max(maxX, s.x + s.ext.w / 2);
      minY = Math.min(minY, s.y - s.ext.h / 2); maxY = Math.max(maxY, s.y + s.ext.h / 2);
    });
    const brim = 8;
    const dx = minX < brim ? brim - minX : 0;
    const dy = minY < brim ? brim - minY : 0;
    specs.forEach(function (s) { s.x = snapSch(s.x + dx); s.y = snapSch(s.y + dy); });
    sheet.w = Math.max(sheet.w, Math.ceil((maxX + dx + brim) / 12.7) * 12.7);
    sheet.h = Math.max(sheet.h, Math.ceil((maxY + dy + brim) / 12.7) * 12.7);

    const pins = [], bodies = [], byRef = {};
    specs.forEach(function (s) {
      s.pins.forEach(function (lp) {
        const pin = {
          ref: s.ref, n: lp.n, label: lp.label,
          x: s.x + lp.x, y: s.y + lp.y,
          side: lp.side, net: netByPad[s.ref + '.' + lp.n] || null,
          w: 1.1, h: 1.1, r: 0.55, shape: 'circle', drill: 0, rot: 0,
          sym: s, px: s.x + lp.x, py: s.y + lp.y
        };
        pin.key = pin.ref + '.' + pin.n;
        s.pinsByKey = s.pinsByKey || {};
        s.pinsByKey[pin.n] = pin;
        pins.push(pin);
      });
      s.pinList = pins.filter(function (q) { return q.ref === s.ref; });
      byRef[s.ref] = s;
      bodies.push({ ref: s.ref, x: s.x, y: s.y, w: s.w, h: s.h, sym: s });
    });

    // índices auxiliares: pinos por rede e por célula do roteador
    const byNet = {};
    pins.forEach(function (pin) {
      if (!pin.net) return;
      (byNet[pin.net] = byNet[pin.net] || []).push(pin);
    });
    return { sig: sig, byRef: byRef, specs: specs, pins: pins, bodies: bodies, byNet: byNet, sheet: sheet, k: sheet.k };
  }

  function getSchematic() {
    const sig = wireSignature();
    if (!S.sch || S.sch.sig !== sig) S.sch = buildSchematic(sig);
    return S.sch;
  }

  function renderCircuit() {
    const cv = $('#circuitCanvas');
    if (!cv || !cv.clientWidth) return;
    const g = sizeCanvas(cv), ctx = g.ctx;
    ctx.fillStyle = SCH.paper;
    ctx.fillRect(0, 0, g.w, g.h);
    if (!S.project) return;
    fitCircuitIfNeeded();
    const v = S.cvView;
    if (v.scale > 0) {
      S.cvVisible = {
        x0: -v.ox / v.scale, y0: -v.oy / v.scale,
        x1: (g.w - v.ox) / v.scale, y1: (g.h - v.oy) / v.scale
      };
    }
    ctx.save(); ctx.translate(v.ox, v.oy); ctx.scale(v.scale, v.scale);
    drawSchematicSheet(ctx);
    drawSchematicWires(ctx);
    drawSchematicParts(ctx);
    drawPendingWire(ctx);
    ctx.restore();
    drawCanvasOverlay(ctx, g.w, g.h, 'circuit');
    const sh = S.sch || { pins: [] };
    const gndCount = (S.layout && S.layout.byNet && S.layout.byNet.GND) ? S.layout.byNet.GND.length : 0;
    $('#circuitInfo').textContent = S.project.parts.length + ' comp · ' + S.project.nets.length + ' redes · GND ' +
      gndCount + ' pinos · ' + sh.pins.length + ' pinos no esquema · ' + S.cvView.scale.toFixed(1) + ' px/mm' + (S.wiring ? ' · modo fio' : '');
    renderPartControl();
  }

  function drawSchematicSheet(ctx) {
    const p = S.project;
    const sheet = (S.sch && S.sch.sheet) || schSheetInfo();
    const w = sheet.w, h = sheet.h;
    const grd = ctx.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, SCH.paper2); grd.addColorStop(1, SCH.paper);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
    if (S.showGrid) {
      ctx.save();
      ctx.lineWidth = 0.05; ctx.strokeStyle = SCH.grid;
      for (let x = SCH_G; x < w; x += SCH_G) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let y = SCH_G; y < h; y += SCH_G) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      ctx.lineWidth = 0.09; ctx.strokeStyle = SCH.gridMajor;
      for (let x = 12.7; x < w; x += 12.7) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
      }
      for (let y = 12.7; y < h; y += 12.7) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      ctx.restore();
    }
    // moldura com colunas/linhas, como uma folha de esquema
    ctx.save();
    ctx.strokeStyle = SCH.frame; ctx.lineWidth = 0.16;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.strokeStyle = SCH.frameSoft; ctx.lineWidth = 0.08;
    const cols = Math.max(2, Math.floor((w - 4) / 25));
    const rows = Math.max(2, Math.floor((h - 4) / 25));
    ctx.font = '1.25px ui-monospace, monospace';
    ctx.fillStyle = SCH.soft;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < cols; i++) {
      const x = 2 + (w - 4) * (i + 0.5) / cols;
      if (i) { ctx.beginPath(); ctx.moveTo(x - (w - 4) / cols / 2, 2); ctx.lineTo(x - (w - 4) / cols / 2, 4); ctx.stroke(); }
      ctx.fillText(String(i + 1), x, 3.05);
      ctx.fillText(String(i + 1), x, h - 3.05);
    }
    for (let i = 0; i < rows; i++) {
      const y = 2 + (h - 4) * (i + 0.5) / rows;
      if (i) { ctx.beginPath(); ctx.moveTo(2, y - (h - 4) / rows / 2); ctx.lineTo(4, y - (h - 4) / rows / 2); ctx.stroke(); }
      ctx.fillText(String.fromCharCode(65 + (i % 26)), 3.05, y);
      ctx.fillText(String.fromCharCode(65 + (i % 26)), w - 3.05, y);
    }
    ctx.restore();
    // carimbo
    const bw = Math.min(w * 0.34, 62), bh = 10.5;
    const bx = w - bw - 4, by = h - bh - 4;
    ctx.save();
    ctx.fillStyle = SCH.stampFill;
    ctx.fillRect(bx, by, bw, bh);
    ctx.strokeStyle = SCH.frame; ctx.lineWidth = 0.14;
    ctx.strokeRect(bx, by, bw, bh);
    ctx.beginPath(); ctx.moveTo(bx, by + 4); ctx.lineTo(bx + bw, by + 4); ctx.stroke();
    ctx.fillStyle = SCH.text;
    ctx.font = 'bold 1.45px ui-monospace, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('CircuitoLab · esquema elétrico', bx + 1.4, by + 2.1);
    ctx.font = '1.1px ui-monospace, monospace';
    ctx.fillStyle = SCH.soft;
    ctx.fillText((p.name || 'Projeto') + '   placa ' + p.w + '×' + p.h + ' mm', bx + 1.4, by + 6);
    ctx.fillText(p.parts.length + ' componentes · ' + p.nets.length + ' redes', bx + 1.4, by + 8.4);
    ctx.textAlign = 'right';
    ctx.fillText('folha 1/1', bx + bw - 1.4, by + 2.1);
    ctx.restore();
  }

  /* ---- símbolos ------------------------------------------------------ */
  function schTxt(ctx, txt, x, y, size, color, align, weight) {
    ctx.font = (weight || '') + ' ' + size + 'px ui-monospace, monospace';
    ctx.fillStyle = color || SCH.text;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, x, y);
  }

  function drawSchematicParts(ctx) {
    const sh = getSchematic();
    const order = sh.specs.slice().sort(function (a, b) { return a.y - b.y; });
    order.forEach(function (s) { drawSchSymbol(ctx, s); });
    order.forEach(function (s) { drawSchPins(ctx, s); });
  }

  function drawSchSymbol(ctx, s) {
    const inst = s.inst, tel = (S.result && S.result.tel && S.result.tel[inst.ref]) || {};
    const w = s.w, h = s.h, cls = s.cls;
    const fault = S.faultByRef && S.faultByRef[inst.ref];
    ctx.save();
    ctx.translate(s.x, s.y);
    if (fault) {
      const rad = Math.max(w, h) * 0.95 + 1.2;
      const glow = ctx.createRadialGradient(0, 0, 0.6, 0, 0, rad);
      glow.addColorStop(0, 'rgba(255,96,16,.34)');
      glow.addColorStop(0.55, 'rgba(255,72,8,.13)');
      glow.addColorStop(1, 'rgba(255,72,8,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(0, 0, rad, 0, Math.PI * 2); ctx.fill();
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const ink = SCH.ink, lw = 0.26;
    ctx.strokeStyle = ink; ctx.fillStyle = SCH.boxFill; ctx.lineWidth = lw;

    const box = function (fill) {
      rr(ctx, -w / 2, -h / 2, w, h, 0.7);
      ctx.fillStyle = fill || SCH.boxFill; ctx.fill();
      ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke();
    };

    if (cls === 'term') {
      const model = inst.part.model || {};
      if (model.kind === 'gnd_term') {
        // terra manual: pino em cima, símbolo de terra abaixo
        ctx.strokeStyle = SCH.gnd; ctx.lineWidth = 0.24; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, -3.6); ctx.lineTo(0, -1.1); ctx.stroke();
        [[1.2, 0], [0.82, 0.42], [0.44, 0.84]].forEach(function (b) {
          ctx.beginPath(); ctx.moveTo(-b[0], -1.1 + b[1]); ctx.lineTo(b[0], -1.1 + b[1]); ctx.stroke();
        });
        if (S.showLabels) schTxt(ctx, 'GND', 1.6, -0.9, 1.15, SCH.gnd, 'left', 'bold');
      } else {
        // etiqueta de rede: pino à esquerda, nome na "tag"
        const name = String(inst.value || 'REDE');
        ctx.strokeStyle = SCH.wire; ctx.lineWidth = 0.22;
        ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(-4.4, 0); ctx.stroke();
        ctx.fillStyle = SCH.stampFill; ctx.strokeStyle = SCH.wire; ctx.lineWidth = 0.16;
        rr(ctx, -4.4, -1.6, w - 1.2, 3.2, 0.5); ctx.fill(); ctx.stroke();
        schTxt(ctx, name, -3.8, 0, 1.2, SCH.wire, 'left', 'bold');
      }
      if (fault) drawSchFaultBadge(ctx, s, fault, w, h);
      if (S.selected === inst.ref) {
        ctx.strokeStyle = SCH.sel; ctx.lineWidth = 0.2; ctx.setLineDash([1.3, 0.9]);
        rr(ctx, -w / 2 - 1.6, -h / 2 - 1.6, w + 3.2, h + 3.2, 1); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      return;
    }

    if (cls === 'ic' || cls === 'mcu' || cls === 'display' || cls === 'conn' || cls === 'relay') {
      box(SCH.boxFill);
      ctx.fillStyle = SCH.boxHead;
      const headH = Math.min(4.6, h * 0.24);
      rr(ctx, -w / 2, -h / 2, w, headH, 0.7); ctx.fill();
      ctx.strokeStyle = SCH.frameSoft; ctx.beginPath();
      ctx.moveTo(-w / 2, -h / 2 + headH); ctx.lineTo(w / 2, -h / 2 + headH); ctx.stroke();
      schTxt(ctx, inst.ref, -w / 2 + 1.2, -h / 2 + headH / 2, Math.min(1.9, headH * 0.62), SCH.ink, 'left', 'bold');
      let val = inst.value || inst.part.defaultValue || '';
      if (val) schTxt(ctx, String(val).slice(0, 12), w / 2 - 1.2, -h / 2 + headH / 2, 1.2, SCH.soft, 'right');

      if (cls === 'mcu') {
        rr(ctx, -w / 2 + 3, -h / 2 + headH + 2, w - 6, Math.min(h * 0.3, 12), 0.4);
        ctx.fillStyle = SCH.detail; ctx.fill();
        ctx.strokeStyle = SCH.frameSoft; ctx.lineWidth = 0.12; ctx.stroke();
        schTxt(ctx, (inst.part.model.family || 'MCU'), 0, -h / 2 + headH + 2 + Math.min(h * 0.3, 12) / 2, 1.3, SCH.soft, 'center', 'bold');
        ctx.beginPath(); ctx.arc(w / 2 - 3.2, h / 2 - 2.4, 0.55, 0, Math.PI * 2);
        ctx.fillStyle = tel.powered ? '#12a150' : '#b9ae98'; ctx.fill();
        if (tel.powered) { ctx.strokeStyle = 'rgba(18,161,80,.35)'; ctx.lineWidth = 0.12; ctx.stroke(); }
      } else if (cls === 'display') {
        const isLcd = /LCD|1602|2004/.test(inst.type);
        const sx = -w / 2 + 2.2, sy = -h / 2 + headH + 1.8;
        const sw = w - 4.4, sh2 = h - headH - 6.4;
        ctx.fillStyle = isLcd ? '#c9d18a' : '#0d2030';
        rr(ctx, sx, sy, sw, sh2, 0.45); ctx.fill();
        ctx.save();
        rr(ctx, sx + 0.6, sy + 0.5, sw - 1.2, sh2 - 1, 0.25); ctx.clip();
        const d = displayData(inst);
        const lines = d ? d.lines : (isLcd ? ['CircuitoLab', 'LCD 16x2'] : ['CircuitoLab', 'OLED', 'aguardando firmware']);
        const cols = isLcd ? 16 : 18, rows = isLcd ? 2 : 5;
        const fs = Math.min(sh2 / rows * 1.15, sw / cols * 1.45);
        for (let i = 0; i < rows; i++) {
          schTxt(ctx, String(lines[i] || '').slice(0, cols), sx + 1, sy + 1 + fs * (i + 0.95), fs, isLcd ? '#26330b' : '#8fd8ff', 'left');
        }
        ctx.restore();
      } else if (cls === 'conn') {
        ctx.fillStyle = SCH.connDetail;
        const n = Math.max(2, Math.min(8, s.pins.length));
        for (let i = 0; i < n; i++) {
          ctx.beginPath();
          ctx.arc(-w / 2 + 3 + i * ((w - 6) / Math.max(1, n - 1)), 0, 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (cls === 'relay') {
        ctx.strokeStyle = SCH.ink2; ctx.lineWidth = 0.2;
        ctx.strokeRect(-w / 2 + 2, -h / 2 + 6, w * 0.34, h * 0.42);
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 2.5, -h / 2 + 6.6);
        for (let i = 0; i < 4; i++) ctx.arc(-w / 2 + 2.5 + i * 1.05, -h / 2 + 6.6, 0.5, Math.PI, 0, true);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(w * 0.05, h * 0.06); ctx.lineTo(w * 0.36, h * 0.06);
        ctx.moveTo(w * 0.05, h * 0.22); ctx.lineTo(w * 0.2, h * 0.02);
        ctx.stroke();
        ctx.beginPath(); ctx.arc(w * 0.3, -h * 0.2, 0.55, 0, Math.PI * 2);
        ctx.fillStyle = tel.energized ? '#d11a1a' : '#c9bea8'; ctx.fill();
      }
      // etiqueta de estado (motor, VFD, sensor)
      drawSchState(ctx, s, tel, w, h);
    } else if (cls === 'res' || cls === 'passive2' || cls === 'cap' || cls === 'ind' || cls === 'fuse' || cls === 'diode') {
      drawSchTwoPin(ctx, s, tel);
    } else if (cls === 'trans') {
      drawSchTransistor(ctx, s);
    } else if (cls === 'bridge') {
      drawSchBridge(ctx, s);
    } else if (cls === 'pot') {
      drawSchPot(ctx, s);
    } else if (cls === 'source') {
      ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) / 2, 0, Math.PI * 2);
      ctx.fillStyle = SCH.boxFill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke();
      ctx.beginPath();
      const r = Math.min(w, h) * 0.26;
      for (let i = 0; i <= 32; i++) {
        const ang = i / 32 * Math.PI * 2;
        const x = Math.cos(ang) * r, y = Math.sin(ang) * r * 0.62;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      }
      ctx.strokeStyle = SCH.ink2; ctx.lineWidth = 0.24; ctx.stroke();
      drawSchState(ctx, s, tel, w, h);
    } else if (cls === 'switch') {
      ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(-1.2, 0);
      ctx.moveTo(1.2, 0); ctx.lineTo(w / 2, 0);
      ctx.moveTo(-1.2, 0); ctx.lineTo(1.3, -2.2);
      ctx.strokeStyle = ink; ctx.lineWidth = 0.28; ctx.stroke();
      ctx.beginPath(); ctx.arc(-1.2, 0, 0.28, 0, Math.PI * 2); ctx.fillStyle = ink; ctx.fill();
      ctx.beginPath(); ctx.arc(1.2, 0, 0.28, 0, Math.PI * 2); ctx.fill();
    } else if (cls === 'speaker') {
      ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) / 2, 0, Math.PI * 2);
      ctx.fillStyle = SCH.boxFill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-w * 0.22, -h * 0.22); ctx.lineTo(w * 0.18, -h * 0.36);
      ctx.lineTo(w * 0.18, h * 0.36); ctx.lineTo(-w * 0.22, h * 0.22); ctx.closePath();
      ctx.strokeStyle = SCH.ink2; ctx.lineWidth = 0.2; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, w * 0.12, 0, Math.PI * 2); ctx.stroke();
      drawSchState(ctx, s, tel, w, h);
    } else if (cls === 'motor2' || cls === 'motor3') {
      ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) / 2, 0, Math.PI * 2);
      ctx.fillStyle = SCH.boxFill; ctx.fill(); ctx.strokeStyle = ink; ctx.lineWidth = lw; ctx.stroke();
      const r = Math.min(w, h) * 0.34;
      const ang = motorAngle(tel, false);
      ctx.save(); ctx.rotate(ang);
      for (let i = 0; i < 3; i++) {
        ctx.rotate(Math.PI * 2 / 3);
        ctx.beginPath(); ctx.moveTo(-r * 0.8, 0); ctx.lineTo(r * 0.8, 0);
        ctx.strokeStyle = SCH.ink2; ctx.lineWidth = 0.22; ctx.stroke();
      }
      ctx.restore();
      schTxt(ctx, cls === 'motor3' ? 'M 3~' : 'M', 0, 0, Math.min(2.6, r * 0.9), SCH.ink, 'center', 'bold');
      drawSchState(ctx, s, tel, w, h);
    } else if (cls === 'transformer') {
      box();
      ctx.strokeStyle = SCH.ink2; ctx.lineWidth = 0.22;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(-w * 0.16, 0, 0.9 + i * 0.55, -1.35, 1.35); ctx.stroke();
        ctx.beginPath(); ctx.arc(w * 0.16, 0, 0.9 + i * 0.55, Math.PI - 1.35, Math.PI + 1.35); ctx.stroke();
      }
      drawSchState(ctx, s, tel, w, h);
    } else {
      box();
      drawSchState(ctx, s, tel, w, h);
    }

    // ref/valor para símbolos discretos (os blocos já têm cabeçalho)
    if (cls !== 'ic' && cls !== 'mcu' && cls !== 'display' && cls !== 'conn' && cls !== 'relay') {
      schTxt(ctx, schRefText(inst), -w / 2 - 1, -h / 2 - 2.2, 1.85, SCH.ink, 'left', 'bold');
    }

    if (fault) drawSchFaultBadge(ctx, s, fault, w, h);

    if (S.selected === inst.ref) {
      ctx.strokeStyle = SCH.sel; ctx.lineWidth = 0.2; ctx.setLineDash([1.3, 0.9]);
      rr(ctx, -w / 2 - 1.6, -h / 2 - 1.6, w + 3.2, h + 3.2, 1); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  function drawSchState(ctx, s, tel, w, h) {
    const bits = [];
    if (tel.freq !== undefined && tel.freq > 0) bits.push((tel.freq || 0).toFixed(1) + ' Hz');
    if (tel.rpm !== undefined && Math.abs(tel.rpm) > 0.5) bits.push(Math.round(Math.abs(tel.rpm)) + ' rpm');
    if (tel.blown) bits.push('ABERTO');
    if (tel.energized !== undefined) bits.push(tel.energized ? 'ON' : 'OFF');
    if (!bits.length) return;
    const txt = bits.join(' · ');
    ctx.save();
    ctx.font = '1.15px ui-monospace, monospace';
    const tw = ctx.measureText(txt).width + 1.4;
    ctx.fillStyle = SCH.stampFill;
    ctx.fillRect(-tw / 2, h / 2 + 0.5, tw, 2.1);
    ctx.fillStyle = /ABERTO/.test(txt) ? '#b91c1c' : SCH.ink2;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(txt, 0, h / 2 + 1.6);
    ctx.restore();
  }

  // Foguinho animado + etiqueta "suporta X · passa Y" ao lado do símbolo.
  function drawFlameIcon(ctx, x, y, scale, now) {
    const wob = Math.sin(now / 95 + x * 3.1) * 0.16 + Math.sin(now / 43 + y * 2.3) * 0.08;
    const s = scale;
    ctx.save();
    ctx.translate(x, y);
    const halo = ctx.createRadialGradient(0, 0.1 * s, 0.1 * s, 0, 0.1 * s, 2.1 * s);
    halo.addColorStop(0, 'rgba(255,140,0,.42)');
    halo.addColorStop(1, 'rgba(255,80,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, 0, 2.1 * s, 0, Math.PI * 2); ctx.fill();
    const flame = function (k, fill) {
      ctx.beginPath();
      ctx.moveTo(0, 0.9 * s);
      ctx.bezierCurveTo(-0.74 * s * k, 0.52 * s, -0.64 * s * k, -0.05 * s, -0.15 * s, -0.94 * s + wob * s);
      ctx.bezierCurveTo(-0.05 * s, -0.46 * s, 0.29 * s, -0.56 * s, 0.21 * s, -1.1 * s + wob * s);
      ctx.bezierCurveTo(0.74 * s * k, -0.42 * s, 0.8 * s * k, 0.46 * s, 0, 0.9 * s);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    flame(1, '#ea580c');
    ctx.save();
    ctx.translate(0, 0.14 * s);
    flame(0.58, '#fbbf24');
    ctx.restore();
    ctx.restore();
  }

  function drawSchFaultBadge(ctx, s, fault, w, h) {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const fx = w / 2 + 1.7, fy = -h / 2 - 1.1;
    drawFlameIcon(ctx, fx, fy, 1.05, now);
    const isShort = fault.kind === 'short';
    const txt = isShort
      ? ('curto · passa ' + fmtAmp(fault.current) + ' · máx ' + fmtAmp(fault.limit))
      : ('suporta ' + fmtAmp(fault.limit) + ' · passa ' + fmtAmp(fault.current));
    ctx.save();
    ctx.font = 'bold 1.16px ui-monospace, monospace';
    const tw = ctx.measureText(txt).width;
    let bx = fx + 1.45;
    const by = fy - 1.3, bh = 2.6;
    const vis = S.cvVisible;
    if (vis && s.x + bx + tw + 1.15 > vis.x1 - 1.5) bx = fx - 1.45 - (tw + 1.15);
    if (vis && s.x + bx < vis.x0 + 0.5) bx = vis.x0 - s.x + 0.5;
    ctx.fillStyle = 'rgba(255,247,237,.97)';
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 0.13;
    rr(ctx, bx, by, tw + 1.15, bh, 0.45);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#b91c1c';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(txt, bx + 0.58, by + bh / 2 + 0.04);
    ctx.restore();
  }

  function drawSchTwoPin(ctx, s, tel) {
    const inst = s.inst, w = s.w, h = s.h, x0 = -w / 2, x1 = w / 2;
    const ink = SCH.ink, lw = 0.26;
    ctx.strokeStyle = ink; ctx.fillStyle = SCH.boxFill; ctx.lineWidth = lw;
    const kind = (inst.part.model || {}).kind;
    const isLed = kind === 'led' || kind === 'rgb_led' || kind === 'ws2812';
    if (isLed) {
      const color = LED_COLORS[inst.color] || LED_COLORS[String(inst.value || '').toLowerCase()] || '#e11d48';
      const b = clamp(tel.brightness === undefined ? 0 : tel.brightness, 0, 1.4);
      if (b > 0.03) {
        const gr = ctx.createRadialGradient(0, 0, 0.15, 0, 0, 6);
        gr.addColorStop(0, hexA(color, .65)); gr.addColorStop(1, hexA(color, 0));
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, 0, 6, 0, Math.PI * 2); ctx.fill();
      }
      ctx.beginPath(); ctx.moveTo(x0 + 1.1, -1.6); ctx.lineTo(x0 + 1.1, 1.6); ctx.lineTo(x1 - 1.1, 0); ctx.closePath();
      ctx.strokeStyle = b > 0.03 ? color : SCH.ink2; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x1 - 1.1, -1.7); ctx.lineTo(x1 - 1.1, 1.7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x0 + 1.1, 0); ctx.lineTo(x0, 0);
      ctx.moveTo(x1 - 1.1, 0); ctx.lineTo(x1, 0); ctx.stroke();
      for (let k = 0; k < 2; k++) {
        const ax = -0.8 + k * 0.8, ay = -2.0 - k * 0.25;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + 0.65, ay - 0.6); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(ax + 0.28, ay - 0.28); ctx.lineTo(ax + 0.65, ay - 0.6); ctx.lineTo(ax + 0.2, ay - 0.62); ctx.stroke();
      }
      return;
    }
    if (kind === 'diode' || kind === 'zener') {
      ctx.beginPath(); ctx.moveTo(x0 + 0.8, -1.8); ctx.lineTo(x0 + 0.8, 1.8); ctx.lineTo(x1 - 0.8, 0); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x1 - 0.8, -1.9); ctx.lineTo(x1 - 0.8, 1.9); ctx.stroke();
      if (kind === 'zener') {
        ctx.beginPath(); ctx.moveTo(x1 - 1.05, -2.2); ctx.lineTo(x1 - 0.8, -1.9); ctx.lineTo(x1 - 0.8, 1.9); ctx.lineTo(x1 - 0.55, 2.2); ctx.stroke();
      }
      return;
    }
    if (kind === 'capacitor') {
      const pol = /ELEC|TANTALO/i.test(inst.type) || !!(inst.part.pins && inst.part.pins['+']);
      ctx.beginPath();
      if (pol) {
        ctx.moveTo(-0.55, -2.3); ctx.lineTo(-0.55, 2.3);
        ctx.moveTo(0.75, -2.3); ctx.quadraticCurveTo(1.35, 0, 0.75, 2.3);
      } else {
        ctx.moveTo(-0.55, -2.3); ctx.lineTo(-0.55, 2.3);
        ctx.moveTo(0.55, -2.3); ctx.lineTo(0.55, 2.3);
      }
      ctx.stroke();
      if (pol) {
        ctx.beginPath(); ctx.moveTo(-1.5, -2.75); ctx.lineTo(-1.0, -2.75);
        ctx.moveTo(-1.25, -3.0); ctx.lineTo(-1.25, -2.5); ctx.stroke();
      }
      return;
    }
    if (kind === 'inductor') {
      const r = 0.75;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.arc(-r * 2 + i * r * 2, 0, r, Math.PI, 0, true); ctx.stroke();
      }
      return;
    }
    if (kind === 'fuse') {
      ctx.strokeRect(-2.3, -1.35, 4.6, 2.7);
      const fst = S.result && S.result.fuses && S.result.fuses[inst.ref];
      ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x1, 0);
      if (fst && fst.blown) {
        ctx.strokeStyle = '#b91c1c';
        ctx.beginPath(); ctx.moveTo(-0.9, -1.0); ctx.lineTo(0.9, 1.0); ctx.moveTo(0.9, -1.0); ctx.lineTo(-0.9, 1.0); ctx.stroke();
      }
      ctx.stroke();
      return;
    }
    if (kind === 'mov' || kind === 'ntc') {
      const n = 6, seg = (w * 0.74) / n;
      ctx.beginPath(); ctx.moveTo(-w * 0.37, 0);
      for (let i = 0; i < n; i++) ctx.lineTo(-w * 0.37 + seg * (i + 0.5), (i % 2 ? 1 : -1) * 1.1);
      ctx.lineTo(w * 0.37, 0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-w * 0.48, 2.0); ctx.lineTo(w * 0.48, -2.0); ctx.stroke();
      return;
    }
    // resistor
    const n = 6, seg = (w * 0.76) / n;
    ctx.beginPath(); ctx.moveTo(x0, 0);
    ctx.lineTo(-w * 0.38, 0);
    for (let i = 0; i < n; i++) ctx.lineTo(-w * 0.38 + seg * (i + 0.5), (i % 2 ? 1 : -1) * 1.15);
    ctx.lineTo(w * 0.38, 0); ctx.lineTo(x1, 0);
    ctx.stroke();
  }

  function drawSchTransistor(ctx, s) {
    const w = s.w, h = s.h, inst = s.inst;
    const kind = (inst.part.model || {}).kind || '';
    const fet = /nmos|pmos|igbt/.test(kind);
    const ink = SCH.ink;
    ctx.strokeStyle = ink; ctx.fillStyle = SCH.boxFill; ctx.lineWidth = 0.26;
    if (!fet) {
      const bx = -1.1, top = -2.9, bot = 2.9;
      ctx.beginPath(); ctx.moveTo(bx, top); ctx.lineTo(bx, bot); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, -1.5); ctx.lineTo(1.6, -3.2); ctx.lineTo(w / 2, -3.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, 1.5); ctx.lineTo(1.6, 3.2); ctx.lineTo(w / 2, 3.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(-w / 2, 0); ctx.stroke();
      const ea = kind === 'pnp' ? Math.PI * 0.78 : -Math.PI * 0.22;
      const ex = kind === 'pnp' ? bx + 0.55 : 1.55, ey = kind === 'pnp' ? 0.6 : 3.0;
      ctx.beginPath();
      ctx.moveTo(ex - Math.cos(ea - 0.5) * 0.45, ey - Math.sin(ea - 0.5) * 0.45);
      ctx.lineTo(ex, ey); ctx.lineTo(ex - Math.cos(ea + 0.5) * 0.45, ey - Math.sin(ea + 0.5) * 0.45);
      ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(-2.4, -3.0); ctx.lineTo(-2.4, 3.0); ctx.stroke();
      [-2.0, 0, 2.0].forEach(function (yy) {
        ctx.beginPath(); ctx.moveTo(-1.5, yy - 0.75); ctx.lineTo(-1.5, yy + 0.75); ctx.stroke();
      });
      ctx.beginPath();
      ctx.moveTo(-1.5, -2.0); ctx.lineTo(w / 2, -3.2);
      ctx.moveTo(-1.5, 2.0); ctx.lineTo(w / 2, 3.2);
      ctx.moveTo(-1.5, 0); ctx.lineTo(0.3, 0);
      ctx.moveTo(-2.4, 0); ctx.lineTo(-w / 2, 0);
      ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0.3, 0); ctx.lineTo(1.1, -0.35); ctx.lineTo(1.1, 0.35); ctx.closePath(); ctx.fillStyle = ink; ctx.fill();
      if (kind === 'igbt') {
        ctx.beginPath(); ctx.moveTo(1.1, -0.4); ctx.lineTo(1.7, -2.6); ctx.stroke();
      }
    }
  }

  function drawSchBridge(ctx, s) {
    const w = s.w, h = s.h, ink = SCH.ink;
    const sx = Math.min(w, h) * 0.3;
    const top = [0, -sx], bot = [0, sx], left = [-sx, 0], right = [sx, 0];
    ctx.strokeStyle = ink; ctx.lineWidth = 0.22;
    const diode = function (x0, y0, x1, y1) {
      const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
      const ux = dx / len, uy = dy / len, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      const L = len * 0.5, H = L * 0.4;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(mx - ux * L / 2, my - uy * L / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(mx + ux * L / 2, my + uy * L / 2); ctx.lineTo(x1, y1); ctx.stroke();
      ctx.save(); ctx.translate(mx, my); ctx.rotate(Math.atan2(dy, dx));
      ctx.beginPath(); ctx.moveTo(-L / 2, -H); ctx.lineTo(-L / 2, H); ctx.lineTo(L / 2, 0); ctx.closePath(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(L / 2, -H); ctx.lineTo(L / 2, H); ctx.stroke();
      ctx.restore();
    };
    diode(left[0], left[1], top[0], top[1]);
    diode(bot[0], bot[1], left[0], left[1]);
    diode(right[0], right[1], top[0], top[1]);
    diode(bot[0], bot[1], right[0], right[1]);
    schTxt(ctx, '+', 0, -sx - 0.75, 1.5, SCH.ink, 'center', 'bold');
    schTxt(ctx, '−', 0, sx + 0.75, 1.5, SCH.ink, 'center', 'bold');
  }

  function drawSchPot(ctx, s) {
    const w = s.w, h = s.h, ink = SCH.ink;
    ctx.strokeStyle = ink; ctx.fillStyle = SCH.boxFill; ctx.lineWidth = 0.24;
    const n = 6, seg = (w * 0.8) / n;
    ctx.beginPath(); ctx.moveTo(-w / 2, 0);
    for (let i = 0; i < n; i++) ctx.lineTo(-w * 0.4 + seg * (i + 0.5), (i % 2 ? 1 : -1) * 1.25);
    ctx.lineTo(w / 2, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(0, 1.5); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, 1.1); ctx.lineTo(-0.45, 2.1); ctx.lineTo(0.45, 2.1); ctx.closePath();
    ctx.fillStyle = SCH.ink2; ctx.fill();
    const pos = clamp(S.env.pot === undefined ? 0.5 : Number(S.env.pot), 0, 1);
    ctx.beginPath(); ctx.arc(-w * 0.4 + w * 0.8 * pos, 0, 0.28, 0, Math.PI * 2); ctx.fillStyle = '#c58a1a'; ctx.fill();
  }

  function drawSchPins(ctx, s) {
    const inst = s.inst;
    const dense = s.pins.length > 16;
    const nameSize = dense ? 1.3 : 1.5;
    const numSize = dense ? 1.0 : 1.15;
    ctx.save();
    ctx.translate(s.x, s.y);
    s.pinList.forEach(function (pin) {
      const side = pin.side, x = pin.x - s.x, y = pin.y - s.y;
      if (s.cls === 'term') {
        // terminal: só o ponto de conexão, sem texto de pino
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, 0.4, 0, Math.PI * 2);
        ctx.fillStyle = SCH.paper2; ctx.fill();
        ctx.strokeStyle = SCH.pin; ctx.lineWidth = 0.16; ctx.stroke();
        ctx.restore();
        return;
      }
      const bx = side === 'L' ? -s.w / 2 : side === 'R' ? s.w / 2 : 0;
      const by = side === 'T' ? -s.h / 2 : side === 'B' ? s.h / 2 : 0;
      ctx.save();
      ctx.strokeStyle = SCH.pin; ctx.lineWidth = 0.2;
      ctx.beginPath();
      if (side === 'L' || side === 'R') { ctx.moveTo(bx, y); ctx.lineTo(x, y); }
      else { ctx.moveTo(x, by); ctx.lineTo(x, y); }
      ctx.stroke();
      // bolinha do terminal
      ctx.beginPath(); ctx.arc(x, y, 0.36, 0, Math.PI * 2);
      ctx.fillStyle = SCH.paper2; ctx.fill();
      ctx.strokeStyle = SCH.pin; ctx.lineWidth = 0.15; ctx.stroke();
      // nome dentro do corpo
      const lab = String(pin.label || pin.n);
      // número do pino logo ao lado do corpo (estilo Proteus), sobre o traço
      const numTxt = String(pin.n);
      if (side === 'L') {
        ctx.fillStyle = SCH.text;
        ctx.font = nameSize + 'px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(lab, -s.w / 2 + 0.9, y);
        ctx.fillStyle = SCH.soft; ctx.font = numSize + 'px ui-monospace, monospace'; ctx.textAlign = 'right';
        ctx.fillText(numTxt, -s.w / 2 - 0.45, y - 0.5);
      } else if (side === 'R') {
        ctx.fillStyle = SCH.text;
        ctx.font = nameSize + 'px ui-monospace, monospace'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        ctx.fillText(lab, s.w / 2 - 0.9, y);
        ctx.fillStyle = SCH.soft; ctx.font = numSize + 'px ui-monospace, monospace'; ctx.textAlign = 'left';
        ctx.fillText(numTxt, s.w / 2 + 0.45, y - 0.5);
      } else if (side === 'T') {
        ctx.fillStyle = SCH.text;
        ctx.font = nameSize + 'px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        ctx.fillText(lab, x, -s.h / 2 + 0.7);
        ctx.fillStyle = SCH.soft; ctx.font = numSize + 'px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.fillText(numTxt, x + 0.45, -s.h / 2 - 0.45);
      } else {
        ctx.fillStyle = SCH.text;
        ctx.font = nameSize + 'px ui-monospace, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.fillText(lab, x, s.h / 2 - 0.7);
        ctx.fillStyle = SCH.soft; ctx.font = numSize + 'px ui-monospace, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText(numTxt, x + 0.45, s.h / 2 + 0.45);
      }
      ctx.restore();
    });
    const hover = S.hover && S.hover.pad;
    if (hover && hover.ref === inst.ref) {
      const hp = s.pinList.filter(function (q) { return String(q.n) === String(hover.n); })[0];
      if (hp) {
        ctx.save();
        ctx.beginPath(); ctx.arc(hp.x - s.x, hp.y - s.y, 0.85, 0, Math.PI * 2);
        ctx.strokeStyle = S.pendingPin && S.pendingPin.ref === hp.ref && String(S.pendingPin.n) === String(hp.n) ? '#c9820a' : SCH.sel;
        ctx.lineWidth = 0.2; ctx.stroke();
        ctx.restore();
      }
    }
    if (S.wiring) {
      ctx.save();
      ctx.strokeStyle = 'rgba(11, 98, 196, ' + (0.25 + 0.18 * Math.sin(performance.now() / 300)) + ')';
      ctx.lineWidth = 0.14;
      s.pinList.forEach(function (p) {
        ctx.beginPath(); ctx.arc(p.x - s.x, p.y - s.y, 0.75, 0, Math.PI * 2); ctx.stroke();
      });
      if (S.pendingPin && S.pendingPin.ref === s.ref) {
        ctx.strokeStyle = '#c9820a'; ctx.lineWidth = 0.24;
        ctx.beginPath(); ctx.arc(S.pendingPin.x - s.x, S.pendingPin.y - s.y, 1.1, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  /* ---- fios e símbolos de alimentação -------------------------------- */
  function schPinDir(side) {
    return side === 'L' ? { x: -1, y: 0 } : side === 'R' ? { x: 1, y: 0 } :
      side === 'T' ? { x: 0, y: -1 } : { x: 0, y: 1 };
  }

  function drawRailSymbol(ctx, pin) {
    const d = schPinDir(pin.side);
    const net = pinRailName(pin) || pin.net;
    const isGnd = /^GND|AGND|DGND/i.test(net);
    const ex = pin.x + d.x * 2.0, ey = pin.y + d.y * 2.0;
    const sel = S.selectedNet === net;
    const col = sel ? SCH.sel : SCH.gnd;
    ctx.save();
    ctx.strokeStyle = col; ctx.lineWidth = sel ? 0.32 : 0.24; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pin.x, pin.y); ctx.lineTo(ex, ey); ctx.stroke();
    if (isGnd) {
      // terra: haste curta para baixo + três barras decrescentes
      const gx = ex, gy = ey + 0.9;
      ctx.beginPath();
      ctx.moveTo(ex, ey); ctx.lineTo(gx, gy);
      [[1.15, 0], [0.78, 0.38], [0.42, 0.76]].forEach(function (b) {
        ctx.moveTo(gx - b[0], gy + b[1]); ctx.lineTo(gx + b[0], gy + b[1]);
      });
      ctx.stroke();
      if (S.showLabels) schTxt(ctx, net, gx + 1.5, gy + 0.35, 1.15, col, 'left', 'bold');
    } else {
      // bandeira de alimentação: seta apontando para cima + nome da rede
      const fx = ex, fy = ey;
      ctx.beginPath();
      ctx.moveTo(fx, fy + 1.4); ctx.lineTo(fx, fy);
      ctx.moveTo(fx - 0.65, fy + 0.7); ctx.lineTo(fx, fy); ctx.lineTo(fx + 0.65, fy + 0.7);
      ctx.stroke();
      if (S.showLabels) schTxt(ctx, net, fx, fy - 1.05, 1.2, col, 'center', 'bold');
    }
    ctx.restore();
  }

  // Etiqueta de rede presa ao pino: substitui o fio quando a ligação é feita
  // pelo nome (duas NET_LABEL iguais). É só um rótulo — a conexão real vem da
  // rede no projeto.
  function drawNetTag(ctx, pin, net) {
    const d = schPinDir(pin.side);
    const ex = pin.x + d.x * 2.0, ey = pin.y + d.y * 2.0;
    const sel = S.selectedNet === net;
    const col = sel ? SCH.sel : DSL.netColor(net);
    ctx.save();
    ctx.strokeStyle = sel ? SCH.sel : SCH.wire;
    ctx.lineWidth = sel ? 0.3 : 0.22;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(pin.x, pin.y); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.font = 'bold 1.15px ui-monospace, monospace';
    const tw = ctx.measureText(net).width + 1.5;
    const hh = 2.1;
    let cx = ex, cy = ey;
    if (pin.side === 'L') cx = ex - tw / 2;
    else if (pin.side === 'R') cx = ex + tw / 2;
    else if (pin.side === 'T') cy = ey - hh / 2;
    else cy = ey + hh / 2;
    rr(ctx, cx - tw / 2, cy - hh / 2, tw, hh, 0.5);
    ctx.fillStyle = SCH.stampFill;
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = sel ? 0.22 : 0.14;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(net, cx, cy + 0.05);
    ctx.restore();
  }

  function drawSchematicWires(ctx) {
    const sh = getSchematic();
    const wr = getWireRoutes();
    const netCol = function (net) {
      if (S.selectedNet === net) return SCH.sel;
      return DSL.netColor(net);
    };
    // Primeiro um "casco" na cor do papel: o fio que passa por cima cobre o de
    // baixo por alguns décimos de milímetro, então o cruzamento fica legível
    // (parece um fio passando por cima do outro, como no Tinkercad).
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = SCH.wireCasing;
    ctx.lineWidth = 0.62;
    wr.routes.forEach(function (r) { drawWirePath(ctx, r.pts); });
    ctx.restore();
    // Fios coloridos por rede: alimentação mantém a cor semântica e cada sinal
    // tem cor própria, então dá para seguir um fio no meio de vários.
    wr.routes.forEach(function (r) {
      const sel = S.selectedNet === r.net;
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (sel) {
        ctx.strokeStyle = 'rgba(11, 98, 196, .18)';
        ctx.lineWidth = 0.95;
        drawWirePath(ctx, r.pts);
      }
      ctx.strokeStyle = netCol(r.net);
      ctx.lineWidth = sel ? 0.38 : 0.3;
      drawWirePath(ctx, r.pts);
      ctx.restore();
    });
    // junções (só dentro da mesma rede; cruzamento não é conexão)
    const juncs = wireJunctions(wr.routes);
    ctx.save();
    juncs.forEach(function (j) {
      const col = (j.nets && j.nets.length === 1) ? netCol(j.nets[0]) : SCH.wire;
      ctx.beginPath(); ctx.arc(j.x, j.y, 0.42, 0, Math.PI * 2);
      ctx.fillStyle = SCH.wireCasing; ctx.fill();
      ctx.beginPath(); ctx.arc(j.x, j.y, 0.3, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    });
    ctx.restore();
    // símbolos de GND / alimentação nos pinos das redes de barramento
    sh.pins.forEach(function (pin) {
      if (!pinRailName(pin)) return;
      const inst = pin.ref && partById(pin.ref);
      const k = inst && inst.part && inst.part.model && inst.part.model.kind;
      if (k === 'gnd_term') return; // o símbolo do terminal já é desenhado nele
      drawRailSymbol(ctx, pin);
    });
    // etiquetas nos pinos das redes ligadas por nome: nada de fio atravessando
    // a folha; o nome da rede é a ligação
    if (S.showLabels && S.cvView.scale > 1.4) {
      Object.keys(wr.labels || {}).forEach(function (net) {
        if (!wr.labels[net]) return;
        (sh.byNet[net] || []).forEach(function (pin) {
          const inst = pin.ref && partById(pin.ref);
          if (inst && inst.part && inst.part.model && inst.part.model.kind === 'net_term') return;
          drawNetTag(ctx, pin, net);
        });
      });
    }
    // rótulos de rede nas rotas de sinal, escolhendo um trecho livre de símbolos
    if (S.showLabels && S.cvView.scale > 2.0) {
      const placed = [];
      wr.routes.forEach(function (r) {
        if (!r.net || r.net.length > 16) return;
        ctx.save();
        ctx.font = 'bold 1.15px ui-monospace, monospace';
        const tw = ctx.measureText(r.net).width + 1.3;
        ctx.restore();
        const cands = [];
        for (let i = 1; i < r.pts.length; i++) {
          const l = Math.abs(r.pts[i].x - r.pts[i - 1].x) + Math.abs(r.pts[i].y - r.pts[i - 1].y);
          if (l >= 4) cands.push({ i: i, l: l });
        }
        cands.sort(function (a, b) { return b.l - a.l; });
        let spot = null;
        for (let c = 0; c < cands.length && !spot; c++) {
          const bi = cands[c].i;
          const mx = (r.pts[bi].x + r.pts[bi - 1].x) / 2;
          const my = (r.pts[bi].y + r.pts[bi - 1].y) / 2;
          const box = { x: mx, y: my, w: tw, h: 2.1 };
          const hitsBody = sh.specs.some(function (s) {
            return rectsOverlap(box, { x: s.x, y: s.y, w: s.ext.w, h: s.ext.h }, 0.7);
          });
          if (hitsBody) continue;
          const hitsLabel = placed.some(function (b) { return rectsOverlap(box, b, 0.5); });
          if (hitsLabel) continue;
          spot = { x: mx, y: my };
        }
        if (!spot) return;
        placed.push({ x: spot.x, y: spot.y, w: tw, h: 2.1 });
        const lcol = netCol(r.net);
        ctx.save();
        ctx.fillStyle = SCH.stampFill;
        ctx.fillRect(spot.x - tw / 2, spot.y - 1.05, tw, 2.1);
        ctx.strokeStyle = lcol; ctx.globalAlpha = 0.45; ctx.lineWidth = 0.09;
        ctx.strokeRect(spot.x - tw / 2, spot.y - 1.05, tw, 2.1);
        ctx.globalAlpha = 1;
        ctx.fillStyle = lcol; ctx.font = 'bold 1.15px ui-monospace, monospace';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(r.net, spot.x, spot.y + 0.05);
        ctx.restore();
      });
    }
    // feixe de laser, quando existir
    const lasers = S.project.parts.filter(function (i) { return i.part.model && i.part.model.kind === 'laser'; });
    const receivers = S.project.parts.filter(function (i) { return i.part.model && i.part.model.kind === 'laser_rx'; });
    if (lasers.length && receivers.length) {
      const sh2 = getSchematic();
      const beam = S.env.beam === undefined ? 100 : Number(S.env.beam);
      lasers.forEach(function (lz) {
        const sl = sh2.byRef[lz.ref];
        receivers.forEach(function (rx) {
          const sr = sh2.byRef[rx.ref];
          if (!sl || !sr) return;
          ctx.save();
          ctx.strokeStyle = 'rgba(200, 40, 40, ' + (beam > 40 ? 0.75 : 0.2) + ')';
          ctx.lineWidth = 0.2; if (beam <= 40) ctx.setLineDash([0.6, 0.7]);
          ctx.beginPath(); ctx.moveTo(sl.x, sl.y); ctx.lineTo(sr.x, sr.y); ctx.stroke();
          ctx.restore();
        });
      });
    }
  }

  /* ---- roteador ortogonal A* ----------------------------------------- */
  function buildWireRoutes() {
    const p = S.project;
    if (!p) return { routes: [], power: [], sig: '' };
    const sh = getSchematic();
    const sheet = sh.sheet || schSheetInfo();
    const W = sheet.w, H = sheet.h, G = SCH_G;
    const nx = Math.max(4, Math.ceil(W / G) + 1), ny = Math.max(4, Math.ceil(H / G) + 1);
    const IX = function (x) { return clamp(Math.round(x / G), 0, nx - 1); };
    const IY = function (y) { return clamp(Math.round(y / G), 0, ny - 1); };
    const idx = function (ix, iy) { return iy * nx + ix; };
    const blocked = new Uint8Array(nx * ny);
    sh.bodies.forEach(function (b) {
      const x0 = IX(b.x - b.w / 2 - 0.35), x1 = IX(b.x + b.w / 2 + 0.35);
      const y0 = IY(b.y - b.h / 2 - 0.35), y1 = IY(b.y + b.h / 2 + 0.35);
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) blocked[idx(x, y)] = 1;
    });
    // pinos de outras redes são intocáveis
    const pinOwner = new Array(nx * ny);
    sh.pins.forEach(function (pin) {
      const k = idx(IX(pin.x), IY(pin.y));
      pinOwner[k] = pin.net || '';
    });
    // ocupação por orientação: impede fios colineares de redes diferentes
    const occH = new Map(), occV = new Map();
    const addOcc = function (k, net, orient) {
      const m = orient === 'H' ? occH : occV;
      if (!m.has(k)) m.set(k, []);
      const arr = m.get(k);
      if (arr.indexOf(net) < 0) arr.push(net);
    };
    const otherOcc = function (k, net, orient) {
      const m = orient === 'H' ? occH : occV;
      const arr = m.get(k);
      if (!arr) return 0;
      for (let i = 0; i < arr.length; i++) if (arr[i] !== net) return 1;
      return 0;
    };
    const anyOcc = function (k, net) {
      const a = occH.get(k), b = occV.get(k);
      let hit = 0;
      if (a) a.forEach(function (n) { if (n !== net) hit = 1; });
      if (b) b.forEach(function (n) { if (n !== net) hit = 1; });
      return hit;
    };

    // Os pinos em si nunca são atravessados: todo fio entra/sai pelo "stub"
    // perpendicular ao lado do símbolo. Antes o A* podia chegar ao stub vindo
    // do lado do corpo, criando um laço (grampo) encostado no pino.
    sh.pins.forEach(function (pin) {
      blocked[idx(IX(pin.x), IY(pin.y))] = 1;
    });

    // heap binário simples
    const heapC = [], heapV = [];
    const push = function (cost, val) {
      let i = heapC.length;
      heapC.push(cost); heapV.push(val);
      while (i > 0) {
        const pI = (i - 1) >> 1;
        if (heapC[pI] <= heapC[i]) break;
        let t = heapC[pI]; heapC[pI] = heapC[i]; heapC[i] = t;
        t = heapV[pI]; heapV[pI] = heapV[i]; heapV[i] = t;
        i = pI;
      }
    };
    const pop = function () {
      if (!heapC.length) return null;
      const out = { c: heapC[0], v: heapV[0] };
      const lc = heapC.pop(), lv = heapV.pop();
      if (heapC.length) {
        heapC[0] = lc; heapV[0] = lv;
        let i = 0;
        for (;;) {
          let l = i * 2 + 1, r = l + 1, best = i;
          if (l < heapC.length && heapC[l] < heapC[best]) best = l;
          if (r < heapC.length && heapC[r] < heapC[best]) best = r;
          if (best === i) break;
          let t = heapC[best]; heapC[best] = heapC[i]; heapC[i] = t;
          t = heapV[best]; heapV[best] = heapV[i]; heapV[i] = t;
          i = best;
        }
      }
      return out;
    };
    const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];

    // Todo fio entra e sai do pino na direção do lado do símbolo. Sem esse
    // "stub" de 1,27 mm o A* podia subir/descer colado na coluna do pino e
    // sobrepor o fio do pino vizinho.
    function stubPt(p, q) {
      if (p.side === 'L') return { x: p.x - G, y: p.y };
      if (p.side === 'R') return { x: p.x + G, y: p.y };
      if (p.side === 'T') return { x: p.x, y: p.y - G };
      if (p.side === 'B') return { x: p.x, y: p.y + G };
      if (Math.abs(q.x - p.x) >= Math.abs(q.y - p.y)) return { x: p.x + (q.x >= p.x ? G : -G), y: p.y };
      return { x: p.x, y: p.y + (q.y >= p.y ? G : -G) };
    }

    function astar(a, b, net) {
      const sa = stubPt(a, b), sb = stubPt(b, a);
      const sx = IX(sa.x), sy = IY(sa.y), gx = IX(sb.x), gy = IY(sb.y);
      const start = idx(sx, sy), goal = idx(gx, gy);
      const N = nx * ny * 4;
      const dist = new Float32Array(N);
      const prev = new Int32Array(N);
      const done = new Uint8Array(N);
      for (let i = 0; i < N; i++) { dist[i] = Infinity; prev[i] = -1; }
      heapC.length = 0; heapV.length = 0;
      for (let d = 0; d < 4; d++) {
        const si = start * 4 + d;
        dist[si] = 0;
        push(Math.abs(gx - sx) + Math.abs(gy - sy), si);
      }
      let found = -1, steps = 0;
      while (heapC.length && steps++ < N) {
        const item = pop();
        const state = item.v, dir = state % 4, cell = (state - dir) / 4;
        if (done[state]) continue;
        done[state] = 1;
        const cx = cell % nx, cy = (cell - cx) / nx;
        if (cell === goal) { found = state; break; }
        for (let nd = 0; nd < 4; nd++) {
          const ncx = cx + DX[nd], ncy = cy + DY[nd];
          if (ncx < 1 || ncy < 1 || ncx >= nx - 1 || ncy >= ny - 1) continue;
          const nc = idx(ncx, ncy);
          if (blocked[nc] && nc !== goal && nc !== start) continue;
          const owner = pinOwner[nc];
          if (owner && owner !== net && nc !== goal && nc !== start) continue;
          const orient = nd % 2 === 0 ? 'H' : 'V';
          if (otherOcc(nc, net, orient)) continue;
          const turn = nd !== dir ? 1 : 0;
          const cross = anyOcc(nc, net) ? 1 : 0;
          // Cruzar outro fio custa caro e virar custa pouco: o traçado fica
          // direto (como uma bancada real) e só desvia quando é inevitável.
          const cost = 1 + (nd !== dir ? 4 : 0) + cross * 7;
          const ns = nc * 4 + nd;
          const nd2 = dist[state] + cost;
          if (nd2 < dist[ns] - 1e-6) {
            dist[ns] = nd2;
            prev[ns] = state;
            push(nd2 + Math.abs(gx - ncx) + Math.abs(gy - ncy), ns);
          }
        }
      }
      if (found < 0) return null;
      const states = [];
      let cur = found;
      while (cur >= 0) { states.push(cur); cur = prev[cur]; }
      states.reverse();
      const cells = states.map(function (st) { return (st - (st % 4)) / 4; });
      const pts = [{ x: a.x, y: a.y }];
      const addPt = function (x, y) {
        const q = pts[pts.length - 1];
        if (Math.abs(q.x - x) < 0.01 && Math.abs(q.y - y) < 0.01) return;
        pts.push({ x: x, y: y });
      };
      addPt(sa.x, sa.y);
      cells.forEach(function (cell) {
        const cx = cell % nx, cy = (cell - cx) / nx;
        addPt(cx * G, cy * G);
      });
      addPt(sb.x, sb.y);
      addPt(b.x, b.y);
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        const cx = cell % nx, cy = (cell - cx) / nx;
        const nd = states[i] % 4;
        const orient = nd % 2 === 0 ? 'H' : 'V';
        addOcc(cell, net, orient);
        if (i + 1 < cells.length) {
          const nd2 = states[i + 1] % 4;
          addOcc(cells[i + 1], net, nd2 % 2 === 0 ? 'H' : 'V');
        }
      }
      [[sa, a], [sb, b]].forEach(function (pair) {
        const q = pair[0], pin = pair[1];
        addOcc(idx(IX(q.x), IY(q.y)), net, Math.abs(pin.y - q.y) < 0.01 ? 'H' : 'V');
      });
      return roundOrtho(pts);
    }

    // Reserva: quando o A* não acha corredor livre, ainda assim sai e entra
    // no pino na perpendicular (stub), desviando pelas bordas da folha. Assim
    // nenhum fio "nasce" atravessando o corpo de um componente.
    function fallback(a, b, net) {
      const sa = stubPt(a, b), sb = stubPt(b, a);
      const mk = function (inner) {
        return roundOrtho([{ x: a.x, y: a.y }].concat(inner, [{ x: b.x, y: b.y }]));
      };
      const l1 = mk([{ x: sb.x, y: sa.y }]);
      const l2 = mk([{ x: sa.x, y: sb.y }]);
      const mx = snapSch((sa.x + sb.x) / 2), my = snapSch((sa.y + sb.y) / 2);
      const mid = mk([{ x: sa.x, y: my }, { x: sb.x, y: my }]);
      const midv = mk([{ x: mx, y: sa.y }, { x: mx, y: sb.y }]);
      const yT = 6, yB = H - 6, xL = 6, xR = W - 6;
      const over = mk([{ x: sa.x, y: yT }, { x: sb.x, y: yT }]);
      const under = mk([{ x: sa.x, y: yB }, { x: sb.x, y: yB }]);
      const left = mk([{ x: xL, y: sa.y }, { x: xL, y: sb.y }]);
      const right = mk([{ x: xR, y: sa.y }, { x: xR, y: sb.y }]);
      const cands = [l1, l2, mid, midv, over, under, left, right];
      let bestPts = cands[0], bestScore = Infinity;
      cands.forEach(function (pts) {
        let score = 0;
        for (let i = 1; i < pts.length; i++) {
          const steps = Math.max(1, Math.round(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) / G));
          for (let k = 0; k <= steps; k++) {
            const x = pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k / steps;
            const y = pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k / steps;
            const kk = idx(IX(x), IY(y));
            const atEnd = (i === 1 && k === 0) || (i === pts.length - 1 && k === steps);
            if (blocked[kk] && !atEnd) score += 60;
            const owner = pinOwner[kk];
            if (owner && owner !== net && !atEnd) score += 80;
            if (anyOcc(kk, net)) score += 14;
          }
        }
        score += pts.length * 0.6;
        if (score < bestScore) { bestScore = score; bestPts = pts; }
      });
      for (let i = 1; i < bestPts.length; i++) {
        const horizontal = Math.abs(bestPts[i].y - bestPts[i - 1].y) < 0.01;
        const len = Math.hypot(bestPts[i].x - bestPts[i - 1].x, bestPts[i].y - bestPts[i - 1].y);
        const steps = Math.max(1, Math.round(len / G));
        for (let k = 0; k <= steps; k++) {
          const x = bestPts[i - 1].x + (bestPts[i].x - bestPts[i - 1].x) * k / steps;
          const y = bestPts[i - 1].y + (bestPts[i].y - bestPts[i - 1].y) * k / steps;
          addOcc(idx(IX(x), IY(y)), net, horizontal ? 'H' : 'V');
        }
      }
      return bestPts;
    }

    // O fio é só o DESENHO da ligação que o usuário fez — quem manda na
    // conectividade é o clique dele (ou a etiqueta). Redes de GND e redes
    // fechadas por etiqueta não recebem fio; as demais usam o roteador
    // ortogonal só para não atravessar corpos nem sobrepor trechos.
    const routes = [];
    const hasLabel = {};
    Object.keys(sh.byNet).forEach(function (net) {
      hasLabel[net] = sh.byNet[net].some(function (p) {
        const inst = p.ref && partById(p.ref);
        return inst && inst.part && inst.part.model && inst.part.model.kind === 'net_term';
      });
    });
    const nets = Object.keys(sh.byNet).filter(function (n) {
      return !gndNet(n) && !hasLabel[n] && sh.byNet[n].length >= 2;
    });
    // Redes com mais pinos (barramentos, alimentação de módulos) são roteadas
    // primeiro e viram a "espinha" da folha; as de dois pinos se ajustam.
    nets.sort(function (a, b) {
      const d = sh.byNet[b].length - sh.byNet[a].length;
      return d !== 0 ? d : (a < b ? -1 : a > b ? 1 : 0);
    });
    const stats = { nets: nets.length, astar: 0, fallback: 0, crossings: 0 };
    nets.forEach(function (net) {
      const list = sh.byNet[net].slice();
      const used = [list[0]];
      const left = list.slice(1);
      while (left.length) {
        let best = null;
        used.forEach(function (a) {
          left.forEach(function (b) {
            const d = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
            if (!best || d < best.d) best = { a: a, b: b, d: d };
          });
        });
        if (!best) break;
        const path = astar(best.a, best.b, net);
        if (path) stats.astar++; else stats.fallback++;
        const pts = path || fallback(best.a, best.b, net);
        routes.push({ net: net, pts: pts, a: best.a, b: best.b });
        used.push(best.b);
        left.splice(left.indexOf(best.b), 1);
      }
    });
    // Estatística de cruzamentos (só para diagnóstico/teste visual).
    for (let i = 0; i < routes.length; i++) {
      for (let j = i + 1; j < routes.length; j++) {
        if (routes[i].net === routes[j].net) continue;
        if (routesCross(routes[i].pts, routes[j].pts)) stats.crossings++;
      }
    }
    if (typeof S !== 'undefined') S._routeStats = stats;
    return { routes: routes, power: sh.pins.filter(function (p) { return p.net && gndNet(p.net); }), labels: hasLabel, sig: wireSignature() };
  }

  function routesCross(a, b) {
    for (let i = 1; i < a.length; i++) {
      for (let j = 1; j < b.length; j++) {
        const a1 = a[i - 1], a2 = a[i], b1 = b[j - 1], b2 = b[j];
        const ah = Math.abs(a1.y - a2.y) < 0.01, bh = Math.abs(b1.y - b2.y) < 0.01;
        if (ah === bh) continue;
        const h = ah ? { y: a1.y, x0: Math.min(a1.x, a2.x), x1: Math.max(a1.x, a2.x) } : { y: b1.y, x0: Math.min(b1.x, b2.x), x1: Math.max(b1.x, b2.x) };
        const v = ah ? { x: b1.x, y0: Math.min(b1.y, b2.y), y1: Math.max(b1.y, b2.y) } : { x: a1.x, y0: Math.min(a1.y, a2.y), y1: Math.max(a1.y, a2.y) };
        if (v.x > h.x0 + 0.01 && v.x < h.x1 - 0.01 && h.y > v.y0 + 0.01 && h.y < v.y1 - 0.01) return true;
      }
    }
    return false;
  }

  function getWireRoutes() {
    const sig = wireSignature();
    if (S.wireCache && S.wireCache.sig === sig) return S.wireCache;
    S.wireCache = buildWireRoutes();
    return S.wireCache;
  }

  function drawBoard(ctx) {
    const p = S.project, w = p.w, h = p.h;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 2.2; ctx.shadowOffsetY = 0.8;
    rr(ctx, 0, 0, w, h, 2.4);
    const grd = ctx.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#0a1d18'); grd.addColorStop(.5, '#071712'); grd.addColorStop(1, '#06130f');
    ctx.fillStyle = grd; ctx.fill();
    ctx.restore();
    // folha de esquema: grade fina de 5 mm e linhas mestras de 25 mm
    if (S.showGrid) {
      ctx.save();
      ctx.beginPath(); rr(ctx, 1, 1, w - 2, h - 2, 2.1); ctx.clip();
      ctx.lineWidth = 0.045;
      ctx.strokeStyle = 'rgba(74, 222, 128, .13)';
      for (let x = 5; x < w; x += 5) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 5; y < h; y += 5) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      ctx.lineWidth = 0.075;
      ctx.strokeStyle = 'rgba(74, 222, 128, .22)';
      for (let x = 25; x < w; x += 25) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 25; y < h; y += 25) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
      ctx.restore();
    }
    // moldura de folha de esquema
    ctx.save();
    rr(ctx, 0.35, 0.35, w - 0.7, h - 0.7, 2.2);
    ctx.strokeStyle = 'rgba(94, 234, 152, .5)'; ctx.lineWidth = 0.22; ctx.stroke();
    ctx.restore();
    // furos de montagem discretos
    [[4, 4], [w - 4, 4], [4, h - 4], [w - 4, h - 4]].forEach(function (pt) {
      ctx.beginPath(); ctx.arc(pt[0], pt[1], 1.35, 0, Math.PI * 2);
      ctx.fillStyle = '#04100c'; ctx.fill();
      ctx.strokeStyle = 'rgba(94, 234, 152, .3)'; ctx.lineWidth = 0.22; ctx.stroke();
    });
    // tarja de identificação, como o cabeçalho de uma folha de esquema
    ctx.fillStyle = 'rgba(134, 239, 172, .5)';
    ctx.font = '1.65px ui-monospace, monospace';
    ctx.fillText('CircuitoLab · ' + p.w + '×' + p.h + ' mm', 6.4, h - 1.15);
  }

  /* ------------------------------------------------------------------ */
  /* fiação visual: rotas ortogonais, trilho GND e pontos de junção      */
  /* ------------------------------------------------------------------ */
  // Prévia do fio em construção: linha ortogonal até o pino sob o cursor
  // (ou até o mouse), com destaque no pino de destino e nome da rede.
  function drawPendingWire(ctx) {
    const a = S.pendingPin;
    if (!a) return;
    const m = S.mouse || { x: a.x, y: a.y };
    const sh = S.sch || { pins: [] };
    let target = null;
    let bestD = 2.8;
    sh.pins.forEach(function (p) {
      if (p.ref === a.ref && String(p.n) === String(a.n)) return;
      const d = Math.hypot(p.x - m.x, p.y - m.y);
      if (d < bestD) { bestD = d; target = p; }
    });
    const end = target ? { x: target.x, y: target.y } : { x: m.x, y: m.y };
    const l1 = [{ x: a.x, y: a.y }, { x: end.x, y: a.y }, { x: end.x, y: end.y }];
    const l2 = [{ x: a.x, y: a.y }, { x: a.x, y: end.y }, { x: end.x, y: end.y }];
    const len = function (pts) { return Math.abs(pts[1].x - a.x) + Math.abs(pts[1].y - a.y); };
    const pts = roundOrtho(len(l1) <= len(l2) ? l1 : l2);
    ctx.save();
    ctx.strokeStyle = 'rgba(34, 211, 238, .9)';
    ctx.lineWidth = 0.22 / Math.max(1, S.cvView.scale / 8);
    ctx.setLineDash([1.1 / Math.max(1, S.cvView.scale / 8), 0.8 / Math.max(1, S.cvView.scale / 8)]);
    ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(a.x, a.y, 1.9 / Math.max(1, S.cvView.scale / 8), 0, Math.PI * 2);
    ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 0.3 / Math.max(1, S.cvView.scale / 8); ctx.stroke();
    if (target) {
      const r = Math.max(target.r || 0.5, Math.max(target.w || 0.8, target.h || 0.8) / 2);
      ctx.beginPath(); ctx.arc(target.x, target.y, r + 0.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 0.28 / Math.max(1, S.cvView.scale / 8); ctx.stroke();
      ctx.fillStyle = 'rgba(34, 211, 238, .95)';
      ctx.font = (1.9 / Math.max(1, S.cvView.scale / 8)) + 'px ui-monospace, monospace';
      ctx.fillText(target.ref + '.' + (target.label || target.n) + (target.net ? ' · ' + target.net : ''), target.x + r + 0.7, target.y - 0.7);
    }
    ctx.restore();
  }

  function wireSignature() {    const p = S.project;
    if (!p) return '';
    const parts = p.parts.map(function (x) {
      return x.ref + x.type + x.x + x.y + x.rot + ':' + (x.value || '') + ':' + (x.color || '');
    }).join('|');
    const nets = p.nets.map(function (n) {
      return n.name + ':' + (n.pins || []).map(function (q) { return q.ref + '.' + q.pin; }).join(',');
    }).join('|');
    return p.w + 'x' + p.h + '#' + parts + '#' + nets;
  }

  function roundOrtho(pts) {
    // remove pontos colineares/duplicados
    const out = [];
    pts.forEach(function (p) {
      if (out.length && Math.abs(out[out.length - 1].x - p.x) < 0.001 && Math.abs(out[out.length - 1].y - p.y) < 0.001) return;
      out.push({ x: p.x, y: p.y });
    });
    for (let i = out.length - 2; i >= 1; i--) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      if ((Math.abs(a.x - b.x) < 0.001 && Math.abs(b.x - c.x) < 0.001) ||
          (Math.abs(a.y - b.y) < 0.001 && Math.abs(b.y - c.y) < 0.001)) out.splice(i, 1);
    }
    return out;
  }

  // Implementação antiga mantida apenas como referência histórica. A vista
  // de circuito usa o esquema novo (buildWireRoutes acima).
  function buildWireRoutesLegacy() {
    const p = S.project, lay = S.layout;
    if (!p || !lay) return { routes: [], gnd: null, sig: '' };
    const W = p.w, H = p.h, cell = 2;
    const nx = Math.max(2, Math.ceil(W / cell)), ny = Math.max(2, Math.ceil(H / cell));
    const occ = new Map();
    const key = function (ix, iy) { return ix + ',' + iy; };
    const mark = function (x, y, net) {
      const ix = clamp(Math.round(x / cell), 0, nx - 1), iy = clamp(Math.round(y / cell), 0, ny - 1);
      const k = key(ix, iy);
      if (!occ.has(k)) occ.set(k, net);
      return k;
    };
    const occupied = function (x, y) {
      const ix = clamp(Math.round(x / cell), 0, nx - 1), iy = clamp(Math.round(y / cell), 0, ny - 1);
      return occ.get(key(ix, iy)) || null;
    };
    // corpos dos componentes como obstáculos (exceto a própria área de pads)
    const bodies = [];
    p.parts.forEach(function (inst) {
      const r = Math.max(inst.part.w, inst.part.h) / 2 + 1.2;
      bodies.push({ x: inst.x, y: inst.y, ref: inst.ref, r: r });
    });
    const bodyHit = function (x, y, ref) {
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        if (b.ref === ref) continue;
        if (Math.abs(b.x - x) < b.r && Math.abs(b.y - y) < b.r) return true;
      }
      return false;
    };
    const safe = function (v, a, b) { return clamp(v, a, b); };
    const segCells = function (a, b) {
      const pts = [];
      const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (cell * 0.7)));
      for (let i = 0; i <= steps; i++) pts.push({ x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps });
      return pts;
    };
    const scorePath = function (pts, ref, net) {
      let score = 0;
      for (let i = 1; i < pts.length; i++) {
        segCells(pts[i - 1], pts[i]).forEach(function (c) {
          const o = occupied(c.x, c.y);
          if (o && o !== net) score += 5;
          if (bodyHit(c.x, c.y, ref)) score += 14;
        });
      }
      // cada curva extra pesa um pouco: preferir caminhos mais retos
      score += Math.max(0, pts.length - 2) * 0.35;
      return score;
    };
    const routes = [];
    const byNet = lay.byNet || {};
    const netNames = Object.keys(byNet).filter(function (n) { return n !== 'GND' && byNet[n].length > 1; });
    // redes de potência e curtas primeiro; sinais por último
    netNames.sort(function (a, b) {
      const pa = powerOfNet(a) ? 0 : 1, pb = powerOfNet(b) ? 0 : 1;
      return pa - pb || byNet[a].length - byNet[b].length;
    });
    netNames.forEach(function (net) {
      const pads = byNet[net].slice();
      if (pads.length < 2) return;
      // árvore mínima local
      const used = pads.map(function () { return false; });
      const edges = [];
      used[0] = true;
      for (let k = 1; k < pads.length; k++) {
        let best = null;
        pads.forEach(function (a, ai) {
          if (!used[ai]) return;
          pads.forEach(function (b, bi) {
            if (used[bi]) return;
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (!best || d < best.d) best = { a: a, b: b, ai: ai, bi: bi, d: d };
          });
        });
        if (!best) break;
        used[best.bi] = true;
        edges.push(best);
      }
      edges.forEach(function (e, ei) {
        const a = e.a, b = e.b;
        if (a.ref === b.ref && Math.hypot(a.x - b.x, a.y - b.y) < 4) return;
        const lanes = [0, 1.6, -1.6, 3.2, -3.2, 5, -5, 7.5, -7.5];
        const cands = [];
        lanes.forEach(function (lane) {
          const mx = safe((a.x + b.x) / 2 + lane, 2, W - 2);
          const my = safe((a.y + b.y) / 2 + lane, 2, H - 2);
          cands.push(roundOrtho([{ x: a.x, y: a.y }, { x: mx, y: a.y }, { x: mx, y: b.y }, { x: b.x, y: b.y }]));
          cands.push(roundOrtho([{ x: a.x, y: a.y }, { x: a.x, y: my }, { x: b.x, y: my }, { x: b.x, y: b.y }]));
        });
        // variantes com o cotovelo em 1/4 e 3/4 do trecho, para desviar de corpos
        [0.25, 0.75].forEach(function (f) {
          const mx = safe(a.x + (b.x - a.x) * f, 2, W - 2);
          const my = safe(a.y + (b.y - a.y) * f, 2, H - 2);
          cands.push(roundOrtho([{ x: a.x, y: a.y }, { x: mx, y: a.y }, { x: mx, y: b.y }, { x: b.x, y: b.y }]));
          cands.push(roundOrtho([{ x: a.x, y: a.y }, { x: a.x, y: my }, { x: b.x, y: my }, { x: b.x, y: b.y }]));
        });
        cands.push(roundOrtho([{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }]));
        cands.push(roundOrtho([{ x: a.x, y: a.y }, { x: a.x, y: b.y }, { x: b.x, y: b.y }]));
        let bestPts = cands[0], bestScore = Infinity;
        cands.forEach(function (pts) {
          const s = scorePath(pts, a.ref, net) + scorePath(pts, b.ref, net) + ei * 0.01;
          if (s < bestScore) { bestScore = s; bestPts = pts; }
        });
        // ocupa todas as células do caminho escolhido (não só os vértices),
        // senão as redes seguintes não enxergam a trilha e cruzam por cima
        bestPts.forEach(function (pt) { mark(pt.x, pt.y, net); });
        for (let k = 1; k < bestPts.length; k++) {
          segCells(bestPts[k - 1], bestPts[k]).forEach(function (c) { mark(c.x, c.y, net); });
        }
        routes.push({ net: net, pts: bestPts, a: a, b: b });
      });
    });

    // GND: trilho inferior + stubs curtos, sempre visível
    const gndPads = byNet.GND || [];
    let gnd = null;
    if (gndPads.length) {
      const railY = clamp(H - 3.2, 2, H - 1.5);
      const x0 = clamp(7, 2.5, W - 4);
      const x1 = clamp(W - 7, x0 + 2, W - 2.5);
      const instByRef = {};
      p.parts.forEach(function (inst) { instByRef[inst.ref] = inst; });
      const stubs = [];
      gndPads.forEach(function (g, i) {
        const inst = instByRef[g.ref];
        const tx = clamp(g.x + (i % 3 - 1) * 0.9, x0, x1);
        const insideBody = inst && Math.abs(g.x - inst.x) < inst.part.w / 2 - 0.2 && Math.abs(g.y - inst.y) < inst.part.h / 2 - 0.2;
        let pts;
        if (insideBody) {
          // sai pela lateral do corpo antes de descer, evitando cruzar o componente
          const left = g.x <= inst.x;
          const ex = clamp(inst.x + (left ? -1 : 1) * (inst.part.w / 2 + 1.4), 2, W - 2);
          pts = roundOrtho([{ x: g.x, y: g.y }, { x: ex, y: g.y }, { x: ex, y: railY }, { x: tx, y: railY }]);
        } else {
          pts = roundOrtho([{ x: g.x, y: g.y }, { x: g.x, y: railY }, { x: tx, y: railY }]);
        }
        stubs.push({ pad: g, pts: pts });
        mark(g.x, g.y, 'GND'); mark(tx, railY, 'GND');
      });
      mark((x0 + x1) / 2, railY, 'GND');
      gnd = { railY: railY, x0: x0, x1: x1, stubs: stubs };
    }
    return { routes: routes, gnd: gnd, sig: wireSignature() };
  }

  function getWireRoutesLegacy() {
    const sig = wireSignature();
    if (S.wireCache && S.wireCache.sig === sig) return S.wireCache;
    S.wireCache = buildWireRoutesLegacy();
    return S.wireCache;
  }

  function drawWirePath(ctx, pts) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }

  function pointOnWire(p, a, b, tol) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y) < tol;
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
    if (t <= 0.02 || t >= 0.98) return false;
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) < tol;
  }

  // Pontos de junção de esquema: só onde três ou mais fios se encontram
  // (derivação em T) ou onde a ponta de um fio cai sobre outro fio DA MESMA
  // rede. Dois fios de redes diferentes que se cruzam NÃO são conexão e não
  // recebem bolinha — é só o desenho passando por cima.
  function wireJunctions(routes) {
    const map = new Map();
    const key = function (p) { return Math.round(p.x * 20) + ',' + Math.round(p.y * 20); };
    const addAt = function (p, net) {
      const k = key(p);
      if (!map.has(k)) map.set(k, { x: p.x, y: p.y, n: 0, nets: [], routes: {} });
      const v = map.get(k);
      v.n++;
      if (v.nets.indexOf(net) < 0) v.nets.push(net);
    };
    routes.forEach(function (r) {
      r.pts.forEach(function (p) { addAt(p, r.net); });
    });
    const out = [];
    map.forEach(function (v) {
      if (v.n >= 3 && v.nets.length === 1) out.push(v);
    });
    routes.forEach(function (r) {
      r.pts.forEach(function (p) {
        const onOther = routes.some(function (q) {
          if (q.net === r.net) return false;
          for (let i = 1; i < q.pts.length; i++) {
            const a = q.pts[i - 1], b = q.pts[i];
            // ponto sobre o meio de um trecho de OUTRA rede: é cruzamento
            if ((Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01) &&
                pointOnWire(p, a, b, 0.22)) return true;
          }
          return false;
        });
        if (onOther) return;
        for (let i = 1; i < r.pts.length; i++) {
          if (pointOnWire(p, r.pts[i - 1], r.pts[i], 0.22)) {
            if (!out.some(function (q) { return Math.hypot(q.x - p.x, q.y - p.y) < 0.3; })) {
              out.push({ x: p.x, y: p.y, n: 2, nets: [r.net] });
            }
            break;
          }
        }
      });
    });
    return out;
  }

  function drawWires(ctx) {
    if (!S.layout) return;
    const wr = getWireRoutes();
    const liveWires = '#4ade80', powerWires = '#86efac', junctionCol = '#4ade80';

    // feixe de laser (quando houver emissor e receptor posicionados)
    const lasers = S.project.parts.filter(function (i) { return i.part.model && i.part.model.kind === 'laser'; });
    const receivers = S.project.parts.filter(function (i) { return i.part.model && i.part.model.kind === 'laser_rx'; });
    if (lasers.length && receivers.length) {
      const beam = S.env.beam === undefined ? 100 : Number(S.env.beam);
      lasers.forEach(function (lz) {
        receivers.forEach(function (rx) {
          ctx.save();
          ctx.strokeStyle = 'rgba(248, 113, 113, ' + (beam > 40 ? 0.85 : 0.22) + ')';
          ctx.lineWidth = beam > 40 ? 0.28 : 0.14;
          if (beam <= 40) ctx.setLineDash([0.7, 0.7]);
          ctx.beginPath(); ctx.moveTo(lz.x, lz.y); ctx.lineTo(rx.x, rx.y); ctx.stroke();
          ctx.restore();
        });
      });
    }

    // GND: barramento verde fino + símbolo de terra (haste e três barras)
    if (wr.gnd) {
      const g = wr.gnd;
      const gsel = S.selectedNet === 'GND';
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = gsel ? '#22d3ee' : '#22c55e';
      ctx.lineWidth = gsel ? 0.46 : 0.34;
      ctx.beginPath(); ctx.moveTo(g.x0, g.railY); ctx.lineTo(g.x1, g.railY); ctx.stroke();
      g.stubs.forEach(function (s) {
        ctx.lineWidth = gsel ? 0.4 : 0.3;
        drawWirePath(ctx, s.pts);
      });
      // símbolo de terra elétrico: haste vertical + 3 barras decrescentes.
      const gx = g.x1 - 2.2, gy = g.railY;
      ctx.strokeStyle = gsel ? '#a5f3fc' : '#86efac'; ctx.lineWidth = 0.24;
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx, gy + 1.05); ctx.stroke();
      [[1.05, 1.75], [1.55, 1.1], [2.05, 0.55]].forEach(function (b) {
        ctx.beginPath(); ctx.moveTo(gx - b[1], gy + b[0]); ctx.lineTo(gx + b[1], gy + b[0]); ctx.stroke();
      });
      // junções T entre stub e barramento
      ctx.fillStyle = gsel ? '#67e8f9' : '#4ade80';
      g.stubs.forEach(function (s) {
        const e = s.pts[s.pts.length - 1];
        ctx.beginPath(); ctx.arc(e.x, e.y, 0.4, 0, Math.PI * 2); ctx.fill();
      });
      ctx.font = 'bold 1.6px ui-monospace, monospace';
      ctx.fillStyle = gsel ? '#a5f3fc' : 'rgba(134, 239, 172, .95)';
      ctx.textAlign = 'right';
      ctx.fillText('GND · ' + (S.layout.byNet.GND || []).length + ' pinos', g.x1 - 0.4, g.railY - 1.1);
      ctx.textAlign = 'left';
      ctx.restore();
    }

    // demais redes: fios finos de esquema, todos no mesmo verde, com rótulo
    wr.routes.forEach(function (r) {
      const power = powerOfNet(r.net);
      const sel = S.selectedNet === r.net;
      const v = netVolt(r.net);
      const live = S.running || v > 0.2;
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = sel ? '#22d3ee' : (power ? powerWires : liveWires);
      ctx.globalAlpha = sel ? 1 : (power ? 1 : .92);
      ctx.lineWidth = sel ? 0.46 : (power ? 0.36 : 0.3);
      drawWirePath(ctx, r.pts);
      // rótulo de rede, como +12V / PWM no esquema
      const showLabel = S.showLabels && S.cvView.scale > 2.2 && (power || sel || S.selectedNet === null);
      if (showLabel && r.net.length <= 14) {
        let best = 0, bi = 1;
        for (let i = 1; i < r.pts.length; i++) {
          const l = Math.hypot(r.pts[i].x - r.pts[i - 1].x, r.pts[i].y - r.pts[i - 1].y);
          if (l > best) { best = l; bi = i; }
        }
        if (best > 4) {
          const mx = (r.pts[bi].x + r.pts[bi - 1].x) / 2, my = (r.pts[bi].y + r.pts[bi - 1].y) / 2;
          ctx.font = 'bold 1.5px ui-monospace, monospace';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const tw = ctx.measureText(r.net).width + 1.4;
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(4, 18, 12, .92)';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(mx - tw / 2, my - 1.02, tw, 2.0, 0.35);
          else ctx.rect(mx - tw / 2, my - 1.02, tw, 2.0);
          ctx.fill();
          ctx.strokeStyle = sel ? 'rgba(34, 211, 238, .7)' : 'rgba(74, 222, 128, .45)';
          ctx.lineWidth = 0.08; ctx.stroke();
          ctx.fillStyle = sel ? '#a5f3fc' : '#86efac';
          ctx.fillText(r.net, mx, my + 0.03);
        }
      }
      ctx.restore();
    });

    // pontos de junção (T) por cima de todos os fios
    const juncs = wireJunctions(wr.routes);
    ctx.save();
    ctx.fillStyle = S.selectedNet ? '#67e8f9' : junctionCol;
    juncs.forEach(function (j) {
      ctx.beginPath(); ctx.arc(j.x, j.y, 0.46, 0, Math.PI * 2); ctx.fill();
    });
    ctx.restore();
  }

  function partPads(ref) {
    if (!S.layout) return [];
    return S.layout.pads.filter(function (p) { return p.ref === ref; });
  }

  // Converte o id do pad (ex.: 2, R5) no nome lógico do pino (K, IO4),
  // para que o DSL gerado pela interface use a mesma nomenclatura do parser.
  function padPinName(ref, padId) {
    const inst = partById(ref);
    const pins = inst && inst.part && inst.part.pins;
    if (!pins) return padId;
    const keys = Object.keys(pins);
    let found = null;
    for (let i = 0; i < keys.length; i++) {
      const arr = Array.isArray(pins[keys[i]]) ? pins[keys[i]] : [pins[keys[i]]];
      for (let j = 0; j < arr.length; j++) {
        // último nome que cobre o pad vence: é o alias explícito (VCC, GND),
        // que é o nome que o usuário vê no esquema e clica.
        if (String(arr[j]).toUpperCase() === String(padId).toUpperCase()) found = keys[i];
      }
    }
    return found || padId;
  }

  function drawParts(ctx) {
    const order = S.project.parts.slice().sort(function (a, b) { return a.y - b.y; });
    order.forEach(function (inst) { drawPart(ctx, inst); });
    order.forEach(function (inst) { drawPartPads(ctx, inst); });
  }

  function drawPart(ctx, inst) {
    const tel = (S.result && S.result.tel && S.result.tel[inst.ref]) || {};
    const model = inst.part.model || {};
    const kind = model.kind;
    const w = inst.part.w, h = inst.part.h;
    const color = LED_COLORS[inst.color] || LED_COLORS[(inst.value || '').toLowerCase()] || '#ff3b30';
    ctx.save();
    ctx.translate(inst.x, inst.y);
    ctx.rotate(inst.rot * Math.PI / 180);
    // sombra
    const radialCap = kind === 'capacitor' && /radial/i.test(inst.part.pkg || '');
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 1.1; ctx.shadowOffsetY = 0.5;
    if (radialCap) {
      ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) / 2, 0, Math.PI * 2);
    } else {
      rr(ctx, -w / 2, -h / 2, w, h, Math.min(1.2, w / 6));
    }
    ctx.fillStyle = CAT_COLORS[inst.part.cat] || '#1a2430'; ctx.fill();
    ctx.restore();

    if (kind === 'mcu') drawMcu(ctx, inst, w, h, tel);
    else if (kind === 'led') drawLed(ctx, inst, w, h, color, tel);
    else if (kind === 'rgb_led') drawRgb(ctx, inst, w, h, tel);
    else if (kind === 'ws2812') drawWs2812(ctx, inst, w, h, tel);
    else if (kind === 'motor') drawMotor(ctx, inst, w, h, tel, false);
    else if (kind === 'fan') drawMotor(ctx, inst, w, h, tel, true);
    else if (kind === 'servo') drawServo(ctx, inst, w, h, tel);
    else if (kind === 'relay') drawRelay(ctx, inst, w, h, tel);
    else if (kind === 'buzzer') drawBuzzer(ctx, inst, w, h, tel);
    else if (kind === 'speaker') drawSpeaker(ctx, inst, w, h, tel);
    else if (kind === 'display') drawDisplay(ctx, inst, w, h);
    // símbolos esquemáticos vêm antes de "power": capacitores eletrolíticos,
    // fusíveis e pontes pertencem à categoria power mas têm símbolo próprio.
    else if (kind === 'resistor' || kind === 'capacitor' || kind === 'inductor' ||
             kind === 'diode' || kind === 'zener' || kind === 'fuse' || kind === 'mov') drawPassive(ctx, inst, w, h);
    else if (kind === 'npn' || kind === 'pnp' || kind === 'nmos' || kind === 'pmos' || kind === 'igbt') drawTransistor(ctx, inst, w, h, kind);
    else if (kind === 'bridge') drawBridge(ctx, inst, w, h);
    else if (kind === 'vsrc' || kind === 'charger' || kind === 'ac_source' || kind === 'acdc' ||
             kind === 'solar' || kind === 'buck' || kind === 'boost' || kind === 'ldo' ||
             inst.part.cat === 'power') drawPower(ctx, inst, w, h, tel);
    else if (kind === 'ldr') drawLdr(ctx, inst, w, h);
    else if (kind === 'ntc') drawPassive(ctx, inst, w, h);
    else if (kind === 'pot') drawPot(ctx, inst, w, h);
    else if (kind === 'button' || kind === 'switch') drawButton(ctx, inst, w, h);
    else if (kind === 'sensor') drawSensor(ctx, inst, w, h, tel);
    else if (inst.part.cat === 'connector') drawConnector(ctx, inst, w, h);
    else if (kind === 'transformer') drawTransformer(ctx, inst, w, h);
    else if (inst.part.cat === 'passive') drawPassive(ctx, inst, w, h);

    // seleção
    if (S.selected === inst.ref) {
      ctx.save();
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 0.3; ctx.setLineDash([1.2, 0.9]);
      rr(ctx, -w / 2 - 0.9, -h / 2 - 0.9, w + 1.8, h + 1.8, 1.4); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();

    if (S.showLabels && S.cvView.scale > 1.4) {
      ctx.save();
      ctx.fillStyle = 'rgba(224, 246, 255, .9)';
      ctx.font = '2.1px ui-monospace, monospace';
      const lx = inst.x - w / 2, ly = inst.y - h / 2 - 0.9;
      // ref + valor na mesma linha: evita que o texto caia sobre o símbolo
      let label = inst.ref;
      if (inst.value) label += ' · ' + String(inst.value).slice(0, 16);
      ctx.fillText(label, lx, ly);
      ctx.restore();
    }
  }

  function pinDots(ctx, inst, labelColor) {
    partPads(inst.ref).forEach(function (p) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(p.r || 0.6, Math.max(p.w, p.h) / 2), 0, Math.PI * 2);
      ctx.fillStyle = '#c9953c'; ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 0.1; ctx.stroke();
    });
  }

  function drawPartPads(ctx, inst) {
    const pads = partPads(inst.ref);
    pads.forEach(function (p) {
      const w = Math.max(0.35, p.w || 0.8), h = Math.max(0.35, p.h || 0.8);
      ctx.save();
      if (p.shape === 'rect') {
        ctx.beginPath(); ctx.rect(p.x - w / 2, p.y - h / 2, w, h);
      } else {
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(p.r || 0.5, Math.max(w, h) / 2), 0, Math.PI * 2);
      }
      ctx.fillStyle = p.drill ? '#b9852f' : '#d3a24a'; ctx.fill();
      if (p.drill) {
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.25, p.drill / 2), 0, Math.PI * 2);
        ctx.fillStyle = '#04080c'; ctx.fill();
      }
      ctx.restore();
    });
    const hover = S.hover && S.hover.pad;
    if (hover && hover.ref === inst.ref) {
      ctx.save();
      ctx.strokeStyle = S.pendingPin && S.pendingPin.ref === inst.ref && S.pendingPin.n === hover.n ? '#fbbf24' : '#22d3ee';
      ctx.lineWidth = 0.25;
      ctx.beginPath(); ctx.arc(hover.x, hover.y, Math.max(hover.r || 0.6, 1.4), 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    if (S.wiring) {
      pads.forEach(function (p) {
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, ' + (0.25 + 0.2 * Math.sin(performance.now() / 300)) + ')';
        ctx.lineWidth = 0.18;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(p.r || 0.6, 1.2), 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      });
      if (S.pendingPin) {
        ctx.save();
        ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = 0.3;
        ctx.beginPath(); ctx.arc(S.pendingPin.x, S.pendingPin.y, 1.9, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawMcu(ctx, inst, w, h, tel) {
    const model = inst.part.model || {};
    const isEsp = /ESP/.test(model.family || '') || /ESP/.test(inst.type);
    // corpo
    rr(ctx, -w / 2 + 1, -h / 2 + 1.6, w - 2, h - 3.2, 0.9);
    ctx.fillStyle = '#0a0f14'; ctx.fill();
    ctx.strokeStyle = '#26303a'; ctx.lineWidth = 0.18; ctx.stroke();
    // módulo blindado
    rr(ctx, -w / 2 + 3.2, -h / 2 + 4.4, w - 6.4, Math.min(h * 0.32, 12), 0.5);
    ctx.fillStyle = '#1b2229'; ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, .25)'; ctx.stroke();
    ctx.fillStyle = 'rgba(148, 163, 184, .32)';
    ctx.font = '1.35px ui-monospace, monospace';
    ctx.fillText(isEsp ? 'ESP32' : (model.family || 'MCU'), -w / 2 + 3.7, -h / 2 + 6.2);
    // antena
    ctx.strokeStyle = 'rgba(203, 213, 225, .55)'; ctx.lineWidth = 0.22;
    ctx.beginPath();
    const ax = w / 2 - 5, ay = -h / 2 + 2.3;
    ctx.moveTo(ax, ay);
    for (let i = 0; i < 4; i++) { ctx.lineTo(ax + (i % 2 ? 0.8 : 0), ay + i * 0.55); }
    ctx.stroke();
    // USB
    const usbY = -h / 2 + 1.9;
    rr(ctx, -2.7, usbY - 0.4, 5.4, 2.2, 0.25);
    ctx.fillStyle = '#8b97a5'; ctx.fill();
    ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 0.1; ctx.stroke();
    // botões
    [['EN', -w / 2 + 4.2], ['BOOT', -w / 2 + 9]].forEach(function (b) {
      rr(ctx, b[1] - 1.1, -h / 2 + 12.2, 2.2, 1.5, 0.2);
      ctx.fillStyle = '#334155'; ctx.fill();
    });
    // LED de power
    ctx.beginPath(); ctx.arc(w / 2 - 3, -h / 2 + 12.5, 0.65, 0, Math.PI * 2);
    ctx.fillStyle = tel.powered ? '#4ade80' : '#1f2937';
    if (tel.powered) { ctx.shadowColor = '#4ade80'; ctx.shadowBlur = 2; }
    ctx.fill(); ctx.shadowBlur = 0;
    // serigrafia
    ctx.fillStyle = 'rgba(226, 232, 240, .5)';
    ctx.font = '1.15px ui-monospace, monospace';
    ctx.fillText(inst.ref, -w / 2 + 3.6, h / 2 - 2.2);
  }

  function drawLed(ctx, inst, w, h, color, tel) {
    const b = clamp(tel.brightness === undefined ? 0 : tel.brightness, 0, 1.4);
    ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = b > 0.03 ? color : '#3b1414';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 0.15; ctx.stroke();
    if (b > 0.03) {
      const grd = ctx.createRadialGradient(0, 0, 0.2, 0, 0, 5.5 + b * 3.5);
      grd.addColorStop(0, color); grd.addColorStop(.35, hexA(color, .5)); grd.addColorStop(1, hexA(color, 0));
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // símbolo de LED (diodo + setas) na parte de cima da cápsula,
    // acima dos pads — assim o desenho não fica escondido pelos terminais
    drawLedSymbol(ctx, inst, w, h);
    // base
    ctx.fillStyle = 'rgba(255,255,255,.1)';
    ctx.fillRect(-w / 2 + 0.4, h / 2 - 0.9, w - 0.8, 0.9);
  }

  function drawLedSymbol(ctx, inst, w, h) {
    const pa = pinPad(inst, 'A') || { x: -w * 0.25, y: 0 };
    const pk = pinPad(inst, 'K') || { x: w * 0.25, y: 0 };
    const dir = pk.x >= pa.x ? 1 : -1;
    const sw = Math.min(w * 0.44, 2.3);
    const dh = Math.min(h * 0.2, 1.0);
    const baseX = -dir * sw / 2, barX = dir * sw / 2;
    const oy = -h * 0.16;
    ctx.save();
    ctx.translate(0, oy);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(0.16, Math.min(0.3, w * 0.055));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = 0.95;
    symLead(ctx, baseX, 0, pa.x, -oy);
    symLead(ctx, barX, 0, pk.x, -oy);
    ctx.beginPath();
    ctx.moveTo(baseX, -dh); ctx.lineTo(baseX, dh); ctx.lineTo(barX, 0); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(barX, -dh); ctx.lineTo(barX, dh); ctx.stroke();
    // duas setas de emissão, paralelas, saindo para cima e para a direita
    for (let k = 0; k < 2; k++) {
      const ax = -sw * 0.34 + k * 0.62;
      const ay = -dh - 0.1 - k * 0.18;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + 0.42, ay - 0.42); ctx.stroke();
      symArrow(ctx, ax + 0.42, ay - 0.42, -Math.PI / 4, 0.22);
    }
    ctx.restore();
  }

  function drawRgb(ctx, inst, w, h, tel) {
    const b = clamp(tel.brightness || 0, 0, 1.3);
    const cols = ['#ff3b30', '#3dff8b', '#3b82f6'];
    cols.forEach(function (c, i) {
      ctx.beginPath();
      ctx.arc(-w * 0.24 + i * w * 0.24, 0, Math.min(w, h) * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = b > .03 ? c : '#2a2a2a'; ctx.fill();
      if (b > .03) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createRadialGradient(-w * 0.24 + i * w * 0.24, 0, 0.1, -w * 0.24 + i * w * 0.24, 0, 5);
        g.addColorStop(0, hexA(c, .8)); g.addColorStop(1, hexA(c, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(-w * 0.24 + i * w * 0.24, 0, 5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    });
  }

  function drawWs2812(ctx, inst, w, h, tel) {
    const b = clamp(tel.brightness || 0, 0, 1.3);
    ctx.fillStyle = '#111827'; ctx.fillRect(-w / 2 + 0.5, -h / 2 + 0.5, w - 1, h - 1);
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 4);
    g.addColorStop(0, hexA('#a78bfa', b > .03 ? .95 : 0));
    g.addColorStop(1, hexA('#a78bfa', 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // Rotação só quando energizado: motores usam o ângulo integrado pelo solver
  // (para em 0 rpm); ventoinhas giram apenas com tensão/corrente aplicada.
  function motorAngle(tel, isFan) {
    const t = tel || {};
    if (isFan) {
      const i = Math.abs(t.i || 0);
      if (i < 0.01) return t.angle || 0;
      const spd = Math.max(0.15, Math.min(1, i / 0.25));
      return (t.angle || 0) + performance.now() * spd / 420;
    }
    return t.angle || 0;
  }

  function drawMotor(ctx, inst, w, h, tel, isFan) {
    const r = Math.min(w, h) * 0.42;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = isFan ? '#1f2937' : '#374151'; ctx.fill();
    ctx.strokeStyle = '#111827'; ctx.lineWidth = 0.4; ctx.stroke();
    const ang = motorAngle(tel, isFan);
    ctx.save(); ctx.rotate(ang);
    if (isFan) {
      for (let i = 0; i < 5; i++) {
        ctx.rotate(Math.PI * 2 / 5);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(r * 0.72, -r * 0.42, r * 0.92, 0);
        ctx.quadraticCurveTo(r * 0.72, r * 0.3, 0, 0);
        ctx.fillStyle = 'rgba(203, 213, 225, .45)'; ctx.fill();
      }
    } else {
      for (let i = 0; i < 3; i++) {
        ctx.rotate(Math.PI * 2 / 3);
        ctx.beginPath(); ctx.moveTo(-r * 0.68, 0); ctx.lineTo(r * 0.68, 0);
        ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.5; ctx.stroke();
      }
    }
    ctx.beginPath(); ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = '#0b1117'; ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(226,232,240,.6)'; ctx.font = '1.3px ui-monospace, monospace';
    ctx.fillText(isFan ? 'FAN' : 'M', -3.2, -r - 0.8);
  }

  function drawServo(ctx, inst, w, h, tel) {
    rr(ctx, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, 0.7);
    ctx.fillStyle = '#1e3a5f'; ctx.fill();
    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 0.2; ctx.stroke();
    ctx.fillStyle = '#0ea5e9';
    ctx.fillRect(-w / 2 + 1.7, -h / 2 + 1.8, w - 3.4, 2.4);
    const angle = S.servoAngle === undefined ? 0 : S.servoAngle;
    ctx.save();
    ctx.translate(w * 0.18, 0);
    ctx.rotate((angle - 90) * Math.PI / 180);
    rr(ctx, 0, -0.8, w * 0.36, 1.6, 0.6);
    ctx.fillStyle = '#f8fafc'; ctx.fill();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 0.12; ctx.stroke();
    ctx.restore();
    ctx.beginPath(); ctx.arc(w * 0.18, 0, 1.2, 0, Math.PI * 2); ctx.fillStyle = '#0f172a'; ctx.fill();
    ctx.fillStyle = 'rgba(226,232,240,.7)'; ctx.font = '1.2px ui-monospace, monospace';
    ctx.fillText(Math.round(angle) + '°', -w / 2 + 1.5, h / 2 - 1.2);
  }

  function drawRelay(ctx, inst, w, h, tel) {
    rr(ctx, -w / 2 + 1.4, -h / 2 + 1.2, w - 2.8, h - 2.4, 1);
    ctx.fillStyle = '#1d4ed8'; ctx.fill();
    ctx.strokeStyle = '#1e3a8a'; ctx.lineWidth = 0.2; ctx.stroke();
    ctx.fillStyle = 'rgba(226,232,240,.75)';
    ctx.font = '1.6px ui-monospace, monospace';
    ctx.fillText('RELE', -w / 2 + 3.4, -h / 2 + 4.2);
    // contatos
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-w / 2 + 2.4, h / 2 - 6.2, w - 4.8, 3.2);
    ctx.fillStyle = '#e2e8f0';
    [0.25, 0.5, 0.75].forEach(function (f) { ctx.fillRect(-w / 2 + 2.4 + (w - 4.8) * f - 0.5, h / 2 - 6.2, 1, 3.2); });
    // led
    ctx.beginPath(); ctx.arc(w / 2 - 5, -h / 2 + 4, 0.9, 0, Math.PI * 2);
    ctx.fillStyle = tel.energized ? '#ef4444' : '#3f1d1d';
    if (tel.energized) { ctx.shadowColor = '#ef4444'; ctx.shadowBlur = 2.5; }
    ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(226,232,240,.6)'; ctx.font = '1.1px ui-monospace, monospace';
    ctx.fillText(tel.energized ? 'ON' : 'OFF', w / 2 - 6.8, -h / 2 + 6.2);
  }

  function drawBuzzer(ctx, inst, w, h, tel) {
    const r = Math.min(w, h) * 0.38;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = '#111827'; ctx.fill();
    ctx.strokeStyle = '#334155'; ctx.lineWidth = 0.25; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 0.25; ctx.stroke();
    if (tel.active) {
      const t = performance.now() / 160;
      ctx.save(); ctx.strokeStyle = 'rgba(251, 191, 36, .55)'; ctx.lineWidth = 0.2;
      for (let i = 0; i < 3; i++) {
        const rr2 = r * (1.25 + i * 0.32 + (t % 1) * 0.16);
        ctx.beginPath(); ctx.arc(0, 0, rr2, -0.9, 0.9); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, rr2, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawSpeaker(ctx, inst, w, h, tel) {
    const r = Math.min(w, h) * 0.46;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = '#1f2937'; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2); ctx.strokeStyle = '#475569'; ctx.lineWidth = 0.3; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2); ctx.fillStyle = '#0b1117'; ctx.fill();
  }

  function displayData(inst) {
    const type = /LCD/.test(inst.type) ? 'lcd' : 'oled';
    for (let i = 0; i < S.runtimes.length; i++) {
      const d = S.runtimes[i].displays || {};
      const key = Object.keys(d).filter(function (k) { return d[k].type === type; })[0];
      if (key) return d[key];
    }
    return null;
  }

  function drawDisplay(ctx, inst, w, h) {
    const isLcd = /LCD/.test(inst.type);
    rr(ctx, -w / 2 + 1.2, -h / 2 + 1.2, w - 2.4, h - 3.2, 0.6);
    ctx.fillStyle = isLcd ? '#9ca36a' : '#05080c'; ctx.fill();
    ctx.strokeStyle = '#1f2937'; ctx.lineWidth = 0.2; ctx.stroke();
    ctx.save();
    rr(ctx, -w / 2 + 2, -h / 2 + 2, w - 4, h - 5, 0.4); ctx.clip();
    const d = displayData(inst);
    const lines = d ? d.lines : (isLcd ? ['CircuitoLab', 'LCD 16x2'] : ['CircuitoLab', 'OLED SSD1306', 'aguardando firmware']);
    const cols = isLcd ? 16 : 21;
    const rows = isLcd ? 2 : 8;
    const fs = Math.min((h - 5) / rows * 1.35, (w - 4) / cols * 1.55);
    ctx.font = fs.toFixed(2) + 'px ui-monospace, monospace';
    ctx.fillStyle = isLcd ? '#1a2e05' : '#7dd3fc';
    if (!isLcd) { ctx.shadowColor = 'rgba(56,189,248,.8)'; ctx.shadowBlur = 0.8; }
    for (let i = 0; i < rows; i++) {
      ctx.fillText(String(lines[i] || '').slice(0, cols), -w / 2 + 2.2, -h / 2 + 2 + fs * (i + 0.9));
    }
    ctx.restore();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(226,232,240,.5)'; ctx.font = '1px ui-monospace, monospace';
    ctx.fillText(inst.ref, -w / 2 + 1.6, h / 2 - 0.4);
  }

  function drawPower(ctx, inst, w, h, tel) {
    const isUsb = /USB/.test(inst.type);
    const isBatt = /BATTERY/.test(inst.type);
    const isTransf = /TRANSFORMER/.test(inst.type);
    const isPsu = /PSU/.test(inst.type);
    if (isUsb) {
      ctx.fillStyle = '#94a3b8';
      rr(ctx, -w / 2 + 1, -h / 2 + 1.4, w - 2, h - 2.8, 1.1); ctx.fill();
      ctx.fillStyle = '#0f172a';
      rr(ctx, -w / 2 + 2, -h / 2 + 2.4, w - 4, h - 4.8, 0.8); ctx.fill();
      ctx.fillStyle = '#64748b';
      rr(ctx, -2.2, -0.7, 4.4, 1.4, 0.7); ctx.fill();
    } else if (isBatt) {
      rr(ctx, -w / 2 + 1, -h / 2 + 2, w - 2, h - 4, 0.8);
      ctx.fillStyle = '#1e293b'; ctx.fill();
      for (let i = 0; i < 3; i++) {
        rr(ctx, -w / 2 + 4 + i * (w / 3.4), -h / 2 + 3.5, w / 4.2, h - 7, 0.4);
        ctx.fillStyle = i === 0 ? '#22c55e' : '#475569'; ctx.fill();
      }
      ctx.fillStyle = '#fbbf24'; ctx.fillRect(w / 2 - 1.6, -1.2, 1.1, 2.4);
    } else if (isTransf) {
      ctx.fillStyle = '#2f3b4a';
      rr(ctx, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, 1); ctx.fill();
      ctx.strokeStyle = '#c9953c'; ctx.lineWidth = 0.5;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(-w * 0.22, -h * 0.06, 3 + i * 1.1, -1.2, 1.2); ctx.stroke();
      }
      for (let i = 0; i < 4; i++) {
        ctx.beginPath(); ctx.arc(w * 0.22, -h * 0.06, 3 + i * 1.1, -1.2, 1.2); ctx.stroke();
      }
    } else if (isPsu) {
      ctx.fillStyle = '#111827';
      rr(ctx, -w / 2 + 0.7, -h / 2 + 0.7, w - 1.4, h - 1.4, 0.7); ctx.fill();
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 0.15; ctx.stroke();
      ctx.fillStyle = '#1f2937'; ctx.fillRect(-w / 2 + 1.4, -h / 2 + 1.4, w - 2.8, h * 0.38);
      ctx.fillStyle = '#34d399'; ctx.font = '1.3px ui-monospace, monospace';
      ctx.fillText(/12/.test(inst.type) ? '12V' : '5V', -w / 2 + 1.8, -h / 2 + 3);
      ctx.fillStyle = '#c9953c';
      ctx.fillRect(-w / 2 + 3, h / 2 - 2.6, 2, 1.2); ctx.fillRect(w / 2 - 5, h / 2 - 2.6, 2, 1.2);
      ctx.fillStyle = '#64748b'; ctx.font = '1px ui-monospace, monospace';
      ctx.fillText('+  -', -w / 2 + 3.2, h / 2 - 0.9);
    } else {
      ctx.strokeStyle = 'rgba(148,163,184,.25)'; ctx.strokeRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2);
    }
  }

  function drawLdr(ctx, inst, w, h) {
    // substrato do fotoresistor + símbolo de resistor com setas de luz
    ctx.fillStyle = '#d9c38a'; rr(ctx, -w / 2 + 0.7, -h / 2 + 0.7, w - 1.4, h - 1.4, 0.5); ctx.fill();
    const g = twoPinGeom(inst);
    if (!g) return;
    ctx.save();
    ctx.translate(g.cx, g.cy); ctx.rotate(g.ang);
    const span = g.len, sw = Math.min(span * 0.72, Math.max(1.0, w * 0.6));
    const amp = Math.max(0.2, Math.min(0.6, h * 0.24));
    ctx.strokeStyle = '#3f2f0e'; ctx.lineWidth = 0.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-span / 2, 0); ctx.lineTo(-sw / 2, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(sw / 2, 0); ctx.lineTo(span / 2, 0); ctx.stroke();
    symZigzag(ctx, -sw / 2, sw / 2, amp);
    // duas setas de luz chegando por cima
    for (let k = 0; k < 2; k++) {
      const ox = -sw * 0.18 + k * 0.65;
      ctx.beginPath(); ctx.moveTo(ox, -h * 0.42); ctx.lineTo(ox + 0.55, -h * 0.16); ctx.stroke();
      symArrow(ctx, ox + 0.55, -h * 0.16, Math.atan2(h * 0.26, 0.55), 0.28);
    }
    ctx.restore();
  }

  function drawPot(ctx, inst, w, h) {
    // potenciômetro: resistor entre A e B, com seta do cursor (W) no meio
    const pads = inst.part.pads || [];
    const pa = pinPad(inst, 'A') || pads[0];
    const pb = pinPad(inst, 'B') || pads[pads.length - 1];
    const pw = pinPad(inst, 'W') || pads[Math.floor(pads.length / 2)];
    const pos = clamp(S.env.pot === undefined ? 0.5 : Number(S.env.pot), 0, 1);
    const railY = -h * 0.16;
    const x0 = (pa ? pa.x : -w * 0.32) + 0.9;
    const x1 = (pb ? pb.x : w * 0.32) - 0.9;
    const amp = Math.max(0.28, Math.min(0.62, h * 0.12));
    ctx.save();
    ctx.strokeStyle = '#e6f2ff'; ctx.lineWidth = 0.2;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (pa) {
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pa.x, railY); ctx.lineTo(x0, railY); ctx.stroke();
    }
    if (pb) {
      ctx.beginPath(); ctx.moveTo(pb.x, pb.y); ctx.lineTo(pb.x, railY); ctx.lineTo(x1, railY); ctx.stroke();
    }
    ctx.save(); ctx.translate(0, railY); symZigzag(ctx, x0, x1, amp); ctx.restore();
    // cursor: haste do pino W até o meio do resistor, com seta
    const wx = pw ? pw.x : 0;
    const wy = pw ? pw.y : h * 0.3;
    const targetY = railY + amp + 0.15;
    ctx.beginPath(); ctx.moveTo(wx, wy); ctx.lineTo(wx, targetY + 0.35); ctx.stroke();
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.moveTo(wx, targetY - 0.18); ctx.lineTo(wx - 0.3, targetY + 0.35); ctx.lineTo(wx + 0.3, targetY + 0.35); ctx.closePath(); ctx.fill();
    // posição do cursor no resistor (indicador visual)
    const cx = x0 + (x1 - x0) * pos;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath(); ctx.arc(cx, railY, 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(226,232,240,.65)'; ctx.font = '1px ui-monospace, monospace';
    ctx.fillText(Math.round(pos * 100) + '%', -w / 2 + 1.1, h / 2 - 1);
  }

  function drawButton(ctx, inst, w, h) {
    ctx.fillStyle = '#111827'; rr(ctx, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, 0.8); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#475569'; ctx.fill();
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.15; ctx.stroke();
  }

  function drawSensor(ctx, inst, w, h, tel) {
    // PCB azul + elemento
    ctx.fillStyle = '#0b3b63';
    rr(ctx, -w / 2 + 0.6, -h / 2 + 0.6, w - 1.2, h - 1.2, 0.6); ctx.fill();
    ctx.strokeStyle = 'rgba(148, 197, 255, .3)'; ctx.lineWidth = 0.15; ctx.stroke();
    const t = inst.type;
    if (/BME280|BMP280/.test(t)) {
      ctx.fillStyle = '#cbd5e1'; rr(ctx, -w * 0.18, -h * 0.18, w * 0.36, h * 0.3, 0.3); ctx.fill();
      ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 0.08;
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(-w * 0.18, -h * 0.18 + i * h * 0.06); ctx.lineTo(w * 0.18, -h * 0.18 + i * h * 0.06); ctx.stroke(); }
    } else if (/DHT/.test(t)) {
      ctx.fillStyle = '#e2e8f0'; rr(ctx, -w * 0.3, -h * 0.28, w * 0.6, h * 0.56, 0.4); ctx.fill();
      ctx.fillStyle = '#94a3b8';
      for (let i = 0; i < 4; i++) ctx.fillRect(-w * 0.22, -h * 0.22 + i * h * 0.12, w * 0.44, h * 0.04);
    } else if (/PIR/.test(t)) {
      ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) * 0.32, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(226, 232, 240, .85)'; ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,.5)'; ctx.lineWidth = 0.15;
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) * (0.1 + i * 0.05), 0, Math.PI * 2); ctx.stroke(); }
      if (S.env.motion) { ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) * 0.42, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(251,191,36,.8)'; ctx.lineWidth = 0.3; ctx.stroke(); }
    } else if (/HC_SR04/.test(t)) {
      [ -w * 0.22, w * 0.22 ].forEach(function (x) {
        ctx.beginPath(); ctx.arc(x, 0, Math.min(w, h) * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = '#cbd5e1'; ctx.fill(); ctx.strokeStyle = '#64748b'; ctx.lineWidth = 0.15; ctx.stroke();
        ctx.beginPath(); ctx.arc(x, 0, Math.min(w, h) * 0.18, 0, Math.PI * 2); ctx.fillStyle = '#334155'; ctx.fill();
      });
    } else if (/MIC/.test(t)) {
      ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) * 0.22, 0, Math.PI * 2); ctx.fillStyle = '#1f2937'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, 0, Math.min(w, h) * 0.1, 0, Math.PI * 2); ctx.fillStyle = '#64748b'; ctx.fill();
    } else {
      ctx.fillStyle = '#0f172a'; rr(ctx, -w * 0.2, -h * 0.2, w * 0.4, h * 0.4, 0.2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(226,232,240,.7)'; ctx.font = '1.1px ui-monospace, monospace';
    ctx.fillText(inst.ref, -w / 2 + 1.4, h / 2 - 1);
  }

  function drawConnector(ctx, inst, w, h) {
    ctx.fillStyle = '#1f2937';
    rr(ctx, -w / 2 + 0.6, -h / 2 + 0.6, w - 1.2, h - 1.2, 0.6); ctx.fill();
    ctx.fillStyle = '#c9953c';
    const n = Math.max(2, Math.min(8, Math.round(w / 3)));
    for (let i = 0; i < n; i++) {
      ctx.fillRect(-w / 2 + 1.6 + i * ((w - 3.2) / (n - 1 || 1)) - 0.5, -h * 0.18, 1, h * 0.36);
    }
  }

  function drawTransformer(ctx, inst, w, h) {
    ctx.fillStyle = '#2f3b4a'; rr(ctx, -w / 2 + 1, -h / 2 + 1, w - 2, h - 2, 1); ctx.fill();
    ctx.strokeStyle = '#b9852f'; ctx.lineWidth = 0.45;
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(-w * 0.22, 0, 2.5 + i * 1.4, -1.3, 1.3); ctx.stroke(); }
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.arc(w * 0.22, 0, 2.5 + i * 1.4, -1.3, 1.3); ctx.stroke(); }
  }

  /* ---- símbolos esquemáticos de eletrônica --------------------------- */
  // Desenhados no espaço local do componente (já transladado/rotacionado).
  // A geometria sai dos pads reais do footprint, então o símbolo sempre
  // acompanha o componente girando junto com ele.

  function pinPad(inst, name) {
    const pins = inst.part.pins || {};
    const arr = pins[name];
    const pads = inst.part.pads || [];
    if (arr) {
      const n = String(Array.isArray(arr) ? arr[0] : arr);
      for (let i = 0; i < pads.length; i++) if (String(pads[i].n) === n) return pads[i];
    }
    for (let i = 0; i < pads.length; i++) {
      if (String(pads[i].label || '').toUpperCase() === String(name).toUpperCase()) return pads[i];
    }
    return null;
  }

  function twoPinGeom(inst) {
    const pads = inst.part.pads || [];
    if (pads.length < 2) return null;
    let a = pads[0], b = pads[1], best = -1;
    for (let i = 0; i < pads.length; i++) {
      for (let j = i + 1; j < pads.length; j++) {
        const d = Math.hypot(pads[i].x - pads[j].x, pads[i].y - pads[j].y);
        if (d > best) { best = d; a = pads[i]; b = pads[j]; }
      }
    }
    if (best < 0.2) return null;
    return {
      a: a, b: b, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2,
      len: best, ang: Math.atan2(b.y - a.y, b.x - a.x)
    };
  }

  function symLead(ctx, x0, y0, x1, y1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(147, 197, 253, .8)';
    ctx.lineWidth = Math.max(0.13, ctx.lineWidth * 0.72);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.restore();
  }

  function symZigzag(ctx, x0, x1, amp) {
    const n = 6, seg = (x1 - x0) / n;
    ctx.beginPath(); ctx.moveTo(x0, 0);
    for (let i = 0; i < n; i++) ctx.lineTo(x0 + seg * (i + 0.5), (i % 2 ? -amp : amp));
    ctx.lineTo(x1, 0); ctx.stroke();
  }

  function symArrow(ctx, x, y, ang, size) {
    const s = size || 0.45;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(ang - 0.45) * s, y - Math.sin(ang - 0.45) * s);
    ctx.lineTo(x, y);
    ctx.lineTo(x - Math.cos(ang + 0.45) * s, y - Math.sin(ang + 0.45) * s);
    ctx.stroke();
  }

  // Diodo / LED / zener / Schottky / TVS. A barra fica sempre no cátodo (K),
  // o triângulo aponta do ânodo (A) para o cátodo.
  function diodeGlyph(ctx, inst, w, h, opts) {
    const g = twoPinGeom(inst);
    if (!g) return;
    opts = opts || {};
    const cath = pinPad(inst, 'K');
    const anode = pinPad(inst, 'A');
    const dir = (cath && anode && cath.x <= anode.x) ? -1 : 1;
    const span = g.len;
    let sw = Math.min(span * 0.78, Math.max(1.1, Math.min(w * 0.62, 3.4)));
    let dh = Math.max(0.5, Math.min(h * 0.4, 1.5));
    if (opts.led) {
      // dentro da cápsula do LED o símbolo precisa ser mais compacto
      sw = Math.min(sw, span * 0.7, 1.75);
      dh = Math.min(dh, 1.05);
    }
    const barX = dir * sw / 2, baseX = -dir * sw / 2;
    ctx.save();
    ctx.translate(g.cx, g.cy);
    ctx.rotate(g.ang);
    ctx.strokeStyle = opts.color || '#e6f2ff';
    ctx.lineWidth = Math.max(0.16, Math.min(0.26, w * 0.05));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = 0.95;
    symLead(ctx, -span / 2, 0, baseX, 0);
    symLead(ctx, barX, 0, span / 2, 0);
    // triângulo
    ctx.beginPath();
    ctx.moveTo(baseX, -dh); ctx.lineTo(baseX, dh); ctx.lineTo(barX, 0); ctx.closePath(); ctx.stroke();
    // barra do cátodo
    const zener = opts.zener || (inst.part.model && inst.part.model.kind === 'zener');
    const schottky = /SS34|5819|UF5408|SCHOTTKY/i.test(inst.type) ||
      (inst.part.model && inst.part.model.vf > 0 && inst.part.model.vf < 0.55);
    if (zener) {
      ctx.beginPath();
      ctx.moveTo(barX + dir * 0.35, -dh - 0.3);
      ctx.lineTo(barX, -dh); ctx.lineTo(barX, dh);
      ctx.lineTo(barX - dir * 0.35, dh + 0.3);
      ctx.stroke();
    } else if (schottky) {
      ctx.beginPath();
      ctx.moveTo(barX - dir * 0.32, -dh);
      ctx.lineTo(barX, -dh); ctx.lineTo(barX, dh); ctx.lineTo(barX + dir * 0.32, dh);
      ctx.stroke();
    } else {
      ctx.beginPath(); ctx.moveTo(barX, -dh); ctx.lineTo(barX, dh); ctx.stroke();
    }
    // setas de emissão do LED
    if (opts.led) {
      ctx.strokeStyle = opts.color || '#e6f2ff';
      for (let k = 0; k < 2; k++) {
        const ax = baseX + (k === 0 ? 0.35 : -0.35) + dir * 0.15;
        const ay = -dh - 0.25 - k * 0.2;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + 0.62, ay - 0.62); ctx.stroke();
        symArrow(ctx, ax + 0.62, ay - 0.62, -Math.PI / 4, 0.3);
      }
    }
    ctx.restore();
  }

  function bridgeDiode(ctx, x0, y0, x1, y1) {
    // diodo desenhado sobre a aresta, conduzindo de (x0,y0) para (x1,y1).
    // As hastes param nas pontas do triângulo para não cruzar o símbolo.
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    const L = Math.min(len * 0.5, 1.5);
    const H = L * 0.44;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(mx - ux * L / 2, my - uy * L / 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(mx + ux * L / 2, my + uy * L / 2); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.beginPath();
    ctx.moveTo(-L / 2, -H); ctx.lineTo(-L / 2, H); ctx.lineTo(L / 2, 0); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(L / 2, -H); ctx.lineTo(L / 2, H); ctx.stroke();
    ctx.restore();
  }

  function drawDiodeBridge(ctx, inst, w, h) {
    const s = Math.min(w, h) * 0.3;
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 240, 255, .88)';
    ctx.lineWidth = Math.max(0.16, w * 0.024);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // losango: topo = +, base = −, laterais = AC. As arestas do losango
    // são formadas pelos próprios diodos (sem contorno extra por cima).
    const top = [0, -s], bot = [0, s], left = [-s, 0], right = [s, 0];
    // condução: AC1→+, −→AC1, AC2→+, −→AC2
    bridgeDiode(ctx, left[0], left[1], top[0], top[1]);
    bridgeDiode(ctx, bot[0], bot[1], left[0], left[1]);
    bridgeDiode(ctx, right[0], right[1], top[0], top[1]);
    bridgeDiode(ctx, bot[0], bot[1], right[0], right[1]);
    ctx.fillStyle = 'rgba(226, 240, 255, .95)';
    ctx.font = '1.15px ui-monospace, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('+', 0, -s - 0.55);
    ctx.fillText('−', 0, s + 0.55);
    ctx.restore();
  }

  function drawBridge(ctx, inst, w, h) {
    drawDiodeBridge(ctx, inst, w, h);
    ctx.fillStyle = 'rgba(226,232,240,.55)';
    ctx.font = '1px ui-monospace, monospace';
    ctx.fillText(inst.ref, -w / 2 + 1.2, h / 2 - 1);
  }

  function drawTransistor(ctx, inst, w, h, kind) {
    const isFet = kind === 'nmos' || kind === 'pmos' || kind === 'igbt';
    const isP = kind === 'pnp' || kind === 'pmos';
    const r = Math.min(w, h) * 0.31;
    const cy = -h * 0.06;
    const col = 'rgba(226, 240, 255, .92)';
    ctx.save();
    ctx.strokeStyle = col; ctx.fillStyle = col;
    ctx.lineWidth = Math.max(0.16, Math.min(0.3, w * 0.045));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // cápsula
    ctx.beginPath(); ctx.arc(0, cy, r * 1.3, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(226,240,255,.34)'; ctx.stroke();
    ctx.strokeStyle = col;
    if (!isFet) {
      // BJT: barra de base vertical + coletor/emissor
      const bx = -r * 0.5, top = cy - r * 0.6, bot = cy + r * 0.6;
      ctx.beginPath(); ctx.moveTo(bx, top); ctx.lineTo(bx, bot); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, cy - r * 0.28); ctx.lineTo(bx + r * 0.95, cy - r * 0.72); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx, cy + r * 0.28); ctx.lineTo(bx + r * 0.95, cy + r * 0.72); ctx.stroke();
      // seta do emissor (NPN aponta para fora; PNP aponta para a base)
      const ex = bx + r * 0.95, ey = cy + r * 0.72;
      const ea = isP ? Math.atan2(-r * 0.44, -r * 0.95) : Math.atan2(r * 0.44, r * 0.95);
      symArrow(ctx, isP ? bx + r * 0.35 : ex, isP ? cy + r * 0.44 : ey, ea, Math.max(0.28, r * 0.34));
      // terminais até os pads reais
      const pe = pinPad(inst, 'E'), pb = pinPad(inst, 'B'), pc = pinPad(inst, 'C');
      if (pb) symLead(ctx, bx, cy, pb.x, pb.y);
      if (pc) symLead(ctx, bx + r * 0.95, cy - r * 0.72, pc.x, pc.y);
      if (pe) symLead(ctx, ex, ey, pe.x, pe.y);
    } else {
      // MOSFET/IGBT: gate isolado + canal vertical
      const gx = -r * 0.7, chx = -r * 0.28;
      ctx.beginPath(); ctx.moveTo(gx, cy - r * 0.6); ctx.lineTo(gx, cy + r * 0.6); ctx.stroke();
      [cy - r * 0.55, cy, cy + r * 0.55].forEach(function (yy) {
        ctx.beginPath(); ctx.moveTo(chx, yy - (yy === cy ? r * 0.22 : r * 0.2)); ctx.lineTo(chx, yy + (yy === cy ? r * 0.22 : r * 0.2)); ctx.stroke();
      });
      ctx.beginPath(); ctx.moveTo(chx, cy - r * 0.55); ctx.lineTo(chx + r * 1.05, cy - r * 0.55); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(chx, cy + r * 0.55); ctx.lineTo(chx + r * 1.05, cy + r * 0.55); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(chx, cy); ctx.lineTo(chx + r * 0.55, cy); ctx.stroke();
      // seta de canal (N para dentro, P para fora)
      const aa = isP ? 0 : Math.PI;
      symArrow(ctx, chx + r * 0.05, cy, aa, Math.max(0.26, r * 0.3));
      if (kind === 'igbt') {
        ctx.beginPath(); ctx.moveTo(chx + r * 0.55, cy - r * 0.28); ctx.lineTo(chx + r * 1.05, cy - r * 0.55); ctx.stroke();
      }
      const pg = pinPad(inst, 'G'), pd = pinPad(inst, 'D'), ps = pinPad(inst, 'S');
      if (pg) symLead(ctx, gx, cy, pg.x, pg.y);
      if (pd) symLead(ctx, chx + r * 1.05, cy - r * 0.55, pd.x, pd.y);
      if (ps) symLead(ctx, chx + r * 1.05, cy + r * 0.55, ps.x, ps.y);
    }
    ctx.restore();
  }

  function drawPassive(ctx, inst, w, h) {
    const m = inst.part.model || {};
    const kind = m.kind;
    const g = twoPinGeom(inst);
    if (!g) return;
    if (kind === 'diode' || kind === 'zener') {
      diodeGlyph(ctx, inst, w, h, { zener: kind === 'zener' });
      return;
    }
    const span = g.len;
    const sw = Math.min(span * 0.76, Math.max(0.9, Math.min(w * 0.58, 5.8)));
    const hh = Math.max(0.5, Math.min(h * 0.42, 2.4));
    const amp = Math.max(0.22, Math.min(0.62, h * 0.34, sw * 0.2));
    ctx.save();
    ctx.translate(g.cx, g.cy);
    ctx.rotate(g.ang);
    ctx.strokeStyle = '#e6f2ff'; ctx.fillStyle = '#e6f2ff';
    ctx.lineWidth = Math.max(0.16, Math.min(0.26, w * 0.05));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = 0.94;
    symLead(ctx, -span / 2, 0, -sw / 2, 0);
    symLead(ctx, sw / 2, 0, span / 2, 0);
    if (kind === 'resistor') {
      symZigzag(ctx, -sw / 2, sw / 2, amp);
    } else if (kind === 'ntc') {
      symZigzag(ctx, -sw / 2, sw / 2, amp);
      // traço diagonal do NTC (coeficiente negativo) com pé horizontal
      ctx.beginPath();
      ctx.moveTo(-sw * 0.62, hh * 0.82); ctx.lineTo(-sw * 0.44, hh * 0.82);
      ctx.moveTo(-sw * 0.44, hh * 0.82); ctx.lineTo(sw * 0.62, -hh * 0.95);
      ctx.stroke();
      if (w > 4.5) {
        ctx.font = '0.95px ui-monospace, monospace';
        ctx.fillText('-t°', sw * 0.34, -hh * 0.55);
      }
    } else if (kind === 'mov') {
      symZigzag(ctx, -sw / 2, sw / 2, amp);
      // varistor: seta diagonal cortando o resistor
      ctx.beginPath(); ctx.moveTo(-sw * 0.6, hh * 0.9); ctx.lineTo(sw * 0.62, -hh * 0.92); ctx.stroke();
      symArrow(ctx, sw * 0.62, -hh * 0.92, Math.atan2(-hh * 1.84, sw * 1.22), Math.max(0.3, amp));
      if (w > 5) {
        ctx.font = '1px ui-monospace, monospace';
        ctx.fillText('U', -sw * 0.1, hh * 0.3);
      }
    } else if (kind === 'capacitor') {
      const gap = Math.max(0.2, Math.min(sw * 0.17, 0.6));
      const ph = Math.max(0.8, Math.min(h * 0.62, 2.9));
      const pol = !!(inst.part.pins && inst.part.pins['+']) || /ELEC|TANTALO/i.test(inst.type);
      const pp = pinPad(inst, '+');
      const plusSide = pp ? (pp.x <= g.cx ? -1 : 1) : -1;
      symLead(ctx, -span / 2, 0, -gap, 0);
      symLead(ctx, gap, 0, span / 2, 0);
      if (pol) {
        const sx = plusSide * gap;
        ctx.beginPath(); ctx.moveTo(sx, -ph / 2); ctx.lineTo(sx, ph / 2); ctx.stroke();
        const nx = -plusSide * gap;
        ctx.beginPath(); ctx.moveTo(nx, -ph / 2);
        ctx.quadraticCurveTo(nx - plusSide * 0.55, 0, nx, ph / 2); ctx.stroke();
        const px = plusSide * (gap + 0.62), py = -ph / 2 - 0.28;
        ctx.beginPath();
        ctx.moveTo(px - 0.26, py); ctx.lineTo(px + 0.26, py);
        ctx.moveTo(px, py - 0.26); ctx.lineTo(px, py + 0.26); ctx.stroke();
      } else {
        ctx.beginPath(); ctx.moveTo(-gap, -ph / 2); ctx.lineTo(-gap, ph / 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(gap, -ph / 2); ctx.lineTo(gap, ph / 2); ctx.stroke();
      }
    } else if (kind === 'inductor') {
      const coils = sw > 2.4 ? 4 : 3;
      const r = Math.min(sw / (coils * 2), Math.max(0.26, h * 0.24));
      const x0 = -r * coils;
      ctx.beginPath();
      for (let i = 0; i < coils; i++) ctx.arc(x0 + r * (2 * i + 1), 0, r, Math.PI, 0, true);
      ctx.stroke();
      if (/FERRITE/i.test(inst.type)) {
        ctx.strokeStyle = 'rgba(226,240,255,.55)';
        ctx.beginPath();
        ctx.moveTo(-r * coils - 0.25, -r - 0.25); ctx.lineTo(-r * coils - 0.25, r + 0.25);
        ctx.moveTo(r * coils + 0.25, -r - 0.25); ctx.lineTo(r * coils + 0.25, r + 0.25);
        ctx.stroke();
      }
    } else if (kind === 'fuse') {
      // IEC: retângulo com a linha do condutor passando por dentro.
      // Se o fusível abriu, o condutor aparece interrompido em vermelho.
      const fw = Math.min(sw, 4.2), fh = Math.max(0.5, Math.min(h * 0.26, 1.0));
      ctx.strokeRect(-fw / 2, -fh, fw, fh * 2);
      const fst = S.result && S.result.fuses && S.result.fuses[inst.ref];
      ctx.beginPath();
      if (fst && fst.blown) {
        ctx.moveTo(-span / 2, 0); ctx.lineTo(-fw * 0.18, 0);
        ctx.moveTo(fw * 0.18, 0); ctx.lineTo(span / 2, 0);
        ctx.stroke();
        ctx.strokeStyle = '#f87171';
        ctx.beginPath();
        ctx.moveTo(-fw * 0.13, -fh * 0.55); ctx.lineTo(fw * 0.13, fh * 0.55);
        ctx.moveTo(fw * 0.13, -fh * 0.55); ctx.lineTo(-fw * 0.13, fh * 0.55);
        ctx.stroke();
      } else {
        ctx.moveTo(-span / 2, 0); ctx.lineTo(span / 2, 0);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawCanvasOverlay(ctx, w, h, kind) {
    const hov = S.hover;
    if (hov && hov.pad && kind === 'circuit') {
      const net = hov.pad.net || 'sem rede';
      const v = netVolt(net);
      const txt = hov.pad.ref + '.' + (hov.pad.label || hov.pad.n) + '  ·  ' + net + (net !== 'sem rede' ? '  ·  ' + v.toFixed(2) + ' V' : '');
      ctx.save();
      ctx.font = '11px ui-monospace, monospace';
      const tw = ctx.measureText(txt).width;
      const mx = clamp((hov.pad.x * S.cvView.scale + S.cvView.ox) + 14, 8, w - tw - 18);
      const my = clamp((hov.pad.y * S.cvView.scale + S.cvView.oy) - 26, 8, h - 30);
      ctx.fillStyle = 'rgba(5, 12, 19, .94)'; ctx.strokeStyle = '#2d4358';
      rr(ctx, mx - 6, my - 12, tw + 12, 20, 5); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#a5f3fc'; ctx.fillText(txt, mx, my + 2);
      ctx.restore();
    }
  }

  function hexA(hex, a) {
    const h = String(hex || '#ffffff').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(function (c) { return c + c; }).join('') : h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  /* ------------------------------------------------------------------ */
  /* interação com o canvas do circuito                                  */
  /* ------------------------------------------------------------------ */
  function canvasPoint(ev, cv, view) {
    const r = cv.getBoundingClientRect();
    const px = ev.clientX - r.left, py = ev.clientY - r.top;
    return { x: (px - view.ox) / view.scale, y: (py - view.oy) / view.scale, px: px, py: py };
  }
  function hitPad(ev, cv) {
    const pt = canvasPoint(ev, cv, S.cvView);
    return padAtScreen(pt.px, pt.py);
  }

  // Distância do cursor até o pino. Além da bolinha do terminal, os símbolos
  // de VCC/GND são desenhados 2–4 mm para fora do corpo; clicar neles também
  // precisa selecionar o pino (antes só a bolinha respondia).
  function distToSeg(px, py, ax, ay, bx, by) {
    const vx = bx - ax, vy = by - ay;
    const l2 = vx * vx + vy * vy;
    const t = l2 ? clamp(((px - ax) * vx + (py - ay) * vy) / l2, 0, 1) : 0;
    return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
  }
  function pinScreenDistance(p, px, py) {
    const sc = S.cvView.scale, ox = S.cvView.ox, oy = S.cvView.oy;
    const sx = p.x * sc + ox, sy = p.y * sc + oy;
    let d = Math.hypot(px - sx, py - sy);
    const eff = pinRailName(p);
    if (eff) {
      const dir = schPinDir(p.side);
      const gnd = /^GND|AGND|DGND/i.test(eff);
      const len = gnd ? 3.7 : 2.0;
      const ex = (p.x + dir.x * len) * sc + ox, ey = (p.y + dir.y * len) * sc + oy;
      d = Math.min(d, distToSeg(px, py, sx, sy, ex, ey));
    }
    return { d: d, rail: !!eff, rPix: 0.55 * sc };
  }

  // Captura de pinos no esquema: usa as coordenadas dos símbolos, não os
  // pads físicos da PCB. O raio acompanha o zoom para separar pinos vizinhos.
  function padAtScreen(px, py) {
    let best = null, bestD = Infinity;
    const sh = getSchematic();
    sh.pins.forEach(function (p) {
      const m = pinScreenDistance(p, px, py);
      const reach = clamp(m.rPix + (m.rail ? 7 : 5), m.rail ? 9 : 7, m.rail ? 17 : 14);
      if (m.d <= reach && m.d < bestD) { bestD = m.d; best = p; }
    });
    return best;
  }

  function padDetailAtScreen(px, py) {
    let best = null, bestD = Infinity, bestR = 0;
    const sh = getSchematic();
    sh.pins.forEach(function (p) {
      const m = pinScreenDistance(p, px, py);
      const reach = clamp(m.rPix + (m.rail ? 7 : 5), m.rail ? 9 : 7, m.rail ? 17 : 14);
      if (m.d <= reach && m.d < bestD) { bestD = m.d; best = p; bestR = m.rPix; }
    });
    return best ? { pad: best, d: bestD, r: bestR } : null;
  }
  function hitPart(pt) {
    const sh = getSchematic();
    const list = sh.specs.slice().sort(function (a, b) { return b.y - a.y; });
    for (let i = 0; i < list.length; i++) {
      const sp = list[i];
      if (Math.abs(pt.x - sp.x) <= sp.w / 2 + 0.7 && Math.abs(pt.y - sp.y) <= sp.h / 2 + 0.7) {
        return sp.inst;
      }
    }
    return null;
  }

  function netPinsOf(project, name) {
    const n = (project.nets || []).filter(function (x) { return x.name === name; })[0];
    return n ? n.pins.map(function (p) { return p.ref + '.' + p.pin; }) : [];
  }

  const POWER_NET_RE = /^(VCC|VDD|3V3|3\.3V|5V|12V|24V|VBUS|VSYS|VIN|VBAT\d*|V\+|V-|\+)$/i;
  function isPowerNetName(n) { return POWER_NET_RE.test(String(n || '')); }
  // Aviso de curto: informa, mas NUNCA impede a ligação. O usuário manda.
  function warnShort(msg) {
    toast('Atenção: ' + msg + ' A ligação foi criada mesmo assim — nada é bloqueado.', 'warn', 5600);
    status('Atenção: ' + msg, 'warn');
  }
  function freeSigName() {
    const names = (S.project.nets || []).map(function (n) { return n.name; });
    let i = 1;
    while (names.indexOf('SIG' + i) >= 0) i++;
    return 'SIG' + i;
  }
  function cleanPowerName(v) {
    const s = String(v || '');
    return /^\+$/.test(s) ? 'VCC' : s.toUpperCase();
  }

  function wireClick(pad) {
    if (!S.wiring) setWiring(true);
    // Nada de barramento automático: o pino só entra numa rede quando o
    // usuário clica nele e no destino. Um VCC solto não desenha bandeira nem
    // "conecta" sozinho.
    if (!S.pendingPin) {
      S.pendingPin = {
        ref: pad.ref, n: pad.n, pin: padPinName(pad.ref, pad.n),
        label: pad.label, x: pad.x, y: pad.y, net: pad.net || null
      };
      status('Primeiro pino: ' + pad.ref + '.' + (pad.label || pad.n) +
        (S.pendingPin.net ? ' (' + S.pendingPin.net + ')' : ' (sem rede)') +
        '. Clique no segundo pino.', 'ok');
      renderCircuit();
      return;
    }
    const a = S.pendingPin;
    if (a.ref === pad.ref && a.n === pad.n) {
      S.pendingPin = null;
      status('Fiação cancelada.', 'ok');
      renderCircuit();
      return;
    }
    const aNet = DSL.netOfPin(S.project, a.ref, a.pin || a.n) || a.net || null;
    const pNet = DSL.netOfPin(S.project, pad.ref, padPinName(pad.ref, pad.n) || pad.n) || pad.net || null;
    let src = S.source;
    const pinA = a.pin || padPinName(a.ref, a.n) || a.n;
    const pinB = padPinName(pad.ref, pad.n) || pad.n;
    const tokenA = a.ref + '.' + pinA;
    const tokenB = pad.ref + '.' + pinB;
    const aG = pinGroundRail(a), pG = pinGroundRail(pad);
    const aP = pinPowerRail(a), pP = pinPowerRail(pad);
    let target = aNet || pNet || null;
    let mergedAny = false;
    // aviso (não bloqueio) de alimentação no terra, em qualquer caminho
    const shortRisk = function (netA, netB, pwrA, pwrB) {
      if ((gndNet(netA) && (pwrB || isPowerNetName(netB))) ||
          (gndNet(netB) && (pwrA || isPowerNetName(netA)))) {
        warnShort('você está ligando ' + (pwrA ? tokenA : tokenB) + ' (' +
          cleanPowerName(pwrA || pwrB) + ') ao GND. Isso é um curto.');
      }
    };
    if (aNet && pNet && aNet !== pNet) {
      // Duas redes existentes: funde as DUAS por inteiro, sem deixar pinos
      // órfãos. O usuário manda; se for um curto, o simulador/DRC aponta.
      shortRisk(aNet, pNet, aP, pP);
      const pinsA = netPinsOf(S.project, aNet);
      const pinsB = netPinsOf(S.project, pNet);
      pinsB.forEach(function (pin) {
        const parts = pin.split('.');
        src = DSL.removePinFromNets(src, parts[0], parts.slice(1).join('.'));
      });
      const merged = pinsA.concat(pinsB);
      if (merged.indexOf(tokenA) < 0) merged.push(tokenA);
      if (merged.indexOf(tokenB) < 0) merged.push(tokenB);
      src = DSL.addNet(src, aNet, merged);
      target = aNet;
      mergedAny = true;
      toast('Redes ' + pNet + ' e ' + aNet + ' unidas em ' + aNet + ' (' + merged.length + ' pinos).', 'ok');
    } else if (target) {
      // Um dos pinos já tem rede: o outro entra nela.
      if (gndNet(target) && (pP || aP)) {
        warnShort('você está ligando ' + (pP ? tokenB : tokenA) + ' (' +
          cleanPowerName(pP || aP) + ') ao GND. Isso é um curto.');
      } else if (isPowerNetName(target) && (pG || aG)) {
        warnShort('você está ligando ' + (pG ? tokenB : tokenA) + ' (GND) a ' + target + '. Isso é um curto.');
      }
      src = DSL.removePinFromNets(src, a.ref, pinA);
      src = DSL.removePinFromNets(src, pad.ref, pinB);
      src = DSL.addNet(src, target, [tokenA, tokenB]);
    } else {
      // Nenhum dos dois tem rede. Nomenclatura manual previsível:
      // GND com GND (ou com sinal) vira GND; duas alimentações de MESMO nome
      // (VCC+VCC, 5V+5V) viram essa rede; o resto vira um sinal comum, para
      // não juntar tensões diferentes pelo nome. VCC no GND só avisa curto.
      const gnd = aG || pG;
      const pwr = aP || pP;
      const sameRail = !!(aP && pP && cleanPowerName(aP) === cleanPowerName(pP));
      if (gnd && pwr) {
        warnShort('você está ligando ' + (aP ? tokenA : tokenB) + ' (' +
          cleanPowerName(aP || pP) + ') ao GND. Isso é um curto.');
        target = freeSigName();
      } else if (gnd) {
        target = 'GND';
      } else if (sameRail) {
        target = cleanPowerName(aP);
      } else {
        target = freeSigName();
      }
      src = DSL.removePinFromNets(src, a.ref, pinA);
      src = DSL.removePinFromNets(src, pad.ref, pinB);
      src = DSL.addNet(src, target, [tokenA, tokenB]);
    }
    S.pendingPin = null;
    S.selectedNet = target;
    applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes });
    if (!mergedAny) {
      status('Rede ' + target + ' conecta ' + tokenA + ' e ' + tokenB +
        (target === 'GND' ? ' (símbolo de terra).' : '.'), 'ok');
    }
  }

  /* ------------------------------------------------------------------ */
  /* controles dos elementos variáveis (slider flutuante)                */
  /* ------------------------------------------------------------------ */
  // Entradas simuladas que cada sensor expõe. O slider do componente
  // grava em S.controls.sensor[chave][ref] e o engine lê via env.<chave>Refs.
  const SENSOR_INPUTS = {
    temperature: { label: 'Temperatura', unit: ' °C', min: -40, max: 125, step: 1, def: 24 },
    humidity: { label: 'Umidade', unit: '%', min: 0, max: 100, step: 1, def: 55 },
    pressure: { label: 'Pressão', unit: ' hPa', min: 850, max: 1100, step: 1, def: 1013 },
    lux: { label: 'Luminosidade', unit: ' lux', min: 0, max: 2000, step: 10, def: 350 },
    distance: { label: 'Distância', unit: ' cm', min: 2, max: 400, step: 1, def: 100 },
    gas: { label: 'Gás / CO₂', unit: ' ppm', min: 0, max: 1000, step: 5, def: 120 },
    air: { label: 'Qualidade do ar', unit: ' ppm', min: 0, max: 1000, step: 5, def: 120 },
    pm: { label: 'Partículas', unit: ' µg/m³', min: 0, max: 500, step: 1, def: 12 },
    soil: { label: 'Umidade do solo', unit: '%', min: 0, max: 100, step: 1, def: 40 },
    rain: { label: 'Chuva', unit: '%', min: 0, max: 100, step: 1, def: 0 },
    sound: { label: 'Som', unit: '', min: 0, max: 1, step: 0.01, def: 0.2 },
    current: { label: 'Corrente', unit: ' A', min: 0, max: 30, step: 0.1, def: 0 },
    voltage: { label: 'Tensão AC', unit: ' V', min: 0, max: 250, step: 1, def: 127 },
    flow: { label: 'Fluxo', unit: ' L/min', min: 0, max: 30, step: 0.1, def: 0 },
    level: { label: 'Nível', unit: '%', min: 0, max: 100, step: 1, def: 40 },
    weight: { label: 'Peso', unit: ' kg', min: 0, max: 5, step: 0.05, def: 0 },
    angle: { label: 'Ângulo', unit: '°', min: 0, max: 360, step: 1, def: 0 }
  };
  const SENSOR_TOGGLES = {
    motion: 'Movimento', presence: 'Presença', flame: 'Chama', metal: 'Metal',
    touch: 'Toque', tilt: 'Inclinado', vibration: 'Vibração', magnetic: 'Ímã'
  };
  const MEASURE_KEY = {
    temperature: 'temperature', humidity: 'humidity', pressure: 'pressure', lux: 'lux', ir: 'lux',
    distance: 'distance', proximity: 'distance', weight: 'weight', current: 'current',
    voltage: 'voltage', co2: 'gas', eco2: 'gas', tvoc: 'gas', gas: 'gas', angle: 'angle',
    pm1: 'pm', pm2_5: 'pm', pm10: 'pm', nfc_uid: 'nfcuid'
  };
  function sensorControlKey(m) {
    m = m || {};
    if (m.output) {
      if (SENSOR_TOGGLES[m.output]) return { toggle: m.output };
      if (m.output === 'light') return 'lux';
      if (m.output === 'acvoltage') return 'voltage';
      if (m.output === 'accurent' || m.output === 'current' || m.output === 'loop') return 'current';
      if (m.output === 'level') return 'level';
      if (m.output === 'flow') return 'flow';
      if (m.output === 'weight') return 'weight';
      if (m.output === 'rain') return 'rain';
      if (SENSOR_INPUTS[m.output]) return m.output;
    }
    const ms = m.measures || [];
    for (let i = 0; i < ms.length; i++) {
      const k = MEASURE_KEY[ms[i]];
      if (k) return k;
    }
    return null;
  }

  function controlSpec(inst) {
    if (!inst || !inst.part) return null;
    const m = inst.part.model || {}, k = m.kind, ref = inst.ref, t = String(inst.type || '');
    const C = S.controls;
    const slider = function (label, min, max, step, get, set, unit, sub) {
      return { kind: 'slider', label: label, min: min, max: max, step: step, get: get, set: set, unit: unit || '', sub: sub || '' };
    };
    const sKey = sensorControlKey(m);
    const sInput = sKey && SENSOR_INPUTS[sKey];
    const sMap = function (key) {
      if (!C.sensor[key]) C.sensor[key] = {};
      return C.sensor[key];
    };
    if (sInput && (k === 'sensor' || k === 'load_cell' || k === 'mic' || m.output || m.measures)) {
      const envVal = S.env[sKey] !== undefined ? S.env[sKey] : sInput.def;
      return slider(sInput.label, sInput.min, sInput.max, sInput.step,
        function () { const v = sMap(sKey)[ref]; return v !== undefined ? Number(v) : Number(envVal); },
        function (v) { sMap(sKey)[ref] = v; }, sInput.unit,
        'Valor simulado visto por este sensor (substitui o ambiente global).');
    }
    if (sKey && SENSOR_TOGGLES[sKey]) {
      const envVal = S.env[sKey] !== undefined ? !!S.env[sKey] : false;
      return {
        kind: 'toggle', label: SENSOR_TOGGLES[sKey],
        get: function () { const v = sMap(sKey)[ref]; return v !== undefined ? !!v : envVal; },
        set: function (v) { sMap(sKey)[ref] = !!v; },
        onLabel: 'Detectado', offLabel: 'Em repouso',
        sub: 'Simula o evento físico neste sensor em tempo real.'
      };
    }
    if (sKey === 'nfcuid' || (k === 'sensor' && /NFC|RFID/.test(t))) {
      return {
        kind: 'text', label: 'Cartão RFID (UID)',
        get: function () { const v = sMap('nfcuid')[ref]; return v !== undefined ? String(v) : String(S.env.nfcuid || '04A23B7C'); },
        set: function (v) { sMap('nfcuid')[ref] = String(v).replace(/[^0-9a-f]/gi, '').toUpperCase(); },
        sub: 'UID hexadecimal do cartão de teste (8 dígitos). Edite também o bloco na aba Ambiente.'
      };
    }
    if (k === 'pot') {
      return slider('Cursor', 0, 100, 1,
        function () { return (C.pots[ref] !== undefined ? C.pots[ref] : (S.env.pot !== undefined ? S.env.pot : 0.5)) * 100; },
        function (v) { C.pots[ref] = v / 100; }, '%', 'Resistência total ' + (m.ohms ? (m.ohms >= 1000 ? (m.ohms / 1000) + ' kΩ' : m.ohms + ' Ω') : '—') + '. 0% = terminal B, 100% = terminal A.');
    }
    if (k === 'switch' || k === 'button') {
      const spdt = k === 'switch' && (inst.part.pins && inst.part.pins.B);
      return {
        kind: 'toggle', label: spdt ? 'Posição da chave' : (k === 'button' ? 'Pressionar' : 'Chave'),
        get: function () { return !!(C.buttons[ref] !== undefined ? C.buttons[ref] : (S.env.buttons && S.env.buttons[ref])); },
        set: function (v) { C.buttons[ref] = !!v; },
        onLabel: spdt ? 'B (C–B)' : (k === 'button' ? 'Pressionado' : 'Fechada'),
        offLabel: spdt ? 'A (C–A)' : (k === 'button' ? 'Solto' : 'Aberta'),
        sub: spdt ? 'SPDT: A–C em repouso, C–B quando acionada. Não fecha A com B.' : 'Altera o contato em tempo real e re-simula o circuito.'
      };
    }
    if (k === 'ldr') {
      return slider('Luminosidade', 0, 2000, 10,
        function () { return C.lux[ref] !== undefined ? C.lux[ref] : (S.env.lux !== undefined ? Number(S.env.lux) : 300); },
        function (v) { C.lux[ref] = v; }, ' lux', 'Resistência do LDR neste componente.');
    }
    if (k === 'ntc') {
      return slider('Temperatura', -40, 125, 1,
        function () { return C.temp[ref] !== undefined ? C.temp[ref] : (S.env.temperature !== undefined ? Number(S.env.temperature) : 25); },
        function (v) { C.temp[ref] = v; }, ' °C', 'Temperatura vista por este NTC.');
    }
    if (k === 'ac_source') {
      return slider('Tensão RMS', 0, 260, 1,
        function () { return C.acVolt[ref] !== undefined ? C.acVolt[ref] : (m.vrms || 220); },
        function (v) { C.acVolt[ref] = v; }, ' V', 'Frequência fixa em ' + (m.freq || 60) + ' Hz.');
    }
    if (k === 'vsrc') {
      const max = Math.max(1, Math.round((m.v || 5) * 1.4 * 10) / 10);
      return slider('Tensão de saída', 0, max, 0.1,
        function () { return C.vsrc[ref] !== undefined ? C.vsrc[ref] : (m.v || 5); },
        function (v) { C.vsrc[ref] = v; }, ' V', 'Fonte externa' + (m.imax ? ' · limite ' + m.imax + ' A' : '') + '.');
    }
    if (k === 'ldo' || k === 'buck' || k === 'boost') {
      const adjustable = k !== 'ldo' || /LM317|317/.test(t);
      if (!adjustable) return null;
      const max = Math.max(2, Math.round((m.vout || 5) * 2 * 10) / 10);
      return slider('Tensão de saída', k === 'ldo' ? 1.25 : 0.8, max, 0.1,
        function () { return C.vout[ref] !== undefined ? C.vout[ref] : (m.vout || 5); },
        function (v) { C.vout[ref] = v; }, ' V', 'Ajuste do regulador ' + (inst.part.mpn || t) + '.');
    }
    if (k === 'vfd') {
      return slider('Frequência', 0, 50, 0.5,
        function () { return C.vfdFreq[ref] !== undefined ? C.vfdFreq[ref] : 0; },
        function (v) { C.vfdFreq[ref] = v; }, ' Hz', 'Referência de frequência do inversor (rampa interna).');
    }
    return null;
  }

  function fmtControl(spec, v) {
    if (spec.kind === 'toggle') return '';
    if (spec.kind === 'text') return String(v);
    const dec = spec.step >= 1 ? 0 : (spec.step >= 0.1 ? 1 : 2);
    return Number(v).toFixed(dec) + (spec.unit || '');
  }

  function renderPartControl() {
    const box = $('#partControl');
    if (!box) return;
    const inst = S.selected ? partById(S.selected) : null;
    const spec = inst ? controlSpec(inst) : null;
    if (!spec) {
      box.hidden = true; box.innerHTML = ''; S._ctrl = null;
      return;
    }
    if (S._ctrl && S._ctrl.ref === inst.ref && S._ctrl.spec.kind === spec.kind) {
      const out = box.querySelector('output');
      if (out) out.textContent = fmtControl(spec, spec.get());
      if (spec.kind === 'toggle') {
        const tb = box.querySelector('.pc-toggle');
        if (tb) {
          const on = spec.get();
          tb.classList.toggle('on', on);
          tb.textContent = on ? spec.onLabel : spec.offLabel;
        }
      }
      return;
    }
    S._ctrl = { ref: inst.ref, spec: spec };
    box.hidden = false;
    const head = '<div class="pc-head"><b>' + esc(inst.ref) + '</b><span>' + esc(inst.part.name) + '</span><button title="Fechar" data-close="1">×</button></div>';
    if (spec.kind === 'toggle') {
      const on = spec.get();
      box.innerHTML = head + '<div class="pc-row"><button class="pc-toggle' + (on ? ' on' : '') + '">' + (on ? spec.onLabel : spec.offLabel) + '</button></div>' +
        '<div class="pc-sub">' + esc(spec.sub) + '</div>';
      box.querySelector('.pc-toggle').addEventListener('click', function () {
        spec.set(!spec.get());
        solve(); renderCircuit(); renderInspector();
      });
    } else if (spec.kind === 'text') {
      box.innerHTML = head +
        '<div class="pc-row"><input type="text" class="pc-text" maxlength="32" spellcheck="false" value="' + esc(spec.get()) + '"><button class="btn small pc-apply">Gravar</button></div>' +
        '<div class="pc-sub">' + esc(spec.sub) + '</div>';
      const inp = box.querySelector('.pc-text');
      const apply = function () {
        spec.set(inp.value);
        inp.value = spec.get();
        solve(); renderCircuit(); renderInspector();
      };
      box.querySelector('.pc-apply').addEventListener('click', apply);
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    } else {
      box.innerHTML = head +
        '<div class="pc-row"><input type="range" min="' + spec.min + '" max="' + spec.max + '" step="' + spec.step + '" value="' + spec.get() + '"><output>' + fmtControl(spec, spec.get()) + '</output></div>' +
        '<div class="pc-sub">' + esc(spec.sub) + '</div>';
      const inp = box.querySelector('input[type="range"]');
      inp.addEventListener('input', function () {
        const v = parseFloat(inp.value);
        spec.set(v);
        const out = box.querySelector('output');
        if (out) out.textContent = fmtControl(spec, v);
        solve(); renderCircuit(); renderInspector();
      });
    }
    box.querySelector('[data-close]').addEventListener('click', function () {
      S.selected = null; S._ctrl = null;
      renderInspector(); renderCircuit();
    });
  }

  function bindCircuitEvents() {
    const cv = $('#circuitCanvas');
    cv.addEventListener('pointerdown', function (ev) {
      if (ev.button === 2) return;
      // botão do meio ou ferramenta de câmera: arrasta o esquema
      if (ev.button === 1 || (S.panTool && ev.button === 0)) {
        ev.preventDefault();
        cv.setPointerCapture(ev.pointerId);
        S.pan = { px: ev.clientX, py: ev.clientY, ox: S.cvView.ox, oy: S.cvView.oy };
        cv.style.cursor = 'grabbing';
        return;
      }
      // ferramenta de inserção de GND / etiqueta: o clique no esquema cria o
      // símbolo ali, sem tentar adivinhar nenhuma conexão
      if (S.termTool) {
        const tpt = canvasPoint(ev, cv, S.cvView);
        placeTerminalAt(S.termTool, snapSch(tpt.x), snapSch(tpt.y));
        return;
      }
      cv.setPointerCapture(ev.pointerId);
      const pt = canvasPoint(ev, cv, S.cvView);
      S.mouse = { x: pt.x, y: pt.y };
      // Clicar exatamente sobre um pino inicia/continua a fiação. Um clique no
      // corpo de uma peça pequena (R/C/LED) seleciona a peça — antes o raio de
      // captura do pino engolia o componente inteiro e era impossível
      // selecioná-lo com o mouse.
      const pin = padDetailAtScreen(pt.px, pt.py);
      const pad = pin && pin.pad;
      if (S.wiring || S.pendingPin) {
        if (pad) { wireClick(pad); return; }
        // clique no vazio cancela o primeiro pino
        S.pendingPin = null;
        status('Fiação cancelada. Clique num pino para começar.', 'ok');
        renderCircuit();
        return;
      }
      const part = hitPart(pt);
      if (part) {
        // Pino sob o cursor com precisão sub-pixel? Fia. Caso contrário a peça
        // pequena seleciona e mostra o slider.
        if (pad && pin.d <= Math.max(3, Math.min(6, pin.r * 0.8))) { wireClick(pad); return; }
        S.selected = part.ref;
        S.drag = { ref: part.ref, startX: part.x, startY: part.y, px: pt.x, py: pt.y, moved: false };
        renderInspector(true); renderCircuit();
        return;
      }
      if (pad) { wireClick(pad); return; }
      S.selected = null; S.selectedNet = null;
      S.pan = { px: ev.clientX, py: ev.clientY, ox: S.cvView.ox, oy: S.cvView.oy };
      renderInspector(true); renderCircuit();
    });
    cv.addEventListener('pointermove', function (ev) {
      const mpt = canvasPoint(ev, cv, S.cvView);
      S.mouse = { x: mpt.x, y: mpt.y };
      const pad = hitPad(ev, cv);
      if ((pad && pad.net) !== (S.hover && S.hover.pad && S.hover.pad.net)) {
        if (pad) S.selectedNet = pad.net; else S.selectedNet = null;
      }
      S.hover = pad ? { pad: pad } : null;
      if (S.drag) {
        const pt = canvasPoint(ev, cv, S.cvView);
        const dx = pt.x - S.drag.px, dy = pt.y - S.drag.py;
        if (Math.abs(dx) + Math.abs(dy) > 0.25) S.drag.moved = true;
        const inst = partById(S.drag.ref);
        if (inst) {
          const k = (S.sch && S.sch.k) || 1;
          inst.x = Math.round((S.drag.startX + dx / k) * 2) / 2;
          inst.y = Math.round((S.drag.startY + dy / k) * 2) / 2;
          if (S.layout) {
            S.layout = PCB.layout(S.project);
          }
        }
      } else if (S.pan) {
        S.cvView.ox = S.pan.ox + (ev.clientX - S.pan.px);
        S.cvView.oy = S.pan.oy + (ev.clientY - S.pan.py);
      }
      renderCircuit();
    });
    cv.addEventListener('pointerup', function (ev) {
      if (S.drag) {
        const d = S.drag; S.drag = null;
        if (d.moved) {
          const inst = partById(d.ref);
          if (inst) {
            let src = S.source;
            src = DSL.movePart(src, inst.ref, inst.x, inst.y);
            applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes });
            status('Posição de ' + inst.ref + ' atualizada para ' + inst.x + ', ' + inst.y + ' mm.', 'ok');
          }
        }
      }
      S.pan = null;
      cv.style.cursor = S.panTool ? 'grab' : 'default';
    });
    cv.addEventListener('pointerleave', function () { S.hover = null; renderCircuit(); });
    cv.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      const r = cv.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      const old = S.cvView.scale;
      const next = clamp(old * (ev.deltaY < 0 ? 1.16 : 1 / 1.16), 0.5, 60);
      S.cvView.ox = mx - (mx - S.cvView.ox) * (next / old);
      S.cvView.oy = my - (my - S.cvView.oy) * (next / old);
      S.cvView.scale = next;
      renderCircuit();
    }, { passive: false });
    cv.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
      if (S.pendingPin) {
        S.pendingPin = null;
        renderCircuit();
        toast('Fiação cancelada.', 'ok');
        return;
      }
      const pt = canvasPoint(ev, cv, S.cvView);
      const overPart = hitPart(pt);
      if (overPart) {
        circuitPartMenu(overPart.ref, ev.clientX, ev.clientY);
        return;
      }
      const pad = hitPad(ev, cv);
      if (pad && pad.net) {
        const pinName = padPinName(pad.ref, pad.n);
        const src = DSL.removePinFromNets(S.source, pad.ref, pinName);
        applySource(src, { keepRuntimes: false, keepView: true, probes: S.probes });
        toast('Pino ' + pad.ref + '.' + (pad.label || pinName) + ' removido de ' + pad.net + '.', 'ok');
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* inspetor + ambiente                                                 */
  /* ------------------------------------------------------------------ */
  function renderInspector(force) {
    const box = $('#side-props');
    if (!box) return;
    if (!force && document.activeElement && box.contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const p = S.project;
    if (!p) { box.innerHTML = ''; return; }
    if (!S.selected) {
      const counts = {};
      p.parts.forEach(function (x) { counts[x.part.cat] = (counts[x.part.cat] || 0) + 1; });
      const catHtml = Object.keys(counts).map(function (c) { return '<span class="badge">' + esc(c) + ' ' + counts[c] + '</span>'; }).join(' ');
      box.innerHTML = '' +
        '<div class="section-title">Projeto</div>' +
        '<div class="prop-row"><label>Placa</label><div>' + p.w + ' × ' + p.h + ' mm</div></div>' +
        '<div class="prop-row"><label>Componentes</label><div>' + p.parts.length + '</div></div>' +
        '<div class="prop-row"><label>Redes</label><div>' + p.nets.length + '</div></div>' +
        '<div class="prop-row"><label>Pads</label><div>' + (S.layout ? S.layout.pads.length : 0) + '</div></div>' +
        '<div style="margin-top:8px;display:flex;gap:4px;flex-wrap:wrap">' + catHtml + '</div>' +
        '<div class="section-title">Dicas</div>' +
        '<div style="color:var(--muted);font-size:11px;line-height:1.6">' +
        'Selecione um componente para editar valor, rotação e pinos. Use <b>fio</b> para conectar dois pinos. ' +
        'Clique com o botão direito em um pino para desconectá-lo. O ambiente controla sensores em tempo real.</div>' +
        '<div class="section-title">Rede e firmware</div>' +
        '<div style="color:var(--muted);font-size:11px;line-height:1.6">' +
        (mcuParts().length ? mcuParts().map(function (m) { return m.ref + ' · ' + esc(m.part.name); }).join('<br>') : 'Nenhum MCU colocado.') + '</div>';
      return;
    }
    const inst = partById(S.selected);
    if (!inst) { S.selected = null; return renderInspector(true); }
    const pins = Object.keys(inst.part.pins);
    const pinRows = pins.map(function (pin) {
      const net = DSL.netOfPin(p, inst.ref, pin);
      const v = net ? netVolt(net) : null;
      return '<tr><td>' + esc(pin) + '</td><td>' + (net ? '<span class="net-dot" style="background:' + DSL.netColor(net) + '"></span>' + esc(net) : '<span style="color:var(--dim)">—</span>') + '</td><td>' + (v === null ? '—' : v.toFixed(2) + ' V') + '</td></tr>';
    }).join('');
    const isLed = /LED/.test(inst.type);
    const termModel = inst.part.model || {};
    const isGndTerm = termModel.kind === 'gnd_term';
    const isLabelTerm = termModel.kind === 'net_term';
    const colorOpts = ['red', 'green', 'blue', 'yellow', 'white', 'orange'].map(function (c) {
      return '<option value="' + c + '"' + ((inst.color || 'red') === c ? ' selected' : '') + '>' + c + '</option>';
    }).join('');
    box.innerHTML = '' +
      '<div class="section-title">' + esc(inst.ref) + ' <span class="badge">' + esc(inst.type) + '</span></div>' +
      '<div class="prop-row"><label>Posição</label><div style="display:flex;gap:5px">' +
        '<input class="input" id="inpX" type="number" step="0.5" value="' + inst.x + '" title="X (mm)">' +
        '<input class="input" id="inpY" type="number" step="0.5" value="' + inst.y + '" title="Y (mm)"></div></div>' +
      '<div class="prop-row"><label>Rotação</label><select class="input select" id="inpRot">' +
        [0, 90, 180, 270].map(function (r) { return '<option value="' + r + '"' + (inst.rot === r ? ' selected' : '') + '>' + r + '°</option>'; }).join('') + '</select></div>' +
      '<div class="prop-row"><label>' + (isGndTerm ? 'Rede' : 'Valor') + '</label><input class="input" id="inpValue"' + (isGndTerm ? ' disabled title="O terminal GND sempre pertence à rede GND"' : '') + ' value="' + esc(inst.value || '') + '" placeholder="' + (isLabelTerm ? 'VCC, SDA, 5V...' : '10k, 100n, 220...') + '"></div>' +
      (isLabelTerm ? '<div style="color:var(--muted);font-size:11px;line-height:1.5;margin:-2px 0 6px">Duas etiquetas com o mesmo nome ficam ligadas sem fio entre elas.</div>' : '') +
      (isLed ? '<div class="prop-row"><label>Cor</label><select class="input select" id="inpColor">' + colorOpts + '</select></div>' : '') +
      '<div class="row-btns">' +
        '<button class="btn small" id="btnRot90">Girar 90°</button>' +
        '<button class="btn small" id="btnDup">Duplicar</button>' +
        '<button class="btn small danger" id="btnRemove">Remover</button>' +
      '</div>' +
      '<div class="section-title">Pinos e redes</div>' +
      '<table class="pin-table"><thead><tr><th>Pino</th><th>Rede</th><th>Tensão</th></tr></thead><tbody>' + pinRows + '</tbody></table>' +
      '<div class="section-title">Modelo</div>' +
      '<div style="color:var(--muted);font-size:11px;line-height:1.6">' + esc(inst.part.desc || '') + '<br><b>' + esc(inst.part.mpn || '') + '</b> · ' + inst.part.w + '×' + inst.part.h + ' mm</div>';

    const applyGeom = function () {
      const x = parseFloat($('#inpX').value), y = parseFloat($('#inpY').value);
      if (!isNaN(x) && !isNaN(y)) {
        let src = DSL.movePart(S.source, inst.ref, x, y);
        applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes });
        S.selected = inst.ref;
      }
    };
    $('#inpX').addEventListener('change', applyGeom);
    $('#inpY').addEventListener('change', applyGeom);
    $('#inpRot').addEventListener('change', function () { rotateSelected(parseInt(this.value, 10)); });
    $('#inpValue').addEventListener('change', function () {
      if (isLabelTerm) {
        // renomear a etiqueta move só o pino dela para a nova rede; se já
        // existir outra etiqueta com o nome, as duas passam a ser a mesma rede
        const newName = sanitizeNetName(this.value);
        let src = DSL.removePinFromNets(S.source, inst.ref, '1');
        src = DSL.setPlaceProp(src, inst.ref, 'value', newName);
        src = DSL.addNet(src, newName, [inst.ref + '.1']);
        applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes });
        S.selected = inst.ref;
        S.selectedNet = newName;
        renderInspector(true);
        renderCircuit();
        status('Etiqueta ' + inst.ref + ' agora é a rede ' + newName + '.', 'ok');
        return;
      }
      applySource(DSL.setPlaceProp(S.source, inst.ref, 'value', this.value.trim()), { keepRuntimes: true, keepView: true, probes: S.probes });
      S.selected = inst.ref;
    });
    if (isLed && $('#inpColor')) $('#inpColor').addEventListener('change', function () {
      applySource(DSL.setPlaceProp(S.source, inst.ref, 'color', this.value), { keepRuntimes: true, keepView: true, probes: S.probes });
      S.selected = inst.ref;
    });
    $('#btnRot90').addEventListener('click', function () { rotateSelected((inst.rot + 90) % 360); });
    $('#btnDup').addEventListener('click', function () { duplicatePart(inst.ref); });
    $('#btnRemove').addEventListener('click', function () { removeSelected(); });
  }

  function rotateSelected(rot) {
    if (!S.selected) return;
    const src = DSL.rotatePart(S.source, S.selected, rot);
    const ref = S.selected;
    applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes });
    S.selected = ref;
    renderCircuit(); renderInspector(true);
    status('Componente ' + ref + ' girado para ' + rot + '°.', 'ok');
  }

  function removeSelected() {
    if (S.selected) removePartByRef(S.selected);
  }

  function removePartByRef(ref) {
    if (!ref || !partById(ref)) return false;
    const src = DSL.removePart(S.source, ref);
    delete S.nodes[ref];
    if (S.selected === ref) S.selected = null;
    if (S.pcbSel === ref) S.pcbSel = null;
    applySource(src, { keepRuntimes: false, probes: S.probes });
    toast(ref + ' removido (redes com menos de 2 pinos também saíram).', 'ok');
    return true;
  }

  // Clona o componente com as mesmas propriedades num ponto livre do esquema.
  function duplicatePart(ref) {
    const inst = partById(ref);
    if (!inst) return null;
    const pos = findFreeSpot(inst.part.w, inst.part.h);
    const nref = DSL.nextRef(S.project, inst.type);
    let src = DSL.addPlaceLine(S.source, nref, inst.type, pos.x, pos.y);
    if (inst.value !== null && inst.value !== undefined) src = DSL.setPlaceProp(src, nref, 'value', inst.value);
    if (inst.color) src = DSL.setPlaceProp(src, nref, 'color', inst.color);
    if (inst.rot) src = DSL.rotatePart(src, nref, inst.rot);
    applySource(src, { keepRuntimes: false, keepView: true, probes: S.probes });
    S.selected = nref;
    renderCircuit(); renderInspector(true);
    toast(nref + ' criado a partir de ' + ref + '.', 'ok');
    return nref;
  }

  function circuitPartMenu(ref, x, y) {
    if (!ref || !global.CTX) return;
    S.selected = ref;
    renderCircuit(); renderInspector(true);
    const inst = partById(ref);
    if (!inst) return;
    global.CTX.open(x, y, [
      { label: 'Editar ' + ref, icon: 'edit', action: function () { S.selected = ref; renderCircuit(); renderInspector(true); } },
      { label: 'Clonar', icon: 'clone', hint: 'mesmas propriedades', action: function () { duplicatePart(ref); } },
      { label: 'Girar 90°', icon: 'rotate', action: function () { rotateSelected((inst.rot + 90) % 360); } },
      '-',
      { label: 'Excluir', icon: 'trash', danger: true, action: function () { removePartByRef(ref); } }
    ]);
  }

  const ENV_FIELDS = [
    { k: 'temperature', label: 'Temperatura', unit: '°C', min: -10, max: 60, step: 0.5, def: 24 },
    { k: 'humidity', label: 'Umidade', unit: '%', min: 0, max: 100, step: 1, def: 55 },
    { k: 'pressure', label: 'Pressão', unit: 'hPa', min: 850, max: 1100, step: 1, def: 1013 },
    { k: 'lux', label: 'Luminosidade', unit: 'lux', min: 0, max: 2000, step: 10, def: 350 },
    { k: 'pot', label: 'Potenciômetro', unit: '%', min: 0, max: 1, step: 0.01, def: 0.5 },
    { k: 'soil', label: 'Umidade do solo', unit: '%', min: 0, max: 100, step: 1, def: 40 },
    { k: 'distance', label: 'Distância (HC-SR04)', unit: 'cm', min: 2, max: 400, step: 1, def: 100 },
    { k: 'gas', label: 'Gás / CO₂ (MQ)', unit: 'ppm', min: 0, max: 1000, step: 5, def: 120 },
    { k: 'air', label: 'Qualidade do ar', unit: 'ppm', min: 0, max: 1000, step: 5, def: 120 },
    { k: 'sound', label: 'Som', unit: '0..1', min: 0, max: 1, step: 0.01, def: 0.2 },
    { k: 'current', label: 'Corrente (ACS/SCT)', unit: 'A', min: 0, max: 30, step: 0.1, def: 0 },
    { k: 'voltage', label: 'Tensão AC (ZMPT)', unit: 'V', min: 0, max: 250, step: 1, def: 127 },
    { k: 'flow', label: 'Fluxo de água', unit: 'L/min', min: 0, max: 30, step: 0.1, def: 0 },
    { k: 'level', label: 'Nível de água', unit: '%', min: 0, max: 100, step: 1, def: 40 },
    { k: 'weight', label: 'Peso (célula)', unit: 'kg', min: 0, max: 5, step: 0.05, def: 0 },
    { k: 'pm', label: 'Partículas (PMS)', unit: 'µg/m³', min: 0, max: 500, step: 1, def: 12 }
  ];
  const ENV_TOGGLES = [
    ['motion', 'Movimento (PIR/radar)'], ['presence', 'Presença (fotoelétrico)'],
    ['flame', 'Chama detectada'], ['rain', 'Chuva'], ['metal', 'Metal (indutivo)'],
    ['touch', 'Toque (TTP223)'], ['tilt', 'Inclinado (SW-520D)'],
    ['vibration', 'Vibração (SW-420)'], ['magnetic', 'Ímã (Hall A3144)']
  ];

  function renderEnvPanel() {
    const box = $('#side-data');
    if (!box) return;
    const rows = ENV_FIELDS.map(function (f) {
      const val = S.env[f.k] === undefined ? f.def : Number(S.env[f.k]);
      const shown = f.k === 'pot' ? Math.round(val * 100) + ' %' : (Math.round(val * 100) / 100) + ' ' + f.unit;
      return '<div class="env-item"><label>' + f.label + ' <b id="envv-' + f.k + '">' + shown + '</b></label>' +
        '<input type="range" data-env="' + f.k + '" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + val + '"></div>';
    }).join('');
    const toggles = ENV_TOGGLES.map(function (t) {
      return '<div class="env-item"><label class="toggle"><input type="checkbox" id="envT-' + t[0] + '"' + (S.env[t[0]] ? ' checked' : '') + '> ' + t[1] + '</label></div>';
    }).join('');
    const uid = String(S.env.nfcuid || '04A23B7C').toUpperCase();
    const blk = String(S.env.nfcblock || 'DEADBEEF');
    box.innerHTML = '' +
      '<div class="section-title">Ambiente físico</div>' +
      '<div class="env-grid">' +
        '<div class="env-item"><label class="toggle"><input type="checkbox" id="envUsb"' + (S.env.usb !== false ? ' checked' : '') + '> USB conectado (5 V)</label></div>' +
        toggles + rows + '</div>' +
      '<div class="section-title">Cartão RFID de teste</div>' +
      '<div class="env-grid" style="grid-template-columns:1fr 1fr">' +
        '<div class="env-item"><label>UID (hex) <b id="envv-nfcuid">' + esc(uid) + '</b></label>' +
        '<input type="text" id="envNfcUid" maxlength="16" spellcheck="false" value="' + esc(uid) + '"></div>' +
        '<div class="env-item"><label>Bloco/setor (hex)</label>' +
        '<input type="text" id="envNfcBlock" maxlength="32" spellcheck="false" value="' + esc(blk) + '"></div>' +
      '</div>' +
      '<div class="row-btns"><button class="btn small" id="btnEnvReset">Restaurar padrão</button>' +
      '<button class="btn small" id="btnEnvApply">Aplicar ao firmware</button></div>' +
      '<div style="color:var(--dim);font-size:10.5px;line-height:1.6;margin-top:8px">Sensores analógicos seguem estes valores imediatamente. O firmware lê via analogRead/DHT/BME280/PIR. Cada sensor também tem slider próprio ao ser selecionado no circuito.</div>';

    $$('#side-data input[data-env]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        const k = this.dataset.env, v = parseFloat(this.value);
        const f = ENV_FIELDS.filter(function (x) { return x.k === k; })[0];
        S.env[k] = v;
        $('#envv-' + k).textContent = k === 'pot' ? Math.round(v * 100) + ' %' : (Math.round(v * 100) / 100) + ' ' + f.unit;
        S.sim.setEnv({ [k]: v });
        S.source = DSL.setEnv(S.source, k, v);
        solve(); renderCircuit(); persist();
      });
    });
    const toggleIds = [['envUsb', 'usb']].concat(ENV_TOGGLES.map(function (t) { return ['envT-' + t[0], t[0]]; }));
    toggleIds.forEach(function (t) {
      const el = $('#' + t[0]);
      if (!el) return;
      el.addEventListener('change', function () {
        S.env[t[1]] = this.checked;
        S.sim.setEnv({ [t[1]]: this.checked });
        S.source = DSL.setEnv(S.source, t[1], this.checked ? 1 : 0);
        solve(); renderCircuit(); renderPcb(); persist();
      });
    });
    const uidEl = $('#envNfcUid'), blkEl = $('#envNfcBlock');
    if (uidEl) uidEl.addEventListener('change', function () {
      const v = this.value.replace(/[^0-9a-f]/gi, '').toUpperCase().slice(0, 16) || '04A23B7C';
      S.env.nfcuid = v;
      this.value = v;
      $('#envv-nfcuid').textContent = v;
      S.sim.setEnv({ nfcuid: v });
      S.source = DSL.setEnv(S.source, 'nfcuid', v);
      solve(); persist();
      toast('Cartão RFID de teste: UID ' + v, 'ok');
    });
    if (blkEl) blkEl.addEventListener('change', function () {
      const v = this.value.replace(/[^0-9a-f]/gi, '').toUpperCase().slice(0, 32) || 'DEADBEEF';
      S.env.nfcblock = v;
      this.value = v;
      S.sim.setEnv({ nfcblock: v });
      S.source = DSL.setEnv(S.source, 'nfcblock', v);
      solve(); persist();
    });
    $('#btnEnvReset').addEventListener('click', function () {
      ENV_FIELDS.forEach(function (f) { S.env[f.k] = f.def; S.source = DSL.setEnv(S.source, f.k, f.def); });
      ENV_TOGGLES.forEach(function (t) { S.env[t[0]] = false; S.source = DSL.setEnv(S.source, t[0], 0); });
      S.env.usb = true; S.env.nfcuid = '04A23B7C'; S.env.nfcblock = 'DEADBEEF';
      S.source = DSL.setEnv(S.source, 'nfcuid', '04A23B7C');
      S.source = DSL.setEnv(S.source, 'nfcblock', 'DEADBEEF');
      delete S.env.metal; delete S.env.presence; delete S.env.touch; delete S.env.tilt; delete S.env.vibration; delete S.env.magnetic;
      S.sim.setEnv(S.env);
      renderEnvPanel(); solve(); renderCircuit(); persist();
      toast('Ambiente restaurado.', 'ok');
    });
    $('#btnEnvApply').addEventListener('click', function () {
      S.runtimes.forEach(function (rt) { rt.env = S.sim.env; });
      toast('Ambiente aplicado aos firmwares em execução.', 'ok');
    });
  }

  function updateProblems() {
    const box = $('#side-log');
    if (!box || !S.project) return;
    const items = [];
    S.project.errors.forEach(function (e) { items.push('<div style="color:#fca5a5;font-family:var(--mono);font-size:10.5px;padding:3px 0">erro · linha ' + (e.line || 0) + ': ' + esc(e.msg) + '</div>'); });
    S.project.warnings.forEach(function (w) { items.push('<div style="color:#fde68a;font-family:var(--mono);font-size:10.5px;padding:3px 0">aviso · ' + (w.line ? 'linha ' + w.line + ': ' : '') + esc(w.msg) + '</div>'); });
    ((S.result && S.result.faults) || []).forEach(function (f) {
      const what = f.blown ? 'fusível aberto (curto protegido)' : (f.kind === 'short' ? 'curto / fonte sobrecarregada' : 'sobrecorrente');
      items.push('<div style="color:#fca5a5;font-family:var(--mono);font-size:10.5px;padding:3px 0">falha · ' + esc(f.ref) + ': ' + what +
        ' — passa ' + fmtAmp(f.current) + ', limite ' + fmtAmp(f.limit) + '</div>');
    });
    Object.keys(S.compile).forEach(function (ref) {
      const c = S.compile[ref];
      if (!c.ok) items.push('<div style="color:#fca5a5;font-family:var(--mono);font-size:10.5px;padding:3px 0">firmware ' + ref + (c.line ? ' · linha ' + c.line : '') + ': ' + esc(c.error) +
        (c.hint ? '<br><span style="color:#fbbf24">dica: ' + esc(c.hint) + '</span>' : '') + '</div>');
    });
    S.runtimes.forEach(function (rt) {
      if (rt.error) items.push('<div style="color:#fca5a5;font-family:var(--mono);font-size:10.5px;padding:3px 0">runtime ' + rt.ref + (rt.errorLine ? ' · linha ' + rt.errorLine : '') + ': ' + esc(rt.error) + '</div>');
    });
    if (S.drc) {
      S.drc.errors.forEach(function (e) { items.push('<div style="color:#fca5a5;font-family:var(--mono);font-size:10.5px;padding:3px 0">DRC: ' + esc(e.msg || e) + '</div>'); });
      S.drc.warnings.forEach(function (w) { items.push('<div style="color:#fde68a;font-family:var(--mono);font-size:10.5px;padding:3px 0">DRC: ' + esc(w.msg || w) + '</div>'); });
    }
    if (!items.length) items.push('<div style="color:var(--accent2);font-size:11.5px;line-height:1.6">Nenhum problema detectado.<br>Solver, firmware e DRC dentro do esperado.</div>');
    box.innerHTML = '<div class="section-title">Diagnóstico</div>' + items.join('') +
      '<div class="section-title">Resumo do solver</div>' +
      '<div style="font-family:var(--mono);font-size:10.5px;color:var(--muted);line-height:1.7">' +
      (S.result ? ('convergiu: ' + (S.result.converged ? 'sim' : 'NÃO') + '<br>iterações: ' + S.result.iters + '<br>tempo: ' + (S.result.solveMs || 0).toFixed(2) + ' ms<br>nós: ' + (S.result.nodeNames || []).length) : 'sem resultado') +
      '</div>';
  }

  /* ------------------------------------------------------------------ */
  /* firmware                                                            */
  /* ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ */
  /* Bibliotecas do firmware                                             */
  /* ------------------------------------------------------------------ */
  const LIB_STORE = 'circuitolab.libs.v1';
  function libEsc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function libsInstalled() {
    let list = [];
    try { list = JSON.parse(window.localStorage.getItem(LIB_STORE) || '[]'); } catch (e) { list = []; }
    return Array.isArray(list) ? list : [];
  }
  function libsSave(list) {
    try { window.localStorage.setItem(LIB_STORE, JSON.stringify(list)); } catch (e) {}
    S.libraries = list.slice();
  }
  function libsCatalog() { return (global.FW && global.FW.LIBRARIES) || []; }
  function libsRender() {
    const box = $('#fwLibsList');
    if (!box) return;
    const installed = libsInstalled();
    const q = ($('#fwLibSearch') && $('#fwLibSearch').value || '').trim().toLowerCase();
    const only = !!($('#fwLibInstalledOnly') && $('#fwLibInstalledOnly').checked);
    const rows = libsCatalog().filter(function (l) {
      if (only && installed.indexOf(l.id) < 0) return false;
      if (!q) return true;
      return (l.name + ' ' + l.author + ' ' + l.desc + ' ' + l.tags + ' ' + l.include).toLowerCase().indexOf(q) >= 0;
    });
    box.innerHTML = rows.map(function (l) {
      const on = installed.indexOf(l.id) >= 0;
      return '<div class="fw-lib' + (on ? ' inst' : '') + '" data-lib="' + libEsc(l.id) + '">' +
        '<div class="fw-lib-name">' + libEsc(l.name) +
          '<span>' + libEsc(l.author) + ' · v' + libEsc(l.version) + ' · &lt;' + libEsc(l.include) + '&gt;</span>' +
          (l.supported ? '<span class="fw-lib-badge js">JS</span>' : '<span class="fw-lib-badge ref">placa real</span>') +
          (on ? '<span class="fw-lib-badge on">instalada</span>' : '') +
        '</div>' +
        '<div class="fw-lib-desc">' + libEsc(l.desc) + '</div>' +
        '<div class="fw-lib-tags">' + libEsc(l.tags) + '</div>' +
        '<div class="fw-lib-acts">' +
          (l.supported
            ? '<button class="btn small ' + (on ? 'ghost' : 'primary') + '" data-lib-toggle="' + libEsc(l.id) + '">' + (on ? 'desinstalar' : 'instalar') + '</button>'
            : '<button class="btn small ghost" data-lib-toggle="' + libEsc(l.id) + '">' + (on ? 'remover' : 'registrar') + '</button>') +
          '<a class="btn small ghost" href="' + libEsc(l.url) + '" target="_blank" rel="noopener">oficial ↗</a>' +
        '</div>' +
      '</div>';
    }).join('') || '<p class="fw-libs-hint">Nenhuma biblioteca com esse filtro.</p>';
    const btn = $('#btnLibs');
    if (btn) btn.textContent = 'bibliotecas' + (installed.length ? ' (' + installed.length + ')' : '');
    box.querySelectorAll('[data-lib-toggle]').forEach(function (b) {
      b.addEventListener('click', function () { libsToggle(b.getAttribute('data-lib-toggle')); });
    });
  }
  function libsInclude(include) {
    const ed = $('#codeEditor');
    if (!ed) return;
    const inc = '#include <' + include + '>';
    if (new RegExp('#include\\s*[<"]' + include.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[>"]').test(ed.value)) return;
    const lines = ed.value.split('\n');
    let at = 0;
    for (let i = 0; i < lines.length; i++) {
      if (/^\s*#include\s*[<"]/.test(lines[i])) at = i + 1;
      else if (lines[i].trim() && !/^\s*\/\//.test(lines[i])) break;
    }
    lines.splice(at, 0, inc);
    ed.value = lines.join('\n');
    if (S.editRef) {
      S.nodes[S.editRef] = ed.value;
      if (global.ROBOT && global.ROBOT.codeEdited) global.ROBOT.codeEdited(S.editRef, ed.value);
    }
    ed.dispatchEvent(new Event('input', { bubbles: true }));
    ed.scrollTop = 0;
  }
  function libsToggle(id) {
    const lib = libsCatalog().filter(function (l) { return l.id === id; })[0];
    if (!lib) return;
    const list = libsInstalled();
    const at = list.indexOf(id);
    if (at >= 0) {
      list.splice(at, 1);
      libsSave(list);
      toast('Biblioteca ' + lib.name + ' removida do projeto.', 'warn');
    } else {
      list.push(id);
      libsSave(list);
      libsInclude(lib.include);
      toast('Biblioteca ' + lib.name + ' instalada no sketch' + (lib.supported ? ' (API JS real).' : ' (referência para a placa real).'), lib.supported ? 'ok' : 'warn');
    }
    libsRender();
  }
  function bindLibraries() {
    const btn = $('#btnLibs'), panel = $('#fwLibs');
    if (!btn || !panel) return;
    const search = $('#fwLibSearch'), only = $('#fwLibInstalledOnly');
    btn.addEventListener('click', function () {
      panel.hidden = !panel.hidden;
      btn.classList.toggle('on', !panel.hidden);
      if (!panel.hidden) { libsRender(); if (search) search.focus(); }
    });
    const close = $('#fwLibsClose');
    if (close) close.addEventListener('click', function () { panel.hidden = true; btn.classList.remove('on'); });
    if (search) search.addEventListener('input', libsRender);
    if (only) only.addEventListener('change', libsRender);
    libsRender();
  }

  function bindFirmware() {
    const ed = $('#codeEditor');
    ed.addEventListener('input', function () {
      if (!S.editRef) return;
      S.nodes[S.editRef] = ed.value;
      if (global.ROBOT && global.ROBOT.codeEdited) global.ROBOT.codeEdited(S.editRef, ed.value);
      updateLineNumbers();
      persist();
      clearTimeout(ed._t);
      ed._t = setTimeout(function () {
        const ref = S.editRef;
        const mcu = mcuParts().filter(function (m) { return m.ref === ref; })[0];
        if (mcu) {
          const c = FW.compile(ed.value, compileOpts(mcu));
          S.compile[ref] = {
            ok: c.ok, error: c.error || null, rawError: c.rawError || null,
            line: c.line || 0, column: c.column || 0, frame: c.frame || '', hint: c.hint || '',
            sourceLine: c.sourceLine || '', code: c.code || '', warnings: c.warnings || [],
            lang: c.lang || 'cpp'
          };
          updateLineNumbers();
          setCompileStatus(ref);
          updateProblems();
        }
      }, 650);
    });
    ed.addEventListener('scroll', function () { $('#lineNums').scrollTop = ed.scrollTop; });
    ed.addEventListener('keydown', function (ev) {
      if (ev.key === 'Tab') {
        ev.preventDefault();
        const s = this.selectionStart, e = this.selectionEnd;
        this.value = this.value.slice(0, s) + '  ' + this.value.slice(e);
        this.selectionStart = this.selectionEnd = s + 2;
        this.dispatchEvent(new Event('input'));
      }
    });
    $('#nodeSel').addEventListener('change', function () {
      S.editRef = this.value;
      loadEditor();
    });
    $('#btnCompile').addEventListener('click', function () {
      if (!S.editRef) return;
      const ref = S.editRef;
      S.nodes[ref] = $('#codeEditor').value;
      const ok = recompileRuntime(ref, true);
      S.selected = ref;
      if (!ok) {
        toast('Corrija o erro na linha ' + ((S.compile[ref] && S.compile[ref].line) || '?') + ' antes de reiniciar.', 'err');
        return;
      }
      setTab('circuit');
      renderCircuit();
      toast('Firmware ' + ref + ' reiniciado.', 'ok');
    });
  }

  /* ------------------------------------------------------------------ */
  /* PCB                                                                 */
  /* ------------------------------------------------------------------ */
  const PCB_MODES = {
    dupla: { name: '2 faces', short: '2 faces', desc: 'dupla face com vias e plano GND na face inferior' },
    simples: { name: '1 face', short: '1 face', desc: 'face simples: tudo na face superior, GND roteado' },
    acido: { name: 'Ácido (fios únicos)', short: 'ácido', desc: 'face simples para corrosão: trilhas grossas, fios únicos e GND roteado' },
    jumper: { name: 'Jumpers (laser + GND)', short: 'jumpers', desc: 'face superior + jumpers na face inferior entre furos laser, GND em toda a placa' },
    laser: { name: 'Gravado a laser (GND total)', short: 'laser', desc: 'face única: plano GND em toda a placa e canais de isolamento gravados a laser em volta das trilhas' }
  };
  function pcbModeInfo() { return PCB_MODES[S.pcbMode] || PCB_MODES.dupla; }
  function pcbHasPour() { return S.pcbMode === 'dupla' || S.pcbMode === 'jumper'; }
  function pcbPourOpts() { return S.pcbMode === 'jumper' ? { pitch: 1.0, width: 0.42 } : {}; }
  function pcbSyncLaser() {
    S.laserIso = (S.pcbMode === 'laser' && S.routed && S.layout)
      ? PCB.laserIsolation(S.project, S.layout, S.routed) : null;
  }

  function pcbWorld(ev) {
    const cv = $('#pcbCanvas');
    const r = cv.getBoundingClientRect();
    const v = S.pcbView;
    return { x: (ev.clientX - r.left - v.ox) / v.scale, y: (ev.clientY - r.top - v.oy) / v.scale };
  }

  function pcbPartAt(x, y) {
    const list = (S.project && S.project.parts) || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const inst = list[i];
      const a = -(inst.rot || 0) * Math.PI / 180;
      const dx = x - inst.x, dy = y - inst.y;
      const lx = dx * Math.cos(a) - dy * Math.sin(a);
      const ly = dx * Math.sin(a) + dy * Math.cos(a);
      if (Math.abs(lx) <= inst.part.w / 2 + 0.6 && Math.abs(ly) <= inst.part.h / 2 + 0.6) return inst;
    }
    return null;
  }

  function applyPcbEdit(src, ref, reroute) {
    const view = { scale: S.pcbView.scale, ox: S.pcbView.ox, oy: S.pcbView.oy };
    const wasRouted = !!(reroute && S.routed);
    applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes, keepSelection: true });
    S.pcbView = view;
    S.pcbSel = ref && partById(ref) ? ref : null;
    if (wasRouted) doRoute(true);
    else { renderPcb(); updatePcbInfo(); }
  }

  function pcbRotateSelected() {
    if (!S.pcbSel) { toast('Selecione um componente na PCB primeiro.', 'err'); return; }
    const inst = partById(S.pcbSel);
    if (!inst) return;
    applyPcbEdit(DSL.rotatePart(S.source, S.pcbSel, (inst.rot + 90) % 360), S.pcbSel, !!S.routed);
    toast(S.pcbSel + ' girado para ' + ((inst.rot + 90) % 360) + '°.', 'ok');
  }

  function pcbRemoveSelected() {
    if (!S.pcbSel) { toast('Selecione um componente na PCB primeiro.', 'err'); return; }
    const ref = S.pcbSel;
    applyPcbEdit(DSL.removePart(S.source, ref), null, !!S.routed);
    toast(ref + ' removido da placa e do circuito.', 'ok');
  }

  function pcbNudge(dx, dy) {
    if (!S.pcbSel) return false;
    const inst = partById(S.pcbSel);
    if (!inst) return false;
    const p = S.project;
    const halfW = (inst.rot % 180 === 0 ? inst.part.w : inst.part.h) / 2;
    const halfH = (inst.rot % 180 === 0 ? inst.part.h : inst.part.w) / 2;
    const nx = clamp(inst.x + dx, halfW + 0.8, p.w - halfW - 0.8);
    const ny = clamp(inst.y + dy, halfH + 0.8, p.h - halfH - 0.8);
    applyPcbEdit(DSL.movePart(S.source, S.pcbSel, nx, ny), S.pcbSel, !!S.routed);
    return true;
  }

  function updatePcbInfo() {
    const info = $('#pcbInfo');
    if (!info) return;
    const mode = pcbModeInfo();
    let txt;
    if (!S.routed) txt = mode.short + ' · sem roteamento — arraste componentes; A autorroteia, D verifica DRC, R gira, Del remove.';
    else {
      const st = S.routed.stats || {};
      const drc = S.drc || { errors: [], warnings: [], connectedPct: 0 };
      txt = mode.short + ' · ' + st.nets + ' redes · ' + st.routed + ' roteadas · ' + st.vias + ' vias' +
        (st.jumpers ? ' · ' + st.jumpers + ' jumper(s) ' + (st.jumperLength || 0).toFixed(0) + ' mm' : '') +
        (!st.jumpers && st.bottomSegs ? ' · face inferior: ' + st.bottomSegs + ' trechos ' + (st.bottomLength || 0).toFixed(0) + ' mm' : '') + ' · ' +
        (st.totalLength || 0).toFixed(0) + ' mm · DRC ' + drc.errors.length + 'e/' + drc.warnings.length + 'w · ' +
        (drc.connectedPct || 0).toFixed(0) + '% conectado';
    }
    if (S.pcbManual) txt += ' · edição manual (' + (S.pcbUndo.length ? 'Ctrl+Z desfaz' : 'sem histórico') + ')';
    const sel = S.pcbSel && partById(S.pcbSel);
    if (sel) txt += '  |  ' + sel.ref + ' @ ' + sel.x.toFixed(1) + ',' + sel.y.toFixed(1) + ' mm · ' + sel.rot + '°';
    info.textContent = txt;
  }

  function pcbApplyPlacement(place) {
    if (!place || !place.moved) return false;
    let src = S.source;
    place.parts.forEach(function (p) {
      src = DSL.movePart(src, p.ref, p.x, p.y);
      src = DSL.rotatePart(src, p.ref, p.rot);
    });
    const view = { scale: S.pcbView.scale, ox: S.pcbView.ox, oy: S.pcbView.oy };
    applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes, keepSelection: true });
    S.pcbView = view;
    S.layout = PCB.layout(S.project);
    return true;
  }
  // opções de posicionamento: peso alto de cruzamento deixa o layout mais
  // planarizável (menos jumpers na face única sem sacrificar o comprimento)
  function placeOpts(extra) {
    return Object.assign({ crossWeight: 45 }, extra || {});
  }
  // organiza e gira os componentes para encurtar conexões e abrir corredores
  function pcbAutoArrange(quiet) {
    if (!S.project) return false;
    const place = PCB.autoPlace(S.project, placeOpts());
    if (!place.moved) {
      if (!quiet) toast('O posicionamento atual já está organizado.', '');
      return false;
    }
    pcbApplyPlacement(place);
    if (!quiet) toast('Componentes organizados e girados para maximizar as conexões.', 'ok');
    return true;
  }

  // Organização geral (esquema + PCB): empacota por afinidade de rede e gira
  // cada componente para caber e encurtar as conexões.
  function organizeProject(quiet) {
    if (!S.project || S.project.parts.length < 2) {
      if (!quiet) toast('Adicione pelo menos duas peças para organizar.', '');
      return false;
    }
    const place = PCB.autoPlace(S.project, placeOpts());
    if (!place.moved) {
      if (!quiet) toast('O posicionamento atual já está organizado.', '');
      return false;
    }
    let src = S.source;
    place.parts.forEach(function (p) {
      src = DSL.movePart(src, p.ref, p.x, p.y);
      src = DSL.rotatePart(src, p.ref, p.rot);
    });
    applySource(src, { keepRuntimes: true, keepView: true, probes: S.probes, keepSelection: true });
    fitCircuit();
    if (S.routed) {
      try {
        S.layout = PCB.layout(S.project);
        S.routed = PCB.route(S.project, S.layout, { mode: S.pcbMode, tries: 2 });
        S.drc = PCB.drc(S.project, S.layout, S.routed);
        S.pour = PCB.gndHatch(S.project, S.layout, S.routed);
      } catch (e) { S.routed = null; S.drc = null; S.pour = null; }
    }
    renderCircuit();
    if (S.tab === 'pcb') renderPcb();
    updatePcbInfo();
    if (!quiet) toast('Componentes organizados e girados para melhorar o layout.', 'ok');
    return true;
  }
  // qualidade do roteamento: falhas e fios de ligação mandam; comprimento desempata
  function pcbRouteQuality(r) {
    if (!r) return Infinity;
    const st = r.stats || {};
    return r.failed.length * 1e6 + (st.links || 0) * 1000 + (st.vias || 0) * 5 + (st.totalLength || 0) * 0.01;
  }
  // testa algumas organizações/giros diferentes usando o mesmo roteador e
  // aplica só a que realmente melhora (mesma ideia da matriz pré-calculada)
  function pcbTryAutoPlace() {
    const variants = [];
    const seen = {};
    [{}, { gap: 1.6, step: 2.54 }, { anchor: 'left' }, { anchor: 'right' }].forEach(function (opt) {
      const p = PCB.autoPlace(S.project, placeOpts(opt));
      if (!p.moved) return;
      const key = p.parts.map(function (q) { return q.ref + ':' + q.x.toFixed(2) + ',' + q.y.toFixed(2) + 'r' + q.rot; }).join('|');
      if (seen[key]) return;
      seen[key] = 1;
      variants.push(p);
    });
    if (!variants.length) return null;
    const cloneFor = function (place) {
      const moved = {};
      place.parts.forEach(function (p) { moved[p.ref] = p; });
      const clone = Object.assign({}, S.project, {
        parts: S.project.parts.map(function (inst) {
          const p = moved[inst.ref];
          return p ? Object.assign({}, inst, { x: p.x, y: p.y, rot: p.rot }) : inst;
        })
      });
      clone.netlist = S.project.netlist;
      return clone;
    };
    let best = null;
    for (let i = 0; i < variants.length; i++) {
      const place = variants[i];
      const clone = cloneFor(place);
      const lay = PCB.layout(clone);
      const trial = PCB.route(clone, lay, { mode: S.pcbMode, tries: 2 });
      const q = pcbRouteQuality(trial);
      if (!best || q < best.q) best = { place: place, route: trial, layout: lay, q: q };
      // fechou 100% nesta variante: as demais não podem melhorar a conectividade
      // e cada tentativa custa segundos — encerra cedo.
      if (!trial.failed.length && !((trial.stats || {}).links || 0)) break;
    }
    if (!best || !S.routed || best.q >= pcbRouteQuality(S.routed)) return null;
    pcbApplyPlacement(best.place);
    return { route: best.route, layout: best.layout };
  }

  /* ---------- autorouter na tela de carregamento (Web Worker) ---------- */
  function pcbWorkerAvailable() {
    return typeof Worker === 'function' && !global.__pcbNoWorker;
  }

  function showPcbBusy(on, msg, pct) {
    const box = $('#pcbBusy');
    if (!box) return;
    box.hidden = !on;
    if (!on) return;
    const txt = $('#pcbBusyText');
    if (txt && msg) txt.textContent = msg;
    const p = Math.round(clamp(pct === undefined ? 0.05 : pct, 0, 1) * 100);
    const bar = $('#pcbBusyBar');
    if (bar) bar.style.width = p + '%';
    const pc = $('#pcbBusyPct');
    if (pc) pc.textContent = p + '%';
  }

  function routeInWorker(source, mode, seq, onProgress) {
    return new Promise(function (resolve, reject) {
      let w = null;
      try { w = new Worker('js/pcb-worker.js'); } catch (e) { reject(e); return; }
      S.pcbWorker = w;
      const done = function () {
        try { w.terminate(); } catch (e) { /* ignore */ }
        if (S.pcbWorker === w) S.pcbWorker = null;
      };
      w.onmessage = function (ev) {
        const d = ev.data || {};
        if (d.stage === 'progress') { onProgress(d); return; }
        done();
        if (d.ok) resolve(d);
        else reject(new Error(d.error || 'O roteador não conseguiu gerar a placa.'));
      };
      w.onerror = function (e) {
        done();
        reject(new Error((e && e.message) || 'Web Worker indisponível neste navegador.'));
      };
      w.postMessage({ id: seq, source: String(source || ''), mode: mode });
    });
  }

  function applyRoutedResult(layout, routed, drcResult, placementMsg, quiet, hadManual, t0) {
    S.layout = layout;
    S.routed = routed;
    S.drc = drcResult || PCB.drc(S.project, S.layout, S.routed);
    S.pour = pcbHasPour() ? PCB.gndHatch(S.project, S.layout, S.routed, pcbPourOpts()) : null;
    pcbSyncLaser();
    S.fab = null;
    S.pcbManual = false; S.pcbUndo = []; S.pcbTraceHi = null; S.pcbDraft = null;
    const st = S.routed.stats || {};
    updatePcbInfo();
    renderPcb();
    updateProblems();
    updateHeaderStatus();
    if (hadManual) toast('As trilhas editadas à mão foram refeitas pelo autorroteamento.', '');
    if (!quiet) {
      const ms = (performance.now() - t0).toFixed(0);
      const pend = (st.failed || 0) + ((st.oneSide && st.links) || 0);
      toast('Roteado em ' + ms + ' ms (' + pcbModeInfo().short + '): ' + st.routed + '/' + st.nets + ' redes, ' + st.vias + ' vias' +
        (st.jumpers ? ', ' + st.jumpers + ' jumpers' : (!st.bottomSegs ? '' : ', face inferior ' + (st.bottomLength || 0).toFixed(0) + ' mm')) +
        (st.links ? ', ' + st.links + ' fio(s) de ligação' : '') +
        ', ' + (st.failed || 0) + ' falhas.' + placementMsg, pend ? 'err' : 'ok');
      status('Autorouter (' + pcbModeInfo().short + '): ' + (st.failed || 0) + ' conexões sem rota' +
        (st.links ? ' e ' + st.links + ' fio(s) de ligação' : '') + '.', pend ? 'err' : 'ok');
    }
    return true;
  }

  function doRouteSync(quiet, hadManual, t0) {
    if (!S.project) return false;
    if (!S.layout) S.layout = PCB.layout(S.project);
    try {
      S.routed = PCB.route(S.project, S.layout, { mode: S.pcbMode });
      let placementMsg = '';
      const st0 = S.routed.stats || {};
      const needsPlace = S.routed.failed.length > 0 || (st0.oneSide && (st0.links || 0) > 0);
      if (needsPlace && S.pcbMode !== 'laser' && S.project.parts.length <= 60) {
        const beforeF = S.routed.failed.length, beforeL = st0.links || 0;
        const trial = pcbTryAutoPlace();
        if (trial) {
          S.routed = trial.route;
          S.layout = trial.layout;
          const afterF = S.routed.failed.length, afterL = (S.routed.stats && S.routed.stats.links) || 0;
          const gained = (beforeF - afterF) + (beforeL - afterL);
          placementMsg = ' Componentes reorganizados e girados' +
            (gained > 0 ? ' (' + gained + ' conexão(ões) recuperada(s))' : '') + '.';
        }
      }
      return applyRoutedResult(S.layout, S.routed, null, placementMsg, quiet, hadManual, t0);
    } catch (e) {
      toast('Falha no autorouter: ' + e.message, 'err');
      status('Autorouter: ' + e.message, 'err');
      return false;
    }
  }

  function doRoute(quiet) {
    if (!S.project) return false;
    if (!S.layout) S.layout = PCB.layout(S.project);
    const hadManual = !!S.pcbManual;
    const t0 = performance.now();
    // uma rota por vez: a anterior é descartada para não competir pela CPU
    if (S.pcbWorker) {
      try { S.pcbWorker.terminate(); } catch (e) { /* ignore */ }
      S.pcbWorker = null;
    }
    S.pcbRouteSeq++;
    const seq = S.pcbRouteSeq;
    if (pcbWorkerAvailable() && S.source) {
      // o cálculo roda fora da thread da interface: nada de tela congelada
      S.pcbRouting = true;
      showPcbBusy(true, 'Roteando de fora para dentro…', 0.04);
      routeInWorker(S.source, S.pcbMode, seq, function (d) {
        if (seq === S.pcbRouteSeq) showPcbBusy(true, d.msg, d.pct);
      }).then(function (res) {
        if (seq !== S.pcbRouteSeq) return;
        S.pcbRouting = false;
        showPcbBusy(false);
        let placementMsg = '';
        if (res.place && res.place.moved) {
          pcbApplyPlacement(res.place);
          placementMsg = ' Componentes reorganizados e girados para abrir corredores.';
        }
        applyRoutedResult(res.layout || S.layout, res.route, res.drc, placementMsg, quiet, hadManual, t0);
      }).catch(function (err) {
        if (seq !== S.pcbRouteSeq) return;
        S.pcbRouting = false;
        showPcbBusy(false);
        // worker bloqueado (file://, CSP, navegador antigo): refaz aqui mesmo
        if (global.console && console.warn) console.warn('Autorouter no worker indisponível:', err);
        doRouteSync(quiet, hadManual, t0);
      });
      return true;
    }
    return doRouteSync(quiet, hadManual, t0);
  }

  function syncPcbModeUi() {
    const sel = $('#pcbMode');
    if (sel) sel.value = S.pcbMode;
    const single = !pcbHasPour();
    const bottom = $('#pcbBottom'), pour = $('#pcbPour');
    if (bottom) { bottom.disabled = single; bottom.classList.toggle('on', !single && S.pcbLayers.bottom); }
    if (pour) { pour.disabled = single; pour.classList.toggle('on', !single && S.pcbLayers.pour); }
    const hint = $('#pcbHint');
    if (hint) {
      hint.innerHTML = 'Arraste componentes para mover · <b>R</b> gira · <b>Del</b> remove · <b>setas</b> ajustam · <b>A</b> autorroteia · modo: <b>' +
        pcbModeInfo().name + '</b> — ' + pcbModeInfo().desc + '.';
    }
    updatePcbInfo();
  }

  /* ------------------------------------------------------------------ */
  /* edição manual de trilhas                                            */
  /* ------------------------------------------------------------------ */
  const PCB_TOOLS = {
    sel: { name: 'selecionar', hint: 'Arraste componentes; clique e arraste numa trilha para desviá-la.' },
    move: { name: 'mover trecho', hint: 'Arraste um trecho de trilha para desviá-lo — as pontas continuam ligadas aos pads.' },
    vert: { name: 'mover vértice', hint: 'Arraste uma curva da trilha. Pontas ligadas a pads/vias ficam fixas.' },
    add: { name: 'adicionar vértice', hint: 'Clique num trecho para criar uma curva e arraste-a na hora.' },
    delv: { name: 'remover vértice', hint: 'Clique numa curva da trilha para removê-la.' },
    draw: { name: 'nova trilha', hint: 'Clique sobre um pad e vá clicando nos pontos; duplo clique ou Enter conclui, Esc cancela.' },
    erase: { name: 'apagar', hint: 'Clique num trecho para apagá-lo (Alt+clique apaga a trilha inteira).' }
  };

  function pcbTol() { return Math.max(0.35, 8 / (S.pcbView.scale || 1)); }
  function pcbSnap(v, step) { step = step || 0.5; return Math.round(v / step) * step; }

  function pcbEnsureRouted() {
    if (!S.routed) {
      if (!S.layout) S.layout = PCB.layout(S.project);
      S.routed = {
        traces: [], vias: [], failed: [], mode: S.pcbMode, grid: null,
        stats: { nets: (S.layout.byNet ? Object.keys(S.layout.byNet).length : 0), routed: 0, failed: 0, vias: 0, jumpers: 0, links: 0, jumperLength: 0, totalLength: 0, coupling: 0, mode: S.pcbMode, oneSide: false, keepout: 0 }
      };
      S.drc = PCB.drc(S.project, S.layout, S.routed);
    }
  }

  function pcbAllSegments() {
    const out = [];
    if (!S.routed) return out;
    S.routed.traces.forEach(function (tr) {
      (tr.edges || []).forEach(function (e) {
        for (let i = 1; i < e.pts.length; i++) {
          out.push({ tr: tr, edge: e, i: i, a: e.pts[i - 1], b: e.pts[i] });
        }
      });
    });
    return out;
  }

  function pcbHitSeg(w, tol) {
    let best = null, bd = tol;
    pcbAllSegments().forEach(function (s) {
      const d = PCB.pointSegDist(w.x, w.y, s.a, s.b);
      if (d < bd) { bd = d; best = s; }
    });
    return best;
  }

  function pcbHitVert(w, tol) {
    let best = null, bd = tol;
    if (!S.routed) return null;
    S.routed.traces.forEach(function (tr) {
      (tr.edges || []).forEach(function (e) {
        e.pts.forEach(function (p, i) {
          const d = Math.hypot(w.x - p.x, w.y - p.y);
          if (d < bd) { bd = d; best = { tr: tr, edge: e, i: i, p: p }; }
        });
      });
    });
    return best;
  }

  function pcbPadAt(w, tol) {
    const pads = S.layout ? S.layout.pads : [];
    let best = null, bd = tol;
    pads.forEach(function (p) {
      const hw = (p.w || 0.8) / 2, hh = (p.h || 0.8) / 2;
      const d = Math.max(0, Math.abs(w.x - p.x) - hw) + Math.max(0, Math.abs(w.y - p.y) - hh);
      if (d < bd) { bd = d; best = p; }
    });
    return best;
  }

  function pcbViaAt(w, tol) {
    let best = null, bd = tol;
    (S.routed ? S.routed.vias : []).forEach(function (v) {
      const d = Math.hypot(w.x - v.x, w.y - v.y);
      if (d < bd) { bd = d; best = v; }
    });
    return best;
  }

  function pcbSnapshot() {
    if (!S.routed) return;
    S.pcbUndo.push(JSON.stringify({ traces: S.routed.traces, vias: S.routed.vias, failed: S.routed.failed || [], stats: S.routed.stats || {} }));
    if (S.pcbUndo.length > 40) S.pcbUndo.shift();
  }

  function pcbUndoEdit() {
    if (!S.pcbUndo.length) { toast('Nada para desfazer nas trilhas.', 'err'); return; }
    const prev = JSON.parse(S.pcbUndo.pop());
    if (!S.routed) return;
    S.routed.traces = prev.traces;
    S.routed.vias = prev.vias;
    if (prev.failed) S.routed.failed = prev.failed;
    S.routed.stats = prev.stats || S.routed.stats;
    S.pcbManual = true;
    pcbCommitEdit(true);
    toast('Edição de trilha desfeita.', 'ok');
  }

  function pcbRecalcStats() {
    if (!S.routed) return;
    const st = S.routed.stats || (S.routed.stats = {});
    let len = 0, jumperLen = 0, jumperCount = 0, links = 0;
    const nets = new Set();
    S.routed.traces.forEach(function (tr) {
      nets.add(tr.net);
      (tr.edges || []).forEach(function (e) {
        if (e.link) { links++; return; }
        for (let i = 1; i < e.pts.length; i++) {
          const a = e.pts[i - 1], b = e.pts[i];
          const L = Math.hypot(b.x - a.x, b.y - a.y);
          len += L;
          if ((b.layer === 1 || a.layer === 1) && (a.layer === 1 || b.layer === 1)) {
            jumperCount++; jumperLen += L;
          }
        }
      });
    });
    st.routed = nets.size;
    st.totalLength = len;
    st.jumpers = jumperCount;
    st.jumperLength = jumperLen;
    st.links = links;
    st.vias = (S.routed.vias || []).length;
    st.manual = S.pcbManual || S.routed.traces.some(function (tr) { return tr.manual; });
  }

  function pcbCommitEdit(quiet) {
    if (!S.routed) return;
    pcbRecalcStats();
    S.drc = PCB.drc(S.project, S.layout, S.routed);
    S.pour = pcbHasPour() ? PCB.gndHatch(S.project, S.layout, S.routed, pcbPourOpts()) : null;
    pcbSyncLaser();
    S.fab = null;
    renderPcb();
    updatePcbInfo();
    if (!quiet) updateProblems();
  }

  function pcbSetTool(t) {
    if (!PCB_TOOLS[t]) return;
    S.pcbTool = t;
    S.pcbDragSeg = null; S.pcbDragVert = null; S.pcbCursor = null;
    if (t !== 'draw') S.pcbDraft = null;
    ['sel', 'move', 'vert', 'add', 'delv', 'draw', 'erase'].forEach(function (k) {
      const b = $('#pcbTool' + k.charAt(0).toUpperCase() + k.slice(1));
      if (b) b.classList.toggle('on', k === t);
    });
    const cv = $('#pcbCanvas');
    if (cv) {
      cv.style.cursor = t === 'sel' ? 'default' : (t === 'draw' ? 'crosshair' : (t === 'erase' ? 'not-allowed' : 'grab'));
    }
    const hint = $('#pcbHint');
    if (hint) {
      hint.innerHTML = '<b>' + PCB_TOOLS[t].name + '</b> — ' + PCB_TOOLS[t].hint +
        ' · <b>M</b> mover · <b>V</b> vértice · <b>+</b>/<b>−</b> vértice · <b>N</b> nova trilha · <b>X</b> apagar · <b>S</b> selecionar.';
    }
    renderPcb();
  }

  function pcbBeginSegDrag(hit, w) {
    pcbEnsureRouted();
    const e = hit.edge;
    S.pcbDragSeg = {
      hit: hit, base: e.pts.map(function (p) { return { x: p.x, y: p.y, layer: p.layer }; }),
      i: hit.i, start: { x: w.x, y: w.y }, moved: false
    };
    S.pcbTraceHi = { tr: hit.tr };
  }

  function pcbMoveSegDrag(d, w) {
    const e = d.hit.edge;
    const base = d.base, i = d.i;
    const a = base[i - 1], b = base[i];
    let dx = 0, dy = 0;
    const horiz = Math.abs(a.y - b.y) < 1e-6;
    const vert = Math.abs(a.x - b.x) < 1e-6;
    if (horiz && !vert) dy = w.y - d.start.y;
    else if (vert && !horiz) dx = w.x - d.start.x;
    else {
      const nx = -(b.y - a.y), ny = b.x - a.x;
      const nl = Math.hypot(nx, ny) || 1;
      const dist = ((w.x - d.start.x) * nx + (w.y - d.start.y) * ny) / nl;
      dx = nx / nl * dist; dy = ny / nl * dist;
    }
    const grid = 0.25;
    dx = Math.round(dx / grid) * grid; dy = Math.round(dy / grid) * grid;
    if (!dx && !dy) { e.pts = base.map(function (p) { return Object.assign({}, p); }); return; }
    const j1 = { x: a.x + dx, y: a.y + dy, layer: a.layer };
    const j2 = { x: b.x + dx, y: b.y + dy, layer: b.layer };
    e.pts = base.slice(0, i - 1).concat([Object.assign({}, a), j1, j2, Object.assign({}, b)], base.slice(i + 1));
    d.moved = true;
  }

  function pcbBeginVertDrag(hit, w) {
    if (hit.i <= 0 || hit.i >= hit.edge.pts.length - 1) {
      toast('Esta ponta está presa a um pad ou via. Use "mover trecho" para desviar a trilha.', 'err');
      return false;
    }
    pcbEnsureRouted();
    S.pcbDragVert = { hit: hit, moved: false };
    S.pcbTraceHi = { tr: hit.tr };
    return true;
  }

  function pcbSplitAt(hit, w) {
    const e = hit.edge;
    const a = e.pts[hit.i - 1], b = e.pts[hit.i];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    let t = ((w.x - a.x) * dx + (w.y - a.y) * dy) / l2;
    t = Math.max(0.08, Math.min(0.92, t));
    const p = { x: a.x + dx * t, y: a.y + dy * t, layer: a.layer };
    e.pts.splice(hit.i, 0, p);
    e.manual = true;
    return { tr: hit.tr, edge: e, i: hit.i, p: p };
  }

  function pcbDeleteSeg(hit, whole) {
    pcbEnsureRouted();
    pcbSnapshot();
    const tr = hit.tr, e = hit.edge;
    if (whole) {
      const idx = S.routed.traces.indexOf(tr);
      if (idx >= 0) S.routed.traces.splice(idx, 1);
    } else {
      const a = hit.i - 1;
      const prefix = e.pts.slice(0, a + 1);
      const suffix = e.pts.slice(hit.i);
      const idx = tr.edges.indexOf(e);
      const add = [];
      if (prefix.length >= 2) add.push({ from: prefix[0], to: prefix[prefix.length - 1], pts: prefix, vias: e.vias || [], manual: true });
      if (suffix.length >= 2) add.push({ from: suffix[0], to: suffix[suffix.length - 1], pts: suffix, vias: e.vias || [], manual: true });
      tr.edges.splice.apply(tr.edges, [idx, 1].concat(add));
      if (!tr.edges.length) {
        const ti = S.routed.traces.indexOf(tr);
        if (ti >= 0) S.routed.traces.splice(ti, 1);
      }
    }
    S.pcbManual = true;
    S.pcbTraceHi = null;
    pcbCommitEdit(true);
  }

  function pcbToolDown(w, ev) {
    const tol = pcbTol();
    if (S.pcbTool === 'draw') { pcbDrawDown(w, ev); return true; }
    if (S.pcbTool === 'move') {
      const hit = pcbHitSeg(w, tol);
      if (!hit) { toast('Clique sobre uma trilha para arrastá-la.', 'err'); return true; }
      pcbBeginSegDrag(hit, w);
      renderPcb();
      return true;
    }
    if (S.pcbTool === 'vert') {
      const v = pcbHitVert(w, tol);
      if (!v) { toast('Clique sobre uma curva de trilha.', 'err'); return true; }
      if (pcbBeginVertDrag(v, w)) renderPcb();
      return true;
    }
    if (S.pcbTool === 'add') {
      const hit = pcbHitSeg(w, tol);
      if (!hit) { toast('Clique sobre um trecho de trilha.', 'err'); return true; }
      pcbEnsureRouted();
      pcbSnapshot();
      const v = pcbSplitAt(hit, w);
      S.pcbDragVert = { hit: v, moved: true };
      S.pcbTraceHi = { tr: hit.tr };
      renderPcb();
      return true;
    }
    if (S.pcbTool === 'delv') {
      const v = pcbHitVert(w, tol);
      if (!v) { toast('Clique sobre uma curva de trilha.', 'err'); return true; }
      if (v.i <= 0 || v.i >= v.edge.pts.length - 1) {
        toast('Ponta presa a pad/via: use "apagar" para remover o trecho.', 'err');
        return true;
      }
      pcbSnapshot();
      v.edge.pts.splice(v.i, 1);
      v.edge.manual = true; v.tr.manual = true;
      S.pcbManual = true;
      pcbCommitEdit(true);
      return true;
    }
    if (S.pcbTool === 'erase') {
      const hit = pcbHitSeg(w, tol);
      if (!hit) { toast('Clique sobre um trecho de trilha para apagá-lo.', 'err'); return true; }
      pcbDeleteSeg(hit, !!ev.altKey);
      return true;
    }
    // sel
    return false;
  }

  function pcbDraftPoint(w, last, snapStep) {
    const x = pcbSnap(w.x, snapStep || 0.5), y = pcbSnap(w.y, snapStep || 0.5);
    if (!last) return { x: x, y: y, layer: 0 };
    if (Math.abs(last.x - x) > 0.001 && Math.abs(last.y - y) > 0.001) {
      return [{ x: x, y: last.y, layer: 0 }, { x: x, y: y, layer: 0 }];
    }
    return { x: x, y: y, layer: 0 };
  }

  function pcbDrawDown(w, ev) {
    pcbEnsureRouted();
    const tol = pcbTol();
    if (!S.pcbDraft) {
      const pad = pcbPadAt(w, tol);
      const via = pad ? null : pcbViaAt(w, tol);
      let net = null, p0 = null;
      if (pad) { net = pad.net; p0 = { x: pad.x, y: pad.y, layer: 0 }; }
      else if (via) { net = via.net; p0 = { x: via.x, y: via.y, layer: 0 }; }
      if (!net) {
        toast('Comece a trilha sobre um pad ou uma via para herdar a rede.', 'err');
        return;
      }
      S.pcbDraft = { net: net, pts: [p0], width: (S.layout.rules && S.layout.rules.trace) || 0.25, startPad: pad || null };
      S.pcbCursor = { x: w.x, y: w.y };
      toast('Trilha da rede ' + net + ': clique nos pontos; duplo clique ou Enter conclui.', 'ok');
      renderPcb();
      return;
    }
    const d = S.pcbDraft;
    const last = d.pts[d.pts.length - 1];
    // encaixa em pad/via da mesma rede e conclui
    const pad = pcbPadAt(w, tol);
    const via = pad ? null : pcbViaAt(w, tol);
    const target = pad || via;
    if (target && target.net === d.net && Math.hypot(target.x - last.x, target.y - last.y) > 0.5) {
      const pp = { x: target.x, y: target.y, layer: 0 };
      if (Math.abs(last.x - pp.x) > 0.001 && Math.abs(last.y - pp.y) > 0.001) d.pts.push({ x: pp.x, y: last.y, layer: 0 });
      d.pts.push(pp);
      pcbFinishDraft();
      return;
    }
    const pts = pcbDraftPoint(w, last);
    const lastNew = Array.isArray(pts) ? pts[pts.length - 1] : pts;
    if (Math.hypot(lastNew.x - last.x, lastNew.y - last.y) < 0.2) { renderPcb(); return; }
    if (Array.isArray(pts)) pts.forEach(function (p) { d.pts.push(p); });
    else d.pts.push(pts);
    renderPcb();
  }

  function pcbFinishDraft() {
    const d = S.pcbDraft;
    S.pcbDraft = null; S.pcbCursor = null;
    if (!d) return;
    if (d.pts.length < 2) { renderPcb(); return; }
    pcbEnsureRouted();
    pcbSnapshot();
    S.routed.traces.push({
      net: d.net, width: d.width, manual: true,
      color: PCB.netColor(d.net),
      edges: [{ from: d.pts[0], to: d.pts[d.pts.length - 1], pts: d.pts, vias: [], manual: true }]
    });
    S.pcbManual = true;
    pcbCommitEdit(true);
    toast('Trilha da rede ' + d.net + ' criada (' + d.pts.length + ' pontos).', 'ok');
  }

  function pcbCancelDraft() {
    if (!S.pcbDraft) return false;
    S.pcbDraft = null; S.pcbCursor = null;
    renderPcb();
    toast('Trilha cancelada.', 'ok');
    return true;
  }

  function pcbToolShortcut(key) {
    const map = { m: 'move', v: 'vert', '+': 'add', '=': 'add', '-': 'delv', '_': 'delv', n: 'draw', x: 'erase', s: 'sel' };
    const t = map[key.toLowerCase()];
    if (!t) return false;
    pcbSetTool(t);
    return true;
  }


  function pcbNetTree(pads) {
    // MST de pads de uma rede (Prim), usado pelo mapa de conexões tracejado.
    const n = pads.length, used = new Array(n).fill(false);
    const edges = [];
    used[0] = true;
    for (let k = 1; k < n; k++) {
      let best = null;
      for (let i = 0; i < n; i++) {
        if (!used[i]) continue;
        for (let j = 0; j < n; j++) {
          if (used[j]) continue;
          const d = Math.hypot(pads[i].x - pads[j].x, pads[i].y - pads[j].y);
          if (!best || d < best.d) best = { a: pads[i], b: pads[j], d: d };
        }
      }
      if (!best) break;
      used[pads.indexOf(best.b)] = true;
      edges.push(best);
    }
    return edges;
  }

  function renderPcb() {
    const cv = $('#pcbCanvas');
    if (!cv || !cv.clientWidth || !S.project) return;
    const g = sizeCanvas(cv), ctx = g.ctx;
    ctx.fillStyle = '#070d14'; ctx.fillRect(0, 0, g.w, g.h);
    fitPcbIfNeeded();
    const v = S.pcbView;
    const single = !pcbHasPour();
    ctx.save(); ctx.translate(v.ox, v.oy); ctx.scale(v.scale, v.scale);
    const p = S.project;
    // board
    rr(ctx, 0, 0, p.w, p.h, 2.2);
    ctx.fillStyle = S.pcbMode === 'laser' ? '#160f09' : '#0a2018'; ctx.fill();
    ctx.strokeStyle = S.pcbMode === 'laser' ? '#e09a3c' : '#d7a749'; ctx.lineWidth = 0.25; ctx.stroke();
    ctx.save();
    ctx.beginPath(); rr(ctx, 0.8, 0.8, p.w - 1.6, p.h - 1.6, 1.8); ctx.clip();
    // modo laser: plano GND em toda a placa + canais de isolamento
    const laser = S.pcbMode === 'laser';
    if (laser) {
      if (!S.laserIso) pcbSyncLaser();
      const iso = S.laserIso;
      if (iso) {
        const ins = iso.inset;
        const cg = ctx.createLinearGradient(0, 0, p.w, p.h);
        cg.addColorStop(0, '#dc9435'); cg.addColorStop(.45, '#b96a1f'); cg.addColorStop(1, '#d98a2b');
        ctx.fillStyle = cg;
        rr(ctx, ins, ins, p.w - ins * 2, p.h - ins * 2, 1.1); ctx.fill();
        // leve acabamento escovado do cobre
        ctx.save();
        ctx.beginPath(); rr(ctx, ins, ins, p.w - ins * 2, p.h - ins * 2, 1.1); ctx.clip();
        ctx.strokeStyle = 'rgba(255, 226, 170, .07)'; ctx.lineWidth = 0.12;
        for (let y = ins + 0.6; y < p.h - ins; y += 0.9) {
          ctx.beginPath(); ctx.moveTo(ins, y); ctx.lineTo(p.w - ins, y); ctx.stroke();
        }
        ctx.restore();
        // canais escuros gravados a laser
        ctx.strokeStyle = '#120c07'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        iso.channels.forEach(function (ch) {
          ctx.lineWidth = ch.w;
          ctx.beginPath(); ctx.moveTo(ch.a.x, ch.a.y); ctx.lineTo(ch.b.x, ch.b.y); ctx.stroke();
        });
        ctx.fillStyle = '#120c07';
        iso.pads.forEach(function (q) {
          if (q.shape === 'circle') { ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2); ctx.fill(); }
          else { ctx.beginPath(); ctx.rect(q.x - q.w / 2, q.y - q.h / 2, q.w, q.h); ctx.fill(); }
        });
        iso.vias.forEach(function (q) {
          ctx.beginPath(); ctx.arc(q.x, q.y, q.d / 2, 0, Math.PI * 2); ctx.fill();
        });
      }
    }
    // pour
    if (!laser && S.pcbLayers.pour && S.pour) {
      ctx.strokeStyle = 'rgba(34, 197, 94, .13)'; ctx.lineWidth = S.pour.width || 0.3;
      S.pour.lines.forEach(function (l) {
        ctx.beginPath(); ctx.moveTo(l.x0, l.y); ctx.lineTo(l.x1, l.y); ctx.stroke();
      });
    }
    // traces (ocultas durante o arraste e no modo "conexões" para não enganar)
    if (S.routed && !S.pcbDrag && S.pcbShow !== 'nets') {
      // camada de baixo primeiro, topo por cima: sobreposição fica legível
      [1, 0].forEach(function (ly) {
        if (ly === 1 && single) return;
        if (ly === 0 ? !S.pcbLayers.top : !S.pcbLayers.bottom) return;
        S.routed.traces.forEach(function (tr) {
        const isHi = S.pcbTraceHi && S.pcbTraceHi.tr === tr;
        tr.edges.forEach(function (e) {
          for (let i = 0; i < e.pts.length - 1; i++) {
            const a = e.pts[i], b = e.pts[i + 1];
            const segTop = a.layer === 0 || a.layer === undefined;
            if ((ly === 0) !== segTop) continue;
            ctx.strokeStyle = ly === 0
              ? (laser ? (tr.manual ? '#ffd58a' : '#f6ad46') : (tr.manual ? '#f97316' : '#ef4444'))
              : '#3b82f6';
            ctx.globalAlpha = isHi ? 1 : (ly === 0 ? .85 : .78);
            ctx.lineWidth = tr.width || 0.25;
            ctx.lineCap = 'round'; ctx.lineJoin = 'round';
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        });
        if (isHi) {
          ctx.globalAlpha = .5; ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = (tr.width || 0.25) + 0.5;
          tr.edges.forEach(function (e) {
            for (let i = 1; i < e.pts.length; i++) {
              const a = e.pts[i - 1], b = e.pts[i];
              const segTop = a.layer === 0 || a.layer === undefined;
              if ((ly === 0) !== segTop) continue;
              ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            }
          });
        }
      });
      });
      ctx.globalAlpha = 1;
      // furos: via normal (dourada) ou furo de jumper marcado a laser (azul)
      S.routed.vias.forEach(function (vi) {
        const vr = (vi.d || 0.6) / 2;
        ctx.beginPath(); ctx.arc(vi.x, vi.y, vr, 0, Math.PI * 2);
        ctx.fillStyle = vi.laser ? '#2563eb' : (laser ? '#ffc65c' : '#d3a24a'); ctx.fill();
        ctx.strokeStyle = vi.laser ? '#93c5fd' : (laser ? 'rgba(90, 52, 16, .5)' : 'rgba(7, 13, 20, .6)'); ctx.lineWidth = vi.laser ? 0.12 : 0.05; ctx.stroke();
        ctx.beginPath(); ctx.arc(vi.x, vi.y, Math.max(0.12, vr * (vi.laser ? 0.42 : 0.45)), 0, Math.PI * 2);
        ctx.fillStyle = '#05090d'; ctx.fill();
        if (vi.laser) {
          // marca de laser: pequenos traços em cruz
          ctx.strokeStyle = 'rgba(147, 197, 253, .85)'; ctx.lineWidth = 0.06;
          const m = vr + 0.22;
          ctx.beginPath(); ctx.moveTo(vi.x - m, vi.y); ctx.lineTo(vi.x + m, vi.y);
          ctx.moveTo(vi.x, vi.y - m); ctx.lineTo(vi.x, vi.y + m); ctx.stroke();
        }
      });
    }
    // alças de edição manual: curvas (internas) e pontas presas a pads/vias
    if (S.pcbTool !== 'sel' && S.routed) {
      ctx.globalAlpha = 1;
      S.routed.traces.forEach(function (tr) {
        (tr.edges || []).forEach(function (e) {
          e.pts.forEach(function (p, i) {
            const end = i === 0 || i === e.pts.length - 1;
            ctx.beginPath();
            ctx.arc(p.x, p.y, end ? 0.2 : 0.32, 0, Math.PI * 2);
            ctx.fillStyle = end ? 'rgba(34, 211, 238, .45)' : 'rgba(34, 211, 238, .95)';
            ctx.fill();
            if (!end) {
              ctx.strokeStyle = 'rgba(7, 13, 20, .85)'; ctx.lineWidth = 0.08; ctx.stroke();
            }
          });
        });
      });
    }
    // trilha nova em construção
    if (S.pcbDraft && S.pcbDraft.pts.length) {
      const d = S.pcbDraft;
      ctx.save();
      ctx.setLineDash([0.9, 0.55]); ctx.lineWidth = d.width + 0.12;
      ctx.strokeStyle = '#22d3ee'; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(d.pts[0].x, d.pts[0].y);
      for (let i = 1; i < d.pts.length; i++) ctx.lineTo(d.pts[i].x, d.pts[i].y);
      const last = d.pts[d.pts.length - 1], cur = S.pcbCursor;
      if (cur) {
        if (Math.abs(cur.x - last.x) > 0.05 && Math.abs(cur.y - last.y) > 0.05) {
          ctx.lineTo(cur.x, last.y);
          ctx.lineTo(cur.x, cur.y);
        } else ctx.lineTo(cur.x, cur.y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(d.pts[0].x, d.pts[0].y, 0.45, 0, Math.PI * 2);
      ctx.fillStyle = '#22d3ee'; ctx.fill();
      ctx.beginPath(); ctx.arc(d.pts[0].x, d.pts[0].y, 0.22, 0, Math.PI * 2);
      ctx.fillStyle = '#05090d'; ctx.fill();
      ctx.restore();
    }
    // Mapa de conexões (ratsnest): tracejado grosso mostrando, pino a pino,
    // quem liga em quem. Sempre inclui GND e todas as redes — é o que o usuário
    // usa para ajustar a placa manualmente. Vermelho = rede que o roteador não
    // conseguiu fechar.
    if (S.pcbLayers.rats && !S.pcbDrag && S.pcbShow !== 'traces') {
      ctx.save();
      ctx.setLineDash([1.3, 0.8]); ctx.lineWidth = 0.14;
      const showAll = S.pcbShow === 'nets' || !S.routed;
      if (showAll && S.layout && S.layout.byNet) {
        Object.keys(S.layout.byNet).forEach(function (net) {
          const list = S.layout.byNet[net];
          if (!list || list.length < 2) return;
          const col = (typeof PCB !== 'undefined' && PCB.netColor) ? PCB.netColor(net) : '#22d3ee';
          ctx.strokeStyle = S.pcbShow === 'nets' ? col : 'rgba(148, 197, 178, .45)';
          ctx.globalAlpha = S.pcbShow === 'nets' ? .95 : .6;
          const edges = pcbNetTree(list);
          edges.forEach(function (e) {
            ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y); ctx.lineTo(e.b.x, e.b.y); ctx.stroke();
          });
          if (S.pcbShow === 'nets' && S.pcbView.scale > 2.4 && edges.length) {
            const mid = { x: (edges[0].a.x + edges[0].b.x) / 2, y: (edges[0].a.y + edges[0].b.y) / 2 };
            ctx.setLineDash([]);
            ctx.font = '0.75px sans-serif'; ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(7,13,20,.85)';
            const tw = ctx.measureText(net).width + 0.5;
            ctx.fillRect(mid.x - tw / 2, mid.y - 0.9, tw, 1.2);
            ctx.fillStyle = col; ctx.fillText(net, mid.x, mid.y);
            ctx.setLineDash([1.3, 0.8]);
          }
        });
      }
      if (S.routed && S.routed.failed && S.routed.failed.length) {
        ctx.strokeStyle = '#f87171'; ctx.lineWidth = 0.2; ctx.globalAlpha = 1;
        S.routed.failed.forEach(function (e) {
          const a = e.a || e.from, b = e.b || e.to;
          if (!a || !b) return;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        });
      }
      ctx.restore();
    }
    // serigrafia: contorno dos componentes
    ctx.strokeStyle = laser ? 'rgba(52, 32, 12, .72)' : 'rgba(226, 232, 240, .38)';
    ctx.lineWidth = 0.12;
    (S.project.parts || []).forEach(function (inst) {
      const w = inst.part.w, h = inst.part.h;
      ctx.save();
      ctx.translate(inst.x, inst.y); ctx.rotate(inst.rot * Math.PI / 180);
      rr(ctx, -w / 2, -h / 2, w, h, Math.min(0.6, w / 8));
      ctx.stroke();
      // chanfro/indicador do pino 1
      ctx.beginPath(); ctx.arc(-w / 2 + 0.7, -h / 2 + 0.7, 0.18, 0, Math.PI * 2);
      ctx.fillStyle = laser ? 'rgba(52, 32, 12, .8)' : 'rgba(226, 232, 240, .5)'; ctx.fill();
      ctx.restore();
    });
    // pads
    (S.layout ? S.layout.pads : []).forEach(function (pad) {
      const w = Math.max(0.35, pad.w || 0.8), h = Math.max(0.35, pad.h || 0.8);
      ctx.beginPath();
      if (pad.shape === 'rect') ctx.rect(pad.x - w / 2, pad.y - h / 2, w, h);
      else ctx.arc(pad.x, pad.y, Math.max(pad.r || 0.5, Math.max(w, h) / 2), 0, Math.PI * 2);
      ctx.fillStyle = laser ? '#ffc65c' : '#c9953c'; ctx.fill();
      if (pad.drill) {
        ctx.beginPath(); ctx.arc(pad.x, pad.y, Math.max(0.22, pad.drill / 2), 0, Math.PI * 2);
        ctx.fillStyle = laser ? '#160f09' : '#05090d'; ctx.fill();
      }
    });
    // silk
    ctx.fillStyle = laser ? 'rgba(52, 32, 12, .8)' : 'rgba(226, 232, 240, .55)';
    ctx.font = '1.7px ui-monospace, monospace';
    (S.project.parts || []).forEach(function (inst) { ctx.fillText(inst.ref, inst.x - 1.4, inst.y - inst.part.h / 2 - 0.9); });
    ctx.fillStyle = laser ? 'rgba(52, 32, 12, .75)' : 'rgba(226, 232, 240, .32)';
    ctx.font = '1.5px ui-monospace, monospace';
    ctx.fillText('CircuitoLab · ' + p.w + '×' + p.h + ' mm · ' + pcbModeInfo().short + ' · ' +
      (laser ? 'laranja=cobre/GND · canais=isolamento laser' : 'vermelho=cobre · azul=jumper'), 2.4, p.h - 1.2);
    // seleção e hover na PCB
    const hiRef = S.pcbSel || S.pcbHover;
    const hi = hiRef ? partById(hiRef) : null;
    if (hi) {
      const hw = hi.part.w, hh = hi.part.h;
      ctx.save();
      ctx.translate(hi.x, hi.y); ctx.rotate(hi.rot * Math.PI / 180);
      ctx.strokeStyle = S.pcbSel === hi.ref ? '#22d3ee' : 'rgba(34, 211, 238, .55)';
      ctx.lineWidth = S.pcbSel === hi.ref ? 0.32 : 0.18;
      ctx.setLineDash([1.1, 0.7]);
      rr(ctx, -hw / 2 - 0.9, -hh / 2 - 0.9, hw + 1.8, hh + 1.8, 0.8); ctx.stroke();
      ctx.setLineDash([]);
      if (S.pcbSel === hi.ref) {
        ctx.strokeStyle = 'rgba(34, 211, 238, .5)'; ctx.lineWidth = 0.12;
        ctx.beginPath(); ctx.moveTo(-hw / 2 - 2.2, 0); ctx.lineTo(hw / 2 + 2.2, 0);
        ctx.moveTo(0, -hh / 2 - 2.2); ctx.lineTo(0, hh / 2 + 2.2); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
    ctx.restore();
    updatePcbInfo();
  }

  function bindPcb() {
    const cv = $('#pcbCanvas');
    if (!cv) return;
    cv.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
      const w = pcbWorld(ev);
      const inst = pcbPartAt(w.x, w.y);
      if (!inst || !global.CTX) return;
      S.pcbSel = inst.ref;
      renderPcb(); updatePcbInfo();
      const ref = inst.ref;
      global.CTX.open(ev.clientX, ev.clientY, [
        { label: 'Editar no esquema', icon: 'edit', action: function () { S.selected = ref; setTab('circuit'); renderCircuit(); renderInspector(true); } },
        { label: 'Girar 90°', icon: 'rotate', action: function () { S.pcbSel = ref; pcbRotateSelected(); } },
        { label: 'Clonar', icon: 'clone', action: function () { const n = duplicatePart(ref); if (n) { S.pcbSel = n; setTab('pcb'); renderPcb(); } } },
        '-',
        { label: 'Excluir da placa', icon: 'trash', danger: true, action: function () { S.pcbSel = ref; pcbRemoveSelected(); } }
      ]);
    });
    cv.addEventListener('wheel', function (ev) {
      ev.preventDefault();
      const r = cv.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      const old = S.pcbView.scale || 1;
      const next = clamp(old * (ev.deltaY < 0 ? 1.15 : 1 / 1.15), 0.5, 60);
      S.pcbView.ox = mx - (mx - S.pcbView.ox) * (next / old);
      S.pcbView.oy = my - (my - S.pcbView.oy) * (next / old);
      S.pcbView.scale = next;
      renderPcb();
    }, { passive: false });
    cv.addEventListener('pointerdown', function (ev) {
      if (ev.button === 2 || ev.button === 1 || (S.pcbPanTool && ev.button === 0)) {
        ev.preventDefault();
        cv.setPointerCapture(ev.pointerId);
        S.pcbPan = { px: ev.clientX, py: ev.clientY, ox: S.pcbView.ox, oy: S.pcbView.oy };
        cv.style.cursor = 'grabbing';
        return;
      }
      const w = pcbWorld(ev);
      cv.setPointerCapture(ev.pointerId);
      S.pcbPan = null;
      ev.preventDefault();
      if (S.pcbTool !== 'sel') {
        pcbToolDown(w, ev);
        return;
      }
      const inst = pcbPartAt(w.x, w.y);
      if (inst) {
        S.pcbTraceHi = null;
        S.pcbSel = inst.ref;
        S.pcbDrag = {
          ref: inst.ref, gx: w.x, gy: w.y, x0: inst.x, y0: inst.y,
          moved: false, wasRouted: !!S.routed
        };
        cv.style.cursor = 'grabbing';
      } else {
        // clicar direto numa trilha já entra no modo de desvio (mover trecho)
        const hit = pcbHitSeg(w, pcbTol());
        if (hit) {
          if (S.pcbSel) S.pcbSel = null;
          pcbBeginSegDrag(hit, w);
          cv.style.cursor = 'grabbing';
        } else {
          if (S.pcbSel || S.pcbTraceHi) { S.pcbSel = null; S.pcbTraceHi = null; updatePcbInfo(); }
          S.pcbPan = { px: ev.clientX, py: ev.clientY, ox: S.pcbView.ox, oy: S.pcbView.oy };
          cv.style.cursor = 'move';
        }
      }
      renderPcb();
    });
    cv.addEventListener('dblclick', function (ev) {
      if (S.pcbTool === 'draw' && S.pcbDraft) {
        ev.preventDefault();
        pcbFinishDraft();
      }
    });
    cv.addEventListener('pointermove', function (ev) {
      if (S.pcbDragSeg) {
        const w = pcbWorld(ev);
        if (!S.pcbDragSeg.moved && !S.pcbDragSeg.snapped) { pcbSnapshot(); S.pcbDragSeg.snapped = true; }
        pcbMoveSegDrag(S.pcbDragSeg, w);
        if (S.pcbDragSeg.moved) { S.pcbDragSeg.hit.tr.manual = true; S.pcbManual = true; }
        renderPcb();
        return;
      }
      if (S.pcbDragVert) {
        const d = S.pcbDragVert;
        const w = pcbWorld(ev);
        const p = d.hit.p;
        const nx = pcbSnap(w.x, ev.shiftKey ? 0.1 : 0.25);
        const ny = pcbSnap(w.y, ev.shiftKey ? 0.1 : 0.25);
        if (Math.abs(nx - p.x) > 0.001 || Math.abs(ny - p.y) > 0.001) {
          if (!d.moved && !d.snapped) { pcbSnapshot(); d.snapped = true; }
          p.x = nx; p.y = ny;
          d.hit.edge.manual = true; d.hit.tr.manual = true;
          S.pcbManual = true; d.moved = true;
          renderPcb();
        }
        return;
      }
      if (S.pcbDrag) {
        const inst = partById(S.pcbDrag.ref);
        if (!inst) return;
        const w = pcbWorld(ev);
        const grid = ev.shiftKey ? 0.1 : (ev.altKey ? 0.25 : 1);
        const snap = function (v) { return Math.round(v / grid) * grid; };
        const hw = (inst.rot % 180 === 0 ? inst.part.w : inst.part.h) / 2;
        const hh = (inst.rot % 180 === 0 ? inst.part.h : inst.part.w) / 2;
        const nx = clamp(snap(S.pcbDrag.x0 + (w.x - S.pcbDrag.gx)), hw + 0.6, S.project.w - hw - 0.6);
        const ny = clamp(snap(S.pcbDrag.y0 + (w.y - S.pcbDrag.gy)), hh + 0.6, S.project.h - hh - 0.6);
        if (Math.abs(nx - inst.x) > 0.001 || Math.abs(ny - inst.y) > 0.001) {
          inst.x = nx; inst.y = ny;
          S.pcbDrag.moved = true;
          S.layout = PCB.layout(S.project);
          renderPcb();
        }
        return;
      }
      if (S.pcbPan) {
        S.pcbView.ox = S.pcbPan.ox + (ev.clientX - S.pcbPan.px);
        S.pcbView.oy = S.pcbPan.oy + (ev.clientY - S.pcbPan.py);
        renderPcb();
        return;
      }
      const w = pcbWorld(ev);
      if (S.pcbTool === 'draw' && S.pcbDraft) {
        S.pcbCursor = { x: pcbSnap(w.x, 0.5), y: pcbSnap(w.y, 0.5) };
        renderPcb();
        return;
      }
      if (S.pcbTool !== 'sel') {
        const hit = pcbHitSeg(w, pcbTol());
        const tr = hit ? hit.tr : null;
        if (tr !== (S.pcbTraceHi && S.pcbTraceHi.tr)) {
          S.pcbTraceHi = tr ? { tr: tr } : null;
          renderPcb();
        }
        cv.style.cursor = S.pcbTool === 'draw' ? 'crosshair' : (S.pcbTool === 'erase' ? 'not-allowed' : (hit ? 'grab' : 'default'));
        return;
      }
      // hover: realce e cursor
      const inst = pcbPartAt(w.x, w.y);
      const ref = inst ? inst.ref : null;
      if (ref !== S.pcbHover) {
        S.pcbHover = ref;
        cv.style.cursor = ref ? 'grab' : 'default';
        renderPcb();
      }
    });
    cv.addEventListener('pointerup', function (ev) {
      if (S.pcbDragSeg) {
        const d = S.pcbDragSeg;
        S.pcbDragSeg = null;
        if (d.moved) {
          d.hit.edge.manual = true; d.hit.tr.manual = true;
          S.pcbManual = true;
          pcbCommitEdit(true);
          toast('Trecho desviado na rede ' + d.hit.tr.net + '.', 'ok');
        } else {
          if (d.snapped && S.pcbUndo.length) S.pcbUndo.pop();
          renderPcb();
        }
        cv.style.cursor = 'grab';
        return;
      }
      if (S.pcbDragVert) {
        const d = S.pcbDragVert;
        S.pcbDragVert = null;
        if (d.moved) { pcbCommitEdit(true); toast('Curva ajustada na rede ' + d.hit.tr.net + '.', 'ok'); }
        else renderPcb();
        cv.style.cursor = S.pcbTool === 'sel' ? 'default' : 'grab';
        return;
      }
      if (S.pcbTool === 'draw') { S.pcbPan = null; return; }
      cv.style.cursor = S.pcbPanTool ? 'grab' : (S.pcbHover ? 'grab' : 'default');
      if (S.pcbDrag) {
        const d = S.pcbDrag;
        S.pcbDrag = null;
        const inst = partById(d.ref);
        if (inst && d.moved) {
          const view = { scale: S.pcbView.scale, ox: S.pcbView.ox, oy: S.pcbView.oy };
          applySource(DSL.movePart(S.source, d.ref, inst.x, inst.y), {
            keepRuntimes: true, keepView: true, probes: S.probes, keepSelection: true
          });
          S.pcbView = view;
          S.pcbSel = d.ref;
          if (d.wasRouted) doRoute(true);
          else { renderPcb(); updatePcbInfo(); }
          toast(d.ref + ' movido para ' + inst.x.toFixed(1) + ', ' + inst.y.toFixed(1) + ' mm.' + (d.wasRouted ? ' PCB roteada de novo.' : ' Pressione A para rotear.'), 'ok');
        }
        renderPcb();
      }
      S.pcbPan = null;
    });
    cv.addEventListener('pointerleave', function () {
      if (S.pcbDrag || S.pcbDragSeg || S.pcbDragVert) return;
      if (S.pcbHover || (S.pcbTool !== 'sel' && S.pcbTraceHi)) { S.pcbHover = null; S.pcbTraceHi = null; renderPcb(); }
    });
    const rb = $('#pcbRotate');
    if (rb) rb.addEventListener('click', pcbRotateSelected);
    const db = $('#pcbRemove');
    if (db) db.addEventListener('click', pcbRemoveSelected);
    ['sel', 'move', 'vert', 'add', 'delv', 'draw', 'erase'].forEach(function (k) {
      const b = $('#pcbTool' + k.charAt(0).toUpperCase() + k.slice(1));
      if (b) b.addEventListener('click', function () {
        if (S.pcbDraft && k !== 'draw') pcbCancelDraft();
        pcbSetTool(k);
      });
    });
    const undoBtn = $('#pcbUndo');
    if (undoBtn) undoBtn.addEventListener('click', pcbUndoEdit);
    $('#btnRoute').addEventListener('click', function () { doRoute(false); });
    const autoBtn = $('#btnAutoPlace');
    if (autoBtn) autoBtn.addEventListener('click', function () {
      if (!S.project) return;
      const ok = pcbAutoArrange(false);
      if (ok) doRoute(false);
    });
    $('#btnDrc').addEventListener('click', function () {
      if (!S.routed) { if (!doRoute(true)) return; }
      S.drc = PCB.drc(S.project, S.layout, S.routed);
      updatePcbInfo(); updateProblems(); renderPcb();
      toast('DRC: ' + S.drc.errors.length + ' erros, ' + S.drc.warnings.length + ' avisos, ' + (S.drc.connectedPct || 0).toFixed(0) + '% conectado.', S.drc.errors.length ? 'err' : 'ok');
    });
    [['pcbTop', 'top'], ['pcbBottom', 'bottom'], ['pcbRats', 'rats'], ['pcbPour', 'pour']].forEach(function (pair) {
      const btn = $('#' + pair[0]);
      btn.addEventListener('click', function () {
        S.pcbLayers[pair[1]] = !S.pcbLayers[pair[1]];
        btn.classList.toggle('on', S.pcbLayers[pair[1]]);
        renderPcb();
      });
    });
    const showSel = $('#pcbShow');
    if (showSel) {
      showSel.value = S.pcbShow;
      showSel.addEventListener('change', function () {
        S.pcbShow = showSel.value;
        if (S.pcbShow !== 'traces' && !S.pcbLayers.rats) {
          S.pcbLayers.rats = true;
          if ($('#pcbRats')) $('#pcbRats').classList.add('on');
        }
        renderPcb();
        status(S.pcbShow === 'nets' ? 'Mapa de conexões tracejado: cada linha mostra uma ligação da rede (arraste componentes para ajustar).'
          : S.pcbShow === 'traces' ? 'Mostrando apenas as trilhas roteadas.' : 'Mostrando trilhas e conexões.', 'ok');
      });
    }
    const modeSel = $('#pcbMode');
    if (modeSel) {
      modeSel.addEventListener('change', function () {
        S.pcbMode = modeSel.value;
        S.fab = null;
        S.pcbManual = false; S.pcbUndo = []; S.pcbDraft = null;
        pcbSetTool('sel');
        const wasRouted = !!S.routed;
        syncPcbModeUi();
        if (wasRouted) doRoute(true);
        else { S.pour = null; S.laserIso = null; renderPcb(); }
        toast('Modo de fabricação: ' + pcbModeInfo().name + ' — ' + pcbModeInfo().desc + '.', 'ok');
      });
    }
    syncPcbModeUi();
  }

  /* ------------------------------------------------------------------ */
  /* fabricação                                                          */
  /* ------------------------------------------------------------------ */
  function slug(s) { return String(s || 'placa').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'placa'; }

  function download(name, data, mime) {
    const blob = data instanceof Uint8Array ? new Blob([data], { type: mime || 'application/octet-stream' }) : new Blob([String(data)], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 400);
  }

  function parseCsv(text) {
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
        else if (c === '"') q = false;
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c !== '\r') cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  function renderFab() {
    const box = $('#fabFiles'), prev = $('#fabPreview'), bom = $('#fabBom'), stats = $('#fabStats');
    if (!S.fab) {
      box.innerHTML = '<span style="color:var(--dim);font-size:11px">Gere a fabricação para ver Gerber RS-274X, Excellon, BOM, PnP e impressão 1:1. Modo atual: ' + esc(pcbModeInfo().name) + '.</span>';
      prev.innerHTML = '<span style="color:var(--dim)">Sem arquivos gerados.</span>';
      bom.innerHTML = ''; stats.innerHTML = '<div class="stat"><b>—</b><span>Redes</span></div><div class="stat"><b>—</b><span>Vias</span></div><div class="stat"><b>—</b><span>DRC</span></div>';
      return;
    }
    const files = S.fab.files;
    const names = Object.keys(files);
    const svgName = names.filter(function (n) { return /\.svg$/i.test(n); })[0];
    const zipName = slug(S.project.name) + '_gerber.zip';
    box.innerHTML = names.map(function (n) {
      const data = files[n];
      const size = (typeof data === 'string' ? data.length : (data.byteLength || 0));
      return '<div class="file-row"><span class="nm">' + esc(n) + '</span><span class="sz">' + (size / 1024).toFixed(1) + ' KB</span>' +
        '<button class="btn small ghost" data-dl="' + esc(n) + '">baixar</button></div>';
    }).join('') +
      '<div class="file-row" style="border-color:#2e6b55"><span class="nm">' + esc(zipName) + '</span><span class="sz">' + (S.fab.zip.length / 1024).toFixed(1) + ' KB</span><button class="btn small primary" data-zip="1">ZIP</button></div>';
    box.querySelectorAll('[data-dl]').forEach(function (b) {
      b.addEventListener('click', function () {
        const n = this.dataset.dl;
        download(n, files[n], /\.(gbr|drl|csv|txt)$/i.test(n) ? 'text/plain;charset=utf-8' : 'application/octet-stream');
      });
    });
    const zb = box.querySelector('[data-zip]');
    if (zb) zb.addEventListener('click', function () { download(zipName, S.fab.zip, 'application/zip'); });
    prev.innerHTML = svgName ? String(files[svgName]) : '<span style="color:var(--dim)">SVG indisponível.</span>';
    const svg = prev.querySelector('svg');
    if (svg) { svg.removeAttribute('width'); svg.removeAttribute('height'); svg.style.width = '100%'; svg.style.height = 'auto'; }
    const st = (S.routed && S.routed.stats) || {};
    const drc = S.drc || { errors: [], connectedPct: 0 };
    stats.innerHTML =
      '<div class="stat"><b>' + (st.routed || 0) + '/' + (st.nets || 0) + '</b><span>Redes roteadas</span></div>' +
      '<div class="stat"><b>' + (st.vias || 0) + '</b><span>Vias</span></div>' +
      (st.jumpers
        ? '<div class="stat"><b>' + st.jumpers + '</b><span>Jumpers</span></div>'
        : '<div class="stat"><b>' + (st.bottomSegs || 0) + '</b><span>Trechos face inf.</span></div>') +
      '<div class="stat"><b style="color:' + (drc.errors.length ? 'var(--red)' : 'var(--accent2)') + '">' + (drc.connectedPct || 0).toFixed(0) + '%</b><span>Conectado</span></div>' +
      '<div class="stat" style="grid-column:1/-1"><b style="font-size:11px">' + esc(pcbModeInfo().name) + '</b><span>Modo de fabricação</span></div>';
    const bomName = names.filter(function (n) { return /BOM/i.test(n); })[0];
    if (bomName) {
      const rows = parseCsv(String(files[bomName]));
      const head = rows[0] || [];
      const col = function (re, fb) {
        const i = head.findIndex(function (h) { return re.test(h); });
        return i >= 0 ? i : fb;
      };
      const iQ = col(/qtd/i, 0), iRef = col(/refer/i, 1), iMpn = col(/mpn|fabric/i, 2),
        iVal = col(/valor/i, 3), iPkg = col(/pacote/i, 4), iDesc = col(/descri/i, 5);
      const items = rows.slice(1).filter(function (r) {
        return r.length && r.some(function (c) { return String(c || '').trim(); });
      }).map(function (r) {
        const val = r[iVal] || '', pkg = r[iPkg] || '', desc = r[iDesc] || '';
        return '<div class="bom-item">' +
          '<div class="bom-top"><span class="bom-qty">' + esc(r[iQ] || '1') + '×</span><b>' + esc(r[iRef] || '') + '</b></div>' +
          '<div class="bom-mpn">' + esc(r[iMpn] || '') + (val ? ' <span class="bom-val">· ' + esc(val) + '</span>' : '') + '</div>' +
          (pkg ? '<div class="bom-pkg">' + esc(pkg) + '</div>' : '') +
          (desc ? '<div class="bom-desc">' + esc(desc) + '</div>' : '') +
          '</div>';
      }).join('');
      bom.innerHTML = '<div class="card" style="margin-top:10px"><h3>Lista de materiais</h3>' +
        '<div class="bom-list">' + items + '</div></div>';
    } else bom.innerHTML = '';
  }

  function printPcb() {
    if (!S.project) return;
    if (!S.routed && !doRoute(true)) return;
    try {
      const pour = pcbHasPour()
        ? (S.pour || PCB.gndHatch(S.project, S.layout, S.routed, pcbPourOpts()))
        : (S.pcbMode === 'laser' ? (S.laserIso || PCB.laserIsolation(S.project, S.layout, S.routed)) : null);
      const html = PCB.printHtml(S.project, S.layout, S.routed, pour, { mode: S.pcbMode });
      const f = document.createElement('iframe');
      f.setAttribute('aria-hidden', 'true');
      f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none';
      document.body.appendChild(f);
      f.onload = function () {
        setTimeout(function () {
          try {
            f.contentWindow.focus();
            f.contentWindow.print();
            toast('Impressão 1:1 aberta — use 100% (sem ajustar à página). Régua de 20 mm na placa confere a escala.', 'ok');
          } catch (e) {
            toast('Não foi possível abrir a impressão: ' + e.message + '. Baixe o arquivo _1to1_print.html na aba Fabricação.', 'err');
          }
          setTimeout(function () { f.remove(); }, 4000);
        }, 150);
      };
      f.srcdoc = html;
    } catch (e) {
      toast('Falha na impressão 1:1: ' + e.message, 'err');
    }
  }

  function bindFab() {
    $('#btnFab').addEventListener('click', function () {
      if (!S.routed && !doRoute(true)) return;
      try {
        S.fab = PCB.fabricate(S.project, S.layout, S.routed, { mode: S.pcbMode });
        if (S.pcbMode === 'laser') { S.laserIso = S.fab.pour || null; S.pour = null; }
        else S.pour = S.fab.pour || null;
        pcbSyncLaser();
        renderFab(); renderPcb();
        const n = Object.keys(S.fab.files).length;
        toast('Fabricação pronta (' + pcbModeInfo().name + '): ' + n + ' arquivos + ZIP.', 'ok');
        status('Gerber/Excellon/BOM/PnP/1:1 gerados para ' + S.project.name + '.', 'ok');
      } catch (e) {
        toast('Falha ao gerar fabricação: ' + e.message, 'err');
      }
    });
    const bp = $('#btnPrint');
    if (bp) bp.addEventListener('click', printPcb);
  }

  /* ------------------------------------------------------------------ */
  /* rede                                                                */
  /* ------------------------------------------------------------------ */
  function refreshNetwork() {
    if (!S.world) return;
    const sum = S.world.summary();
    const topo = $('#netTopology');
    if (topo) {
      topo.innerHTML = sum.routers.map(function (r) {
        const clients = r.clients.map(function (c) {
          const rt = S.runtimes.filter(function (x) { return x.ref === c.device; })[0];
          return '<div class="client-line"><span>' + esc(c.device) + (rt ? ' · ' + esc(mcuType(rt.mcu)) : '') + '</span><span>' + esc(c.ip) + '</span></div>';
        }).join('');
        return '<div class="router-node"><div class="ico">WiFi</div><div class="meta"><b>' + esc(r.ssid) + '</b><span>' + esc(r.gateway) + ' · ' + r.clients.length + ' cliente(s)</span></div></div>' + clients;
      }).join('') +
        '<div class="section-title">Serviços HTTP</div>' +
        (sum.services.length ? sum.services.map(function (s) { return '<div class="client-line"><span>http://' + esc(s) + '</span><span>' + (S.world.services[s] ? 'ativo' : '') + '</span></div>'; }).join('') : '<div style="color:var(--dim);font-size:10.5px">Nenhum WebServer iniciado.</div>');
    }
    const radio = $('#radioLog');
    if (radio) {
      const pkts = (S.world.radioPackets || []).slice(-10).reverse();
      radio.innerHTML = pkts.length ? pkts.map(function (p) {
        return '<div class="radio-pkt"><b>' + esc(p.from || '?') + '</b> → ' + esc(p.address || 'base') + ' · ch ' + (p.channel || '?') + ' · ' + esc(JSON.stringify(p.payload)) + '</div>';
      }).join('') : '<div style="color:var(--dim);font-size:10.5px">Nenhum pacote. Use RF24/LoRa no firmware.</div>';
    }
    const ev = $('#netEvents');
    if (ev) {
      ev.innerHTML = (S.world.events || []).slice(-50).reverse().map(function (e) {
        return '<div class="evt"><span class="t">' + new Date(e.t).toLocaleTimeString('pt-BR') + '</span><span class="ty ' + e.type + '">' + esc(e.type) + '</span><span>' + esc(e.msg) + '</span></div>';
      }).join('') || '<div style="color:var(--dim);font-size:10.5px">Sem eventos.</div>';
    }
  }

  function openBrowser(url) {
    url = url || $('#netUrl').value;
    S.browserUrl = url;
    const r = S.world.httpSync({ url: url, method: 'GET', fromIp: '192.168.4.2' });
    let html = r.body || '';
    if (r.status >= 400 || !/^\s*</.test(html)) {
      html = '<pre style="padding:16px;font:12px monospace;white-space:pre-wrap">' + esc('HTTP ' + r.status + '\n\n' + (r.body || '')) + '</pre>';
    }
    $('#browserFrame').srcdoc = html;
    refreshNetwork();
  }

  function bindNetwork() {
    $('#btnHttpGo').addEventListener('click', function () { openBrowser(); });
    $('#netUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') openBrowser(); });
    $$('[data-url]').forEach(function (b) {
      b.addEventListener('click', function () { $('#netUrl').value = b.dataset.url; openBrowser(b.dataset.url); });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Web View: navegador real para as páginas servidas pelo ESP32        */
  /* ------------------------------------------------------------------ */
  function webLog(level, text) {
    const box = $('#webConsole');
    if (!box) return;
    const div = document.createElement('div');
    div.className = level === 'error' ? 'err' : level === 'warn' ? 'warn' : level === 'info' ? 'info' : level === 'ok' ? 'ok' : '';
    const t = new Date().toLocaleTimeString('pt-BR');
    div.innerHTML = '<span class="t">' + t + '</span>' + esc(String(text));
    box.appendChild(div);
    while (box.children.length > 250) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }

  // Comandos de automação/teste dentro da página servida (iframe sandbox).
  const webCmdPending = {};
  let webCmdSeq = 1;
  function webCommand(action, selector, value) {
    return new Promise(function (resolve, reject) {
      const frame = activeWebFrame();
      if (!frame || !frame.contentWindow) { reject(new Error('Web View não carregado')); return; }
      const id = ++webCmdSeq;
      webCmdPending[id] = { resolve: resolve, reject: reject };
      setTimeout(function () {
        if (webCmdPending[id]) { delete webCmdPending[id]; reject(new Error('timeout: a página não respondeu a ' + action + ' ' + selector)); }
      }, 2500);
      try {
        frame.contentWindow.postMessage({ __circuitoLab: true, kind: 'cmd', id: id, action: action, selector: selector, value: value }, '*');
      } catch (e) {
        delete webCmdPending[id];
        reject(e);
      }
    });
  }
  function webClick(selector) { return webCommand('click', selector); }
  function webSet(selector, value) { return webCommand('set', selector, value); }
  function webText(selector) { return webCommand('text', selector); }

  function webBridgeScript(baseUrl) {
    return '<script>(function(){\n' +
      'var BASE=' + JSON.stringify(baseUrl) + ';\n' +
      'var pending={},seq=1;\n' +
      'function post(m){try{parent.postMessage(Object.assign({__circuitoLab:true},m),"*");}catch(e){}}\n' +
      'function call(p){return new Promise(function(res){var id=++seq;pending[id]=res;post(Object.assign({id:id,kind:"http"},p));});}\n' +
      'function abs(u){try{return new URL(u,BASE).href;}catch(e){return String(u||BASE);}}\n' +
      'function hdr(h){var o={};if(!h)return o;if(typeof h.forEach==="function"){h.forEach(function(v,k){o[k]=v;});}else if(Array.isArray(h)){h.forEach(function(p){o[p[0]]=p[1];});}else{Object.keys(h).forEach(function(k){o[k]=h[k];});}return o;}\n' +
      'window.addEventListener("message",function(ev){var d=ev.data||{};if(!d.__circuitoLab)return;\n' +
      ' if(d.kind==="cmd"){var out={id:d.id,ok:false};\n' +
      '  try{var el=document.querySelector(d.selector);\n' +
      '   if(!el)throw new Error("elemento não encontrado: "+d.selector);\n' +
      '   if(d.action==="click"){if(typeof el.click==="function")el.click();else el.dispatchEvent(new MouseEvent("click",{bubbles:true}));}\n' +
      '   else if(d.action==="set"){if(d.value!==undefined){el.value=String(d.value);el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));}}\n' +
      '   else if(d.action==="text"){out.text=el.textContent;}\n' +
      '   else if(d.action==="html"){out.text=el.innerHTML;}\n' +
      '   out.ok=true;\n' +
      '  }catch(e){out.error=e.message;}\n' +
      '  post(Object.assign({kind:"cmdResult"},out));return;}\n' +
      ' if(d.kind!=="httpResult")return;var cb=pending[d.id];if(cb){delete pending[d.id];cb(d);}});\n' +
      'var origFetch=window.fetch;\n' +
      'window.fetch=function(input,init){init=init||{};var url=typeof input==="string"?input:(input&&input.url)||"";var method=(init.method||(input&&input.method)||"GET").toUpperCase();var body=init.body||"";\n' +
      ' if(body&&typeof body!=="string"){try{if(typeof FormData!=="undefined"&&body instanceof FormData){var s=new URLSearchParams();body.forEach(function(v,k){s.append(k,v);});body=s.toString();}else if(typeof URLSearchParams!=="undefined"&&body instanceof URLSearchParams){body=body.toString();}else{body=JSON.stringify(body);}}catch(e){body=String(body);}}\n' +
      ' var p=call({url:abs(url),method:method,headers:hdr(init.headers),body:String(body||"")});\n' +
      ' return p.then(function(r){return new Response(r.body||"",{status:r.status||200,headers:r.headers||{}});});};\n' +
      'function XHR(){this.readyState=0;this.status=0;this.responseText="";this.response="";this._h={};this._l={};}\n' +
      'XHR.prototype.open=function(m,u){this._m=m;this._u=u;this.readyState=1;};\n' +
      'XHR.prototype.setRequestHeader=function(k,v){this._h[k]=v;};\n' +
      'XHR.prototype.getAllResponseHeaders=function(){var self=this;return Object.keys(self._rh||{}).map(function(k){return k+": "+self._rh[k];}).join("\\r\\n");};\n' +
      'XHR.prototype.getResponseHeader=function(k){return (this._rh||{})[k]||null;};\n' +
      'XHR.prototype.addEventListener=function(t,f){(this._l[t]=this._l[t]||[]).push(f);};\n' +
      'XHR.prototype._emit=function(t){var self=this;(self._l[t]||[]).forEach(function(f){try{f.call(self,{type:t});}catch(e){}});var h=self["on"+t];if(typeof h==="function"){try{h.call(self,{type:t});}catch(e){}}};\n' +
      'XHR.prototype.send=function(body){var self=this;this.readyState=2;this._emit("readystatechange");\n' +
      ' call({url:abs(this._u),method:(this._m||"GET").toUpperCase(),headers:this._h,body:body?String(body):""}).then(function(r){self.status=r.status||0;self._rh=r.headers||{};self.responseText=r.body||"";self.response=self.responseText;self.readyState=4;self._emit("readystatechange");self._emit("load");self._emit("loadend");}).catch(function(e){self.status=0;self.readyState=4;self._emit("readystatechange");self._emit("error");self._emit("loadend");});};\n' +
      'window.XMLHttpRequest=XHR;\n' +
      '["log","warn","error","info"].forEach(function(k){var o=console[k]?console[k].bind(console):function(){};console[k]=function(){var a=Array.prototype.slice.call(arguments).map(function(v){try{return typeof v==="object"?JSON.stringify(v):String(v);}catch(e){return String(v);}});post({kind:"console",level:k,text:a.join(" ")});o.apply(null,arguments);};});\n' +
      'window.addEventListener("error",function(e){post({kind:"console",level:"error",text:(e.message||"erro")+" ("+(e.filename||"")+":"+(e.lineno||0)+")"});});\n' +
      'window.addEventListener("unhandledrejection",function(e){post({kind:"console",level:"error",text:"Promise rejeitada: "+((e.reason&&e.reason.message)||e.reason)});});\n' +
      'document.addEventListener("click",function(ev){var a=ev.target&&ev.target.closest?ev.target.closest("a"):null;if(!a)return;var href=a.getAttribute("href");if(!href||href.charAt(0)==="#"||/^javascript:/i.test(href))return;ev.preventDefault();post({kind:"navigate",url:abs(href)});},true);\n' +
      'document.addEventListener("submit",function(ev){var f=ev.target;if(!f||!f.tagName||f.tagName!=="FORM")return;ev.preventDefault();var method=(f.getAttribute("method")||"GET").toUpperCase();var action=f.getAttribute("action")||BASE;var data=new FormData(f);var s=new URLSearchParams();data.forEach(function(v,k){s.append(k,v);});var url=abs(action);if(method==="GET"&&s.toString()){url+=(url.indexOf("?")<0?"?":"&")+s.toString();}post({kind:"navigate",url:url,method:method,body:method==="GET"?"":s.toString()});},true);\n' +
      'post({kind:"ready",url:BASE});\n' +
      '})();<\/script>';
  }

  function webSubresource(url) {
    try {
      const r = S.world.httpSync({ url: url, method: 'GET', fromIp: '192.168.4.2' });
      return r.status < 400 ? String(r.body || '') : '';
    } catch (e) { return ''; }
  }

  function prepareWebDocument(html, pageUrl) {
    let doc;
    try { doc = new DOMParser().parseFromString(String(html), 'text/html'); } catch (e) { doc = null; }
    const base = (function () { try { const u = new URL(pageUrl); return u.origin + (u.pathname.replace(/[^/]*$/, '')); } catch (e) { return pageUrl; } })();
    if (doc) {
      // meta refresh dentro de srcdoc navega para fora do app: remove
      Array.prototype.slice.call(doc.querySelectorAll('meta[http-equiv]')).forEach(function (m) {
        if (/refresh/i.test(m.getAttribute('http-equiv') || '')) m.parentNode.removeChild(m);
      });
      // CSS externo -> <style>
      Array.prototype.slice.call(doc.querySelectorAll('link[rel~="stylesheet"][href]')).forEach(function (lk) {
        const href = lk.getAttribute('href');
        if (/^data:/i.test(href)) return;
        let abs; try { abs = new URL(href, pageUrl).href; } catch (e) { return; }
        const css = webSubresource(abs);
        if (!css) return;
        const st = doc.createElement('style');
        st.setAttribute('data-src', abs);
        st.textContent = css;
        lk.parentNode.replaceChild(st, lk);
      });
      // JS externo -> inline
      Array.prototype.slice.call(doc.querySelectorAll('script[src]')).forEach(function (sc) {
        const src = sc.getAttribute('src');
        if (/^data:/i.test(src)) return;
        let abs; try { abs = new URL(src, pageUrl).href; } catch (e) { return; }
        const js = webSubresource(abs);
        if (!js) return;
        const inline = doc.createElement('script');
        if (sc.type) inline.type = sc.type;
        inline.textContent = js.replace(/<\/script/gi, '<\\/script');
        sc.parentNode.replaceChild(inline, sc);
      });
      // imagens SVG/texto -> data URI (binários ficam como estão)
      Array.prototype.slice.call(doc.querySelectorAll('img[src]')).forEach(function (im) {
        const src = im.getAttribute('src');
        if (!src || /^(data:|https?:)/i.test(src)) return;
        let abs; try { abs = new URL(src, pageUrl).href; } catch (e) { return; }
        const r = S.world.httpSync({ url: abs, method: 'GET', fromIp: '192.168.4.2' });
        const body = String(r.body || '');
        if (r.status < 400 && /^\s*<svg/i.test(body)) im.setAttribute('src', 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(body));
      });
      // metadados e bridge
      if (!doc.querySelector('meta[charset]')) {
        const m = doc.createElement('meta'); m.setAttribute('charset', 'utf-8');
        (doc.head || doc.documentElement).insertBefore(m, (doc.head || doc.documentElement).firstChild);
      }
      const bridge = doc.createElement('script');
      bridge.textContent = webBridgeScript(pageUrl).replace(/^<script>/, '').replace(/<\/script>$/, '');
      (doc.head || doc.documentElement).insertBefore(bridge, (doc.head || doc.documentElement).firstChild);
      return '<!DOCTYPE html>\n' + doc.documentElement.outerHTML;
    }
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' + webBridgeScript(pageUrl) + '</head><body>' + html + '</body></html>';
  }

  function webErrorPage(status, msg, url) {
    const svcs = Object.keys(S.world.services || {});
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<style>body{font:14px system-ui,sans-serif;background:#0e1723;color:#dbeafe;padding:28px;line-height:1.5}' +
      'h1{font-size:20px;margin:0 0 8px}code{background:#172436;padding:2px 6px;border-radius:4px;color:#7dd3fc}' +
      'a{color:#22d3ee}li{margin:4px 0}small{color:#7f95aa}</style></head><body>' +
      '<h1>HTTP ' + status + '</h1><p><code>' + esc(url) + '</code></p><p>' + esc(msg) + '</p>' +
      '<p><b>Serviços HTTP ativos:</b></p><ul>' + (svcs.length ? svcs.map(function (s) { return '<li><a href="http://' + esc(s) + '/">http://' + esc(s) + '/</a></li>'; }).join('') : '<li>nenhum — inicie WiFi + WebServer no firmware e clique Executar</li>') + '</ul>' +
      '<small>Dica: rode o exemplo de firmware com WebServer, aguarde o IP 192.168.4.x e abra a porta 80.</small></body></html>';
  }

  // Descarrega a página antiga ao trocar de projeto: sem isso, setInterval/AJAX
  // da página anterior continuam consultando as rotas do firmware novo (404).
  function resetWebFrame() {
    S.webLoaded = false;
    S.webHist = [];
    S.webIdx = -1;
    S.webUrl = '';
    S.webHtml = '';
    const placeholder = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
      'body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0e1723;' +
      'color:#64748b;font:13px system-ui,sans-serif;text-align:center;line-height:1.7;padding:24px}</style></head><body>' +
      'Projeto recarregado.<br>Abra a aba <b style="color:#7dd3fc">Web View</b> para carregar o novo servidor HTTP.</body></html>';
    const frame = $('#webFrame');
    if (frame) frame.srcdoc = placeholder;
    const dock = $('#webDockFrame');
    if (dock) dock.srcdoc = placeholder;
    const st = $('#webStatus');
    if (st) st.textContent = 'aguardando execução';
    const dst = $('#webDockStatus');
    if (dst) dst.textContent = 'aguardando servidor…';
    const cons = $('#webConsole');
    if (cons) cons.innerHTML = '';
  }

  // O Web View tem duas casas (aba Web e dock ao lado do circuito). Só uma
  // fica ativa por vez para não duplicar timers/HTTP da página do ESP32.
  function activeWebFrame() {
    if (S.webDock) {
      const dock = $('#webDockFrame');
      if (dock) return dock;
    }
    return $('#webFrame');
  }

  function webParkHtml() {
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
      'body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0e1723;' +
      'color:#64748b;font:12px system-ui,sans-serif;text-align:center;padding:20px}</style></head><body>' +
      'Web View ativo em outro painel.</body></html>';
  }

  function mountWebHtml(html) {
    if (html !== undefined) S.webHtml = String(html || '');
    const target = activeWebFrame();
    const main = $('#webFrame'), dock = $('#webDockFrame');
    if (target === dock) S.webActive = 'dock'; else S.webActive = 'main';
    if (target && S.webHtml && target.srcdoc !== S.webHtml) target.srcdoc = S.webHtml;
    const other = target === dock ? main : dock;
    if (other && other.srcdoc !== webParkHtml()) other.srcdoc = webParkHtml();
  }

  function loadWebPage(url, opts) {
    opts = opts || {};
    if (!S.world) return;
    url = String(url || $('#webUrl').value || S.webUrl || 'http://192.168.4.100/').trim();
    if (!/^https?:\/\//i.test(url)) url = 'http://' + url.replace(/^\/+/, '');
    S.webUrl = url;
    const input = $('#webUrl'); if (input) input.value = url;
    const method = (opts.method || 'GET').toUpperCase();
    let reqUrl = url;
    if (method === 'GET' && opts.body) reqUrl += (reqUrl.indexOf('?') < 0 ? '?' : '&') + opts.body;
    const t0 = performance.now();
    const r = S.world.httpSync({ url: reqUrl, method: method, body: opts.body || '', fromIp: '192.168.4.2' });
    const ct = String((r.headers && (r.headers['content-type'] || r.headers['Content-Type'])) || '');
    const body = String(r.body || '');
    let html;
    if (r.status >= 400) html = webErrorPage(r.status, body || 'sem resposta', url);
    else if (/text\/plain|application\/json/i.test(ct) || !/^\s*</.test(body)) {
      html = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{background:#0e1723;color:#dbeafe;font:13px monospace;padding:20px;white-space:pre-wrap}</style></head><body>' +
        esc(ct ? '[' + ct + ']\n\n' : '') + esc(body) + '</body></html>';
    } else html = prepareWebDocument(body, reqUrl);
    mountWebHtml(html);
    const statusTxt = 'HTTP ' + r.status + ' · ' + body.length + ' B · ' + (performance.now() - t0).toFixed(0) + ' ms';
    const st = $('#webStatus');
    if (st) st.textContent = statusTxt;
    const dst = $('#webDockStatus');
    if (dst) dst.textContent = 'ao vivo · ' + (S.webUrl || url);
    webLog(r.status < 400 ? 'ok' : 'error', method + ' ' + url + ' → ' + r.status + ' (' + body.length + ' B)');
    if (opts.push !== false) {
      S.webHist = S.webHist || [];
      if (S.webIdx === undefined || S.webIdx < 0 || S.webHist[S.webIdx] !== url) {
        S.webHist = S.webHist.slice(0, (S.webIdx === undefined ? -1 : S.webIdx) + 1);
        S.webHist.push(url);
        S.webIdx = S.webHist.length - 1;
      }
    }
    S.webLoaded = true;
    renderWebQuick();
  }

  function renderWebQuick() {
    const box = $('#webQuick');
    if (!box || !S.world) return;
    const svcs = Object.keys(S.world.services || {});
    const quick = svcs.slice(0, 6).map(function (k) {
      return '<button class="btn small ghost" data-web="http://' + esc(k) + '/" title="Abrir http://' + esc(k) + '/">' + esc(k) + '</button>';
    }).join('');
    box.innerHTML = quick || '<span style="color:var(--dim);font-size:10px">Nenhum WebServer ativo.</span>';
    box.querySelectorAll('[data-web]').forEach(function (b) {
      b.addEventListener('click', function () { loadWebPage(b.dataset.web); });
    });
  }

  function renderWeb() {
    if (!S.world) return;
    renderWebQuick();
    const svcs = Object.keys(S.world.services || {});
    if (!S.webLoaded && svcs.length) loadWebPage('http://' + svcs[0] + '/');
    else if (!S.webLoaded) {
      const st = $('#webStatus'); if (st) st.textContent = 'sem servidor HTTP';
      const frame = $('#webFrame');
      if (frame && !frame.srcdoc) frame.srcdoc = webErrorPage(404, 'Nenhum servidor HTTP publicado. Rode o firmware (WiFi + WebServer) na aba Firmware.', 'http://192.168.4.100/');
    }
  }

  function bindWeb() {
    const go = function () { loadWebPage($('#webUrl').value); };
    $('#webGo').addEventListener('click', go);
    $('#webUrl').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    $('#webReload').addEventListener('click', function () { loadWebPage(S.webUrl || $('#webUrl').value, { push: false }); });
    $('#webBack').addEventListener('click', function () {
      if (!S.webHist || S.webIdx <= 0) return;
      S.webIdx--;
      loadWebPage(S.webHist[S.webIdx], { push: false });
    });
    $('#webFwd').addEventListener('click', function () {
      if (!S.webHist || S.webIdx >= S.webHist.length - 1) return;
      S.webIdx++;
      loadWebPage(S.webHist[S.webIdx], { push: false });
    });
    $('#webClear').addEventListener('click', function () { const b = $('#webConsole'); if (b) b.innerHTML = ''; });
    $('#webSize').addEventListener('change', function () {
      const wrap = $('#webDeviceWrap');
      if (wrap) wrap.className = 'web-device ' + this.value;
    });
    window.addEventListener('message', function (ev) {
      const d = ev.data || {};
      if (!d.__circuitoLab) return;
      const frame = activeWebFrame();
      if (!frame || ev.source !== frame.contentWindow) return;
      if (d.kind === 'cmdResult') {
        const p = webCmdPending[d.id];
        if (p) {
          delete webCmdPending[d.id];
          if (d.ok) p.resolve(d);
          else p.reject(new Error(d.error || 'comando falhou'));
        }
        return;
      }
      if (d.kind === 'http') {
        const r = S.world.httpSync({
          url: d.url, method: d.method || 'GET', headers: d.headers || {},
          body: d.body || '', fromIp: '192.168.4.2'
        });
        try { frame.contentWindow.postMessage({ __circuitoLab: true, kind: 'httpResult', id: d.id, status: r.status, headers: r.headers || {}, body: r.body || '' }, '*'); } catch (e) {}
      } else if (d.kind === 'navigate') {
        loadWebPage(d.url, { method: d.method, body: d.body });
      } else if (d.kind === 'console') {
        webLog(d.level || 'log', d.text || '');
      } else if (d.kind === 'ready') {
        webLog('info', 'documento carregado: ' + d.url);
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Web View flutuante (livre na tela)                                  */
  /* ------------------------------------------------------------------ */
  const WEBDOCK_KEY = 'circuitolab.webdock.rect';

  function webDockSaved() {
    try {
      const r = JSON.parse(localStorage.getItem(WEBDOCK_KEY) || 'null');
      if (r && isFinite(r.x) && isFinite(r.y) && isFinite(r.w) && isFinite(r.h)) return r;
    } catch (e) { /* ignore */ }
    return null;
  }

  function webDockDefaultRect() {
    const w = Math.max(280, Math.min(460, global.innerWidth - 28));
    const h = Math.max(190, Math.min(340, global.innerHeight - 140));
    return { x: Math.max(10, global.innerWidth - w - 20), y: Math.max(62, 88), w: w, h: h };
  }

  function webDockClamp(r) {
    const margin = 6;
    const w = Math.max(260, Math.min(r.w || 440, global.innerWidth - margin * 2));
    const h = Math.max(170, Math.min(r.h || 322, global.innerHeight - margin * 2));
    let x = Math.max(margin, Math.min(r.x || 0, global.innerWidth - 150));
    let y = Math.max(margin, Math.min(r.y || 0, global.innerHeight - 46));
    // mantém pelo menos 150px do painel visível horizontalmente
    if (x + w < 150) x = 150 - w;
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  }

  function webDockApply(r) {
    const el = $('#webDock');
    if (!el) return;
    el.style.left = r.x + 'px';
    el.style.top = r.y + 'px';
    el.style.width = r.w + 'px';
    el.style.height = r.h + 'px';
  }

  function saveWebDockRect() {
    const el = $('#webDock');
    if (!el) return;
    const r = el.getBoundingClientRect();
    try {
      localStorage.setItem(WEBDOCK_KEY, JSON.stringify({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }));
    } catch (e) { /* ignore */ }
  }

  function ensureWebDockRect() {
    const el = $('#webDock');
    if (!el) return;
    if (!el.style.width) {
      const r = webDockSaved() || webDockDefaultRect();
      webDockApply(webDockClamp(r));
    } else {
      webDockApply(webDockClamp(el.getBoundingClientRect()));
    }
  }

  function setWebDock(on, quiet) {
    const el = $('#webDock');
    if (!el) return;
    S.webDock = !!on;
    if (S.webDock) ensureWebDockRect();
    el.hidden = !S.webDock;
    const btn = $('#btnWebDock');
    if (btn) btn.classList.toggle('on', S.webDock);
    if (S.webDock) {
      const st = $('#webDockStatus');
      if (!S.webHtml && S.world) {
        const svcs = Object.keys(S.world.services || {});
        if (svcs.length) { loadWebPage('http://' + svcs[0] + '/'); }
        else {
          mountWebHtml('<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
            'body{margin:0;height:100vh;display:flex;flex-direction:column;gap:6px;align-items:center;justify-content:center;' +
            'background:#0e1723;color:#93a4bd;font:12.5px system-ui,sans-serif;text-align:center;padding:20px;line-height:1.6}' +
            'b{color:#7dd3fc}</style></head><body><b>Nenhum servidor HTTP ativo</b>' +
            'Execute o firmware com WiFi + WebServer e clique em Executar.<br>O circuito continua visível atrás desta janela.</body></html>');
          if (st) st.textContent = 'sem servidor HTTP';
        }
      } else mountWebHtml();
      if (st && S.webLoaded) st.textContent = 'ao vivo · ' + (S.webUrl || '');
    } else {
      // devolve a página para a aba Web sem recarregar/timers duplicados
      mountWebHtml();
    }
    if (!quiet) status(S.webDock ? 'Web View flutuante — arraste pelo cabeçalho para qualquer lugar e redimensione pelo canto.' : 'Web View flutuante fechado.', 'ok');
  }

  function bindWebDock() {
    const open = $('#btnWebDock');
    if (open) open.addEventListener('click', function () { setWebDock(!S.webDock); });
    const close = $('#webDockClose');
    if (close) close.addEventListener('click', function () { setWebDock(false); });
    const reload = $('#webDockReload');
    if (reload) reload.addEventListener('click', function () { loadWebPage(S.webUrl || 'http://192.168.4.100/', { push: false }); });
    const tab = $('#webDockTab');
    if (tab) tab.addEventListener('click', function () { setTab('web'); });
    const reset = $('#webDockReset');
    if (reset) reset.addEventListener('click', function () {
      webDockApply(webDockClamp(webDockDefaultRect()));
      saveWebDockRect();
      status('Web View reencaixada no canto da tela.', 'ok');
    });

    const el = $('#webDock');
    if (!el || el.dataset.dragReady) return;
    el.dataset.dragReady = '1';
    const head = el.querySelector('.dock-head');
    const grip = $('#webDockGrip');
    let drag = null;
    const onMove = function (ev) {
      if (!drag) return;
      if (drag.mode === 'move') {
        webDockApply(webDockClamp({ x: ev.clientX - drag.dx, y: ev.clientY - drag.dy, w: drag.w, h: drag.h }));
      } else {
        webDockApply(webDockClamp({
          x: drag.x, y: drag.y,
          w: drag.w + (ev.clientX - drag.sx),
          h: drag.h + (ev.clientY - drag.sy)
        }));
      }
      ev.preventDefault();
    };
    const endDrag = function () {
      if (!drag) return;
      drag = null;
      el.classList.remove('dragging');
      saveWebDockRect();
      global.removeEventListener('pointermove', onMove);
      global.removeEventListener('pointerup', endDrag);
      global.removeEventListener('pointercancel', endDrag);
    };
    const startDrag = function (mode, ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      const r = el.getBoundingClientRect();
      drag = mode === 'move'
        ? { mode: 'move', dx: ev.clientX - r.left, dy: ev.clientY - r.top, w: r.width, h: r.height }
        : { mode: 'resize', sx: ev.clientX, sy: ev.clientY, x: r.left, y: r.top, w: r.width, h: r.height };
      el.classList.add('dragging');
      global.addEventListener('pointermove', onMove);
      global.addEventListener('pointerup', endDrag);
      global.addEventListener('pointercancel', endDrag);
      ev.preventDefault();
    };
    if (head) {
      head.addEventListener('pointerdown', function (ev) {
        if (ev.target.closest('button,a,select,input')) return;
        startDrag('move', ev);
      });
      head.addEventListener('dblclick', function (ev) {
        if (ev.target.closest('button,a,select,input')) return;
        webDockApply(webDockClamp(webDockDefaultRect()));
        saveWebDockRect();
      });
    }
    if (grip) grip.addEventListener('pointerdown', function (ev) { startDrag('resize', ev); });
    global.addEventListener('resize', function () {
      if (el.hidden) return;
      webDockApply(webDockClamp(el.getBoundingClientRect()));
    });
  }

  /* ------------------------------------------------------------------ */
  /* osciloscópio: controles do dock                                     */
  /* ------------------------------------------------------------------ */
  function bindScopeDock() {
    const open = $('#btnScope');
    if (open) open.addEventListener('click', function () { openScopeDock(!S.scopeOpen); });
    const close = $('#scopeClose');
    if (close) close.addEventListener('click', function () { openScopeDock(false); });
    const pause = $('#scopePause');
    if (pause) pause.addEventListener('click', function () {
      S.scopePaused = !S.scopePaused;
      pause.classList.toggle('on', S.scopePaused);
      pause.textContent = S.scopePaused ? '▶' : '❚❚';
      pause.title = S.scopePaused ? 'Continuar as amostras' : 'Pausar as amostras';
      drawScopeDock(true);
    });
    const clear = $('#scopeClear');
    if (clear) clear.addEventListener('click', function () {
      S.scopeSamples = []; S.scopeLast = null;
      renderScopeChips(); drawScopeDock(true);
    });
    const addV = $('#scopeAddV');
    if (addV) addV.addEventListener('change', function () { if (this.value) { addScopeChannel('v', this.value); this.value = ''; } });
    const addI = $('#scopeAddI');
    if (addI) addI.addEventListener('change', function () { if (this.value) { addScopeChannel('i', this.value); this.value = ''; } });
    const chips = $('#scopeDockChips');
    if (chips) chips.addEventListener('click', function (ev) {
      const b = ev.target.closest ? ev.target.closest('[data-ch]') : null;
      if (b) removeScopeChannel(parseInt(b.dataset.ch, 10));
    });
  }

  /* ------------------------------------------------------------------ */
  /* dados / osciloscópio / serial                                       */
  /* ------------------------------------------------------------------ */
  function ensureProbesUI() {
    const box = $('#probeChips');
    if (!box) return;
    const nets = (S.project ? S.project.nets : []).map(function (n) { return n.name; });
    const sig = nets.join('|');
    // Delegação + cache: antes o innerHTML era recriado a cada 220 ms e o
    // clique do usuário caía no meio da troca do DOM ("às vezes não vai").
    if (!box._probeBound) {
      box._probeBound = true;
      box.addEventListener('click', function (ev) {
        const b = ev.target && ev.target.closest ? ev.target.closest('[data-probe]') : null;
        if (!b) return;
        const n = b.dataset.probe;
        const i = S.probes.indexOf(n);
        if (i >= 0) S.probes.splice(i, 1); else if (S.probes.length < 6) S.probes.push(n);
        b.classList.toggle('on', S.probes.indexOf(n) >= 0);
        renderData();
      });
    }
    if (box._probeSig !== sig) {
      box._probeSig = sig;
      box.innerHTML = nets.map(function (n) {
        return '<button class="chip" data-probe="' + esc(n) + '"><span style="color:' + DSL.netColor(n) + '">●</span> ' + esc(n) + '</button>';
      }).join('') || '<span style="color:var(--dim);font-size:10.5px">Sem redes.</span>';
    }
    box.querySelectorAll('[data-probe]').forEach(function (b) {
      b.classList.toggle('on', S.probes.indexOf(b.dataset.probe) >= 0);
    });
  }

  function renderData() {
    ensureProbesUI();
    drawScope();
    const tb = $('#telemetryBody');
    if (tb && S.project) {
      tb.innerHTML = S.project.parts.map(function (inst) {
        const t = (S.result && S.result.tel && S.result.tel[inst.ref]) || {};
        let st = '';
        if (t.brightness !== undefined) st = 'brilho ' + t.brightness.toFixed(2);
        else if (t.rpm !== undefined) st = Math.round(t.rpm) + ' rpm';
        else if (t.energized !== undefined) st = t.energized ? 'relé ON' : 'relé OFF';
        else if (t.powered !== undefined) st = t.powered ? 'alimentado' : 'sem energia';
        else if (t.active !== undefined) st = t.active ? 'ativo' : '—';
        return '<tr><td>' + esc(inst.ref) + '</td><td>' + esc(inst.type) + '</td><td>' + fmt(t.v) + '</td><td>' + (t.i ? fmt(t.i * 1000, 1) + ' mA' : '—') + '</td><td>' + (t.p ? fmt(t.p * 1000, 0) + ' mW' : '—') + '</td><td>' + st + '</td></tr>';
      }).join('');
    }
    renderSerial();
    const sd = $('#sdFiles');
    if (sd) {
      const files = {};
      S.runtimes.forEach(function (rt) { Object.keys(rt.files || {}).forEach(function (k) { files[rt.ref + ':' + k] = rt.files[k]; }); });
      const keys = Object.keys(files);
      sd.innerHTML = keys.length ? keys.map(function (k) {
        const txt = String(files[k] || '');
        return '<div style="border-bottom:1px solid #16232f;padding:3px 0"><b style="color:var(--accent)">' + esc(k) + '</b> · ' + txt.length + ' B<div style="color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(txt.slice(0, 120)) + '</div></div>';
      }).join('') : '<span style="color:var(--dim)">Nenhum arquivo gravado (use SD.open/SPIFFS no firmware).</span>';
    }
    const legend = $('#scopeLegend');
    if (legend) {
      legend.innerHTML = S.probes.map(function (n) {
        return '<span><i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:' + DSL.netColor(n) + '"></i>' + esc(n) + ' <b id="scopev-' + esc(n) + '">—</b></span>';
      }).join('');
    }
  }

  function drawScope() {
    const cv = $('#scopeCanvas');
    if (!cv || !cv.clientWidth) return;
    const g = sizeCanvas(cv), ctx = g.ctx, w = g.w, h = g.h;
    const gpuCv = $('#scopeGpu');
    const gpuApi = window.GPU_SCOPE;
    if (gpuApi && gpuCv && !gpuApi.state.ready && !gpuApi.state.error) {
      gpuApi.init(gpuCv).then(function (ok) {
        if (gpuCv) gpuCv.style.display = ok ? 'block' : 'none';
        if (ok) { updateAccelTag(); drawScope(); }
      });
    }
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#08111a'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(45, 67, 88, .5)'; ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) { const y = h * i / 5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    for (let i = 1; i < 8; i++) { const x = w * i / 8; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    if (!S.scope.length) {
      if (gpuApi && gpuCv && gpuApi.state.ready) gpuApi.clear();
      ctx.fillStyle = 'rgba(130, 152, 173, .5)'; ctx.font = '11px ui-monospace, monospace';
      ctx.fillText('Execute a simulação para amostrar as redes.', 12, 22); return;
    }
    let max = 1;
    S.scope.forEach(function (s) { s.v.forEach(function (v) { max = Math.max(max, Math.abs(v)); }); });
    max = Math.max(3.3, Math.ceil(max));
    const n = S.scope.length, pad = 6;
    const series = [];
    S.probes.forEach(function (net, idx) {
      const pts = [];
      S.scope.forEach(function (s, i) {
        const x = pad + (w - pad * 2) * (i / Math.max(1, n - 1));
        const y = h - pad - ((s.v[idx] || 0) / max) * (h - pad * 2);
        pts.push([x, y]);
      });
      series.push({ points: pts, color: DSL.netColor(net) });
      const last = S.scope[n - 1].v[idx] || 0;
      const el = document.getElementById('scopev-' + net);
      if (el) el.textContent = last.toFixed(2) + ' V';
    });
    // WebGPU desenha as ondas numa camada transparente; sem GPU, 2D clássico.
    let gpuDrawn = false;
    if (gpuApi && gpuCv && gpuApi.state.ready) {
      gpuDrawn = gpuApi.draw(series, w, h, g.dpr);
      gpuCv.style.display = gpuDrawn ? 'block' : 'none';
    }
    if (!gpuDrawn) {
      series.forEach(function (line) {
        ctx.strokeStyle = line.color; ctx.lineWidth = 1.6;
        ctx.beginPath();
        line.points.forEach(function (p, i) {
          if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
        });
        ctx.stroke();
      });
    }
    ctx.fillStyle = 'rgba(130, 152, 173, .7)'; ctx.font = '10px ui-monospace, monospace';
    ctx.fillText(max + ' V', 6, 12);
    ctx.fillText('0 V', 6, h - 5);
  }

  /* ------------------------------------------------------------------ */
  /* osciloscópio flutuante (tensões e correntes ao lado do circuito)    */
  /* ------------------------------------------------------------------ */
  const SCOPE_I_COLORS = ['#fbbf24', '#f472b6', '#c084fc', '#fb923c', '#22d3ee', '#a3e635', '#f87171', '#e879f9'];

  function scopeParts() {
    return S.project ? S.project.parts : [];
  }

  function defaultScopeChannels() {
    const nets = (S.project ? S.project.nets : []).map(function (n) { return n.name; });
    const chans = [];
    // em circuitos com CA o osciloscópio abre nas redes de energia
    const acFreq = scopeAcInfo();
    const prefer = acFreq > 0
      ? ['L', 'FASE', 'AC', 'AF', 'VAC', 'N', 'VIN', 'VBUS', 'PH_U', 'PH_V', 'PH_W', 'U', 'V', 'W', 'OUT', 'VOUT', '5V', '3V3', '12V']
      : ['5V', '3V3', 'VCC', 'DRV', 'PWMA', 'PWM', 'LUZ', 'PIR', 'SDA', 'SCL', 'VOUT', 'VM'];
    prefer.forEach(function (n) {
      if (nets.indexOf(n) >= 0 && chans.length < 2 && !chans.some(function (c) { return c.ref === n; })) chans.push({ kind: 'v', ref: n });
    });
    nets.forEach(function (n) {
      if (n !== 'GND' && chans.length < 2 && !chans.some(function (c) { return c.ref === n; })) chans.push({ kind: 'v', ref: n });
    });
    const tel = (S.result && S.result.tel) || {};
    const ranked = scopeParts().map(function (p) {
      const t = tel[p.ref] || {};
      return { ref: p.ref, type: p.type, i: Math.abs(t.i || 0) };
    }).filter(function (p) { return p.i > 1e-3; }).sort(function (a, b) { return b.i - a.i; });
    ranked.slice(0, 2).forEach(function (p) { if (chans.length < 4) chans.push({ kind: 'i', ref: p.ref }); });
    if (!ranked.length) scopeParts().slice(0, 1).forEach(function (p) { chans.push({ kind: 'i', ref: p.ref }); });
    return chans;
  }

  function ensureScopeChannels() {
    const nets = (S.project ? S.project.nets : []).map(function (n) { return n.name; });
    const parts = scopeParts();
    if (!S.scopeChannels) S.scopeChannels = defaultScopeChannels();
    S.scopeChannels = S.scopeChannels.filter(function (c) {
      return c.kind === 'v' ? nets.indexOf(c.ref) >= 0 : parts.some(function (p) { return p.ref === c.ref; });
    });
    if (!S.scopeChannels.length) S.scopeChannels = defaultScopeChannels();
    return S.scopeChannels.slice(0, 8);
  }

  function scopeChannelColor(c, idx) {
    if (c.kind === 'v') return DSL.netColor(c.ref);
    return SCOPE_I_COLORS[idx % SCOPE_I_COLORS.length];
  }

  function scopeValue(c, result) {
    if (!result) return 0;
    if (c.kind === 'v') return result.V[c.ref] || 0;
    const t = result.tel && result.tel[c.ref];
    if (!t) return 0;
    return t.is !== undefined ? t.is : (t.i || 0);
  }

  function scopeFormat(c, v) {
    if (v === undefined || v === null) return '—';
    return c.kind === 'v' ? fmt(v, 2) + ' V' : (Math.abs(v) < 1 ? fmt(v * 1000, 1) + ' mA' : fmt(v, 2) + ' A');
  }

  function syncScopeOptions() {
    const vSel = $('#scopeAddV'), iSel = $('#scopeAddI');
    if (!vSel || !iSel) return;
    const nets = (S.project ? S.project.nets : []).map(function (n) { return n.name; });
    vSel.innerHTML = '<option value="">+ tensão (rede)…</option>' + nets.map(function (n) {
      return '<option value="' + esc(n) + '">' + esc(n) + '</option>';
    }).join('');
    iSel.innerHTML = '<option value="">+ corrente (componente)…</option>' + scopeParts().map(function (p) {
      return '<option value="' + esc(p.ref) + '">' + esc(p.ref) + ' · ' + esc(p.type) + '</option>';
    }).join('');
  }

  function renderScopeChips() {
    const box = $('#scopeDockChips');
    if (!box) return;
    const chans = ensureScopeChannels();
    box.innerHTML = chans.map(function (c, i) {
      const col = scopeChannelColor(c, i);
      const live = S.scopeLast && S.scopeLast.v[i];
      const name = c.kind === 'v' ? c.ref : c.ref;
      const tag = c.kind === 'v' ? 'V' : 'A';
      return '<button class="dock-chip" data-ch="' + i + '" title="Remover canal ' + esc(name) + '">' +
        '<i style="background:' + col + '"></i>' + tag + '(' + esc(name) + ') ' +
        '<b data-live="' + i + '">' + scopeFormat(c, live) + '</b><span class="x">×</span></button>';
    }).join('') || '<span style="color:var(--dim);font-size:10px">Sem canais — escolha uma tensão ou corrente abaixo.</span>';
  }

  function addScopeChannel(kind, ref) {
    if (!ref) return;
    ensureScopeChannels();
    if (S.scopeChannels.length >= 8) { toast('O osciloscópio aceita até 8 canais.', 'err'); return; }
    if (S.scopeChannels.some(function (c) { return c.kind === kind && c.ref === ref; })) return;
    S.scopeChannels.push({ kind: kind, ref: ref });
    S.scopeSamples = []; S.scopeLast = null; S.scopeWave = null; S.scopeWaveAt = 0;
    renderScopeChips(); drawScopeDock(true);
  }

  function removeScopeChannel(idx) {
    if (!S.scopeChannels || !S.scopeChannels[idx]) return;
    S.scopeChannels.splice(idx, 1);
    S.scopeSamples = []; S.scopeLast = null; S.scopeWave = null; S.scopeWaveAt = 0;
    renderScopeChips(); drawScopeDock(true);
  }

  function openScopeDock(on) {
    S.scopeOpen = !!on;
    const el = $('#scopeDock');
    if (el) el.hidden = !S.scopeOpen;
    const btn = $('#btnScope');
    if (btn) btn.classList.toggle('on', S.scopeOpen);
    // reenquadra o esquema: o dock flutuante não pode cobrir componentes
    if (S.project && S.tab === 'circuit') { fitCircuit(); renderCircuit(); }
    if (!S.scopeOpen) return;
    ensureScopeChannels();
    syncScopeOptions();
    renderScopeChips();
    if (!S.scopeSamples.length && S.result) sampleScopeDock(S.result, performance.now() / 1000);
    drawScopeDock(true);
  }

  function resetScopeDock() {
    S.scopeSamples = [];
    S.scopeLast = null;
    S.scopeWave = null; S.scopeWaveAt = 0; S.scopeSim = null;
    if (S.scopeChannels) {
      const nets = (S.project ? S.project.nets : []).map(function (n) { return n.name; });
      const parts = scopeParts();
      S.scopeChannels = S.scopeChannels.filter(function (c) {
        return c.kind === 'v' ? nets.indexOf(c.ref) >= 0 : parts.some(function (p) { return p.ref === c.ref; });
      });
      if (!S.scopeChannels.length) S.scopeChannels = null;
    }
    if (S.scopeOpen) {
      ensureScopeChannels();
      syncScopeOptions();
      renderScopeChips();
      drawScopeDock(true);
    }
  }

  // Frequência CA do circuito (fonte AC e/ou saída do inversor). 0 = DC.
  function scopeAcInfo() {
    if (!S.project) return 0;
    // O inversor VFD manda na tela quando está em marcha: as fases do motor
    // oscilam na frequência de saída, não na frequência da rede.
    const inv = S.sim && S.sim.state && S.sim.state.inverter;
    if (inv && inv.freq > 1) return inv.freq;
    let freq = 0;
    S.project.parts.forEach(function (p) {
      const m = (p.part && p.part.model) || p.model || {};
      if (m.kind === 'ac_source' || m.kind === 'transformer') {
        const f = Number(m.freq) || 60;
        freq = freq ? Math.min(freq, f) : f;
      } else if (m.kind === 'timer555') {
        freq = freq ? Math.min(freq, 1000) : 1000;
      }
    });
    return freq;
  }

  function scopeSimulator() {
    if (!S.project) return null;
    if (!S.scopeSim) S.scopeSim = new SIM.Simulator(S.project);
    return S.scopeSim;
  }

  // Janela transiente curta (~2 ciclos) para desenhar a forma de onda real.
  // Roda num simulador próprio para não perturbar o circuito ao vivo.
  function buildScopeWave(freq) {
    const chans = S.scopeChannels || [];
    const sim = scopeSimulator();
    if (!sim || !chans.length) { S.scopeSamples = []; S.scopeWave = null; return; }
    const env = Object.assign({ usb: S.env.usb !== false, light: S.env.light !== false, acOn: true }, controlEnv());
    sim.setEnv(env);
    sim.pinStates = S.sim.pinStates;
    sim.state.inverters = S.sim.state.inverters;
    if (S.sim.state.inverter) sim.state.inverter = Object.assign({}, S.sim.state.inverter);
    const cycles = freq >= 20 ? 2 : (freq >= 5 ? 1 : 0.5);
    const duration = Math.min(0.25, Math.max(0.02, cycles / freq));
    const steps = 420;
    // Parte do ponto de operação DC com as fontes CA no PICO (seno em 90°):
    // o capacitor já aparece carregado (retificador/ripple, acoplamentos) e
    // o transiente começa exatamente no mesmo instante, sem degrau artificial.
    try {
      const peak = {};
      sim.devices.forEach(function (d) {
        if (d.kind !== 'vac' || d.vfd) return;
        d.t0 = 0.25 / Math.max(1, d.freq || 60);
        const vrms = (env.acVolt && env.acVolt[d.ref] !== undefined) ? Number(env.acVolt[d.ref]) : d.vrms;
        peak[d.ref] = vrms * Math.SQRT2 / 0.9;
      });
      const env0 = Object.assign({}, env, { acVolt: Object.assign({}, env.acVolt || {}, peak) });
      const r0 = sim.dc({ usb: env.usb, light: env.light, acOn: true, env: env0, dt: duration / steps });
      sim.devices.forEach(function (d) {
        if (d.kind !== 'cap') return;
        d.vprev = (r0.V[sim.nodeNames[d.a]] || 0) - (r0.V[sim.nodeNames[d.b]] || 0);
      });
    } catch (e) { /* segue com estado anterior */ }
    const vNets = chans.filter(function (c) { return c.kind === 'v'; }).map(function (c) { return c.ref; });
    const iRefs = chans.filter(function (c) { return c.kind === 'i'; }).map(function (c) { return c.ref; });
    // assenta o circuito por uma janela completa antes de capturar: elimina o
    // degrau de partida (capacitor de acoplamento/filtro sem caminho DC) e
    // deixa ripple/oscilação no regime permanente.
    try {
      sim.transient(duration, duration / steps, {
        nets: [], currents: [], usb: env.usb, light: env.light, acOn: true, env: env
      });
    } catch (e) { /* segue com o estado anterior */ }
    let r;
    try {
      r = sim.transient(duration, duration / steps, {
        nets: vNets, currents: iRefs, usb: env.usb, light: env.light, acOn: true, env: env
      });
    } catch (e) {
      S.scopeWave = null;
      return;
    }
    const samples = r.times.map(function (t, i) {
      return {
        t: t,
        v: chans.map(function (c) {
          const list = r.series[c.kind === 'v' ? c.ref : 'i:' + c.ref] || [];
          return list[i] || 0;
        })
      };
    });
    const rms = chans.map(function (c, k) {
      let s = 0;
      for (let i = 0; i < samples.length; i++) s += samples[i].v[k] * samples[i].v[k];
      return Math.sqrt(s / Math.max(1, samples.length));
    });
    S.scopeSamples = samples;
    S.scopeWave = { freq: freq, duration: duration, rms: rms };
  }

  // Amostra a cada solve: em CA redesenha a janela transiente; em DC faz
  // gráfico de faixa (strip chart) como antes.
  function sampleScopeDock(result, t) {
    if (!S.scopeOpen || S.scopePaused) return;
    const chans = S.scopeChannels;
    if (!chans || !chans.length) return;
    const v = chans.map(function (c) { return scopeValue(c, result); });
    S.scopeLast = { t: t, v: v };
    const acFreq = scopeAcInfo();
    if (acFreq > 0) {
      const now = performance.now();
      if (!S.scopeSamples.length || now - (S.scopeWaveAt || 0) > 700) {
        S.scopeWaveAt = now;
        buildScopeWave(acFreq);
      }
      return;
    }
    S.scopeWave = null;
    S.scopeSamples.push({ t: t, v: v });
    if (S.scopeSamples.length > 900) S.scopeSamples.shift();
  }

  function scopeNiceCeil(x) {
    if (!(x > 0) || !isFinite(x)) return 1;
    const e = Math.pow(10, Math.floor(Math.log10(x)));
    const m = x / e;
    const k = m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10;
    return k * e;
  }

  function drawScopeDock(force) {
    if (!S.scopeOpen) return;
    const cv = $('#scopeDockCanvas');
    if (!cv || !cv.clientWidth) return;
    const now = performance.now();
    if (!force && now - S.scopeDrawnAt < 85) return;
    S.scopeDrawnAt = now;
    const g = sizeCanvas(cv), ctx = g.ctx, w = g.w, h = g.h;
    const pad = 7;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#08111a'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(45, 67, 88, .55)'; ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) { const y = h * i / 5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    for (let i = 1; i < 8; i++) { const x = w * i / 8; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    // linha de zero (referência para tensões/correntes alternadas)
    ctx.strokeStyle = 'rgba(120, 168, 210, .35)'; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(0, Math.round(h * 0.26)); ctx.lineTo(w, Math.round(h * 0.26)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, Math.round(h * 0.775)); ctx.lineTo(w, Math.round(h * 0.775)); ctx.stroke();
    ctx.setLineDash([]);
    const chans = S.scopeChannels || [];
    const info = $('#scopeDockInfo');
    if (!S.scopeSamples.length) {
      ctx.fillStyle = 'rgba(130, 152, 173, .55)'; ctx.font = '10px ui-monospace, monospace';
      ctx.fillText(S.scopePaused ? 'Pausado — retome para amostrar.' : 'Execute a simulação para ver as ondas.', 10, 18);
      if (info) info.textContent = '—';
      return;
    }
    const samples = S.scopeSamples;
    const n = samples.length;
    let maxV = 0.5, maxI = 0.005, hasV = false, hasI = false;
    for (let i = 0; i < n; i++) {
      const s = samples[i];
      for (let k = 0; k < chans.length; k++) {
        const c = chans[k]; if (!c) continue;
        const av = Math.abs(s.v[k] || 0);
        if (c.kind === 'v') { hasV = true; if (av > maxV) maxV = av; }
        else { hasI = true; if (av > maxI) maxI = av; }
      }
    }
    maxV = scopeNiceCeil(Math.max(maxV, 0.5));
    maxI = scopeNiceCeil(Math.max(maxI, 0.001));
    const split = hasV && hasI;
    const topH = split ? h * 0.52 : h;
    const botY = split ? h * 0.55 : 0;
    const botH = split ? h * 0.45 : h;
    const mapY = function (v, kind) {
      if (kind === 'v') return pad + (1 - Math.max(-1, Math.min(1, v / maxV))) * (topH - pad * 2);
      const base = split ? botY : pad;
      return base + (1 - Math.max(-1, Math.min(1, v / maxI))) * (botH - pad * 2);
    };
    const t0 = samples[0].t, t1 = samples[n - 1].t;
    const span = Math.max(0.001, t1 - t0);
    const mapX = function (t) { return pad + (w - pad * 2) * ((t - t0) / span); };
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
    chans.forEach(function (c, k) {
      if (!c) return;
      const col = scopeChannelColor(c, k);
      ctx.strokeStyle = col; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = mapX(samples[i].t);
        const y = mapY(samples[i].v[k] || 0, c.kind);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    ctx.restore();
    if (split) {
      ctx.strokeStyle = 'rgba(72, 96, 120, .55)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, h * 0.52); ctx.lineTo(w, h * 0.52); ctx.stroke();
      ctx.fillStyle = 'rgba(148, 178, 214, .7)'; ctx.font = '9px ui-monospace, monospace';
      ctx.fillText('V 0…' + maxV + ' V', 6, 11);
      ctx.fillText('I 0…' + (maxI < 1 ? fmt(maxI * 1000, 0) + ' mA' : fmt(maxI, 2) + ' A'), 6, h - 6);
    } else if (hasV) {
      ctx.fillStyle = 'rgba(148, 178, 214, .7)'; ctx.font = '9px ui-monospace, monospace';
      ctx.fillText('0…' + maxV + ' V', 6, 11);
    } else {
      ctx.fillStyle = 'rgba(148, 178, 214, .7)'; ctx.font = '9px ui-monospace, monospace';
      ctx.fillText('0…' + (maxI < 1 ? fmt(maxI * 1000, 0) + ' mA' : fmt(maxI, 2) + ' A'), 6, 11);
    }
    // valores ao vivo nos chips (sem redesenhar o HTML a cada frame)
    // Em CA mostra o valor eficaz (RMS) da janela capturada.
    if (S.scopeWave && S.scopeWave.rms) {
      const box = $('#scopeDockChips');
      if (box) {
        chans.forEach(function (c, k) {
          const b = box.querySelector('[data-live="' + k + '"]');
          if (b) b.textContent = scopeFormat(c, S.scopeWave.rms[k]) + ' RMS';
        });
      }
    } else if (S.scopeLast) {
      const box = $('#scopeDockChips');
      if (box) {
        chans.forEach(function (c, k) {
          const b = box.querySelector('[data-live="' + k + '"]');
          if (b) b.textContent = scopeFormat(c, S.scopeLast.v[k]);
        });
      }
    }
    if (info) {
      const dt = span * 1000;
      const acTag = S.scopeWave ? ' · ' + fmt(S.scopeWave.freq, S.scopeWave.freq < 10 ? 1 : 0) + ' Hz CA' : '';
      info.textContent = n + ' amostras · ' + (dt >= 1000 ? fmt(dt / 1000, 1) + ' s' : fmt(dt, 0) + ' ms') + acTag + (S.scopePaused ? ' · pausado' : '');
    }
  }

  function renderSerial() {
    const out = $('#serialOut');
    if (!out) return;
    if (!S.serialDirty && out.dataset.count === String(S.serialLines.length)) return;
    S.serialDirty = false;
    out.dataset.count = String(S.serialLines.length);
    const atBottom = out.scrollTop + out.clientHeight >= out.scrollHeight - 12;
    out.innerHTML = S.serialLines.slice(-400).map(function (l) {
      return '<span class="' + esc(l.kind || 'out') + '">' + (l.ref ? '[' + esc(l.ref) + '] ' : '') + esc(l.text) + '</span>';
    }).join('');
    if (atBottom) out.scrollTop = out.scrollHeight;
  }

  /* ------------------------------------------------------------------ */
  /* exemplos                                                            */
  /* ------------------------------------------------------------------ */
  function renderExamples() {
    const box = $('#examplesGrid');
    box.innerHTML = EXAMPLES.list.map(function (ex) {
      return '<button class="ex-card" data-ex="' + ex.id + '"><h4>' + esc(ex.title) + '</h4><p>' + esc(ex.desc) + '</p>' +
        '<div class="meta"><span class="badge">' + esc(ex.cat) + '</span><span>' + Object.keys(ex.nodes || {}).length + ' MCU</span>' +
        '<span>·</span><span>' + String(ex.dsl).split('\n').length + ' linhas</span></div></button>';
    }).join('');
    box.querySelectorAll('[data-ex]').forEach(function (b) {
      b.addEventListener('click', function () {
        const ex = EXAMPLES.byId(b.dataset.ex);
        loadExample(b.dataset.ex);
        $('#dlgExamples').close();
        // exemplo de robô precisa do runtime 3D (wifiBegin, forward…); entra
        // no modo Robô já com o circuito carregado em vez de ficar no esquema.
        if (ex && /rob/i.test(ex.cat || '') && global.Start) {
          try { global.Start.applyMode('robot', { seed: false }); } catch (e) { /* ignore */ }
        }
      });
    });
  }

  // O servidor HTTP do exemplo só existe depois que o firmware roda o setup.
  // Espera o serviço aparecer antes de abrir a página no Web View.
  function loadExampleWeb(url, tries) {
    tries = tries === undefined ? 16 : tries;
    const svcs = S.world ? Object.keys(S.world.services || {}) : [];
    if (svcs.length) { S.webLoaded = false; loadWebPage(url); return; }
    if (tries <= 0) { S.webLoaded = false; loadWebPage(url); return; }
    setTimeout(function () { loadExampleWeb(url, tries - 1); }, 250);
  }

  function loadExample(id) {
    const ex = EXAMPLES.byId(id);
    if (!ex) return;
    // Exemplos de robô: o firmware mostrado é o programa real gerado do circuito
    // (bibliotecas, pinos, Wi-Fi/WebServer, sensores) — nunca helpers fictícios.
    let nodes = ex.nodes;
    if (ex.cat === 'Robô' && global.DSL && global.HW) {
      try {
        const exProject = global.DSL.parse(ex.dsl);
        const exHw = global.HW.fromProject(exProject);
        if (exHw && exHw.mcu) {
          nodes = Object.assign({}, ex.nodes || {});
          nodes[exHw.mcu.ref] = global.HW.program(exHw);
        }
      } catch (e) { nodes = ex.nodes; }
    }
    S.nodes = {};
    Object.keys(nodes || {}).forEach(function (k) { S.nodes[k] = nodes[k]; });
    S.scope = [];
    S.serialLines = [];
    S.env = Object.assign({ usb: true, light: true }, ex.env || {});
    S.probes = (ex.probes || []).slice();
    applySource(ex.dsl, { restart: true, nodes: nodes, probes: S.probes });
    S.env = Object.assign(S.env, S.project.env || {});
    S.sim.setEnv(S.env);
    if (ex.scope && ex.scope.length) {
      S.scopeChannels = ex.scope.map(function (n) { return { kind: 'v', ref: n }; });
      (ex.scopeI || []).forEach(function (r) { S.scopeChannels.push({ kind: 'i', ref: r }); });
      S.scopeSamples = []; S.scopeLast = null; S.scopeSim = null;
      openScopeDock(true);
      S.scopeWave = null; S.scopeWaveAt = 0;
      solve();
    } else if (S.scopeOpen) {
      // mantém o osciloscópio aberto, mas recomeça a aquisição no projeto novo
      S.scopeSamples = []; S.scopeLast = null; S.scopeSim = null;
      S.scopeWave = null; S.scopeWaveAt = 0;
      ensureScopeChannels();
      syncScopeOptions();
      renderScopeChips();
      drawScopeDock(true);
    }
    S.selected = null;
    setTab('circuit');
    fitCircuit();
    renderInspector(true);
    renderEnvPanel();
    updateHeaderStatus();
    S.running = true;
    updateHeaderStatus();
    if (ex.web) {
      const url = 'http://192.168.4.100' + ex.web;
      setTab('circuit');
      setWebDock(true, true);
      S.webLoaded = false;
      loadExampleWeb(url);
    } else {
      S.browserUrl = 'http://192.168.4.100/';
      const frame = $('#browserFrame'), urlInp = $('#netUrl');
      if (urlInp) urlInp.value = S.browserUrl;
      if (frame) frame.srcdoc = '<div style="padding:26px;font:13px system-ui,sans-serif;color:#64748b;line-height:1.7">' +
        'Este exemplo não inicia um servidor web.<br>Os exemplos <b>Inversor VFD</b>, <b>Motor com Web</b>, <b>Estação Meteorológica</b> e <b>Datalogger</b> publicam uma página HTTP no ESP32.</div>';
    }
    toast('Exemplo "' + ex.title + '" carregado e executando.', 'ok');
  }

  function bindExamples() {
    $('#btnExamples').addEventListener('click', function () { renderExamples(); $('#dlgExamples').showModal(); });
    $$('[data-close]').forEach(function (b) { b.addEventListener('click', function () { b.closest('dialog').close(); }); });
  }

  /* ------------------------------------------------------------------ */
  /* IA                                                                  */
  /* ------------------------------------------------------------------ */
  function aiLog(msg, cls) {
    const log = $('#aiLog');
    if (!log) return;
    if (log.dataset.started !== '1') { log.innerHTML = ''; log.dataset.started = '1'; }
    const line = document.createElement('div');
    line.className = cls || '';
    line.textContent = new Date().toLocaleTimeString('pt-BR') + '  ' + msg;
    log.appendChild(line);
    log.scrollTop = log.scrollHeight;
  }

  function evaluateCandidate(parsed) {
    const problems = [];
    const p = DSL.parse(parsed.dsl);
    p.errors.forEach(function (e) { problems.push('DSL linha ' + (e.line || 0) + ': ' + e.msg); });
    const mcus = p.parts.filter(function (x) { return x.part.model && x.part.model.kind === 'mcu'; });
    if (!mcus.length) problems.push('O circuito não tem microcontrolador.');
    if (!p.nets.some(function (n) { return n.name === 'GND'; })) problems.push('Falta a rede GND.');
    const nodes = {};
    mcus.forEach(function (m) { nodes[m.ref] = typeof parsed.nodes[m.ref] === 'string' ? parsed.nodes[m.ref] : ''; });
    Object.keys(parsed.nodes).forEach(function (k) { if (!nodes[k]) problems.push('Firmware para ' + k + ', mas esse MCU não existe no circuito.'); });
    let world = NET.createWorld();
    let sim = new SIM.Simulator(p);
    sim.setEnv(Object.assign({ usb: true, light: true }, p.env || {}));
    const runtimes = [];
    mcus.forEach(function (mcu) {
      const code = nodes[mcu.ref];
      if (!code) { problems.push('Sem firmware para ' + mcu.ref + '.'); return; }
      const c = FW.compile(code, compileOpts(mcu));
      if (!c.ok) { problems.push('Compile ' + mcu.ref + ': ' + c.error); return; }
      const rt = new FW.Runtime({ ref: mcu.ref, sim: sim, project: p, world: world, mcu: mcu });
      rt.start(c);
      try { rt.advance(2500, 5); } catch (e) { problems.push('Runtime ' + mcu.ref + ': ' + e.message); }
      if (rt.error) problems.push('Runtime ' + mcu.ref + ': ' + rt.error);
      runtimes.push(rt);
    });
    let result = null;
    try {
      result = sim.dc({ usb: true });
      if (!result.converged) problems.push('O solver elétrico não convergiu.');
    } catch (e) { problems.push('Solver: ' + e.message); }
    let layout = null, routed = null, drc = null;
    try {
      layout = PCB.layout(p);
      routed = PCB.route(p, layout, {});
      drc = PCB.drc(p, layout, routed);
      if (routed.stats && routed.stats.failed) problems.push('Autorouter: ' + routed.stats.failed + ' conexão(ões) sem rota.');
      drc.errors.slice(0, 4).forEach(function (e) { problems.push('DRC: ' + (e.msg || e)); });
    } catch (e) { problems.push('PCB: ' + e.message); }
    const report = AI.buildDebugReport({ project: p, result: result, runtimes: runtimes, drc: drc });
    return {
      ok: problems.length === 0,
      problems: problems,
      report: (problems.length ? 'PROBLEMAS:\n- ' + problems.join('\n- ') + '\n\n' : '') + report,
      data: { project: p, sim: sim, world: world, runtimes: runtimes, nodes: nodes, source: parsed.dsl, layout: layout, routed: routed, drc: drc, result: result }
    };
  }

  function applyCandidate(parsed, ev) {
    S.nodes = ev.data.nodes;
    S.env = Object.assign({ usb: true, light: true }, ev.data.project.env || {});
    S.probes = [];
    applySource(ev.data.source, { restart: true, nodes: ev.data.nodes });
    S.env = Object.assign(S.env, ev.data.project.env || {});
    S.sim.setEnv(S.env);
    S.routed = ev.data.routed; S.drc = ev.data.drc; S.layout = ev.data.layout;
    S.pour = S.routed ? PCB.gndHatch(S.project, S.layout, S.routed) : null;
    // projetos gerados pela IA chegam numa ordem arbitrária: organiza e gira
    // os componentes para o melhor layout antes de exibir.
    if (S.project.parts.length >= 2 && S.project.parts.length <= 60) organizeProject(true);
    pcbSyncLaser();
    S.fab = null;
    S.selected = null;
    setTab('circuit');
    fitCircuit();
    renderInspector(true); renderEnvPanel(); updatePcbInfo(); updateProblems();
    S.running = true;
    updateHeaderStatus();
    persist();
    toast('Projeto da IA aplicado e executando.', 'ok');
  }

  function renderAIResult(parsed, ev, container) {
    if (!container) return;
    const ok = ev && ev.ok;
    const badge = ok ? '<span class="badge green">válido</span>' : '<span class="badge red">com problemas</span>';
    let html = '<div class="card"><h3>Resultado ' + badge + (parsed.name ? ' · ' + esc(parsed.name) : '') + '</h3>';
    if (parsed.explanation) html += '<p style="color:var(--muted);font-size:11.5px;line-height:1.6;margin:0 0 8px">' + esc(parsed.explanation) + '</p>';
    if (parsed.checks && parsed.checks.length) html += '<div style="font-size:11px;color:var(--muted)">Checks: ' + parsed.checks.map(esc).join(' · ') + '</div>';
    if (ev) {
      const p = ev.data.project;
      html += '<div style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap"><span class="badge">' + p.parts.length + ' componentes</span><span class="badge">' + p.nets.length + ' redes</span>' +
        (ev.data.routed ? '<span class="badge ' + (ev.data.routed.stats.failed ? 'red' : 'green') + '">' + ev.data.routed.stats.routed + '/' + ev.data.routed.stats.nets + ' rotas</span>' : '') +
        (ev.data.result ? '<span class="badge ' + (ev.data.result.converged ? 'green' : 'red') + '">solver ' + (ev.data.result.converged ? 'ok' : 'falhou') + '</span>' : '') + '</div>';
      html += '<pre style="margin:10px 0 0;max-height:240px;overflow:auto;background:#070e15;border:1px solid var(--line);border-radius:8px;padding:9px;font:10.5px var(--mono);white-space:pre-wrap;color:var(--muted)">' + esc(ev.report) + '</pre>';
      if (!ok) {
        html += '<div style="margin-top:8px"><button class="btn small warn" data-force="1">Aplicar mesmo assim</button></div>';
      }
    }
    html += '</div>';
    container.innerHTML = html;
    const force = container.querySelector('[data-force]');
    if (force && ev) force.addEventListener('click', function () { applyCandidate(parsed, ev); renderAIResult(parsed, ev, container); });
  }

  let aiProviderCurrent = 'openrouter';

  function aiKeysMap() {
    let m = {};
    try { m = JSON.parse(localStorage.getItem(AIKEYS) || '{}') || {}; } catch (e) { m = {}; }
    const user = global.Account && Account.current();
    if (user) {
      const accKeys = Account.keysFor(user.email);
      Object.keys(accKeys || {}).forEach(function (k) {
        if (accKeys[k]) m[k] = accKeys[k];
      });
    }
    return m;
  }
  function aiKeyFor(provider) {
    const m = aiKeysMap();
    if (m[provider]) return m[provider];
    if (provider === 'openrouter') return localStorage.getItem(KEYSTORE) || '';
    return '';
  }
  function aiSaveKey(provider, value) {
    const m = aiKeysMap();
    if (value) m[provider] = value; else delete m[provider];
    localStorage.setItem(AIKEYS, JSON.stringify(m));
    if (provider === 'openrouter') localStorage.setItem(KEYSTORE, value || '');
    const user = global.Account && Account.current();
    if (user) Account.keySet(provider, value || '', user.email);
  }
  function aiKeyScope() {
    const user = global.Account && Account.current();
    return user ? 'conta de ' + user.email : 'este navegador';
  }
  function aiFillModels(models) {
    const sel = $('#aiModel');
    sel.innerHTML = models.length
      ? models.map(function (m) { return '<option value="' + esc(m.id) + '">' + esc(m.name) + (m.context ? ' · ' + Math.round(m.context / 1000) + 'k' : '') + '</option>'; }).join('')
      : '<option value="">carregue os modelos →</option>';
  }
  function aiSyncProvider() {
    const p = AI.providerInfo(aiProviderCurrent);
    $('#aiKeyLabel').textContent = p.keyLabel + ' (' + p.keyHint + ')';
    $('#aiKey').placeholder = p.keyHint;
    $('#aiKey').value = aiKeyFor(p.id);
    const note = $('#aiKeyNote');
    if (note) note.textContent = 'A chave fica salva na ' + aiKeyScope() + ' e é restaurada ao entrar.';
    aiFillModels(p.models);
    S.aiModels = p.models;
  }

  async function loadModels() {
    const provider = aiProviderCurrent;
    const p = AI.providerInfo(provider);
    const key = $('#aiKey').value.trim();
    aiLog('Buscando modelos da ' + p.name + '...', 'step');
    try {
      const models = await AI.listModels(key, provider);
      S.aiModels = models;
      aiFillModels(models);
      if (!models.length) throw new Error('nenhum modelo listado');
      aiLog(models.length + ' modelos de ' + p.name + ' disponíveis.', 'ok');
      toast(models.length + ' modelos listados.', 'ok');
    } catch (e) {
      S.aiModels = p.models;
      aiFillModels(p.models);
      aiLog('Não foi possível listar: ' + e.message + '. Usando lista local de ' + p.name + '. Se estiver em file://, rode serve.bat.', 'err');
    }
  }

  async function generate() {
    const provider = aiProviderCurrent;
    const p = AI.providerInfo(provider);
    const key = $('#aiKey').value.trim();
    const model = $('#aiModel').value;
    const request = $('#aiRequest').value.trim();
    if (!key) { toast('Informe a chave da ' + p.name + '.', 'err'); return; }
    if (!model) { toast('Escolha um modelo da ' + p.name + ' (clique em listar).', 'err'); return; }
    if (!request) { toast('Descreva o circuito desejado.', 'err'); return; }
    $('#btnGenerate').disabled = true;
    $('#aiResult').innerHTML = '';
    try {
      const parsed = await AI.autoGenerate({
        provider: provider, key: key, model: model, request: request, maxTries: 3,
        onStatus: function (s) {
          if (s.phase === 'request') aiLog('Tentativa ' + s.attempt + '/' + s.maxTries + ' · ' + p.name + ' (' + model + '): enviando prompt (' + (AI.buildPrompt({ request: request }).length / 1024).toFixed(1) + ' KB)...', 'step');
          else if (s.phase === 'simulate') aiLog('Resposta recebida; validando circuito, firmware, solver e PCB...', 'step');
          else if (s.phase === 'retry') aiLog('Resposta incompleta: ' + s.error, 'err');
          else if (s.phase === 'autofix') aiLog('Simulação falhou — reenviando relatório de debug ao modelo...', 'step');
        },
        simulate: async function (parsed) {
          const ev = evaluateCandidate(parsed);
          if (ev.ok) { ev.data && null; }
          S.pendingAIEval = ev;
          return { ok: ev.ok, report: ev.report };
        }
      });
      if (!parsed) { aiLog('Sem resposta.', 'err'); return; }
      const ev = S.pendingAIEval;
      if (parsed.ok && ev && ev.ok) {
        applyCandidate(parsed, ev);
        aiLog('Projeto aplicado. ' + (parsed.usage ? 'Tokens: ' + (parsed.usage.total_tokens || '?') : ''), 'ok');
        renderAIResult(parsed, ev, $('#aiResult'));
        status('IA gerou um projeto válido e ele está rodando.', 'ok');
      } else {
        aiLog('A IA não convergiu para um projeto válido após ' + (parsed.history ? parsed.history.length + 1 : 1) + ' tentativa(s).', 'err');
        renderAIResult(parsed, ev, $('#aiResult'));
        if (ev && ev.data) aiLog('Você pode aplicar mesmo assim ou editar o resultado.', 'step');
      }
    } catch (e) {
      aiLog('Erro: ' + e.message, 'err');
      toast('IA: ' + e.message, 'err');
      if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) aiLog('Dica: abra por serve.bat (http://localhost:8000) para evitar bloqueio de CORS/rede do navegador.', 'step');
    } finally {
      $('#btnGenerate').disabled = false;
    }
  }

  function bindAI() {
    $('#btnAI').addEventListener('click', function () { $('#dlgAI').showModal(); });
    const selProv = $('#aiProvider');
    if (selProv) {
      aiProviderCurrent = AI.providerInfo(selProv.value).id;
      selProv.value = aiProviderCurrent;
      aiSyncProvider();
      selProv.addEventListener('change', function () {
        const prev = aiProviderCurrent;
        const oldKey = $('#aiKey').value.trim();
        if (prev && oldKey) aiSaveKey(prev, oldKey);
        aiProviderCurrent = AI.providerInfo(selProv.value).id;
        selProv.value = aiProviderCurrent;
        aiSyncProvider();
        aiLog('Provedor: ' + AI.providerInfo(aiProviderCurrent).name + '. Escolha um modelo ou clique em listar.', 'step');
      });
    }
    $$('[data-ai]').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('[data-ai]').forEach(function (x) { x.classList.toggle('on', x === b); });
        $('#' + (b.dataset.ai === 'auto' ? 'ai-auto' : 'ai-manual')).classList.add('on');
        $('#' + (b.dataset.ai === 'auto' ? 'ai-manual' : 'ai-auto')).classList.remove('on');
      });
    });
    $('#btnSaveKey').addEventListener('click', function () {
      const p = AI.providerInfo(aiProviderCurrent);
      aiSaveKey(p.id, $('#aiKey').value.trim());
      aiSyncProvider();
      toast('Chave da ' + p.name + ' salva na ' + aiKeyScope() + '.', 'ok');
    });
    $('#btnModels').addEventListener('click', function () { loadModels(); });
    $('#btnGenerate').addEventListener('click', function () { generate(); });
    $('#btnMakePrompt').addEventListener('click', function () {
      const req = $('#manualRequest').value.trim() || $('#aiRequest').value.trim();
      if (!req) { toast('Descreva o circuito desejado.', 'err'); return; }
      const prompt = AI.buildPrompt({ request: req, catalog: CATALOG, currentDsl: S.source, currentNodes: S.nodes });
      $('#promptOut').value = prompt;
      toast('Prompt gerado (' + (prompt.length / 1024).toFixed(1) + ' KB). Copie e cole na IA.', 'ok');
    });
    $('#btnCopyPrompt').addEventListener('click', function () {
      const txt = $('#promptOut').value;
      if (!txt) return;
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { toast('Prompt copiado.', 'ok'); }, function () { fallbackCopy(txt); });
      else fallbackCopy(txt);
    });
    $('#btnDownloadPrompt').addEventListener('click', function () {
      if ($('#promptOut').value) download('circuitolab_prompt.txt', $('#promptOut').value);
    });
    $('#btnValidateManual').addEventListener('click', function () { runManual(false); });
    $('#btnRunManual').addEventListener('click', function () { runManual(true); });
  }

  function fallbackCopy(txt) {
    const ta = document.createElement('textarea');
    ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Prompt copiado.', 'ok'); } catch (e) { toast('Não foi possível copiar; selecione e copie manualmente.', 'err'); }
    ta.remove();
  }

  function runManual(apply) {
    const raw = $('#manualIn').value.trim();
    if (!raw) { toast('Cole a resposta da IA.', 'err'); return; }
    const parsed = AI.parseResponse(raw);
    if (!parsed.dsl) {
      $('#manualResult').innerHTML = '<div class="card"><span class="badge red">sem DSL</span><p style="color:var(--muted);font-size:11.5px">Não encontrei um circuito na resposta. Formatos aceitos: JSON com "dsl" e "nodes", ou blocos &lt;dsl&gt; / &lt;code ref="U1"&gt;.</p></div>';
      return;
    }
    const ev = evaluateCandidate(parsed);
    renderAIResult(parsed, ev, $('#manualResult'));
    if (apply && ev.data && ev.data.project.parts.length) {
      applyCandidate(parsed, ev);
      status(ev.ok ? 'Resposta manual aplicada e executando.' : 'Resposta manual aplicada com avisos — veja "Problemas".', ev.ok ? 'ok' : 'err');
      if (!ev.ok) toast('Aplicado com problemas. Verifique o diagnóstico.', 'err');
    }
  }

  /* ------------------------------------------------------------------ */
  /* modo simplificado: apaga tudo e deixa um robô já programado         */
  /* ------------------------------------------------------------------ */
  // O modo simplificado não tem esquema nem placa: ele recomeça do zero com
  // um único robô ESP32 e o código real de Wi-Fi + página de controle que o
  // HW.program gera a partir das ligações do circuito interno.
  function simplifiedStart() {
    const R = global.ROBOT;
    if (!R || typeof R.starterCircuit !== 'function') return false;
    const src = R.starterCircuit({ simplified: true });
    let nodes = {};
    try {
      const proj = DSL.parse(src);
      const hw = global.HW.fromProject(proj, { chassis: '2wd' });
      if (hw && hw.mcu) nodes[hw.mcu.ref] = global.HW.program(hw);
    } catch (e) { nodes = {}; }
    // "inicia apagando tudo": sem placa roteada, sem edições manuais e sem
    // robôs antigos; o circuito interno novo é a única base a partir daqui.
    if (typeof R.restore === 'function') {
      try { R.restore({ arena: 'line', robots: [] }); } catch (e) { /* ignore */ }
    }
    applySource(src, { restart: true, keepView: true, nodes: nodes, probes: [] });
    let robot = null;
    try {
      const made = R.createFromCircuit({ current: true }, {
        ref: 'R1', name: 'Robô Wi-Fi', color: '#22d3ee', chassis: '2wd',
        controlMode: 'wifi', preferGenerated: true
      });
      if (made && made.ok) robot = made.robot;
    } catch (e) { robot = null; }
    if (robot && typeof R.selectRef === 'function') R.selectRef(robot.ref);
    setTab('robot');
    if (robot && typeof R.compileSelected === 'function') R.compileSelected();
    persist();
    return !!robot;
  }

  /* ------------------------------------------------------------------ */
  /* salvar / abrir / novo                                               */
  /* ------------------------------------------------------------------ */
  function exportProject(name) {
    const data = {
      app: 'CircuitoLab', version: 3, name: name || S.project.name,
      source: S.source, nodes: S.nodes, env: S.env, probes: S.probes,
      pcb: S.routed ? { mode: S.pcbMode, routed: S.routed, manual: !!S.pcbManual } : null,
      robots: global.ROBOT ? global.ROBOT.snapshot() : null,
      stats: { parts: S.project.parts.length, nets: S.project.nets.length },
      savedAt: new Date().toISOString()
    };
    return data;
  }

  function importProject(j) {
    if (!j || !j.source) throw new Error('arquivo sem campo source');
    S.nodes = j.nodes || {};
    S.env = j.env || {};
    S.probes = j.probes || [];
    applySource(j.source, { restart: true, nodes: S.nodes, probes: S.probes });
    S.env = Object.assign({ usb: true }, j.env || {}, S.project.env || {});
    S.sim.setEnv(S.env);
    if (j.pcb && j.pcb.routed) {
      S.pcbMode = j.pcb.mode || S.pcbMode;
      S.routed = j.pcb.routed;
      S.drc = PCB.drc(S.project, S.layout, S.routed);
      try { S.pour = pcbHasPour() ? PCB.gndHatch(S.project, S.layout, S.routed, pcbPourOpts()) : null; } catch (e) { S.pour = null; }
      S.pcbManual = !!j.pcb.manual;
      updatePcbInfo();
      if (S.tab === 'pcb') renderPcb();
    }
    if (global.ROBOT && j.robots) {
      try {
        global.ROBOT.restore(j.robots);
        if (S.tab === 'robot') global.ROBOT.enter();
      } catch (e) {}
    }
    renderEnvPanel(); solve(); renderInspector(true);
    persist();
  }

  function saveProject() {
    const data = exportProject();
    download(slug(S.project.name) + '.circuitolab.json', JSON.stringify(data, null, 2), 'application/json');
    toast('Projeto salvo em JSON (circuito, código, PCB e robôs).', 'ok');
  }

  function openProjectFile(file) {
    const fr = new FileReader();
    fr.onload = function () {
      try {
        const j = JSON.parse(String(fr.result));
        importProject(j);
        toast('Projeto "' + S.project.name + '" carregado.', 'ok');
      } catch (e) { toast('Falha ao abrir: ' + e.message, 'err'); }
    };
    fr.readAsText(file);
  }

  function newProject() {
    const template = [
      'project "Novo projeto" 100x70',
      'rules clearance=0.2 trace=0.3 via=0.6 edge=1',
      'place J1 USB_C_16P at 12,52',
      'place U1 ESP32_DEVKIT_V1 at 32,32',
      'net 5V J1.VBUS U1.VIN',
      'net 3V3 U1.3V3',
      'net GND J1.GND U1.GND'
    ].join('\n');
    S.nodes = {};
    S.probes = [];
    S.scope = [];
    S.serialLines = [];
    applySource(template, { restart: true });
    S.selected = null; S.running = false;
    setTab('circuit'); fitCircuit(); renderInspector(true); updateHeaderStatus();
    toast('Projeto novo criado. Adicione componentes e conecte com o modo fio.', 'ok');
  }

  /* ------------------------------------------------------------------ */
  /* loops, resize e teclado                                             */
  /* ------------------------------------------------------------------ */
  function frame(t) {
    const dt = S.lastFrame ? Math.min(80, t - S.lastFrame) : 16;
    S.lastFrame = t;
    S.fps = S.fps * 0.9 + (1000 / Math.max(1, dt)) * 0.1;
    if (S.running) {
      tick(dt);
      if (S.tab === 'circuit') renderCircuit();
      if (S.tab === 'pcb') renderPcb();
      if (t - S.lastPanelRender > 220) {
        S.lastPanelRender = t;
        updateHeaderStatus();
        if (S.tab === 'data') { renderData(); drawScope(); }
        if (S.tab === 'firmware') renderSerial();
        if (S.tab === 'network') refreshNetwork();
        renderInspector(false);
      }
    } else if (S.tab === 'circuit' && (t - S.lastPanelRender > 70)) {
      S.lastPanelRender = t;
      renderCircuit();
    }
    if (S.tab === 'data' && t - S.lastPanelRender > 150) drawScope();
    if (S.scopeOpen) drawScopeDock(false);
    $('#fps').textContent = Math.round(S.fps) + ' fps';
    requestAnimationFrame(frame);
  }

  function updateServoAngle() {
    S.servoAngle = undefined;
    S.runtimes.forEach(function (rt) {
      const keys = Object.keys(rt.servos || {});
      if (keys.length) S.servoAngle = rt.servos[keys[0]];
    });
  }

  function keyboard(ev) {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag) || document.querySelector('dialog[open]')) {
      if (ev.key === 'Escape') { const d = document.querySelector('dialog[open]'); if (d) d.close(); }
      return;
    }
    // atalhos da PCB têm prioridade quando a aba está ativa
    if (S.tab === 'pcb') {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        if (S.pcbUndo.length) pcbUndoEdit();
        else toast('Nada para desfazer nas trilhas.', 'err');
        return;
      }
      if (ev.key === 'Enter') {
        if (S.pcbDraft) { ev.preventDefault(); pcbFinishDraft(); return; }
      }
      if (ev.key === 'Escape' && S.pcbDraft) { ev.preventDefault(); pcbCancelDraft(); return; }
      if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && pcbToolShortcut(ev.key)) { ev.preventDefault(); return; }
      if (ev.key === 'r' || ev.key === 'R') { ev.preventDefault(); pcbRotateSelected(); return; }
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); pcbRemoveSelected(); return; }
      if (ev.key === 'a' || ev.key === 'A') { ev.preventDefault(); doRoute(false); return; }
      if (ev.key === 'd' || ev.key === 'D') { ev.preventDefault(); $('#btnDrc').click(); return; }
      if (ev.key === 'Escape') {
        if (S.pcbSel) { S.pcbSel = null; renderPcb(); updatePcbInfo(); }
        else if (S.pcbTool !== 'sel') pcbSetTool('sel');
        return;
      }
      const step = ev.shiftKey ? 0.1 : 1;
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); pcbNudge(-step, 0); return; }
      if (ev.key === 'ArrowRight') { ev.preventDefault(); pcbNudge(step, 0); return; }
      if (ev.key === 'ArrowUp') { ev.preventDefault(); pcbNudge(0, -step); return; }
      if (ev.key === 'ArrowDown') { ev.preventDefault(); pcbNudge(0, step); return; }
    }
    if ((ev.key === 'r' || ev.key === 'R') && ev.shiftKey) { ev.preventDefault(); cyclePlaceRot(90); return; }
    if (ev.key === 'r' || ev.key === 'R') { if (S.selected) rotateSelected((partById(S.selected).rot + 90) % 360); }
    else if (ev.key === 'o' || ev.key === 'O') { ev.preventDefault(); organizeProject(false); return; }
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { if (S.selected) removeSelected(); }
    else if (ev.key === 'Escape') { if (S.pendingPin) { S.pendingPin = null; renderCircuit(); } else if (S.termTool) { setTermTool(null); } else if (S.wiring) setWiring(false); else setRunning(false); }
    else if (ev.key === ' ') { ev.preventDefault(); setRunning(!S.running); }
    else if (ev.key === 'f' || ev.key === 'F') { if (S.tab === 'pcb') fitPcb(); else { fitCircuit(); renderCircuit(); } }
    else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); saveProject(); }
  }

  function setWiring(on) {
    S.wiring = !!on;
    S.pendingPin = null;
    if (S.wiring) clearTermTool();
    $('#btnWire').classList.toggle('on', S.wiring);
    $('#wireHint').style.display = S.wiring ? 'block' : 'none';
    if (S.wiring) status('Modo fio: clique em dois pinos para criar ou juntar redes.', 'ok');
    renderCircuit();
  }

  /* ------------------------------------------------------------------ */
  /* inicialização                                                       */
  /* ------------------------------------------------------------------ */
  function bindChrome() {
    $$('.tabbtn').forEach(function (b) { b.addEventListener('click', function () { setTab(b.dataset.tab); }); });
    $$('.sidebtn').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('.sidebtn').forEach(function (x) { x.classList.toggle('on', x === b); });
        $$('.side-panel').forEach(function (p) { p.classList.toggle('on', p.id === 'side-' + b.dataset.side); });
      });
    });
    $('#paletteSearch').addEventListener('input', function () { filterPalette(this.value); });
    $('#btnRun').addEventListener('click', function () { setRunning(!S.running); });
    $('#btnStop').addEventListener('click', function () { setRunning(false); });
    $('#speedSel').addEventListener('change', function () { S.speed = parseFloat(this.value) || 1; });
    $('#btnSave').addEventListener('click', saveProject);
    $('#btnOpen').addEventListener('click', function () { $('#fileOpen').click(); });
    $('#fileOpen').addEventListener('change', function () { if (this.files[0]) openProjectFile(this.files[0]); this.value = ''; });
    $('#btnNew').addEventListener('click', newProject);
    if ($('#btnCloud')) $('#btnCloud').addEventListener('click', function () {
      if (global.Cloud) global.Cloud.openPanel();
    });
    /* menu ⋯ da barra superior: reaproveita os mesmos botões (save/open/cloud/full)
       quando a tela fica estreita e eles saem da barra. */
    const topMore = $('#topMore');
    if (topMore) {
      topMore.querySelectorAll('[data-proxy]').forEach(function (b) {
        b.addEventListener('click', function (ev) {
          ev.preventDefault();
          topMore.open = false;
          const target = $('#' + b.dataset.proxy);
          if (target && !target.disabled) target.click();
        });
      });
      document.addEventListener('click', function (ev) {
        if (topMore.open && !topMore.contains(ev.target)) topMore.open = false;
      });
      topMore.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape' && topMore.open) { topMore.open = false; ev.stopPropagation(); }
      });
    }
    $('#projName').addEventListener('change', function () {
      const name = this.value.trim() || 'Projeto';
      S.source = S.source.replace(/^(\s*project\s+)("[^"]*"|'[^']*'|\S+)/m, '$1"' + name.replace(/"/g, '') + '"');
      if (!/^\s*project/m.test(S.source)) S.source = 'project "' + name + '" ' + S.project.w + 'x' + S.project.h + '\n' + S.source;
      applySource(S.source, { keepRuntimes: true, keepView: true, probes: S.probes });
    });
    $('#cvZoomIn').addEventListener('click', function () { S.cvView.scale = clamp(S.cvView.scale * 1.25, 0.5, 60); renderCircuit(); });
    $('#cvZoomOut').addEventListener('click', function () { S.cvView.scale = clamp(S.cvView.scale / 1.25, 0.5, 60); renderCircuit(); });
    $('#cvFit').addEventListener('click', function () { fitCircuit(); renderCircuit(); });
    $('#btnResetView').addEventListener('click', function () { fitCircuit(); renderCircuit(); });
    $('#btnGrid').addEventListener('click', function () { S.showGrid = !S.showGrid; this.classList.toggle('on', S.showGrid); renderCircuit(); });
    $('#btnLabels').addEventListener('click', function () { S.showLabels = !S.showLabels; this.classList.toggle('on', S.showLabels); renderCircuit(); });
    $('#btnWire').addEventListener('click', function () { setWiring(!S.wiring); });
    if ($('#btnGndTool')) $('#btnGndTool').addEventListener('click', function () { setTermTool('gnd_term'); });
    if ($('#btnLabelTool')) $('#btnLabelTool').addEventListener('click', function () { setTermTool('net_term'); });
    $('#btnRotate').addEventListener('click', function () { if (S.selected) rotateSelected((partById(S.selected).rot + 90) % 360); });
    $('#btnDelete').addEventListener('click', function () { if (S.selected) removeSelected(); });
    const panBtn = $('#btnPan');
    if (panBtn) panBtn.addEventListener('click', function () {
      S.panTool = !S.panTool;
      panBtn.classList.toggle('on', S.panTool);
      const cv = $('#circuitCanvas');
      if (cv) cv.style.cursor = S.panTool ? 'grab' : 'default';
      status(S.panTool ? 'Mover câmera: arraste o esquema com o botão esquerdo (ou botão do meio).' : 'Ferramenta de mover câmera desligada.', 'ok');
    });
    const placeRotBtn = $('#btnPlaceRot');
    if (placeRotBtn) placeRotBtn.addEventListener('click', function () { cyclePlaceRot(90); });
    const orgBtn = $('#btnOrganize');
    if (orgBtn) orgBtn.addEventListener('click', function () { organizeProject(false); });
    const pcbPanBtn = $('#pcbPan');
    if (pcbPanBtn) pcbPanBtn.addEventListener('click', function () {
      S.pcbPanTool = !S.pcbPanTool;
      pcbPanBtn.classList.toggle('on', S.pcbPanTool);
      const pcv = $('#pcbCanvas');
      if (pcv) pcv.style.cursor = S.pcbPanTool ? 'grab' : 'default';
      status(S.pcbPanTool ? 'Mover câmera da PCB: arraste com o botão esquerdo (ou botão do meio).' : 'Ferramenta de mover câmera da PCB desligada.', 'ok');
    });
    $('#btnSolve').addEventListener('click', function () { solve(); renderCircuit(); drawScopeDock(true); if (S.tab === 'data') renderData(); });
    const faultDock = $('#faultDock');
    if (faultDock) faultDock.addEventListener('click', function (ev) {
      const fixBtn = ev.target.closest && ev.target.closest('[data-fault-fix]');
      if (fixBtn) {
        const f = S.faults[Number(fixBtn.getAttribute('data-fault-fix'))];
        if (f) applyFaultFix(f);
        return;
      }
      if (ev.target.closest && ev.target.closest('[data-fault-all]')) { fixAllFaults(); return; }
      const rearm = ev.target.closest && ev.target.closest('[data-fault-rearm]');
      if (rearm) rearmFuse(rearm.getAttribute('data-fault-rearm'));
    });
    const themeBtn = $('#btnTheme');
    if (themeBtn) themeBtn.addEventListener('click', function () { setTheme(S.theme === 'dark' ? 'light' : 'dark'); });
    bindScopeDock();
    bindWebDock();
    $('#btnClearSerial').addEventListener('click', function () { S.serialLines = []; S.serialDirty = true; renderSerial(); });
    document.addEventListener('keydown', keyboard);
    window.addEventListener('resize', function () {
      fitCircuitIfNeeded(); fitPcbIfNeeded();
      renderCircuit(); if (S.tab === 'pcb') renderPcb();
      drawScope();
      drawScopeDock(true);
    });
  }

  function init() {
    let startTheme = 'light';
    try { startTheme = localStorage.getItem('circuitolab.theme') || 'light'; } catch (e) {}
    setTheme(startTheme, true);
    renderPalette();
    bindChrome();
    bindCatalog();
    bindPaletteResize();
    bindCircuitEvents();
    bindFirmware();
    bindLibraries();
    bindPcb();
    bindFab();
    bindNetwork();
    bindWeb();
    bindExamples();
    bindAI();
    S.webHist = []; S.webIdx = -1;
    const saved = restore();
    if (saved) {
      S.nodes = saved.nodes || {};
      S.env = saved.env || {};
      S.probes = saved.probes || [];
      applySource(saved.source, { restart: true, nodes: S.nodes, probes: S.probes });
      S.env = Object.assign({ usb: true }, saved.env || {}, S.project.env || {});
      S.sim.setEnv(S.env);
      if (global.ROBOT && saved.robots) {
        try { global.ROBOT.restore(saved.robots); } catch (e) {}
      }
    } else {
      loadExample('blink');
      S.running = false;
    }
    if (global.Cloud) {
      global.Cloud.onSaveRequest = function (name) {
        try {
          const data = exportProject(name);
          toast('Projeto "' + data.name + '" salvo na nuvem com circuito, código, PCB e robôs.', 'ok');
          return data;
        } catch (e) { toast('Falha ao salvar: ' + e.message, 'err'); return null; }
      };
      global.Cloud.onLoad = function (rec) {
        try {
          importProject(rec);
          toast('Projeto "' + S.project.name + '" aberto da nuvem.', 'ok');
        } catch (e) { toast('Falha ao abrir: ' + e.message, 'err'); }
      };
    }
    renderEnvPanel();
    renderInspector(true);
    updateHeaderStatus();
    solve();
    setTab('circuit');
    requestAnimationFrame(function (t) { S.lastFrame = t; requestAnimationFrame(frame); });
    setInterval(function () { updateServoAngle(); }, 300);
    setInterval(function () {
      if (S.tab === 'network') refreshNetwork();
      else if (S.tab === 'web' && !S.webLoaded) renderWeb();
      else if (S.webDock && !S.webLoaded) renderWeb();
    }, 1200);
    updateAccelTag();
    status('CircuitoLab pronto. Clique Executar, carregue um exemplo ou use a IA.', 'ok');
  }

  // API de depuração / automação (console do navegador e testes).
  global.CircuitoLab = {
    state: S,
    setTheme: setTheme,
    openScope: openScopeDock,
    addScopeChannel: addScopeChannel,
    webDock: setWebDock,
    tick: tick,
    loadExample: loadExample,
    setTab: setTab,
    applySource: applySource,
    addPart: addPart,
    setPlaceRot: cyclePlaceRot,
    organize: organizeProject,
    setPan: function (on) { S.panTool = !!on; const b = $('#btnPan'); if (b) b.classList.toggle('on', S.panTool); },
    solve: solve,
    route: doRoute,
    openBrowser: openBrowser,
    openWeb: loadWebPage,
    openCatalog: openCatalog,
    renderCatalog: renderCatalog,
    prepareWeb: prepareWebDocument,
    refreshNetwork: refreshNetwork,
    evaluateCandidate: evaluateCandidate,
    applyCandidate: applyCandidate,
    recompile: recompileRuntime,
    webClick: webClick,
    webSet: webSet,
    webText: webText,
    persist: persist,
    exportProject: exportProject,
    importProject: importProject,
    simplifiedStart: simplifiedStart,
    accel: function () { return { wasm: window.ACCEL && window.ACCEL.info, gpu: window.GPU_SCOPE && window.GPU_SCOPE.state }; },
    buildPrompt: function (request) { return AI.buildPrompt({ request: request, catalog: CATALOG, currentDsl: S.source, currentNodes: S.nodes }); },
    runManual: runManual
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : globalThis);
