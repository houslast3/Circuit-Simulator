/* CircuitoLab — catálogo de componentes comerciais, footprints e modelos elétricos.
   Coordenadas em mm, origem no centro do componente. Rotação 0/90/180/270. */
(function (global) {
  'use strict';

  const parts = {};

  function pad(n, x, y, w, h, o) {
    o = o || {};
    return { n: n, x: x, y: y, w: w, h: h, shape: o.shape || 'rect', drill: o.drill || 0, label: o.label || n, side: o.side || 'top' };
  }
  function addPin(pins, name, padName) {
    if (!name) return;
    if (!pins[name]) pins[name] = [];
    if (pins[name].indexOf(padName) === -1) pins[name].push(padName);
  }
  function inline(labels, opts) {
    opts = opts || {};
    const pitch = opts.pitch || 2.54, pw = opts.pw || 1.7, ph = opts.ph || 1.7;
    const drill = opts.drill === undefined ? 1.0 : opts.drill;
    const y = opts.y || 0;
    const pads = [], pins = {};
    labels.forEach(function (lab, i) {
      const id = opts.ids ? opts.ids[i] : lab;
      pads.push(pad(id, (i - (labels.length - 1) / 2) * pitch, y, pw, ph, { shape: drill ? 'circle' : 'rect', drill: drill, label: lab }));
      addPin(pins, lab, id);
    });
    return { pads: pads, pins: pins };
  }
  function rows(left, right, opts) {
    opts = opts || {};
    const gap = opts.gap || 22.86, pitch = opts.pitch || 2.54;
    const pw = opts.pw || 1.7, ph = opts.ph || 1.7;
    const drill = opts.drill === undefined ? 1.0 : opts.drill;
    const n = Math.max(left.length, right.length);
    const y0 = -(n - 1) * pitch / 2;
    const pads = [], pins = {};
    left.forEach(function (lab, i) {
      const id = 'L' + (i + 1);
      pads.push(pad(id, -gap / 2, y0 + i * pitch, pw, ph, { shape: drill ? 'circle' : 'rect', drill: drill, label: lab }));
      addPin(pins, lab, id);
    });
    right.forEach(function (lab, i) {
      const id = 'R' + (i + 1);
      pads.push(pad(id, gap / 2, y0 + i * pitch, pw, ph, { shape: drill ? 'circle' : 'rect', drill: drill, label: lab }));
      addPin(pins, lab, id);
    });
    return { pads: pads, pins: pins };
  }
  // Duas fileiras ao longo do eixo X (placas e módulos deitados, como Uno,
  // Mega, Pro Mini, Micro). O corpo acompanha o comprimento real da placa.
  function rowsH(left, right, opts) {
    opts = opts || {};
    const gap = opts.gap || 15.24, pitch = opts.pitch || 2.54;
    const pw = opts.pw || 1.7, ph = opts.ph || 1.7;
    const drill = opts.drill === undefined ? 1.0 : opts.drill;
    const n = Math.max(left.length, right.length);
    const x0 = -(n - 1) * pitch / 2;
    const pads = [], pins = {};
    left.forEach(function (lab, i) {
      const id = 'L' + (i + 1);
      pads.push(pad(id, x0 + i * pitch, -gap / 2, pw, ph, { shape: drill ? 'circle' : 'rect', drill: drill, label: lab }));
      addPin(pins, lab, id);
    });
    right.forEach(function (lab, i) {
      const id = 'R' + (i + 1);
      pads.push(pad(id, x0 + i * pitch, gap / 2, pw, ph, { shape: drill ? 'circle' : 'rect', drill: drill, label: lab }));
      addPin(pins, lab, id);
    });
    return { pads: pads, pins: pins };
  }
  // Fileira única no bordo inferior do módulo (displays e telas): os pontos de
  // conexão ficam na borda da placa, como no componente físico.
  function edgeInline(labels, w, h, opts) {
    opts = opts || {};
    const pitch = opts.pitch || 2.54, pw = opts.pw || 1.6, ph = opts.ph || 1.6;
    const drill = opts.drill === undefined ? 1.0 : opts.drill;
    const labelsArr = labels.slice();
    const span = (labelsArr.length - 1) * pitch;
    const maxSpan = Math.max(0, w - 2 * (pw + 1.2));
    if (span > maxSpan && labelsArr.length > 1) {
      const p2 = Math.max(1.6, maxSpan / (labelsArr.length - 1));
      return edgeInline(labelsArr, w, h, Object.assign({}, opts, { pitch: p2, pw: Math.min(pw, p2 * 0.7) }));
    }
    const edge = opts.edge || 'bottom';
    const y = edge === 'bottom' ? h / 2 - Math.max(2.2, ph / 2 + 0.9) : -h / 2 + Math.max(2.2, ph / 2 + 0.9);
    const padY = opts.y === undefined ? y : opts.y;
    const pads = [], pins = {};
    labelsArr.forEach(function (lab, i) {
      const id = opts.ids ? opts.ids[i] : lab;
      pads.push(pad(id, (i - (labelsArr.length - 1) / 2) * pitch, padY, pw, ph, {
        shape: drill ? 'circle' : 'rect', drill: drill, label: lab
      }));
      addPin(pins, lab, id);
    });
    return { pads: pads, pins: pins };
  }

  function namedRows(left, right, opts) {
    opts = opts || {};
    const gap = opts.gap || 15.24, pitch = opts.pitch || 2.54;
    const pw = opts.pw || 1.6, ph = opts.ph || 1.6;
    const n = Math.max(left.length, right.length);
    const y0 = -(n - 1) * pitch / 2;
    const pads = [], pins = {};
    left.forEach(function (lab, i) {
      const id = 'L' + (i + 1);
      pads.push(pad(id, -gap / 2, y0 + i * pitch, pw, ph, { label: lab }));
      addPin(pins, lab, id);
    });
    right.forEach(function (lab, i) {
      const id = 'R' + (i + 1);
      pads.push(pad(id, gap / 2, y0 + i * pitch, pw, ph, { label: lab }));
      addPin(pins, lab, id);
    });
    return { pads: pads, pins: pins };
  }
  function dip(n, labels, opts) {
    opts = opts || {};
    const pitch = 2.54, gap = opts.gap || 7.62, half = n / 2;
    const pw = opts.pw || 1.8, ph = opts.ph || 1.8, drill = opts.drill === undefined ? 1.0 : opts.drill;
    const pads = [], pins = {};
    const y0 = -(half - 1) * pitch / 2;
    for (let i = 0; i < half; i++) {
      const num = i + 1;
      pads.push(pad(String(num), -gap / 2, y0 + i * pitch, pw, ph, { shape: 'circle', drill: drill, label: labels[num - 1] || String(num) }));
      addPin(pins, labels[num - 1], String(num));
    }
    for (let i = 0; i < half; i++) {
      const num = n - i;
      pads.push(pad(String(num), gap / 2, y0 + i * pitch, pw, ph, { shape: 'circle', drill: drill, label: labels[num - 1] || String(num) }));
      addPin(pins, labels[num - 1], String(num));
    }
    return { pads: pads, pins: pins };
  }
  function chip(w, h, pw, ph, pitch, drill) {
    const pads = [
      pad('1', -pitch / 2, 0, pw, ph, { drill: drill || 0, shape: drill ? 'circle' : 'rect' }),
      pad('2', pitch / 2, 0, pw, ph, { drill: drill || 0, shape: drill ? 'circle' : 'rect' })
    ];
    return { pads: pads, pins: { 1: ['1'], 2: ['2'] }, w: w, h: h };
  }
  function sot23(labels) {
    const pads = [
      pad('1', -0.95, -1.1, 0.9, 1.0), pad('2', 0.95, -1.1, 0.9, 1.0), pad('3', 0, 1.1, 0.9, 1.0)
    ];
    const pins = {};
    labels.forEach(function (l, i) { addPin(pins, l, String(i + 1)); });
    return { pads: pads, pins: pins };
  }
  function to220(labels) {
    const pads = [];
    const pins = {};
    labels.forEach(function (l, i) {
      pads.push(pad(String(i + 1), (i - 1) * 2.54, 7.6, 1.9, 2.1, { shape: 'circle', drill: 1.1, label: l }));
      addPin(pins, l, String(i + 1));
    });
    return { pads: pads, pins: pins };
  }
  function to92(labels) {
    const pads = [], pins = {};
    labels.forEach(function (l, i) {
      // passo real de 1,27 mm: pad 0,9 mm evita pads encostando entre si
      pads.push(pad(String(i + 1), (i - 1) * 1.27, 2.6, 0.9, 0.9, { shape: 'circle', drill: 0.5, label: l }));
      addPin(pins, l, String(i + 1));
    });
    return { pads: pads, pins: pins };
  }
  function autoAliases(pinNames, extra) {
    const al = {};
    (pinNames || []).forEach(function (p) {
      let m = /^(?:IO|GP|D)(\d+)$/.exec(p);
      if (m) al[m[1]] = p;
      m = /^IO(\d+)$/.exec(p);
      if (m) al['D' + m[1]] = p;
    });
    return Object.assign(al, extra || {});
  }

  function def(id, o) {
    o.id = id;
    o.pads = o.pads || [];
    o.pins = o.pins || {};
    o.cat = o.cat || 'outros';
    o.pkg = o.pkg || 'módulo';
    o.w = o.w || 12;
    o.h = o.h || 10;
    o.height = o.height || 4;
    o.model = o.model || { kind: 'none' };
    o.mpn = o.mpn || o.name;
    // Módulos sensores têm conector em uma borda da placa, não no centro.
    if (o.cat === 'sensor' && o.w >= 10 && o.h >= 8 && o.pads.length >= 2) {
      const y0 = o.pads[0].y;
      if (o.pads.every(function (q) { return Math.abs(q.y - y0) < 0.01; })) {
        const ey = o.h / 2 - Math.max(2.2, (o.pads[0].h || 1.7) / 2 + 0.9);
        o.pads.forEach(function (q) { q.y = ey; });
      }
    }
    parts[id] = o;
  }

  /* ============================ MICROCONTROLADORES ============================ */
  const devkitLeft = ['EN', 'VP', 'VN', 'IO34', 'IO35', 'IO32', 'IO33', 'IO25', 'IO26', 'IO27', 'IO14', 'IO12', 'IO13', 'GND', 'VIN'];
  const devkitRight = ['3V3', 'GND', 'IO15', 'IO2', 'IO4', 'IO16', 'IO17', 'IO5', 'IO18', 'IO19', 'IO21', 'RX0', 'TX0', 'IO22', 'IO23'];
  const devkitPins = rows(devkitLeft, devkitRight, { gap: 22.86, pitch: 2.54 });
  def('ESP32_DEVKIT_V1', {
    name: 'ESP32 DevKit V1 (30 pinos)', mpn: 'DOIT ESP32 DevKit V1', cat: 'mcu', pkg: 'DevKit 25,4×54,4',
    w: 25.4, h: 54.4, height: 5.5, pads: devkitPins.pads, pins: devkitPins.pins,
    model: {
      kind: 'mcu', family: 'ESP32', vdd: 3.3, vin: 'VIN', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.09, wifiCurrent: 0.14, regulator: 0.6,
      aliases: autoAliases(devkitLeft.concat(devkitRight), {
        SDA: 'IO21', SCL: 'IO22', LED_BUILTIN: 'IO2', A0: 'IO36', A3: 'IO39', A4: 'IO32', A5: 'IO33', A6: 'IO34', A7: 'IO35'
      }),
      analogPins: { IO32: 1, IO33: 1, IO34: 1, IO35: 1, IO36: 1, IO39: 1 }
    },
    desc: 'Placa de desenvolvimento ESP32 clássica. Regulador 3V3 integrado, USB-UART CP2102. WiFi + BLE.'
  });

  const wroomL = ['GND', '3V3', 'EN', 'VP', 'VN', 'IO34', 'IO35', 'IO32', 'IO33', 'IO25', 'IO26', 'IO27', 'IO14', 'IO12', 'GND', 'IO13', 'SD2', 'SD3', 'CMD'];
  const wroomR = ['CLK', 'SD0', 'SD1', 'IO15', 'IO2', 'IO0', 'IO4', 'IO16', 'IO17', 'IO5', 'IO18', 'IO19', 'NC', 'IO21', 'RX0', 'TX0', 'IO22', 'IO23', 'GND'];
  const wroomPins = rows(wroomL, wroomR, { gap: 16.4, pitch: 1.3, pw: 1.5, ph: 1.0, drill: 0 });
  def('ESP32_WROOM_32E', {
    name: 'Módulo ESP32-WROOM-32E', mpn: 'ESP32-WROOM-32E (N4)', cat: 'mcu', pkg: 'SMD 18×25,5',
    w: 18, h: 25.5, height: 3.1, pads: wroomPins.pads, pins: wroomPins.pins,
    model: {
      kind: 'mcu', family: 'ESP32', vdd: 3.3, vin: '3V3', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.09, wifiCurrent: 0.14, regulator: 0,
      aliases: autoAliases(wroomL.concat(wroomR), { SDA: 'IO21', SCL: 'IO22', LED_BUILTIN: 'IO2', A0: 'IO36', A6: 'IO34', A7: 'IO35' }),
      analogPins: { IO32: 1, IO33: 1, IO34: 1, IO35: 1, VP: 1, VN: 1 }
    },
    desc: 'Módulo SMD com antena PCB. Requer alimentação 3,3 V externa (mín. 500 mA).'
  });

  const c3L = ['5V', 'GND', '3V3', 'IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'IO8', 'IO9', 'IO10', 'GND'];
  const c3R = ['GND', 'TX', 'RX', 'IO18', 'IO19', 'IO20', 'IO21', 'NC', 'NC', 'NC', 'NC', 'NC', 'NC', 'NC', '3V3'];
  const c3Pins = rows(c3L, c3R, { gap: 22.86 });
  def('ESP32_C3_DEVKITM', {
    name: 'ESP32-C3-DevKitM-1', mpn: 'ESP32-C3-DevKitM-1', cat: 'mcu', pkg: 'DevKit 25,4×45',
    w: 25.4, h: 45, height: 5.5, pads: c3Pins.pads, pins: c3Pins.pins,
    model: {
      kind: 'mcu', family: 'ESP32-C3', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.06, wifiCurrent: 0.11, regulator: 0.5,
      aliases: autoAliases(c3L.concat(c3R), { SDA: 'IO8', SCL: 'IO9', LED_BUILTIN: 'IO8', A0: 'IO0', A1: 'IO1', A2: 'IO2', A3: 'IO3', A4: 'IO4' }),
      analogPins: { IO0: 1, IO1: 1, IO2: 1, IO3: 1, IO4: 1 }
    },
    desc: 'RISC-V single-core 160 MHz, WiFi/BLE5. Ótimo custo para IoT.'
  });
  const c6L = ['5V', 'GND', '3V3', 'IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'IO8', 'IO9', 'IO10', 'GND'];
  const c6R = ['GND', 'TX', 'RX', 'IO11', 'IO12', 'IO13', 'IO14', 'IO15', 'IO18', 'IO19', 'IO20', 'IO21', 'IO22', 'IO23', '3V3'];
  const c6Pins = rows(c6L, c6R, { gap: 22.86 });
  def('ESP32_C6_DEVKIT', {
    name: 'ESP32-C6-DevKitC-1', mpn: 'ESP32-C6-DevKitC-1', cat: 'mcu', pkg: 'DevKit 25,4×45',
    w: 25.4, h: 45, height: 5.5, pads: c6Pins.pads, pins: c6Pins.pins,
    model: {
      kind: 'mcu', family: 'ESP32-C6', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.07, wifiCurrent: 0.12, regulator: 0.5,
      aliases: autoAliases(c6L.concat(c6R), { SDA: 'IO21', SCL: 'IO22', LED_BUILTIN: 'IO8', A0: 'IO0', A1: 'IO1' }),
      analogPins: { IO0: 1, IO1: 1, IO2: 1, IO3: 1, IO4: 1 }
    },
    desc: 'WiFi 6 + Thread/Zigbee, RISC-V 160 MHz.'
  });
  const c2L = ['5V', 'GND', '3V3', 'IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'IO8', 'IO9', 'IO10', 'GND'];
  const c2R = ['GND', 'TX', 'RX', 'IO11', 'IO12', 'IO13', 'IO14', 'IO18', 'IO19', 'IO20', 'IO21', 'IO22', 'IO23', 'NC', '3V3'];
  const c2Pins = rows(c2L, c2R, { gap: 22.86 });
  def('ESP32_C2_DEVKITM', {
    name: 'ESP32-C2-DevKitM-1', mpn: 'ESP32-C2-DevKitM-1', cat: 'mcu', pkg: 'DevKit 25,4×45',
    w: 25.4, h: 45, height: 5.5, pads: c2Pins.pads, pins: c2Pins.pins,
    model: {
      kind: 'mcu', family: 'ESP32-C2', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.06, wifiCurrent: 0.1, regulator: 0.5,
      aliases: autoAliases(c2L.concat(c2R), { SDA: 'IO4', SCL: 'IO5', LED_BUILTIN: 'IO8', A0: 'IO0' }),
      analogPins: { IO0: 1, IO1: 1, IO2: 1, IO3: 1, IO4: 1 }
    },
    desc: 'ESP32-C2 (ESP8684): WiFi/BLE de baixo custo, RISC-V 120 MHz.'
  });

  const nanoL = ['TX1', 'RX0', 'RST', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12'];
  const nanoR = ['VIN', 'GND', 'RST', '5V', 'A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0', 'AREF', '3V3', 'D13'];
  const nanoPins = rows(nanoL, nanoR, { gap: 15.24 });
  def('ARDUINO_NANO', {
    name: 'Arduino Nano V3 (ATmega328P)', mpn: 'Arduino Nano CH340', cat: 'mcu', pkg: 'Nano 18×45',
    w: 18, h: 45, height: 5.5, pads: nanoPins.pads, pins: nanoPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega328P', vdd: 5, vin: 'VIN', vout: '5V', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.02, wifiCurrent: 0, regulator: 0.8,
      aliases: autoAliases(nanoL.concat(nanoR), { LED_BUILTIN: 'D13', SDA: 'A4', SCL: 'A5' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 1 }
    },
    desc: '16 MHz, 32 KB flash, 2 KB RAM, 10 bits ADC, lógica 5 V. Sem WiFi nativo.'
  });

  const picoL = ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15'];
  const picoR = ['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'GND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND', 'GP21', 'GP20', 'GP19', 'GP18', 'GND', 'GP17', 'GP16'];
  const picoPins = rows(picoL, picoR, { gap: 17.78 });
  def('RPI_PICO', {
    name: 'Raspberry Pi Pico (RP2040)', mpn: 'SC0915', cat: 'mcu', pkg: 'Pico 21×51',
    w: 21, h: 51, height: 5, pads: picoPins.pads, pins: picoPins.pins,
    model: {
      kind: 'mcu', family: 'RP2040', vdd: 3.3, vin: 'VSYS', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.03, wifiCurrent: 0, regulator: 0.3,
      aliases: autoAliases(picoL.concat(picoR), { LED_BUILTIN: 'GP25', SDA: 'GP4', SCL: 'GP5', A0: 'GP26', A1: 'GP27', A2: 'GP28' }),
      analogPins: { GP26: 1, GP27: 1, GP28: 1, GP29: 1 }
    },
    desc: 'Dual-core Cortex-M0+ 133 MHz, 264 KB RAM. Lógica 3,3 V, ADC 12 bits.'
  });

  const esp8266L = ['A0', 'RSV', 'RSV', 'SD3', 'SD2', 'SD1', 'CMD', 'SD0', 'CLK', 'GND', '3V3', 'EN', 'RST', 'GND', 'VIN'];
  const esp8266R = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'RX', 'TX', 'GND', '3V3', 'GND', '3V3'];
  const esp8266Pins = rows(esp8266L, esp8266R, { gap: 22.86 });
  def('ESP8266_NODEMCU', {
    name: 'NodeMCU ESP8266 (ESP-12E)', mpn: 'NodeMCU V3 CH340', cat: 'mcu', pkg: 'NodeMCU 25,4×48,3',
    w: 25.4, h: 48.3, height: 5.5, pads: esp8266Pins.pads, pins: esp8266Pins.pins,
    model: {
      kind: 'mcu', family: 'ESP8266', vdd: 3.3, vin: 'VIN', vout: '3V3', gnd: 'GND', adcBits: 10, adcRef: 3.3,
      current: 0.08, wifiCurrent: 0.12, regulator: 0.6,
      aliases: autoAliases(esp8266L.concat(esp8266R), { LED_BUILTIN: 'D4', SDA: 'D2', SCL: 'D1', A0: 'A0' }),
      analogPins: { A0: 1 }
    },
    desc: 'WiFi 2,4 GHz, 80 MHz, 4 MB flash. Um ADC de 10 bits.'
  });

  const bpL = ['VBAT', 'PC13', 'PC14', 'PC15', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB10', 'PB11', 'NRST', '3V3', 'GND', 'GND'];
  const bpR = ['3V3', 'GND', '5V', 'PB9', 'PB8', 'PB7', 'PB6', 'PB5', 'PB4', 'PB3', 'PA15', 'PA12', 'PA11', 'PA10', 'PA9', 'PA8', 'PB15', 'PB14', 'PB13', 'PB12'];
  const bpPins = rows(bpL, bpR, { gap: 20.32 });
  def('STM32_BLUEPILL', {
    name: 'STM32F103C8T6 Blue Pill', mpn: 'Blue Pill STM32F103C8T6', cat: 'mcu', pkg: 'BluePill 23×53',
    w: 23, h: 53, height: 5, pads: bpPins.pads, pins: bpPins.pins,
    model: {
      kind: 'mcu', family: 'STM32F103', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.04, wifiCurrent: 0, regulator: 0.3,
      aliases: { LED_BUILTIN: 'PC13', SDA: 'PB7', SCL: 'PB6' },
      analogPins: { PA0: 1, PA1: 1, PA2: 1, PA3: 1, PA4: 1, PA5: 1, PA6: 1, PA7: 1 }
    },
    desc: 'Cortex-M3 72 MHz, 64 KB flash. Lógica 3,3 V (pinos 5 V tolerantes).'
  });

  /* --- placas Arduino clássicas e AVRs --- */
  const unoL = ['VIN', 'GND', 'GND', '5V', '3V3', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'D0', 'D1', 'D2', 'D3'];
  const unoR = ['D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'GND', 'AREF', 'SDA', 'SCL', 'RESET'];
  const unoPins = rowsH(unoL, unoR, { gap: 48.26 });
  def('ARDUINO_UNO_R3', {
    name: 'Arduino Uno R3 (ATmega328P)', mpn: 'A000066', vendor: 'Arduino', cat: 'mcu', pkg: 'Uno 68,6×53,4',
    w: 68.6, h: 53.4, height: 13, pads: unoPins.pads, pins: unoPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega328P', vdd: 5, vin: 'VIN', vout: '5V', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.03, wifiCurrent: 0, regulator: 0.8,
      aliases: autoAliases(unoL.concat(unoR), { LED_BUILTIN: 'D13', SDA: 'SDA', SCL: 'SCL', A6: 'A0', A7: 'A1' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1 }
    },
    desc: 'A referência Arduino. ATmega328P 16 MHz, 14 digitais, 6 analógicos, lógica 5 V, USB-B. Sem WiFi.'
  });
  const megaL = ['VIN', 'GND', 'GND', '5V', '3V3', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15', 'SDA', 'SCL', 'AREF'];
  const megaR = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'D14', 'D15', 'D16', 'D17', 'D18', 'D19', 'D20', 'D21', 'GND', 'RESET'];
  const megaPins = rowsH(megaL, megaR, { gap: 48.26 });
  def('ARDUINO_MEGA2560', {
    name: 'Arduino Mega 2560 R3', mpn: 'A000067', vendor: 'Arduino', cat: 'mcu', pkg: 'Mega 101,6×53,3',
    w: 101.6, h: 53.3, height: 13, pads: megaPins.pads, pins: megaPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega2560', vdd: 5, vin: 'VIN', vout: '5V', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.05, wifiCurrent: 0, regulator: 0.8,
      aliases: autoAliases(megaL.concat(megaR), { LED_BUILTIN: 'D13', SDA: 'D20', SCL: 'D21' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 1, A8: 1, A9: 1, A10: 1, A11: 1, A12: 1, A13: 1, A14: 1, A15: 1 }
    },
    desc: '54 digitais, 16 analógicos, 4 UARTs, ATmega2560 16 MHz. Ideal para muitos periféricos e Modbus.'
  });
  const proL = ['TX', 'RX', 'RST', 'GND', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'];
  const proR = ['VCC', 'GND', 'RST', 'D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'A3', 'A4'];
  const proPins = rowsH(proL, proR, { gap: 15.24 });
  def('ARDUINO_PRO_MINI_5V', {
    name: 'Arduino Pro Mini 5 V (ATmega328P)', mpn: 'Pro Mini 5V 16MHz', vendor: 'SparkFun / clonado', cat: 'mcu', pkg: 'Pro Mini 33×18',
    w: 33, h: 18, height: 4, pads: proPins.pads, pins: proPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega328P', vdd: 5, vin: 'VCC', vout: 'VCC', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.02, wifiCurrent: 0, regulator: 0,
      aliases: autoAliases(proL.concat(proR), { LED_BUILTIN: 'D13', SDA: 'A4', SCL: 'A5', A5: 'A4' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1 }
    },
    desc: 'Versão compacta sem USB. Alimente em VCC 5 V (ou RAW via regulador externo). Lógica 5 V.'
  });
  def('ARDUINO_PRO_MINI_3V3', {
    name: 'Arduino Pro Mini 3,3 V / 8 MHz', mpn: 'Pro Mini 3.3V 8MHz', vendor: 'SparkFun / clonado', cat: 'mcu', pkg: 'Pro Mini 33×18',
    w: 33, h: 18, height: 4, pads: proPins.pads, pins: proPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega328P', vdd: 3.3, vin: 'VCC', vout: 'VCC', gnd: 'GND', adcBits: 10, adcRef: 3.3,
      current: 0.012, wifiCurrent: 0, regulator: 0,
      aliases: autoAliases(proL.concat(proR), { LED_BUILTIN: 'D13', SDA: 'A4', SCL: 'A5', A5: 'A4' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1 }
    },
    desc: 'ATmega328P a 8 MHz e 3,3 V: compatível com sensores 3V3, sem nível 5 V.'
  });
  const leoL = ['VIN', 'GND', 'GND', '5V', '3V3', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'D0', 'D1', 'D2', 'D3'];
  const leoR = ['D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'SDA', 'SCL', 'MISO', 'MOSI', 'SCK'];
  const leoPins = rowsH(leoL, leoR, { gap: 48.26 });
  def('ARDUINO_LEONARDO', {
    name: 'Arduino Leonardo (ATmega32U4)', mpn: 'A000057', vendor: 'Arduino', cat: 'mcu', pkg: 'Leonardo 68,6×53,3',
    w: 68.6, h: 53.3, height: 13, pads: leoPins.pads, pins: leoPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega32U4', vdd: 5, vin: 'VIN', vout: '5V', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.04, wifiCurrent: 0, regulator: 0.8,
      aliases: autoAliases(leoL.concat(leoR), { LED_BUILTIN: 'D13', SDA: 'D2', SCL: 'D3' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1 }
    },
    desc: 'USB nativo (HID/teclado/mouse) ATmega32U4, 20 digitais, 12 analógicos.'
  });
  const microPins = rowsH(leoL.slice(0, 12), leoR.slice(0, 12), { gap: 15.24 });
  def('ARDUINO_MICRO', {
    name: 'Arduino Micro (ATmega32U4)', mpn: 'A000093', vendor: 'Arduino', cat: 'mcu', pkg: 'Micro 48×18',
    w: 48, h: 18, height: 5, pads: microPins.pads, pins: microPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega32U4', vdd: 5, vin: 'VIN', vout: '5V', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.04, wifiCurrent: 0, regulator: 0.6,
      aliases: autoAliases(leoL.concat(leoR), { LED_BUILTIN: 'D13', SDA: 'D2', SCL: 'D3' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1 }
    },
    desc: 'Placa compacta com USB nativo, 20 I/Os e 12 canais analógicos.'
  });
  const everyL = ['VIN', 'GND', 'GND', '5V', '3V3', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'D0', 'D1'];
  const everyR = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'SDA', 'SCL', 'RESET'];
  const everyPins = rows(everyL, everyR, { gap: 15.24 });
  def('ARDUINO_NANO_EVERY', {
    name: 'Arduino Nano Every (ATmega4809)', mpn: 'ABX00028', vendor: 'Arduino', cat: 'mcu', pkg: 'Nano 18×45',
    w: 18, h: 45, height: 5, pads: everyPins.pads, pins: everyPins.pins,
    model: {
      kind: 'mcu', family: 'ATmega4809', vdd: 5, vin: 'VIN', vout: '5V', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.03, wifiCurrent: 0, regulator: 0.7,
      aliases: autoAliases(everyL.concat(everyR), { LED_BUILTIN: 'D13', SDA: 'A4', SCL: 'A5' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 1 }
    },
    desc: 'ATmega4809, 48 KB flash, 6 KB RAM, 20 MHz. Substitui o Nano clássico mantendo o formato.'
  });
  const nano33 = rows(nanoL, nanoR, { gap: 15.24 });
  def('ARDUINO_NANO_33_IOT', {
    name: 'Arduino Nano 33 IoT (SAMD21 + WiFi)', mpn: 'ABX00027', vendor: 'Arduino', cat: 'mcu', pkg: 'Nano 18×45',
    w: 18, h: 45, height: 5, pads: nano33.pads, pins: nano33.pins,
    model: {
      kind: 'mcu', family: 'SAMD21', vdd: 3.3, vin: 'VIN', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.03, wifiCurrent: 0.12, regulator: 0.4,
      aliases: autoAliases(nanoL.concat(nanoR), { LED_BUILTIN: 'D13', SDA: 'A4', SCL: 'A5' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 1 }
    },
    desc: 'SAMD21 32 bits + módulo NINA-W102 (WiFi/BLE). Lógica 3,3 V, I2C/SPI/UART.'
  });

  /* --- ESP32/ESP8266 adicionais --- */
  // Esp32-S3-DevKitC-1: só os GPIOs que saem nos dois conectores (J1/J3).
  // No módulo N8R8, GPIO35–GPIO37 são usados pela PSRAM octal e os pinos de
  // flash (GPIO26–GPIO32) não são expostos; por isso eles não entram aqui,
  // senão o assistente ligaria sensores em pinos ocupados internamente.
  const s3L = ['5V', 'GND', '3V3', 'RST', 'IO4', 'IO5', 'IO6', 'IO7', 'IO15', 'IO16', 'IO17', 'IO18', 'IO8', 'IO3', 'IO46', 'IO9', 'IO10', 'IO11', 'IO12', 'IO13', 'IO14'];
  const s3R = ['GND', 'IO43', 'IO44', 'IO1', 'IO2', 'IO42', 'IO41', 'IO40', 'IO39', 'IO38', 'IO0', 'IO45', 'IO48', 'IO47', 'IO21', 'IO20', 'IO19'];
  const s3Pins = rows(s3L, s3R, { gap: 22.86 });
  def('ESP32_S3_DEVKITC', {
    name: 'ESP32-S3 DevKitC-1 (N8R8)', mpn: 'ESP32-S3-DevKitC-1', vendor: 'Espressif', cat: 'mcu', pkg: 'DevKit 25,4×63',
    w: 25.4, h: 63, height: 6, pads: s3Pins.pads, pins: s3Pins.pins,
    model: {
      kind: 'mcu', family: 'ESP32-S3', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.09, wifiCurrent: 0.16, regulator: 0.6,
      aliases: autoAliases(s3L.concat(s3R), { SDA: 'IO8', SCL: 'IO9', LED_BUILTIN: 'IO48', A0: 'IO1', A1: 'IO2', A2: 'IO3' }),
      analogPins: { IO1: 1, IO2: 1, IO3: 1, IO4: 1, IO5: 1, IO6: 1, IO7: 1, IO8: 1, IO9: 1, IO10: 1 }
    },
    desc: 'ESP32-S3 dual-core 240 MHz, WiFi + BLE 5, 8 MB PSRAM, 8 MB flash, USB OTG. GPIO35–37 ficam com a PSRAM.'
  });
  const s2L = ['5V', 'GND', '3V3', 'IO0', 'IO1', 'IO2', 'IO3', 'IO4', 'IO5', 'IO6', 'IO7', 'IO8', 'IO9', 'IO10', 'IO11', 'IO12', 'IO13', 'IO14'];
  const s2R = ['IO15', 'IO16', 'IO17', 'IO18', 'IO19', 'IO20', 'IO21', 'IO22', 'IO23', 'IO24', 'IO25', 'IO26', 'IO27', 'IO28', 'IO29', 'IO30', 'GND', '3V3'];
  const s2Pins = rows(s2L, s2R, { gap: 22.86 });
  def('ESP32_S2_DEVKITM', {
    name: 'ESP32-S2-DevKitM-1', mpn: 'ESP32-S2-DevKitM-1', vendor: 'Espressif', cat: 'mcu', pkg: 'DevKit 25,4×45',
    w: 25.4, h: 45, height: 6, pads: s2Pins.pads, pins: s2Pins.pins,
    model: {
      kind: 'mcu', family: 'ESP32-S2', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 13, adcRef: 3.3,
      current: 0.08, wifiCurrent: 0.14, regulator: 0.5,
      aliases: autoAliases(s2L.concat(s2R), { SDA: 'IO8', SCL: 'IO9', LED_BUILTIN: 'IO15' }),
      analogPins: { IO1: 1, IO2: 1, IO3: 1, IO4: 1, IO5: 1, IO6: 1, IO7: 1, IO8: 1, IO9: 1, IO10: 1 }
    },
    desc: 'ESP32-S2 single-core 240 MHz, WiFi, USB OTG, ADC 13 bits.'
  });
  const d1L = ['5V', 'GND', 'D4', 'D3', 'D2', 'D1', 'RX', 'TX'];
  const d1R = ['3V3', 'GND', 'D8', 'D7', 'D6', 'D5', 'A0', 'RST'];
  const d1Pins = rows(d1L, d1R, { gap: 15.24 });
  def('WEMOS_D1_MINI', {
    name: 'Wemos D1 Mini (ESP8266)', mpn: 'D1 Mini V3', vendor: 'Wemos', cat: 'mcu', pkg: 'D1 Mini 25×34',
    w: 25.4, h: 34, height: 5, pads: d1Pins.pads, pins: d1Pins.pins,
    model: {
      kind: 'mcu', family: 'ESP8266', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 10, adcRef: 3.3,
      current: 0.07, wifiCurrent: 0.13, regulator: 0.5,
      aliases: autoAliases(d1L.concat(d1R), { SDA: 'D2', SCL: 'D1', LED_BUILTIN: 'D4', A0: 'A0' }),
      analogPins: { A0: 1 }
    },
    desc: 'ESP8266 compacto com WiFi, 11 I/Os e 1 ADC. Lógica 3,3 V; 5 V apenas na entrada.'
  });
  def('ESP12F_MODULE', {
    name: 'Módulo ESP8266 ESP-12F', mpn: 'ESP-12F', vendor: 'AI-Thinker', cat: 'mcu', pkg: 'SMD 16×24',
    w: 16, h: 24, height: 3, pads: rows(['GND', 'TX', 'RX', 'GPIO0', 'GPIO2', 'GPIO15', 'GPIO13', 'GPIO12'], ['3V3', 'CS0', 'MISO', 'MOSI', 'SCLK', 'GND', 'GPIO4', 'GPIO5'], { gap: 12.7, pitch: 2.0, pw: 1.5, ph: 1.2, drill: 0 }).pads,
    pins: rows(['GND', 'TX', 'RX', 'GPIO0', 'GPIO2', 'GPIO15', 'GPIO13', 'GPIO12'], ['3V3', 'CS0', 'MISO', 'MOSI', 'SCLK', 'GND', 'GPIO4', 'GPIO5'], { gap: 12.7, pitch: 2.0, pw: 1.5, ph: 1.2, drill: 0 }).pins,
    model: {
      kind: 'mcu', family: 'ESP8266', vdd: 3.3, vin: '3V3', vout: '3V3', gnd: 'GND', adcBits: 10, adcRef: 3.3,
      current: 0.07, wifiCurrent: 0.13, regulator: 0,
      aliases: { SDA: 'GPIO4', SCL: 'GPIO5', LED_BUILTIN: 'GPIO2', A0: 'GPIO0' },
      analogPins: { GPIO0: 1 }
    },
    desc: 'Módulo SMD ESP8266 com antena PCB. Alimentação 3,3 V e pull-ups de boot obrigatórios.'
  });

  /* --- AVRs e STM32 bare metal --- */
  const m328labels = ['RESET', 'D0', 'D1', 'D2', 'D3', 'D4', 'VCC', 'GND', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'A0', 'A1', 'A2', 'AREF', 'GND', 'A3', 'A4', 'A5', 'A6', 'A7', 'AVCC'];
  const m328 = dip(28, m328labels, { gap: 7.62 });
  def('ATMEGA328P_PU', {
    name: 'ATmega328P-PU DIP-28', mpn: 'ATMEGA328P-PU', vendor: 'Microchip', cat: 'mcu', pkg: 'DIP-28',
    w: 10, h: 35.56, height: 4, pads: m328.pads, pins: m328.pins,
    model: {
      kind: 'mcu', family: 'ATmega328P', vdd: 5, vin: 'VCC', vout: 'VCC', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.02, wifiCurrent: 0, regulator: 0,
      aliases: { LED_BUILTIN: 'D13', SDA: 'A4', SCL: 'A5' },
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 1 }
    },
    desc: 'O cérebro do Arduino Uno em DIP. Precisa de cristal 16 MHz, 22 pF e pull-up de reset.'
  });
  const tiny = dip(8, ['PB5', 'PB3', 'PB4', 'GND', 'PB0', 'PB1', 'PB2', 'VCC'], { gap: 5.08 });
  def('ATTINY85', {
    name: 'ATtiny85 DIP-8', mpn: 'ATTINY85-20PU', vendor: 'Microchip', cat: 'mcu', pkg: 'DIP-8',
    w: 6.2, h: 10.16, height: 4, pads: tiny.pads, pins: tiny.pins,
    model: {
      kind: 'mcu', family: 'ATtiny85', vdd: 5, vin: 'VCC', vout: 'VCC', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.003, wifiCurrent: 0, regulator: 0,
      aliases: { LED_BUILTIN: 'PB5', SDA: 'PB2', SCL: 'PB0', A0: 'PB5', A1: 'PB2', A2: 'PB4', A3: 'PB3' },
      analogPins: { PB5: 1, PB2: 1, PB4: 1, PB3: 1 }
    },
    desc: '8 pinos, 8 KB flash, 512 B RAM. Ótimo para sensores e controle simples com I2C por software.'
  });
  const f103 = rows(['5V', 'GND', '3V3', 'PA0', 'PA1', 'PA2', 'PA3', 'PA4', 'PA5', 'PA6', 'PA7', 'PB0', 'PB1', 'PB10', 'PB11'], ['VBAT', 'PC13', 'PC14', 'PC15', 'PA8', 'PA9', 'PA10', 'PA11', 'PA12', 'PA15', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7'], { gap: 17.78 });
  def('STM32F401_BLACKPILL', {
    name: 'STM32F401 BlackPill', mpn: 'STM32F401CCU6', vendor: 'WeAct', cat: 'mcu', pkg: 'BlackPill 21×51',
    w: 21, h: 51, height: 5, pads: f103.pads, pins: f103.pins,
    model: {
      kind: 'mcu', family: 'STM32F401', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.04, wifiCurrent: 0, regulator: 0.4,
      aliases: { SDA: 'PB7', SCL: 'PB6', LED_BUILTIN: 'PC13', A0: 'PA0', A1: 'PA1', A2: 'PA2', A3: 'PA3' },
      analogPins: { PA0: 1, PA1: 1, PA2: 1, PA3: 1, PA4: 1, PA5: 1, PA6: 1, PA7: 1 }
    },
    desc: 'STM32F401 84 MHz, FPU, 12 bits ADC, USB-C. Lógica 3,3 V, muito mais rápido que AVR.'
  });

  /* --- PICs (C/XC8), SAMD/SAME e Raspberry Pi --- */
  const pic877 = dip(40, [
    'MCLR', 'RA0', 'RA1', 'RA2', 'RA3', 'RA4', 'RA5', 'RE0', 'RE1', 'RE2',
    'VDD', 'VSS', 'OSC1', 'OSC2', 'RC0', 'RC1', 'RC2', 'RC3', 'RD0', 'RD1',
    'RD2', 'RD3', 'RC4', 'RC5', 'RC6', 'RC7', 'RD4', 'RD5', 'RD6', 'RD7',
    'VSS', 'VDD', 'RB0', 'RB1', 'RB2', 'RB3', 'RB4', 'RB5', 'RB6', 'RB7'
  ], { gap: 15.24 });
  def('PIC16F877A', {
    name: 'PIC16F877A DIP-40', mpn: 'PIC16F877A-I/P', vendor: 'Microchip', cat: 'mcu', pkg: 'DIP-40',
    w: 17.8, h: 52.3, height: 4, pads: pic877.pads, pins: pic877.pins,
    model: {
      kind: 'mcu', family: 'PIC16F877A', vdd: 5, vin: 'VDD', vout: 'VDD', gnd: 'VSS', adcBits: 10, adcRef: 5,
      current: 0.005, wifiCurrent: 0, regulator: 0, lang: 'c',
      aliases: { LED_BUILTIN: 'RB0', SDA: 'RC4', SCL: 'RC3' },
      analogPins: { RA0: 1, RA1: 1, RA2: 1, RA3: 1, RA4: 1, RA5: 1, RE0: 1, RE1: 1, RE2: 1 }
    },
    desc: 'PIC 8 bits 20 MHz, 8 KB flash, ADC 10 bits (8 canais), USART, MSSP (I2C/SPI) e CCP/PWM. Lógica 5 V.'
  });
  const pic4550 = dip(40, [
    'MCLR', 'RA0', 'RA1', 'RA2', 'RA3', 'RA4', 'RA5', 'RE0', 'RE1', 'RE2',
    'VDD', 'VSS', 'OSC1', 'OSC2', 'RC0', 'RC1', 'RC2', 'VUSB', 'RD0', 'RD1',
    'RD2', 'RD3', 'RC4', 'RC5', 'RC6', 'RC7', 'RD4', 'RD5', 'RD6', 'RD7',
    'VSS', 'VDD', 'RB0', 'RB1', 'RB2', 'RB3', 'RB4', 'RB5', 'RB6', 'RB7'
  ], { gap: 15.24 });
  def('PIC18F4550', {
    name: 'PIC18F4550 DIP-40 (USB)', mpn: 'PIC18F4550-I/P', vendor: 'Microchip', cat: 'mcu', pkg: 'DIP-40',
    w: 17.8, h: 52.3, height: 4, pads: pic4550.pads, pins: pic4550.pins,
    model: {
      kind: 'mcu', family: 'PIC18F4550', vdd: 5, vin: 'VDD', vout: 'VDD', gnd: 'VSS', adcBits: 10, adcRef: 5,
      current: 0.015, wifiCurrent: 0, regulator: 0, lang: 'c',
      aliases: { LED_BUILTIN: 'RB0', SDA: 'RB0', SCL: 'RB1' },
      analogPins: {
        RA0: 1, RA1: 1, RA2: 1, RA3: 1, RA4: 1, RA5: 1, RE0: 1, RE1: 1, RE2: 1,
        RB0: 1, RB1: 1, RB2: 1, RB3: 1
      }
    },
    desc: 'PIC18 48 MHz, 32 KB flash, USB 2.0 full-speed nativo, 13 canais ADC 10 bits. Lógica 5 V.'
  });
  const pic628 = dip(18, [
    'RA2', 'RA3', 'RA4', 'RA5', 'VSS', 'RB0', 'RB1', 'RB2', 'RB3',
    'RB4', 'RB5', 'RB6', 'RB7', 'VDD', 'RA6', 'RA7', 'RA0', 'RA1'
  ], { gap: 7.62 });
  def('PIC16F628A', {
    name: 'PIC16F628A DIP-18', mpn: 'PIC16F628A-I/P', vendor: 'Microchip', cat: 'mcu', pkg: 'DIP-18',
    w: 10, h: 22.86, height: 4, pads: pic628.pads, pins: pic628.pins,
    model: {
      kind: 'mcu', family: 'PIC16F628A', vdd: 5, vin: 'VDD', vout: 'VDD', gnd: 'VSS', adcBits: 0, adcRef: 5,
      current: 0.004, wifiCurrent: 0, regulator: 0, lang: 'c',
      aliases: { LED_BUILTIN: 'RB0' }, analogPins: {}
    },
    desc: 'PIC pequeno 20 MHz, 3,5 KB flash, USART e comparadores. Sem ADC; ótimo para relés e teclados.'
  });
  const m32 = dip(40, [
    'PB0', 'PB1', 'PB2', 'PB3', 'PB4', 'PB5', 'PB6', 'PB7', 'RESET', 'VCC',
    'GND', 'XTAL2', 'XTAL1', 'PD0', 'PD1', 'PD2', 'PD3', 'PD4', 'PD5', 'PD6',
    'PD7', 'PC0', 'PC1', 'PC2', 'PC3', 'PC4', 'PC5', 'PC6', 'PC7', 'AVCC',
    'GND', 'AREF', 'PA7', 'PA6', 'PA5', 'PA4', 'PA3', 'PA2', 'PA1', 'PA0'
  ], { gap: 15.24 });
  def('ATMEGA32A_PU', {
    name: 'ATmega32A-PU DIP-40', mpn: 'ATMEGA32A-PU', vendor: 'Microchip', cat: 'mcu', pkg: 'DIP-40',
    w: 17.8, h: 52.3, height: 4, pads: m32.pads, pins: m32.pins,
    model: {
      kind: 'mcu', family: 'ATmega32A', vdd: 5, vin: 'VCC', vout: 'VCC', gnd: 'GND', adcBits: 10, adcRef: 5,
      current: 0.012, wifiCurrent: 0, regulator: 0,
      aliases: { LED_BUILTIN: 'PA0', SDA: 'PC1', SCL: 'PC0' },
      analogPins: { PA0: 1, PA1: 1, PA2: 1, PA3: 1, PA4: 1, PA5: 1, PA6: 1, PA7: 1 }
    },
    desc: 'AVR 40 pinos, 32 KB flash, 2 KB RAM, 8 canais ADC 10 bits. Mesmo núcleo do ATmega328 com mais I/O.'
  });

  def('ARDUINO_ZERO', {
    name: 'Arduino Zero (SAMD21)', mpn: 'ABX00003', vendor: 'Arduino', cat: 'mcu', pkg: 'Zero 68,6×53,4',
    w: 68.6, h: 53.4, height: 13, pads: unoPins.pads, pins: unoPins.pins,
    model: {
      kind: 'mcu', family: 'SAMD21', vdd: 3.3, vin: 'VIN', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.035, wifiCurrent: 0, regulator: 0.6,
      aliases: autoAliases(unoL.concat(unoR), { LED_BUILTIN: 'D13', SDA: 'SDA', SCL: 'SCL', A6: 'A0', A7: 'A1' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1 }
    },
    desc: 'Cortex-M0+ 48 MHz, ADC 12 bits, lógica 3,3 V e shield Uno. Depuração EDBG integrada.'
  });
  def('METRO_M4', {
    name: 'Adafruit Metro M4 (SAMD51)', mpn: 'AF-3382', vendor: 'Adafruit', cat: 'mcu', pkg: 'Metro 71×53,3',
    w: 71.1, h: 53.3, height: 13, pads: unoPins.pads, pins: unoPins.pins,
    model: {
      kind: 'mcu', family: 'SAMD51', vdd: 3.3, vin: 'VIN', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.05, wifiCurrent: 0, regulator: 0.8,
      aliases: autoAliases(unoL.concat(unoR), { LED_BUILTIN: 'D13', SDA: 'SDA', SCL: 'SCL', A6: 'A0', A7: 'A1' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1 }
    },
    desc: 'Cortex-M4F 120 MHz, 512 KB flash, ADC 12 bits e shield Uno. Ideal para DSP e áudio.'
  });
  const sameL = ['5V', 'GND', 'GND', '3V3', 'VIN', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'AREF', 'D0', 'D1'];
  const sameR = ['D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12', 'D13', 'D14', 'D15', 'D16', 'D17', 'D18', 'D19', 'D20', 'D21'];
  const samePins = rows(sameL, sameR, { gap: 48.26 });
  def('SAME70_XPLAINED', {
    name: 'SAM E70 Xplained (SAME70Q21)', mpn: 'ATSAME70-XPLD', vendor: 'Microchip', cat: 'mcu', pkg: 'Xplained 130×85',
    w: 130, h: 85, height: 12, pads: samePins.pads, pins: samePins.pins,
    model: {
      kind: 'mcu', family: 'SAME70', vdd: 3.3, vin: 'VIN', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.12, wifiCurrent: 0, regulator: 0.8,
      aliases: autoAliases(sameL.concat(sameR), { LED_BUILTIN: 'D13', SDA: 'D20', SCL: 'D21', A6: 'A0', A7: 'A1' }),
      analogPins: { A0: 1, A1: 1, A2: 1, A3: 1, A4: 1, A5: 1, A6: 1, A7: 1, A8: 1, A9: 1, A10: 1, A11: 1 }
    },
    desc: 'Cortex-M7 300 MHz, 2 MB flash, 384 KB RAM, ADC 12 bits e header Arduino Due. Família SAM E70.'
  });

  const piLeft = ['3V3', 'GPIO2', 'GPIO3', 'GPIO4', 'GND', 'GPIO17', 'GPIO27', 'GPIO22', '3V3', 'GPIO10', 'GPIO9', 'GPIO11', 'GND', 'GPIO0', 'GPIO5', 'GPIO6', 'GPIO13', 'GPIO19', 'GPIO26', 'GND'];
  const piRight = ['5V', '5V', 'GND', 'GPIO14', 'GPIO15', 'GPIO18', 'GND', 'GPIO23', 'GPIO24', 'GND', 'GPIO25', 'GPIO8', 'GPIO7', 'GPIO1', 'GND', 'GPIO12', 'GND', 'GPIO16', 'GPIO20', 'GPIO21'];
  const pi4 = rows(piLeft, piRight, { gap: 2.54, pitch: 2.54 });
  // O conector de 40 pinos fica junto à borda esquerda da placa.
  pi4.pads.forEach(function (q) { q.x -= 34; });
  def('RASPBERRY_PI_4', {
    name: 'Raspberry Pi 4 Model B', mpn: 'SC0194', vendor: 'Raspberry Pi', cat: 'mcu', pkg: 'Pi 4 85×56',
    w: 85, h: 56, height: 16, pads: pi4.pads, pins: pi4.pins,
    model: {
      kind: 'mcu', family: 'BCM2711', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 0, adcRef: 3.3,
      current: 0.6, wifiCurrent: 0.25, regulator: 2.5, lang: 'python',
      aliases: { LED_BUILTIN: 'GPIO17' }, analogPins: {}
    },
    desc: 'Linux ARM64 quad-core 1,5 GHz, 40 pinos GPIO, WiFi/BT, USB e HDMI. Programe em Python (RPi.GPIO/gpiozero).'
  });
  const piZero = rowsH(piLeft, piRight, { gap: 2.54, pitch: 2.54 });
  piZero.pads.forEach(function (q) { q.y -= 9; });
  def('RASPBERRY_PI_ZERO_W', {
    name: 'Raspberry Pi Zero W', mpn: 'SC0130', vendor: 'Raspberry Pi', cat: 'mcu', pkg: 'Pi Zero 65×30',
    w: 65, h: 30, height: 5, pads: piZero.pads, pins: piZero.pins,
    model: {
      kind: 'mcu', family: 'BCM2835', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 0, adcRef: 3.3,
      current: 0.25, wifiCurrent: 0.08, regulator: 1.0, lang: 'python',
      aliases: { LED_BUILTIN: 'GPIO17' }, analogPins: {}
    },
    desc: 'Linux ARMv6 compacto com WiFi/BT. Mesmo conector de 40 pinos do Pi 4, lógica 3,3 V.'
  });
  const vgaL = ['5V', 'GND', '3V3', 'GPIO2', 'GPIO4', 'GPIO5', 'GPIO12', 'GPIO13', 'GPIO14', 'GPIO15'];
  const vgaR = ['GPIO16', 'GPIO17', 'GPIO18', 'GPIO19', 'GPIO21', 'GPIO22', 'GPIO23', 'GPIO25', 'GPIO26', 'GPIO27'];
  const vgaPins = rowsH(vgaL, vgaR, { gap: 2.54, pitch: 2.54 });
  def('TTGO_VGA32', {
    name: 'TTGO VGA32 (ESP32 + VGA)', mpn: 'VGA32 v1.4', vendor: 'LilyGO', cat: 'mcu', pkg: 'VGA32 66,7×32,1',
    w: 66.7, h: 32.1, height: 7, pads: vgaPins.pads, pins: vgaPins.pins,
    model: {
      kind: 'mcu', family: 'ESP32', vdd: 3.3, vin: '5V', vout: '3V3', gnd: 'GND', adcBits: 12, adcRef: 3.3,
      current: 0.09, wifiCurrent: 0.14, regulator: 0.5, video: 'VGA',
      aliases: autoAliases(vgaL.concat(vgaR), { SDA: 'GPIO21', SCL: 'GPIO22', LED_BUILTIN: 'GPIO2', A0: 'GPIO4', A1: 'GPIO12' }),
      analogPins: { GPIO4: 1, GPIO12: 1, GPIO13: 1, GPIO14: 1, GPIO15: 1, GPIO25: 1, GPIO26: 1, GPIO27: 1 }
    },
    desc: 'ESP32 com saída VGA DE-15 onboard (FabGL), PS/2 e áudio. 2×10 pinos, WiFi/BLE e lógica 3,3 V.'
  });

  /* ============================ FONTES / ENERGIA ============================ */
  function twoPin(labelA, labelB, pitch, w, h, o) {
    o = o || {};
    const pads = [
      pad('1', -pitch / 2, 0, o.pw || 2.0, o.ph || 2.0, { shape: 'circle', drill: o.drill === undefined ? 1.2 : o.drill, label: labelA }),
      pad('2', pitch / 2, 0, o.pw || 2.0, o.ph || 2.0, { shape: 'circle', drill: o.drill === undefined ? 1.2 : o.drill, label: labelB })
    ];
    return { pads: pads, pins: (function () { const p = {}; p[labelA] = ['1']; p[labelB] = ['2']; return p; })() };
  }
  const psu12 = twoPin('+', '-', 5.08, 10, 8);
  def('PSU_12V', {
    name: 'Fonte 12 V 2 A (adaptador)', mpn: 'Mean Well GST25A12-P1J', cat: 'power', pkg: 'Plug 5,5 mm',
    w: 10, h: 8, height: 4, pads: psu12.pads, pins: psu12.pins,
    model: { kind: 'vsrc', v: 12, r: 0.08, imax: 2.08 }, desc: 'Fonte externa de bancada 12 V / 2,08 A.'
  });
  const psu5 = twoPin('+', '-', 5.08, 10, 8);
  def('PSU_5V', {
    name: 'Fonte 5 V 3 A (adaptador)', mpn: 'Mean Well GST25A05-P1J', cat: 'power', pkg: 'Plug 5,5 mm',
    w: 10, h: 8, height: 4, pads: psu5.pads, pins: psu5.pins,
    model: { kind: 'vsrc', v: 5, r: 0.06, imax: 3 }, desc: 'Fonte externa 5 V / 3 A.'
  });
  const batt = twoPin('+', '-', 19, 77, 21, { pw: 3, ph: 3, drill: 1.6 });
  def('BATTERY_3S_18650', {
    name: 'Suporte 3×18650 (3S, 11,1 V)', mpn: 'Suporte 18650 3S com fios', cat: 'power', pkg: '77×21',
    w: 77, h: 21, height: 20, pads: batt.pads, pins: batt.pins,
    model: { kind: 'vsrc', v: 11.1, r: 0.18, imax: 3 }, desc: 'Pacote 3S de 18650. Tensão nominal 11,1 V (12,6 V cheia).'
  });
  const solar = twoPin('+', '-', 8, 45, 30);
  def('SOLAR_6V', {
    name: 'Painel solar 6 V 2 W', mpn: 'Painel solar 6V 2W', cat: 'power', pkg: '110×70',
    w: 45, h: 30, height: 2, pads: solar.pads, pins: solar.pins,
    model: { kind: 'vsrc', v: 6.2, r: 2.5, imax: 0.33 }, desc: 'Painel fotovoltaico pequeno para carregamento.'
  });

  const usbPads = [];
  ['A1', 'A12', 'B1', 'B12'].forEach(function (n, i) { usbPads.push(pad(n, -3.6 + i * 2.4, -3.2, 0.9, 1.4, { label: 'GND' })); });
  ['A4', 'A9', 'B4', 'B9'].forEach(function (n, i) { usbPads.push(pad(n, -3.6 + i * 2.4, 3.2, 0.9, 1.4, { label: 'VBUS' })); });
  usbPads.push(pad('A6', -2.5, -1.4, 0.6, 1.0, { label: 'D+' }));
  usbPads.push(pad('B6', 2.5, -1.4, 0.6, 1.0, { label: 'D+' }));
  usbPads.push(pad('A7', -2.5, 0, 0.6, 1.0, { label: 'D-' }));
  usbPads.push(pad('B7', 2.5, 0, 0.6, 1.0, { label: 'D-' }));
  usbPads.push(pad('A5', -1.2, 1.6, 0.6, 1.0, { label: 'CC1' }));
  usbPads.push(pad('B5', 1.2, 1.6, 0.6, 1.0, { label: 'CC2' }));
  def('USB_C_16P', {
    name: 'Conector USB-C 16 pinos', mpn: 'USB-C 16P fêmea SMD', cat: 'power', pkg: 'SMD 9×7,3',
    w: 9, h: 7.3, height: 3.2, pads: usbPads,
    pins: { GND: ['A1', 'A12', 'B1', 'B12'], VBUS: ['A4', 'A9', 'B4', 'B9'], 'D+': ['A6', 'B6'], 'D-': ['A7', 'B7'], CC1: ['A5'], CC2: ['B5'] },
    model: { kind: 'vsrc', v: 5, r: 0.05, imax: 3, usb: true }, desc: 'Receptáculo USB-C. No simulador, fornece 5 V quando o host USB está conectado.'
  });

  const jack = { pads: [], pins: { TIP: ['1'], SLEEVE: ['2'], SWITCH: ['3'] } };
  jack.pads.push(pad('1', -4.2, 0, 2.4, 2.4, { shape: 'circle', drill: 1.3, label: 'TIP' }));
  jack.pads.push(pad('2', 4.2, -1.5, 2.4, 2.4, { shape: 'circle', drill: 1.3, label: 'SLEEVE' }));
  jack.pads.push(pad('3', 4.2, 2.2, 1.8, 1.8, { shape: 'circle', drill: 1.0, label: 'SW' }));
  def('BARREL_JACK', {
    name: 'Jack DC 5,5×2,1 mm', mpn: 'DC-005', cat: 'power', pkg: 'THT 14×9',
    w: 14, h: 9, height: 11, pads: jack.pads, pins: jack.pins, model: { kind: 'connector' },
    desc: 'Conector de alimentação. TIP = positivo, SLEEVE = negativo.'
  });

  const tp = inline(['IN+', 'IN-', 'B+', 'B-', 'OUT+', 'OUT-'], { pitch: 2.54, pw: 1.6, ph: 1.6 });
  def('TP4056_MODULE', {
    name: 'Módulo carregador TP4056 (proteção)', mpn: 'TP4056 1A com DW01', cat: 'power', pkg: 'Módulo 25×19',
    w: 25, h: 19, height: 4, pads: tp.pads, pins: tp.pins,
    model: { kind: 'charger', vin: 5, ichg: 1.0, r: 0.35 }, desc: 'Carrega bateria Li-ion 1S a 1 A com proteção. IN → OUT com queda de 0,3 V.'
  });
  const ldoPads = [
    pad('1', -2.3, 3.4, 1.2, 1.6, { label: 'GND' }), pad('2', 0, 3.4, 1.2, 1.6, { label: 'OUT' }),
    pad('3', 2.3, 3.4, 1.2, 1.6, { label: 'IN' }), pad('4', 0, -2.8, 3.4, 1.9, { label: 'OUT' })
  ];
  def('AMS1117_33', {
    name: 'Regulador LDO AMS1117-3,3', mpn: 'AMS1117-3.3', cat: 'power', pkg: 'SOT-223',
    w: 6.5, h: 7, height: 1.8, pads: ldoPads, pins: { GND: ['1'], OUT: ['2', '4'], IN: ['3'] },
    model: { kind: 'ldo', vout: 3.3, dropout: 1.1, iq: 0.005, imax: 1.0 }, desc: 'LDO 3,3 V / 1 A. Queda mínima ~1,1 V.'
  });
  def('LM7805', {
    name: 'Regulador linear LM7805', mpn: 'LM7805CT', cat: 'power', pkg: 'TO-220',
    w: 10, h: 15, height: 4.5, pads: to220(['IN', 'GND', 'OUT']).pads, pins: to220(['IN', 'GND', 'OUT']).pins,
    model: { kind: 'ldo', vout: 5, dropout: 2.0, iq: 0.005, imax: 1.5 }, desc: 'Regulador 5 V / 1,5 A. Dissipa (Vin−5)×Iout.'
  });
  const mp = inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 2.54, pw: 1.7, ph: 1.7 });
  def('MP1584_MODULE', {
    name: 'Módulo buck MP1584EN 3 A', mpn: 'MP1584EN mini buck', cat: 'power', pkg: 'Módulo 22×17',
    w: 22, h: 17, height: 4, pads: mp.pads, pins: mp.pins,
    model: { kind: 'buck', vout: 5, eff: 0.9, imax: 3, dropout: 1.0 }, desc: 'Buck ajustável 0,8–20 V, até 3 A. Entrada 4,5–28 V.'
  });
  const lm2596 = inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 5.08, pw: 2.4, ph: 2.4 });
  def('LM2596_MODULE', {
    name: 'Módulo buck LM2596 2 A', mpn: 'LM2596S ajustável', cat: 'power', pkg: 'Módulo 43×21',
    w: 43, h: 21, height: 6, pads: lm2596.pads, pins: lm2596.pins,
    model: { kind: 'buck', vout: 5, eff: 0.85, imax: 2, dropout: 1.5 }, desc: 'Buck clássico 3–40 V → 1,25–35 V, 2 A.'
  });
  def('MT3608_MODULE', {
    name: 'Módulo boost MT3608 2 A', mpn: 'MT3608 boost', cat: 'power', pkg: 'Módulo 36×17',
    w: 36, h: 17, height: 5, pads: inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 5.08, pw: 2.4, ph: 2.4 }).pads,
    pins: inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 5.08, pw: 2.4, ph: 2.4 }).pins,
    model: { kind: 'boost', vout: 9, eff: 0.88, imax: 2, minVin: 2 }, desc: 'Step-up 2–24 V → até 28 V, 2 A.'
  });
  const trPads = [
    pad('1', -15, -15, 3, 3, { shape: 'circle', drill: 1.6, label: 'P1' }), pad('2', -15, -10, 3, 3, { shape: 'circle', drill: 1.6, label: 'P2' }),
    pad('3', 15, -15, 3, 3, { shape: 'circle', drill: 1.6, label: 'S1' }), pad('4', 15, -10, 3, 3, { shape: 'circle', drill: 1.6, label: 'S2' })
  ];
  def('TRANSFORMER_12V', {
    name: 'Transformador 12 V 1 A (EI)', mpn: 'Trafo EI 12+12 V 1 A', cat: 'power', pkg: 'EI 50×42',
    w: 50, h: 42, height: 35, pads: trPads, pins: { P1: ['1'], P2: ['2'], S1: ['3'], S2: ['4'] },
    model: { kind: 'transformer', vrms: 12, power: 12, r: 0.6 }, desc: 'Primário 127/220 V (não simulado) e secundário 12 V AC / 1 A.'
  });
  const db = { pads: [], pins: {} };
  [['AC1', -5, -3], ['AC2', -5, 3], ['VP', 5, -3], ['VN', 5, 3]].forEach(function (p, i) {
    db.pads.push(pad(String(i + 1), p[1], p[2], 2.2, 2.2, { shape: 'circle', drill: 1.1, label: p[0] }));
    db.pins[p[0]] = [String(i + 1)];
  });
  def('BRIDGE_DB107', {
    name: 'Ponte retificadora DB107', mpn: 'DB107', cat: 'power', pkg: 'DIP-4 10×15',
    w: 12.4, h: 15, height: 5, pads: db.pads, pins: db.pins,
    model: { kind: 'bridge', vf: 1.1, ron: 0.35 }, desc: 'Retificador 1 A / 1000 V. Saída VP (+) e VN (−).'
  });
  const capE = twoPin('+', '-', 5, 10, 10, { pw: 2.4, ph: 2.4, drill: 1.0 });
  def('CAP_ELEC_1000U', {
    name: 'Capacitor eletrolítico 1000 µF 25 V', mpn: '1000uF/25V radial', cat: 'power', pkg: 'Radial 10×20',
    w: 10, h: 10, height: 20, pads: capE.pads, pins: capE.pins, defaultValue: '1000u',
    model: { kind: 'capacitor' }, desc: 'Filtro de fonte. Polarizado: + no positivo.'
  });
  const capBus = twoPin('+', '-', 7.5, 18, 18, { pw: 3.0, ph: 3.0, drill: 1.2 });
  def('CAP_ELEC_470U_400V', {
    name: 'Capacitor de barramento 470 µF 400 V', mpn: '470uF/400V snap-in', cat: 'power', pkg: 'Snap-in 18×35',
    w: 18, h: 18, height: 35, pads: capBus.pads, pins: capBus.pins, defaultValue: '470u',
    model: { kind: 'capacitor' }, desc: 'Filtro do barramento DC de inversores. Polarizado: + no positivo (VP).'
  });
  const capFilm = twoPin('1', '2', 10.16, 12, 8, { pw: 2.4, ph: 2.4, drill: 1.0 });
  def('CAP_FILM_2U2_450', {
    name: 'Capacitor de poliéster 2,2 µF 450 V', mpn: 'MKP 2,2uF/450V', cat: 'power', pkg: 'THT 18×11',
    w: 18, h: 11, height: 11, pads: capFilm.pads, pins: capFilm.pins, defaultValue: '2u2',
    model: { kind: 'capacitor' }, desc: 'Snubber/desacoplamento do barramento DC em paralelo com o eletrolítico.'
  });
  def('CAP_ELEC_100U', {
    name: 'Capacitor eletrolítico 100 µF 16 V', mpn: '100uF/16V radial', cat: 'power', pkg: 'Radial 6,3×11',
    w: 6.3, h: 6.3, height: 11, pads: twoPin('+', '-', 2.5, 6.3, 6.3, { pw: 1.8, ph: 1.8, drill: 0.8 }).pads,
    pins: twoPin('+', '-', 2.5, 6.3, 6.3).pins, defaultValue: '100u', model: { kind: 'capacitor' }, desc: 'Desacoplamento / filtro.'
  });
  const fuse = twoPin('1', '2', 15, 20, 6, { pw: 2.6, ph: 2.6, drill: 1.2 });
  def('FUSE_5X20', {
    name: 'Porta-fusível 5×20 mm', mpn: 'Porta-fusível THT', cat: 'power', pkg: 'THT 20×6',
    w: 20, h: 6, height: 8, pads: fuse.pads, pins: fuse.pins,
    model: { kind: 'fuse', rating: 2 }, desc: 'Fusível de vidro 5×20. Abre se a corrente exceder 2 A.'
  });
  const screw2 = inline(['1', '2'], { pitch: 5.08, pw: 2.8, ph: 2.8, drill: 1.3 });
  def('SCREW_TERMINAL_2', {
    name: 'Borne parafuso 2 vias 5,08 mm', mpn: 'KF301-2P', cat: 'connector', pkg: 'THT 10×8',
    w: 10, h: 8, height: 8, pads: screw2.pads, pins: screw2.pins, model: { kind: 'connector' }, desc: 'Conector de alimentação / saída.'
  });

  /* --- potência AC/DC, regulação, chaveamento e inversores --- */
  def('AC_SOURCE_220', {
    name: 'Rede AC 220 V / 60 Hz (fonte CA)', mpn: 'Rede elétrica 127/220 V', vendor: 'Concessionária', cat: 'power', pkg: '2 bornes',
    w: 16, h: 10, height: 8, pads: twoPin('L', 'N', 10.16, 16, 10, { pw: 2.8, ph: 2.8, drill: 1.4 }).pads,
    pins: twoPin('L', 'N', 10.16, 16, 10).pins,
    model: { kind: 'ac_source', vrms: 220, freq: 60, r: 0.4 }, desc: 'Fonte CA de bancada 220 V RMS / 60 Hz. L e N. Cuidado: tensão perigosa.'
  });
  def('SIGNAL_GEN', {
    name: 'Gerador de funções 1 kHz (fonte CA)', mpn: 'FG-100B', vendor: 'Bancada', cat: 'power', pkg: '2 bornes',
    w: 18, h: 12, height: 8, pads: twoPin('OUT', 'GND', 10.16, 18, 12, { pw: 2.8, ph: 2.8, drill: 1.2 }).pads,
    pins: twoPin('OUT', 'GND', 10.16, 18, 12).pins,
    model: { kind: 'ac_source', vrms: 1, freq: 1000, r: 50 }, desc: 'Sinal senoidal de bancada: 1 V RMS / 1 kHz, 50 Ω. Para filtros e amplificadores.'
  });
  def('AC_PLUG_3P', {
    name: 'Plugue AC 3 pinos (L/N/PE)', mpn: 'Plugue NBR 14136', vendor: 'Padrão brasileiro', cat: 'connector', pkg: 'NBR 14136',
    w: 18, h: 14, height: 10, pads: inline(['L', 'N', 'PE'], { pitch: 5.08, pw: 2.8, ph: 2.8, drill: 1.4 }).pads,
    pins: inline(['L', 'N', 'PE'], { pitch: 5.08 }).pins, model: { kind: 'connector' },
    desc: 'Entrada de rede com terra. L = fase, N = neutro, PE = proteção.'
  });
  // HLK: os pads físicos são numerados 1..4 na placa, com rótulos AC/AC/+V/-V.
  // Antes os pinos lógicos apontavam para ids 1..4 que não existiam (os pads
  // eram nomeados AC/+V/-V), então o GND não entrava na PCB.
  const hlkPads = function () {
    const arr = inline(['AC', 'AC', '+V', '-V'], { pitch: 5.08, pw: 2.4, ph: 2.4 }).pads;
    arr.forEach(function (p, i) { p.n = String(i + 1); });
    return arr;
  };
  def('HLK_PM01', {
    name: 'Fonte AC-DC HLK-PM01 5 V 3 W', mpn: 'HLK-PM01', vendor: 'Hi-Link', cat: 'power', pkg: 'Módulo 34×20',
    w: 34, h: 20, height: 15, pads: hlkPads(),
    pins: { L: ['1'], N: ['2'], '+5V': ['3'], 'GND': ['4'] },
    model: { kind: 'acdc', vout: 5, imax: 0.6, r: 0.15 }, desc: 'Fonte chaveada isolada 90–264 V AC → 5 V / 600 mA. Substitui trafo + ponte + 7805.'
  });
  def('HLK_PM12', {
    name: 'Fonte AC-DC HLK-PM12 12 V 1 W', mpn: 'HLK-PM12', vendor: 'Hi-Link', cat: 'power', pkg: 'Módulo 34×20',
    w: 34, h: 20, height: 15, pads: hlkPads(),
    pins: { L: ['1'], N: ['2'], '+12V': ['3'], 'GND': ['4'] },
    model: { kind: 'acdc', vout: 12, imax: 0.083, r: 0.4 }, desc: 'Fonte chaveada isolada 12 V / 1 W para drivers de gate e cooler.'
  });
  def('LM7812', {
    name: 'Regulador linear LM7812 12 V / 1 A', mpn: 'LM7812CT', vendor: 'Texas Instruments', cat: 'power', pkg: 'TO-220',
    w: 10.2, h: 15, height: 15, pads: to220(['IN', 'GND', 'OUT']).pads, pins: to220(['IN', 'GND', 'OUT']).pins,
    model: { kind: 'ldo', vout: 12, dropout: 2.0, iq: 0.005, imax: 1.5 }, desc: 'Regulador fixo 12 V. Entrada ≥ 14,5 V; dissipa calor.'
  });
  def('LM317', {
    name: 'Regulador ajustável LM317 1,5 A', mpn: 'LM317T', vendor: 'Texas Instruments', cat: 'power', pkg: 'TO-220',
    w: 10.2, h: 15, height: 15, pads: to220(['IN', 'ADJ', 'OUT']).pads, pins: to220(['IN', 'ADJ', 'OUT']).pins,
    model: { kind: 'ldo', vout: 5, dropout: 3.0, iq: 0.005, imax: 1.5 }, desc: 'Regulador linear ajustável 1,25–37 V. Vout definido pelo divisor ADJ.'
  });
  def('XL4015_MODULE', {
    name: 'Módulo buck XL4015 5 A', mpn: 'XL4015 ajustável', vendor: 'XLSEMI', cat: 'power', pkg: 'Módulo 51×26',
    w: 51, h: 26, height: 6, pads: inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 5.08, pw: 2.4, ph: 2.4 }).pads,
    pins: inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 5.08 }).pins,
    model: { kind: 'buck', vout: 5, eff: 0.88, imax: 5, dropout: 1.2 }, desc: 'Buck 8–36 V → 1,25–32 V, até 5 A. Para motores e LEDs de potência.'
  });
  def('DC_DC_ISOLATED_5V', {
    name: 'DC-DC isolado 5 V / 1 W', mpn: 'B0505S-1W', vendor: 'Mornsun', cat: 'power', pkg: 'SIP-4',
    w: 19.5, h: 10, height: 7, pads: inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 2.54, pw: 1.7, ph: 1.7 }).pads,
    pins: inline(['IN+', 'IN-', 'OUT+', 'OUT-'], { pitch: 2.54 }).pins,
    model: { kind: 'ldo', vout: 5, dropout: 0.5, iq: 0.01, imax: 0.2 }, desc: 'Isola GND de sinal e potência; 5 V → 5 V / 200 mA.'
  });
  def('SSR_25A', {
    name: 'Relé de estado sólido 25 A (AC)', mpn: 'SSR-25DA', vendor: 'Fotek', cat: 'power', pkg: 'Módulo 62×45',
    w: 62, h: 45, height: 24, pads: namedRows(['IN+', 'IN-'], ['OUT1', 'OUT2'], { gap: 30.48, pitch: 7.62, pw: 3.2, ph: 3.2 }).pads,
    pins: namedRows(['IN+', 'IN-'], ['OUT1', 'OUT2'], { gap: 30.48, pitch: 7.62 }).pins,
    model: { kind: 'ssr', vin: 5, iload: 25 }, desc: 'Chaveia cargas AC até 25 A com entrada 3–32 V DC. Zero-cross.'
  });
  def('MOSFET_IRFZ44N', {
    name: 'MOSFET N IRFZ44N 55 V / 49 A', mpn: 'IRFZ44N', vendor: 'Infineon', cat: 'power', pkg: 'TO-220',
    w: 10.2, h: 15, height: 15, pads: to220(['G', 'D', 'S']).pads, pins: to220(['G', 'D', 'S']).pins,
    model: { kind: 'nmos', vth: 2.0, ron: 0.0175, vds: 55, imax: 49 }, desc: 'MOSFET de potência para PWM de motores, LEDs e aquecedores. Precisa de gate driver em alta frequência.'
  });
  def('IGBT_FGA25N120', {
    name: 'IGBT FGA25N120 1200 V / 25 A', mpn: 'FGA25N120ANTD', vendor: 'onsemi', cat: 'power', pkg: 'TO-247',
    w: 15.9, h: 20, height: 20, pads: to220(['G', 'C', 'E']).pads, pins: to220(['G', 'C', 'E']).pins,
    model: { kind: 'igbt', vth: 5.5, ron: 0.08, vces: 1200, imax: 25 }, desc: 'IGBT para inversores e VFD. Gate 15 V, coletor/emissor no barramento DC.'
  });
  def('IR2104_DRIVER', {
    name: 'Driver de gate IR2104 half-bridge', mpn: 'IR2104PBF', vendor: 'Infineon', cat: 'driver', pkg: 'DIP-8',
    w: 10, h: 10.16, height: 4, pads: dip(8, ['VCC', 'IN', 'SD', 'COM', 'LO', 'VS', 'HO', 'VB'], { gap: 7.62 }).pads,
    pins: dip(8, ['VCC', 'IN', 'SD', 'COM', 'LO', 'VS', 'HO', 'VB'], { gap: 7.62 }).pins,
    model: { kind: 'module', vmin: 10, current: 0.003 }, desc: 'Aciona MOSFET/IGBT high-side e low-side com bootstrap. Base de inversores.'
  });
  // IR2110: driver completo de meia ponte com entradas HIN/LIN independentes.
  // É o CI usado no estágio de potência do inversor discreto deste projeto.
  def('IR2110_DRIVER', {
    name: 'Driver de gate IR2110 high/low side', mpn: 'IR2110PBF', vendor: 'Infineon', cat: 'driver', pkg: 'DIP-14',
    w: 13, h: 17.78, height: 4,
    pads: dip(14, ['LO', 'COM', 'VCC', 'NC1', 'VSS', 'SD', 'HIN', 'LIN', 'VDD', 'NC2', 'VS', 'HO', 'VB', 'NC3'], { gap: 15.24 }).pads,
    pins: dip(14, ['LO', 'COM', 'VCC', 'NC1', 'VSS', 'SD', 'HIN', 'LIN', 'VDD', 'NC2', 'VS', 'HO', 'VB', 'NC3'], { gap: 15.24 }).pins,
    model: { kind: 'gate_driver', vmin: 10, vlogic: 3.3, current: 0.004, deadtime: 500 },
    desc: 'Driver de meia ponte 500 V com bootstrap: HIN/LIN 3,3 V, HO/LO 10–20 V, SD desliga. Dead-time interno de ~500 ns.'
  });
  def('VFD_1P5KW', {
    name: 'Inversor de frequência 1,5 kW (VFD)', mpn: 'VFD-M 1,5 kW 220V 1F/3F', vendor: 'Delta / Invt / WEG', cat: 'power', pkg: 'Módulo DIN 142×90',
    w: 142, h: 90, height: 60,
    pads: namedRows(['L', 'N', 'PE', 'U', 'V', 'W'], ['AI1', 'DI1', 'DI2', 'COM', 'A', 'B'], { gap: 50.8, pitch: 7.62, pw: 3.2, ph: 3.2 }).pads,
    pins: namedRows(['L', 'N', 'PE', 'U', 'V', 'W'], ['AI1', 'DI1', 'DI2', 'COM', 'A', 'B'], { gap: 50.8, pitch: 7.62 }).pins,
    model: { kind: 'vfd', vin: 220, vout: 220, pmax: 1500, poles: 4, modbus: true },
    desc: 'Entrada 1F 220 V, saída 3F 0–220 V / 0–400 Hz, controle 0–10 V (AI1), DI1/DI2, RS485 Modbus A/B. Faz rampa, proteção e leitura de corrente.'
  });
  def('AC_MOTOR_3P', {
    name: 'Motor trifásico 0,37 kW 220 V', mpn: 'W22 0,37 kW 4 polos', vendor: 'WEG', cat: 'actuator', pkg: 'Carcaça 71',
    w: 80, h: 60, height: 60,
    pads: namedRows(['U', 'V', 'W', 'PE'], ['', '', '', ''], { gap: 40, pitch: 10.16, pw: 3.2, ph: 3.2 }).pads,
    pins: { U: ['L1'], V: ['L2'], W: ['L3'], PE: ['L4'] },
    model: { kind: 'ac_motor', poles: 4, rpmNom: 1740, vnom: 220, pmax: 370, r: 132 },
    desc: 'Motor de indução trifásico 4 polos. Ligado ao U/V/W do VFD; velocidade = 120·f/polos com escorregamento.'
  });
  def('AC_MOTOR_1P', {
    name: 'Motor monofásico 1/4 CV com capacitor', mpn: 'Motor 1/4 CV 127 V', vendor: 'WEG / Eberle', cat: 'actuator', pkg: 'Carcaça 56',
    w: 60, h: 45, height: 45, pads: inline(['L', 'N', 'CAP'], { pitch: 7.62, pw: 3.2, ph: 3.2 }).pads,
    pins: inline(['L', 'N', 'CAP'], { pitch: 7.62 }).pins,
    model: { kind: 'motor', r: 38, ke: 0.35, inertia: 0.004 }, desc: 'Motor de indução monofásico com capacitor permanente. Gira ao energizar L/N.'
  });
  def('BLDC_MOTOR', {
    name: 'Motor BLDC 48 V 1000 W (hub)', mpn: 'BLDC 48V 1000W', vendor: 'Nine Continent', cat: 'actuator', pkg: 'Aro 26"',
    w: 70, h: 70, height: 30, pads: inline(['+', '-', 'H1', 'H2', 'H3'], { pitch: 5.08, pw: 2.8, ph: 2.8 }).pads,
    pins: inline(['+', '-', 'H1', 'H2', 'H3'], { pitch: 5.08 }).pins,
    model: { kind: 'motor', r: 1.2, ke: 0.09, inertia: 0.02 }, desc: 'Motor brushless com sensores Hall. Use ESC ou controlador FOC.'
  });
  def('ESC_30A', {
    name: 'ESC brushless 30 A com BEC 5 V', mpn: 'SimonK 30A', vendor: 'HobbyKing', cat: 'driver', pkg: 'Módulo 40×25',
    w: 40, h: 25, height: 8, pads: inline(['BAT+', 'BAT-', 'PWM', 'GND', 'A', 'B', 'C'], { pitch: 3.5, pw: 2.0, ph: 2.0 }).pads,
    pins: inline(['BAT+', 'BAT-', 'PWM', 'GND', 'A', 'B', 'C'], { pitch: 3.5 }).pins,
    model: { kind: 'esc', imax: 30, bec: 5 }, desc: 'Controlador de motor BLDC por PWM 50 Hz (1000–2000 µs). BEC 5 V / 2 A.'
  });
  def('BTS7960_MODULE', {
    name: 'Driver BTS7960 43 A (ponte H)', mpn: 'BTS7960B', vendor: 'Infineon', cat: 'driver', pkg: 'Módulo 50×35',
    w: 50, h: 35, height: 10, pads: inline(['VCC', 'GND', 'RPWM', 'LPWM', 'R_EN', 'L_EN', 'BAT+', 'BAT-', 'M+', 'M-'], { pitch: 3.5, pw: 2.0, ph: 2.0 }).pads,
    pins: inline(['VCC', 'GND', 'RPWM', 'LPWM', 'R_EN', 'L_EN', 'BAT+', 'BAT-', 'M+', 'M-'], { pitch: 3.5 }).pins,
    model: { kind: 'hbridge_module', imax: 43, rds: 0.003 }, desc: 'Ponte H de alta corrente 5,5–27 V, 43 A. RPWM/LPWM definem sentido e PWM.'
  });
  def('DRV8871_MODULE', {
    name: 'Driver DRV8871 3,6 A', mpn: 'DRV8871', vendor: 'Texas Instruments', cat: 'driver', pkg: 'Módulo 20×17',
    w: 20, h: 17, height: 6, pads: inline(['VM', 'GND', 'IN1', 'IN2', 'OUT1', 'OUT2'], { pitch: 2.54, pw: 1.8, ph: 1.8 }).pads,
    pins: inline(['VM', 'GND', 'IN1', 'IN2', 'OUT1', 'OUT2'], { pitch: 2.54 }).pins,
    model: { kind: 'hbridge_module', imax: 3.6, rds: 0.13 }, desc: 'Ponte H 6,5–45 V, 3,6 A com proteção de corrente. IN1/IN2 fazem PWM e sentido.'
  });
  const l298 = inline(['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB', 'VCC', 'GND', 'OUT1', 'OUT2', 'OUT3', 'OUT4', '5V'], { pitch: 2.54, pw: 1.8, ph: 1.8 });
  def('L298N_MODULE', {
    name: 'Driver L298N (ponte H dupla 2 A)', mpn: 'L298N módulo', vendor: 'ST', cat: 'driver', pkg: 'Módulo 43×43',
    w: 43, h: 43, height: 27, pads: l298.pads, pins: l298.pins,
    model: { kind: 'motor_driver', rmotor: 0.5, imax: 2, vmin: 5, vmotmax: 35 },
    desc: 'Ponte H dupla 2 A com regulador 5 V. ENA/ENB por PWM e IN1..IN4 definem sentido.'
  });
  def('TB6600_DRIVER', {
    name: 'Driver TB6600 passo a passo 4 A', mpn: 'TB6600', vendor: 'Toshiba', cat: 'driver', pkg: 'Módulo 96×82',
    w: 96, h: 82, height: 25, pads: namedRows(['PUL', 'DIR', 'ENA', '+5V', 'GND'], ['VCC', 'GND', 'A+', 'A-', 'B+', 'B-'], { gap: 60, pitch: 7.62, pw: 3.0, ph: 3.0 }).pads,
    pins: namedRows(['PUL', 'DIR', 'ENA', '+5V', 'GND'], ['VCC', 'GND', 'A+', 'A-', 'B+', 'B-'], { gap: 60, pitch: 7.62 }).pins,
    model: { kind: 'stepper_driver', imax: 4, microstep: 32 }, desc: 'Driver de passo bipolar 9–42 V, 4 A, microstep até 1/32. PUL/DIR/ENA opto-isolados.'
  });
  def('HEATER_12V', {
    name: 'Resistência/aquecedor 12 V 40 W', mpn: 'Cartucho 12V 40W', vendor: 'Genérico industrial', cat: 'actuator', pkg: 'Cartucho 6×20',
    w: 20, h: 12, height: 8, pads: twoPin('+', '-', 5.08, 12, 8, { pw: 2.2, ph: 2.2, drill: 1.0 }).pads,
    pins: twoPin('+', '-', 5.08, 12, 8).pins, model: { kind: 'lamp', r: 3.6 }, desc: 'Aquecedor resistivo 12 V / 40 W (3,6 Ω). Controle por PWM ou SSR.'
  });
  def('PELTIER_TEC1', {
    name: 'Pastilha Peltier TEC1-12706', mpn: 'TEC1-12706', vendor: 'HB Corporation', cat: 'actuator', pkg: '40×40',
    w: 40, h: 40, height: 4, pads: twoPin('+', '-', 15, 40, 40, { pw: 3.2, ph: 3.2, drill: 1.4 }).pads,
    pins: twoPin('+', '-', 15, 40, 40).pins, model: { kind: 'lamp', r: 3.8 }, desc: 'Bomba de calor 12 V / 6 A. Aquece um lado e resfria o outro.'
  });
  def('PUMP_12V', {
    name: 'Bomba d’água 12 V 1,5 A', mpn: 'Bomba diafragma 12V', vendor: 'Seaflo', cat: 'actuator', pkg: 'Módulo 60×40',
    w: 60, h: 40, height: 35, pads: twoPin('+', '-', 7.62, 60, 40, { pw: 3.2, ph: 3.2, drill: 1.4 }).pads,
    pins: twoPin('+', '-', 7.62, 60, 40).pins, model: { kind: 'motor', r: 8, ke: 0.05, inertia: 0.006 }, desc: 'Bomba de diafragma 12 V. Use relé/SSR ou driver com diodo de roda livre.'
  });
  def('SOLENOID_VALVE_12V', {
    name: 'Válvula solenoide 12 V 1/2"', mpn: '2W-025-08', vendor: 'Genérica', cat: 'actuator', pkg: 'Corpo 60×40',
    w: 60, h: 40, height: 40, pads: twoPin('+', '-', 7.62, 60, 40, { pw: 3.2, ph: 3.2, drill: 1.4 }).pads,
    pins: twoPin('+', '-', 7.62, 60, 40).pins, model: { kind: 'inductive_load', r: 24 }, desc: 'Válvula normal fechada 12 V / 0,5 A. Solenoide indutivo: use flyback.'
  });
  def('DIN_TERMINAL_4', {
    name: 'Borne DIN 4 vias 6 mm²', mpn: 'UK-6N', vendor: 'Phoenix Contact', cat: 'connector', pkg: 'DIN 42×8',
    w: 42, h: 8, height: 45, pads: inline(['1', '2', '3', '4'], { pitch: 8.2, pw: 3.2, ph: 3.2, drill: 1.6 }).pads,
    pins: inline(['1', '2', '3', '4'], { pitch: 8.2 }).pins, model: { kind: 'connector' }, desc: 'Borne de trilho DIN para potência e painel elétrico.'
  });

  /* ============================ SENSORES ============================ */
  function module4(vcc, gnd, a, b) {
    return inline([vcc, gnd, a, b], { pitch: 2.54, pw: 1.7, ph: 1.7, y: 0 });
  }
  const bme = module4('VCC', 'GND', 'SCL', 'SDA');
  def('BME280_MODULE', {
    name: 'Módulo BME280 (temp/umid/pressão)', mpn: 'GY-BME280', cat: 'sensor', pkg: 'Módulo 11,5×15',
    w: 11.5, h: 15, height: 3, pads: bme.pads, pins: bme.pins,
    model: { kind: 'sensor', iface: 'i2c', addr: '0x76', measures: ['temperature', 'humidity', 'pressure'], current: 0.001, vmin: 1.71 },
    desc: 'Sensor I2C de temperatura, umidade e pressão. Endereço 0x76 (SDO=GND).'
  });
  def('BMP280_MODULE', {
    name: 'Módulo BMP280 (temp/pressão)', mpn: 'GY-BMP280', cat: 'sensor', pkg: 'Módulo 11,5×15',
    w: 11.5, h: 15, height: 3, pads: module4('VCC', 'GND', 'SCL', 'SDA').pads, pins: module4('VCC', 'GND', 'SCL', 'SDA').pins,
    model: { kind: 'sensor', iface: 'i2c', addr: '0x76', measures: ['temperature', 'pressure'], current: 0.001, vmin: 1.71 },
    desc: 'Versão sem umidade do BME280.'
  });
  const dht = edgeInline(['VCC', 'GND', 'DATA', 'NC'], 15.1, 25.1, { pitch: 2.54, pw: 1.7, ph: 1.7 });
  def('DHT22', {
    name: 'Sensor DHT22 / AM2302', mpn: 'AM2302', cat: 'sensor', pkg: '15,1×25,1',
    w: 15.1, h: 25.1, height: 7.7, pads: dht.pads, pins: dht.pins,
    model: { kind: 'sensor', iface: '1wire', measures: ['temperature', 'humidity'], current: 0.0015, vmin: 3.3 },
    desc: 'Temperatura ±0,5 °C e umidade ±2 %. Protocolo one-wire proprietário.'
  });
  const ds18 = to92(['GND', 'DQ', 'VDD']);
  def('DS18B20', {
    name: 'Sensor DS18B20 TO-92', mpn: 'DS18B20', cat: 'sensor', pkg: 'TO-92',
    w: 4.7, h: 6.2, height: 4, pads: ds18.pads, pins: ds18.pins,
    model: { kind: 'sensor', iface: '1wire', measures: ['temperature'], current: 0.0015, vmin: 3.0 },
    desc: 'Temperatura digital ±0,5 °C em barramento 1-Wire.'
  });
  const ldr = twoPin('1', '2', 3.8, 5, 4, { pw: 1.6, ph: 1.6, drill: 0.8 });
  def('LDR_GL5528', {
    name: 'LDR GL5528 (fotoresistor)', mpn: 'GL5528', cat: 'sensor', pkg: '5 mm',
    w: 5, h: 4, height: 2, pads: ldr.pads, pins: ldr.pins,
    model: { kind: 'ldr', r10: 10000, gamma: 0.7 }, desc: 'Resistência ~10 kΩ a 10 lux; cai para ~1 kΩ no claro.'
  });
  def('NTC_10K', {
    name: 'Termistor NTC 10 kΩ B3950', mpn: 'NTC 10K B3950', cat: 'sensor', pkg: '5 mm',
    w: 5, h: 4, height: 2, pads: twoPin('1', '2', 3.8, 5, 4).pads, pins: twoPin('1', '2', 3.8, 5, 4).pins,
    model: { kind: 'ntc', r25: 10000, beta: 3950 }, desc: 'Termistor NTC para medição de temperatura por divisor de tensão.'
  });
  const pir = inline(['VCC', 'OUT', 'GND'], { pitch: 2.54, pw: 1.7, ph: 1.7 });
  def('PIR_HC_SR501', {
    name: 'Sensor de presença PIR HC-SR501', mpn: 'HC-SR501', cat: 'sensor', pkg: '32×24',
    w: 32, h: 24, height: 18, pads: pir.pads, pins: pir.pins,
    model: { kind: 'sensor', iface: 'digital', output: 'motion', current: 0.05, vmin: 4.5, vout: 3.3 },
    desc: 'Detecção de movimento por infravermelho. Saída digital 3,3 V por 2 s.'
  });
  const sr04 = inline(['VCC', 'TRIG', 'ECHO', 'GND'], { pitch: 2.54, pw: 1.8, ph: 1.8 });
  def('HC_SR04', {
    name: 'Ultrassônico HC-SR04', mpn: 'HC-SR04', cat: 'sensor', pkg: '45×20',
    w: 45, h: 20, height: 15, pads: sr04.pads, pins: sr04.pins,
    model: { kind: 'sensor', iface: 'ultrasonic', output: 'distance', current: 0.003, vmin: 5, vout: 5 },
    desc: 'Mede 2–400 cm. TRIG por 10 µs; ECHO em nível alto proporcional à distância.'
  });
  const mpu = namedRows(['VCC', 'GND', 'SCL', 'SDA'], ['XDA', 'XCL', 'AD0', 'INT'], { gap: 10.16, pitch: 2.54 });
  def('MPU6050_MODULE', {
    name: 'Módulo MPU6050 (acelerômetro/giroscópio)', mpn: 'GY-521', cat: 'sensor', pkg: 'Módulo 21×16',
    w: 21, h: 16, height: 3, pads: mpu.pads, pins: mpu.pins,
    model: { kind: 'sensor', iface: 'i2c', addr: '0x68', measures: ['accel', 'gyro', 'temperature'], current: 0.004, vmin: 3.0 },
    desc: 'IMU 6 eixos I2C, ±2 g / ±250 °/s por padrão.'
  });
  def('MQ2_MODULE', {
    name: 'Sensor de gás/fumaça MQ-2', mpn: 'MQ-2 módulo', cat: 'sensor', pkg: '32×20',
    w: 32, h: 20, height: 15, pads: module4('VCC', 'GND', 'AOUT', 'DOUT').pads, pins: module4('VCC', 'GND', 'AOUT', 'DOUT').pins,
    model: { kind: 'sensor', iface: 'analog', output: 'gas', current: 0.15, vmin: 5 }, desc: 'Gás inflamável e fumaça; saída analógica e comparador digital.'
  });
  def('MQ135_MODULE', {
    name: 'Sensor de qualidade do ar MQ-135', mpn: 'MQ-135 módulo', cat: 'sensor', pkg: '32×20',
    w: 32, h: 20, height: 15, pads: module4('VCC', 'GND', 'AOUT', 'DOUT').pads, pins: module4('VCC', 'GND', 'AOUT', 'DOUT').pins,
    model: { kind: 'sensor', iface: 'analog', output: 'air', current: 0.15, vmin: 5 }, desc: 'Qualidade do ar / CO₂ aproximado (analógico).'
  });
  def('SOIL_MOISTURE', {
    name: 'Sensor de umidade do solo', mpn: 'YL-69 + LM393', cat: 'sensor', pkg: 'Sonda 20×60',
    w: 20, h: 60, height: 8, pads: inline(['VCC', 'GND', 'AOUT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'AOUT'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'analog', output: 'soil', current: 0.005, vmin: 3.3 }, desc: 'Umidade do solo por resistência (analógico).'
  });
  def('RAIN_SENSOR', {
    name: 'Sensor de chuva', mpn: 'FC-37', cat: 'sensor', pkg: '30×20 + placa',
    w: 30, h: 20, height: 3, pads: module4('VCC', 'GND', 'AOUT', 'DOUT').pads, pins: module4('VCC', 'GND', 'AOUT', 'DOUT').pins,
    model: { kind: 'sensor', iface: 'analog', output: 'rain', current: 0.005, vmin: 3.3 }, desc: 'Detecção de água na placa sensora.'
  });
  def('FLAME_SENSOR', {
    name: 'Sensor de chama', mpn: 'KY-026', cat: 'sensor', pkg: '32×14',
    w: 32, h: 14, height: 8, pads: module4('VCC', 'GND', 'AOUT', 'DOUT').pads, pins: module4('VCC', 'GND', 'AOUT', 'DOUT').pins,
    model: { kind: 'sensor', iface: 'analog', output: 'flame', current: 0.005, vmin: 3.3 }, desc: 'Detecção de chama (IR 760–1100 nm).'
  });
  def('ACS712_30A', {
    name: 'Sensor de corrente ACS712 30 A', mpn: 'ACS712ELCTR-30A', cat: 'sensor', pkg: 'SOIC-8 breakout',
    w: 30, h: 15, height: 3, pads: inline(['VCC', 'GND', 'OUT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'OUT'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'analog', output: 'current', current: 0.01, vmin: 5 }, desc: 'Saída 2,5 V + 66 mV/A (30 A). Isolado.'
  });
  const mic = inline(['VCC', 'GND', 'OUT'], { pitch: 2.54, pw: 1.6, ph: 1.6 });
  def('MIC_MAX4466', {
    name: 'Módulo microfone MAX4466', mpn: 'MAX4466 electret amp', cat: 'sensor', pkg: 'Módulo 15×12',
    w: 15, h: 12, height: 3, pads: mic.pads, pins: mic.pins,
    model: { kind: 'mic', gain: 100, current: 0.001, vmin: 2.4 }, desc: 'Microfone eletreto com amplificador ajustável. Saída AC centrada em VCC/2.'
  });
  def('VL53L0X', {
    name: 'Sensor laser ToF VL53L0X', mpn: 'VL53L0X breakout', cat: 'sensor', pkg: 'Módulo 13×18',
    w: 13, h: 18, height: 3, pads: module4('VCC', 'GND', 'SCL', 'SDA').pads, pins: module4('VCC', 'GND', 'SCL', 'SDA').pins,
    model: { kind: 'sensor', iface: 'i2c', addr: '0x29', measures: ['distance'], current: 0.02, vmin: 2.8 }, desc: 'Distância 3 cm–2 m via laser infravermelho (I2C).'
  });
  def('NEO6M_GPS', {
    name: 'Módulo GPS NEO-6M', mpn: 'GY-NEO6MV2', cat: 'sensor', pkg: 'Módulo 25×25',
    w: 25, h: 25, height: 6, pads: inline(['VCC', 'GND', 'TX', 'RX'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'TX', 'RX'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'uart', measures: ['gps'], current: 0.045, vmin: 3.3 }, desc: 'Receptor GPS 9600 bps. Fix simulado com latitude/longitude.'
  });
  def('DS3231_RTC', {
    name: 'Módulo RTC DS3231', mpn: 'DS3231 AT24C32', cat: 'sensor', pkg: 'Módulo 38×22',
    w: 38, h: 22, height: 6, pads: inline(['VCC', 'GND', 'SDA', 'SCL', 'SQW', '32K'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'SDA', 'SCL', 'SQW', '32K'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'i2c', addr: '0x68', measures: ['time'], current: 0.0002, vmin: 2.3 }, desc: 'Relógio de tempo real ±2 ppm com bateria CR2032.'
  });
  def('SOUND_KY038', {
    name: 'Sensor de som KY-038', mpn: 'KY-038', cat: 'sensor', pkg: 'Módulo 30×20',
    w: 30, h: 20, height: 8, pads: module4('VCC', 'GND', 'AOUT', 'DOUT').pads, pins: module4('VCC', 'GND', 'AOUT', 'DOUT').pins,
    model: { kind: 'sensor', iface: 'analog', output: 'sound', current: 0.005, vmin: 3.3 }, desc: 'Microfone + comparador; sensível a palmas e ruído.'
  });
  const tcrt = inline(['VCC', 'GND', 'DOUT', 'AOUT'], { pitch: 2.54, pw: 1.8, ph: 1.8 });
  def('TCRT5000', {
    name: 'Sensor de linha TCRT5000 (reflexivo)', mpn: 'TCRT5000 módulo', cat: 'sensor', pkg: 'Módulo 18×12',
    w: 18, h: 12, height: 7, pads: tcrt.pads, pins: tcrt.pins,
    model: { kind: 'sensor', iface: 'analog', output: 'line', current: 0.02, vmin: 3.3, robot: 'line' },
    desc: 'Emissor IR + fototransistor. AOUT analógico, DOUT com comparador (preto = nível alto).'
  });
  const tcrt3 = inline(['VCC', 'GND', 'L', 'C', 'R'], { pitch: 2.54, pw: 1.7, ph: 1.7 });
  def('TCRT5000_ARRAY3', {
    name: 'Array de linha 3× TCRT5000', mpn: 'Sensor 3 canais', cat: 'sensor', pkg: 'Módulo 42×14',
    w: 42, h: 14, height: 7, pads: tcrt3.pads, pins: tcrt3.pins,
    model: { kind: 'sensor', iface: 'analog', output: 'line3', current: 0.06, vmin: 3.3, robot: 'line' },
    desc: 'Três sensores reflexivos alinhados (esquerda/centro/direita) para seguidor de linha.'
  });
  const tcs = inline(['VCC', 'GND', 'S0', 'S1', 'S2', 'S3', 'OUT'], { pitch: 2.54, pw: 1.7, ph: 1.7 });
  def('TCS3200', {
    name: 'Sensor de cor TCS3200', mpn: 'TCS3200 módulo', cat: 'sensor', pkg: 'Módulo 30×20',
    w: 30, h: 20, height: 10, pads: tcs.pads, pins: tcs.pins,
    model: { kind: 'sensor', iface: 'frequency', output: 'color', current: 0.02, vmin: 2.7, robot: 'color' },
    desc: 'Matriz de fotodiodos com filtros RGB. OUT gera frequência proporcional à cor.'
  });
  const btn = { pads: [pad('1', -3.2, -2.5, 1.6, 1.6, { shape: 'circle', drill: 0.9 }), pad('2', 3.2, -2.5, 1.6, 1.6, { shape: 'circle', drill: 0.9 }), pad('3', -3.2, 2.5, 1.6, 1.6, { shape: 'circle', drill: 0.9 }), pad('4', 3.2, 2.5, 1.6, 1.6, { shape: 'circle', drill: 0.9 })], pins: { 1: ['1', '3'], 2: ['2', '4'] } };
  def('BUTTON_6MM', {
    name: 'Push button 6×6 mm', mpn: 'TS-1088-6x6', cat: 'sensor', pkg: 'THT 6×6',
    w: 8.2, h: 6.6, height: 5, pads: btn.pads, pins: btn.pins,
    model: { kind: 'button', ron: 0.05 }, desc: 'Botão tátil NA. Pinos 1/3 e 2/4 internamente ligados.'
  });
  const pot = { pads: [pad('1', -4.2, 0, 1.8, 1.8, { shape: 'circle', drill: 1.0, label: 'A' }), pad('2', 0, 0, 1.8, 1.8, { shape: 'circle', drill: 1.0, label: 'W' }), pad('3', 4.2, 0, 1.8, 1.8, { shape: 'circle', drill: 1.0, label: 'B' })], pins: { A: ['1'], W: ['2'], B: ['3'] } };
  def('POT_10K', {
    name: 'Potenciômetro 10 kΩ linear', mpn: 'RV09 10K', cat: 'sensor', pkg: 'THT 9,5×6,5',
    w: 10.4, h: 6.5, height: 10, pads: pot.pads, pins: pot.pins,
    model: { kind: 'pot', ohms: 10000 }, desc: 'Ajuste manual. O valor simulado vem do slider de bancada.'
  });
  def('SLIDE_SWITCH', {
    name: 'Chave deslizante SPDT', mpn: 'SS-12D00', cat: 'sensor', pkg: 'THT 8×4',
    w: 8, h: 4, height: 5, pads: { pads: [pad('1', -2.5, 0, 1.4, 1.4, { shape: 'circle', drill: 0.8, label: 'A' }), pad('2', 0, 0, 1.4, 1.4, { shape: 'circle', drill: 0.8, label: 'C' }), pad('3', 2.5, 0, 1.4, 1.4, { shape: 'circle', drill: 0.8, label: 'B' })] }.pads,
    pins: { A: ['1'], C: ['2'], B: ['3'] }, model: { kind: 'switch', ron: 0.05 }, desc: 'Chave liga/desliga de bancada (SPDT).'
  });
  def('REED_SWITCH', {
    name: 'Chave reed (porta/janela)', mpn: 'Reed MKA-10110', cat: 'sensor', pkg: 'THT 20×3',
    w: 20, h: 3, height: 3, pads: twoPin('1', '2', 15, 20, 3, { pw: 1.4, ph: 1.4, drill: 0.8 }).pads,
    pins: twoPin('1', '2', 15, 20, 3).pins, model: { kind: 'button', ron: 0.1 }, desc: 'Contato reed NA acionado por ímã.'
  });

  /* ---------------- sensores I2C / SPI / UART comerciais ---------------- */
  function sensor(id, o) {
    const labels = o.pins || ['VCC', 'GND', 'OUT'];
    const w0 = o.w || Math.max(12, labels.length * 4.2);
    const h0 = o.h || 16;
    const f = edgeInline(labels, w0, h0, { pitch: 2.54, pw: 1.7, ph: 1.7 });
    def(id, {
      name: o.name, mpn: o.mpn || id, vendor: o.vendor || 'Genérico', cat: 'sensor',
      pkg: o.pkg || ('Módulo ' + labels.length + ' pinos'), w: w0,
      h: h0, height: o.height || 3, pads: f.pads, pins: f.pins,
      model: Object.assign({ kind: 'sensor', vmin: 3.3, current: 0.002 }, o.model),
      desc: o.desc || ''
    });
  }
  sensor('SHT31_MODULE', {
    name: 'SHT31-D temperatura/umidade ±2 %', mpn: 'SHT31-DIS', vendor: 'Sensirion', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 15, h: 16, model: { iface: 'i2c', addr: '0x44', measures: ['temperature', 'humidity'], current: 0.0006, vmin: 2.4 },
    desc: 'I2C 0x44. Precisão ±0,3 °C / ±2 % UR, filtro e heater internos.'
  });
  sensor('SHT21_MODULE', {
    name: 'SHT21 temperatura/umidade', mpn: 'SHT21', vendor: 'Sensirion', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 15, h: 16, model: { iface: 'i2c', addr: '0x40', measures: ['temperature', 'humidity'], vmin: 2.1 },
    desc: 'I2C 0x40, ±0,3 °C / ±2 % UR. Compatível com a lib Adafruit_SHT31.'
  });
  sensor('AHT20_MODULE', {
    name: 'AHT20 temperatura/umidade', mpn: 'AHT20', vendor: 'Aosong', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 14, h: 14, model: { iface: 'i2c', addr: '0x38', measures: ['temperature', 'humidity'], vmin: 2.2 },
    desc: 'I2C 0x38, ±0,3 °C / ±2 % UR. Alternativa barata ao SHT31.'
  });
  sensor('BME680_MODULE', {
    name: 'BME680 temp/umid/pressão/gás', mpn: 'BME680', vendor: 'Bosch', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 16, h: 18, model: { iface: 'i2c', addr: '0x77', measures: ['temperature', 'humidity', 'pressure', 'gas'], vmin: 1.71 },
    desc: 'I2C 0x77 (0x76 com SDO=GND). VOC por óxido de estanho; ideal para qualidade de ar.'
  });
  sensor('SCD40_MODULE', {
    name: 'SCD40 CO₂ NDIR 400–2000 ppm', mpn: 'SCD40', vendor: 'Sensirion', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 20, h: 20, model: { iface: 'i2c', addr: '0x62', measures: ['co2', 'temperature', 'humidity'], current: 0.015, vmin: 2.4 },
    desc: 'Sensor fotoacústico de CO₂ com compensação de temperatura e umidade.'
  });
  sensor('CCS811_MODULE', {
    name: 'CCS811 eCO₂/TVOC', mpn: 'CCS811', vendor: 'ams', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 16, h: 16, model: { iface: 'i2c', addr: '0x5A', measures: ['eco2', 'tvoc'], current: 0.03, vmin: 1.8 },
    desc: 'I2C 0x5A, precisa de 48 h de burn-in. Saída eCO₂ 400–8192 ppm.'
  });
  sensor('SGP30_MODULE', {
    name: 'SGP30 TVOC/eCO₂', mpn: 'SGP30', vendor: 'Sensirion', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 16, h: 16, model: { iface: 'i2c', addr: '0x58', measures: ['tvoc', 'eco2'], current: 0.02, vmin: 1.8 },
    desc: 'I2C 0x58, baseline salva em EEPROM para leitura estável.'
  });
  sensor('BH1750_MODULE', {
    name: 'BH1750 lux digital', mpn: 'BH1750FVI', vendor: 'ROHM', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 14, h: 14, model: { iface: 'i2c', addr: '0x23', measures: ['lux'], vmin: 2.4 },
    desc: 'I2C 0x23, 1–65535 lx. ADDR em VCC muda para 0x5C.'
  });
  sensor('TSL2561_MODULE', {
    name: 'TSL2561 lux IR+visível', mpn: 'TSL2561', vendor: 'ams', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 16, h: 14, model: { iface: 'i2c', addr: '0x39', measures: ['lux', 'ir'], vmin: 2.7 },
    desc: 'I2C 0x39, ganho e tempo de integração ajustáveis.'
  });
  sensor('APDS9960_MODULE', {
    name: 'APDS-9960 gestos/cor/proximidade', mpn: 'APDS-9960', vendor: 'Broadcom', pins: ['VCC', 'GND', 'SDA', 'SCL', 'INT'],
    w: 18, h: 14, model: { iface: 'i2c', addr: '0x39', measures: ['lux', 'rgb', 'proximity', 'gesture'], vmin: 2.4 },
    desc: 'I2C 0x39. Detecta direção de gesto e cor RGB sem contato.'
  });
  sensor('MLX90614_MODULE', {
    name: 'MLX90614 termômetro infravermelho', mpn: 'MLX90614ESF', vendor: 'Melexis', pins: ['VCC', 'GND', 'SDA', 'SCL'],
    w: 16, h: 15, model: { iface: 'i2c', addr: '0x5A', measures: ['temperature'], vmin: 3.0 },
    desc: 'I2C 0x5A. Mede objeto −70…380 °C sem encostar (SMBus).'
  });
  sensor('TMP102_MODULE', {
    name: 'TMP102 temperatura I2C', mpn: 'TMP102', vendor: 'Texas Instruments', pins: ['VCC', 'GND', 'SDA', 'SCL', 'ALT'],
    w: 12, h: 12, model: { iface: 'i2c', addr: '0x48', measures: ['temperature'], vmin: 1.4, current: 0.00001 },
    desc: 'I2C 0x48, ±0,5 °C, 1,4–3,6 V. Baixíssimo consumo.'
  });
  sensor('MAX31865_PT100', {
    name: 'MAX31865 interface PT100/PT1000', mpn: 'MAX31865', vendor: 'Maxim', pins: ['VCC', 'GND', 'SCK', 'MOSI', 'MISO', 'CS'],
    w: 30, h: 18, model: { iface: 'spi', measures: ['temperature'], vmin: 3.0, current: 0.002 },
    desc: 'SPI. PT100 de 3 ou 4 fios com compensação de cabo. Precisão industrial ±0,5 °C.'
  });
  sensor('MAX6675_THERMO', {
    name: 'MAX6675 termopar K', mpn: 'MAX6675', vendor: 'Maxim', pins: ['VCC', 'GND', 'SCK', 'CS', 'SO'],
    w: 28, h: 16, model: { iface: 'spi', measures: ['temperature'], vmin: 3.0 },
    desc: 'SPI, termopar tipo K 0–1024 °C. Junção fria compensada internamente.'
  });
  sensor('HX711_LOADCELL', {
    name: 'HX711 célula de carga 24 bits', mpn: 'HX711', vendor: 'Avia Semiconductor', pins: ['VCC', 'GND', 'DT', 'SCK', 'E+', 'E-', 'A+', 'A-'],
    w: 22, h: 18, model: { iface: 'gpio', measures: ['weight'], vmin: 2.7, current: 0.0015 },
    desc: 'ADC 24 bits para balanças. DT/SCK por GPIO; excitação E+/E− para a célula.'
  });
  sensor('INA219_MODULE', {
    name: 'INA219 tensão/corrente I2C', mpn: 'INA219', vendor: 'Texas Instruments', pins: ['VCC', 'GND', 'SDA', 'SCL', 'VIN+', 'VIN-'],
    w: 18, h: 16, model: { iface: 'i2c', addr: '0x40', measures: ['voltage', 'current'], vmin: 3.0 },
    desc: 'I2C 0x40, 0–26 V e ±3,2 A com shunt de 0,1 Ω. Alta precisão.'
  });
  sensor('INA226_MODULE', {
    name: 'INA226 tensão/corrente 36 V', mpn: 'INA226', vendor: 'Texas Instruments', pins: ['VCC', 'GND', 'SDA', 'SCL', 'VIN+', 'VIN-'],
    w: 18, h: 16, model: { iface: 'i2c', addr: '0x40', measures: ['voltage', 'current', 'power'], vmin: 2.7 },
    desc: 'I2C 0x40, barramento até 36 V e corrente até 20 A com shunt externo.'
  });
  sensor('ZMPT101B_MODULE', {
    name: 'Sensor de tensão AC ZMPT101B', mpn: 'ZMPT101B', vendor: 'Qingxian', pins: ['VCC', 'GND', 'OUT'],
    w: 49, h: 20, model: { iface: 'analog', output: 'acvoltage', measures: ['voltage'], vmin: 3.3 },
    desc: 'Transformador de tensão + amplificador opamp. Saída centrada em VCC/2, escala ajustável até 250 V AC.'
  });
  sensor('SCT013_30A', {
    name: 'Transformador de corrente SCT-013 30 A', mpn: 'SCT-013-030', vendor: 'YHDC', pins: ['OUT', 'GND'],
    pinsLabel: true, w: 30, h: 25, model: { iface: 'analog', output: 'accurent', measures: ['current'], vmin: 3.3 },
    desc: 'TC não invasivo 30 A / 1 V. Ligar com resistor de burden 33 Ω e viés VCC/2.'
  });
  sensor('YF_S201_FLOW', {
    name: 'Sensor de fluxo de água YF-S201', mpn: 'YF-S201', vendor: 'Sea', pins: ['VCC', 'GND', 'OUT'],
    w: 58, h: 35, model: { iface: 'pulse', output: 'flow', measures: ['flow'], vmin: 4.5 },
    desc: '1–30 L/min, 450 pulsos por litro. Saída em coletor aberto.'
  });
  sensor('WATER_LEVEL_CAP', {
    name: 'Sensor de nível capacitivo', mpn: 'Nível capacitivo 3,3 V', vendor: 'DFRobot', pins: ['VCC', 'GND', 'OUT'],
    w: 20, h: 62, model: { iface: 'analog', output: 'level', measures: ['level'], vmin: 3.3 },
    desc: 'Leitura sem contato elétrico com a água. Correção de umidade do ar embutida.'
  });
  sensor('SW420_VIBRATION', {
    name: 'Sensor de vibração SW-420', mpn: 'SW-420', vendor: 'Generic', pins: ['VCC', 'GND', 'DOUT'],
    w: 22, h: 16, model: { iface: 'digital', output: 'vibration', vmin: 3.3 },
    desc: 'Contato de mola; DOUT pulsa com vibração. Ajuste pelo trimpot.'
  });
  sensor('SW520D_TILT', {
    name: 'Sensor de inclinação SW-520D', mpn: 'SW-520D', vendor: 'Generic', pins: ['VCC', 'GND', 'DOUT'],
    w: 18, h: 14, model: { iface: 'digital', output: 'tilt', vmin: 3.3 },
    desc: 'Esfera condutora interna; muda de estado ao inclinar ~30°.'
  });
  const hall = to92(['VCC', 'GND', 'OUT']);
  def('A3144_HALL', {
    name: 'Sensor Hall A3144 (TO-92)', mpn: 'A3144EUA', vendor: 'Allegro', cat: 'sensor', pkg: 'TO-92',
    w: 4.7, h: 6.2, height: 4, pads: hall.pads, pins: hall.pins,
    model: { kind: 'sensor', iface: 'digital', output: 'magnetic', vmin: 4.5, vout: 5, current: 0.005 },
    desc: 'Chave Hall unipolar em coletor aberto. Conta ímãs de rodas/passos.'
  });
  sensor('TTP223_TOUCH', {
    name: 'Sensor de toque TTP223', mpn: 'TTP223B', vendor: 'Tontek', pins: ['VCC', 'GND', 'OUT'],
    w: 14, h: 11, model: { iface: 'digital', output: 'touch', vmin: 2.0 },
    desc: 'Capacitivo com autocalibração. Saída CMOS ativa em alto.'
  });
  sensor('ROTARY_ENCODER_KY040', {
    name: 'Encoder rotativo KY-040 com botão', mpn: 'KY-040', vendor: 'Generic', pins: ['CLK', 'DT', 'SW', 'VCC', 'GND'],
    w: 24, h: 18, model: { iface: 'gpio', measures: ['angle', 'button'], vmin: 3.3 },
    desc: '20 passos por volta, botão com pull-up. Use interrupções em CLK e DT.'
  });
  sensor('KEYPAD_4X4', {
    name: 'Teclado numérico 4×4', mpn: 'Matriz 4×4', vendor: 'Generic', pins: ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'],
    w: 69, h: 77, model: { iface: 'gpio', keys: 16, vmin: 3.3 },
    desc: 'Matriz 4 linhas × 4 colunas (0–9, *, #, A–D). Varredura por GPIO.'
  });
  sensor('KEYPAD_4X3', {
    name: 'Teclado numérico 4×3', mpn: 'Matriz 4×3', vendor: 'Generic', pins: ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3'],
    w: 69, h: 77, model: { iface: 'gpio', keys: 12, vmin: 3.3 },
    desc: 'Teclado 0–9, * e #. 7 pinos para varredura.'
  });
  sensor('NFC_RC522', {
    name: 'RFID/NFC RC522 13,56 MHz', mpn: 'MFRC522', vendor: 'NXP', pins: ['VCC', 'GND', 'SCK', 'MOSI', 'MISO', 'CS', 'RST', 'IRQ'],
    w: 40, h: 42, model: { iface: 'spi', addr: '0x28', measures: ['nfc_uid', 'nfc_block'], vmin: 3.3 },
    desc: 'SPI. Lê cartões MIFARE Classic/NTAG e grava blocos. Tag simulada com UID e dados.'
  });
  sensor('NFC_PN532', {
    name: 'NFC PN532 I2C/UART 13,56 MHz', mpn: 'PN532', vendor: 'NXP', pins: ['VCC', 'GND', 'SDA', 'SCL', 'IRQ', 'RSTO'],
    w: 40, h: 40, model: { iface: 'i2c', addr: '0x24', measures: ['nfc_uid', 'nfc_block'], vmin: 3.3 },
    desc: 'Leitor NFC/RFID com EMV e peer-to-peer. DIP seleciona I2C, SPI ou UART (0x24 em I2C).'
  });
  sensor('LASER_5MW', {
    name: 'Diodo laser 650 nm 5 mW', mpn: 'KY-008 / laser 5mW', vendor: 'Generic', pins: ['A', 'K'],
    w: 12, h: 8, model: { kind: 'laser', vf: 2.4, imax: 0.03, wl: 650 }, desc: 'Módulo laser vermelho 5 mW. Alimente com 3–5 V e resistor de 100 Ω. Feixe reto de 650 nm.'
  });
  sensor('LASER_RX_LDR', {
    name: 'Receptor de laser (LDR + comparador)', mpn: 'Módulo LDR receptáculo', vendor: 'Generic', pins: ['VCC', 'GND', 'AOUT', 'DOUT'],
    w: 20, h: 14, model: { iface: 'analog', output: 'light', vout: 3.3, vmin: 3.3 },
    desc: 'Coloque na direção do feixe laser. Detecta interrupção do feixe para contagem/barreira.'
  });
  sensor('RCWL0516_RADAR', {
    name: 'Radar de movimento RCWL-0516', mpn: 'RCWL-0516', vendor: 'Generic', pins: ['VCC', 'GND', 'OUT', 'CDS'],
    w: 36, h: 24, model: { iface: 'digital', output: 'motion', vmin: 4, vout: 3.3 },
    desc: 'Detecção por Doppler em 3,2 GHz, atravessa paredes finas. Alcance 5–7 m.'
  });
  sensor('HC_SR505_PIR', {
    name: 'PIR mini HC-SR505', mpn: 'HC-SR505', vendor: 'Generic', pins: ['VCC', 'OUT', 'GND'],
    w: 20, h: 16, model: { iface: 'digital', output: 'motion', vmin: 4.5, vout: 3.3 },
    desc: 'PIR compacto com sensibilidade fixa, pulso de 8 s.'
  });
  sensor('AM312_PIR', {
    name: 'PIR AM312 baixo consumo', mpn: 'AM312', vendor: 'Generic', pins: ['VCC', 'OUT', 'GND'],
    w: 12, h: 12, model: { iface: 'digital', output: 'motion', vmin: 2.7, vout: 3.3, current: 0.0001 },
    desc: 'Sensível a 3,3 V, 2 µA em repouso. Ideal para bateria.'
  });
  sensor('VL53L1X_MODULE', {
    name: 'VL53L1X ToF laser 4 m', mpn: 'VL53L1X', vendor: 'STMicroelectronics', pins: ['VCC', 'GND', 'SDA', 'SCL', 'XSHUT'],
    w: 16, h: 16, model: { iface: 'i2c', addr: '0x29', measures: ['distance'], current: 0.018, vmin: 2.6 },
    desc: 'I2C 0x29, 4 m e 50 Hz. XSHUT permite vários sensores no mesmo barramento.'
  });
  sensor('TFMINI_LIDAR', {
    name: 'LiDAR TFmini 12 m UART', mpn: 'TFmini-S', vendor: 'Benewake', pins: ['VCC', 'GND', 'TX', 'RX'],
    w: 34, h: 20, model: { iface: 'uart', baud: 115200, measures: ['distance'], vmin: 5 },
    desc: 'LiDAR UART 115200 bps, 0,1–12 m, 100 Hz. Frame 0x59 0x59 com distância e força.'
  });
  sensor('JSN_SR04T', {
    name: 'Ultrassônico à prova d’água JSN-SR04T', mpn: 'JSN-SR04T', vendor: 'JSN', pins: ['VCC', 'TRIG', 'ECHO', 'GND'],
    w: 40, h: 24, model: { iface: 'ultrasonic', output: 'distance', vmin: 5, vout: 5 },
    desc: 'Sensor selado 25–450 cm para tanques e chuva. Mesma temporização do HC-SR04.'
  });
  sensor('PMSA003_PM', {
    name: 'Sensor de partículas PMS5003', mpn: 'PMS5003', vendor: 'Plantower', pins: ['VCC', 'GND', 'TX', 'RX'],
    w: 38, h: 30, model: { iface: 'uart', baud: 9600, measures: ['pm1', 'pm2_5', 'pm10'], vmin: 5, current: 0.1 },
    desc: 'Material particulado PM1/PM2,5/PM10 por laser. UART 9600 com frames de 32 bytes.'
  });
  sensor('MHZ19B_CO2', {
    name: 'MH-Z19B CO₂ NDIR UART', mpn: 'MH-Z19B', vendor: 'Winsen', pins: ['VCC', 'GND', 'TX', 'RX'],
    w: 34, h: 20, model: { iface: 'uart', baud: 9600, measures: ['co2'], vmin: 5, current: 0.1 },
    desc: 'CO₂ 0–5000 ppm por UART 9600. Comando 0xFF 0x01 0x86 com checksum.'
  });
  sensor('MICS6814_GAS', {
    name: 'MICS-6814 CO/NO₂/NH₃ analógico', mpn: 'MICS-6814', vendor: 'SGX Sensortech', pins: ['VCC', 'GND', 'CO', 'NO2', 'NH3'],
    w: 26, h: 18, model: { iface: 'analog', output: 'gas', measures: ['co', 'no2', 'nh3'], vmin: 4.9, current: 0.03 },
    desc: 'Três sensores MEMS em um chip: monóxido, dióxido de nitrogênio e amônia.'
  });
  const MQ_INFO = [
    ['MQ3', 'álcool/etanol', 'MQ-3', 'Álcool, etanol e vapores orgânicos.'],
    ['MQ4', 'gás natural/metano', 'MQ-4', 'Metano e GLP; alta sensibilidade a CH₄.'],
    ['MQ5', 'GLP/gás de cozinha', 'MQ-5', 'GLP, metano e propano.'],
    ['MQ6', 'butano/LPG', 'MQ-6', 'Butano, propano e LPG.'],
    ['MQ7', 'monóxido de carbono', 'MQ-7', 'CO de 20–2000 ppm com ciclo de aquecimento.'],
    ['MQ8', 'hidrogênio', 'MQ-8', 'H₂ de 100–10000 ppm.'],
    ['MQ9', 'CO/gás inflamável', 'MQ-9', 'Monóxido e inflamáveis.'],
    ['MQ136', 'ácido sulfídrico', 'MQ-136', 'H₂S e compostos de enxofre.'],
    ['MQ137', 'amônia', 'MQ-137', 'NH₃ para ambientes industriais e aviários.'],
    ['MQ138', 'solventes/VOC', 'MQ-138', 'Benzeno, álcool, acetona e tolueno.']
  ];
  MQ_INFO.forEach(function (g) {
    sensor(g[0] + '_MODULE', {
      name: 'Sensor de gás ' + g[1] + ' ' + g[0], mpn: g[2] + ' módulo', vendor: 'Winsen',
      pins: ['VCC', 'GND', 'AOUT', 'DOUT'], w: 32, h: 20, height: 15,
      model: { iface: 'analog', output: 'gas', vmin: 5, current: 0.15, gas: g[0] },
      desc: g[3] + ' Aquecedor 5 V; AOUT para ADC e DOUT com comparador ajustável.'
    });
  });

  /* ============================ ATUADORES ============================ */
  function led5(color) {
    const c = { red: 'red', green: 'green', blue: 'blue', yellow: 'yellow', white: 'white' }[color] || 'red';
    return { pads: [pad('1', -1.27, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'A' }), pad('2', 1.27, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'K' })], pins: { A: ['1'], K: ['2'] } };
  }
  def('LED_5MM', {
    name: 'LED 5 mm difuso', mpn: 'LED 5mm 20mA', cat: 'actuator', pkg: 'THT 5 mm',
    w: 5, h: 5, height: 8.6, pads: led5('red').pads, pins: led5('red').pins,
    model: { kind: 'led', iMax: 0.025 }, defaultValue: 'red', desc: 'LED indicador. Escolha a cor no campo color (red/green/blue/yellow/white).'
  });
  const ledSmd = chip(2.0, 1.25, 1.0, 1.4, 1.9);
  const ledSmdPads = ledSmd.pads.map(function (p, i) { p.label = i === 0 ? 'A' : 'K'; return p; });
  def('LED_0805', {
    name: 'LED SMD 0805', mpn: 'LED 0805', cat: 'actuator', pkg: '0805',
    w: 2.0, h: 1.25, height: 0.8, pads: ledSmdPads, pins: { A: ['1'], K: ['2'] },
    model: { kind: 'led', iMax: 0.02 }, defaultValue: 'green', desc: 'LED SMD 0805 para sinalização.'
  });
  const rgb = { pads: [], pins: { R: ['1'], G: ['2'], B: ['3'], K: ['4'] } };
  ['R', 'G', 'B', 'K'].forEach(function (l, i) { rgb.pads.push(pad(String(i + 1), (i - 1.5) * 2.54, 0, 1.5, 1.5, { shape: 'circle', drill: 0.9, label: l })); });
  def('RGB_LED_5MM', {
    name: 'LED RGB 5 mm cátodo comum', mpn: 'LED RGB 5mm CA', cat: 'actuator', pkg: 'THT 5 mm',
    w: 9.3, h: 5, height: 8.6, pads: rgb.pads, pins: rgb.pins,
    model: { kind: 'rgb_led', iMax: 0.02 }, desc: 'LED RGB de 4 pinos, cátodo comum.'
  });
  const ws = { pads: [pad('1', 0, 2.5, 1.6, 1.0, { label: 'VDD' }), pad('2', -2.5, 0, 1.0, 1.6, { label: 'DOUT' }), pad('3', 0, -2.5, 1.6, 1.0, { label: 'GND' }), pad('4', 2.5, 0, 1.0, 1.6, { label: 'DIN' })], pins: { VDD: ['1'], DOUT: ['2'], GND: ['3'], DIN: ['4'] } };
  def('WS2812B_5050', {
    name: 'LED endereçável WS2812B 5050', mpn: 'WS2812B', cat: 'actuator', pkg: '5050',
    w: 5, h: 5, height: 1.6, pads: ws.pads, pins: ws.pins,
    model: { kind: 'ws2812', current: 0.06 }, desc: 'LED RGB endereçável com driver integrado. Consome até 60 mA no branco.'
  });
  def('BUZZER_12MM', {
    name: 'Buzzer ativo 5 V 12 mm', mpn: 'Buzzer ativo 12V? 5V', cat: 'actuator', pkg: 'THT 12 mm',
    w: 12, h: 9.5, height: 9.5, pads: twoPin('+', '-', 5, 12, 9.5, { pw: 1.8, ph: 1.8, drill: 0.9 }).pads,
    pins: twoPin('+', '-', 5, 12, 9.5).pins, model: { kind: 'buzzer', r: 110, freq: 2400 }, desc: 'Buzzer ativo: apita ao receber tensão (2–5 V).'
  });
  def('SPEAKER_8R', {
    name: 'Alto-falante 8 Ω 3 W', mpn: 'Speaker 8Ω 3W 40mm', cat: 'actuator', pkg: '40×40',
    w: 40, h: 40, height: 12, pads: twoPin('+', '-', 10, 40, 40, { pw: 2.2, ph: 2.2, drill: 1.0 }).pads,
    pins: twoPin('+', '-', 10, 40, 40).pins, model: { kind: 'speaker', r: 8 }, desc: 'Alto-falante para áudio amplificado (PAM8403 / LM386).'
  });
  def('DC_MOTOR_TT', {
    name: 'Motor DC TT 6 V (gear motor)', mpn: 'TT motor 1:48', cat: 'actuator', pkg: '70×22',
    w: 70, h: 22, height: 18, pads: twoPin('+', '-', 5, 70, 22, { pw: 2.0, ph: 2.0, drill: 1.0 }).pads,
    pins: twoPin('+', '-', 5, 70, 22).pins,
    model: { kind: 'motor', r: 6.0, ke: 0.28, kv: 200, stallI: 1.8, inertia: 0.0015 }, desc: 'Motor com redução ~1:48: ~200 rpm a 6 V, 1,8 A de stall.'
  });
  def('DC_MOTOR_12V', {
    name: 'Motor DC 12 V 3000 rpm', mpn: 'RS-555 12V', cat: 'actuator', pkg: 'Ø36×57',
    w: 36, h: 36, height: 57, pads: twoPin('+', '-', 5, 36, 36, { pw: 2.2, ph: 2.2, drill: 1.0 }).pads,
    pins: twoPin('+', '-', 5, 36, 36).pins,
    model: { kind: 'motor', r: 2.2, ke: 0.036, kv: 2200, stallI: 5.5, inertia: 0.001 }, desc: 'Motor 12 V de alto giro. Use driver com corrente ≥ 5 A.'
  });
  def('SERVO_SG90', {
    name: 'Servo SG90 9 g', mpn: 'SG90', cat: 'actuator', pkg: '22,8×12,2',
    w: 22.8, h: 12.2, height: 22.5, pads: inline(['PWM', 'VCC', 'GND'], { pitch: 2.54, pw: 1.5, ph: 1.5 }).pads,
    pins: inline(['PWM', 'VCC', 'GND'], { pitch: 2.54, pw: 1.5, ph: 1.5 }).pins,
    model: { kind: 'servo', current: 0.15, idle: 0.01, vmin: 4.8 }, desc: 'Servo 180°, 4,8–6 V. Pulso 1–2 ms.'
  });
  def('STEPPER_28BYJ48', {
    name: 'Motor de passo 28BYJ-48 + ULN2003', mpn: '28BYJ-48 5V', cat: 'actuator', pkg: '28×28',
    w: 28, h: 28, height: 20, pads: inline(['IN1', 'IN2', 'IN3', 'IN4', 'VCC'], { pitch: 2.54, pw: 1.5, ph: 1.5 }).pads,
    pins: inline(['IN1', 'IN2', 'IN3', 'IN4', 'VCC'], { pitch: 2.54, pw: 1.5, ph: 1.5 }).pins,
    model: { kind: 'stepper', current: 0.2, stepDeg: 0.0879 }, desc: 'Motor de passo 5 V com driver ULN2003 integrado (placa).'
  });
  def('NEMA17', {
    name: 'Motor de passo NEMA17 1,7 A', mpn: '17HS4401', cat: 'actuator', pkg: '42×42',
    w: 42, h: 42, height: 40, pads: inline(['1A', '1B', '2A', '2B'], { pitch: 2.54, pw: 1.7, ph: 1.7 }).pads,
    pins: inline(['1A', '1B', '2A', '2B'], { pitch: 2.54, pw: 1.7, ph: 1.7 }).pins,
    model: { kind: 'stepper', current: 1.7, stepDeg: 1.8 }, desc: 'NEMA17 1,7 A, 1,8°/passo. Requer A4988/DRV8825.'
  });
  def('FAN_40MM', {
    name: 'Cooler 40 mm 5 V', mpn: 'Fan 4010 5V', cat: 'actuator', pkg: '40×40×10',
    w: 40, h: 40, height: 10, pads: twoPin('+', '-', 5, 40, 40, { pw: 1.8, ph: 1.8, drill: 0.9 }).pads,
    pins: twoPin('+', '-', 5, 40, 40).pins, model: { kind: 'fan', r: 45, current: 0.12 }, desc: 'Ventoinha 5 V / 0,12 A. Gira ao ser energizada.'
  });
  def('FAN_12V_40MM', {
    name: 'Cooler 40 mm 12 V (dissipador)', mpn: 'Fan 4010 12V', cat: 'actuator', pkg: '40×40×10',
    w: 40, h: 40, height: 10, pads: twoPin('+', '-', 5, 40, 40, { pw: 1.8, ph: 1.8, drill: 0.9 }).pads,
    pins: twoPin('+', '-', 5, 40, 40).pins, model: { kind: 'fan', r: 120, current: 0.1 }, desc: 'Ventoinha 12 V / 100 mA para o dissipador do estágio de potência.'
  });
  def('LAMP_12V', {
    name: 'Lâmpada 12 V 5 W', mpn: 'Lâmpada G4 12V 5W', cat: 'actuator', pkg: '20×20',
    w: 20, h: 20, height: 10, pads: twoPin('1', '2', 5, 20, 20, { pw: 2.0, ph: 2.0, drill: 1.0 }).pads,
    pins: twoPin('1', '2', 5, 20, 20).pins, model: { kind: 'lamp', r: 28.8, current: 0.42 }, desc: 'Lâmpada halógena 12 V 5 W (~417 mA).'
  });
  def('SOLENOID_12V', {
    name: 'Solenoide 12 V 1 A', mpn: 'Solenoide JF-0530B', cat: 'actuator', pkg: '25×25',
    w: 25, h: 25, height: 30, pads: twoPin('+', '-', 5, 25, 25, { pw: 2.0, ph: 2.0, drill: 1.0 }).pads,
    pins: twoPin('+', '-', 5, 25, 25).pins, model: { kind: 'inductive_load', r: 12, l: 0.05 }, desc: 'Solenoide / válvula. Use diodo de roda livre.'
  });
  const relayPads = [], relayPins = { VCC: [], GND: [], IN: [], COM: [], NO: [], NC: [] };
  [['VCC', -22, -7.5], ['GND', -22, 0], ['IN', -22, 7.5]].forEach(function (p, i) {
    relayPads.push(pad('L' + i, p[1], p[2], 1.6, 1.6, { shape: 'circle', drill: 1.0, label: p[0] }));
    relayPins[p[0]].push('L' + i);
  });
  [['COM', 22, -7.5], ['NO', 22, 0], ['NC', 22, 7.5]].forEach(function (p, i) {
    relayPads.push(pad('R' + i, p[1], p[2], 2.6, 2.6, { shape: 'circle', drill: 1.4, label: p[0] }));
    relayPins[p[0]].push('R' + i);
  });
  def('RELAY_MODULE_5V', {
    name: 'Módulo relé 5 V 10 A (1 canal)', mpn: 'SRD-05VDC-SL-C módulo', cat: 'actuator', pkg: 'Módulo 50×26',
    w: 50, h: 26, height: 20, pads: relayPads, pins: relayPins,
    model: { kind: 'relay', coil: 0.07, current: 0.005, activeLow: true, vmin: 4.5 }, desc: 'Relé 10 A com transistor, diodo de roda livre e optoacoplador. IN ativo em LOW.'
  });
  def('VIBRATION_MOTOR', {
    name: 'Motor de vibração 3 V', mpn: 'Motor vibração 3V', cat: 'actuator', pkg: '10×6',
    w: 10, h: 6, height: 4, pads: twoPin('+', '-', 3, 10, 6, { pw: 1.2, ph: 1.2, drill: 0.7 }).pads,
    pins: twoPin('+', '-', 3, 10, 6).pins, model: { kind: 'motor', r: 12, ke: 0.08, kv: 3000, stallI: 0.25, inertia: 0.0001 }, desc: 'Motor coin para haptic feedback.'
  });
  const oled = edgeInline(['GND', 'VCC', 'SCL', 'SDA'], 27, 27, { pitch: 2.54, pw: 1.6, ph: 1.6 });
  def('OLED_SSD1306', {
    name: 'Display OLED 0,96" SSD1306 I2C', mpn: 'OLED 128×64 I2C', cat: 'display', pkg: 'Módulo 27×27',
    w: 27, h: 27, height: 4, pads: oled.pads, pins: oled.pins,
    model: { kind: 'display', iface: 'i2c', addr: '0x3C', current: 0.02, vmin: 3.0, w: 128, h: 64, kindName: 'oled' },
    desc: 'Display monocromático 128×64 via I2C. Use OLED.print(x, y, texto).'
  });
  def('LCD1602_I2C', {
    name: 'LCD 16×2 com backpack I2C', mpn: 'LCD1602 + PCF8574', cat: 'display', pkg: '80×36',
    w: 80, h: 36, height: 12, pads: edgeInline(['GND', 'VCC', 'SDA', 'SCL'], 80, 36, { pitch: 2.54, pw: 1.6, ph: 1.6 }).pads,
    pins: edgeInline(['GND', 'VCC', 'SDA', 'SCL'], 80, 36, { pitch: 2.54, pw: 1.6, ph: 1.6 }).pins,
    model: { kind: 'display', iface: 'i2c', addr: '0x27', current: 0.03, vmin: 4.5, w: 16, h: 2, kindName: 'lcd' },
    desc: 'LCD de caracteres. Use LCD.print(linha, texto) ou LCD.setCursor + LCD.print.'
  });
  def('TFT_ST7735', {
    name: 'Display TFT 1,8" ST7735 SPI', mpn: 'ST7735 128×160', cat: 'display', pkg: '34×47',
    w: 34, h: 47, height: 4, pads: edgeInline(['VCC', 'GND', 'CS', 'RESET', 'DC', 'MOSI', 'SCK', 'LED'], 34, 47, { pitch: 2.54, pw: 1.5, ph: 1.5 }).pads,
    pins: edgeInline(['VCC', 'GND', 'CS', 'RESET', 'DC', 'MOSI', 'SCK', 'LED'], 34, 47, { pitch: 2.54, pw: 1.5, ph: 1.5 }).pins,
    model: { kind: 'display', iface: 'spi', current: 0.03, vmin: 3.3, w: 128, h: 160, kindName: 'tft' }, desc: 'TFT colorido SPI 128×160.'
  });

  /* ============================ DRIVERS E CIs ============================ */
  const tb = namedRows(
    ['VM', 'VCC', 'GND', 'STBY', 'AIN1', 'AIN2', 'PWMA', 'AO1'],
    ['AO2', 'BIN1', 'BIN2', 'PWMB', 'BO1', 'BO2', 'GND', 'NC'],
    { gap: 17.78, pitch: 2.54, pw: 1.7, ph: 1.7 }
  );
  def('TB6612FNG_MODULE', {
    name: 'Driver de motor TB6612FNG', mpn: 'TB6612FNG breakout', cat: 'driver', pkg: 'Módulo 20×18',
    w: 20.8, h: 19.6, height: 4, pads: tb.pads, pins: tb.pins,
    model: { kind: 'motor_driver', rmotor: 0.5, imax: 1.2, vmin: 4.5 }, desc: 'Ponte H dupla 1,2 A contínuo (3 A pico). STBY alto habilita.'
  });
  const l293 = dip(16, ['EN1', 'IN1', 'OUT1', 'GND', 'GND', 'OUT2', 'IN2', 'VCC2', 'EN2', 'IN3', 'OUT3', 'GND', 'GND', 'OUT4', 'IN4', 'VCC1']);
  def('L293D', {
    name: 'Ponte H L293D (DIP-16)', mpn: 'L293D', cat: 'driver', pkg: 'DIP-16',
    w: 10, h: 20.32, height: 5, pads: l293.pads, pins: l293.pins,
    model: { kind: 'motor_driver', rmotor: 1.8, imax: 0.6, vmin: 4.5 }, desc: 'Ponte H dupla 600 mA com diodos internos.'
  });
  const uln = dip(16, ['IN1', 'IN2', 'IN3', 'IN4', 'IN5', 'IN6', 'IN7', 'GND', 'COM', 'OUT7', 'OUT6', 'OUT5', 'OUT4', 'OUT3', 'OUT2', 'OUT1']);
  def('ULN2003', {
    name: 'Driver Darlington ULN2003', mpn: 'ULN2003A', cat: 'driver', pkg: 'DIP-16',
    w: 10, h: 20.32, height: 5, pads: uln.pads, pins: uln.pins,
    model: { kind: 'darlington', channels: 7, isink: 0.5 }, desc: '7 saídas open-collector de 500 mA. Ideal para relés, motores de passo e lâmpadas.'
  });
  const a4988 = namedRows(['EN', 'MS1', 'MS2', 'MS3', 'RST', 'SLP', 'STEP', 'DIR'], ['VMOT', 'GND', '2B', '2A', '1A', '1B', 'VDD', 'GND'], { gap: 15.24 });
  def('A4988_MODULE', {
    name: 'Driver de passo A4988', mpn: 'A4988 Pololu', cat: 'driver', pkg: 'Módulo 15,5×20,5',
    w: 16.2, h: 20.5, height: 4, pads: a4988.pads, pins: a4988.pins,
    model: { kind: 'stepper_driver', imax: 2, rmotor: 0.5 }, desc: 'Driver bipolar até 2 A com microstepping. Requer dissipador.'
  });
  def('DRV8825_MODULE', {
    name: 'Driver de passo DRV8825', mpn: 'DRV8825 Pololu', cat: 'driver', pkg: 'Módulo 15,5×20,5',
    w: 16.2, h: 20.5, height: 4, pads: namedRows(['EN', 'MS1', 'MS2', 'MS3', 'RST', 'SLP', 'STEP', 'DIR'], ['VMOT', 'GND', 'B2', 'B1', 'A1', 'A2', 'VDD', 'GND'], { gap: 15.24 }).pads,
    pins: namedRows(['EN', 'MS1', 'MS2', 'MS3', 'RST', 'SLP', 'STEP', 'DIR'], ['VMOT', 'GND', 'B2', 'B1', 'A1', 'A2', 'VDD', 'GND'], { gap: 15.24 }).pins,
    model: { kind: 'stepper_driver', imax: 2.5, rmotor: 0.4 }, desc: 'Driver bipolar 2,5 A, 1/32 microstep.'
  });
  const sr = dip(16, ['QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND', 'QH2', 'SRCLR', 'SRCLK', 'RCLK', 'OE', 'SER', 'QA', 'VCC']);
  def('74HC595', {
    name: 'Shift register 74HC595', mpn: 'SN74HC595N', cat: 'driver', pkg: 'DIP-16',
    w: 10, h: 20.32, height: 5, pads: sr.pads, pins: sr.pins,
    model: { kind: 'shift_register', channels: 8 }, desc: '8 saídas seriais-paralelas com latch. Expande GPIOs.'
  });
  const pcf = dip(16, ['A0', 'A1', 'A2', 'P0', 'P1', 'P2', 'P3', 'GND', 'P4', 'P5', 'P6', 'P7', 'INT', 'SCL', 'SDA', 'VDD']);
  def('PCF8574', {
    name: 'Expansor I2C PCF8574', mpn: 'PCF8574P', cat: 'driver', pkg: 'DIP-16',
    w: 10, h: 20.32, height: 5, pads: pcf.pads, pins: pcf.pins,
    model: { kind: 'io_expander', addr: '0x20' }, desc: '8 GPIOs extras por I2C.'
  });
  def('ADS1115_MODULE', {
    name: 'ADC ADS1115 16 bits', mpn: 'ADS1115 breakout', cat: 'driver', pkg: 'Módulo 15×12',
    w: 15, h: 12, height: 3, pads: inline(['VCC', 'GND', 'SCL', 'SDA', 'ADDR', 'ALRT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'SCL', 'SDA', 'ADDR', 'ALRT'], { pitch: 2.54 }).pins,
    model: { kind: 'adc_external', addr: '0x48', bits: 16 }, desc: 'ADC 4 canais 16 bits I2C com PGA.'
  });
  const ne555 = dip(8, ['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THR', 'DIS', 'VCC']);
  def('NE555', {
    name: 'Timer NE555', mpn: 'NE555P', cat: 'driver', pkg: 'DIP-8',
    w: 10, h: 10.16, height: 5, pads: ne555.pads, pins: ne555.pins,
    model: { kind: 'timer555' }, desc: 'Timer analógico. Modo astável gera onda quadrada em OUT.'
  });
  def('LM358', {
    name: 'Amplificador operacional LM358', mpn: 'LM358P', cat: 'driver', pkg: 'DIP-8',
    w: 10, h: 10.16, height: 5, pads: dip(8, ['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC']).pads,
    pins: dip(8, ['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC']).pins,
    model: { kind: 'opamp', gain: 100000, rout: 50 }, desc: 'Op-amp duplo single-supply. Modelo ideal com clipping nos trilhos.'
  });
  def('LM386', {
    name: 'Amplificador de áudio LM386', mpn: 'LM386N-1', cat: 'driver', pkg: 'DIP-8',
    w: 10, h: 10.16, height: 5, pads: dip(8, ['GAIN', 'IN-', 'IN+', 'GND', 'OUT', 'VCC', 'BYPASS', 'GAIN2']).pads,
    pins: dip(8, ['GAIN', 'IN-', 'IN+', 'GND', 'OUT', 'VCC', 'BYPASS', 'GAIN2']).pins,
    model: { kind: 'audio_amp', gain: 20, rout: 4, imax: 0.5 }, desc: 'Amp de áudio 325 mW em 8 Ω com 5 V. Ganho 20–200.'
  });
  const pam = namedRows(['VCC', 'GND', 'L_IN', 'R_IN'], ['L_OUT+', 'L_OUT-', 'R_OUT+', 'R_OUT-'], { gap: 15.24 });
  def('PAM8403', {
    name: 'Amplificador PAM8403 3 W', mpn: 'PAM8403 módulo', cat: 'driver', pkg: 'Módulo 21×15',
    w: 21, h: 15, height: 3, pads: pam.pads, pins: pam.pins,
    model: { kind: 'audio_amp', gain: 24, rout: 4, imax: 0.8, stereo: true }, desc: 'Amplificador classe D estéreo 2×3 W em 5 V.'
  });
  def('PC817', {
    name: 'Optoacoplador PC817', mpn: 'PC817', cat: 'driver', pkg: 'DIP-4',
    w: 9.5, h: 5.2, height: 4, pads: dip(4, ['A', 'K', 'E', 'C']).pads, pins: dip(4, ['A', 'K', 'E', 'C']).pins,
    model: { kind: 'optocoupler', ctr: 0.5 }, desc: 'Isolação galvânica 5 kV entre LED e fototransistor.'
  });
  def('MAX7219', {
    name: 'Driver de display MAX7219', mpn: 'MAX7219CNG', cat: 'driver', pkg: 'DIP-24',
    w: 10, h: 30.48, height: 5,
    pads: dip(24, ['DIN', 'DIG0', 'DIG1', 'DIG2', 'DIG3', 'DIG4', 'DIG5', 'DIG6', 'DIG7', 'SEGD', 'SEGDP', 'SEGC', 'GND', 'SEGB', 'SEGA', 'SEGF', 'SEGG', 'SEGE', 'V+', 'ISET', 'CS', 'CLK', 'LOAD', 'DOUT']).pads,
    pins: dip(24, ['DIN', 'DIG0', 'DIG1', 'DIG2', 'DIG3', 'DIG4', 'DIG5', 'DIG6', 'DIG7', 'SEGD', 'SEGDP', 'SEGC', 'GND', 'SEGB', 'SEGA', 'SEGF', 'SEGG', 'SEGE', 'V+', 'ISET', 'CS', 'CLK', 'LOAD', 'DOUT']).pins,
    model: { kind: 'display_driver' }, desc: 'Multiplexa até 8 displays de 7 segmentos via SPI.'
  });
  def('CH340_UART', {
    name: 'Conversor USB-Serial CH340C', mpn: 'CH340C módulo', cat: 'driver', pkg: 'Módulo 15×10',
    w: 15, h: 10, height: 3, pads: inline(['VCC', 'GND', 'TX', 'RX'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'TX', 'RX'], { pitch: 2.54 }).pins,
    model: { kind: 'usb_uart', current: 0.02 }, desc: 'Ponte USB ↔ UART 3,3/5 V para programar e monitorar.'
  });

  /* ============================ COMUNICAÇÃO ============================ */
  const nrf = namedRows(['GND', 'VCC', 'CE', 'CSN'], ['SCK', 'MOSI', 'MISO', 'IRQ'], { gap: 10.16 });
  def('NRF24L01', {
    name: 'Rádio NRF24L01+ 2,4 GHz', mpn: 'NRF24L01+PA+LNA', cat: 'comm', pkg: 'Módulo 15×29',
    w: 15, h: 29, height: 3, pads: nrf.pads, pins: nrf.pins,
    model: { kind: 'radio', current: 0.014, txCurrent: 0.115, band: '2.4GHz' }, desc: 'Transceptor 2,4 GHz até 2 Mbps. Use 10–100 µF no VCC.'
  });
  const lora = namedRows(['GND', '3V3', 'RESET', 'DIO0', 'DIO1'], ['NSS', 'SCK', 'MOSI', 'MISO', 'GND'], { gap: 15.24 });
  def('LORA_SX1278', {
    name: 'Rádio LoRa SX1278 433 MHz', mpn: 'Ra-02 SX1278', cat: 'comm', pkg: 'Módulo 17×17',
    w: 17, h: 17, height: 3, pads: lora.pads, pins: lora.pins,
    model: { kind: 'radio', current: 0.012, txCurrent: 0.12, band: '433MHz' }, desc: 'LoRa 433 MHz, alcance de km com antena adequada.'
  });
  def('HC05_BT', {
    name: 'Bluetooth HC-05', mpn: 'HC-05 6 pinos', cat: 'comm', pkg: 'Módulo 27×13',
    w: 27, h: 13, height: 3, pads: inline(['VCC', 'GND', 'TXD', 'RXD', 'STATE', 'EN'], { pitch: 2.54, pw: 1.5, ph: 1.5 }).pads,
    pins: inline(['VCC', 'GND', 'TXD', 'RXD', 'STATE', 'EN'], { pitch: 2.54, pw: 1.5, ph: 1.5 }).pins,
    model: { kind: 'bt', current: 0.04, vmin: 3.6 }, desc: 'Serial Bluetooth SPP 2,0+EDR.'
  });
  def('SIM800L', {
    name: 'Módulo GSM/GPRS SIM800L', mpn: 'SIM800L', cat: 'comm', pkg: 'Módulo 25×23',
    w: 25, h: 23, height: 3, pads: inline(['VCC', 'GND', 'TXD', 'RXD', 'RST'], { pitch: 2.54, pw: 1.8, ph: 1.8 }).pads,
    pins: inline(['VCC', 'GND', 'TXD', 'RXD', 'RST'], { pitch: 2.54, pw: 1.8, ph: 1.8 }).pins,
    model: { kind: 'gsm', current: 0.05, txCurrent: 2, vmin: 3.4 }, desc: 'GSM/GPRS quad-band. Picos de 2 A na transmissão.'
  });
  def('MICROSD_MODULE', {
    name: 'Módulo cartão microSD', mpn: 'MicroSD SPI module', cat: 'comm', pkg: 'Módulo 24×18',
    w: 24, h: 18, height: 3, pads: inline(['VCC', 'GND', 'CS', 'MOSI', 'SCK', 'MISO'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'CS', 'MOSI', 'SCK', 'MISO'], { pitch: 2.54 }).pins,
    model: { kind: 'sdcard', current: 0.05, vmin: 2.7 }, desc: 'Leitor microSD via SPI (3,3 V).'
  });
  def('W5500_ETH', {
    name: 'Módulo Ethernet W5500', mpn: 'W5500 Lite', cat: 'comm', pkg: 'Módulo 55×28',
    w: 55, h: 28, height: 6, pads: namedRows(['VCC', 'GND', 'MOSI', 'MISO', 'SCK'], ['SCS', 'INT', 'RST', '3V3', 'GND'], { gap: 20.32 }).pads,
    pins: namedRows(['VCC', 'GND', 'MOSI', 'MISO', 'SCK'], ['SCS', 'INT', 'RST', '3V3', 'GND'], { gap: 20.32 }).pins,
    model: { kind: 'ethernet', current: 0.13, vmin: 3.0, ip: '192.168.1.50' }, desc: 'Controlador Ethernet SPI com PHY e RJ45 integrados.'
  });
  def('ENC28J60_ETH', {
    name: 'Módulo Ethernet ENC28J60', mpn: 'ENC28J60 módulo', cat: 'comm', pkg: 'Módulo 50×28',
    w: 50, h: 28, height: 6, pads: namedRows(['VCC', 'GND', 'MOSI', 'MISO', 'SCK'], ['CS', 'INT', 'RST', 'NC', 'GND'], { gap: 20.32 }).pads,
    pins: namedRows(['VCC', 'GND', 'MOSI', 'MISO', 'SCK'], ['CS', 'INT', 'RST', 'NC', 'GND'], { gap: 20.32 }).pins,
    model: { kind: 'ethernet', current: 0.16, vmin: 3.0, ip: '192.168.1.51' }, desc: 'Ethernet 10 Mbps SPI (3,3 V).'
  });
  def('RJ45_JACK', {
    name: 'Conector RJ45 com transformador', mpn: 'HR911105A', cat: 'comm', pkg: 'THT 21×16',
    w: 21, h: 16, height: 13,
    pads: inline(['TX+', 'TX-', 'RX+', 'RX-', 'LED1', 'LED2'], { pitch: 2.54, pw: 1.8, ph: 1.8 }).pads,
    pins: inline(['TX+', 'TX-', 'RX+', 'RX-', 'LED1', 'LED2'], { pitch: 2.54, pw: 1.8, ph: 1.8 }).pins,
    model: { kind: 'connector' }, desc: 'Jack Ethernet com transformador de isolamento e LEDs.'
  });
  def('HEADER_4', {
    name: 'Barra de pinos 1×4 2,54 mm', mpn: 'Header 1×4', cat: 'connector', pkg: 'THT 1×4',
    w: 10.16, h: 2.54, height: 8.5, pads: inline(['1', '2', '3', '4'], { pitch: 2.54 }).pads, pins: inline(['1', '2', '3', '4'], { pitch: 2.54 }).pins,
    model: { kind: 'connector' }, desc: 'Barra de pinos macho.'
  });
  def('JST_XH_2', {
    name: 'Conector JST-XH 2 vias', mpn: 'JST-XH 2P', cat: 'connector', pkg: 'THT 2,5 mm',
    w: 7, h: 6, height: 7, pads: inline(['1', '2'], { pitch: 2.5, pw: 1.4, ph: 1.4 }).pads, pins: inline(['1', '2'], { pitch: 2.5, pw: 1.4, ph: 1.4 }).pins,
    model: { kind: 'connector' }, desc: 'Conector de alimentação/sinal com trava.'
  });
  def('AUDIO_JACK_35', {
    name: 'Jack de áudio P2 3,5 mm', mpn: 'PJ-320A', cat: 'connector', pkg: 'THT 12×6',
    w: 12, h: 6, height: 5, pads: { pads: [pad('1', -3.5, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'L' }), pad('2', 0, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'R' }), pad('3', 3.5, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'GND' })] }.pads,
    pins: { L: ['1'], R: ['2'], GND: ['3'] }, model: { kind: 'connector' }, desc: 'Saída/entrada de áudio estéreo.'
  });

  /* ============================ PASSIVOS / DISCRETOS ============================ */
  const r0805 = chip(2.0, 1.25, 1.0, 1.4, 1.9);
  def('R0805', {
    name: 'Resistor SMD 0805', mpn: 'RC0805', cat: 'passive', pkg: '0805',
    w: 2.0, h: 1.25, height: 0.6, pads: r0805.pads, pins: r0805.pins,
    defaultValue: '1k', model: { kind: 'resistor' }, desc: 'Resistor 1/8 W. Informe o valor em ohms (ex.: 220, 4k7, 10k).'
  });
  const r0603 = chip(1.6, 0.8, 0.8, 0.95, 1.5);
  def('R0603', {
    name: 'Resistor SMD 0603', mpn: 'RC0603', cat: 'passive', pkg: '0603',
    w: 1.6, h: 0.8, height: 0.5, pads: r0603.pads, pins: r0603.pins,
    defaultValue: '10k', model: { kind: 'resistor' }, desc: 'Resistor 1/10 W.'
  });
  const r2512 = chip(6.3, 3.2, 1.8, 3.0, 5.6);
  def('R2512', {
    name: 'Resistor de potência SMD 2512', mpn: 'RC2512 1W', cat: 'passive', pkg: '2512',
    w: 6.3, h: 3.2, height: 0.7, pads: r2512.pads, pins: r2512.pins,
    defaultValue: '0.1', model: { kind: 'resistor', power: 1 }, desc: 'Resistor 1 W para sensoriamento de corrente.'
  });
  const c0805 = chip(2.0, 1.25, 1.0, 1.4, 1.9);
  def('C0805', {
    name: 'Capacitor cerâmico SMD 0805', mpn: 'GRM21', cat: 'passive', pkg: '0805',
    w: 2.0, h: 1.25, height: 0.9, pads: c0805.pads, pins: c0805.pins,
    defaultValue: '100n', model: { kind: 'capacitor' }, desc: 'Desacoplamento. Valor em farads com sufixo (100n, 10u, 22p).'
  });
  const ind = chip(6.0, 6.0, 2.2, 3.0, 4.0);
  def('IND_10UH', {
    name: 'Indutor 10 µH 3 A', mpn: 'CDRH62 100', cat: 'passive', pkg: 'SMD 6×6',
    w: 6, h: 6, height: 4.5, pads: ind.pads, pins: ind.pins,
    defaultValue: '10u', model: { kind: 'inductor' }, desc: 'Indutor para filtros de fonte / buck.'
  });
  const d4148 = chip(4.0, 2.0, 1.6, 1.8, 7.6, 0.8);
  const d4148Pads = d4148.pads.map(function (p, i) { p.label = i === 0 ? 'K' : 'A'; return p; });
  def('D_1N4148', {
    name: 'Diodo 1N4148', mpn: '1N4148', cat: 'passive', pkg: 'DO-35',
    w: 4, h: 2, height: 2, pads: d4148Pads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'diode', is: 2.5e-9, n: 1.75, vf: 0.7, imax: 0.2 }, desc: 'Diodo de sinal rápido 100 V / 200 mA.'
  });
  const d4007 = chip(5.0, 2.6, 1.8, 2.2, 10, 0.9);
  const d4007Pads = d4007.pads.map(function (p, i) { p.label = i === 0 ? 'K' : 'A'; return p; });
  def('D_1N4007', {
    name: 'Diodo retificador 1N4007', mpn: '1N4007', cat: 'passive', pkg: 'DO-41',
    w: 5, h: 2.6, height: 2.6, pads: d4007Pads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'diode', is: 5e-9, n: 1.8, vf: 0.85, imax: 1 }, desc: 'Retificador 1000 V / 1 A. Roda livre em relés.'
  });
  const ss34 = chip(4.3, 2.6, 1.6, 2.2, 4.4);
  const ss34Pads = ss34.pads.map(function (p, i) { p.label = i === 0 ? 'K' : 'A'; return p; });
  def('D_SS34', {
    name: 'Diodo Schottky SS34', mpn: 'SS34', cat: 'passive', pkg: 'SMA',
    w: 4.3, h: 2.6, height: 2.2, pads: ss34Pads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'diode', is: 5e-6, n: 1.25, vf: 0.45, imax: 3 }, desc: 'Schottky 40 V / 3 A, baixa queda (0,45 V).'
  });
  const zener = chip(4.0, 2.0, 1.6, 1.8, 7.6, 0.8);
  const zenerPads = zener.pads.map(function (p, i) { p.label = i === 0 ? 'K' : 'A'; return p; });
  def('D_ZENER_5V1', {
    name: 'Diodo Zener 5,1 V 500 mW', mpn: '1N4733A', cat: 'passive', pkg: 'DO-41',
    w: 4, h: 2, height: 2, pads: zenerPads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'zener', vz: 5.1, is: 5e-9 }, desc: 'Regulação/proteção em 5,1 V.'
  });
  def('Q_2N2222', {
    name: 'Transistor NPN 2N2222A', mpn: '2N2222A', cat: 'passive', pkg: 'TO-92',
    w: 4.5, h: 6.2, height: 4.2, pads: to92(['E', 'B', 'C']).pads, pins: to92(['E', 'B', 'C']).pins,
    model: { kind: 'npn', beta: 180, vbe: 0.68, vsat: 0.2 }, desc: 'NPN 40 V / 800 mA para chaveamento de relés, LEDs e buzzers.'
  });
  def('Q_BC547', {
    name: 'Transistor NPN BC547', mpn: 'BC547B', cat: 'passive', pkg: 'TO-92',
    w: 4.5, h: 6.2, height: 4.2, pads: to92(['C', 'B', 'E']).pads, pins: to92(['C', 'B', 'E']).pins,
    model: { kind: 'npn', beta: 300, vbe: 0.66, vsat: 0.15 }, desc: 'NPN 45 V / 100 mA de baixo ruído.'
  });
  const irl = to220(['G', 'D', 'S']);
  def('Q_IRLZ44N', {
    name: 'MOSFET N IRLZ44N (logic level)', mpn: 'IRLZ44N', cat: 'passive', pkg: 'TO-220',
    w: 10, h: 15, height: 4.5, pads: irl.pads, pins: irl.pins,
    model: { kind: 'nmos', vth: 1.6, ron: 0.022, vds: 55, imax: 47 }, desc: 'MOSFET 55 V / 47 A com Rds(on) 22 mΩ em 4 V. Ideal para PWM de potência.'
  });
  def('Q_AO3400', {
    name: 'MOSFET N AO3400', mpn: 'AO3400A', cat: 'passive', pkg: 'SOT-23',
    w: 3, h: 3, height: 1.2, pads: sot23(['G', 'S', 'D']).pads, pins: sot23(['G', 'S', 'D']).pins,
    model: { kind: 'nmos', vth: 1.1, ron: 0.028, vds: 30, imax: 5.7 }, desc: 'MOSFET SMD 30 V / 5,7 A para cargas pequenas.'
  });
  const trim = { pads: [pad('1', -5, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'A' }), pad('2', 0, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'W' }), pad('3', 5, 0, 1.6, 1.6, { shape: 'circle', drill: 0.9, label: 'B' })], pins: { A: ['1'], W: ['2'], B: ['3'] } };
  def('TRIMPOT_3296', {
    name: 'Trimpot 3296W 10 kΩ', mpn: '3296W-1-103', cat: 'passive', pkg: 'THT 9,5×4,8',
    w: 12, h: 4.8, height: 10, pads: trim.pads, pins: trim.pins,
    model: { kind: 'pot', ohms: 10000 }, desc: 'Potenciômetro de precisão multivoltas. Valor pelo slider de bancada.'
  });
  const hdr8 = inline(['1', '2', '3', '4', '5', '6', '7', '8'], { pitch: 2.54 });
  def('HEADER_8', {
    name: 'Barra de pinos 1×8 2,54 mm', mpn: 'Header 1×8', cat: 'connector', pkg: 'THT 1×8',
    w: 20.32, h: 2.54, height: 8.5, pads: hdr8.pads, pins: hdr8.pins, model: { kind: 'connector' }, desc: 'Barra de pinos macho.'
  });
  def('NET_TIE', {
    name: 'Ponto de união de GND (net tie)', mpn: 'Net tie SMD 0805', cat: 'passive', pkg: '0805',
    w: 2, h: 1.25, height: 0.6, pads: chip(2, 1.25, 1.0, 1.4, 1.9).pads, pins: { A: ['1'], B: ['2'] },
    model: { kind: 'resistor', fixed: 0.001 }, desc: 'Une GND analógico e digital em um único ponto (0 Ω).'
  });
  // Símbolos de esquema: não têm footprint, servem para o usuário criar o
  // terra ou uma etiqueta de rede manualmente e depois ligar os pinos a eles.
  def('GND_TERM', {
    name: 'Terminal GND (símbolo)', mpn: 'GND', cat: 'connector', pkg: 'símbolo',
    w: 6, h: 4, height: 0, pads: [], pins: { '1': ['1'] },
    model: { kind: 'gnd_term' }, schematicOnly: true, defaultValue: 'GND',
    desc: 'Símbolo de terra criado pelo editor. Ligue os pinos a ele pelo modo fio; a PCB usa o plano/trilha de GND.'
  });
  def('NET_LABEL', {
    name: 'Etiqueta de rede (nome)', mpn: 'LABEL', cat: 'connector', pkg: 'símbolo',
    w: 8, h: 4, height: 0, pads: [], pins: { '1': ['1'] },
    model: { kind: 'net_term' }, schematicOnly: true, defaultValue: 'VCC',
    desc: 'Etiqueta com nome de rede (VCC, SDA, 3V3...). Duas etiquetas com o mesmo nome ficam ligadas sem precisar de fio entre elas.'
  });

  /* --- mais discretos comerciais: resistores, capacitores, indutores, semicondutores --- */
  const r1206 = chip(3.2, 1.6, 1.5, 1.8, 2.6);
  def('R1206', {
    name: 'Resistor SMD 1206', mpn: 'RC1206', cat: 'passive', pkg: '1206',
    w: 3.2, h: 1.6, height: 0.7, pads: r1206.pads, pins: r1206.pins,
    defaultValue: '4k7', model: { kind: 'resistor', power: 0.25 }, desc: 'Resistor 1/4 W. Valor em ohms.'
  });
  const rAxial = twoPin('1', '2', 10, 10, 3.2, { pw: 1.6, ph: 1.6, drill: 0.8 });
  def('R_THT_1_4W', {
    name: 'Resistor axial 1/4 W (THT)', mpn: 'CFR-25JB', cat: 'passive', pkg: 'Axial 10×3,2',
    w: 10, h: 3.2, height: 3.2, pads: rAxial.pads, pins: rAxial.pins,
    defaultValue: '10k', model: { kind: 'resistor', power: 0.25 }, desc: 'Resistor de furo passante para protoboard/placa perfurada.'
  });
  const rShunt = chip(6.3, 3.2, 1.8, 3.0, 5.6);
  def('R_SHUNT_0R01', {
    name: 'Shunt 0,01 Ω 5 W', mpn: 'PBV-R010', cat: 'passive', pkg: 'SMD 2512',
    w: 6.3, h: 3.2, height: 0.8, pads: rShunt.pads, pins: rShunt.pins,
    defaultValue: '0.01', model: { kind: 'resistor', power: 5 }, desc: 'Resistor de sensoriamento de corrente (10 mΩ).'
  });
  const c0402 = chip(1.0, 0.5, 0.6, 0.7, 0.9);
  def('C0402', {
    name: 'Capacitor cerâmico SMD 0402', mpn: 'GRM155', cat: 'passive', pkg: '0402',
    w: 1.0, h: 0.5, height: 0.5, pads: c0402.pads, pins: c0402.pins,
    defaultValue: '100n', model: { kind: 'capacitor' }, desc: 'Desacoplamento de alta frequência. Valor em farads (100n, 22p).'
  });
  const c1206 = chip(3.2, 1.6, 1.4, 1.8, 2.6);
  def('C1206', {
    name: 'Capacitor cerâmico SMD 1206', mpn: 'GRM31', cat: 'passive', pkg: '1206',
    w: 3.2, h: 1.6, height: 1.0, pads: c1206.pads, pins: c1206.pins,
    defaultValue: '1u', model: { kind: 'capacitor' }, desc: 'Filtro/desacoplamento 50 V.'
  });
  const capElec10 = twoPin('+', '-', 2.5, 4, 4, { pw: 1.6, ph: 1.6, drill: 0.8 });
  def('CAP_ELEC_10U', {
    name: 'Capacitor eletrolítico 10 µF 25 V', mpn: '10uF/25V radial', cat: 'passive', pkg: 'Radial 4×7',
    w: 4, h: 4, height: 7, pads: capElec10.pads, pins: capElec10.pins,
    defaultValue: '10u', model: { kind: 'capacitor' }, desc: 'Polarizado: + no positivo. Filtro de alimentação/RC.'
  });
  const capElec470 = twoPin('+', '-', 5, 8, 8, { pw: 2.4, ph: 2.4, drill: 1.0 });
  def('CAP_ELEC_470U', {
    name: 'Capacitor eletrolítico 470 µF 25 V', mpn: '470uF/25V radial', cat: 'passive', pkg: 'Radial 8×12',
    w: 8, h: 8, height: 12, pads: capElec470.pads, pins: capElec470.pins,
    defaultValue: '470u', model: { kind: 'capacitor' }, desc: 'Reservatório de energia em fontes lineares/buck.'
  });
  const capTan = chip(3.5, 2.8, 1.8, 2.2, 2.4);
  capTan.pads[0].label = '+'; capTan.pads[1].label = '-';
  def('CAP_TANTALO_10U', {
    name: 'Capacitor tântalo 10 µF 16 V', mpn: 'TAJC106K016', cat: 'passive', pkg: 'SMD 6032',
    w: 3.5, h: 2.8, height: 2.0, pads: capTan.pads, pins: { '+': ['1'], '-': ['2'] },
    defaultValue: '10u', model: { kind: 'capacitor' }, desc: 'Baixo ESR; polarizado (+ marcado).'
  });
  const capPoly = twoPin('1', '2', 5, 7.2, 2.5, { pw: 1.6, ph: 1.6, drill: 0.8 });
  def('CAP_POLIESTER_100N', {
    name: 'Capacitor poliéster 100 nF 63 V', mpn: 'B32529C104', cat: 'passive', pkg: 'THT 7,2×2,5',
    w: 7.2, h: 2.5, height: 6.5, pads: capPoly.pads, pins: capPoly.pins,
    defaultValue: '100n', model: { kind: 'capacitor' }, desc: 'Não polarizado, para filtros RC e snubber.'
  });
  const indTh = twoPin('1', '2', 5, 6, 6, { pw: 1.8, ph: 1.8, drill: 0.9 });
  def('IND_1MH', {
    name: 'Indutor 1 mH (THT)', mpn: 'B82144A2105', cat: 'passive', pkg: 'Radial 6×10',
    w: 6, h: 6, height: 10, pads: indTh.pads, pins: indTh.pins,
    defaultValue: '1m', model: { kind: 'inductor' }, desc: 'Indutor de filtro/bobina de choque 1 mH.'
  });
  const indPwr = chip(8, 8, 2.6, 3.6, 5.6);
  def('IND_POWER_100UH', {
    name: 'Indutor de potência 100 µH 5 A', mpn: 'SRR1208-101', cat: 'passive', pkg: 'SMD 12×12',
    w: 8, h: 8, height: 6, pads: indPwr.pads, pins: indPwr.pins,
    defaultValue: '100u', model: { kind: 'inductor' }, desc: 'Indutor blindado para buck/filtro de saída de inversor.'
  });
  const bead = chip(2.0, 1.25, 1.0, 1.4, 1.9);
  def('FERRITE_BEAD', {
    name: 'Bead de ferrite 600 Ω', mpn: 'BLM21PG600SN1', cat: 'passive', pkg: '0805',
    w: 2, h: 1.25, height: 0.9, pads: bead.pads, pins: bead.pins,
    defaultValue: '1u', model: { kind: 'inductor' }, desc: 'Filtro EMI em linhas de alimentação (baixa Rdc).'
  });
  const potRot = { pads: [pad('1', -5, 0, 1.8, 1.8, { shape: 'circle', drill: 0.9, label: 'A' }), pad('2', 0, 2.5, 1.8, 1.8, { shape: 'circle', drill: 0.9, label: 'W' }), pad('3', 5, 0, 1.8, 1.8, { shape: 'circle', drill: 0.9, label: 'B' })], pins: { A: ['1'], W: ['2'], B: ['3'] } };
  def('POT_ROT_10K', {
    name: 'Potenciômetro rotativo 10 kΩ', mpn: 'RV24YN 10k', cat: 'passive', pkg: 'THT 24 mm',
    w: 12, h: 12, height: 15, pads: potRot.pads, pins: potRot.pins,
    model: { kind: 'pot', ohms: 10000 }, desc: 'Ajuste de velocidade/referência. Slider de bancada controla o cursor.'
  });
  const movPads = twoPin('1', '2', 7, 9, 9, { pw: 2.2, ph: 2.2, drill: 1.0 });
  def('MOV_275V', {
    name: 'Varistor MOV 275 V', mpn: '14D471K', cat: 'passive', pkg: 'Disco 14 mm',
    w: 9, h: 9, height: 9, pads: movPads.pads, pins: movPads.pins,
    model: { kind: 'mov', vclamp: 390 }, desc: 'Proteção contra surtos na entrada AC (clampa ~390 V).'
  });
  const tvsPads = chip(4.3, 2.6, 1.6, 2.2, 4.4);
  def('D_TVS_SMAJ', {
    name: 'Diodo TVS SMAJ30A', mpn: 'SMAJ30A', cat: 'passive', pkg: 'SMA',
    w: 4.3, h: 2.6, height: 2.2, pads: tvsPads.pads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'zener', vz: 33.3, is: 1e-6 }, desc: 'Transiente unidirecional 30 V (clamp 33,3 V).'
  });
  const d5819 = chip(4.0, 2.6, 1.6, 2.2, 7.6, 0.8);
  d5819.pads[0].label = 'K'; d5819.pads[1].label = 'A';
  def('D_1N5819', {
    name: 'Diodo Schottky 1N5819', mpn: '1N5819', cat: 'passive', pkg: 'DO-41',
    w: 5, h: 2.6, height: 2.6, pads: d5819.pads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'diode', is: 1e-5, n: 1.2, vf: 0.35, imax: 1 }, desc: 'Schottky 40 V / 1 A, queda baixa.'
  });
  def('D_UF5408', {
    name: 'Diodo ultrafast UF5408', mpn: 'UF5408', cat: 'passive', pkg: 'DO-201',
    w: 6, h: 3, height: 3, pads: d5819.pads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'diode', is: 5e-9, n: 1.6, vf: 1.0, imax: 3 }, desc: 'Recuperação rápida 1000 V / 3 A, roda-livre de IGBT/MOSFET.'
  });
  def('D_ZENER_12V', {
    name: 'Diodo Zener 12 V 1 W', mpn: '1N4742A', cat: 'passive', pkg: 'DO-41',
    w: 4, h: 2, height: 2, pads: zenerPads, pins: { K: ['1'], A: ['2'] },
    model: { kind: 'zener', vz: 12, is: 5e-9 }, desc: 'Regulação/proteção de gate e alimentação em 12 V.'
  });
  const to92p = to92(['E', 'B', 'C']);
  def('Q_PNP_2N2907', {
    name: 'Transistor PNP 2N2907A', mpn: '2N2907A', cat: 'passive', pkg: 'TO-92',
    w: 4.5, h: 6.2, height: 4.2, pads: to92p.pads, pins: to92p.pins,
    model: { kind: 'pnp', beta: 200, vbe: 0.7, vsat: 0.25 }, desc: 'PNP 60 V / 600 mA para chaveamento de carga positiva.'
  });
  def('Q_NPN_BC337', {
    name: 'Transistor NPN BC337 (800 mA)', mpn: 'BC337-40', cat: 'passive', pkg: 'TO-92',
    w: 4.5, h: 6.2, height: 4.2, pads: to92(['E', 'B', 'C']).pads, pins: to92(['E', 'B', 'C']).pins,
    model: { kind: 'npn', beta: 250, vbe: 0.65, vsat: 0.2 }, desc: 'NPN 45 V / 800 mA para relés, LEDs e buzzers.'
  });
  def('Q_2N7000', {
    name: 'MOSFET N 2N7000 (TO-92)', mpn: '2N7000', cat: 'passive', pkg: 'TO-92',
    w: 4.5, h: 6.2, height: 4.2, pads: to92(['G', 'S', 'D']).pads, pins: to92(['G', 'S', 'D']).pins,
    model: { kind: 'nmos', vth: 2.1, ron: 5, vds: 60, imax: 0.2 }, desc: 'MOSFET de sinal 60 V / 200 mA, gate lógico 5 V.'
  });
  def('Q_PMOS_AO3401', {
    name: 'MOSFET P AO3401', mpn: 'AO3401A', cat: 'passive', pkg: 'SOT-23',
    w: 3, h: 3, height: 1.2, pads: sot23(['G', 'S', 'D']).pads, pins: sot23(['G', 'S', 'D']).pins,
    model: { kind: 'pmos', vth: 1.2, ron: 0.06, vds: 30, imax: 4 }, desc: 'MOSFET P 30 V / 4 A para chave high-side.'
  });

  /* ---------------- indústria: protocolos, sensores e amplificadores ---------------- */
  def('MAX485_MODULE', {
    name: 'Módulo RS485 MAX485 (Modbus)', mpn: 'MAX485CSA', vendor: 'Maxim', cat: 'comm', pkg: 'Módulo 20×15',
    w: 20, h: 15, height: 3, pads: inline(['VCC', 'GND', 'RO', 'RE', 'DE', 'DI', 'A', 'B'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'RO', 'RE', 'DE', 'DI', 'A', 'B'], { pitch: 2.54 }).pins,
    model: { kind: 'rs485', iface: 'uart', baud: 9600, vmin: 4.75, current: 0.005 },
    desc: 'Transceptor RS485 half-duplex. RO→RX, DI←TX, DE/RE controlam o barramento A/B. Modbus RTU 9600 8N1.'
  });
  def('RS485_ISOLATED', {
    name: 'RS485 isolado ADM2483 2,5 kV', mpn: 'ADM2483BRWZ', vendor: 'Analog Devices', cat: 'comm', pkg: 'SOIC-16 breakout',
    w: 24, h: 16, height: 3, pads: inline(['VCC1', 'GND1', 'VCC2', 'GND2', 'RO', 'DI', 'DE', 'A', 'B'], { pitch: 2.54 }).pads,
    pins: inline(['VCC1', 'GND1', 'VCC2', 'GND2', 'RO', 'DI', 'DE', 'A', 'B'], { pitch: 2.54 }).pins,
    model: { kind: 'rs485', iface: 'uart', baud: 115200, isolated: true, vmin: 3, current: 0.01 },
    desc: 'RS485 com isolação galvânica de 2,5 kV. Protege o MCU em redes industriais longas.'
  });
  def('MODBUS_GATEWAY', {
    name: 'Gateway Modbus RTU↔TCP USR-DR302', mpn: 'USR-DR302', vendor: 'USR IOT', cat: 'comm', pkg: 'DIN 65×25',
    w: 65, h: 25, height: 48, pads: inline(['V+', 'GND', 'A', 'B', 'RJ45'], { pitch: 3.5 }).pads,
    pins: inline(['V+', 'GND', 'A', 'B', 'RJ45'], { pitch: 3.5 }).pins,
    model: { kind: 'modbus_gateway', iface: 'rs485+ethernet', vmin: 5, current: 0.08 },
    desc: 'Converte Modbus RTU (RS485 A/B) em Modbus TCP (Ethernet). Escravos industriais acessíveis por IP:502.'
  });
  def('MCP2515_CAN', {
    name: 'Controlador CAN MCP2515 (SPI)', mpn: 'MCP2515', vendor: 'Microchip', cat: 'comm', pkg: 'Módulo 20×16',
    w: 20, h: 16, height: 3, pads: inline(['VCC', 'GND', 'SCK', 'SI', 'SO', 'CS', 'INT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'SCK', 'SI', 'SO', 'CS', 'INT'], { pitch: 2.54 }).pins,
    model: { kind: 'can', iface: 'spi', speed: '125k/250k/500k', vmin: 3.3, current: 0.005 },
    desc: 'Controlador CAN 2.0B via SPI. Use com transceptor TJA1050. Frames padrão e estendidos.'
  });
  def('TJA1050_CAN', {
    name: 'Transceptor CAN TJA1050', mpn: 'TJA1050', vendor: 'NXP', cat: 'comm', pkg: 'SOIC-8 breakout',
    w: 16, h: 12, height: 3, pads: inline(['VCC', 'GND', 'TXD', 'RXD', 'CANH', 'CANL'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'TXD', 'RXD', 'CANH', 'CANL'], { pitch: 2.54 }).pins,
    model: { kind: 'can_transceiver', iface: 'can', vmin: 4.5, current: 0.01 },
    desc: 'Camada física CAN de alta velocidade (1 Mbps). Termine CANH/CANL com 120 Ω.'
  });
  def('HC12_433', {
    name: 'Rádio HC-12 433 MHz UART', mpn: 'HC-12 SI4463', vendor: 'HC', cat: 'comm', pkg: 'Módulo 27×14',
    w: 27, h: 14, height: 5, pads: inline(['VCC', 'GND', 'TXD', 'RXD', 'SET'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'TXD', 'RXD', 'SET'], { pitch: 2.54 }).pins,
    model: { kind: 'radio', iface: 'uart', freq: 433, baud: 9600, range: 1000, vmin: 3.2, current: 0.02 },
    desc: 'Transceptor 433 MHz de longo alcance (até 1 km). AT para canal e potência.'
  });
  def('E220_900', {
    name: 'LoRa E220-900T22D 868/915 MHz', mpn: 'E220-900T22D', vendor: 'EBYTE', cat: 'comm', pkg: 'Módulo 21×36',
    w: 21, h: 36, height: 4, pads: inline(['VCC', 'GND', 'TXD', 'RXD', 'AUX', 'M0', 'M1'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'TXD', 'RXD', 'AUX', 'M0', 'M1'], { pitch: 2.54 }).pins,
    model: { kind: 'radio', iface: 'uart', freq: 915, baud: 9600, range: 5000, vmin: 3.3, current: 0.05 },
    desc: 'LoRa UART 868/915 MHz, 22 dBm, até 5 km. M0/M1 configuram modo de operação.'
  });
  def('SIM7600_4G', {
    name: 'Módulo 4G LTE SIM7600', mpn: 'SIM7600E-H', vendor: 'SIMCom', cat: 'comm', pkg: 'Módulo 45×35',
    w: 45, h: 35, height: 6, pads: inline(['VCC', 'GND', 'TXD', 'RXD', 'PWR', 'RST'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'TXD', 'RXD', 'PWR', 'RST'], { pitch: 2.54 }).pins,
    model: { kind: 'gsm', iface: 'uart', baud: 115200, lte: true, vmin: 4, current: 0.5 },
    desc: 'LTE Cat-1 com comandos AT, HTTP/HTTPS, GPS e SMS. Picos de 2 A na transmissão.'
  });
  def('IR_VS1838', {
    name: 'Receptor infravermelho VS1838B 38 kHz', mpn: 'VS1838B', vendor: 'Everlight', cat: 'comm', pkg: 'THT 3 pinos',
    w: 8, h: 6, height: 6, pads: inline(['OUT', 'GND', 'VCC'], { pitch: 2.54 }).pads,
    pins: inline(['OUT', 'GND', 'VCC'], { pitch: 2.54 }).pins,
    model: { kind: 'ir_rx', iface: 'ir', freq: 38000, vmin: 2.7, current: 0.001 },
    desc: 'Demodulador IR 38 kHz para controles remotos NEC/Sony. Saída ativa em baixo.'
  });
  def('IR_LED_5MM', {
    name: 'LED infravermelho 940 nm', mpn: 'IR 5mm 940nm', vendor: 'Generic', cat: 'actuator', pkg: 'THT 5 mm',
    w: 5, h: 5, height: 8.6, pads: led5('red').pads, pins: led5('red').pins,
    model: { kind: 'led', iMax: 0.05, ir: true, wl: 940 }, defaultValue: 'ir',
    desc: 'Emissor IR 940 nm para controle remoto e barreira óptica. Use 100 Ω e PWM 38 kHz.'
  });
  def('INDUCTIVE_PROX_LJ12A3', {
    name: 'Sensor indutivo LJ12A3-4-Z/BX', mpn: 'LJ12A3-4-Z/BX', vendor: 'Generic industrial', cat: 'sensor', pkg: 'M12×60',
    w: 12, h: 60, height: 12, pads: inline(['V+', 'OUT', 'GND'], { pitch: 2.54 }).pads,
    pins: inline(['V+', 'OUT', 'GND'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'digital', output: 'metal', vmin: 6, vout: 24, npn: true },
    desc: 'Detecta metais a 4 mm, 6–36 V, saída NPN coletor aberto. Use divisor/opto no MCU.'
  });
  def('PHOTOELECTRIC_E3F', {
    name: 'Sensor fotoelétrico E3F-DS30C4', mpn: 'E3F-DS30C4', vendor: 'Omron', cat: 'sensor', pkg: 'M18×70',
    w: 18, h: 70, height: 18, pads: inline(['V+', 'OUT', 'GND'], { pitch: 2.54 }).pads,
    pins: inline(['V+', 'OUT', 'GND'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'digital', output: 'presence', vmin: 6, vout: 24, npn: true },
    desc: 'Barreira óptica difusa até 30 cm, 6–36 V, saída NPN. Contagem e presença industrial.'
  });
  def('PRESSURE_TRANSDUCER_100PSI', {
    name: 'Transdutor de pressão 0–100 psi', mpn: '0-100psi 0.5-4.5V', vendor: 'Generic industrial', cat: 'sensor', pkg: 'Rosca 1/8"',
    w: 26, h: 32, height: 26, pads: inline(['VCC', 'GND', 'OUT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'OUT'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'analog', output: 'pressure', vmin: 5, vout: 5 },
    desc: 'Saída 0,5–4,5 V proporcional a 0–100 psi (0–6,9 bar). Rosca 1/8 NPT.'
  });
  def('CURRENT_LOOP_4_20', {
    name: 'Receptor de laço 4–20 mA', mpn: 'Módulo 4-20mA → 0-3V', vendor: 'Generic industrial', cat: 'sensor', pkg: 'Módulo 20×15',
    w: 20, h: 15, height: 3, pads: inline(['VCC', 'GND', 'IN+', 'IN-', 'OUT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'IN+', 'IN-', 'OUT'], { pitch: 2.54 }).pins,
    model: { kind: 'sensor', iface: 'analog', output: 'loop', vmin: 5, vout: 3.3 },
    desc: 'Resistor de precisão 150 Ω + buffer: 4 mA → 0,6 V e 20 mA → 3,0 V. Padrão industrial.'
  });
  def('LOAD_CELL_5KG', {
    name: 'Célula de carga 5 kg (barra)', mpn: 'Célula 5kg 80×12,7', vendor: 'Generic', cat: 'sensor', pkg: 'Barra 80×12,7',
    w: 80, h: 12.7, height: 12.7, pads: inline(['E+', 'E-', 'A+', 'A-'], { pitch: 2.54 }).pads,
    pins: inline(['E+', 'E-', 'A+', 'A-'], { pitch: 2.54 }).pins,
    model: { kind: 'load_cell', iface: 'analog', measures: ['weight'], vmin: 5 },
    desc: 'Ponte de strain gauges 1 mV/V. Ligar ao HX711; excitação 5 V.'
  });
  def('PCA9685_DRIVER', {
    name: 'Driver PWM 16 canais PCA9685', mpn: 'PCA9685', vendor: 'NXP', cat: 'driver', pkg: 'Módulo 25×25',
    w: 25, h: 25, height: 3, pads: inline(['VCC', 'GND', 'SDA', 'SCL', 'OE'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'SDA', 'SCL', 'OE'], { pitch: 2.54 }).pins,
    model: { kind: 'pwm_driver', iface: 'i2c', addr: '0x40', channels: 16, freq: 50, vmin: 2.3, current: 0.01 },
    desc: 'I2C 0x40, 16 saídas PWM de 12 bits a 50–1000 Hz. Controla até 16 servos sem jitter.'
  });
  def('MCP23017_EXPANDER', {
    name: 'Expansor I2C MCP23017 16 I/O', mpn: 'MCP23017', vendor: 'Microchip', cat: 'driver', pkg: 'DIP-28',
    w: 36, h: 14, height: 4, pads: inline(['VCC', 'GND', 'SDA', 'SCL', 'A0', 'A1', 'A2', 'RESET', 'INTA', 'INTB'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'SDA', 'SCL', 'A0', 'A1', 'A2', 'RESET', 'INTA', 'INTB'], { pitch: 2.54 }).pins,
    model: { kind: 'io_expander', iface: 'i2c', addr: '0x20', pins: 16, vmin: 1.8, current: 0.001 },
    desc: '16 GPIOs por I2C (0x20–0x27 com A0–A2). Duas interrupções configuráveis.'
  });
  def('MCP4725_DAC', {
    name: 'DAC I2C MCP4725 12 bits', mpn: 'MCP4725', vendor: 'Microchip', cat: 'driver', pkg: 'Módulo 15×12',
    w: 15, h: 12, height: 3, pads: inline(['VCC', 'GND', 'SDA', 'SCL', 'VOUT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'SDA', 'SCL', 'VOUT'], { pitch: 2.54 }).pins,
    model: { kind: 'dac', iface: 'i2c', addr: '0x60', bits: 12, vmin: 2.7, current: 0.0004 },
    desc: 'I2C 0x60, saída 0–VCC com 4096 níveis. Referência para controle analógico preciso (0–10 V com opamp).'
  });
  def('AD9833_DDS', {
    name: 'Gerador DDS AD9833 (SPI)', mpn: 'AD9833', vendor: 'Analog Devices', cat: 'driver', pkg: 'Módulo 20×15',
    w: 20, h: 15, height: 3, pads: inline(['VCC', 'GND', 'SCK', 'SDATA', 'FSYNC', 'OUT'], { pitch: 2.54 }).pads,
    pins: inline(['VCC', 'GND', 'SCK', 'SDATA', 'FSYNC', 'OUT'], { pitch: 2.54 }).pins,
    model: { kind: 'dds', iface: 'spi', fmax: 12500000, vmin: 2.3, current: 0.005 },
    desc: 'Síntese digital 0–12,5 MHz senoidal/triangular/quadrada em SPI. Base de gerador de funções e VFD de teste.'
  });
  const mcp3008 = dip(16, ['CH0', 'CH1', 'CH2', 'CH3', 'CH4', 'CH5', 'CH6', 'CH7', 'DGND', 'CS', 'DIN', 'DOUT', 'CLK', 'AGND', 'VREF', 'VDD']);
  mcp3008.pins.VCC = ['16']; mcp3008.pins.GND = ['9', '14'];
  def('MCP3008_ADC', {
    name: 'ADC 8 canais MCP3008 (SPI)', mpn: 'MCP3008', vendor: 'Microchip', cat: 'driver', pkg: 'DIP-16',
    w: 10, h: 20.32, height: 4, pads: mcp3008.pads, pins: mcp3008.pins,
    model: { kind: 'adc_external', iface: 'spi', bits: 10, channels: 8, vmin: 2.7, current: 0.001 },
    desc: 'ADC 10 bits 8 canais por SPI. Adiciona entradas analógicas a qualquer MCU digital.'
  });
  def('TDA2030A_AMP', {
    name: 'Amplificador de áudio TDA2030A 18 W', mpn: 'TDA2030A', vendor: 'STMicroelectronics', cat: 'driver', pkg: 'TO-220-5',
    w: 12, h: 16, height: 5, pads: inline(['+IN', '-IN', 'V+', 'V-', 'OUT'], { pitch: 2.54 }).pads,
    pins: inline(['+IN', '-IN', 'V+', 'V-', 'OUT'], { pitch: 2.54 }).pins,
    model: { kind: 'audio_amp', gain: 30, vmin: 12, current: 0.05 },
    desc: 'Classe AB até 18 W em ±18 V. Entrada não inversora e realimentação ajustam o ganho.'
  });
  def('MAX98357A_I2S', {
    name: 'Amplificador I2S MAX98357A 3,2 W', mpn: 'MAX98357A', vendor: 'Maxim', cat: 'driver', pkg: 'Módulo 18×16',
    w: 18, h: 16, height: 3, pads: inline(['VIN', 'GND', 'BCLK', 'LRC', 'DIN', 'OUT+', 'OUT-'], { pitch: 2.54 }).pads,
    pins: inline(['VIN', 'GND', 'BCLK', 'LRC', 'DIN', 'OUT+', 'OUT-'], { pitch: 2.54 }).pins,
    model: { kind: 'audio_amp', iface: 'i2s', gain: 15, vmin: 2.5, current: 0.01 },
    desc: 'DAC + classe D I2S, 3,2 W em 4 Ω. Ideal para ESP32 com áudio real.'
  });
  const ina126 = dip(8, ['V-', 'RG1', 'RG2', 'IN-', 'IN+', 'V+', 'OUT', 'REF']);
  ina126.pins['V-'] = ['1']; ina126.pins['V+'] = ['6'];
  def('INA126_AMP', {
    name: 'Amplificador de instrumentação INA126', mpn: 'INA126PA', vendor: 'Texas Instruments', cat: 'driver', pkg: 'DIP-8',
    w: 10, h: 10.16, height: 4, pads: ina126.pads, pins: ina126.pins,
    model: { kind: 'opamp', gain: 100, vmin: 4.5, current: 0.002 },
    desc: 'Amplificador diferencial de precisão para pontes e sinais de mV. Ganho por RG.'
  });
  def('LCD2004_I2C', {
    name: 'LCD 20×4 com backpack I2C', mpn: 'LCD2004 + PCF8574', vendor: 'Generic', cat: 'display', pkg: 'Módulo 98×60',
    w: 98, h: 60, height: 12, pads: edgeInline(['VCC', 'GND', 'SDA', 'SCL'], 98, 60, { pitch: 2.54 }).pads,
    pins: edgeInline(['VCC', 'GND', 'SDA', 'SCL'], 98, 60, { pitch: 2.54 }).pins,
    model: { kind: 'display', iface: 'i2c', addr: '0x27', cols: 20, rows: 4, vmin: 4.5, current: 0.02 },
    desc: 'LCD 20×4 com PCF8574 em 0x27. Biblioteca LiquidCrystal_I2C.'
  });
  def('OLED_SH1106_13', {
    name: 'OLED 1,3" SH1106 I2C', mpn: 'SH1106 128×64', vendor: 'Generic', cat: 'display', pkg: 'Módulo 35×33',
    w: 35, h: 33, height: 4, pads: edgeInline(['VCC', 'GND', 'SDA', 'SCL'], 35, 33, { pitch: 2.54 }).pads,
    pins: edgeInline(['VCC', 'GND', 'SDA', 'SCL'], 35, 33, { pitch: 2.54 }).pins,
    model: { kind: 'display', iface: 'i2c', addr: '0x3C', cols: 128, rows: 64, vmin: 3.3, current: 0.012 },
    desc: 'OLED monocromático 128×64 (SH1106) em 0x3C. Compatível com Adafruit_SSD1306 na maioria dos casos.'
  });
  def('TM1637_4DIG', {
    name: 'Display 7 segmentos 4 dígitos TM1637', mpn: 'TM1637', vendor: 'Titan Micro', cat: 'display', pkg: 'Módulo 42×24',
    w: 42, h: 24, height: 8, pads: edgeInline(['VCC', 'GND', 'CLK', 'DIO'], 42, 24, { pitch: 2.54 }).pads,
    pins: edgeInline(['VCC', 'GND', 'CLK', 'DIO'], 42, 24, { pitch: 2.54 }).pins,
    model: { kind: 'display', iface: 'i2c_soft', addr: '0x00', cols: 4, rows: 1, vmin: 3.3, current: 0.01 },
    desc: '7 segmentos com driver TM1637 em dois fios (CLK/DIO). Mostra temperatura, RPM e contadores.'
  });
  def('MAX7219_MATRIX', {
    name: 'Matriz LED 8×8 MAX7219', mpn: 'MAX7219 8×8', vendor: 'Maxim', cat: 'display', pkg: 'Módulo 32×32',
    w: 32, h: 32, height: 10, pads: edgeInline(['VCC', 'GND', 'DIN', 'CS', 'CLK'], 32, 32, { pitch: 2.54 }).pads,
    pins: edgeInline(['VCC', 'GND', 'DIN', 'CS', 'CLK'], 32, 32, { pitch: 2.54 }).pins,
    model: { kind: 'display', iface: 'spi', cols: 8, rows: 8, vmin: 4, current: 0.04 },
    desc: 'Matriz 8×8 com MAX7219 em SPI. Empilhável para letreiros e VU meter.'
  });
  def('TFT_ILI9341_28', {
    name: 'TFT 2,8" ILI9341 SPI touch', mpn: 'ILI9341 240×320', vendor: 'Ilitek', cat: 'display', pkg: 'Módulo 86×50',
    w: 86, h: 50, height: 5, pads: edgeInline(['VCC', 'GND', 'CS', 'RST', 'DC', 'MOSI', 'SCK', 'LED'], 86, 50, { pitch: 2.54 }).pads,
    pins: edgeInline(['VCC', 'GND', 'CS', 'RST', 'DC', 'MOSI', 'SCK', 'LED'], 86, 50, { pitch: 2.54 }).pins,
    model: { kind: 'display', iface: 'spi', cols: 240, rows: 320, vmin: 3.3, current: 0.05 },
    desc: 'TFT colorido 240×320 SPI com touch resistivo. Gráficos e HMI local.'
  });
  def('OSCILLOSCOPE_PROBE', {
    name: 'Ponta de prova / canal de osciloscópio', mpn: 'Ponta 10×', vendor: 'Generic', cat: 'connector', pkg: 'Ponta',
    w: 6, h: 30, height: 4, pads: inline(['SIG', 'GND'], { pitch: 2.54 }).pads,
    pins: inline(['SIG', 'GND'], { pitch: 2.54 }).pins,
    model: { kind: 'probe', z: 1e6 },
    desc: 'Ponto de medição 1 MΩ para o osciloscópio virtual. Prenda em qualquer rede.'
  });

  /* ============================ CATEGORIAS ============================ */
  const cats = [
    { id: 'mcu', name: 'Microcontroladores', color: '#7dd3fc' },
    { id: 'power', name: 'Energia e potência', color: '#fbbf24' },
    { id: 'sensor', name: 'Sensores e entradas', color: '#4ade80' },
    { id: 'actuator', name: 'Atuadores e saídas', color: '#fb923c' },
    { id: 'driver', name: 'Drivers e CIs', color: '#c084fc' },
    { id: 'comm', name: 'Comunicação e conectores', color: '#38bdf8' },
    { id: 'display', name: 'Displays', color: '#f472b6' },
    { id: 'passive', name: 'Passivos e discretos', color: '#94a3b8' },
    { id: 'connector', name: 'Conectores', color: '#64748b' }
  ];

  function get(id) { return parts[id] || null; }
  function list() { return Object.keys(parts).map(function (k) { return parts[k]; }); }
  function byCat(cat) { return list().filter(function (p) { return p.cat === cat; }); }

  function summary() {
    const lines = [];
    cats.forEach(function (c) {
      const arr = byCat(c.id);
      if (!arr.length) return;
      lines.push('## ' + c.name);
      arr.forEach(function (p) {
        const pins = Object.keys(p.pins);
        const pinTxt = pins.length ? pins.join(', ') : '-';
        const m = p.model || {};
        let spec = m.kind;
        if (m.vout) spec += ' vout=' + m.vout + 'V';
        if (m.measures) spec += ' mede=' + m.measures.join('/');
        if (m.iface) spec += ' iface=' + m.iface;
        lines.push('- ' + p.id + ' — ' + p.name + ' [' + p.pkg + ', ' + p.w + '×' + p.h + 'mm, modelo ' + spec + '] pinos: ' + pinTxt);
      });
    });
    return lines.join('\n');
  }

  global.CATALOG = {
    parts: parts, cats: cats, get: get, list: list, byCat: byCat, summary: summary,
    addPin: addPin, pad: pad
  };
})(typeof window !== 'undefined' ? window : globalThis);
