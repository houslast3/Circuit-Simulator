/* CircuitoLab — vitrine inicial, login obrigatório, galeria, vídeos simulados,
   temas claro/escuro e painel administrativo dentro da própria página. */
(function (global) {
  'use strict';

  const $ = function (s, r) { return (r || document).querySelector(s); };
  const $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  const esc = function (s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  const MODE_KEY = 'circuitolab.mode';
  const SKIN_KEY = 'circuitolab.ui.skin';

  const MODES = {
    learn: {
      icon: '<path d="M3 6 12 3l9 3-9 3-9-3Z"/><path d="M6 9v5c0 1.7 2.7 3 6 3s6-1.3 6-3V9"/><path d="M21 6v6"/>',
      title: 'Não sei mexer — venha aprender',
      tag: 'Tutorial guiado',
      desc: 'Passo a passo iluminando cada botão: circuito, PCB, firmware, robô, web e rede. Comece por aqui.'
    },
    simplified: {
      icon: '<rect x="5" y="7" width="14" height="11" rx="3"/><path d="M12 3v4M8 12h.01M16 12h.01M9 18v3M15 18v3"/>',
      title: 'Modo simplificado — só robô',
      tag: 'Sem placa, pronto para programar',
      desc: 'Abre direto no robô, com código Wi-Fi e página de controle já escritos. Um robô, uma tela: programe e dirija, sem esquema nem PCB.'
    },
    robot: {
      icon: '<rect x="5" y="7" width="14" height="11" rx="3"/><path d="M12 3v4M8 12h.01M16 12h.01M9 18v3M15 18v3"/>',
      title: 'Robô completo',
      tag: 'Avançado e real',
      desc: 'Chassi 3D, motores, driver, bateria, MCU Wi-Fi e sensores. Programe pino a pino e dirija pelo navegador.'
    },
    circuit: {
      icon: '<path d="M3 12h4l2-5 4 10 2-5h6"/><circle cx="7" cy="12" r="1"/><circle cx="17" cy="12" r="1"/>',
      title: 'Circuito & PCB',
      tag: 'Bancada',
      desc: 'Só o esquema elétrico, a placa roteada, o firmware e a fabricação. Ideal para projetar e testar.'
    }
  };

  const FEATURES = [
    { t: 'Circuito e corrente reais', d: 'Solver MNA com tensão, corrente e potência em cada componente, osciloscópio de 4 canais e fontes CA/CC.', i: '<path d="M3 12h4l2-5 4 10 2-5h6"/><circle cx="7" cy="12" r="1"/><circle cx="17" cy="12" r="1"/>' },
    { t: 'PCB pronta para fabricar', d: 'Autorouter A*, DRC, trilhas editáveis, Gerber, impressão 1:1, ácido, dois lados e gravação a laser.', i: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 8h3v3H8zM14 13h2v2h-2zM11 8h5M8 14v3"/>' },
    { t: 'Firmware que roda', d: 'Arduino, ESP32, PIC e mais: compilação real, delay cooperativo, interrupções, serial e bibliotecas.', i: '<path d="M8 5 3 12l5 7M16 5l5 7-5 7"/>' },
    { t: 'Robô 3D com placa real', d: 'Chassi, rodas, driver TB6612/L298, servo, motor de passo, sensores e LEDs definidos pela placa montada.', i: '<rect x="5" y="7" width="14" height="11" rx="3"/><path d="M12 3v4M8 12h.01M16 12h.01M9 18v3M15 18v3"/>' },
    { t: 'Página web do ESP32', d: 'O firmware abre Wi-Fi e servidor de verdade. A página embutida aparece no navegador e obedece ao segurar.', i: '<path d="M7 18a4 4 0 0 1-.5-7.8A5.5 5.5 0 0 1 17.3 9a4.5 4.5 0 0 1 .2 9H7Z"/>' },
    { t: 'Rede, MQTT e WebSocket', d: 'SoftAP, estação, broker MQTT, WebSocket e rádio LoRa simulados com pacotes reais e sem redes fantasma.', i: '<path d="M5 12a7 7 0 0 1 14 0M2 12a10 10 0 0 1 20 0"/><circle cx="12" cy="17" r="2"/>' },
    { t: 'IA que monta o circuito', d: 'Descreva o que precisa e receba esquema, código e ligações. Cada conta guarda suas chaves de API.', i: '<circle cx="12" cy="12" r="3.4"/><path d="M12 3v3M12 18v3M4.2 7.5l2.6 1.5M17.2 15l2.6 1.5M19.8 7.5l-2.6 1.5M6.8 15l-2.6 1.5"/>' },
    { t: 'Nuvem na sua conta', d: 'Login com PHP + SQLite, projetos completos salvos no servidor e abertos em qualquer navegador.', i: '<path d="M6 18V8l6-4 6 4v10"/><path d="M9 18v-5h6v5"/>' }
  ];

  const GALLERY = [
    { img: 'img/circuito.png', t: 'Esquema e osciloscópio', d: 'Fios ortogonais, pinos reais e formas de onda de tensão e corrente.' },
    { img: 'img/pcb.png', t: 'PCB roteada', d: 'Autorouter, DRC e fabricação caseira a partir do esquema.' },
    { img: 'img/robo.png', t: 'Robô com Wi-Fi', d: 'Placa ESP32, sensores e página de controle dentro do simulador.' },
    { img: 'img/firmware.png', t: 'Firmware de verdade', d: 'Código compilado e executado com serial e bibliotecas.' },
    { img: 'img/webview.png', t: 'Página web do robô', d: 'Medidores, modos de sensor e botões que seguram para andar.' },
    { img: 'img/placa-leds.png', t: 'Placa 3D detalhada', d: 'LEDs, módulos e eixos posicionados conforme o circuito.' }
  ];

  /* ------------------------------------------------------------------ */
  /* tema claro/escuro                                                   */
  /* ------------------------------------------------------------------ */
  function savedSkin() {
    try { return localStorage.getItem(SKIN_KEY) === 'light' ? 'light' : 'dark'; } catch (e) { return 'dark'; }
  }

  function applySkin(name, quiet) {
    const light = name === 'light';
    document.body.classList.toggle('ui-light', light);
    try { localStorage.setItem(SKIN_KEY, light ? 'light' : 'dark'); } catch (e) { /* ignore */ }
    $$('.skin-toggle').forEach(function (b) {
      b.classList.toggle('on', light);
      b.innerHTML = light
        ? '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/></svg><span>tema escuro</span>'
        : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></svg><span>tema claro</span>';
    });
    // o editor de circuitos usa a própria classe (theme-dark): mantenha os dois iguais
    if (!quiet && global.CircuitoLab && CircuitoLab.setTheme) {
      try { CircuitoLab.setTheme(light ? 'light' : 'dark', true); } catch (e) { /* ignore */ }
    }
  }

  function toggleSkin() { applySkin(savedSkin() === 'light' ? 'dark' : 'light'); }

  /* ------------------------------------------------------------------ */
  /* demonstrações com cursor e voz                                      */
  /* ------------------------------------------------------------------ */
  function sceneCircuito() {
    return '<div class="demo-stage" data-scene="circuito">' +
      '<div class="demo-toolbar"><span class="demo-chip">Circuito</span><span class="demo-chip dim" id="dState">parado</span>' +
      '<span class="demo-btn" id="dRun">▶ Executar</span></div>' +
      '<div class="demo-main">' +
      '<div class="demo-palette" id="dPal"><div class="demo-part" id="dPartLed">LED</div><div class="demo-part" id="dPartR">R 220Ω</div><div class="demo-part dim">ESP32</div></div>' +
      '<div class="demo-canvas" id="dCanvas">' +
      '<svg class="demo-wires" viewBox="0 0 420 200"><path id="dWire1" d="M62 100 H150"/><path id="dWire2" d="M270 100 H356"/></svg>' +
      '<div class="demo-node bat">5V</div><div class="demo-res" id="dRes">220</div>' +
      '<div class="demo-led" id="dLed"><i></i></div><div class="demo-node esp">ESP32</div>' +
      '</div></div></div>';
  }

  function scenePcb() {
    return '<div class="demo-stage" data-scene="pcb">' +
      '<div class="demo-toolbar"><span class="demo-chip">PCB</span><span class="demo-chip dim">2 camadas</span>' +
      '<span class="demo-btn" id="pRoute">Autorrotear</span><span class="demo-btn" id="pDrc">DRC</span><span class="demo-btn" id="pGerber">Gerber</span></div>' +
      '<div class="demo-board">' +
      '<svg class="pcb-tracks" viewBox="0 0 440 220">' +
      '<path id="pT1" d="M80 70 H180 V110 H280"/><path id="pT2" d="M120 140 H190 V80 H300"/>' +
      '<path id="pT3" d="M300 80 H350 V160 H230"/><path id="pT4" d="M180 110 V170 H260"/></svg>' +
      '<div class="pcb-chip c1">U1<span>ESP32</span></div><div class="pcb-chip c2">U2<span>TB6612</span></div>' +
      '<div class="pcb-chip c3">J1<span>5V</span></div><div class="pcb-chip c4">D1<span>LED</span></div>' +
      '<div class="pcb-badge" id="pBadge">pronto para rotear</div>' +
      '</div></div>';
  }

  function sceneRobo() {
    return '<div class="demo-stage" data-scene="robo">' +
      '<div class="demo-toolbar"><span class="demo-chip">Robô</span><span class="demo-chip dim">Wi-Fi 192.168.4.1</span>' +
      '<span class="demo-btn" id="rWebBtn">abrir página</span></div>' +
      '<div class="demo-arena">' +
      '<div class="demo-robot" id="rBot"><i class="eye l"></i><i class="eye r"></i><b class="wheel wl"></b><b class="wheel wr"></b></div>' +
      '<div class="demo-pad"><button id="rUp">▲</button><div><button id="rLeft">◀</button><button id="rDown">▼</button><button id="rRight">▶</button></div></div>' +
      '<div class="demo-gauges"><div class="g"><span>distância</span><i id="rDist"></i></div><div class="g"><span>velocidade</span><i id="rSpeed"></i></div></div>' +
      '<div class="demo-phone" id="rPhone"><div class="phone-screen"><b>controle</b><button id="rJoy">▲</button><small>segure para andar</small></div></div>' +
      '</div></div>';
  }

  const DEMOS = [
    {
      id: 'circuito', title: 'Montar um circuito e simular', tag: 'circuito', scene: sceneCircuito,
      desc: 'Paleta, ligações e Executar: veja o LED acender e a corrente passar.',
      steps: [
        { text: 'Comece na paleta: procure o LED e clique para colocar na bancada.', cursor: '#dPartLed', click: true, acts: [['#dPartLed', 'pick']], hold: 4800 },
        { text: 'O LED aparece no primeiro espaço livre. Arraste para ajustar a posição.', cursor: '#dLed', acts: [['#dLed', 'placed']], hold: 4800 },
        { text: 'Agora o resistor de 220 ohms, que limita a corrente do LED.', cursor: '#dPartR', click: true, acts: [['#dRes', 'placed'], ['#dPartR', 'pick']], hold: 5000 },
        { text: 'Clique num pino e depois no outro para ligar os fios. VCC e GND vão para a fonte.', cursor: '#dWire1', click: true, acts: [['#dWire1', 'wire'], ['#dWire2', 'wire']], hold: 5200 },
        { text: 'Clique em Executar. O solver calcula a corrente e o LED acende de verdade.', cursor: '#dRun', click: true, acts: [['.demo-stage', 'running'], ['#dState', 'rodando']], texts: [['#dState', 'rodando']], hold: 5200 },
        { text: 'Pronto: dá para abrir o osciloscópio e ver a forma de onda da fonte.', cursor: '#dCanvas', hold: 4600 }
      ]
    },
    {
      id: 'pcb', title: 'Rotear a PCB e gerar Gerber', tag: 'pcb', scene: scenePcb,
      desc: 'A placa nasce do esquema, o autorouter desvia e o DRC confere.',
      steps: [
        { text: 'Esta é a mesma placa do esquema, com os componentes nas posições reais.', cursor: '.demo-board', hold: 4800 },
        { text: 'Clique em Autorrotear: o roteador procura o caminho com menos vias.', cursor: '#pRoute', click: true, acts: [['#pT1', 'wire'], ['#pT2', 'wire'], ['#pT3', 'wire'], ['#pT4', 'wire'], ['#pBadge', 'ok']], texts: [['#pBadge', '100% roteado']], hold: 6000 },
        { text: 'O DRC confere largura, espaçamento e furos. Zero erros em verde.', cursor: '#pDrc', click: true, acts: [['#pBadge', 'drc']], texts: [['#pBadge', 'DRC 0 erros']], hold: 5000 },
        { text: 'Por fim, gerar Gerber e imprimir em escala 1:1 para fabricar em casa.', cursor: '#pGerber', click: true, acts: [['#pGerber', 'pressed']], hold: 5000 }
      ]
    },
    {
      id: 'robo', title: 'Dirigir o robô pela página web', tag: 'robô', scene: sceneRobo,
      desc: 'Segure o botão para andar, solte para parar, com medidores reais.',
      steps: [
        { text: 'O robô usa a placa ESP32 montada no projeto. Repare nos sensores e nas rodas.', cursor: '#rBot', hold: 5000 },
        { text: 'Segure a seta para frente. Enquanto segura, os motores recebem PWM.', cursor: '#rUp', click: true, acts: [['.demo-stage', 'driving'], ['#rSpeed', 'on'], ['#rDist', 'on']], hold: 5200 },
        { text: 'Solte: o robô para na hora, sem continuar andando sozinho.', cursor: '#rUp', acts: [['.demo-stage', 'stopped']], hold: 4600 },
        { text: 'A página web do ESP32 mostra distância, cor e luz — e o mesmo botão de segurar.', cursor: '#rWebBtn', click: true, acts: [['.demo-stage', 'web-on']], hold: 5200 },
        { text: 'Tudo isso roda no mesmo firmware compilado do projeto. Sem atalhos.', cursor: '#rPhone', hold: 4800 }
      ]
    }
  ];

  function thumbHtml(d) {
    return '<button class="start-demo" data-demo="' + d.id + '" type="button">' +
      '<span class="start-demo-thumb demo-thumb-' + d.id + '">' +
      '<span class="dtt-bar"></span><span class="dtt-body"></span><span class="dtt-cursor"></span>' +
      '<span class="dtt-play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>' +
      '</span>' +
      '<span class="start-demo-tag">' + esc(d.tag) + '</span>' +
      '<b>' + esc(d.title) + '</b><span class="start-demo-desc">' + esc(d.desc) + '</span>' +
      '<span class="start-demo-go">assistir agora →</span></button>';
  }

  let demo = null;

  function ensureDemoPlayer() {
    if (demo && demo.el && demo.el.parentNode) return demo;
    const el = document.createElement('div');
    el.className = 'demo-modal';
    el.id = 'demoPlayer';
    el.hidden = true;
    el.innerHTML = '<div class="demo-modal-card">' +
      '<div class="demo-modal-head"><b id="demoTitle"></b><button class="rw-x" id="demoClose" title="Fechar">×</button></div>' +
      '<div id="demoStageWrap"></div>' +
      '<div class="demo-caption" id="demoCaption"></div>' +
      '<div class="demo-controls">' +
      '<button class="btn small primary" id="demoPlay">pausar</button>' +
      '<button class="btn small ghost" id="demoPrev">anterior</button>' +
      '<button class="btn small ghost" id="demoNext">próximo →</button>' +
      '<span class="demo-count" id="demoCount"></span><span style="flex:1"></span>' +
      '<button class="btn small ghost" id="demoVoice">voz: ligada</button></div>' +
      '</div>';
    document.body.appendChild(el);
    demo = { el: el, index: 0, step: 0, playing: false, timer: null, voice: true };
    $('#demoClose').addEventListener('click', closeDemo);
    el.addEventListener('pointerdown', function (ev) { if (ev.target === el) closeDemo(); });
    $('#demoPlay').addEventListener('click', function () {
      if (demo.playing) pauseDemo(); else resumeDemo();
    });
    $('#demoPrev').addEventListener('click', function () { playStep(demo.step - 1); });
    $('#demoNext').addEventListener('click', function () { playStep(demo.step + 1); });
    $('#demoVoice').addEventListener('click', function () {
      demo.voice = !demo.voice;
      $('#demoVoice').textContent = 'voz: ' + (demo.voice ? 'ligada' : 'desligada');
      if (!demo.voice && global.speechSynthesis) global.speechSynthesis.cancel();
    });
    return demo;
  }

  function say(text) {
    if (!demo || !demo.voice) return;
    const synth = global.speechSynthesis;
    if (!synth || typeof global.SpeechSynthesisUtterance !== 'function') return;
    try {
      synth.cancel();
      const u = new global.SpeechSynthesisUtterance(text);
      u.lang = 'pt-BR';
      u.rate = 1.02;
      u.pitch = 1;
      synth.speak(u);
    } catch (e) { /* sem voz no navegador */ }
  }

  function openDemo(idOrIndex) {
    ensureDemoPlayer();
    const d = ensureDemoPlayer();
    let idx = typeof idOrIndex === 'number' ? idOrIndex : DEMOS.findIndex(function (x) { return x.id === idOrIndex; });
    if (idx < 0) idx = 0;
    demo.index = idx;
    demo.el.hidden = false;
    document.body.classList.add('demo-open');
    $('#demoTitle').textContent = DEMOS[idx].title;
    $('#demoStageWrap').innerHTML = DEMOS[idx].scene() + '<div class="demo-cursor" id="demoCursor"><span></span></div>';
    demo.step = -1;
    demo.playing = true;
    $('#demoPlay').textContent = 'pausar';
    playStep(0);
    if (global.Account) Account.logEvent('video', Account.current() && Account.current().email, DEMOS[idx].id);
    return d;
  }

  function closeDemo() {
    if (!demo) return;
    demo.playing = false;
    if (demo.timer) { clearTimeout(demo.timer); demo.timer = null; }
    if (global.speechSynthesis) { try { global.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
    demo.el.hidden = true;
    document.body.classList.remove('demo-open');
  }

  function pauseDemo() {
    if (!demo) return;
    demo.playing = false;
    if (demo.timer) { clearTimeout(demo.timer); demo.timer = null; }
    if (global.speechSynthesis) { try { global.speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
    $('#demoPlay').textContent = 'continuar';
  }

  function resumeDemo() {
    if (!demo) return;
    demo.playing = true;
    $('#demoPlay').textContent = 'pausar';
    const d = DEMOS[demo.index];
    if (demo.step >= d.steps.length - 1) { playStep(0); return; }
    const st = d.steps[demo.step];
    say(st.text);
    scheduleNext(st);
  }

  function scheduleNext(st) {
    if (!demo) return;
    if (demo.timer) clearTimeout(demo.timer);
    if (!demo.playing) return;
    const d = DEMOS[demo.index];
    if (demo.step >= d.steps.length - 1) {
      demo.timer = setTimeout(function () {
        demo.playing = false;
        $('#demoPlay').textContent = 'repetir';
      }, st.hold || 4600);
      return;
    }
    demo.timer = setTimeout(function () { playStep(demo.step + 1); }, st.hold || 4600);
  }

  function moveCursor(sel, click) {
    const stage = $('#demoStageWrap .demo-stage');
    const cur = $('#demoCursor');
    if (!stage || !cur) return;
    const target = sel ? stage.querySelector(sel) : null;
    const box = stage.getBoundingClientRect();
    const r = target ? target.getBoundingClientRect() : { left: box.left + box.width / 2, top: box.top + box.height / 2, width: 0, height: 0 };
    cur.style.left = (r.left - box.left + r.width / 2) + 'px';
    cur.style.top = (r.top - box.top + r.height / 2) + 'px';
    cur.classList.remove('tap');
    if (click) {
      cur.classList.add('down');
      setTimeout(function () { cur.classList.add('tap'); }, 120);
      setTimeout(function () { cur.classList.remove('down'); cur.classList.remove('tap'); }, 520);
    }
  }

  function playStep(n) {
    if (!demo) return;
    const d = DEMOS[demo.index];
    n = Math.max(0, Math.min(d.steps.length - 1, n));
    demo.step = n;
    demo.playing = true;
    $('#demoPlay').textContent = 'pausar';

    // reinicia a cena a cada passo para voltar/avançar sem estados presos
    const stage = $('#demoStageWrap .demo-stage');
    if (stage) stage.outerHTML = d.scene();
    for (let i = 0; i <= n; i++) {
      (d.steps[i].acts || []).forEach(function (pair) {
        const el = $('#demoStageWrap ' + pair[0]);
        if (el) el.classList.add(pair[1]);
      });
      (d.steps[i].texts || []).forEach(function (pair) {
        const el = $('#demoStageWrap ' + pair[0]);
        if (el) el.textContent = pair[1];
      });
    }
    const st = d.steps[n];
    $('#demoCaption').textContent = st.text;
    $('#demoCount').textContent = (n + 1) + ' / ' + d.steps.length;
    $('#demoPrev').disabled = n === 0;
    $('#demoNext').textContent = n === d.steps.length - 1 ? 'fim' : 'próximo →';
    moveCursor(st.cursor, st.click);
    say(st.text);
    scheduleNext(st);
  }

  /* ------------------------------------------------------------------ */
  /* camada de abertura                                                  */
  /* ------------------------------------------------------------------ */
  let overlay = null;

  function isAutomation() {
    try {
      const q = (global.location && location.search) || '';
      if (/[?&]onboard=1/.test(q)) return false;
      if (/[?&](auto|test|cdp)=1/.test(q)) return true;
      if (global.navigator && navigator.webdriver) return true;
    } catch (e) { /* ignore */ }
    return false;
  }

  function savedMode() {
    // Quem nunca escolheu um modo abre no editor completo, na aba Circuito,
    // que é o comportamento histórico. O simplificado é opt-in e só mostra robô.
    try { return localStorage.getItem(MODE_KEY) || 'circuit'; } catch (e) { return 'circuit'; }
  }

  function applyMode(mode, opts) {
    opts = opts || {};
    mode = MODES[mode] ? mode : savedMode();
    try { localStorage.setItem(MODE_KEY, mode); } catch (e) { /* ignore */ }
    if (global.Account && Account.current()) Account.setMode(mode);
    document.body.dataset.mode = mode;
    const fullUi = mode === 'robot' || mode === 'circuit' || mode === 'learn';
    $$('#modeSwitch [data-mode]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === mode || (b.dataset.mode === 'robot' && fullUi));
    });
    const meta = MODES[mode];
    const tag = $('#modeTag');
    if (tag) { tag.textContent = meta ? meta.title : ''; tag.title = meta ? meta.desc : ''; }
    const CL = global.CircuitoLab;
    if (!CL) return;
    if (mode === 'simplified') {
      // O simplificado é um recomeço: apaga placa, circuito e robôs e deixa um
      // robô único com o firmware Wi-Fi/UI pronto. Ao reabrir o app já nesse
      // modo, porém, o projeto salvo é preservado (reset só ao trocar de modo).
      const snap = global.ROBOT && global.ROBOT.snapshot ? global.ROBOT.snapshot() : null;
      const hasRobot = !!(snap && snap.robots && snap.robots.length);
      if (opts.reset || !hasRobot) { if (CL.simplifiedStart) CL.simplifiedStart(); }
      else {
        CL.setTab('robot');
        if (global.ROBOT && global.ROBOT.enter) global.ROBOT.enter();
      }
    } else if (mode === 'robot') {
      const st = CL.state;
      const hasDriver = st && st.project && st.project.parts.some(function (p) {
        const k = (p.part && p.part.model && p.part.model.kind) || '';
        return k === 'motor_driver' || k === 'hbridge_module';
      });
      if (opts.seed !== false && !hasDriver && global.EXAMPLES && EXAMPLES.byId('robo-avancado')) {
        CL.loadExample('robo-avancado');
      }
      CL.setTab('robot');
    } else if (mode === 'circuit') {
      CL.setTab('circuit');
    } else if (mode === 'learn') {
      CL.setTab('circuit');
      setTimeout(function () { Start.openTutorial(); }, 220);
    } else {
      CL.setTab('circuit');
    }
  }

  /* ------------------------------------------------------------------ */
  /* troca de modo com aviso para salvar                                 */
  /* ------------------------------------------------------------------ */
  let pendingMode = null;

  function modeHasWork() {
    const CL = global.CircuitoLab;
    const S = CL && CL.state;
    if (!S) return false;
    if (S.routed || S.pcbManual) return true;
    const snap = global.ROBOT && global.ROBOT.snapshot ? global.ROBOT.snapshot() : null;
    if (snap && snap.robots && snap.robots.length) return true;
    return !!(S.project && S.project.parts && S.project.parts.length > 6);
  }

  function saveCurrentProject() {
    const C = global.Cloud, CL = global.CircuitoLab;
    if (!C || !CL || !CL.exportProject) return Promise.resolve(false);
    let rec = null;
    try {
      const name = (CL.state && CL.state.project && CL.state.project.name) || 'Projeto';
      rec = C.onSaveRequest ? C.onSaveRequest(name) : CL.exportProject(name);
    } catch (e) { rec = null; }
    if (!rec) return Promise.resolve(false);
    return Promise.resolve(C.save(rec)).then(function (r) { return !!(r && r.ok); });
  }

  function performMode(mode, opts) {
    opts = opts || {};
    if (typeof opts.before === 'function') { try { opts.before(); } catch (e) { /* ignore */ } }
    applyMode(mode, opts);
  }

  function openModeSave(mode, opts) {
    const dlg = $('#dlgModeSave');
    if (!dlg || typeof dlg.showModal !== 'function') { performMode(mode, opts); return; }
    if (dlg.open) { pendingMode = { mode: mode, opts: opts }; return; }
    pendingMode = { mode: mode, opts: opts };
    const meta = MODES[mode];
    const target = $('#dlgModeSaveTarget');
    if (target) target.textContent = meta ? meta.title : '';
    const txt = $('#dlgModeSaveText');
    if (txt) {
      txt.textContent = mode === 'simplified'
        ? 'O modo simplificado recomeça do zero: a placa e o circuito atuais saem da tela e fica um único robô com o código Wi-Fi e a página de controle prontos. Salve o projeto na sua conta antes de trocar.'
        : 'Você vai trocar de modo. Salve o projeto atual na sua conta para não perder circuito, placa, código e robôs.';
    }
    dlg.showModal();
  }

  function switchMode(mode, opts) {
    opts = opts || {};
    if (!MODES[mode]) return;
    const current = (document.body && document.body.dataset.mode) || savedMode();
    if (current === mode && !opts.force) return;
    if (!isAutomation() && modeHasWork()) { openModeSave(mode, opts); return; }
    performMode(mode, opts);
  }

  function buildOverlay() {
    if (overlay) return overlay;
    const el = document.createElement('div');
    el.id = 'startScreen';
    el.className = 'start-screen';
    el.hidden = true;
    el.innerHTML = [
      '<div class="start-glow"></div>',
      '<div class="start-shell">',
      '  <header class="start-head">',
      '    <div class="start-brand"><span class="start-logo"><svg viewBox="0 0 24 24"><path d="M13 2 5 14h6l-1 8 8-12h-6l1-8Z"/></svg></span>',
      '      <div><b>CircuitoLab</b><small>simulador elétrico · PCB · firmware · robôs</small></div></div>',
      '    <nav class="start-nav">',
      '      <button type="button" data-scroll="features">Recursos</button>',
      '      <button type="button" data-scroll="gallery">Galeria</button>',
      '      <button type="button" data-scroll="videos">Vídeos</button>',
      '    </nav>',
      '    <div class="start-head-actions">',
      '      <button class="btn small ghost skin-toggle" id="startTheme" type="button" title="Alternar tema claro e escuro"></button>',
      '    </div>',
      '  </header>',

      '  <section class="start-auth" id="startAuth">',
      '    <div class="start-hero">',
      '      <span class="start-eyebrow">do fio ao robô</span>',
      '      <h1>Simule o circuito,<br>monte a placa,<br>dirija o robô.</h1>',
      '      <p>Um simulador elétrico completo com PCB, firmware, rede e robôs 3D. Crie sua conta para guardar cada projeto no servidor e abrir de qualquer navegador.</p>',
      '      <div class="start-badges"><span>PHP + SQLite</span><span>ESP32 &amp; Arduino</span><span>PCB + Gerber</span><span>Robô 3D</span></div>',
      '      <ul class="start-features">',
      '        <li><b>Solver MNA</b> com osciloscópio e corrente em cada componente</li>',
      '        <li><b>PCB + Gerber</b>, DRC, impressão 1:1 e fabricação caseira</li>',
      '        <li><b>Firmware real</b> de Arduino, ESP32, PIC e AVR</li>',
      '        <li><b>Robô avançado</b> com placa, sensores, servo e passo</li>',
      '      </ul>',
      '      <div class="start-hero-actions">',
      '        <button class="btn primary" type="button" data-goto="register">Criar minha conta</button>',
      '        <button class="btn ghost" type="button" data-scroll="gallery">ver as telas</button>',
      '      </div>',
      '      <div class="start-credit">Criado por <b>Lucas Lima Freitag</b> · <a href="https://github.com/hauslast3" target="_blank" rel="noopener">github.com/hauslast3</a></div>',
      '    </div>',

      '    <aside class="start-card start-authcard" id="authCard">',
      '      <div class="start-auth-visual">',
      '        <img src="img/hero-maker.png" alt="Maker montando um robô com o CircuitoLab no notebook" loading="lazy">',
      '        <div class="start-visual-tag"><b>Seu projeto na nuvem</b><span>circuito · código · PCB · robôs</span></div>',
      '      </div>',
      '      <div class="start-tabs" id="startAuthTabs" role="tablist">',
      '        <button class="on" data-auth="login" type="button" role="tab">Entrar</button>',
      '        <button data-auth="register" type="button" role="tab">Criar conta</button>',
      '      </div>',
      '      <form id="loginForm" class="start-form" autocomplete="on" novalidate>',
      '        <div class="start-form-head"><b>Entrar na sua conta</b><span>Seus projetos, robôs e chaves de IA ficam salvos no servidor.</span></div>',
      '        <label class="start-field"><span>E-mail</span><input id="loginEmail" type="email" autocomplete="email" placeholder="voce@exemplo.com" required></label>',
      '        <label class="start-field"><span>Senha</span><input id="loginPass" type="password" autocomplete="current-password" placeholder="sua senha" required></label>',
      '        <div class="start-error" id="loginError" hidden></div>',
      '        <button class="btn primary start-submit" id="loginSubmit" type="submit">Entrar</button>',
      '        <div class="start-alt"><button type="button" class="linklike" data-goto="register">Criar uma conta nova</button></div>',
      '        <div class="start-note">Administrador? Entre com o e-mail <b>admin</b> e a senha administrativa — o painel abre junto.</div>',
      '      </form>',
      '      <form id="startForm" class="start-form" autocomplete="on" hidden novalidate>',
      '        <div class="start-form-head"><b>Criar conta</b><span>Cadastro rápido — o projeto fica na sua conta no servidor PHP.</span></div>',
      '        <label class="start-field"><span>Nome</span><input id="startName" autocomplete="name" placeholder="Como devo te chamar?"></label>',
      '        <label class="start-field"><span>E-mail</span><input id="startEmail" type="email" autocomplete="email" placeholder="voce@exemplo.com" required></label>',
      '        <label class="start-field"><span>Senha</span><input id="startPass" type="password" autocomplete="new-password" placeholder="mínimo 4 caracteres" required></label>',
      '        <label class="start-field"><span>Confirmar senha</span><input id="regPass2" type="password" autocomplete="new-password" placeholder="repita a senha" required></label>',
      '        <div class="start-error" id="regError" hidden></div>',
      '        <button class="btn primary start-submit" id="startSubmit" type="submit">Criar conta e entrar</button>',
      '        <div class="start-alt"><button type="button" class="linklike" data-goto="login">Já tenho conta — entrar</button></div>',
      '      </form>',
      '      <div class="start-server" id="startServer"><span class="dot"></span> verificando o servidor PHP…</div>',
      '    </aside>',
      '  </section>',

      '  <section class="start-block" id="features">',
      '    <div class="start-block-head"><span class="start-eyebrow">o que tem dentro</span><h2>Do esquema à fabricação, sem trocar de programa</h2>',
      '      <p>Tudo o que o CircuitoLab faz, explicado sem promessa vazia: cada recurso abaixo existe na bancada.</p></div>',
      '    <div class="start-feature-grid" id="startFeatures"></div>',
      '  </section>',

      '  <section class="start-block" id="gallery">',
      '    <div class="start-block-head"><span class="start-eyebrow">telas reais</span><h2>O produto por dentro</h2>',
      '      <p>Capturas do próprio simulador rodando: circuito, placa, robô, firmware e página web.</p></div>',
      '    <div class="start-gallery" id="startGallery"></div>',
      '  </section>',

      '  <section class="start-block" id="videos">',
      '    <div class="start-block-head"><span class="start-eyebrow">tutoriais com voz</span><h2>Veja o mouse trabalhar</h2>',
      '      <p>Três demonstrações narradas pelo próprio navegador. O cursor mostra onde clicar e a voz explica cada passo.</p></div>',
      '    <div class="start-demos" id="startDemos"></div>',
      '  </section>',

      '  <footer class="start-credit start-credit-foot">Criado por <b>Lucas Lima Freitag</b> · <a href="https://github.com/hauslast3" target="_blank" rel="noopener">github.com/hauslast3</a> · PHP + SQLite · CircuitoLab</footer>',
      '</div>',

      '<section class="start-modes" id="startModes" hidden>',
      '  <div class="start-welcome"><div><span class="start-eyebrow">bem-vindo</span><h2 id="startHello">Escolha por onde começar</h2>',
      '    <p id="startSub">Você pode trocar de modo a qualquer momento no topo da tela.</p></div>',
      '    <div class="start-account-mini" id="startAccountMini"></div></div>',
      '  <div class="start-cards" id="startModeCards"></div>',
      '  <div class="start-section-head"><h3>Comece com um exemplo</h3><span>novos e prontos para rodar</span></div>',
      '  <div class="start-examples" id="startExamples"></div>',
      '  <footer class="start-credit start-credit-foot">Criado por <b>Lucas Lima Freitag</b> · <a href="https://github.com/hauslast3" target="_blank" rel="noopener">github.com/hauslast3</a> · projetos salvos no servidor da conta</footer>',
      '</section>',

      '<section class="start-admin" id="startAdmin" hidden>',
      '  <div class="sa-head"><div><span class="start-eyebrow">administração</span><h2>Painel do administrador</h2>',
      '    <p>Contas, projetos, acessos e o banco SQLite do servidor.</p></div>',
      '    <div class="sa-actions"><button class="btn small ghost" id="saRefresh" type="button">atualizar</button>' +
      '      <button class="btn small primary" id="saApp" type="button">entrar no app</button>' +
      '      <button class="btn small ghost" id="saBack" type="button">voltar</button>' +
      '      <button class="btn small danger" id="saLogout" type="button">sair</button></div></div>',
      '  <div class="sa-totals" id="saTotals"></div>',
      '  <div class="sa-tabs" id="saTabs">',
      '    <button data-sa="users" class="on" type="button">Contas</button>',
      '    <button data-sa="projects" type="button">Projetos</button>',
      '    <button data-sa="visits" type="button">Acessos</button>',
      '    <button data-sa="events" type="button">Eventos</button>',
      '    <button data-sa="keys" type="button">Chaves IA</button>',
      '    <button data-sa="security" type="button">Segurança &amp; SQL</button>',
      '  </div>',
      '  <div class="sa-body" id="saBody"></div>',
      '</section>'
    ].join('\n');
    document.body.appendChild(el);
    overlay = el;

    applySkin(savedSkin());
    renderFeatures();
    renderGallery();
    renderDemos();

    function authError(id, msg) {
      const box = document.getElementById(id);
      if (!box) return;
      box.hidden = !msg;
      box.textContent = msg || '';
    }

    const showAuthView = function (view) {
      view = view === 'register' ? 'register' : 'login';
      $$('#startScreen [data-auth]').forEach(function (t) {
        t.classList.toggle('on', t.dataset.auth === view);
      });
      $('#loginForm').hidden = view !== 'login';
      $('#startForm').hidden = view !== 'register';
      authError('loginError');
      authError('regError');
      setTimeout(function () {
        const input = $(view === 'login' ? '#loginEmail' : '#startName');
        if (!input) return;
        try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
      }, 40);
    };
    overlay._showAuthView = showAuthView;

    function busy(id, on, label) {
      const b = document.getElementById(id);
      if (!b) return;
      if (on) { b.dataset.label = b.textContent; b.textContent = label; b.disabled = true; }
      else { b.textContent = b.dataset.label || b.textContent; b.disabled = false; }
    }

    function finishLogin(admin) {
      updateAccountChip();
      syncAdminUi();
      if (admin) showAdmin();
      else showModes();
    }

    $('#loginForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      const email = $('#loginEmail').value.trim();
      const pass = $('#loginPass').value;
      authError('loginError');
      busy('loginSubmit', true, 'entrando…');
      Promise.resolve(Account.ready()).then(function () {
        return Account.login(email, pass);
      }).then(function (res) {
        busy('loginSubmit', false);
        if (!res || !res.ok) {
          if (res && res.needRegister) {
            showAuthView('register');
            $('#startEmail').value = email;
            authError('regError', res.error);
          } else {
            authError('loginError', (res && res.error) || 'Não foi possível entrar.');
          }
          return;
        }
        $('#loginPass').value = '';
        finishLogin(Account.isAdmin());
      }).catch(function (err) {
        busy('loginSubmit', false);
        authError('loginError', err && err.message ? err.message : 'Falha ao entrar.');
      });
    });

    $('#startForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      const name = $('#startName').value.trim();
      const email = $('#startEmail').value.trim();
      const pass = $('#startPass').value;
      const pass2 = $('#regPass2').value;
      authError('regError');
      if (pass.length < 4) { authError('regError', 'A senha precisa ter ao menos 4 caracteres.'); return; }
      if (pass !== pass2) { authError('regError', 'As duas senhas não conferem.'); return; }
      busy('startSubmit', true, 'criando conta…');
      Promise.resolve(Account.ready()).then(function () {
        return Account.register(email, pass, name);
      }).then(function (res) {
        busy('startSubmit', false);
        if (!res || !res.ok) {
          authError('regError', (res && res.error) || 'Não foi possível criar a conta.');
          return;
        }
        $('#startPass').value = '';
        $('#regPass2').value = '';
        finishLogin(Account.isAdmin());
      }).catch(function (err) {
        busy('startSubmit', false);
        authError('regError', err && err.message ? err.message : 'Falha ao criar a conta.');
      });
    });

    $$('#startScreen [data-auth]').forEach(function (t) {
      t.addEventListener('click', function () { showAuthView(t.dataset.auth); });
    });
    $$('#startScreen [data-goto]').forEach(function (b) {
      b.addEventListener('click', function () {
        showAuthView(b.dataset.goto);
        scrollToCard();
      });
    });
    $$('#startScreen [data-scroll]').forEach(function (b) {
      b.addEventListener('click', function () {
        const target = document.getElementById(b.dataset.scroll);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    $('#startTheme').addEventListener('click', toggleSkin);

    $('#startAccountMini').addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-acc]');
      if (!b) return;
      if (b.dataset.acc === 'logout') { Account.logout(); syncAdminUi(); updateAccountChip(); showAuth(); }
      if (b.dataset.acc === 'admin') showAdmin();
    });
    $('#startModeCards').addEventListener('click', function (ev) {
      const card = ev.target.closest('[data-mode]');
      if (!card) return;
      const mode = card.dataset.mode;
      // O aviso de salvar aparece antes de fechar a vitrine: cancelar mantém a
      // pessoa exatamente onde estava, sem perder o projeto que ficou atrás.
      switchMode(mode, {
        seed: mode === 'robot',
        reset: mode === 'simplified',
        force: true,
        before: hide
      });
    });
    $('#startExamples').addEventListener('click', function (ev) {
      if (ev.target.closest('[data-learn]')) {
        hide();
        applyMode('learn', { seed: false });
        return;
      }
      const card = ev.target.closest('[data-ex]');
      if (!card) return;
      const id = card.dataset.ex;
      hide();
      try {
        global.CircuitoLab.loadExample(id);
        const ex = global.EXAMPLES && EXAMPLES.byId(id);
        if (ex && /rob/i.test(ex.cat || '')) applyMode('robot', { seed: false });
        else if (ex && /pcb|circuito|anal/i.test(ex.cat || '')) applyMode('circuit', { seed: false });
        else applyMode(savedMode(), { seed: false });
      } catch (e) { /* ignore */ }
    });
    $('#startAdmin').addEventListener('click', onAdminClick);
    return el;
  }

  function scrollToCard() {
    const card = $('#authCard');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderFeatures() {
    const box = $('#startFeatures');
    if (!box) return;
    box.innerHTML = FEATURES.map(function (f) {
      return '<article class="start-feature"><span class="start-feature-ico"><svg viewBox="0 0 24 24">' + f.i + '</svg></span>' +
        '<b>' + esc(f.t) + '</b><p>' + esc(f.d) + '</p></article>';
    }).join('');
  }

  function renderGallery() {
    const box = $('#startGallery');
    if (!box) return;
    box.innerHTML = GALLERY.map(function (g, i) {
      return '<button class="start-shot" type="button" data-shot="' + i + '">' +
        '<img src="' + esc(g.img) + '" alt="' + esc(g.t) + '" loading="lazy">' +
        '<span class="start-shot-cap"><b>' + esc(g.t) + '</b><small>' + esc(g.d) + '</small></span></button>';
    }).join('');
    box.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-shot]');
      if (!b) return;
      openShot(GALLERY[Number(b.dataset.shot)]);
    });
  }

  function openShot(g) {
    if (!g) return;
    const el = document.createElement('div');
    el.className = 'shot-viewer';
    el.id = 'shotViewer';
    el.innerHTML = '<div class="shot-card"><button class="rw-x" id="shotClose" title="Fechar">×</button>' +
      '<img src="' + esc(g.img) + '" alt="' + esc(g.t) + '">' +
      '<div class="shot-cap"><b>' + esc(g.t) + '</b><span>' + esc(g.d) + '</span></div></div>';
    document.body.appendChild(el);
    $('#shotClose').addEventListener('click', function () { el.remove(); });
    el.addEventListener('click', function (ev) { if (ev.target === el) el.remove(); });
  }

  function renderDemos() {
    const box = $('#startDemos');
    if (!box) return;
    box.innerHTML = DEMOS.map(thumbHtml).join('');
    box.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-demo]');
      if (!b) return;
      openDemo(b.dataset.demo);
    });
  }

  function updateServerChip() {
    const chip = $('#startServer');
    if (!chip) return;
    const on = !!(global.Account && Account.serverMode());
    chip.classList.toggle('on', on);
    chip.innerHTML = on
      ? '<span class="dot"></span> Servidor PHP conectado — projetos salvos no SQLite'
      : '<span class="dot off"></span> Modo offline: os projetos ficam neste navegador';
  }

  function showAuth() {
    buildOverlay();
    updateAccountChip();
    syncAdminUi();
    overlay.hidden = false;
    document.body.classList.add('start-open');
    overlay.classList.remove('modes-view', 'admin-view');
    $('#startAuth').hidden = false;
    $('#startModes').hidden = true;
    $('#startAdmin').hidden = true;
    overlay.scrollTop = 0;
    if (overlay._showAuthView) overlay._showAuthView('login');
    updateServerChip();
    if (global.Account) Account.ready().then(updateServerChip);
  }

  function showModes() {
    buildOverlay();
    const acc = global.Account && Account.current();
    if (!acc) { showAuth(); return; }
    const admin = !!(global.Account && Account.isAdmin());
    overlay.hidden = false;
    document.body.classList.add('start-open');
    overlay.classList.remove('admin-view');
    overlay.classList.add('modes-view');
    $('#startAuth').hidden = true;
    $('#startAdmin').hidden = true;
    $('#startModes').hidden = false;
    overlay.scrollTop = 0;
    updateAccountChip();
    syncAdminUi();
    $('#startHello').textContent = 'Olá, ' + (acc.name || String(acc.email).split('@')[0]) + '. Por onde começamos?';
    $('#startAccountMini').innerHTML =
      '<span class="dot' + (Account.serverMode() ? '' : ' off') + '"></span><span>' + esc(acc.email) + (admin ? ' · admin' : '') + '</span>' +
      (admin ? '<button class="btn small ghost" data-acc="admin">painel</button>' : '') +
      '<button class="btn small ghost" data-acc="logout">sair</button>';
    $('#startModeCards').innerHTML = Object.keys(MODES).map(function (k) {
      const m = MODES[k];
      return '<button class="start-mode-card' + (k === 'learn' ? ' learn' : '') + '" data-mode="' + k + '" type="button">' +
        '<span class="start-mode-ico"><svg viewBox="0 0 24 24">' + m.icon + '</svg></span>' +
        '<span class="start-mode-tag">' + esc(m.tag) + '</span>' +
        '<b>' + esc(m.title) + '</b><span class="start-mode-desc">' + esc(m.desc) + '</span>' +
        '<span class="start-mode-go">começar →</span></button>';
    }).join('');
    renderStartExamples();
  }

  function exampleModeTag(ex) {
    const cat = String(ex.cat || '').toLowerCase();
    if (/rob/.test(cat)) return 'robô';
    if (/pcb|circuito|anal/.test(cat)) return 'circuito';
    if (/rede|wifi|mqtt/.test(cat)) return 'rede';
    return 'exemplo';
  }

  function renderStartExamples() {
    const box = $('#startExamples');
    if (!box || !global.EXAMPLES) return;
    const list = EXAMPLES.list.slice();
    const featured = ['robo-avancado', 'controle-analogico', 'robo-web', 'robos-rede', 'robo-autonomo', 'estacao-sensores'];
    const rank = function (ex) { const i = featured.indexOf(ex.id); return i < 0 ? 99 : i; };
    list.sort(function (a, b) { return rank(a) - rank(b); });
    const chosen = list.filter(function (ex) { return featured.indexOf(ex.id) >= 0; })
      .concat(list.filter(function (ex) { return featured.indexOf(ex.id) < 0; })).slice(0, 9);
    box.innerHTML = '<button class="start-ex start-learn" data-learn="1" type="button" title="Tutorial guiado passo a passo">' +
      '<span class="start-ex-tag learn">não sei mexer</span>' +
      '<b>Venha aprender comigo</b><span>Passo a passo iluminando cada botão: circuito, PCB, firmware, robô e rede. Comece por aqui.</span></button>' +
      chosen.map(function (ex) {
        return '<button class="start-ex" data-ex="' + esc(ex.id) + '" type="button" title="' + esc(ex.desc || '') + '">' +
          '<span class="start-ex-tag">' + esc(exampleModeTag(ex)) + '</span>' +
          '<b>' + esc(ex.title) + '</b><span>' + esc(ex.desc || '').slice(0, 110) + '</span></button>';
      }).join('');
  }

  function hide() {
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('start-open');
  }

  function show(opts) {
    opts = opts || {};
    if (isAutomation() && !opts.force) {
      hide();
      return false;
    }
    buildOverlay();
    if (global.Account) {
      if (!Account.current()) Account.resume();
      if (Account.current()) showModes();
      else showAuth();
    } else showAuth();
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* painel administrativo embutido                                      */
  /* ------------------------------------------------------------------ */
  let adminDataCache = null;
  let adminTab = 'users';

  function num(v) { const n = Number(v) || 0; return n; }
  function modeLabel(m) {
    const map = { simplified: 'simplificado', robot: 'robô', circuit: 'circuito', learn: 'tutorial' };
    return map[m] || m || '—';
  }
  function ts(v) {
    const n = num(v);
    if (!n) return 0;
    return n > 1e12 ? n : n * 1000;
  }
  function when(v) {
    const n = ts(v);
    if (!n) return '—';
    try { return new Date(n).toLocaleString('pt-BR'); } catch (e) { return '—'; }
  }
  function clock(sec) {
    const s = Math.max(0, num(sec));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    if (h) return h + 'h ' + m + 'min';
    if (m) return m + 'min';
    return s + 's';
  }
  function table(cols, rows, empty) {
    if (!rows || !rows.length) return '<div class="sa-empty">' + esc(empty || 'Nada por aqui ainda.') + '</div>';
    return '<div class="sa-table-wrap"><table class="sa-table"><thead><tr>' +
      cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.map(function (r) {
        return '<tr>' + r.map(function (c) { return '<td>' + (c === null || c === undefined ? '—' : esc(c)) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function renderAdmin() {
    const data = adminDataCache || {};
    const t = data.totals || {};
    $('#saTotals').innerHTML = [
      ['contas', t.users || 0], ['projetos', t.projects || 0], ['acessos', t.visits || 0],
      ['abertos agora', t.open || 0], ['tempo de tela', clock(t.seconds)], ['chaves de IA', t.keys || 0]
    ].map(function (p) {
      return '<div class="sa-total"><span>' + esc(p[0]) + '</span><b>' + esc(p[1]) + '</b></div>';
    }).join('');
    const body = $('#saBody');
    if (adminTab === 'users') {
      body.innerHTML = table(['Nome', 'E-mail', 'Projetos', 'Entradas', 'Último acesso', 'Modo'],
        (data.users || []).map(function (u) {
          return [u.name || '', u.email || '', num(u.projects), num(u.logins), when(u.last_login), modeLabel(u.mode)];
        }), 'Nenhuma conta cadastrada.');
    } else if (adminTab === 'projects') {
      body.innerHTML = table(['Projeto', 'Dono', 'Peças', 'Redes', 'Robôs', 'Atualizado'],
        (data.projects || []).map(function (p) {
          return [p.name || '', p.email || '', num(p.parts), num(p.nets), num(p.robots), when(p.updated)];
        }), 'Nenhum projeto salvo ainda.');
    } else if (adminTab === 'visits') {
      body.innerHTML = table(['Conta', 'Modo', 'Primeiro acesso', 'Último', 'Tempo', 'Estado', 'IP'],
        (data.visits || []).map(function (v) {
          return [v.email || '', modeLabel(v.mode), when(v.first), when(v.last), clock(v.seconds), (num(v.open) ? 'aberto' : 'fechado') + (num(v.active) ? ' · ativo' : ''), v.ip || ''];
        }), 'Nenhum acesso registrado.');
    } else if (adminTab === 'events') {
      body.innerHTML = table(['Quando', 'Tipo', 'Conta', 'Detalhe', 'IP'],
        (data.events || []).map(function (e) {
          return [when(e.t), e.kind || '', e.email || '', e.detail || '', e.ip || ''];
        }), 'Nenhum evento.');
    } else if (adminTab === 'keys') {
      body.innerHTML = table(['Conta', 'Provedor', 'Atualizada'],
        (data.keys || []).map(function (k) { return [k.email || '', k.provider || '', when(k.updated)]; }),
        'Nenhuma chave de IA salva.');
    } else {
      body.innerHTML = '<div class="sa-security">' +
        '<form class="sa-card" id="saPassForm"><b>Trocar a senha administrativa</b>' +
        '<label class="start-field"><span>Senha atual</span><input id="saPassOld" type="password" autocomplete="off" placeholder="senha atual"></label>' +
        '<label class="start-field"><span>Nova senha</span><input id="saPassNew" type="password" autocomplete="new-password" placeholder="mínimo 4 caracteres"></label>' +
        '<label class="start-field"><span>Confirmar</span><input id="saPassNew2" type="password" autocomplete="new-password" placeholder="repita"></label>' +
        '<div class="start-error" id="saPassMsg" hidden></div>' +
        '<button class="btn small primary" id="saPassSave" type="button">salvar senha</button></form>' +
        '<div class="sa-card"><b>Console SQL (SQLite)</b><p class="sa-hint">SELECT, PRAGMA, INSERT, UPDATE e DELETE. Use com cuidado.</p>' +
        '<textarea id="saSql" spellcheck="false">SELECT email, name, logins FROM users ORDER BY created DESC;</textarea>' +
        '<button class="btn small primary" id="saSqlRun" type="button">executar</button>' +
        '<pre class="sa-sqlout" id="saSqlOut">—</pre></div></div>';
    }
  }

  function loadAdmin() {
    if (!global.Account) return;
    $('#saBody').innerHTML = '<div class="sa-loading">carregando dados do servidor…</div>';
    Promise.resolve(Account.adminData()).then(function (data) {
      adminDataCache = data && data.ok ? data : { ok: false, error: (data && data.error) || 'Falha ao carregar.' };
      if (adminDataCache.error) {
        $('#saTotals').innerHTML = '';
        $('#saBody').innerHTML = '<div class="sa-empty">' + esc(adminDataCache.error) + '</div>';
        return;
      }
      renderAdmin();
    });
  }

  function showAdmin() {
    buildOverlay();
    if (!global.Account || !Account.isAdmin()) { showAuth(); return; }
    overlay.hidden = false;
    document.body.classList.add('start-open');
    overlay.classList.add('admin-view');
    overlay.classList.remove('modes-view');
    $('#startAuth').hidden = true;
    $('#startModes').hidden = true;
    $('#startAdmin').hidden = false;
    overlay.scrollTop = 0;
    updateAccountChip();
    syncAdminUi();
    adminTab = 'users';
    $$('#saTabs [data-sa]').forEach(function (b) { b.classList.toggle('on', b.dataset.sa === 'users'); });
    loadAdmin();
  }

  function onAdminClick(ev) {
    const tab = ev.target.closest('[data-sa]');
    if (tab) {
      adminTab = tab.dataset.sa;
      $$('#saTabs [data-sa]').forEach(function (b) { b.classList.toggle('on', b === tab); });
      renderAdmin();
      return;
    }
    if (ev.target.closest('#saRefresh')) { loadAdmin(); return; }
    if (ev.target.closest('#saBack') || ev.target.closest('#saLogout')) {
      if (ev.target.closest('#saLogout')) {
        Account.logout();
        syncAdminUi();
        updateAccountChip();
        showAuth();
      } else {
        showModes();
      }
      return;
    }
    if (ev.target.closest('#saApp')) {
      hide();
      applyMode(savedMode(), { seed: false });
      return;
    }
    if (ev.target.closest('#saPassSave')) {
      ev.preventDefault();
      const oldPass = $('#saPassOld').value;
      const np = $('#saPassNew').value;
      const np2 = $('#saPassNew2').value;
      const msg = $('#saPassMsg');
      msg.hidden = true;
      if (np.length < 4) { msg.hidden = false; msg.textContent = 'A nova senha precisa ter ao menos 4 caracteres.'; return; }
      if (np !== np2) { msg.hidden = false; msg.textContent = 'A confirmação não confere.'; return; }
      Promise.resolve(Account.adminChangePassword(oldPass, np, np2)).then(function (r) {
        msg.hidden = false;
        msg.textContent = r && r.ok ? 'Senha administrativa alterada. Guarde a nova senha.' : ((r && r.error) || 'Não foi possível alterar.');
        msg.classList.toggle('ok', !!(r && r.ok));
        if (r && r.ok) { $('#saPassOld').value = ''; $('#saPassNew').value = ''; $('#saPassNew2').value = ''; }
      });
      return;
    }
    if (ev.target.closest('#saSqlRun')) {
      const sql = $('#saSql').value;
      const out = $('#saSqlOut');
      out.textContent = 'executando…';
      Promise.resolve(Account.adminSql(sql)).then(function (r) {
        if (!r || !r.ok) { out.textContent = 'Erro: ' + ((r && r.error) || 'falha na consulta'); return; }
        out.textContent = JSON.stringify(r.rows || [], null, 2) + (r.changes ? '\n\nlinhas alteradas: ' + r.changes : '');
        if (r.changes) loadAdmin();
      });
      return;
    }
  }

  /* ------------------------------------------------------------------ */
  /* tutorial guiado                                                      */
  /* ------------------------------------------------------------------ */
  const STEPS = [
    {
      target: null,
      title: 'Vou te ensinar tudo, com calma',
      text: 'Cada passo ilumina o botão certo e explica o que fazer. Use Próximo para avançar e Pular quando quiser explorar sozinho.'
    },
    {
      target: '[data-tab="circuit"]',
      tab: 'circuit',
      title: '1. Editor de circuito',
      text: 'Aqui você monta o esquema elétrico. Clique num componente da paleta à esquerda para colocar; arraste para mover; clique num pino e depois no outro para ligar um fio.'
    },
    {
      target: '.palette',
      title: '2. Paleta de componentes',
      text: 'Busque por "LED", "ESP32", "TB6612", "sensor". Clique para adicionar no primeiro espaço livre. R gira, Del remove e o clique direito abre clonar/editar.'
    },
    {
      target: '#circuitCanvas',
      title: '3. Ligações reais',
      text: 'Clique exatamente num pino (aparece um círculo) e depois no pino de destino. VCC e GND podem ir para qualquer outro VCC/GND ou fonte. O software no máximo avisa de curto.'
    },
    {
      target: '#btnRun',
      title: '4. Executar',
      text: 'Executar liga a simulação: tensões, correntes, firmware e motores passam a responder em tempo real. Parar congela tudo.'
    },
    {
      target: '#btnExamples',
      title: '5. Exemplos prontos',
      text: 'Comece por um exemplo: seguidor de linha, robô com web, rede de robôs, controle analógico com fios. Todos abrem circuito + código + ambiente.'
    },
    {
      target: '[data-tab="pcb"]',
      tab: 'pcb',
      title: '6. PCB',
      text: 'A placa nasce do esquema. Arraste componentes, use Autorrotear, confira o DRC e gere Gerber. O clique direito também clona, gira e remove.'
    },
    {
      target: '[data-tab="firmware"]',
      tab: 'firmware',
      title: '7. Firmware',
      text: 'Escreva o código do microcontrolador na linguagem dele. Compilar e reiniciar roda de verdade: delay cooperativo, interrupções, Wi-Fi e páginas web.'
    },
    {
      target: '[data-tab="robot"]',
      tab: 'robot',
      title: '8. Modo robô',
      text: 'O robô usa exatamente a placa montada. Escolha a arena, monte sensores no chassi 3D e programe os motores. O modo completo exige nível de pino, sem atalhos.'
    },
    {
      target: '#roboExample',
      tab: 'robot',
      title: '9. Programa do robô',
      text: 'Use os exemplos de programa à direita ou escreva o seu. Compilar e rodar envia o código ao MCU do robô; o serial mostra a saída.'
    },
    {
      target: '#roboCam',
      tab: 'robot',
      title: '10. Câmera 3D',
      text: 'Arraste para girar, role para aproximar, use Por baixo e Topo. Clique no chão com a ferramenta sensor para posicionar na placa.'
    },
    {
      target: '#btnCloud',
      title: '11. Salvar e nuvem',
      text: 'Salvar baixa o projeto completo. Nuvem guarda circuito, PCB, código e robôs na sua conta no servidor PHP; abra em qualquer navegador depois de entrar.'
    },
    {
      target: null,
      title: 'Tudo pronto',
      text: 'Você já sabe o caminho. Reabra este tutorial pelo menu da conta. Bom projeto — e divirta-se com o robô!'
    }
  ];

  let tour = null;

  function ensureTour() {
    if (tour) return tour;
    const el = document.createElement('div');
    el.className = 'tour-layer';
    el.hidden = true;
    el.innerHTML = '<div class="tour-hole" id="tourHole"></div>' +
      '<div class="tour-card" id="tourCard" role="dialog" aria-live="polite">' +
      '  <div class="tour-top"><span class="tour-step" id="tourStep">1 / 13</span><button class="tour-x" id="tourClose" title="Fechar tutorial">×</button></div>' +
      '  <b id="tourTitle"></b><p id="tourText"></p>' +
      '  <div class="tour-actions"><button class="btn small ghost" id="tourPrev">anterior</button><span style="flex:1"></span>' +
      '  <button class="btn small ghost" id="tourSkip">pular</button><button class="btn small primary" id="tourNext">próximo →</button></div>' +
      '</div>';
    document.body.appendChild(el);
    tour = { el: el, index: 0 };
    $('#tourClose').addEventListener('click', closeTutorial);
    $('#tourSkip').addEventListener('click', closeTutorial);
    $('#tourPrev').addEventListener('click', function () { goTour(tour.index - 1); });
    $('#tourNext').addEventListener('click', function () {
      if (tour.index >= STEPS.length - 1) closeTutorial();
      else goTour(tour.index + 1);
    });
    global.addEventListener('resize', function () { if (tour && !tour.el.hidden) placeTour(); });
    return tour;
  }

  function goTour(i) {
    ensureTour();
    tour.index = Math.max(0, Math.min(STEPS.length - 1, i));
    const st = STEPS[tour.index];
    tour.el.hidden = false;
    document.body.classList.add('tour-open');
    $('#tourStep').textContent = (tour.index + 1) + ' / ' + STEPS.length;
    $('#tourTitle').textContent = st.title;
    $('#tourText').textContent = st.text;
    $('#tourPrev').disabled = tour.index === 0;
    $('#tourNext').textContent = tour.index === STEPS.length - 1 ? 'concluir' : 'próximo →';
    if (st.tab && global.CircuitoLab) global.CircuitoLab.setTab(st.tab);
    setTimeout(placeTour, st.tab ? 120 : 30);
  }

  function placeTour() {
    if (!tour) return;
    const st = STEPS[tour.index];
    const hole = $('#tourHole');
    const card = $('#tourCard');
    let target = st.target ? document.querySelector(st.target) : null;
    if (!target) {
      hole.style.cssText = 'inset:0;width:auto;height:auto;box-shadow:0 0 0 9999px rgba(2,6,12,.72)';
      card.style.left = '50%';
      card.style.top = '50%';
      card.style.transform = 'translate(-50%,-50%)';
      card.style.right = 'auto';
      return;
    }
    const r = target.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) target = document.querySelector('.tabs') || target;
    const rr = target.getBoundingClientRect();
    const pad = 6;
    hole.style.cssText = 'left:' + (rr.left - pad) + 'px;top:' + (rr.top - pad) + 'px;width:' + (rr.width + pad * 2) + 'px;height:' + (rr.height + pad * 2) + 'px;box-shadow:0 0 0 9999px rgba(2,6,12,.72)';
    card.style.transform = 'none';
    const cw = Math.min(380, global.innerWidth - 28);
    card.style.width = cw + 'px';
    let left = rr.left + rr.width / 2 - cw / 2;
    left = Math.max(12, Math.min(global.innerWidth - cw - 12, left));
    let top = rr.bottom + 14;
    const ch = card.offsetHeight || 190;
    if (top + ch > global.innerHeight - 12) top = Math.max(12, rr.top - ch - 14);
    card.style.left = left + 'px';
    card.style.top = top + 'px';
  }

  function openTutorial() {
    if (!isAutomation() || /[?&]onboard=1/.test(location.search || '')) {
      ensureTour();
      tour.el.hidden = false;
      document.body.classList.add('tour-open');
      goTour(0);
      if (global.Account) Account.logEvent('tutorial', Account.current() && Account.current().email, 'aberto');
    }
  }

  function closeTutorial() {
    if (tour) tour.el.hidden = true;
    document.body.classList.remove('tour-open');
    if (global.Account) Account.logEvent('tutorial', Account.current() && Account.current().email, 'concluido');
  }

  /* ------------------------------------------------------------------ */
  /* topo: modos, conta e tema                                            */
  /* ------------------------------------------------------------------ */
  function bindTopbar() {
    $$('#modeSwitch [data-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        switchMode(b.dataset.mode, { seed: false, reset: b.dataset.mode === 'simplified' });
      });
    });
    const acc = $('#btnAccount');
    if (acc) {
      acc.addEventListener('click', function () {
        const r = acc.getBoundingClientRect();
        const user = global.Account && Account.current();
        const admin = !!(global.Account && Account.isAdmin());
        const items = [];
        if (user) {
          items.push({ label: user.email, hint: admin ? 'administrador' : (Account.serverMode() ? 'servidor' : 'offline'), icon: 'pin', disabled: true });
          items.push('-');
          if (admin) items.push({ label: 'Painel administrativo', icon: 'board', action: showAdmin });
          items.push({ label: 'Chaves de IA da conta', icon: 'spark', action: function () { const b = $('#btnAI'); if (b) b.click(); } });
          items.push({ label: 'Modos e exemplos', icon: 'settings', action: function () { show({ force: true }); } });
          items.push({ label: 'Abrir tutorial', icon: 'play', action: openTutorial });
          items.push({ label: savedSkin() === 'light' ? 'Usar tema escuro' : 'Usar tema claro', icon: 'moon', action: toggleSkin });
          items.push('-');
          items.push({ label: 'Sair da conta', icon: 'trash', danger: true, action: function () { Account.logout(); syncAdminUi(); updateAccountChip(); showAuth(); } });
        } else {
          items.push({ label: 'Entrar ou criar conta', icon: 'pin', action: function () { show({ force: true }); } });
          items.push({ label: 'Abrir tutorial', icon: 'play', action: openTutorial });
          items.push({ label: savedSkin() === 'light' ? 'Usar tema escuro' : 'Usar tema claro', icon: 'moon', action: toggleSkin });
        }
        if (global.ContextMenu) ContextMenu.open(r.left, r.bottom + 6, items);
      });
    }
    const full = $('#btnFull');
    if (full) {
      full.addEventListener('click', function () {
        try {
          if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen();
            full.classList.add('on');
          } else {
            document.exitFullscreen();
            full.classList.remove('on');
          }
        } catch (e) { /* ignore */ }
      });
      document.addEventListener('fullscreenchange', function () {
        full.classList.toggle('on', !!document.fullscreenElement);
      });
    }
  }

  function bindModeDialog() {
    const dlg = $('#dlgModeSave');
    if (!dlg) return;
    dlg.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-mode-answer]');
      if (!b) return;
      const answer = b.dataset.modeAnswer;
      if (answer === 'cancel') { pendingMode = null; dlg.close(); return; }
      const target = pendingMode;
      if (!target) { dlg.close(); return; }
      pendingMode = null;
      dlg.close();
      if (answer === 'save') {
        saveCurrentProject().then(function (ok) {
          if (!ok) {
            alert('Não foi possível salvar o projeto agora. A troca de modo foi cancelada para não perder seu trabalho.');
            return;
          }
          performMode(target.mode, target.opts);
        });
      } else {
        performMode(target.mode, target.opts);
      }
    });
    dlg.addEventListener('cancel', function () { pendingMode = null; });
  }

  function syncAdminUi() {
    const on = !!(global.Account && Account.isAdmin());
    document.body.classList.toggle('admin-on', on);
  }

  function updateAccountChip() {
    const acc = $('#btnAccount');
    if (!acc) return;
    const user = global.Account && Account.current();
    const admin = !!(global.Account && Account.isAdmin());
    acc.classList.toggle('logged', !!user);
    acc.classList.toggle('admin', admin);
    acc.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.4"/><path d="M5 20c1.2-3.6 3.8-5.4 7-5.4s5.8 1.8 7 5.4"/></svg>' +
      '<span>' + (user ? esc(user.name || String(user.email).split('@')[0]) : 'entrar') + '</span>';
    acc.title = user
      ? user.email + (admin ? ' · administrador' : (Account.serverMode() ? ' · conta no servidor' : ' · conta local'))
      : 'Entrar ou criar conta';
  }

  const Start = {
    show: show,
    hide: hide,
    showAuth: showAuth,
    showModes: showModes,
    showAdmin: showAdmin,
    applyMode: applyMode,
    switchMode: switchMode,
    modeHasWork: modeHasWork,
    mode: savedMode,
    openTutorial: openTutorial,
    closeTutorial: closeTutorial,
    openDemo: openDemo,
    closeDemo: closeDemo,
    demo: function () { return demo ? { index: demo.index, step: demo.step, playing: demo.playing, voice: demo.voice } : null; },
    toggleSkin: toggleSkin,
    applySkin: applySkin,
    skin: savedSkin,
    steps: STEPS,
    demos: DEMOS,
    isAutomation: isAutomation
  };

  global.Start = Start;

  try { applySkin(savedSkin()); } catch (e) { /* ignore */ }

  function boot() {
    bindTopbar();
    bindModeDialog();
    updateAccountChip();
    if (!global.Account) return;
    if (global.Account.current()) Account.resume();
    syncAdminUi();
    applyMode(savedMode(), { seed: false });
    updateServerChip();
    Account.ready().then(function () {
      updateServerChip();
      updateAccountChip();
    });
    const force = /[?&]onboard=1/.test((global.location && location.search) || '');
    if (force) setTimeout(function () { show({ force: true }); }, 280);
    else if (!isAutomation() && !Account.current()) setTimeout(show, 120);
    else if (isAutomation()) hide();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else setTimeout(boot, 0);
})(typeof window !== 'undefined' ? window : globalThis);
