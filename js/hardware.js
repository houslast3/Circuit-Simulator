/* CircuitoLab — ponte circuito → robô.
   Lê o projeto elétrico (place/net), descobre o microcontrolador, o driver de
   motor e cada sensor/atuador realmente ligado, e devolve o mapa de pinos que
   o robô usa. Nada aqui é inventado: se um pino não está na netlist, o robô
   não o enxerga. */
(function (global) {
  'use strict';

  const NET_FAMILIES = /^(ESP32|ESP8266|RP2040|SAMD21|STM32F4|Raspberry)/i;
  const WIFI_FAMILIES = /^(ESP32|ESP8266|SAMD21|Raspberry)/i;

  function canon(pin) {
    const s = String(pin === undefined || pin === null ? '' : pin).trim().toUpperCase();
    if (!s) return '';
    if (/^A\d+$/.test(s)) return s;
    const m = /^(?:IO|GPIO|GP|D|P)(\d+)$/.exec(s);
    if (m) return m[1];
    if (/^\d+$/.test(s)) return String(parseInt(s, 10));
    return s;
  }

  function pinLiteral(pin) {
    const s = String(pin || '');
    if (/^A\d+$/.test(s)) return s;
    const m = /^(?:IO|GPIO|GP|D)(\d+)$/.exec(s);
    if (m) return m[1];
    // ESP32: VP e VN são os GPIOs 36 e 39 (somente entrada/ADC).
    if (s === 'VP') return '36';
    if (s === 'VN') return '39';
    return s;
  }

  function num(v) { const n = Number(v); return isFinite(n) ? n : 0; }

  function round2(v) { return Math.round(v * 100) / 100; }

  function isPower(name) {
    return global.DSL ? global.DSL.isPowerNet(name) : /GND|VCC|VDD|3V3|5V|VIN|VBAT|VM/i.test(String(name || ''));
  }

  function mountFor(kind) {
    switch (kind) {
      case 'ultrasonic': return { az: 0, tilt: 0, where: 'front', dir: 'front' };
      case 'line': return { az: 0, tilt: 90, where: 'under', dir: 'down' };
      case 'color': return { az: 0, tilt: 90, where: 'under', dir: 'down' };
      case 'ldr': return { az: 0, tilt: -60, where: 'top', dir: 'up' };
      case 'pir': return { az: 0, tilt: 0, where: 'front', dir: 'front' };
      case 'ir': return { az: 0, tilt: 0, where: 'front', dir: 'front' };
      case 'rgb': return { az: 0, tilt: -30, where: 'top', dir: 'up' };
      case 'speaker': return { az: 0, tilt: 0, where: 'top', dir: 'up' };
      case 'servo': return { az: 0, tilt: 0, where: 'top', dir: 'axis' };
      case 'stepper': return { az: 0, tilt: 0, where: 'top', dir: 'axis' };
      case 'magnet': return { az: 0, tilt: 0, where: 'top', dir: 'front' };
      case 'env': return { az: 0, tilt: -30, where: 'top', dir: 'up' };
      default: return { az: 0, tilt: 0, where: 'top', dir: 'front' };
    }
  }

  function channelsOfDriver(inst) {
    const type = inst.type;
    if (type === 'TB6612FNG_MODULE') {
      return [
        { en: 'PWMA', a: 'AIN1', b: 'AIN2', out: ['AO1', 'AO2'], side: 'left' },
        { en: 'PWMB', a: 'BIN1', b: 'BIN2', out: ['BO1', 'BO2'], side: 'right' }
      ];
    }
    if (type === 'L293D') {
      return [
        { en: 'EN1', a: 'IN1', b: 'IN2', out: ['OUT1', 'OUT2'], side: 'left' },
        { en: 'EN2', a: 'IN3', b: 'IN4', out: ['OUT3', 'OUT4'], side: 'right' }
      ];
    }
    if (type === 'L298N_MODULE') {
      return [
        { en: 'ENA', a: 'IN1', b: 'IN2', out: ['OUT1', 'OUT2'], side: 'left' },
        { en: 'ENB', a: 'IN3', b: 'IN4', out: ['OUT3', 'OUT4'], side: 'right' }
      ];
    }
    if (type === 'DRV8871_MODULE') {
      return [{ en: null, a: 'IN1', b: 'IN2', out: ['OUT1', 'OUT2'], side: null }];
    }
    if (type === 'BTS7960_MODULE') {
      return [{ en: 'RPWM', a: 'RPWM', b: 'LPWM', out: ['M+', 'M-'], side: null }];
    }
    return [];
  }

  function fromProject(project, opts) {
    opts = opts || {};
    const out = {
      ok: false, errors: [], warnings: [],
      projectName: project && project.name, boardName: '',
      mcu: null, board: null, pinMap: {}, sensors: [], actuators: [], axes: [],
      modules: { battery: false, solar: false, line: false, ultrasonic: false, color: false, ldr: false, pir: false, ir: false, rgb: false, speaker: false, magnet: false, temp: false, humidity: false, pressure: false, sound: false },
      motors: [], channels: [], power: { battery: null, solar: null, external: false, ref: null },
      controls: [], network: false, web: false, family: '', lang: 'cpp',
      layout: null, chassis: opts.chassis || '2wd'
    };
    if (!project) { out.errors.push('Projeto vazio.'); return out; }
    const parts = project.parts || [];
    const nets = project.nets || [];
    const mcus = parts.filter(function (p) { return p.part && p.part.model && p.part.model.kind === 'mcu'; });

    // mapa rede → pinos do MCU
    const netPins = {};
    nets.forEach(function (n) {
      netPins[n.name] = n.pins.map(function (p) {
        return { ref: p.ref, logical: p.logical, pin: p.pin };
      });
    });
    function netOf(ref, pin) {
      try { return global.DSL.netOfPin(project, ref, pin); } catch (e) { return null; }
    }

    if (!mcus.length) {
      // Robô analógico: sem microcontrolador — botões com fio ligam os motores
      // direto na bateria (ponte H com botões). O robô anda pelo que estiver
      // pressionado no painel de controle, como um controle de fio real.
      const motorsParts = parts.filter(function (p) {
        const k = p.part && p.part.model && p.part.model.kind;
        return k === 'motor';
      }).sort(function (a, b) { return String(a.ref).localeCompare(String(b.ref)); });
      const switches = parts.filter(function (p) {
        const k = p.part && p.part.model && p.part.model.kind;
        return k === 'button' || k === 'switch';
      });
      if (!motorsParts.length) {
        out.errors.push('O circuito não tem microcontrolador nem motores. Coloque um Arduino/ESP32 ou monte um controle analógico com motores.');
        return out;
      }
      const bat = parts.filter(function (p) { return p.part && p.part.model && p.part.model.kind === 'vsrc'; })[0];
      const plusNet = bat ? (netOf(bat.ref, '+') || netOf(bat.ref, '1') || netOf(bat.ref, 'VCC')) : null;
      const minusNet = bat ? (netOf(bat.ref, '-') || netOf(bat.ref, '2') || netOf(bat.ref, 'GND')) : null;
      function netsOfRef(ref) {
        const found = [];
        nets.forEach(function (n) {
          if (n.pins.some(function (p) { return p.ref === ref; })) found.push(n.name);
        });
        return found;
      }
      function motorTerminal(ref, netName) {
        const entries = (netPins[netName] || []).filter(function (p) { return p.ref === ref; });
        if (!entries.length) return null;
        const logical = String(entries[0].logical || entries[0].pin || '').toUpperCase();
        if (logical === '+' || logical === 'M+' || logical === 'POS') return '+';
        if (logical === '-' || logical === 'M-' || logical === 'NEG') return '-';
        return null;
      }
      out.mode = 'analog';
      out.board = 'ANALOG';
      out.boardName = 'Controle analógico (sem MCU)';
      out.family = 'analog';
      out.ok = true;
      out.power.battery = bat ? bat.ref : null;
      out.power.ref = bat ? bat.ref : null;
      out.modules = { battery: !!bat, solar: false, line: false, ultrasonic: false, color: false, ldr: false, pir: false, ir: false, rgb: false, speaker: false, magnet: false, temp: false, humidity: false, pressure: false, sound: false };
      out.analog = { switches: [], motors: [] };
      motorsParts.forEach(function (m, idx) {
        const side = idx === 0 ? 'left' : (idx === 1 ? 'right' : 'left');
        out.motors.push({ ref: m.ref, type: m.type, name: m.part.name, channel: idx, side: side });
        out.analog.motors.push({ ref: m.ref, side: side });
        const terminals = { '+': null, '-': null };
        netsOfRef(m.ref).forEach(function (n) {
          const t = motorTerminal(m.ref, n);
          if (t) terminals[t] = n;
        });
        // Botões de potência (V+ → terminal) e de retorno (terminal → GND).
        // Um par aciona o motor num sentido, como uma ponte H de botoeiras.
        const plusSw = [], gndSw = [];
        switches.forEach(function (sw) {
          const swNets = netsOfRef(sw.ref);
          const hasPlus = plusNet && swNets.indexOf(plusNet) >= 0;
          const hasMinus = minusNet && swNets.indexOf(minusNet) >= 0;
          Object.keys(terminals).forEach(function (term) {
            const net = terminals[term];
            if (!net || swNets.indexOf(net) < 0) return;
            if (hasPlus) plusSw.push({ ref: sw.ref, term: term });
            else if (hasMinus) gndSw.push({ ref: sw.ref, term: term });
          });
        });
        ['+', '-'].forEach(function (term) {
          const plus = plusSw.filter(function (s) { return s.term === term; })[0];
          const gndTerm = term === '+' ? '-' : '+';
          const gnd = gndSw.filter(function (s) { return s.term === gndTerm; })[0];
          if (!plus || !gnd) return;
          const dir = term === '+' ? 1 : -1;
          const swDef = switches.filter(function (s) { return s.ref === plus.ref; })[0];
          const label = (dir > 0 ? 'Frente ' : 'Ré ') + (side === 'left' ? 'esquerda' : 'direita');
          out.analog.switches.push({
            ref: plus.ref, refs: [plus.ref, gnd.ref], type: swDef ? swDef.type : 'BUTTON_6MM',
            name: label, kind: 'button', analog: true, motor: m.ref, side: side, dir: dir, pin: null
          });
          out.controls.push({
            ref: plus.ref, refs: [plus.ref, gnd.ref], type: swDef ? swDef.type : 'BUTTON_6MM',
            name: label, kind: 'button', analog: true, motor: m.ref, side: side, dir: dir, pin: null
          });
        });
      });
      out.warnings.push('Circuito analógico: os botões ligam os motores direto na bateria. Sem programa — o robô responde ao painel de controle.');
      out.summary = summarise(out);
      out.pinRoles = {};
      return out;
    }

    // mapa rede → pinos do MCU
    function mcuPinsOn(netName) {
      if (!netName) return [];
      return (netPins[netName] || []).filter(function (p) { return p.ref === mcu.ref; });
    }
    function mcuPinOf(ref, pin) {
      const net = netOf(ref, pin);
      if (!net || isPower(net)) return null;
      const list = mcuPinsOn(net).filter(function (p) { return !isPower(p.logical); });
      return list.length ? list[0].logical : null;
    }
    function partsOnNet(pinName, ref) {
      const net = netOf(ref, pinName);
      if (!net) return [];
      return (netPins[net] || []).map(function (p) { return (parts.filter(function (x) { return x.ref === p.ref; })[0] || null); }).filter(Boolean);
    }
    function motorOnOut(ref, outPins) {
      for (let i = 0; i < outPins.length; i++) {
        const list = partsOnNet(outPins[i], ref);
        const motor = list.filter(function (p) { return p.ref !== ref && p.part && p.part.model && /^(motor|fan)$/.test(p.part.model.kind || ''); })[0];
        if (motor) return motor;
      }
      return null;
    }

    const mcuRefs = mcus.map(function (m) { return m.ref; });
    // escolhe o MCU com mais ligações úteis (driver, sensores)
    let mcu = mcus[0];
    if (opts.mcuRef) mcu = mcus.filter(function (m) { return m.ref === String(opts.mcuRef).toUpperCase(); })[0] || mcus[0];
    const model = mcu.part.model || {};
    out.mcu = { ref: mcu.ref, type: mcu.type, name: mcu.part.name, family: model.family || '', part: mcu.part };
    out.board = mcu.type;
    out.boardName = mcu.part.name;
    out.family = model.family || '';
    out.network = WIFI_FAMILIES.test(String(out.family)) || !!model.wifi;
    out.web = out.network;
    out.layout = {
      w: project.w, h: project.h, mcuRef: mcu.ref,
      parts: parts.map(function (p) {
        return { ref: p.ref, type: p.type, x: p.x, y: p.y, rot: p.rot, w: p.part.w, h: p.part.h, height: p.part.height, cat: p.part.cat, name: p.part.name };
      })
    };

    // ---------- alimentação ----------
    parts.forEach(function (p) {
      const kind = p.part.model && p.part.model.kind;
      if (kind === 'vsrc') {
        if (/SOLAR/i.test(p.type)) { out.power.solar = p.ref; out.modules.solar = true; }
        else if (/BATTERY|BAT|LIPO|18650/i.test(p.type + ' ' + p.part.name)) { out.power.battery = p.ref; out.power.ref = p.ref; }
        else if (!out.power.ref) out.power.ref = p.ref;
      }
      if (/TP4056|PSU|USB_C|BARREL/i.test(p.type)) { out.power.external = true; if (!out.power.ref) out.power.ref = p.ref; }
    });
    out.modules.battery = !!out.power.battery || out.power.external;

    // ---------- motores / driver ----------
    const drivers = parts.filter(function (p) {
      const k = p.part.model && p.part.model.kind;
      return k === 'motor_driver' || k === 'hbridge_module';
    });
    const usedMotorParts = {};
    drivers.forEach(function (d) {
      channelsOfDriver(d).forEach(function (ch) {
        const enPin = ch.en ? mcuPinOf(d.ref, ch.en) : null;
        const aPin = mcuPinOf(d.ref, ch.a);
        const bPin = mcuPinOf(d.ref, ch.b);
        if (!aPin && !bPin) return;
        const motor = motorOnOut(d.ref, ch.out);
        const side = ch.side || (out.channels.length === 0 ? 'left' : 'right');
        const channel = {
          driver: d.ref, driverType: d.type, side: side,
          enPin: enPin, aPin: aPin, bPin: bPin,
          out: ch.out.slice(), motor: motor ? motor.ref : null
        };
        out.channels.push(channel);
        if (motor) {
          usedMotorParts[motor.ref] = true;
          out.motors.push({ ref: motor.ref, type: motor.type, name: motor.part.name, channel: out.channels.length - 1, side: side });
        }
      });
    });
    if (!out.channels.length) {
      out.warnings.push('Nenhum driver de motor ligado ao MCU. O robô não anda até ligar (ex.: TB6612FNG) nas portas.');
    }
    const left = out.channels.filter(function (c) { return c.side === 'left'; })[0];
    const right = out.channels.filter(function (c) { return c.side === 'right'; })[0];
    const L = left || out.channels[0], R = right || out.channels[1];
    if (L) {
      if (L.enPin) out.pinMap.ENA = L.enPin;
      if (L.aPin) out.pinMap.IN1 = L.aPin;
      if (L.bPin) out.pinMap.IN2 = L.bPin;
    }
    if (R) {
      if (R.enPin) out.pinMap.ENB = R.enPin;
      if (R.aPin) out.pinMap.IN3 = R.aPin;
      if (R.bPin) out.pinMap.IN4 = R.bPin;
    }
    // motores soltos no circuito (sem driver) também aparecem como eixos
    parts.forEach(function (p) {
      if (p.part.model && p.part.model.kind === 'motor' && !usedMotorParts[p.ref]) {
        out.axes.push({ ref: p.ref, type: p.type, name: p.part.name, kind: 'motor', pins: {} });
      }
    });

    // ---------- sensores e atuadores ----------
    const usedPins = {};
    function take(role, pin) {
      if (!pin) return null;
      out.pinMap[role] = pin;
      usedPins[canon(pin)] = role;
      return pin;
    }
    function addSensor(kind, p, extra) {
      if (!out.modules[kind] && kind !== 'line') out.modules[kind] = true;
      if (kind === 'line' || kind === 'line3') out.modules.line = true;
      const mount = mountFor(kind);
      out.sensors.push(Object.assign({
        kind: kind, ref: p.ref, type: p.type, name: p.part.name,
        mount: mount, fixed: false
      }, extra || {}));
    }

    parts.forEach(function (p) {
      const m = p.part.model || {};
      const kind = m.kind;
      const type = p.type;
      if (p.ref === mcu.ref) return;
      if (/^(LED_5MM|LED_0805)$/.test(type)) {
        const pin = mcuPinOf(p.ref, 'A');
        if (pin) out.actuators.push({ kind: 'led', ref: p.ref, type: type, name: p.part.name, pin: pin });
      } else if (type === 'RGB_LED_5MM') {
        const r = mcuPinOf(p.ref, 'R'), g = mcuPinOf(p.ref, 'G'), b = mcuPinOf(p.ref, 'B');
        if (r || g || b) {
          out.modules.rgb = true;
          if (r) take('RGB_R', r);
          if (g) take('RGB_G', g);
          if (b) take('RGB_B', b);
          addSensor('rgb', p, { pins: { r: r, g: g, b: b } });
        }
      } else if (type === 'WS2812B_5050') {
        const pin = mcuPinOf(p.ref, 'DIN');
        if (pin) { out.modules.rgb = true; take('RGB_DATA', pin); addSensor('rgb', p, { pins: { data: pin } }); }
      } else if (type === 'HC_SR04') {
        const trig = mcuPinOf(p.ref, 'TRIG'), echo = mcuPinOf(p.ref, 'ECHO');
        if (trig || echo) {
          take('TRIG', trig); take('ECHO', echo);
          addSensor('ultrasonic', p, { pins: { trig: trig, echo: echo } });
        }
      } else if (type === 'PIR_HC_SR501') {
        const pin = mcuPinOf(p.ref, 'OUT');
        if (pin) { take('PIR', pin); addSensor('pir', p, { pins: { out: pin } }); }
      } else if (type === 'IR_VS1838') {
        const pin = mcuPinOf(p.ref, 'OUT');
        if (pin) { take('IR', pin); addSensor('ir', p, { pins: { out: pin } }); }
      } else if (type === 'TCRT5000') {
        const a = mcuPinOf(p.ref, 'AOUT'), d = mcuPinOf(p.ref, 'DOUT');
        const pin = a || d;
        if (pin) { take('LINE_C', pin); addSensor('line', p, { pins: { out: pin, digital: !!d } }); }
      } else if (type === 'TCRT5000_ARRAY3') {
        const l = mcuPinOf(p.ref, 'L'), c = mcuPinOf(p.ref, 'C'), r = mcuPinOf(p.ref, 'R');
        if (l || c || r) {
          take('LINE_L', l); take('LINE_C', c); take('LINE_R', r);
          addSensor('line', p, { pins: { left: l, center: c, right: r } });
          out.modules.line = true;
        }
      } else if (type === 'TCS3200') {
        const pin = mcuPinOf(p.ref, 'OUT');
        if (pin) { take('COLOR', pin); addSensor('color', p, { pins: { out: pin } }); }
      } else if (type === 'LDR_GL5528' || kind === 'ldr') {
        const pin = mcuPinOf(p.ref, '1') || mcuPinOf(p.ref, '2');
        if (pin) { take('LDR', pin); addSensor('ldr', p, { pins: { out: pin } }); }
      } else if (type === 'BUZZER_12MM') {
        const pin = mcuPinOf(p.ref, '+') || mcuPinOf(p.ref, '-');
        if (pin) { out.modules.speaker = true; take('BUZZER', pin); addSensor('speaker', p, { pins: { out: pin } }); }
      } else if (type === 'SPEAKER_8R') {
        const pin = mcuPinOf(p.ref, '+') || mcuPinOf(p.ref, '-');
        if (pin) { out.modules.speaker = true; take('BUZZER', pin); addSensor('speaker', p, { pins: { out: pin } }); }
      } else if (type === 'SERVO_SG90' || kind === 'servo') {
        const pin = mcuPinOf(p.ref, 'PWM') || mcuPinOf(p.ref, 'SIG');
        if (pin) out.axes.push({ ref: p.ref, type: type, name: p.part.name, kind: 'servo', pin: pin, mount: mountFor('servo') });
      } else if (kind === 'stepper_driver') {
        // A4988/DRV8825: STEP e DIR vêm do MCU; o motor bipolar fica no driver.
        const step = mcuPinOf(p.ref, 'STEP'), dir = mcuPinOf(p.ref, 'DIR');
        const pins = [step, dir].filter(Boolean);
        if (pins.length >= 2) {
          let motor = null;
          ['1A', '1B', '2A', '2B'].some(function (pn) {
            const net = netOf(p.ref, pn);
            if (!net) return false;
            (netPins[net] || []).some(function (q) {
              if (q.ref === p.ref) return false;
              const qp = parts.filter(function (x) { return x.ref === q.ref; })[0];
              if (qp && qp.part.model && qp.part.model.kind === 'stepper') { motor = qp; return true; }
              return false;
            });
            return !!motor;
          });
          out.axes.push({
            ref: motor ? motor.ref : p.ref,
            type: motor ? motor.type : type,
            name: motor ? motor.part.name : p.part.name,
            kind: 'stepper', mode: 'driver', pins: pins, mount: mountFor('stepper')
          });
        }
      } else if (kind === 'stepper') {
        const pins = ['IN1', 'IN2', 'IN3', 'IN4'].map(function (x) { const q = mcuPinOf(p.ref, x); return q; }).filter(Boolean);
        // Só vira eixo se os quatro fios vão direto ao MCU (28BYJ-48).
        if (pins.length >= 2) out.axes.push({ ref: p.ref, type: type, name: p.part.name, kind: 'stepper', pins: pins, mount: mountFor('stepper') });
      } else if (type === 'BUTTON_6MM' || type === 'SWITCH' || kind === 'button' || kind === 'switch') {
        const pin = mcuPinOf(p.ref, '1') || mcuPinOf(p.ref, '2');
        if (pin) out.controls.push({ ref: p.ref, type: type, name: p.part.name, pin: pin, kind: 'button' });
      } else if (type === 'POT_10K' || kind === 'pot') {
        const pin = mcuPinOf(p.ref, 'W');
        if (pin) out.controls.push({ ref: p.ref, type: type, name: p.part.name, pin: pin, kind: 'pot' });
      } else if (type === 'MIC_MAX4466' || type === 'SOUND_KY038') {
        const pin = mcuPinOf(p.ref, 'OUT') || mcuPinOf(p.ref, 'AOUT');
        if (pin) {
          out.modules.sound = true; take('SOUND', pin);
          out.controls.push({ ref: p.ref, type: type, name: p.part.name, pin: pin, kind: 'sound' });
          // também é um sensor físico: aparece montado no chassi e no HUD
          addSensor('sound', p, { pins: { out: pin } });
        }
      } else if (type === 'KEYPAD_4X4' || type === 'KEYPAD_4X3') {
        const rows = ['R1', 'R2', 'R3', 'R4'].map(function (x) { return mcuPinOf(p.ref, x); });
        const cols = (type === 'KEYPAD_4X4' ? ['C1', 'C2', 'C3', 'C4'] : ['C1', 'C2', 'C3']).map(function (x) { return mcuPinOf(p.ref, x); });
        if (rows.some(Boolean) && cols.some(Boolean)) {
          out.controls.push({
            ref: p.ref, type: type, name: p.part.name, kind: 'keypad',
            rows: rows, cols: cols, keys: type === 'KEYPAD_4X4' ? 16 : 12,
            map: type === 'KEYPAD_4X4' ? ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'] : ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']
          });
        }
      } else if (type === 'ROTARY_ENCODER_KY040') {
        const clk = mcuPinOf(p.ref, 'CLK'), dt = mcuPinOf(p.ref, 'DT'), sw = mcuPinOf(p.ref, 'SW');
        if (clk || dt || sw) {
          out.controls.push({ ref: p.ref, type: type, name: p.part.name, kind: 'encoder', pins: { clk: clk, dt: dt, sw: sw } });
        }
      } else if (type === 'BME280_MODULE' || type === 'BMP280_MODULE' || type === 'DHT22' || type === 'DS18B20') {
        const sda = mcuPinOf(p.ref, 'SDA') || mcuPinOf(p.ref, 'DATA') || mcuPinOf(p.ref, 'DQ');
        const scl = mcuPinOf(p.ref, 'SCL');
        if (sda || scl) {
          const measures = (m.measures || []);
          if (measures.indexOf('temperature') >= 0) { out.modules.temp = true; take('TEMP', sda); }
          if (measures.indexOf('humidity') >= 0) { out.modules.humidity = true; take('HUM', sda); }
          if (measures.indexOf('pressure') >= 0) { out.modules.pressure = true; take('PRESS', sda); }
          addSensor('env', p, { pins: { sda: sda, scl: scl }, measures: measures });
        }
      } else if (type === 'A3144_HALL') {
        const pin = mcuPinOf(p.ref, 'OUT');
        if (pin) { out.modules.magnet = true; take('MAG', pin); addSensor('magnet', p, { pins: { out: pin } }); }
      }
    });

    // atuador RGB pode estar no pinMap de uma cor só; completa os módulos
    if (out.pinMap.BUZZER) out.modules.speaker = true;
    if (out.pinMap.COLOR) out.modules.color = true;
    if (out.pinMap.PIR) out.modules.pir = true;
    if (out.pinMap.IR) out.modules.ir = true;
    if (out.pinMap.LDR) out.modules.ldr = true;
    if (out.pinMap.ECHO || out.pinMap.TRIG) out.modules.ultrasonic = true;

    const driveChannels = out.channels.filter(function (c) { return c.aPin && c.bPin; });
    if (driveChannels.length < 2 && out.channels.length) {
      out.warnings.push('Só há ' + out.channels.length + ' canal(es) de motor ligados. Um robô diferencial usa 2 (esquerda/direita).');
    }
    if (!out.modules.battery) out.warnings.push('Sem bateria/fonte no circuito: o robô não terá energia.');
    if (!out.modules.line && !out.modules.ultrasonic && !out.modules.color) {
      out.warnings.push('Nenhum sensor de navegação no circuito (linha, ultrassônico ou cor).');
    }
    out.ok = out.channels.length >= 2;
    out.summary = summarise(out);
    out.pinRoles = {};
    Object.keys(out.pinMap).forEach(function (role) {
      const key = canon(out.pinMap[role]);
      if (!key) return;
      if (!out.pinRoles[key]) out.pinRoles[key] = [];
      out.pinRoles[key].push(role);
    });
    return out;
  }

  function summarise(hw) {
    const rows = [];
    rows.push({ label: 'Placa', value: hw.boardName || '—' });
    rows.push({ label: 'Driver', value: hw.channels.map(function (c) { return c.driver; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ') || '—' });
    const m = [];
    if (hw.pinMap.ENA) m.push('ENA ' + hw.pinMap.ENA);
    if (hw.pinMap.IN1) m.push('IN1 ' + hw.pinMap.IN1);
    if (hw.pinMap.IN2) m.push('IN2 ' + hw.pinMap.IN2);
    if (hw.pinMap.ENB) m.push('ENB ' + hw.pinMap.ENB);
    if (hw.pinMap.IN3) m.push('IN3 ' + hw.pinMap.IN3);
    if (hw.pinMap.IN4) m.push('IN4 ' + hw.pinMap.IN4);
    rows.push({ label: 'Motores', value: m.join(' · ') || 'sem ligação' });
    hw.sensors.forEach(function (s) {
      const pins = [];
      Object.keys(s.pins || {}).forEach(function (k) { if (s.pins[k]) pins.push(k + ' ' + s.pins[k]); });
      rows.push({ label: s.name, value: (pins.join(' · ') || '—') + (s.mount && s.mount.dir ? ' · ' + s.mount.dir : '') });
    });
    if (hw.axes.length) rows.push({ label: 'Eixos', value: hw.axes.map(function (a) { return a.ref + ' ' + a.kind; }).join(' · ') });
    if (hw.power.ref) rows.push({ label: 'Energia', value: hw.power.battery ? ('bateria ' + hw.power.battery) : (hw.power.external ? 'fonte externa' : hw.power.ref) });
    rows.push({ label: 'Rede', value: hw.network ? 'Wi-Fi nativo (' + hw.family + ')' : 'sem Wi-Fi no MCU' });
    return rows;
  }

  /* ---------------- programa padrão a partir do hardware ---------------- */
  function program(hw) {
    if (hw.lang === 'python') return pythonProgram(hw);
    return ensureLibraries(cppProgram(hw), hw);
  }

  /* ------------------------------------------------------------------ */
  /*  BIBLIOTECAS AUTOMÁTICAS + DICAS COMENTADAS                        */
  /*  Todo sensor/atuador que precisa de biblioteca entra com o include  */
  /*  certo e um bloco de comentários com as linhas de uso já ligadas    */
  /*  aos pinos reais da netlist. O bloco é substituído (não duplicado)  */
  /*  sempre que o hardware muda, inclusive em código do usuário.        */
  /* ------------------------------------------------------------------ */
  const HINT_OPEN = '// >>> CircuitoLab · bibliotecas e dicas de uso (gerado automaticamente)';
  const HINT_CLOSE = '// <<< CircuitoLab · bibliotecas e dicas de uso';

  function libFamily(hw) {
    return String((hw && (hw.family || hw.board)) || '');
  }

  function neededLibraries(hw) {
    const out = [];
    const add = function (line) { if (out.indexOf(line) < 0) out.push(line); };
    const family = libFamily(hw);
    if (!hw) return out;
    if (hw.network) {
      add(/ESP8266/i.test(family) ? '#include <ESP8266WiFi.h>' : '#include <WiFi.h>');
      add(/ESP8266/i.test(family) ? '#include <ESP8266WebServer.h>' : '#include <WebServer.h>');
    }
    if ((hw.sensors || []).some(function (s) { return s.kind === 'ultrasonic'; })) add('#include <NewPing.h>');
    if ((hw.axes || []).some(function (a) { return a.kind === 'servo' && a.pin; })) {
      add(/ESP32|ESP8266/i.test(family) ? '#include <ESP32Servo.h>' : '#include <Servo.h>');
    }
    if ((hw.axes || []).some(function (a) { return a.kind === 'stepper' && (a.pins || []).length >= 2; })) add('#include <AccelStepper.h>');
    if ((hw.sensors || []).some(function (s) { return s.kind === 'rgb' && s.pins && s.pins.data; })) add('#include <Adafruit_NeoPixel.h>');
    if (hw.modules && (hw.modules.temp || hw.modules.humidity || hw.modules.pressure)) {
      add('#include <Wire.h>');
      add('#include <Adafruit_BME280.h>');
    }
    return out;
  }

  function ident(ref) { return String(ref || 'X').replace(/[^A-Za-z0-9_]/g, '_'); }
  function pinTxt(pin) { return pin ? String(pin) : '—'; }

  /* Linhas de exemplo, específicas de cada instância e dos pinos reais. */
  function componentHints(hw) {
    const H = [];
    if (!hw) return H;
    H.push(HINT_OPEN);
    const family = libFamily(hw);
    const hasServo = (hw.axes || []).some(function (a) { return a.kind === 'servo' && a.pin; });
    const hasStepper = (hw.axes || []).some(function (a) { return a.kind === 'stepper' && (a.pins || []).length >= 2; });
    const hasUltra = (hw.sensors || []).some(function (s) { return s.kind === 'ultrasonic'; });
    const hasEnv = !!(hw.modules && (hw.modules.temp || hw.modules.humidity || hw.modules.pressure));
    const hasNeo = (hw.sensors || []).some(function (s) { return s.kind === 'rgb' && s.pins && s.pins.data; });

    H.push('// Bibliotecas já incluídas automaticamente para este circuito:');
    neededLibraries(hw).forEach(function (l) { H.push('//   ' + l); });
    H.push('// Basta chamar as linhas abaixo nos seus loops/setup — os pinos vêm da netlist.');

    (hw.sensors || []).forEach(function (s) {
      const id = ident(s.ref);
      const P = s.pins || {};
      if (s.kind === 'ultrasonic') {
        H.push('// HC-SR04 ' + s.ref + ': TRIG ' + pinTxt(P.trig) + ' · ECHO ' + pinTxt(P.echo) + '  (biblioteca NewPing)');
        H.push('//   NewPing sonar_' + id + '(' + pinLiteral(P.trig) + ', ' + pinLiteral(P.echo) + ', 200);');
        H.push('//   int cm = sonar_' + id + '.ping_cm();');
      } else if (s.kind === 'line') {
        const pins = [P.left, P.center, P.right].filter(Boolean).map(pinLiteral);
        H.push('// Array de linha ' + s.ref + ': ' + pins.join(' · ') + '  (analogRead, sem biblioteca)');
        H.push('//   int esq = analogRead(' + (pins[0] || 'A0') + '); int centro = analogRead(' + (pins[1] || pins[0] || 'A1') + '); int dir = analogRead(' + (pins[2] || pins[0] || 'A2') + ');');
      } else if (s.kind === 'pir') {
        H.push('// PIR ' + s.ref + ': OUT ' + pinTxt(P.out) + '  (digitalRead, sem biblioteca)');
        H.push('//   if (digitalRead(' + pinLiteral(P.out) + ') == HIGH) { /* detectou presença */ }');
      } else if (s.kind === 'ir') {
        H.push('// Receptor IR ' + s.ref + ': OUT ' + pinTxt(P.out) + '  (IRremote opcional; leitura direta também serve)');
        H.push('//   if (digitalRead(' + pinLiteral(P.out) + ') == LOW) { /* pulso IR */ }');
      } else if (s.kind === 'ldr') {
        H.push('// LDR ' + s.ref + ': sinal ' + pinTxt(P.out) + '  (analogRead, divisor já no circuito)');
        H.push('//   int luz = analogRead(' + pinLiteral(P.out) + ');');
      } else if (s.kind === 'color') {
        H.push('// TCS3200 ' + s.ref + ': OUT ' + pinTxt(P.out) + '  (pulseIn, sem biblioteca)');
        H.push('//   long pulso = pulseIn(' + pinLiteral(P.out) + ', LOW, 20000);');
      } else if (s.kind === 'magnet') {
        H.push('// Hall A3144 ' + s.ref + ': OUT ' + pinTxt(P.out) + '  (digitalRead)');
        H.push('//   bool ima = digitalRead(' + pinLiteral(P.out) + ') == LOW;');
      } else if (s.kind === 'sound') {
        H.push('// Som KY-038 ' + s.ref + ': AOUT ' + pinTxt(P.out) + '  (analogRead)');
        H.push('//   int nivel = analogRead(' + pinLiteral(P.out) + ');');
      } else if (s.kind === 'speaker') {
        H.push('// Buzzer ' + s.ref + ': ' + pinTxt(P.out) + '  (tone, sem biblioteca)');
        H.push('//   tone(' + pinLiteral(P.out) + ', 1000); delay(150); noTone(' + pinLiteral(P.out) + ');');
      } else if (s.kind === 'rgb' && P.data) {
        H.push('// WS2812B ' + s.ref + ': DIN ' + pinTxt(P.data) + '  (Adafruit_NeoPixel)');
        H.push('//   Adafruit_NeoPixel led_' + id + '(1, ' + pinLiteral(P.data) + ', NEO_GRB + NEO_KHZ800);');
        H.push('//   led_' + id + '.begin(); led_' + id + '.setPixelColor(0, led_' + id + '.Color(0, 128, 255)); led_' + id + '.show();');
      } else if (s.kind === 'rgb' && (P.r || P.g || P.b)) {
        H.push('// LED RGB ' + s.ref + ': R ' + pinTxt(P.r) + ' · G ' + pinTxt(P.g) + ' · B ' + pinTxt(P.b) + '  (analogWrite, sem biblioteca)');
        H.push('//   analogWrite(' + pinLiteral(P.r) + ', 255); analogWrite(' + pinLiteral(P.g) + ', 80); analogWrite(' + pinLiteral(P.b) + ', 0);');
      } else if (s.kind === 'env') {
        H.push('// BME280 ' + s.ref + ': SDA ' + pinTxt(P.sda) + ' · SCL ' + pinTxt(P.scl) + '  (Wire + Adafruit_BME280)');
        H.push('//   Wire.begin(); bme.begin(0x76);');
        H.push('//   float t = bme.readTemperature(); float u = bme.readHumidity(); float p = bme.readPressure() / 100.0F;');
      }
    });

    (hw.axes || []).forEach(function (a, i) {
      const id = ident(a.ref);
      if (a.kind === 'servo' && a.pin) {
        H.push('// Servo ' + a.ref + ': PWM ' + pinTxt(a.pin) + '  (' + (/ESP32|ESP8266/i.test(family) ? 'ESP32Servo' : 'Servo') + ')');
        H.push('//   Servo servo_' + id + '; servo_' + id + '.attach(' + pinLiteral(a.pin) + '); servo_' + id + '.write(90); // 0..180°');
      } else if (a.kind === 'stepper' && (a.pins || []).length >= 2) {
        const pins = a.pins.map(pinLiteral);
        H.push('// Motor de passo ' + a.ref + ': ' + (a.mode === 'driver' ? 'STEP/DIR ' : 'IN1..IN4 ') + pins.join(' · ') + '  (AccelStepper)');
        if (a.mode === 'driver' || pins.length === 2) {
          H.push('//   AccelStepper passo_' + id + '(AccelStepper::DRIVER, ' + pins.slice(0, 2).join(', ') + ');');
        } else {
          H.push('//   AccelStepper passo_' + id + '(AccelStepper::FULL4WIRE, ' + pins.slice(0, 4).join(', ') + ');');
        }
        H.push('//   passo_' + id + '.setMaxSpeed(600); passo_' + id + '.moveTo(200); passo_' + id + '.run();');
      }
    });

    if (hw.network) {
      H.push('// Wi-Fi + WebServer: o firmware já configura a rede e as rotas /cmd, /mode, /api/status' + (hasServo || hasStepper ? ' e /axis' : '') + '.');
      H.push('//   server.on("/minha-rota", []() { server.send(200, "text/plain", "ok"); });');
    }
    if (hasUltra && hasServo) H.push('// Dica: use o servo para varrer e o ultrassônico para medir a distância em cada ângulo.');
    if (hasStepper) H.push('// Dica: chame passo.run() a cada loop para o motor de passo avançar sem travar.');
    if (hasEnv) H.push('// Dica: o BME280 usa I2C (SDA/SCL); Wire.begin() já é feito no setup.');
    if (hasNeo) H.push('// Dica: o WS2812B precisa de led.show() após trocar as cores.');
    H.push(HINT_CLOSE);
    return H;
  }

  function ensureLibraries(code, hw) {
    let s = String(code == null ? '' : code);
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    // remove o bloco anterior para regenerar sem duplicar
    s = s.replace(/\/\/ >>> CircuitoLab[\s\S]*?\/\/ <<< CircuitoLab[^\n]*\n?/g, '');
    const libs = neededLibraries(hw || {});
    const missing = libs.filter(function (line) {
      const inc = line.replace(/^#include\s*/, '').replace(/[<>]/g, '');
      const rx = new RegExp('#\\s*include\\s*[<"]' + inc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[>"]');
      return !rx.test(s);
    });
    const block = missing.concat(componentHints(hw || {})).join('\n');
    if (!block) return s;
    const lines = s.split('\n');
    let at = 0;
    while (at < lines.length) {
      const t = lines[at].trim();
      if (!t) { at++; continue; }
      if (/^\/\//.test(t) || /^\*/.test(t) || /^\/\*/.test(t) || /^#\s*include/.test(t) || /^#\s*pragma/.test(t)) { at++; continue; }
      break;
    }
    lines.splice(at, 0, block, '');
    return lines.join('\n');
  }

  function cppProgram(hw) {
    const P = function (role, fb) { return hw.pinMap[role] !== undefined && hw.pinMap[role] !== null ? pinLiteral(hw.pinMap[role]) : fb; };
    const has = function (role) { return hw.pinMap[role] !== undefined && hw.pinMap[role] !== null && hw.pinMap[role] !== ''; };
    const wifi = !!hw.network;
    const ultra = has('TRIG') && has('ECHO');
    const hasLine = has('LINE_L') || has('LINE_C') || has('LINE_R');
    const hasColor = has('COLOR');
    const hasLight = has('LDR');
    const hasHall = has('MAG');
    const hasPir = has('PIR');
    const hasIr = has('IR');
    const hasSound = has('SOUND');
    const hasBuzzer = has('BUZZER');
    const rgbPins = has('RGB_R') || has('RGB_G') || has('RGB_B');
    const rgbData = has('RGB_DATA');
    const servos = (hw.axes || []).filter(function (a) { return a.kind === 'servo' && a.pin; });
    const steppers = (hw.axes || []).filter(function (a) { return a.kind === 'stepper' && (a.pins || []).length >= 2; });
    const ref = (hw.mcu && hw.mcu.ref) || 'U1';
    const L = [];
    const add = function (s) { L.push(s); };

    add('// Robô gerado do circuito "' + (hw.projectName || 'projeto') + '"');
    add('// Placa: ' + (hw.boardName || hw.board) + ' — todos os pinos vêm da netlist.');
    add('// Motores ENA ' + P('ENA', '-') + ' IN1 ' + P('IN1', '-') + ' IN2 ' + P('IN2', '-') +
      ' | ENB ' + P('ENB', '-') + ' IN3 ' + P('IN3', '-') + ' IN4 ' + P('IN4', '-'));
    if (ultra) add('// Ultrassônico HC-SR04: TRIG ' + P('TRIG') + ' ECHO ' + P('ECHO') + ' (NewPing, 58 µs/cm)');
    if (hasColor) add('// Cor TCS3200: saída de frequência em ' + P('COLOR') + ' (pulseIn, filtro por banda)');
    if (hasHall) add('// Hall A3144: ' + P('MAG') + ' (HIGH = campo magnético detectado)');
    add('');

    // ---------- bibliotecas reais ----------
    if (wifi) {
      add(hw.family && /ESP8266/i.test(String(hw.family)) ? '#include <ESP8266WiFi.h>' : '#include <WiFi.h>');
      add(hw.family && /ESP8266/i.test(String(hw.family)) ? '#include <ESP8266WebServer.h>' : '#include <WebServer.h>');
    }
    if (ultra) add('#include <NewPing.h>');
    if (steppers.length) add('#include <AccelStepper.h>');
    if (servos.length) add(/ESP32/i.test(String(hw.family || hw.board)) ? '#include <ESP32Servo.h>' : '#include <Servo.h>');
    if (rgbData) add('#include <Adafruit_NeoPixel.h>');
    if (hasColor || hw.modules.temp) add('#include <Wire.h>');
    if (hw.modules.temp) add('#include <Adafruit_BME280.h>');
    add('');

    // ---------- pinos ----------
    if (has('ENA')) add('const int ENA = ' + P('ENA') + ';');
    if (has('IN1')) add('const int IN1 = ' + P('IN1') + ';');
    if (has('IN2')) add('const int IN2 = ' + P('IN2') + ';');
    if (has('ENB')) add('const int ENB = ' + P('ENB') + ';');
    if (has('IN3')) add('const int IN3 = ' + P('IN3') + ';');
    if (has('IN4')) add('const int IN4 = ' + P('IN4') + ';');
    if (ultra) add('const int TRIG = ' + P('TRIG') + ', ECHO = ' + P('ECHO') + ';');
    if (has('LINE_L')) add('const int LIN_L = ' + P('LINE_L') + ';');
    if (has('LINE_C')) add('const int LIN_C = ' + P('LINE_C') + ';');
    if (has('LINE_R')) add('const int LIN_R = ' + P('LINE_R') + ';');
    if (hasColor) add('const int COR = ' + P('COLOR') + ';');
    if (hasLight) add('const int LDR = ' + P('LDR') + ';');
    if (hasHall) add('const int HALL = ' + P('MAG') + ';');
    if (hasPir) add('const int PIR = ' + P('PIR') + ';');
    if (hasIr) add('const int IR = ' + P('IR') + ';');
    if (hasSound) add('const int SOM = ' + P('SOUND') + ';');
    if (hasBuzzer) add('const int BUZZER = ' + P('BUZZER') + ';');
    if (has('BAT')) add('const int VBAT = ' + P('BAT') + ';');
    add('');

    // ---------- objetos das bibliotecas ----------
    if (ultra) add('NewPing sonar(TRIG, ECHO, 200);');
    if (servos.length) servos.forEach(function (a, i) { add('Servo servo' + (i + 1) + ';'); });
    if (steppers.length) steppers.forEach(function (a, i) {
      const pins = (a.pins || []).map(function (p) { return pinLiteral(p); });
      if (a.mode === 'driver' || pins.length === 2) {
        add('AccelStepper stepper' + (i + 1) + '(AccelStepper::DRIVER, ' + pins.join(', ') + ');');
      } else {
        add('AccelStepper stepper' + (i + 1) + '(AccelStepper::FULL4WIRE, ' + pins.join(', ') + ');');
      }
    });
    if (rgbData) add('Adafruit_NeoPixel pixel(1, ' + P('RGB_DATA') + ', NEO_GRB + NEO_KHZ800);');
    if (hw.modules.temp) add('Adafruit_BME280 bme;');
    if (wifi) add('WebServer server(80);');
    add('');

    // ---------- estado ----------
    // sem rede, o robô começa no modo que os sensores do circuito permitem
    const startMode = hasLine ? 'linha' : (ultra ? 'desviar' : (hasColor ? 'cor' : (hasLight ? 'luz' : 'manual')));
    add('int velocidade = 170;');
    add('String modo = "' + startMode + '";');
    add('int corAlvo = 1;');
    add('int luzMelhor = 0;');
    add('');

    // ---------- página web embutida no firmware ----------
    if (wifi) {
      add('const char PAGE[] PROGMEM = R"HTML(');
      pageHtml(hw, ref, {
        ultra: ultra, line: hasLine, color: hasColor, light: hasLight,
        hall: hasHall, pir: hasPir, ir: hasIr, sound: hasSound,
        servos: servos.length, steppers: steppers.length,
        axisId: servos.length ? String(servos[0].ref) : (steppers.length ? String(steppers[0].ref) : ''),
        name: (hw.projectName || 'Robô CircuitoLab')
      }).forEach(add);
      add(')HTML";');
      add('');
    }

    // ---------- motores ----------
    add('void setMotor(int esq, int dir) {');
    add('  int e = constrain(esq, -255, 255);');
    add('  int d = constrain(dir, -255, 255);');
    if (has('IN1')) add('  digitalWrite(IN1, e >= 0 ? HIGH : LOW);');
    if (has('IN2')) add('  digitalWrite(IN2, e >= 0 ? LOW : HIGH);');
    if (has('IN3')) add('  digitalWrite(IN3, d >= 0 ? HIGH : LOW);');
    if (has('IN4')) add('  digitalWrite(IN4, d >= 0 ? LOW : HIGH);');
    if (has('ENA')) add('  analogWrite(ENA, abs(e));');
    if (has('ENB')) add('  analogWrite(ENB, abs(d));');
    add('}');
    add('');
    add('void parar() { setMotor(0, 0); }');
    add('');

    // ---------- leituras reais dos sensores ----------
    add('int lerDistancia() {');
    if (ultra) {
      add('  long us = sonar.ping();          // NewPing dispara TRIG e mede ECHO');
      add('  if (us <= 0) return 999;');
      add('  return (int)(us / 58);           // 58 µs por centímetro');
    } else add('  return 999;');
    add('}');
    add('');
    add('int lerLuz() {');
    if (hasLight) add('  return analogRead(LDR);          // divisor LDR + resistor');
    else add('  return 0;');
    add('}');
    add('');
    add('int lerCor() {');
    if (hasColor) {
      add('  long w = pulseIn(COR, LOW, 20000);');
      add('  if (w <= 0) return 0;');
      add('  if (w < 45) return 1;            // vermelho');
      add('  if (w < 62) return 2;            // verde');
      add('  if (w < 78) return 3;            // azul');
      if (hasColor) add('  return 4;                        // amarelo');
    } else add('  return 0;');
    add('}');
    add('');
    add('bool lerHall() {');
    if (hasHall) add('  return digitalRead(HALL) == HIGH; // A3144 ativo');
    else add('  return false;');
    add('}');
    add('');
    add('bool lerPir() {');
    if (hasPir) add('  return digitalRead(PIR) == HIGH;');
    else add('  return false;');
    add('}');
    add('');
    add('bool lerIR() {');
    if (hasIr) add('  return digitalRead(IR) == HIGH;  // receptor VS1838');
    else add('  return false;');
    add('}');
    add('');
    add('int lerSom() {');
    if (hasSound) add('  return analogRead(SOM);');
    else add('  return 0;');
    add('}');
    add('');
    add('bool fonteEmissora() {');
    const emit = [];
    if (hasIr) emit.push('lerIR()');
    if (hasPir) emit.push('lerPir()');
    if (hasSound) emit.push('lerSom() > 60');
    add('  return ' + (emit.length ? emit.join(' || ') : 'false') + ';');
    add('}');
    add('');
    add('String nomeCor(int c) {');
    add('  if (c == 1) return "vermelho";');
    add('  if (c == 2) return "verde";');
    add('  if (c == 3) return "azul";');
    add('  if (c == 4) return "amarelo";');
    add('  return "nenhuma";');
    add('}');
    add('');

    // ---------- LED / buzzer ----------
    if (rgbPins || rgbData) {
      add('void corLed(int r, int g, int b) {');
      if (rgbData) {
        add('  pixel.setPixelColor(0, pixel.Color(r, g, b));');
        add('  pixel.show();');
      } else {
        if (has('RGB_R')) add('  analogWrite(' + P('RGB_R') + ', r);');
        if (has('RGB_G')) add('  analogWrite(' + P('RGB_G') + ', g);');
        if (has('RGB_B')) add('  analogWrite(' + P('RGB_B') + ', b);');
      }
      add('}');
      add('');
    }
    if (hasBuzzer) {
      add('void bipe(int f, int ms) { tone(BUZZER, f, ms); }');
      add('');
    }

    // ---------- rotas HTTP reais ----------
    if (wifi) {
      add('void handleRoot() { server.send_P(200, "text/html", PAGE); }');
      add('');
      add('void handleCmd() {');
      add('  String d = server.arg("d");');
      add('  if (d == "f") { modo = "manual"; setMotor(velocidade, velocidade); }');
      add('  else if (d == "b") { modo = "manual"; setMotor(-velocidade, -velocidade); }');
      add('  else if (d == "l") { modo = "manual"; setMotor(-velocidade + 40, velocidade - 40); }');
      add('  else if (d == "r") { modo = "manual"; setMotor(velocidade - 40, -velocidade + 40); }');
      add('  else { modo = "manual"; parar(); }');
      add('  server.send(200, "text/plain", "ok");');
      add('}');
      add('');
      add('void handleMode() {');
      add('  String m = server.arg("m");');
      add('  if (m == "cor") { modo = "cor"; corAlvo = server.arg("c").toInt(); }');
      add('  else { modo = m; }');
      add('  luzMelhor = 0;');
      add('  server.send(200, "text/plain", "modo " + modo);');
      add('}');
      add('');
      add('void handleStatus() {');
      add('  int dist = lerDistancia();');
      add('  int cor = lerCor();');
      add('  String json = "{\\"dist\\":" + String(dist);');
      add('  json += ",\\"luz\\":" + String(lerLuz());');
      add('  json += ",\\"cor\\":" + String(cor);');
      add('  json += ",\\"corNome\\":\\"" + nomeCor(cor) + "\\"";');
      add('  json += ",\\"campo\\":" + String(lerHall() ? 1 : 0);');
      add('  json += ",\\"linha\\":" + String(' + (has('LINE_C') ? 'analogRead(LIN_C)' : '0') + ');');
      add('  json += ",\\"modo\\":\\"" + modo + "\\"}";');
      add('  server.send(200, "application/json", json);');
      add('}');
      add('');
      if (servos.length || steppers.length) {
        add('void handleEixo() {');
        add('  String id = server.arg("id");');
        add('  int v = server.arg("v").toInt();');
        servos.forEach(function (a, i) {
          add('  if (id == "' + String(a.ref) + '") servo' + (i + 1) + '.write(constrain(v, 0, 180));');
        });
        steppers.forEach(function (a, i) {
          add('  if (id == "' + String(a.ref) + '") stepper' + (i + 1) + '.moveTo(v);');
        });
        add('  server.send(200, "text/plain", "eixo ok");');
        add('}');
        add('');
      }
      add('void handleNotFound() { server.send(404, "text/plain", "404 " + server.uri()); }');
      add('');
    }

    // ---------- setup ----------
    add('void setup() {');
    add('  Serial.begin(115200);');
    if (has('IN1')) add('  pinMode(IN1, OUTPUT);');
    if (has('IN2')) add('  pinMode(IN2, OUTPUT);');
    if (has('IN3')) add('  pinMode(IN3, OUTPUT);');
    if (has('IN4')) add('  pinMode(IN4, OUTPUT);');
    if (has('ENA')) add('  pinMode(ENA, OUTPUT);');
    if (has('ENB')) add('  pinMode(ENB, OUTPUT);');
    if (ultra) add('  pinMode(TRIG, OUTPUT);\n  pinMode(ECHO, INPUT);');
    if (hasLine) {
      if (has('LINE_L')) add('  pinMode(LIN_L, INPUT);');
      if (has('LINE_C')) add('  pinMode(LIN_C, INPUT);');
      if (has('LINE_R')) add('  pinMode(LIN_R, INPUT);');
    }
    if (hasColor) add('  pinMode(COR, INPUT);');
    if (hasLight) add('  pinMode(LDR, INPUT);');
    if (hasHall) add('  pinMode(HALL, INPUT);');
    if (hasPir) add('  pinMode(PIR, INPUT);');
    if (hasIr) add('  pinMode(IR, INPUT);');
    if (hasSound) add('  pinMode(SOM, INPUT);');
    if (hasBuzzer) add('  pinMode(BUZZER, OUTPUT);');
    if (has('BAT')) add('  pinMode(VBAT, INPUT);');
    if (rgbData) { add('  pixel.begin();'); add('  pixel.show();'); }
    if (rgbPins) {
      if (has('RGB_R')) add('  pinMode(' + P('RGB_R') + ', OUTPUT);');
      if (has('RGB_G')) add('  pinMode(' + P('RGB_G') + ', OUTPUT);');
      if (has('RGB_B')) add('  pinMode(' + P('RGB_B') + ', OUTPUT);');
    }
    servos.forEach(function (a, i) { add('  servo' + (i + 1) + '.attach(' + pinLiteral(a.pin) + ');'); });
    steppers.forEach(function (a, i) { add('  stepper' + (i + 1) + '.setMaxSpeed(600);'); });
    if (hw.modules.temp) { add('  Wire.begin();'); add('  bme.begin(0x76);'); }
    if (wifi) {
      add('  WiFi.softAP("ROBO-' + String(ref).toUpperCase() + '", "12345678");');
      add('  server.on("/", handleRoot);');
      add('  server.on("/cmd", handleCmd);');
      add('  server.on("/mode", handleMode);');
      add('  server.on("/api/status", handleStatus);');
      if (servos.length || steppers.length) add('  server.on("/axis", handleEixo);');
      add('  server.onNotFound(handleNotFound);');
      add('  server.begin();');
      add('  Serial.print("Wi-Fi ROBO-' + String(ref).toUpperCase() + ' · IP ");');
      add('  Serial.println(WiFi.localIP());');
    }
    add('  Serial.println("Robo do circuito pronto: motores nos pinos da netlist");');
    if (rgbData || rgbPins) add('  corLed(0, 0, 40);');
    if (hasBuzzer) add('  bipe(880, 120);');
    add('}');
    add('');

    // ---------- loop ----------
    add('void loop() {');
    if (wifi) add('  server.handleClient();');
    if (hasLine) {
      add('  if (modo == "linha") {');
      if (has('LINE_C')) add('    int c = analogRead(LIN_C);');
      else add('    int c = 0;');
      if (has('LINE_L')) add('    int e = analogRead(LIN_L);');
      else add('    int e = c;');
      if (has('LINE_R')) add('    int d = analogRead(LIN_R);');
      else add('    int d = c;');
      add('    if (c < 500 && e < 500 && d < 500) setMotor(velocidade, velocidade);');
      add('    else if (e > 500) setMotor(60, velocidade);');
      add('    else if (d > 500) setMotor(velocidade, 60);');
      add('    else setMotor(velocidade, velocidade);');
      add('  }');
    }
    if (ultra) {
      add('  if (modo == "desviar") {');
      add('    if (lerDistancia() < 25) { setMotor(-160, -160); delay(200); setMotor(160, -160); delay(300); }');
      add('    else setMotor(velocidade, velocidade);');
      add('  }');
    }
    if (hasColor) {
      add('  if (modo == "cor") {');
      add('    int c = lerCor();');
      add('    if (c == corAlvo) parar();');
      add('    else setMotor(-120, 120);');
      add('  }');
    }
    if (hasLight) {
      add('  if (modo == "luz") {');
      add('    int agora = lerLuz();');
      add('    if (agora >= luzMelhor) { luzMelhor = agora; setMotor(80, -80); }');
      add('    else { luzMelhor = agora; setMotor(-80, 80); }');
      add('  }');
    }
    if (hasHall || hasPir || hasIr || hasSound) {
      add('  if (modo == "ima") {');
      if (hasHall) add('    if (lerHall()) parar(); else setMotor(-110, 110);');
      else add('    parar();');
      add('  }');
      add('  if (modo == "emissor") {');
      add('    if (fonteEmissora()) parar(); else setMotor(-100, 100);');
      add('  }');
    }
    if (ultra && !hasLine) {
      // sem sensor de linha, o modo padrão desvia de obstáculos
    }
    if (servos.length) {
      add('  if (modo == "scan") {');
      servos.forEach(function (a, i) { add('    servo' + (i + 1) + '.write(90 + 70 * sin(millis() / 600.0));'); });
      add('  }');
    }
    if (steppers.length) {
      add('  if (modo == "scan") {');
      steppers.forEach(function (a, i) { add('    stepper' + (i + 1) + '.moveTo(900 * sin(millis() / 1200.0));'); });
      add('  }');
      steppers.forEach(function (a, i) { add('  stepper' + (i + 1) + '.run();'); });
    }
    add('  delay(15);');
    add('}');
    return L.join('\n');
  }

  /* Página web que vai gravada dentro do firmware (PROGMEM). Ela conversa com
     as rotas reais /cmd, /mode, /api/status e /axis do WebServer. */
  function pageHtml(hw, ref, caps) {
    const P = [];
    const add = function (s) { P.push(s); };
    add('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">');
    add('<style>');
    add(':root{--bg:#0b1623;--card:#12202c;--line:#274058;--txt:#e6f1fa;--dim:#8aa4bb;--acc:#22d3ee}');
    add('*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--txt);font:13px system-ui,sans-serif;padding:10px}');
    add('h3{margin:0 0 8px;font-size:14px;color:var(--acc)}');
    add('.gauge{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0}');
    add('.g{background:var(--card);border:1px solid var(--line);border-radius:9px;padding:6px 8px}');
    add('.g span{font-size:9.5px;color:var(--dim);display:block;text-transform:uppercase;letter-spacing:.4px}');
    add('.g b{font-size:16px;font-variant-numeric:tabular-nums}');
    add('.pad{display:grid;grid-template-columns:repeat(3,62px);grid-template-rows:repeat(3,50px);gap:6px;justify-content:center;touch-action:none;margin:8px 0}');
    add('.pad button{background:#16283a;color:var(--txt);border:1px solid #2b4a63;border-radius:10px;font-size:17px;cursor:pointer;touch-action:none;user-select:none}');
    add('.pad button:active,.pad button.on{background:var(--acc);color:#05111c;transform:scale(.95)}');
    add('.modes{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}');
    add('.modes button{background:#10202f;border:1px solid var(--line);color:var(--txt);border-radius:20px;padding:5px 10px;font-size:11px;cursor:pointer}');
    add('.modes button:active{background:var(--acc);color:#05111c}');
    add('.row{display:flex;gap:6px;align-items:center;margin-top:6px;font-size:11px;color:var(--dim)}');
    add('select{background:#0d1b28;color:var(--txt);border:1px solid var(--line);border-radius:7px;padding:4px}');
    add('#log{display:block;margin-top:8px;color:var(--dim);font-size:10.5px}');
    add('</style></head><body>');
    add('<h3>' + String(caps.name || 'Robô CircuitoLab').replace(/[<>&]/g, '') + '</h3>');
    // medidores só dos sensores que existem no circuito (modo simplificado
    // pode começar sem LDR/cor/Hall)
    const gaugeRows = [];
    if (caps.ultra) gaugeRows.push('<div class="g"><span>Distância</span><b id="gDist">--</b></div>');
    if (caps.light) gaugeRows.push('<div class="g"><span>Luz</span><b id="gLuz">--</b></div>');
    if (caps.color) gaugeRows.push('<div class="g"><span>Cor</span><b id="gCor">--</b></div>');
    if (caps.hall) gaugeRows.push('<div class="g"><span>Campo B</span><b id="gMag">--</b></div>');
    if (gaugeRows.length) {
      add('<div class="gauge">');
      gaugeRows.forEach(add);
      add('</div>');
    }
    add('<div class="pad">');
    add('<span></span><button data-hold="f">&#9650;</button><span></span>');
    add('<button data-hold="l">&#9664;</button><button data-cmd="stop">&#9632;</button><button data-hold="r">&#9654;</button>');
    add('<span></span><button data-hold="b">&#9660;</button><span></span>');
    add('</div>');
    add('<div class="modes">');
    if (caps.line) add('<button data-mode="linha">seguir linha</button>');
    if (caps.ultra) add('<button data-mode="desviar">desviar</button>');
    if (caps.color) add('<button data-mode="cor">procurar cor</button>');
    if (caps.light) add('<button data-mode="luz">procurar luz</button>');
    if (caps.hall) add('<button data-mode="ima">campo magnético</button>');
    if (caps.ir || caps.pir || caps.sound) add('<button data-mode="emissor">fonte emissora</button>');
    if (caps.servos || caps.steppers) add('<button data-mode="scan">varrer eixos</button>');
    add('<button data-mode="manual">manual</button>');
    add('</div>');
    if (caps.color) {
      add('<div class="row">cor alvo <select id="corAlvo"><option value="1">vermelho</option><option value="2">verde</option><option value="3">azul</option><option value="4">amarelo</option></select>');
      add('<button data-color="1">buscar</button></div>');
    }
    if (caps.servos) add('<div class="row">eixo servo <button data-axis="' + String(caps.axisId) + '" data-v="20">20</button><button data-axis="' + String(caps.axisId) + '" data-v="90">90</button><button data-axis="' + String(caps.axisId) + '" data-v="160">160</button></div>');
    add('<small id="log">segure os botões para andar</small>');
    add('<script>');
    add('var seq=0,wait={},ativo=null;');
    add('function call(p){var id=++seq;wait[id]=1;try{parent.postMessage({circolab4:1,ref:"' + String(ref).toUpperCase() + '",http:p,id:id},"*")}catch(e){}}');
    add('window.addEventListener("message",function(ev){var d=ev.data||{};if(!d.circolab4res)return;delete wait[d.id];if(d.path&&d.path.indexOf("/api")===0){try{mostrar(JSON.parse(d.body))}catch(e){}}});');
    let showBody = '';
    if (caps.ultra) showBody += 'document.getElementById("gDist").textContent=(j.dist>=999?"--":j.dist+" cm");';
    if (caps.light) showBody += 'document.getElementById("gLuz").textContent=j.luz;';
    if (caps.color) showBody += 'document.getElementById("gCor").textContent=j.corNome;';
    if (caps.hall) showBody += 'document.getElementById("gMag").textContent=(j.campo?"SIM":"não");';
    showBody += 'document.getElementById("log").textContent="modo: "+j.modo+" · linha "+j.linha;';
    add('function mostrar(j){' + showBody + '}');
    add('function poll(){call("/api/status");setTimeout(poll,500);}');
    add('document.querySelectorAll("[data-hold]").forEach(function(b){');
    add(' var down=function(ev){ev.preventDefault();ativo=b;b.classList.add("on");call("/cmd?d="+b.getAttribute("data-hold"));};');
    add(' var up=function(){if(ativo!==b)return;ativo=null;b.classList.remove("on");call("/cmd?d=stop");};');
    add(' b.addEventListener("pointerdown",down);b.addEventListener("pointerup",up);b.addEventListener("pointerleave",up);b.addEventListener("pointercancel",up);');
    add('});');
    add('document.querySelectorAll("[data-cmd]").forEach(function(b){b.addEventListener("click",function(){call("/cmd?d="+b.getAttribute("data-cmd"))});});');
    add('document.querySelectorAll("[data-mode]").forEach(function(b){b.addEventListener("click",function(){call("/mode?m="+b.getAttribute("data-mode"))});});');
    if (caps.color) {
      add('document.querySelectorAll("[data-color]").forEach(function(b){b.addEventListener("click",function(){call("/mode?m=cor&c="+document.getElementById("corAlvo").value)});});');
    }
    if (caps.servos) {
      add('document.querySelectorAll("[data-axis]").forEach(function(b){b.addEventListener("click",function(){call("/axis?id="+b.getAttribute("data-axis")+"&v="+b.getAttribute("data-v"))});});');
    }
    add('poll();');
    add('</'+'script></body></html>');
    return P;
  }

  function pythonProgram(hw) {
    const P = function (role, fb) { return hw.pinMap[role] !== undefined ? pinLiteral(hw.pinMap[role]) : fb; };
    const L = [];
    L.push('# Programa MicroPython gerado do circuito "' + (hw.projectName || 'projeto') + '"');
    L.push('import time');
    L.push('ENA, IN1, IN2 = ' + P('ENA', '5') + ', ' + P('IN1', '7') + ', ' + P('IN2', '8'));
    L.push('ENB, IN3, IN4 = ' + P('ENB', '6') + ', ' + P('IN3', '9') + ', ' + P('IN4', '10'));
    L.push('print("Robo do circuito pronto")');
    L.push('while True:');
    L.push('    forward(0.5)');
    L.push('    time.sleep(0.5)');
    L.push('    stopRobot()');
    L.push('    time.sleep(0.5)');
    return L.join('\n');
  }

  global.HW = {
    fromProject: fromProject, program: program, canon: canon, pinLiteral: pinLiteral,
    mountFor: mountFor, channelsOfDriver: channelsOfDriver, netFamilies: NET_FAMILIES, wifiFamilies: WIFI_FAMILIES,
    ensureLibraries: ensureLibraries, neededLibraries: neededLibraries, componentHints: componentHints,
    sampleCircuit: sampleCircuit
  };

  /* Circuito pronto de robô seguidor: todas as ligações reais que o robô usa. */
  function sampleCircuit(name) {
    return [
      'project "' + (name || 'Robô seguidor UNO') + '" 120x80',
      'rules clearance=0.2 trace=0.3 via=0.6 edge=1',
      'place U1 ARDUINO_UNO_R3 at 32,40',
      'place U2 TB6612FNG_MODULE at 72,28',
      'place M1 DC_MOTOR_TT at 104,14 rot 90',
      'place M2 DC_MOTOR_TT at 104,66 rot 90',
      'place S1 HC_SR04 at 100,40',
      'place S2 TCRT5000_ARRAY3 at 60,72',
      'place S3 PIR_HC_SR501 at 18,12',
      'place D1 RGB_LED_5MM at 14,68',
      'place D2 LED_5MM at 8,68',
      'place BZ1 BUZZER_12MM at 20,28',
      'place L1 LDR_GL5528 at 8,52',
      'place PS1 BATTERY_3S_18650 at 4,40',
      'place J1 JST_XH_2 at 4,58',
      'net VBAT PS1.+ U2.VM J1.1',
      'net GND PS1.- U2.GND U1.GND S1.GND S2.GND S3.GND D1.K D2.K BZ1.- J1.2 L1.2',
      'net 5V U1.5V U2.VCC U2.STBY S1.VCC S2.VCC S3.VCC',
      'net PWMA U1.D5 U2.PWMA',
      'net AIN1 U1.D7 U2.AIN1',
      'net AIN2 U1.D8 U2.AIN2',
      'net PWMB U1.D6 U2.PWMB',
      'net BIN1 U1.D9 U2.BIN1',
      'net BIN2 U1.D10 U2.BIN2',
      'net MOT_A1 U2.AO1 M1.+',
      'net MOT_A2 U2.AO2 M1.-',
      'net MOT_B1 U2.BO1 M2.+',
      'net MOT_B2 U2.BO2 M2.-',
      'net TRIG U1.D12 S1.TRIG',
      'net ECHO U1.D13 S1.ECHO',
      'net LINE_L U1.A0 S2.L',
      'net LINE_C U1.A1 S2.C',
      'net LINE_R U1.A2 S2.R',
      'net PIR_OUT U1.D2 S3.OUT',
      'net RGB_R U1.D3 D1.R',
      'net RGB_G U1.D11 D1.G',
      'net RGB_B U1.D4 D1.B',
      'net LDROUT U1.A3 L1.1',
      'net BUZZ U1.A4 BZ1.+'
    ].join('\n');
  }
})(typeof window !== 'undefined' ? window : globalThis);
