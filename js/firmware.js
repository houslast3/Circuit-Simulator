/* CircuitoLab — firmware Arduino/ESP32 (subconjunto C++ → gerador JS) e runtime
   com GPIO/ADC/PWM, sensores, displays, Wi-Fi virtual, WebServer, HTTP, rádio. */
(function (global) {
  'use strict';

  const TYPE_WORDS = 'void|unsigned\\s+long|unsigned\\s+int|unsigned\\s+char|long\\s+long|int|float|double|bool|boolean|byte|char|short|long|String|size_t|uint\\d+_t|int\\d+_t|u?int\\d+_t|word|auto|bit|File|SdFile|WStype_t|esp_now_recv_cb_t|esp_now_send_cb_t|mqtt_callback';
  const CLASSES = ['DHT', 'DHTesp', 'Servo', 'WebServer', 'WiFiServer', 'WiFiClient', 'WiFiUDP', 'HTTPClient',
    'Robot', 'RobotBase', 'DifferentialRobot', 'SumoRobot',
    'LiquidCrystal_I2C', 'LiquidCrystal', 'Adafruit_SSD1306', 'Adafruit_BME280', 'Adafruit_BMP280', 'BMP280',
    'RF24', 'LoRaClass', 'Stepper', 'AccelStepper', 'OneWire', 'DallasTemperature', 'PubSubClient',
    'WebSocketsServer', 'WebSocketsClient',
    'TFT_eSPI', 'Adafruit_NeoPixel', 'Adafruit_GFX', 'ESP8266WiFiMulti', 'WiFiMulti', 'File', 'Preferences',
    'SoftwareSerial', 'SHT31', 'Adafruit_SHT31', 'Adafruit_SGP30', 'Adafruit_CCS811', 'Adafruit_INA219',
    'Adafruit_VL53L0X', 'Adafruit_MLX90614', 'BH1750', 'Adafruit_BME680', 'Adafruit_MAX31865', 'MAX6675',
    'HX711', 'Keypad', 'TinyGPSPlus', 'Adafruit_TSL2561', 'ADS1115', 'MCP4725', 'PCA9685', 'Adafruit_PWMServoDriver',
    'NewPing', 'Adafruit_TCS34725', 'IRrecv', 'decode_results', 'A3144', 'MPU6050', 'Adafruit_MPU6050'];

  /* Preprocessamento linha a linha: preserva a numeração original para que os
     erros do compilador apontem a linha real do sketch. */
  function preprocess(src) {
    let s = String(src || '').replace(/\r\n?/g, '\n');
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    const defines = [];
    s = s.split('\n').map(function (line) {
      if (/^\s*#\s*include\b/.test(line)) return '';
      if (/^\s*#\s*pragma\b/.test(line)) return '';
      // condicionais simples: as diretivas saem, o conteúdo permanece
      if (/^\s*#\s*(?:if|ifdef|ifndef|elif|else|endif|undef|warning|error|line)\b/.test(line)) return '';
      const m = /^\s*#\s*define\s+([A-Za-z_]\w*)(.*)$/.exec(line);
      if (m) {
        const name = m[1], rest = m[2];
        if (/^\s*\(/.test(rest)) return ''; // macro com parâmetros não é suportada
        const val = rest.replace(/\/\/.*$/, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
        defines.push({ name: name, value: val || '1' });
        return 'var ' + name + ' = ' + (val || '1') + ';';
      }
      return line;
    }).join('\n');
    // raw strings C++ R"tag(...)tag" → template literal (preserva as quebras de linha)
    s = s.replace(/R"([^\(\)\s]*)\(([\s\S]*?)\)\1"/g, function (m, tag, body) {
      return '`' + body.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${') + '`';
    });
    return { code: s, defines: defines };
  }

  /* PIC (XC8): os registradores de direção e de porta viram as chamadas do
     simulador. Cobre o estilo mais usado em exemplos: TRISBbits.TRISB0,
     PORTBbits.RB0 e LATBbits.LATB0. */
  function transformPicRegisters(s) {
    s = s.replace(/\bTRIS([A-G])bits\s*\.\s*TRIS(?:[A-G])?(\d+)\s*=\s*([^;\n]+);/g, function (m, port, bit, val) {
      return 'pinMode("R' + port + bit + '", (' + val + ') ? INPUT : OUTPUT);';
    });
    s = s.replace(/\b(?:LAT|PORT)([A-G])bits\s*\.\s*(?:LAT|R)([A-G])(\d+)\s*=\s*([^;\n]+);/g, function (m, p1, port, bit, val) {
      return 'digitalWrite("R' + port + bit + '", (' + val + ') ? HIGH : LOW);';
    });
    s = s.replace(/\bLAT([A-G])bits\s*\.\s*LAT([A-G])(\d+)\b/g, 'digitalRead("R$2$3")');
    s = s.replace(/\bPORT([A-G])bits\s*\.\s*R([A-G])(\d+)\b/g, 'digitalRead("R$2$3")');
    // escrita de porta inteira e registradores de periférico não são modelados
    s = s.replace(/\b(?:TRIS|PORT|LAT)[A-G]\s*=\s*[^;\n]+;/g, ';');
    s = s.replace(/\b(?:ANSEL[H]?|ANSEL[0-7]|ADCON[01]?|ADRES[H]?|ADRESL|OSCCON|OSCTUNE|OPTION_REG|INTCON|PIR[12]?|PIE[12]?|T[012]CON|CCP[12]CON|CCPR[12][LH]|SPBRG|TXSTA|RCSTA|CMCON|VRCON|EECON[12]?|WDTCON|BAUDCON)\s*=\s*[^;\n]+;/g, ';');
    s = s.replace(/\b__delay_ms\s*\(/g, 'delay(');
    s = s.replace(/\b__delay_us\s*\(/g, 'delayMicroseconds(');
    return s;
  }

  /* AVR avr-gcc: os registradores DDRx/PORTx/PINx viram pinMode/digitalWrite.
     Mapeamento dos Arduinos clássicos (Uno/Nano/Pro Mini, ATmega328P/168):
     PORTD = D0..D7, PORTB = D8..D13, PORTC = A0..A5. */
  const AVR_PORT_PIN = {
    D: function (bit) { return 'D' + bit; },
    B: function (bit) { return bit <= 5 ? 'D' + (8 + bit) : null; },
    C: function (bit) { return bit <= 5 ? 'A' + bit : null; }
  };
  function avrPinName(port, bit) {
    const f = AVR_PORT_PIN[port];
    const name = f ? f(Number(bit)) : null;
    return name;
  }
  function transformAvrRegisters(s) {
    // DDRB |= (1 << 5); / DDRB &= ~(1 << 5);
    s = s.replace(/\bDDR([A-D])\s*\|=\s*\(?\s*1\s*<<\s*(\d+)\s*\)?\s*;/g, function (m, port, bit) {
      const p = avrPinName(port, bit); return p ? 'pinMode("' + p + '", OUTPUT);' : ';';
    });
    s = s.replace(/\bDDR([A-D])\s*&=\s*~?\s*\(?\s*1\s*<<\s*(\d+)\s*\)?\s*;/g, function (m, port, bit) {
      const p = avrPinName(port, bit); return p ? 'pinMode("' + p + '", INPUT);' : ';';
    });
    // PORTB |= (1 << 5); / PORTB &= ~(1 << 5); / PORTB ^= (1 << 5);
    s = s.replace(/\bPORT([A-D])\s*\|=\s*\(?\s*1\s*<<\s*(\d+)\s*\)?\s*;/g, function (m, port, bit) {
      const p = avrPinName(port, bit); return p ? 'digitalWrite("' + p + '", HIGH);' : ';';
    });
    s = s.replace(/\bPORT([A-D])\s*&=\s*~\s*\(?\s*1\s*<<\s*(\d+)\s*\)?\s*;/g, function (m, port, bit) {
      const p = avrPinName(port, bit); return p ? 'digitalWrite("' + p + '", LOW);' : ';';
    });
    s = s.replace(/\bPORT([A-D])\s*\^=\s*\(?\s*1\s*<<\s*(\d+)\s*\)?\s*;/g, function (m, port, bit) {
      const p = avrPinName(port, bit);
      return p ? 'digitalWrite("' + p + '", digitalRead("' + p + '") ? 0 : 1);' : ';';
    });
    // leitura: if (PINB & (1 << 5)) / (PIND & _BV(2))
    s = s.replace(/\bPIN([A-D])\s*&\s*\(?\s*(?:1\s*<<|_BV\s*\()\s*(\d+)\s*\)?\s*\)?/g, function (m, port, bit) {
      const p = avrPinName(port, bit); return p ? 'digitalRead("' + p + '")' : '0';
    });
    // escrita direta de porta inteira não é modelada
    s = s.replace(/\b(?:DDR|PORT|PIN)[A-D]\s*=\s*[^;\n]+;/g, ';');
    return s;
  }

  /* STM32 HAL (STM32Cube): HAL_GPIO_WritePin/ReadPin/TogglePin e HAL_Delay.
     O pino é identificado como PA5, PB12... direto no nome lógico do circuito. */
  function halPinName(portExpr, pinExpr) {
    const pm = /GPIO([A-K])$/.exec(String(portExpr).trim());
    const nm = /GPIO_PIN_(\d+)$/.exec(String(pinExpr).trim());
    if (!pm || !nm) return null;
    return 'P' + pm[1] + nm[1];
  }
  function transformStm32Hal(s) {
    s = s.replace(/HAL_GPIO_WritePin\s*\(\s*(GPIO[A-K])\s*,\s*(GPIO_PIN_\d+)\s*,\s*(GPIO_PIN_SET|GPIO_PIN_RESET|1|0)\s*\)/g, function (m, port, pin, val) {
      const p = halPinName(port, pin);
      if (!p) return m;
      return 'digitalWrite("' + p + '", ' + (val === 'GPIO_PIN_SET' || val === '1' ? 'HIGH' : 'LOW') + ')';
    });
    s = s.replace(/HAL_GPIO_ReadPin\s*\(\s*(GPIO[A-K])\s*,\s*(GPIO_PIN_\d+)\s*\)/g, function (m, port, pin) {
      const p = halPinName(port, pin);
      return p ? 'digitalRead("' + p + '")' : '0';
    });
    s = s.replace(/HAL_GPIO_TogglePin\s*\(\s*(GPIO[A-K])\s*,\s*(GPIO_PIN_\d+)\s*\)/g, function (m, port, pin) {
      const p = halPinName(port, pin);
      return p ? 'digitalWrite("' + p + '", digitalRead("' + p + '") ? 0 : 1)' : ';';
    });
    s = s.replace(/\bHAL_Delay\s*\(/g, 'delay(').replace(/\bHAL_Init\s*\(\s*\)/g, ';');
    s = s.replace(/\b(?:SystemClock_Config|MX_GPIO_Init)\s*\(\s*\)\s*;/g, ';');
    s = s.replace(/__HAL_RCC_GPIO[A-K]_CLK_ENABLE\s*\(\s*\)\s*;/g, ';');
    // configuração de GPIO via struct não é executada; os pinos são tratados
    // como digitais diretos (o foco é o comportamento do firmware).
    s = s.replace(/GPIO_InitTypeDef\s+[^;]+;/g, ';');
    s = s.replace(/\bHAL_GPIO_Init\s*\([^;]*\)\s*;/g, ';');
    s = s.replace(/\.(?:Pin|Mode|Pull|Speed|Alternate)\s*=\s*[^;\n]+;/g, ';');
    return s;
  }

  /* Perfil de toolchain por família — o "compilador original" de cada MCU.
     O transpilador aceita o dialeto da família (Arduino C++, XC8, HAL, Python). */
  const TOOLCHAINS = {
    avr: { id: 'avr', label: 'avr-gcc / Arduino AVR', compiler: 'avr-g++ 7.3.0', flags: '-Os -mmcu=atmega328p', ext: '.hex', flash: 'avrdude -c arduino -p m328p', acao: 'avr-gcc' },
    esp32: { id: 'esp32', label: 'Arduino-ESP32 (Xtensa)', compiler: 'xtensa-esp32-elf-g++ 12.2', flags: '-Os -DARDUINO_ARCH_ESP32', ext: '.bin', flash: 'esptool.py write_flash 0x0', acao: 'esptool' },
    esp8266: { id: 'esp8266', label: 'Arduino-ESP8266', compiler: 'xtensa-lx106-elf-g++ 10.3', flags: '-Os -DARDUINO_ARCH_ESP8266', ext: '.bin', flash: 'esptool.py write_flash 0x0', acao: 'esptool' },
    stm32: { id: 'stm32', label: 'STM32Cube (arm-none-eabi)', compiler: 'arm-none-eabi-gcc 12.3', flags: '-mcpu=cortex-m3 -DSTM32F103xB -DHAL', ext: '.elf', flash: 'st-flash write', acao: 'arm-gcc' },
    samd: { id: 'samd', label: 'Arduino SAMD (Cortex-M)', compiler: 'arm-none-eabi-gcc 10.3', flags: '-mcpu=cortex-m0plus -D__SAMD21__', ext: '.bin', flash: 'bossac -w', acao: 'arm-gcc' },
    sam: { id: 'sam', label: 'Arduino SAM (Cortex-M7)', compiler: 'arm-none-eabi-gcc 10.3', flags: '-mcpu=cortex-m7 -D__SAME70__', ext: '.bin', flash: 'bossac/edbg', acao: 'arm-gcc' },
    rp2040: { id: 'rp2040', label: 'Arduino-Pico (RP2040)', compiler: 'arm-none-eabi-g++ 12.3', flags: '-mcpu=cortex-m0plus -DF_CPU=133000000L', ext: '.uf2', flash: 'arraste o .uf2 para a unidade RPI-RP2', acao: 'arm-gcc' },
    pic: { id: 'pic', label: 'XC8 (Microchip)', compiler: 'xc8 2.40', flags: '--chip=16F877A -O1', ext: '.hex', flash: 'picKit/IPE', acao: 'xc8' },
    rpi: { id: 'rpi', label: 'CPython + RPi.GPIO', compiler: 'python3 3.11', flags: 'script direto no Linux', ext: '.py', flash: 'scp + python3', acao: 'python' }
  };
  function profileFor(mcuOrType) {
    let type = '', family = '', model = {};
    if (mcuOrType && typeof mcuOrType === 'object') {
      const part = mcuOrType.part || mcuOrType;
      type = String(mcuOrType.type || part.id || '');
      family = String((part.model && part.model.family) || model.family || '');
      model = part.model || mcuOrType.model || {};
    } else {
      type = String(mcuOrType || '');
    }
    const s = (type + ' ' + family).toUpperCase();
    let key = 'avr';
    if (/RASPBERRY_PI|BCM2/.test(s)) key = 'rpi';
    else if (/PICO|RP2040/.test(s)) key = 'rp2040';
    else if (/ESP32|XTENSA/.test(s)) key = 'esp32';
    else if (/ESP8266|ESP12/.test(s)) key = 'esp8266';
    else if (/STM32|CORTEX-M3/.test(s)) key = 'stm32';
    else if (/SAMD|NANO_33|ZERO|METRO_M4/.test(s)) key = 'samd';
    else if (/SAME70|SAME|CORTEX-M7/.test(s)) key = 'sam';
    else if (/PIC16|PIC18|PIC12|XC8/.test(s)) key = 'pic';
    else if (/ATMEGA|ATTINY|ARDUINO|AVR/.test(s)) key = 'avr';
    const t = TOOLCHAINS[key];
    let lang = 'cpp';
    if (model.lang === 'python' || key === 'rpi' || key === 'rp2040') lang = 'python';
    else if (key === 'pic' || key === 'stm32') lang = 'c';
    return {
      id: key, label: t.label, compiler: t.compiler, flags: t.flags, ext: t.ext, flash: t.flash,
      action: t.acao, lang: lang, version: 'CircuitoLab toolchain · ' + t.compiler
    };
  }


  function maskTemplates(s) {
    const store = [];
    let out = '', i = 0;
    while (i < s.length) {
      if (s[i] !== '`') { out += s[i]; i++; continue; }
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '\\') { j += 2; continue; }
        if (s[j] === '`') break;
        j++;
      }
      if (j >= s.length) { out += s.slice(i); break; }
      const full = s.slice(i, j + 1);
      const body = full.slice(1, -1);
      const tag = '__CLTPL' + store.length + '__';
      let masked = tag;
      for (let k = tag.length; k < body.length; k++) masked += body[k] === '\n' ? '\n' : ' ';
      store.push(full);
      out += '`' + masked + '`';
      i = j + 1;
    }
    return { text: out, store: store };
  }
  function unmaskTemplates(s, store) {
    return s.replace(/`__CLTPL(\d+)__[^`]*`/g, function (m, n) { return store[+n] === undefined ? m : store[+n]; });
  }
  function maskComments(s) {
    const store = [];
    let out = '', i = 0;
    while (i < s.length) {
      if (s[i] === '/' && s[i + 1] === '/') {
        let j = s.indexOf('\n', i);
        if (j < 0) j = s.length;
        store.push(s.slice(i, j));
        out += '//__CLC' + (store.length - 1) + '__';
        i = j;
        continue;
      }
      if (s[i] === '/' && s[i + 1] === '*') {
        let j = s.indexOf('*/', i + 2);
        const end = j < 0 ? s.length : j + 2;
        const body = s.slice(i, end);
        const tag = '__CLBK' + store.length + '__';
        let masked = '/*' + tag;
        for (let k = tag.length + 2; k < body.length - 2; k++) masked += body[k] === '\n' ? '\n' : ' ';
        masked += '*/';
        store.push(body);
        out += masked;
        i = end;
        continue;
      }
      out += s[i]; i++;
    }
    return { text: out, store: store };
  }
  function unmaskComments(s, store) {
    s = s.replace(/\/\/__CLC(\d+)__/g, function (m, n) { return store[+n] === undefined ? m : store[+n]; });
    return s.replace(/\/\*__CLBK(\d+)__[\s\S]*?\*\//g, function (m, n) { return store[+n] === undefined ? m : store[+n]; });
  }

  function skipStringAt(code, i) {
    const q = code[i];
    i++;
    while (i < code.length) {
      if (code[i] === '\\') { i += 2; continue; }
      if (code[i] === q) return i + 1;
      if (code[i] === '\n') return i;
      i++;
    }
    return i;
  }
  function matchBraceAt(code, start) {
    let depth = 0;
    for (let i = start; i < code.length; i++) {
      const c = code[i];
      if (c === '"' || c === "'") { i = skipStringAt(code, i) - 1; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (!depth) return i; }
    }
    return code.length - 1;
  }
  function findAllFunctions(code) {
    const out = [];
    const re = /(^|[^\w.$])function\s*([A-Za-z_]\w*)?\s*\(([^)]*)\)\s*\{/g;
    let m;
    while ((m = re.exec(code))) {
      const kw = m.index + m[1].length;
      const bodyStart = m.index + m[0].length - 1;
      const end = matchBraceAt(code, bodyStart);
      out.push({ name: m[2] || '', start: kw, bodyStart: bodyStart, end: end, body: code.slice(bodyStart + 1, end) });
    }
    return out;
  }

  function stripParamTypes(params) {
    if (!params.trim() || /^\s*void\s*$/.test(params)) return '';
    return params.split(',').map(function (p) {
      let t = p.trim();
      t = t.replace(new RegExp('\\b(?:const\\s+)?(?:' + TYPE_WORDS + ')\\b\\s*', 'g'), '');
      t = t.replace(/[&*]/g, ' ').trim();
      t = t.replace(/\s*=\s*/, ' = ');
      // nomes ainda podem ter "const" restante
      t = t.replace(/\bconst\b/g, '').trim();
      return t;
    }).filter(Boolean).join(', ');
  }

  function findFunctions(s) {
    const out = [];
    const re = /function\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\{/g;
    let m;
    while ((m = re.exec(s))) {
      const start = re.lastIndex - 1;
      let depth = 0, i = start;
      for (; i < s.length; i++) {
        const ch = s[i];
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (!depth) break; }
      }
      out.push({ name: m[1], start: start, end: i, body: s.slice(start + 1, i) });
    }
    return out;
  }

  function callsAny(body, names) {
    for (let i = 0; i < names.length; i++) {
      const re = new RegExp('(^|[^\\w.$])' + names[i] + '\\s*\\(', 'm');
      if (re.test(body)) return true;
    }
    return false;
  }

  function hasLoops(body) {
    return /\b(?:for|while|do)\s*\(/.test(body);
  }

  function injectLoops(body) {
    // insere yield {type:"tick"} no início de cada laço
    let out = '', i = 0;
    while (i < body.length) {
      const m = /(?:^|[^\w.$])(for|while|do)\b/.exec(body.slice(i));
      if (!m) { out += body.slice(i); break; }
      const kw = m[1];
      const kwStart = i + m.index + (m[0].length - kw.length);
      out += body.slice(i, kwStart);
      let j = kwStart + kw.length;
      // espaços
      while (/\s/.test(body[j] || '')) j++;
      if (kw === 'do') {
        if (body[j] === '{') { out += body.slice(kwStart, j + 1) + ' yield {type:"tick"};'; i = j + 1; continue; }
        out += body.slice(kwStart, j); i = j; continue;
      }
      if (body[j] !== '(') { out += body.slice(kwStart, j); i = j; continue; }
      let depth = 0, k = j;
      for (; k < body.length; k++) {
        if (body[k] === '(') depth++;
        else if (body[k] === ')') { depth--; if (!depth) { k++; break; } }
      }
      let b = k;
      while (/\s/.test(body[b] || '')) b++;
      if (body[b] === '{') {
        out += body.slice(kwStart, b + 1) + ' yield {type:"tick"};';
        i = b + 1;
      } else {
        out += body.slice(kwStart, k);
        i = k;
      }
    }
    return out;
  }

  function transpile(source, opts) {
    opts = opts || {};
    const warnings = [];
    const pre = preprocess(source);
    let s = pre.code;

    // protege conteúdo de templates/comentários das substituições
    const tpl = maskTemplates(s); s = tpl.text;
    const cmt = maskComments(s); s = cmt.text;

    // PIC/XC8: registradores TRISx/PORTx/LATx viram pinMode/digitalWrite
    if (opts.lang === 'c' || /^PIC/i.test(opts.family || '')) s = transformPicRegisters(s);
    // Dialetos nativos: AVR (avr-gcc) e STM32 HAL (CubeMX). O mapa de bits
    // DDRx/PORTx é o dos Arduinos clássicos com ATmega328P (Uno/Nano/Pro Mini);
    // em placas com outro pinout os nomes D/A continuam valendo via pinMode().
    if (/^ATmega328/i.test(opts.family || '')) s = transformAvrRegisters(s);
    if (/^STM32/i.test(opts.family || '')) s = transformStm32Hal(s);

    // std::function / std::vector<...> nome = ...
    s = s.replace(/\bstd\s*::\s*(?:function|vector|array|map|deque|set|pair|unique_ptr|shared_ptr)\s*<[^<>;=]*>\s+([A-Za-z_]\w*)\s*=/g, 'let $1 =');

    // atributos do ESP32 e qualificadores C++
    s = s.replace(/\b(?:PROGMEM|ICACHE_RODATA_ATTR|IRAM_ATTR|RTC_DATA_ATTR|DRAM_ATTR|FLASH_ATTR|PSTR)\b/g, '');
    s = s.replace(/\b__attribute__\s*\(\([^)]*\)\)/g, '');
    s = s.replace(/\b__attribute__\s*\([^)]*\)/g, '');
    s = s.replace(/\b(?:static|volatile|extern|register|inline|constexpr|const)\b/g, '');

    // sintaxe C++ de escopo/ponteiro
    s = s.replace(/\bstd\s*::\s*/g, '');
    s = s.replace(/->/g, '.');
    s = s.replace(/::/g, '.');
    // String::length() do Arduino vira .length no JS
    s = s.replace(/\.\s*length\s*\(\s*\)/g, '.length');

    // lista de parâmetros vazia: int main(void) → int main()
    s = s.replace(/([A-Za-z_]\w*)\s*\(\s*void\s*\)/g, '$1()');

    // casts (int)x, (String)x, (char*)x
    s = s.replace(new RegExp('\\(\\s*(?:' + TYPE_WORDS + ')\\s*\\*?\\s*\\)', 'g'), '');

    // String nome;  /  char buffer[64];  /  int x;
    s = s.replace(/\bString\s+([A-Za-z_]\w*)\s*;/g, "let $1 = '';");
    s = s.replace(/\b(?:unsigned\s+long|unsigned\s+int|unsigned\s+char|long\s+long|int|float|double|bool|boolean|byte|short|long|size_t|uint\d+_t|int\d+_t|u?int\d+_t|word|auto)\s+([A-Za-z_]\w*)\s*;/g, 'let $1 = 0;');

    // arrays com inicializador { ... }  (também char[]/PROGMEM)
    s = s.replace(new RegExp('(?:' + TYPE_WORDS + ')\\s*\\*?\\s*([A-Za-z_]\\w*)\\s*\\[\\s*[^\\]]*\\]\\s*=\\s*\\{([^}]*)\\}\\s*;', 'g'), 'let $1 = [$2];');
    // arrays sem inicializador
    s = s.replace(new RegExp('(?:' + TYPE_WORDS + ')\\s*\\*?\\s*([A-Za-z_]\\w*)\\s*\\[\\s*([^\\]]*)\\]\\s*;', 'g'), function (m, name, size) {
      const n = String(size || '').trim();
      if (!n || !/^(?:[A-Za-z_]\w*|\d+)$/.test(n)) return 'let ' + name + ' = [];';
      return 'let ' + name + ' = new Array(' + n + ').fill(0);';
    });
    // char texto[] = "..." / char texto[] = `...`
    s = s.replace(/\b(?:unsigned\s+)?char\s+([A-Za-z_]\w*)\s*\[[^\]]*\]\s*=\s*(?=[`"])/g, 'let $1 = ');

    // protótipos de função (sem corpo)
    s = s.replace(new RegExp('^\\s*(?:' + TYPE_WORDS + ')(?:\\s*\\*)?\\s+[A-Za-z_]\\w*\\s*\\([^;{}]*\\)\\s*;\\s*$', 'gm'), '');

    // classes/objetos com construtor: WebServer server(80);
    CLASSES.forEach(function (cls) {
      const re = new RegExp('\\b' + cls + '\\s+([A-Za-z_]\\w*)\\s*\\(([^;]*?)\\)\\s*;', 'g');
      s = s.replace(re, 'let $1 = new ' + cls + '($2);');
      const re2 = new RegExp('\\b' + cls + '\\s+([A-Za-z_]\\w*)\\s*;', 'g');
      s = s.replace(re2, 'let $1 = new ' + cls + '();');
    });

    // declarações de função
    const fnRe = new RegExp('\\b(?:' + TYPE_WORDS + ')(?:\\s*\\*)?\\s+([A-Za-z_]\\w*)\\s*\\(([^()]*)\\)\\s*\\{', 'g');
    s = s.replace(fnRe, function (m, name, params) {
      if (name === 'if' || name === 'for' || name === 'while' || name === 'switch') return m;
      return 'function ' + name + '(' + stripParamTypes(params) + ') {';
    });

    // lambdas C++ [&](params) { ... } → function(params) { ... }
    s = s.replace(/\[\s*[^\]]*\]\s*\(([^()]*)\)\s*\{/g, function (m, params) {
      return 'function(' + stripParamTypes(params) + ') {';
    });
    s = s.replace(/\[\s*[^\]]*\]\s*\(/g, 'function(');

    // range-for
    s = s.replace(/\bfor\s*\(\s*(?:auto|int|long|byte|char|float|double|String|size_t|uint\d+_t)?\s*&?\s*([A-Za-z_]\w*)\s*:\s*([^)]+)\)/g, 'for (const $1 of $2)');

    // variáveis com tipo em geral: int x =, bool led =, String html =, DHT dht...
    s = s.replace(new RegExp('\\b(?:' + TYPE_WORDS + ')(?:\\s*\\*)?\\s+(?=[A-Za-z_]\\w*\\s*(?:=|;|,|:))', 'g'), 'let ');

    // for (let i ...
    s = s.replace(/\bfor\s*\(\s*(?:let|const|var)\s+/g, 'for (let ');

    // sizeof aproximado
    s = s.replace(/\bsizeof\s*\(\s*([^)]+)\)/g, function () { warnings.push('sizeof() aproximado para 32 bytes'); return '32'; });
    // address-of em chamadas de rádio
    s = s.replace(/\b(radio|LoRa)\s*\.\s*read\s*\(\s*&\s*/g, '$1.read(');
    s = s.replace(/&\s*(Wire|SPI|Serial\d?)\b/g, '$1');
    // bibliotecas que recebem ponteiros (TCS34725/MPU) devolvem arrays no simulador
    s = s.replace(/\b([A-Za-z_]\w*)\s*\.\s*(getRawData|getRGB)\s*\(\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*\)/g,
      function (m, obj, fn, a, b, c, d) { return '[' + a + ', ' + b + ', ' + c + ', ' + d + '] = ' + obj + '.' + fn + '()'; });
    s = s.replace(/\b([A-Za-z_]\w*)\s*\.\s*(getRGB|getRawData)\s*\(\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*\)/g,
      function (m, obj, fn, a, b, c) { return '[' + a + ', ' + b + ', ' + c + '] = ' + obj + '.' + fn + '()'; });
    s = s.replace(/\b([A-Za-z_]\w*)\s*\.\s*(getEvent|getMotion6|getAcceleration)\s*\(\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*,\s*&\s*([A-Za-z_]\w*)\s*\)/g,
      function (m, obj, fn, a, b, c, d, e2, f) { return '[' + [a, b, c, d, e2, f].join(', ') + '] = ' + obj + '.' + fn + '()'; });
    s = s.replace(/\bNULL\b/g, 'null');
    // yield() do Arduino (não confundir com o yield de pausa)
    s = s.replace(/\byield\s*\(\s*\)\s*;/g, ';');

    // buffers/strings no estilo C
    s = s.replace(/\bsnprintf\s*\(\s*([A-Za-z_]\w*)\s*,\s*[^,]+,\s*/g, '$1 = __sprintf(');
    s = s.replace(/\bsprintf\s*\(\s*([A-Za-z_]\w*)\s*,\s*/g, '$1 = __sprintf(');
    s = s.replace(/\bstrncpy\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^,]+),\s*([^)]+)\)\s*;/g, '$1 = String($2).slice(0, $3);');
    s = s.replace(/\bstrcpy\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^)]+)\)\s*;/g, '$1 = String($2);');
    s = s.replace(/\bstrcat\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^)]+)\)\s*;/g, '$1 = String($1) + String($2);');
    s = s.replace(/\bmemset\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^,]+),\s*[^)]*\)\s*;/g, function (m, buf, val) { return buf + '.fill(' + val + ');'; });
    s = s.replace(/\bstrlen\s*\(/g, '__strlen(');
    s = s.replace(/\bstrcmp\s*\(/g, '__strcmp(');
    s = s.replace(/\bstrncmp\s*\(/g, '__strncmp(');
    s = s.replace(/\bstrstr\s*\(/g, '__strstr(');
    s = s.replace(/\batoi\s*\(/g, '__atoi(');
    s = s.replace(/\batof\s*\(/g, '__atof(');
    s = s.replace(/\bdtostrf\s*\(/g, '__dtostrf(');

    // ArduinoJson (subconjunto)
    s = s.replace(/\b(?:Static|Dynamic)JsonDocument\s*<[^>]*>\s+([A-Za-z_]\w*)\s*;/g, 'let $1 = new JsonDocument();');
    s = s.replace(/\bDynamicJsonDocument\s+([A-Za-z_]\w*)\s*\([^)]*\)\s*;/g, 'let $1 = new JsonDocument();');
    s = s.replace(/\bserializeJson\s*\(\s*([A-Za-z_][\w.]*)\s*,\s*([A-Za-z_]\w*)\s*\)\s*;/g, function (m, doc, out) {
      if (/^Serial\d?$/.test(out)) return m;
      return out + ' = __jsonStringify(' + doc + ');';
    });

    // strings C++ adjacentes: "a" "b" → "a" + "b"
    for (let k = 0; k < 4; k++) {
      const before = s;
      s = s.replace(/("(?:[^"\\]|\\.)*"|`[^`]*`)[ \t]+(?="|`)/g, '$1 + ');
      if (s === before) break;
    }

    // delay → yield (pausa cooperativa)
    s = s.replace(/\bdelayMicroseconds\s*\(([^;]*?)\)\s*;/g, 'yield {type:"delay", ms: (($1) / 1000)};');
    s = s.replace(/\bdelay\s*\(([^;]*?)\)\s*;/g, 'yield {type:"delay", ms: ($1)};');

    // funções candidatas a gerador (nomeadas e anônimas/lambdas)
    let fns = findAllFunctions(s);
    const namedGen = { setup: true, loop: true };
    let changed = true, guard = 0;
    while (changed && guard++ < 25) {
      changed = false;
      fns.forEach(function (f) {
        if (!f.name || namedGen[f.name]) return;
        const isGen = /\byield\b/.test(f.body) || hasLoops(f.body) || callsAny(f.body, Object.keys(namedGen));
        if (isGen) { namedGen[f.name] = true; changed = true; }
      });
    }
    const genNames = Object.keys(namedGen);
    function unitIsGen(f) {
      if (f.name) return !!namedGen[f.name];
      return /\byield\b/.test(f.body) || callsAny(f.body, genNames);
    }

    // injeta ticks nos laços de geradores (ignora funções que contêm outras)
    const edits = [];
    fns.forEach(function (f) {
      if (!unitIsGen(f)) return;
      const containsOther = fns.some(function (g) { return g !== f && g.bodyStart > f.bodyStart && g.end < f.end; });
      if (containsOther) return;
      if (hasLoops(f.body)) {
        const nb = injectLoops(f.body);
        if (nb !== f.body) edits.push({ start: f.bodyStart + 1, end: f.end, text: nb });
      }
    });
    fns.forEach(function (f) {
      if (!unitIsGen(f)) return;
      if (s.slice(f.start, f.start + 9) !== 'function*') edits.push({ start: f.start, end: f.start + 8, text: 'function*' });
    });
    edits.sort(function (a, b) { return b.start - a.start; });
    edits.forEach(function (e) { s = s.slice(0, e.start) + e.text + s.slice(e.end); });

    // chamadas para funções geradoras → yield*
    const depthCache = {};
    genNames.forEach(function (name) {
      const re = new RegExp('(^|[^\\w.$])' + name + '\\s*\\(', 'g');
      s = s.replace(re, function (m, pre, offset) {
        const before = s.slice(Math.max(0, offset + pre.length - 28), offset + pre.length);
        if (/(?:function\s*\*?|new|yield\s*\*)\s*$/.test(before)) return m;
        if (!(offset in depthCache)) depthCache[offset] = braceDepthAt(s, offset);
        if (depthCache[offset] === 0) return m;
        return pre + 'yield* ' + name + '(';
      });
    });

    s = unmaskComments(s, cmt.store);
    s = unmaskTemplates(s, tpl.store);
    return { code: s, warnings: warnings, generatorFunctions: genNames.filter(function (n) { return n !== 'setup' || fns.some(function (f) { return f.name === 'setup'; }); }) };
  }

  /* Profundidade de chaves na posição (para não gerar yield* no escopo global). */
  function braceDepthAt(code, pos) {
    let depth = 0;
    for (let i = 0; i < pos && i < code.length; i++) {
      const c = code[i];
      if (c === '"' || c === "'") { i = skipStringAt(code, i) - 1; continue; }
      if (c === '{') depth++;
      else if (c === '}') depth = Math.max(0, depth - 1);
    }
    return depth;
  }

  /* ------------------------------------------------------------------ */
  /* diagnóstico: localizar a linha real do erro de sintaxe               */
  /* ------------------------------------------------------------------ */
  function lineColAt(code, index) {
    let line = 1, col = 1;
    for (let i = 0; i < index && i < code.length; i++) {
      if (code[i] === '\n') { line++; col = 1; } else col++;
    }
    return { line: line, column: col };
  }

  function scanBrackets(code) {
    const stack = [];
    const pairs = { ')': '(', ']': '[', '}': '{' };
    let line = 1, col = 1, i = 0, prevSig = '';
    while (i < code.length) {
      const c = code[i], d = code[i + 1];
      if (c === '\n') { line++; col = 1; i++; prevSig = ''; continue; }
      if (c === '/' && d === '/') { while (i < code.length && code[i] !== '\n') { i++; col++; } continue; }
      if (c === '/' && d === '*') {
        const l0 = line, c0 = col;
        i += 2; col += 2;
        let closed = false;
        while (i < code.length) {
          if (code[i] === '*' && code[i + 1] === '/') { i += 2; col += 2; closed = true; break; }
          if (code[i] === '\n') { line++; col = 1; } else col++;
          i++;
        }
        if (!closed) return { line: l0, column: c0, message: 'comentário /* aberto sem fechar */' };
        continue;
      }
      if (c === '"' || c === "'") {
        const l0 = line, c0 = col, q = c;
        i++; col++;
        let closed = false;
        while (i < code.length) {
          const ch = code[i];
          if (ch === '\\') { i += 2; col += 2; continue; }
          if (ch === '\n') { return { line: l0, column: c0, message: 'string ' + q + ' não terminada' }; }
          if (ch === q) { i++; col++; closed = true; break; }
          i++; col++;
        }
        if (!closed) return { line: l0, column: c0, message: 'string ' + q + ' não terminada' };
        prevSig = 'str';
        continue;
      }
      if (c === '`') {
        const l0 = line, c0 = col;
        i++; col++;
        let closed = false;
        while (i < code.length) {
          const ch = code[i];
          if (ch === '\\') { i += 2; col += 2; continue; }
          if (ch === '`') { i++; col++; closed = true; break; }
          if (ch === '\n') { line++; col = 1; i++; continue; }
          i++; col++;
        }
        if (!closed) return { line: l0, column: c0, message: 'template literal (`) não terminado' };
        prevSig = 'str';
        continue;
      }
      if (c === '/' && /[=(,:[!&|?{};]/.test(prevSig)) {
        const l0 = line, c0 = col;
        i++; col++;
        let inClass = false, closed = false;
        while (i < code.length) {
          const ch = code[i];
          if (ch === '\\') { i += 2; col += 2; continue; }
          if (ch === '[') inClass = true;
          else if (ch === ']') inClass = false;
          else if (ch === '/' && !inClass) { i++; col++; closed = true; break; }
          else if (ch === '\n') return { line: l0, column: c0, message: 'expressão regular sem fechar' };
          i++; col++;
        }
        if (!closed) return { line: l0, column: c0, message: 'expressão regular sem fechar' };
        prevSig = 'str';
        continue;
      }
      if (c === '(' || c === '[' || c === '{') { stack.push({ c: c, line: line, column: col }); prevSig = c; i++; col++; continue; }
      if (c === ')' || c === ']' || c === '}') {
        const top = stack.pop();
        if (!top || top.c !== pairs[c]) {
          return {
            line: line,
            column: col,
            message: 'fechamento "' + c + '" na linha ' + line + ' não corresponde à abertura' + (top ? ' "' + top.c + '" da linha ' + top.line : ' (não há)')
          };
        }
        prevSig = c; i++; col++; continue;
      }
      if (!/\s/.test(c)) prevSig = c;
      i++; col++;
    }
    if (stack.length) {
      const top = stack[stack.length - 1];
      return { line: top.line, column: top.column, message: 'abertura "' + top.c + '" da linha ' + top.line + ' sem fechamento' };
    }
    const checks = [
      [/\bPROGMEM\b/, 'PROGMEM não convertido'],
      [/\b(?:IRAM_ATTR|ICACHE_RODATA_ATTR|RTC_DATA_ATTR)\b/, 'atributo do ESP32 não removido'],
      [/->|::/, 'sintaxe C++ (-> ou ::) não convertida'],
      [/[“”‘’]/, 'aspas tipográficas (curvas) — use aspas retas'],
      [/#\s*include\b/, '#include não removido']
    ];
    for (let k = 0; k < checks.length; k++) {
      const m = checks[k][0].exec(code);
      if (m) {
        const pos = lineColAt(code, m.index);
        return { line: pos.line, column: pos.column, message: checks[k][1] + ': "' + m[0] + '"' };
      }
    }
    return null;
  }

  /* Mascara comentários, strings, chars e templates preservando as quebras de
     linha, para analisar a estrutura por linha sem falsos positivos. */
  function maskLiterals(code) {
    const out = code.split('');
    let i = 0;
    while (i < code.length) {
      const c = code[i], d = code[i + 1];
      if (c === '/' && d === '/') {
        while (i < code.length && code[i] !== '\n') { out[i] = ' '; i++; }
        continue;
      }
      if (c === '/' && d === '*') {
        out[i] = ' '; out[i + 1] = ' '; i += 2;
        while (i < code.length) {
          if (code[i] === '*' && code[i + 1] === '/') { out[i] = ' '; out[i + 1] = ' '; i += 2; break; }
          if (code[i] !== '\n') out[i] = ' ';
          i++;
        }
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        const q = c;
        out[i] = ' '; i++;
        while (i < code.length) {
          const ch = code[i];
          if (ch === '\\') {
            out[i] = ' ';
            if (code[i + 1] !== undefined && code[i + 1] !== '\n') out[i + 1] = ' ';
            i += 2;
            continue;
          }
          if (ch === '\n') { if (q !== '`') break; i++; continue; }
          out[i] = ' ';
          if (ch === q) { i++; break; }
          i++;
        }
        continue;
      }
      i++;
    }
    return out.join('');
  }

  /* O JS aceita ASI (ponto e vírgula opcional), o C++ não. Sem isso um sketch
     com `Serial.begin(115200)` sem `;` "compilava" e falhava de forma obscura
     no runtime. Detecta o erro e devolve a linha real. */
  function findMissingSemicolon(code) {
    const masked = maskLiterals(code);
    const lines = masked.split('\n');
    const depthAtStart = [];
    let depth = 0;
    for (let i = 0; i < lines.length; i++) {
      depthAtStart[i] = depth;
      for (let j = 0; j < lines[i].length; j++) {
        const ch = lines[i][j];
        if (ch === '(' || ch === '[') depth++;
        else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
      }
    }
    const CONTINUE_START = /^(?:[.;,)\]]|\.|->|\?|:|&&|\|\||<<|>>|[+\-*/%<>=&|^!])/;
    const HEADER = /^(?:if|for|while|switch|else|do|try|catch|case|default)\b/;
    const DECL = /^(?:(?:static|const|volatile|unsigned|signed|long|short|auto|register|extern)\s+)*(?:int|long|float|double|bool|boolean|char|byte|word|size_t|String|u?int(?:8|16|32|64)_t|void)\b/;
    const JSDECL = /^(?:let|var|const)\s+[A-Za-z_$][\w$]*\s*(?:=|\[|$)/;
    const STMT = /^(?:return|break|continue|throw|delete)\b/;
    for (let i = 0; i < lines.length; i++) {
      if (depthAtStart[i] > 0) continue;
      const raw = lines[i];
      const line = raw.trim();
      if (!line || line[0] === '#') continue;
      if (/[;{}:,([\\]$/.test(line.slice(-1)) || /(?:&&|\|\||<<|>>|[+\-*/%<>=&|^!?.])$/.test(line)) continue;
      const isCall = /\)$/.test(line) || /\]$/.test(line) || /(?:\+\+|--)$/.test(line);
      const isDecl = DECL.test(line) || JSDECL.test(line);
      const isStmt = STMT.test(line);
      if (!isCall && !isDecl && !isStmt) continue;
      if (isCall && HEADER.test(line)) continue;
      // próxima linha significativa (ignora vazias e pré-processador)
      let n = i + 1;
      while (n < lines.length && (!lines[n].trim() || lines[n].trim()[0] === '#')) n++;
      const next = n < lines.length ? lines[n].trim() : '';
      if (/^[{(]/.test(next)) continue;                    // definição/controle
      if (next && CONTINUE_START.test(next)) continue;      // expressão continua
      if (/^(?:else|catch|while)\b/.test(next)) continue;   // do-while / catch
      const col = (code.split('\n')[i].replace(/\s+$/, '').length) + 1;
      return { line: i + 1, column: col, text: code.split('\n')[i] };
    }
    return null;
  }

  function bisectErrorLine(code, message) {
    const lines = code.split('\n');
    const target = String(message || '');
    function errOf(body) {
      try { new Function('__api', 'with (__api) {\n' + body + '\n}'); return null; }
      catch (e) { return e.message; }
    }
    if (errOf(code) === null) return 0;
    // declaração duplicada: aponta a última declaração do nome
    const dup = /'([^']+)' has already been declared/.exec(target);
    if (dup) {
      const name = dup[1];
      for (let i = lines.length - 1; i >= 0; i--) {
        if (new RegExp('\\b(?:let|const|var|function\\*?|class)\\s+' + name + '\\b').test(lines[i])) return i + 1;
      }
    }
    let work = lines.slice();
    const needed = new Array(lines.length).fill(false);
    const passes = work.length > 450 ? 1 : 2;
    for (let pass = 0; pass < passes; pass++) {
      let changed = false;
      for (let i = 0; i < work.length; i++) {
        if (!work[i].trim()) continue;
        const save = work[i];
        work[i] = '';
        const e = errOf(work.join('\n'));
        if (e !== null && e === target) { changed = true; continue; }
        work[i] = save;
        needed[i] = true;
      }
      if (!changed) break;
    }
    for (let i = needed.length - 1; i >= 0; i--) if (needed[i]) return i + 1;
    // heurística final: linha com token citado na mensagem
    const tm = /'([^']{1,24})'/.exec(target);
    if (tm) {
      for (let i = 0; i < lines.length; i++) if (lines[i].indexOf(tm[1]) >= 0) return i + 1;
    }
    return 1;
  }

  function hintFor(msg, lineText) {
    msg = String(msg || '');
    lineText = String(lineText || '');
    if (/Invalid or unexpected token/i.test(msg)) {
      if (/[“”‘’]/.test(lineText)) return 'Há aspas curvas (“ ” ‘ ’). Troque por aspas retas (" ou \').';
      if (/PROGMEM|R"/.test(lineText)) return 'Literal C++ (PROGMEM / R"(...)") não convertido. Use const char pagina[] = R"rawliteral(...)rawliteral"; ou uma String normal.';
      return 'Caractere inválido na linha: normalmente string/template sem fechar, aspas curvas ou sintaxe C++ não suportada.';
    }
    if (/Unexpected end of input/i.test(msg)) return 'Falta fechar chaves { }, parênteses ( ) ou um template/string.';
    if (/Unexpected identifier/i.test(msg)) return 'Tipo C++ não convertido (ex.: int, float, String) ou duas palavras seguidas.';
    if (/Missing initializer in const/i.test(msg)) return 'declaração const sem valor — normalmente um array/PROGMEM que não foi convertido.';
    if (/has already been declared/i.test(msg)) return 'Nome declarado duas vezes. Renomeie a variável ou a função.';
    if (/Unexpected token/i.test(msg)) return 'Token inesperado: verifique a expressão iniciada nesta linha (construtor C++, array ou operador não suportado).';
    if (/return not in function/i.test(msg)) return 'return fora de função — provavelmente há uma chave { } sobrando ou faltando.';
    if (/await is only valid/i.test(msg)) return 'await usado fora de função assíncrona.';
    return '';
  }

  function locateSyntaxError(code, source, err) {
    const msg = (err && err.message) || 'erro de sintaxe';
    const scan = scanBrackets(code);
    let line = scan ? scan.line : 0;
    let column = scan ? scan.column : 0;
    let reason = scan ? scan.message : '';
    if (!line) line = bisectErrorLine(code, msg);
    const src = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    if (!line || line < 1) line = 1;
    if (line > src.length) line = src.length;
    const frame = [];
    for (let i = Math.max(1, line - 2); i <= Math.min(src.length, line + 2); i++) {
      frame.push((i === line ? '>' : ' ') + String(i).padStart(4, ' ') + ' | ' + src[i - 1]);
    }
    const sourceLine = src[line - 1] || '';
    let hint = hintFor(msg, sourceLine);
    if (/sem fechamento/.test(reason)) hint = 'Falta fechar um bloco, parêntese ou colchete. Confira o fechamento correspondente.';
    else if (/não corresponde/.test(reason)) hint = 'Há um fechamento no lugar errado — confira a ordem de { }, ( ) e [ ].';
    else if (/não terminad/.test(reason)) hint = 'Feche a string/template na mesma linha. Para HTML grande use R"rawliteral(...)rawliteral".';
    else if (/aspas tipográficas/.test(reason)) hint = 'Use aspas retas (" ou \'), não aspas curvas.';
    return {
      error: 'linha ' + line + (column ? ':' + column : '') + ' — ' + (reason || msg),
      rawError: msg, line: line, column: column || 0, sourceLine: sourceLine,
      frame: frame.join('\n'), hint: hint
    };
  }

  /* ------------------------------------------------------------------ */
  /* Python embarcado (MicroPython / Raspberry Pi) → gerador JS          */
  /* ------------------------------------------------------------------ */
  function pyStripComment(line) {
    let q = null, out = '';
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        out += c;
        if (c === '\\') { out += line[++i] || ''; continue; }
        if (c === q) q = null;
        continue;
      }
      if (c === '"' || c === "'") { q = c; out += c; continue; }
      if (c === '#') break;
      out += c;
    }
    return out;
  }
  function pyIndent(line) {
    let n = 0;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === ' ') n++;
      else if (c === '\t') n += 4;
      else break;
    }
    return n;
  }
  function transpilePython(source) {
    const warnings = [];
    const srcLines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    const cleaned = srcLines.map(function (l) { return pyStripComment(l).replace(/\s+$/, ''); });
    const defs = [];
    cleaned.forEach(function (l) {
      const m = /^\s*def\s+([A-Za-z_]\w*)\s*\(/.exec(l);
      if (m) defs.push(m[1]);
    });
    const declared = {};
    const out = [];
    const stack = [];
    let fnDepth = 0;

    function pyExpr(expr) {
      const store = [];
      let s = String(expr);
      // f-strings → template literals
      s = s.replace(/\bf(["'])([\s\S]*?)\1/g, function (m, q, body) {
        const t = body.replace(/\{\{/g, '\u0001').replace(/\}\}/g, '\u0002')
          .replace(/\{([^{}]+)\}/g, '${$1}')
          .replace(/\u0001/g, '{').replace(/\u0002/g, '}');
        store.push('`' + t + '`');
        return '__PYSTR' + (store.length - 1) + '__';
      });
      s = s.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, function (m) {
        store.push(m);
        return '__PYSTR' + (store.length - 1) + '__';
      });
      s = s.replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false').replace(/\bNone\b/g, 'null');
      s = s.replace(/\bis\s+not\s+/g, ' !== ').replace(/\bis\s+/g, ' === ');
      s = s.replace(/\bnot\s+/g, '!');
      s = s.replace(/\band\b/g, '&&').replace(/\bor\b/g, '||');
      s = s.replace(/\blen\s*\(([^()]*)\)/g, '($1).length');
      s = s.replace(/\bstr\s*\(/g, 'String(').replace(/\bint\s*\(/g, 'parseInt(')
        .replace(/\bfloat\s*\(/g, 'parseFloat(').replace(/\bbool\s*\(/g, 'Boolean(');
      s = s.replace(/\.append\s*\(/g, '.push(');
      s = s.replace(/([A-Za-z0-9_.)\]]+)\s*\/\/\s*([A-Za-z0-9_(.]+)/g, 'Math.floor($1 / $2)');
      // argumentos nomeados (Pin(2, mode=Pin.OUT), PWM(pin, freq=1000)...)
      s = s.replace(/([,(]\s*)([A-Za-z_]\w*)\s*=\s*(?!=)/g, '$1');
      defs.forEach(function (name) {
        s = s.replace(new RegExp('(^|[^\\w.$])' + name + '\\s*\\(', 'g'), '$1yield* ' + name + '(');
      });
      s = s.replace(/__PYSTR(\d+)__/g, function (m, n) {
        return store[+n] === undefined ? m : store[+n];
      });
      return s;
    }

    for (let li = 0; li < cleaned.length; li++) {
      const raw = cleaned[li];
      const line = raw.trim();
      if (!line) { out.push(''); continue; }
      const indent = pyIndent(raw);
      let closes = '';
      while (stack.length && indent <= stack[stack.length - 1].indent) {
        closes += '}';
        const b = stack.pop();
        if (b.type === 'def') fnDepth = Math.max(0, fnDepth - 1);
      }
      const prefix = closes;

      if (/^(?:import|from)\s+/.test(line)) {
        const m = /^import\s+([\w.]+)(?:\s+as\s+(\w+))?$/.exec(line);
        if (m && /^RPi\.GPIO$/.test(m[1])) out.push(prefix + 'var ' + (m[2] || 'GPIO') + ' = RPi.GPIO;');
        else if (m && /^gpiozero$/.test(m[1])) out.push(prefix + 'var ' + (m[2] || 'gpiozero') + ' = gpiozero;');
        else out.push(prefix);
        continue;
      }
      if (/^(?:global|nonlocal|del|assert)\b/.test(line)) { out.push(prefix + ';'); continue; }

      let m;
      if ((m = /^def\s+([A-Za-z_]\w*)\s*\((.*)\)\s*(?:->\s*[^:]+)?\s*:$/.exec(line))) {
        const params = m[2].replace(/\*\*/g, '...').replace(/\*/g, '...')
          .replace(/([A-Za-z_]\w*)\s*:\s*[^,=]+/g, '$1').trim();
        out.push(prefix + 'function* ' + m[1] + '(' + params + ') {');
        stack.push({ indent: indent, type: 'def' });
        fnDepth++;
        continue;
      }
      if ((m = /^if\s+(.+?)\s*:$/.exec(line))) {
        out.push(prefix + 'if (' + pyExpr(m[1]) + ') {');
        stack.push({ indent: indent, type: 'if' });
        continue;
      }
      if ((m = /^elif\s+(.+?)\s*:$/.exec(line))) {
        out.push(prefix + 'else if (' + pyExpr(m[1]) + ') {');
        stack.push({ indent: indent, type: 'if' });
        continue;
      }
      if (/^else\s*:$/.test(line)) {
        out.push(prefix + 'else {');
        stack.push({ indent: indent, type: 'else' });
        continue;
      }
      if ((m = /^while\s+(.+?)\s*:$/.exec(line))) {
        out.push(prefix + 'while (' + pyExpr(m[1]) + ') {');
        stack.push({ indent: indent, type: 'while' });
        continue;
      }
      if ((m = /^for\s+([A-Za-z_]\w*)\s+in\s+(.+?)\s*:$/.exec(line))) {
        const v = m[1], iter = m[2].trim();
        const rm = /^range\s*\((.*)\)$/.exec(iter);
        const decl = (fnDepth === 0 && !declared[v]) ? 'var ' : '';
        declared[v] = true;
        if (rm) {
          const args = rm[1].split(',').map(function (x) { return x.trim(); });
          let a = '0', b = '0', c = '1';
          if (args.length === 1) b = args[0];
          else { a = args[0]; b = args[1]; if (args[2]) c = args[2]; }
          const cmp = /^-\s*/.test(c) ? '>' : '<';
          out.push(prefix + 'for (' + decl + v + ' = ' + pyExpr(a) + '; ' + v + ' ' + cmp + ' ' +
            pyExpr(b) + '; ' + v + ' += ' + pyExpr(c) + ') {');
        } else {
          out.push(prefix + 'for (' + decl + v + ' of ' + pyExpr(iter) + ') {');
        }
        stack.push({ indent: indent, type: 'for' });
        continue;
      }
      if (/^try\s*:$/.test(line)) {
        out.push(prefix + 'try {');
        stack.push({ indent: indent, type: 'try' });
        continue;
      }
      if ((m = /^except(?:\s+([^:]+))?\s*:$/.exec(line))) {
        out.push(prefix + 'catch (__pyerr) {');
        stack.push({ indent: indent, type: 'except' });
        continue;
      }
      if (/^finally\s*:$/.test(line)) {
        out.push(prefix + 'finally {');
        stack.push({ indent: indent, type: 'finally' });
        continue;
      }
      if (/^(?:with|class|match)\b/.test(line)) {
        warnings.push('Bloco "' + line.split(/\s/)[0] + '" tratado de forma simplificada.');
        out.push(prefix + 'if (true) {');
        stack.push({ indent: indent, type: 'block' });
        continue;
      }

      // pausas Python → yield
      if ((m = /^(?:(?:time|utime)\.)?(sleep_ms|sleep_us|sleep)\s*\((.+)\)$/.exec(line))) {
        const ms = m[1] === 'sleep_ms' ? m[2] : m[1] === 'sleep_us' ? '(' + m[2] + ') / 1000' : '1000 * (' + m[2] + ')';
        out.push(prefix + 'yield {type:"delay", ms: (' + ms + ')};');
        continue;
      }
      if (/^(?:break|continue|pass)$/.test(line)) {
        out.push(prefix + (line === 'pass' ? ';' : line + ';'));
        continue;
      }
      if ((m = /^return\b\s*(.*)$/.exec(line))) {
        out.push(prefix + 'return' + (m[1] ? ' ' + pyExpr(m[1]) : '') + ';');
        continue;
      }
      if ((m = /^raise\s+(.+)$/.exec(line))) {
        out.push(prefix + 'throw new Error(String(' + pyExpr(m[1]) + '));');
        continue;
      }
      // atribuição a nome simples (declara "var" no escopo global do script)
      if ((m = /^([A-Za-z_]\w*)\s*(=|\+=|-=|\*=|\/=|%=)\s*(.+)$/.exec(line))) {
        let decl = '';
        if (m[2] === '=' && fnDepth === 0 && !declared[m[1]]) { decl = 'var '; declared[m[1]] = true; }
        out.push(prefix + decl + m[1] + ' ' + m[2] + ' ' + pyExpr(m[3]) + ';');
        continue;
      }
      out.push(prefix + pyExpr(line) + ';');
    }
    while (stack.length) { out.push('}'); stack.pop(); }
    return { code: out.join('\n'), warnings: warnings };
  }

  function compilePython(source, opts) {
    opts = opts || {};
    const t = transpilePython(source);
    try {
      const factory = new Function('__api', 'with (__api) {\nfunction* __py_main() {\n' + t.code +
        '\n}\nreturn { setup: __py_main, loop: null }; }');
      return { ok: true, factory: factory, code: t.code, warnings: t.warnings, lang: 'python', toolchain: opts.toolchain || null };
    } catch (e) {
      const diag = locateSyntaxError(t.code, source, e);
      return {
        ok: false, error: diag.error, rawError: diag.rawError, line: diag.line,
        column: diag.column, sourceLine: diag.sourceLine, frame: diag.frame, hint: diag.hint,
        code: t.code, warnings: t.warnings, lang: 'python', toolchain: opts.toolchain || null
      };
    }
  }

  function detectLanguage(source) {
    const s = String(source || '');
    if (/^\s*(?:from|import)\s+(?:machine|micropython|utime|time|RPi|gpiozero|board|digitalio|busio|microcontroller|adafruit_\w+)\b/m.test(s)) return 'python';
    if (/^\s*def\s+[A-Za-z_]\w*\s*\([^)]*\)\s*(?:->[^:]+)?\s*:/m.test(s)) return 'python';
    if (/^\s*(?:while|for|if|elif|else)\b[^\n{;]*:\s*$/m.test(s)) return 'python';
    return 'cpp';
  }

  function compile(source, opts) {
    opts = opts || {};
    let lang = opts.lang || 'auto';
    if (lang === 'auto' || lang === 'micropython') lang = detectLanguage(source);
    if (lang === 'python') return compilePython(source, opts);
    return compileCpp(source, opts);
  }

  function compileCpp(source, opts) {
    const t = transpile(source, opts);
    const lang = (opts && opts.lang === 'c') || /^PIC/i.test((opts && opts.family) || '') ? 'c' : 'cpp';
    const missing = findMissingSemicolon(t.code);
    if (missing) {
      const src = String(source || '').replace(/\r\n?/g, '\n').split('\n');
      const line = Math.min(Math.max(1, missing.line), src.length || 1);
      const frame = [];
      for (let i = Math.max(1, line - 2); i <= Math.min(src.length, line + 2); i++) {
        frame.push((i === line ? '>' : ' ') + String(i).padStart(4, ' ') + ' | ' + src[i - 1]);
      }
      return {
        ok: false,
        error: 'linha ' + missing.line + ':' + missing.column + ' — esperado ";" no fim da instrução',
        rawError: 'Missing semicolon',
        line: missing.line, column: missing.column,
        sourceLine: src[line - 1] || '',
        frame: frame.join('\n'),
        hint: 'Em C/C++ toda instrução termina com ponto e vírgula. Ex.: digitalWrite(2, HIGH);',
        code: t.code, warnings: t.warnings, lang: lang
      };
    }
    try {
      const factory = new Function('__api', 'with (__api) {\n' + t.code + '\nreturn { setup: typeof setup !== "undefined" ? setup : (typeof main !== "undefined" ? main : null), loop: typeof loop !== "undefined" ? loop : null }; }');
      return { ok: true, factory: factory, code: t.code, warnings: t.warnings, generatorFunctions: t.generatorFunctions, lang: lang, toolchain: opts.toolchain || null };
    } catch (e) {
      const diag = locateSyntaxError(t.code, source, e);
      return {
        ok: false, error: diag.error, rawError: diag.rawError, line: diag.line,
        column: diag.column, sourceLine: diag.sourceLine, frame: diag.frame,
        hint: diag.hint, code: t.code, warnings: t.warnings, lang: lang, toolchain: opts.toolchain || null
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* runtime                                                             */
  /* ------------------------------------------------------------------ */
  function fmtPrintf(fmt, args) {
    let i = 0;
    return String(fmt).replace(/%([0-9.]*)([dsxXfuc%])/g, function (m, width, type) {
      if (type === '%') return '%';
      const a = args[i++];
      if (type === 'd' || type === 'u') return String(parseInt(a, 10) || 0);
      if (type === 'x') return (parseInt(a, 10) || 0).toString(16);
      if (type === 'X') return (parseInt(a, 10) || 0).toString(16).toUpperCase();
      if (type === 'f') { const dec = width.indexOf('.') >= 0 ? parseInt(width.split('.')[1], 10) : 2; return (parseFloat(a) || 0).toFixed(dec); }
      if (type === 'c') return String.fromCharCode(parseInt(a, 10) || 0);
      return String(a);
    });
  }

  // métodos C++ comuns em String
  if (!String.prototype.toInt) {
    Object.defineProperty(String.prototype, 'toInt', { value: function () { return parseInt(this, 10) || 0; }, configurable: true });
    Object.defineProperty(String.prototype, 'toFloat', { value: function () { return parseFloat(this) || 0; }, configurable: true });
    Object.defineProperty(String.prototype, 'c_str', { value: function () { return String(this); }, configurable: true });
    Object.defineProperty(String.prototype, 'equals', { value: function (s) { return String(this) === String(s); }, configurable: true });
    Object.defineProperty(String.prototype, 'equalsIgnoreCase', { value: function (s) { return String(this).toLowerCase() === String(s).toLowerCase(); }, configurable: true });
    Object.defineProperty(String.prototype, 'reserve', { value: function () { return this; }, configurable: true });
    Object.defineProperty(String.prototype, 'remove', { value: function (i, n) { const s = String(this); return n === undefined ? s.slice(0, i) : s.slice(0, i) + s.slice(i + n); }, configurable: true });
    Object.defineProperty(String.prototype, 'replaceAll', { value: function (a, b) { return String(this).split(String(a)).join(String(b)); }, configurable: true });
  }

  function Runtime(opts) {
    this.ref = String(opts.ref || 'U1').toUpperCase();
    this.sim = opts.sim || null;
    this.project = opts.project || null;
    this.world = opts.world || null;
    this.mcu = opts.mcu || null;
    this.env = opts.env || (this.sim ? this.sim.env : {});
    this.virtualTime = 0;
    this.serial = { lines: [], input: '', onLine: null, echo: [] };
    this.pinState = {};
    this.outputs = {};
    this.tones = {};
    this.servos = {};
    this.displays = {};
    this.ledStrips = {};
    this.files = {};
    this.eeprom = {};
    this.wifi = { connected: false, ip: '0.0.0.0', ssid: '', status: 0, ap: false, rssi: -48 };
    this.loopCount = 0;
    this.running = false;
    this.error = null;
    this.errorLine = 0;
    this.serialBuf = '';
    this.api = this.buildApi();
    this.setupGen = null;
    this.loopGen = null;
    this.setupDone = false;
    this.waitUntil = 0;
    this.lastStepEvents = [];
  }

  Runtime.prototype.resolvePin = function (pin) {
    const model = (this.mcu && this.mcu.part && this.mcu.part.model) || {};
    const pins = (this.mcu && this.mcu.part && this.mcu.part.pins) || {};
    if (typeof pin === 'number' && isFinite(pin)) {
      const a = model.aliases && model.aliases[String(pin)];
      if (a) return a;
      if (pins['D' + pin]) return 'D' + pin;
      if (pins['IO' + pin]) return 'IO' + pin;
      if (pins['GP' + pin]) return 'GP' + pin;
      return String(pin);
    }
    const s = String(pin === undefined || pin === null ? '' : pin);
    if (model.aliases && model.aliases[s]) return model.aliases[s];
    if (pins[s]) return s;
    return s;
  };

  Runtime.prototype.log = function (kind, msg) {
    this.serial.lines.push({ t: this.virtualTime, kind: kind || 'out', text: String(msg) });
    if (this.serial.lines.length > 400) this.serial.lines.shift();
    if (this.serial.onLine) { try { this.serial.onLine(this.serial.lines[this.serial.lines.length - 1]); } catch (e) {} }
  };

  Runtime.prototype.setPinMode = function (pin, mode, pullup) {
    const logical = this.resolvePin(pin);
    this.pinState[logical] = this.pinState[logical] || { mode: 'input', value: 0 };
    this.pinState[logical].mode = mode;
    this.pinState[logical].pullup = !!pullup;
    if (this.sim) this.sim.setPin(this.ref, logical, mode, this.pinState[logical].value, !!pullup);
    return logical;
  };
  Runtime.prototype.digitalWrite = function (pin, value) {
    const logical = this.setPinMode(pin, 'output');
    const v = value ? 1 : 0;
    this.pinState[logical].value = v;
    this.outputs[logical] = v ? 3.3 : 0;
    if (this.sim) this.sim.setPin(this.ref, logical, 'output', v);
  };
  Runtime.prototype.analogWrite = function (pin, value, max) {
    const logical = this.setPinMode(pin, 'pwm');
    const range = max || 255;
    const duty = Math.max(0, Math.min(1, Number(value) / range));
    this.pinState[logical].value = duty;
    this.outputs[logical] = duty * 3.3;
    if (this.sim) this.sim.setPin(this.ref, logical, 'pwm', duty);
  };
  Runtime.prototype.digitalRead = function (pin) {
    const logical = this.resolvePin(pin);
    const st = this.pinState[logical];
    if (st && st.mode === 'output') return st.value ? 1 : 0;
    if (st && st.mode === 'pwm') return st.value > 0.5 ? 1 : 0;
    const pv = this.sim && this.sim.lastResult && this.sim.lastResult.pinVoltages && this.sim.lastResult.pinVoltages[this.ref];
    let v = pv && pv[logical] !== undefined ? pv[logical] : 0;
    if (st && st.pullup && v < 1) v = 3.3;
    return v > 1.4 ? 1 : 0;
  };
  Runtime.prototype.analogRead = function (pin) {
    const logical = this.resolvePin(pin);
    const model = (this.mcu && this.mcu.part && this.mcu.part.model) || {};
    const pv = this.sim && this.sim.lastResult && this.sim.lastResult.pinVoltages && this.sim.lastResult.pinVoltages[this.ref];
    let v = pv && pv[logical] !== undefined ? pv[logical] : 0;
    const vref = model.adcRef || 3.3;
    const bits = model.adcBits || 10;
    const max = Math.pow(2, bits) - 1;
    return Math.max(0, Math.min(max, Math.round(v / vref * max)));
  };
  // Comando de alto nível para o inversor discreto: o firmware informa
  // frequência, marcha e sentido; o motor recebe essa ordem via estágio de
  // potência modelado no engine. Os seis GPIOs de gate são modulados para
  // que o esquema e a telemetria mostrem o chaveamento.
  Runtime.prototype.setInverter = function (freq, run, dir, pins, ramp) {
    const cmd = {
      freq: Math.max(0, Math.min(400, Number(freq) || 0)),
      run: !!run,
      dir: Number(dir) < 0 ? -1 : 1,
      ramp: Math.max(1, Number(ramp) || 20)
    };
    this.inverter = cmd;
    if (this.sim && this.sim.setInverter) this.sim.setInverter(this.ref, cmd);
    const list = (pins && pins.length === 6) ? pins : [12, 13, 14, 27, 26, 25];
    const modelPins = (this.mcu && this.mcu.part && this.mcu.part.pins) || {};
    const ang = (this.virtualTime / 1000) * cmd.freq * 2 * Math.PI;
    for (let i = 0; i < 6; i++) {
      const logical = this.resolvePin(list[i]);
      if (!modelPins[logical]) continue;
      const phase = ang + Math.floor(i / 2) * 2 * Math.PI / 3;
      let duty = 0;
      if (cmd.run) duty = 0.5 + 0.45 * Math.sin(phase);
      const v = i % 2 === 0 ? duty : 1 - duty;
      this.analogWrite(list[i], Math.round(Math.max(0, Math.min(1, v)) * 255), 255);
    }
  };

  Runtime.prototype.setServo = function (pin, angle) {
    const logical = this.resolvePin(pin);
    this.servos[logical] = Math.max(0, Math.min(180, angle));
    this.outputs[logical] = this.servos[logical] / 180;
    if (typeof this.onServoMove === 'function') { try { this.onServoMove(logical, this.servos[logical]); } catch (e) {} }
  };
  // HC-SR04: devolve a distância em cm. O robô conectado sobrescreve este
  // método com o sensor ultrassônico físico do chassi.
  Runtime.prototype.sonarCm = function () { return 0; };
  // TCS34725: leitura RGBC. O robô liga isso ao sensor de cor do chassi.
  Runtime.prototype.colorData = function () {
    const idx = Number((this.env && this.env.color) || 0);
    const map = [[0, 0, 0, 0], [255, 20, 20, 300], [20, 220, 40, 300], [30, 60, 255, 300], [240, 220, 30, 300]];
    const v = map[idx] || map[0];
    return { r: v[0], g: v[1], b: v[2], c: v[3] || (v[0] + v[1] + v[2]) };
  };
  Runtime.prototype.colorTemperature = function () { return 4500; };
  Runtime.prototype.colorLux = function () { return Math.round(Number((this.env && this.env.lux) || 320)); };
  Runtime.prototype.irCodeValue = function () { return Number((this.env && this.env.ir) || 0); };
  Runtime.prototype.stepperMoved = function (obj, steps) {
    if (typeof this.onStepperMove === 'function') { try { this.onStepperMove(obj, steps); } catch (e) {} }
  };
  Runtime.prototype.tone = function (pin, freq) {
    const logical = this.resolvePin(pin);
    this.tones[logical] = { freq: Number(freq) || 440, on: true };
  };
  Runtime.prototype.noTone = function (pin) {
    const logical = this.resolvePin(pin);
    this.tones[logical] = { freq: 0, on: false };
  };

  Runtime.prototype.buildApi = function () {
    const self = this;
    const world = this.world;
    const api = {};

    api.String = function (v, digits) {
      // Arduino: String(valor, casasDecimais) — não é base numérica.
      if (typeof v === 'number' && digits !== undefined) {
        const d = Math.max(0, Math.min(10, Math.floor(Number(digits) || 0)));
        return v.toFixed(d);
      }
      return v === undefined || v === null ? '' : String(v);
    };
    api.F = function (s) { return s; };
    api.HIGH = 1; api.LOW = 0; api.INPUT = 0; api.OUTPUT = 1; api.INPUT_PULLUP = 2; api.INPUT_PULLDOWN = 3;
    api.LED_BUILTIN = (this.mcu && this.mcu.part && this.mcu.part.model && this.mcu.part.model.aliases && this.mcu.part.model.aliases.LED_BUILTIN) || 'IO2';
    api.DHT11 = 11; api.DHT22 = 22; api.AM2302 = 22;
    api.WL_CONNECTED = 3; api.WL_DISCONNECTED = 6; api.WL_IDLE_STATUS = 0;
    api.WIFI_STA = 1; api.WIFI_AP = 2; api.WIFI_AP_STA = 3;
    api.HTTP_GET = 'GET'; api.HTTP_POST = 'POST'; api.HTTP_ANY = 'ANY';
    api.A0 = 'A0'; api.A1 = 'A1'; api.A2 = 'A2'; api.A3 = 'A3'; api.A4 = 'A4'; api.A5 = 'A5';
    api.A6 = 'A6'; api.A7 = 'A7';

    // ---- Python embarcado: MicroPython (machine) e Raspberry Pi ----------
    function pyPinName(id) {
      if (typeof id === 'number' && isFinite(id)) {
        const pins = (self.mcu && self.mcu.part && self.mcu.part.pins) || {};
        if (pins['GPIO' + id]) return 'GPIO' + id;
        if (pins['GP' + id]) return 'GP' + id;
        if (pins['D' + id]) return 'D' + id;
        // Pico: Pin(25) é o LED da placa, que no esquema é o alias GP25.
        const aliases = (self.mcu && self.mcu.part && self.mcu.part.model && self.mcu.part.model.aliases) || {};
        if (aliases.LED_BUILTIN === 'GP' + id) return aliases.LED_BUILTIN;
        return 'GPIO' + id;
      }
      if (id && id._pin !== undefined) return id._pin;
      return self.resolvePin(id);
    }
    function PyPin(id, mode, pull) {
      if (!(this instanceof PyPin)) return new PyPin(id, mode, pull);
      const pin = this;
      this._pin = pyPinName(id);
      this._mode = mode === PyPin.OUT ? 'output' : 'input';
      self.setPinMode(this._pin, this._mode, mode === PyPin.PULL_UP);
      this.value = function (v) {
        if (arguments.length) { self.digitalWrite(pin._pin, v ? 1 : 0); return; }
        return self.digitalRead(pin._pin);
      };
      this.on = function () { self.digitalWrite(pin._pin, 1); return pin; };
      this.off = function () { self.digitalWrite(pin._pin, 0); return pin; };
      this.high = this.on;
      this.low = this.off;
      this.toggle = function () { self.digitalWrite(pin._pin, self.digitalRead(pin._pin) ? 0 : 1); return pin; };
      this.init = function (m, p) {
        pin._mode = m === PyPin.OUT ? 'output' : 'input';
        self.setPinMode(pin._pin, pin._mode, m === PyPin.PULL_UP || p === PyPin.PULL_UP);
        return pin;
      };
      this.irq = function () { return pin; };
    }
    PyPin.IN = 0; PyPin.OUT = 1; PyPin.OPEN_DRAIN = 2; PyPin.PULL_UP = 3; PyPin.PULL_DOWN = 4;
    function PyADC(pin, atten, width) {
      if (!(this instanceof PyADC)) return new PyADC(pin, atten, width);
      this._pin = pyPinName(pin);
      this._width = width || 12;
      this.atten = function (a) { if (a !== undefined) this._atten = a; return this; };
      this.width = function (w) { if (w !== undefined) this._width = w; return this; };
      this.read = function () { return self.analogRead(this._pin); };
      this.read_u16 = function () {
        const bits = (self.mcu && self.mcu.part && self.mcu.part.model && self.mcu.part.model.adcBits) || 12;
        const max = Math.pow(2, bits) - 1;
        return Math.round(self.analogRead(this._pin) / (max || 1) * 65535);
      };
      this.read_uv = function () { return Math.round(self.analogRead(this._pin) / 4095 * 3300000); };
    }
    PyADC.ATTN_0DB = 0; PyADC.ATTN_2_5DB = 1; PyADC.ATTN_6DB = 2; PyADC.ATTN_11DB = 3;
    function PyPWM(pin, freq, duty) {
      if (!(this instanceof PyPWM)) return new PyPWM(pin, freq, duty);
      this._pin = pyPinName(pin);
      this._freq = 1000;
      self.setPinMode(this._pin, 'pwm');
      if (freq !== undefined) this.freq(freq);
      if (duty !== undefined) this.duty_u16(duty);
    }
    PyPWM.prototype.freq = function (f) { if (f !== undefined) this._freq = f; return this._freq; };
    PyPWM.prototype.duty_u16 = function (v) { self.analogWrite(this._pin, v === undefined ? 0 : v, 65535); return this; };
    PyPWM.prototype.duty_ns = function (v) { self.analogWrite(this._pin, v === undefined ? 0 : v, 20000000); return this; };
    PyPWM.prototype.duty = function (v) { self.analogWrite(this._pin, v === undefined ? 0 : v, 1023); return this; };
    PyPWM.prototype.deinit = function () { self.setPinMode(this._pin, 'input'); };
    function PyI2C(id, scl, sda, freq) {
      if (!(this instanceof PyI2C)) return new PyI2C(id, scl, sda, freq);
      this.id = id; this.scl = scl; this.sda = sda; this.freq = freq || 400000;
      this.scan = function () { return []; };
      this.readfrom_mem = function (addr, reg, n) { return new Uint8Array(n || 1); };
      this.writeto_mem = function () {};
      this.readfrom = function (addr, n) { return new Uint8Array(n || 1); };
      this.writeto = function () {};
    }
    api.Pin = PyPin; api.ADC = PyADC; api.PWM = PyPWM; api.I2C = PyI2C;
    api.machine = { Pin: PyPin, ADC: PyADC, PWM: PyPWM, I2C: PyI2C, freq: function () { return 125000000; }, reset: function () {}, soft_reset: function () {} };
    api.time = {
      sleep: function (s) { self.virtualTime += Math.max(0, Number(s) || 0) * 1000; },
      sleep_ms: function (ms) { self.virtualTime += Math.max(0, Number(ms) || 0); },
      sleep_us: function (us) { self.virtualTime += Math.max(0, Number(us) || 0) / 1000; },
      ticks_ms: function () { return Math.floor(self.virtualTime); },
      ticks_us: function () { return Math.floor(self.virtualTime * 1000); },
      time: function () { return Math.floor(self.virtualTime / 1000); },
      monotonic: function () { return self.virtualTime / 1000; },
      time_ns: function () { return Math.floor(self.virtualTime * 1000000); }
    };
    api.utime = api.time;
    api.print = function () {
      self.log('out', Array.prototype.slice.call(arguments).map(String).join(' ') + '\n');
    };
    api.sleep = function (s) { self.virtualTime += Math.max(0, Number(s) || 0) * 1000; };

    // gpiozero: LED/Button com propriedades no estilo Python
    function PyLED(pin, activeHigh) {
      if (!(this instanceof PyLED)) return new PyLED(pin, activeHigh);
      const led = this;
      this._pin = pyPinName(pin);
      this._active = activeHigh === false ? 0 : 1;
      self.setPinMode(this._pin, 'output');
      Object.defineProperty(this, 'value', {
        configurable: true,
        get: function () { return self.digitalRead(led._pin) ? led._active : 1 - led._active; },
        set: function (v) { self.digitalWrite(led._pin, (v ? 1 : 0) === led._active ? 1 : 0); }
      });
      Object.defineProperty(this, 'is_lit', { get: function () { return !!led.value; } });
    }
    PyLED.prototype.on = function () { this.value = 1; return this; };
    PyLED.prototype.off = function () { this.value = 0; return this; };
    PyLED.prototype.toggle = function () { this.value = this.value ? 0 : 1; return this; };
    PyLED.prototype.blink = function (on, off) {
      this.on();
      self.virtualTime += Math.max(0, Number(on) || 0.5) * 1000;
      this.off();
      self.virtualTime += Math.max(0, Number(off) || 0.5) * 1000;
      return this;
    };
    function PyButton(pin, pullUp) {
      if (!(this instanceof PyButton)) return new PyButton(pin, pullUp);
      const btn = this;
      this._pin = pyPinName(pin);
      this._pullUp = pullUp !== false;
      self.setPinMode(this._pin, 'input', this._pullUp);
      Object.defineProperty(this, 'is_pressed', {
        get: function () { const v = !!self.digitalRead(btn._pin); return btn._pullUp ? !v : v; }
      });
      Object.defineProperty(this, 'value', { get: function () { return btn.is_pressed; } });
      this.when_pressed = null; this.when_released = null;
      this.wait_for_press = function () {};
      this.wait_for_release = function () {};
    }
    api.gpiozero = { LED: PyLED, Button: PyButton, DigitalOutputDevice: PyLED, DigitalInputDevice: PyButton, PWMLED: PyLED };
    api.LED = PyLED; api.Button = PyButton;

    // RPi.GPIO (Raspberry Pi/Linux)
    function gpioPin(pin) {
      if (typeof pin === 'number' && isFinite(pin)) return pyPinName(pin);
      return self.resolvePin(pin);
    }
    const gpio = {
      BCM: 11, BOARD: 10, OUT: 1, IN: 0, HIGH: 1, LOW: 0, PUD_OFF: 20, PUD_UP: 11, PUD_DOWN: 21, RISING: 31, FALLING: 32, BOTH: 33,
      setmode: function () {}, setwarnings: function () {}, cleanup: function () {},
      setup: function (pin, mode, pull) {
        self.setPinMode(gpioPin(pin), mode === 1 ? 'output' : 'input', pull === 11);
      },
      output: function (pin, val) { self.digitalWrite(gpioPin(pin), val); },
      input: function (pin) { return self.digitalRead(gpioPin(pin)); },
      wait_for_edge: function () { return 0; },
      add_event_detect: function () {}, remove_event_detect: function () {},
      PWM: function (pin, freq) {
        const p = gpioPin(pin);
        self.setPinMode(p, 'pwm');
        return {
          start: function (d) { self.analogWrite(p, d === undefined ? 0 : d, 100); },
          ChangeDutyCycle: function (d) { self.analogWrite(p, d === undefined ? 0 : d, 100); },
          ChangeFrequency: function () {}, stop: function () { self.setPinMode(p, 'input'); }
        };
      }
    };
    api.RPi = { GPIO: gpio };
    api.GPIO = gpio;


    api.pinMode = function (pin, mode) { self.setPinMode(pin, mode === api.OUTPUT ? 'output' : 'input', mode === api.INPUT_PULLUP); };
    api.digitalWrite = function (pin, val) { self.digitalWrite(pin, val); };
    api.digitalRead = function (pin) { return self.digitalRead(pin); };
    api.analogRead = function (pin) { return self.analogRead(pin); };
    api.analogWrite = function (pin, val) { self.analogWrite(pin, val, 255); };
    self.ledc = {};
    api.ledcSetup = function (ch, freq, bits) { self.ledc[ch] = { freq: freq, bits: bits || 8, pin: self.ledc[ch] && self.ledc[ch].pin }; return freq; };
    api.ledcAttachPin = function (pin, ch) {
      if (!self.ledc[ch]) self.ledc[ch] = { bits: 8 };
      self.ledc[ch].pin = pin;
      self.setPinMode(pin, 'pwm');
    };
    api.ledcWrite = function (ch, duty) {
      const st = self.ledc[ch];
      if (st && st.pin !== undefined) self.analogWrite(st.pin, duty, Math.pow(2, st.bits || 8) - 1);
      self.lastLedc = self.lastLedc || {};
      self.lastLedc[ch] = duty;
    };
    api.inverterSet = function (freq, run, dir, pins, ramp) { self.setInverter(freq, run, dir, pins, ramp); };
    api.inverterStatus = function () {
      const st = (self.sim && self.sim.state && self.sim.state.inverter) || {};
      return {
        freq: st.freq || 0, rpm: st.rpm || 0, bus: st.bus || 0,
        current: st.current || 0, voltage: st.voltage || 0, dir: st.dir || 1,
        run: !!st.run
      };
    };
    api.motorStatus = function (ref) {
      const list = (self.sim && self.sim.state && self.sim.state.motors) || {};
      const key = ref === undefined ? Object.keys(list)[0] : String(ref).toUpperCase();
      const st = list[key] || {};
      return { rpm: st.rpm || 0, current: st.current || 0, voltage: st.voltage || 0 };
    };
    api.tone = function (pin, freq, dur) { self.tone(pin, freq); };
    api.noTone = function (pin) { self.noTone(pin); };
    api.delay = function (ms) { self.virtualTime += Math.max(0, Number(ms) || 0); };
    api.delayMicroseconds = function (us) { self.virtualTime += (Number(us) || 0) / 1000; };
    api.millis = function () { return Math.floor(self.virtualTime); };
    api.micros = function () { return Math.floor(self.virtualTime * 1000); };
    api.map = function (x, a, b, c, d) { if (b === a) return c; return c + (x - a) * (d - c) / (b - a); };
    api.constrain = function (x, a, b) { return Math.min(b, Math.max(a, x)); };
    api.min = Math.min; api.max = Math.max; api.abs = Math.abs; api.round = Math.round;
    api.floor = Math.floor; api.ceil = Math.ceil; api.sqrt = Math.sqrt; api.pow = Math.pow;
    api.sin = Math.sin; api.cos = Math.cos; api.tan = Math.tan; api.atan2 = Math.atan2;
    api.isnan = isNaN; api.isinf = function (v) { return !isFinite(v); };
    api.randomSeed = function () {};
    api.random = function (a, b) { if (b === undefined) { b = a; a = 0; } return Math.floor(a + Math.random() * (b - a)); };
    api.bitRead = function (v, b) { return (v >> b) & 1; };
    api.bitSet = function (v, b) { return v | (1 << b); };
    api.bitClear = function (v, b) { return v & ~(1 << b); };
    api.bitWrite = function (v, b, x) { return x ? (v | (1 << b)) : (v & ~(1 << b)); };
    api.lowByte = function (v) { return v & 0xFF; };
    api.highByte = function (v) { return (v >> 8) & 0xFF; };
    api.pulseIn = function () { return 0; };
    api.attachInterrupt = function () {};
    api.detachInterrupt = function () {};

    // Serial
    api.Serial = {
      begin: function () {}, end: function () {},
      print: function () { self.log('out', Array.prototype.slice.call(arguments).map(String).join('')); },
      println: function () { self.log('out', Array.prototype.slice.call(arguments).map(String).join('') + '\n'); },
      printf: function (fmt) { self.log('out', fmtPrintf(fmt, Array.prototype.slice.call(arguments, 1)) + '\n'); },
      write: function (v) { self.log('out', String.fromCharCode(v)); },
      available: function () { return self.serial.input.length; },
      read: function () { return self.serial.input.length ? self.serial.input.charCodeAt(0) : -1; },
      readString: function () { const s = self.serial.input; self.serial.input = ''; return s; },
      readStringUntil: function (ch) {
        const i = self.serial.input.indexOf(ch);
        if (i < 0) { const s = self.serial.input; self.serial.input = ''; return s; }
        const s = self.serial.input.slice(0, i); self.serial.input = self.serial.input.slice(i + 1); return s;
      },
      flush: function () {}, setTimeout: function () {}
    };

    // DHT / BME280
    api.DHT = function (pin, type) {
      this.pin = pin; this.type = type || 22;
      this.begin = function () {};
      this.readTemperature = function (f) { const c = envNum('temperature', 24) + (Math.sin(self.virtualTime / 3000) * 0.3); return f ? c * 9 / 5 + 32 : +c.toFixed(1); };
      this.readHumidity = function () { return +(envNum('humidity', 55) + Math.sin(self.virtualTime / 5000) * 1.5).toFixed(1); };
      this.readHeatIndex = function () { return this.readTemperature(); };
    };
    function BME(envKey) {
      return function () {
        this.begin = function () { return true; };
        this.readTemperature = function () { return +(envNum('temperature', 24.5) + Math.sin(self.virtualTime / 4000) * 0.2).toFixed(2); };
        this.readHumidity = function () { return +(envNum('humidity', 55) + Math.sin(self.virtualTime / 7000) * 1).toFixed(2); };
        // Adafruit_BME280 devolve pressão em Pa (ex.: 101320).
        this.readPressure = function () { return Math.round((envNum('pressure', 1013.2) + Math.sin(self.virtualTime / 9000) * 0.4) * 100); };
        this.readAltitude = function (sea) { const p = this.readPressure() / 100; return +(44330 * (1 - Math.pow(p / (sea || 1013.25), 0.1903))).toFixed(1); };
        this.seaLevelForAltitude = function () { return 1013.25; };
        this.takeForcedMeasurement = function () {};
      };
    }
    api.Adafruit_BME280 = BME();
    api.Adafruit_BMP280 = BME();
    api.BMP280 = api.Adafruit_BMP280;
    api.Adafruit_BME680 = function (addr) {
      const b = new (BME())();
      b.begin = function () { return true; };
      b.readGas = function () { return Math.round(10000 + (envNum('gas', 120)) * 180); };
      b.setTemperatureOversampling = function () {};
      b.setHumidityOversampling = function () {};
      b.setPressureOversampling = function () {};
      b.setIIRFilterSize = function () {};
      b.setGasHeater = function () {};
      b.performReading = function () { return true; };
      b.gasResistance = 120000;
      return b;
    };

    // Sensores I2C/SPI/GPIO comerciais (valores vindos do ambiente de bancada)
    function envNum(key, fb) {
      const e = self.env || {};
      const map = e[key + 'Refs'];
      if (map) {
        const keys = Object.keys(map);
        if (keys.length === 1) return map[keys[0]];
        const parts = (self.project && self.project.parts) || [];
        for (let i = 0; i < parts.length; i++) if (map[parts[i].ref] !== undefined) return map[parts[i].ref];
      }
      return e[key] === undefined ? fb : e[key];
    }
    function envTemp() { return +((envNum('temperature', 24.5)) + Math.sin(self.virtualTime / 3000) * 0.2).toFixed(2); }
    function envHum() { return +((envNum('humidity', 55)) + Math.sin(self.virtualTime / 5000) * 0.8).toFixed(2); }
    api.Adafruit_SHT31 = function (addr) {
      this.addr = addr || 0x44;
      this.begin = function (a) { if (a) this.addr = a; return true; };
      this.readTemperature = function () { return envTemp(); };
      this.readHumidity = function () { return envHum(); };
      this.heater = function () {};
      this.reset = function () {};
    };
    api.SHT31 = api.Adafruit_SHT31;
    api.Adafruit_SGP30 = function () {
      this.begin = function () { return true; };
      this.IAQinit = function () { return true; };
      this.TVOC = function () { return Math.round(100 + envNum('gas', 120)); };
      this.eCO2 = function () { return Math.round(400 + envNum('gas', 120) * 4); };
      this.setIAQBaseline = function () {};
    };
    api.Adafruit_CCS811 = function () {
      this.begin = function () { return true; };
      this.available = function () { return true; };
      this.readData = function () { return true; };
      this.getTVOC = function () { return Math.round(80 + envNum('gas', 120) * 0.7); };
      this.geteCO2 = function () { return Math.round(400 + envNum('gas', 120) * 4); };
      this.setEnvironmentalData = function () {};
    };
    api.Adafruit_INA219 = function (addr) {
      this.addr = addr || 0x40;
      this.begin = function (a) { if (a) this.addr = a; return true; };
      this.getBusVoltage_V = function () { return +(envNum('voltage', 12)).toFixed(2); };
      this.getShuntVoltage_mV = function () { return +(envNum('current', 1.2) * 10).toFixed(2); };
      this.getCurrent_mA = function () { return +(envNum('current', 1.2) * 1000).toFixed(1); };
      this.getPower_mW = function () { return +(envNum('voltage', 12) * envNum('current', 1.2) * 1000).toFixed(0); };
    };
    api.Adafruit_VL53L0X = function () {
      this.begin = function () { return true; };
      this.readRange = function () { return Math.round(envNum('distance', 35) * 10); };
      this.readRangeStatus = function () { return 0; };
      this.setMeasurementTimingBudget = function () {};
      this.timeoutOccurred = function () { return false; };
    };
    api.Adafruit_MLX90614 = function (addr) {
      this.addr = addr || 0x5A;
      this.begin = function () { return true; };
      this.readObjectTempC = function () { return +(envTemp() + 6).toFixed(2); };
      this.readAmbientTempC = function () { return envTemp(); };
    };
    api.Adafruit_MAX31865 = function (cs, wires) {
      this.cs = cs; this.wires = wires || 3;
      this.begin = function () { return true; };
      this.temperature = function () { return envTemp(); };
      this.fault = function () { return 0; };
      this.clearFault = function () {};
    };
    api.MAX6675 = function (cs) {
      this.cs = cs;
      this.begin = function () {};
      this.readCelsius = function () { return envTemp() + 2; };
    };
    api.HX711 = function (dout, sck) {
      let scale = 1, offset = 0;
      this.begin = function () {};
      this.set_scale = function (s) { scale = s || 1; };
      this.tare = function () { offset = envNum('weight', 2) * 1000; };
      this.read = function () { return Math.round((envNum('weight', 2) * 1000 - offset)); };
      this.get_units = function () { return +((envNum('weight', 2))).toFixed(3); };
      this.is_ready = function () { return true; };
      this.power_down = function () {}; this.power_up = function () {};
    };
    api.BH1750 = function (addr) {
      this.addr = addr || 0x23;
      this.begin = function (a) { return true; };
      this.readLightLevel = function () { return +(envNum('lux', 320)).toFixed(1); };
      this.powerOn = function () {};
      this.configure = function () {};
    };
    api.TinyGPSPlus = function () {
      const e = self.env.gps || { lat: -23.5505, lon: -46.6333, sats: 8 };
      const loc = { lat: function () { return e.lat; }, lng: function () { return e.lon; }, isValid: function () { return true; }, isUpdated: function () { return true; } };
      const sat = { value: function () { return e.sats || 8; }, isValid: function () { return true; } };
      this.location = loc;
      this.satellites = sat;
      this.hdop = { value: function () { return 0.9; } };
      this.course = { deg: function () { return 0; } };
      this.speed = { kmph: function () { return 0; } };
      this.encode = function () { return true; };
      this.charsProcessed = function () { return 100; };
    };
    api.Adafruit_TSL2561 = function () {
      this.begin = function () { return true; };
      this.getLux = function () { return Math.round(envNum('lux', 320)); };
      this.setGain = function () {}; this.setIntegrationTime = function () {};
      this.enableAutoRange = function () {};
    };
    api.ADS1115 = function (addr) {
      this.addr = addr || 0x48;
      this.begin = function () { return true; };
      this.readADC_SingleEnded = function (ch) { return Math.round(800 + (envNum('pot', 0.5) * 20000)); };
      this.computeVolts = function (raw) { return raw * 0.000125; };
      this.setGain = function () {};
    };
    api.MCP4725 = function (addr) {
      this.addr = addr || 0x60;
      this.begin = function () { return true; };
      this.setVoltage = function (v, persist) { self.dacVolts = v; return true; };
      this.setRawValue = function (v) { self.dacRaw = v; return true; };
    };
    api.Adafruit_PWMServoDriver = function (addr) {
      const channels = {};
      this.addr = addr || 0x40;
      this.begin = function () { return true; };
      this.setPWMFreq = function () {};
      this.setPWM = function (ch, on, off) { channels[ch] = { on: on, off: off }; self.pwmChannels = channels; };
      this.writeMicroseconds = function (ch, us) { channels[ch] = { us: us }; self.pwmChannels = channels; };
      this.setOscillatorFrequency = function () {};
    };
    api.PCA9685 = api.Adafruit_PWMServoDriver;
    api.Keypad = function (keymap, rowPins, colPins) {
      const map = keymap || [['1', '2', '3', 'A'], ['4', '5', '6', 'B'], ['7', '8', '9', 'C'], ['*', '0', '#', 'D']];
      this.getKey = function () {
        const pressed = (self.env && self.env.key) || null;
        if (!pressed) return 'NO_KEY';
        const v = String(pressed).toUpperCase();
        for (let r = 0; r < map.length; r++) for (let c = 0; c < map[r].length; c++) if (map[r][c] === v) return v;
        return 'NO_KEY';
      };
      this.waitForKey = function () { const k = this.getKey(); return k === 'NO_KEY' ? 0 : k.charCodeAt(0); };
      this.addEventListener = function () {};
      this.setDebounceTime = function () {};
    };

    // Servo
    api.Servo = function () {
      this.pin = null; this.angle = 0;
      this.attach = function (pin) { this.pin = pin; self.setPinMode(pin, 'output'); };
      this.detach = function () {};
      this.write = function (a) { this.angle = Number(a); self.setServo(this.pin, this.angle); };
      this.writeMicroseconds = function (us) { this.angle = (Number(us) - 500) / 2000 * 180; self.setServo(this.pin, this.angle); };
      this.read = function () { return this.angle; };
    };

    /* ---------------------------------------------------------------- */
    /* Bibliotecas reais de sensores/atuadores de robótica               */
    /* ---------------------------------------------------------------- */
    // NewPing (HC-SR04): dispara TRIG, mede o pulso no ECHO em µs.
    api.NewPing = function (trigger, echo, maxCm) {
      this.trigger_pin = trigger; this.echo_pin = echo; this.max_cm = maxCm || 200;
      this.ping_cm = function () { return self.sonarCm(trigger, echo); };
      this.ping_in = function () { return Math.round(self.sonarCm(trigger, echo) / 2.54); };
      this.ping = function () { return self.sonarCm(trigger, echo) * 58; };
      this.ping_median = function () { return self.sonarCm(trigger, echo); };
      this.timer_stop = function () {};
    };
    // Adafruit TCS34725: cor RGB/clear por I2C (0x29).
    api.Adafruit_TCS34725 = function (integration, gain) {
      this.integration = integration || 0; this.gain = gain || 0;
      this.begin = function () { return true; };
      this.setIntegrationTime = function () {};
      this.setGain = function () {};
      this.enable = function () {}; this.disable = function () {};
      this.getRawData = function () {
        const d = self.colorData();
        return [d.r, d.g, d.b, d.c];
      };
      this.getRGB = function () {
        const d = self.colorData();
        const c = d.c || 1;
        return [Math.round(d.r * 255 / c), Math.round(d.g * 255 / c), Math.round(d.b * 255 / c)];
      };
      this.getColorTemperature = function () { return Math.round(self.colorTemperature()); };
      this.getLux = function () { return Math.round(self.colorLux()); };
    };
    // Sensor de campo magnético A3144 (saída digital open-collector).
    api.A3144 = function (pin) {
      this.pin = pin;
      this.begin = function () {};
      this.read = function () { return self.digitalRead(pin) ? 0 : 1; };
      this.detected = function () { return !!this.read(); };
    };
    // IRremote: receptor VS1838 (38 kHz). O simulador entrega o código atual.
    api.IRrecv = function (pin) {
      this.pin = pin; this.decoded = { value: 0, command: 0, repeat: false };
      this.begin = function () {};
      this.enableIRIn = function () {};
      this.decode = function (results) { const v = self.irCodeValue(); if (!v) return false; this.decoded = { value: v, command: v & 0xFF, repeat: false }; if (results) results.value = v; return true; };
      this.resume = function () {};
      this.blink13 = function () {};
    };
    api.decode_results = function () { this.value = 0; this.command = 0; this.repeat = false; };
    api.IRAM_ATTR = undefined;

    // Stepper (biblioteca Stepper.h): 4 fios, passos por volta.
    api.Stepper = function (steps, p1, p2, p3, p4) {
      this.stepsPerRev = Math.max(1, Number(steps) || 200);
      this.pins = [p1, p2, p3, p4].filter(function (v) { return v !== undefined; });
      this.pin1 = p1; this.pin2 = p2; this.pin3 = p3; this.pin4 = p4;
      this._pos = 0; this._rpm = 30;
      this.setSpeed = function (rpm) { this._rpm = Number(rpm) || 30; };
      this.step = function (n) { const d = Math.round(Number(n) || 1); this._pos += d; self.stepperMoved(this, d); };
    };
    // AccelStepper: modos FULL4WIRE/DRIVER (bitmask) com posição alvo.
    api.AccelStepper = function (mode, p1, p2, p3, p4) {
      const numeric = typeof mode === 'number';
      this.mode = numeric ? mode : 4;
      this.pins = numeric ? [p1, p2, p3, p4].filter(function (v) { return v !== undefined; }) : [mode, p1, p2, p3].filter(function (v) { return v !== undefined; });
      this.pin1 = this.pins[0]; this.pin2 = this.pins[1];
      this.stepsPerRev = 2048;
      this._pos = 0; this._target = 0; this._maxSpeed = 1000; this._speed = 1000; this._accel = 0;
      this.setMaxSpeed = function (v) { this._maxSpeed = Number(v) || 1000; };
      this.setSpeed = function (v) { this._speed = Number(v) || 1000; };
      this.setAcceleration = function (v) { this._accel = Number(v) || 0; };
      this.moveTo = function (t) { this._target = Math.round(Number(t) || 0); };
      this.move = function (rel) { this._target = this._pos + Math.round(Number(rel) || 0); };
      this.run = function () {
        if (this._pos === this._target) return false;
        const d = this._target - this._pos;
        this._pos = this._target;
        self.stepperMoved(this, d);
        return true;
      };
      this.runSpeed = function () { if (this._speed <= 0) return false; this._pos += 1; self.stepperMoved(this, 1); return true; };
      this.runSpeedToPosition = function () { return this.run(); };
      this.stop = function () { this._target = this._pos; };
      this.currentPosition = function () { return this._pos; };
      this.targetPosition = function () { return this._target; };
      this.distanceToGo = function () { return this._target - this._pos; };
      this.setCurrentPosition = function (p) { this._pos = Math.round(Number(p) || 0); this._target = this._pos; };
      this.setPinsInverted = function () {};
      this.isRunning = function () { return this._pos !== this._target; };
    };
    api.AccelStepper.FULL4WIRE = 4; api.AccelStepper.FULL3WIRE = 3;
    api.AccelStepper.DRIVER = 1; api.AccelStepper.HALF4WIRE = 8;
    api.MPU6050 = function (addr) {
      this.addr = addr || 0x68;
      this.begin = function () { return true; };
      this.getEvent = function () { return [0, 0, 0, 0, 0, 0]; };
      this.getMotion6 = function () { return [0, 0, 0, 0, 0, 0]; };
      this.getAcceleration = function () { return [0, 0, 1]; };
      this.getTemperature = function () { return 25; };
    };
    api.Adafruit_MPU6050 = api.MPU6050;
    // constantes usadas pelos sketches
    api.TCS34725_INTEGRATIONTIME_50MS = 0xEB; api.TCS34725_GAIN_4X = 0x01;
    api.TCS34725_INTEGRATIONTIME_101MS = 0xD6; api.TCS34725_GAIN_16X = 0x02;
    api.TCS34725_RED = 0x16; api.TCS34725_GREEN = 0x18; api.TCS34725_BLUE = 0x1A; api.TCS34725_CLEAR = 0x14;
    api.NEO_GRB = 0x06; api.NEO_RGB = 0x00; api.NEO_KHZ800 = 0x02; api.NEO_KHZ400 = 0x01;

    // displays
    api.LiquidCrystal_I2C = function (addr, cols, rows) {
      const key = 'lcd:' + (addr || 0x27);
      self.displays[key] = self.displays[key] || { type: 'lcd', cols: cols || 16, rows: rows || 2, lines: ['', ''], cursor: [0, 0], backlight: true };
      const d = self.displays[key];
      this.init = function () {}; this.begin = function () {};
      this.backlight = function () { d.backlight = true; };
      this.noBacklight = function () { d.backlight = false; };
      this.clear = function () { d.lines = new Array(d.rows).fill(''); d.cursor = [0, 0]; };
      this.setCursor = function (c, r) { d.cursor = [c || 0, r || 0]; };
      this.print = function (v) {
        const row = d.cursor[1] || 0;
        let line = (d.lines[row] || '').padEnd(d.cols, ' ');
        const text = String(v);
        line = line.slice(0, d.cursor[0]) + text + line.slice(d.cursor[0] + text.length);
        d.lines[row] = line.slice(0, d.cols);
        d.cursor[0] += text.length;
      };
      this.println = function (v) { this.print(v); d.cursor[0] = 0; d.cursor[1] = Math.min(d.rows - 1, d.cursor[1] + 1); };
      this.write = function (v) { this.print(String.fromCharCode(v)); };
    };
    api.LiquidCrystal = api.LiquidCrystal_I2C;

    api.Adafruit_SSD1306 = function (w, h) {
      const key = 'oled:' + (w || 128) + 'x' + (h || 64);
      self.displays[key] = self.displays[key] || { type: 'oled', cols: 21, rows: 8, lines: new Array(8).fill(''), cursor: [0, 0] };
      const d = self.displays[key];
      this.begin = function () { return true; };
      this.clearDisplay = function () { d.lines = new Array(d.rows).fill(''); d.cursor = [0, 0]; };
      this.setTextSize = function () {};
      this.setTextColor = function () {};
      this.setCursor = function (x, y) { d.cursor = [Math.floor((x || 0) / 6), Math.floor((y || 0) / 8)]; };
      this.print = function (v) {
        const row = d.cursor[1] || 0;
        let line = (d.lines[row] || '').padEnd(d.cols, ' ');
        const text = String(v);
        line = line.slice(0, d.cursor[0]) + text + line.slice(d.cursor[0] + text.length);
        d.lines[row] = line.slice(0, d.cols);
        d.cursor[0] += text.length;
      };
      this.println = function (v) { this.print(v); d.cursor[0] = 0; d.cursor[1] = Math.min(d.rows - 1, d.cursor[1] + 1); };
      this.display = function () {};
      this.drawPixel = function () {};
      this.drawRect = function () {};
      this.fillRect = function () {};
      this.drawCircle = function () {};
      this.setRotation = function () {};
      this.setTextWrap = function () {};
    };
    api.TFT_eSPI = function () {
      const key = 'tft';
      self.displays[key] = self.displays[key] || { type: 'tft', cols: 32, rows: 16, lines: new Array(16).fill(''), cursor: [0, 0] };
      const d = self.displays[key];
      this.init = function () {}; this.setRotation = function () {}; this.fillScreen = function () { d.lines = new Array(d.rows).fill(''); };
      this.setTextColor = function () {}; this.setTextSize = function () {}; this.setCursor = function (x, y) { d.cursor = [Math.floor((x || 0) / 6), Math.floor((y || 0) / 8)]; };
      this.print = function (v) { const row = d.cursor[1] || 0; let line = (d.lines[row] || '').padEnd(d.cols, ' '); const text = String(v); d.lines[row] = (line.slice(0, d.cursor[0]) + text).slice(0, d.cols); d.cursor[0] += text.length; };
      this.drawString = function (text, x, y) { this.setCursor(x, y); this.print(text); };
    };

    api.Adafruit_NeoPixel = function (n, pin) {
      const key = 'strip:' + pin;
      self.ledStrips[key] = self.ledStrips[key] || { n: n || 8, colors: new Array(n || 8).fill(0) };
      const s = self.ledStrips[key];
      this.begin = function () {};
      this.setPixelColor = function (i, r, g, b) {
        let col;
        if (g === undefined) col = r;
        else col = (r << 16) | (g << 8) | b;
        // Adafruit usa 0x00RRGGBB
        if (typeof r === 'object') col = r;
        s.colors[i] = col;
      };
      this.show = function () {};
      this.clear = function () { s.colors = new Array(s.n).fill(0); };
      this.Color = function (r, g, b) { return (r << 16) | (g << 8) | b; };
      this.setBrightness = function () {};
    };
    api.Adafruit_GFX = function () {};

    // Wi-Fi
    function macOf(ref) {
      const s = String(ref || 'U');
      const a = s.charCodeAt(0) & 0xFF;
      const b = (s.length > 1 ? s.charCodeAt(1) : 0) & 0xFF;
      const hex = function (v) { return ('0' + v.toString(16).toUpperCase()).slice(-2); };
      return '24:6F:28:' + hex(a) + ':' + hex(b) + ':01';
    }
    function publishWebServers(ip) {
      if (!self.webServers) return;
      // Ao trocar de rede o IP muda: o servidor antigo deste robô sai do ar para
      // não deixar um WebServer fantasma no IP anterior.
      if (self._webIp && self._webIp !== ip) {
        self.webServers.forEach(function (srv) {
          const key = self._webIp + ':' + srv.port;
          const old = world.services[key];
          if (old && old.meta && old.meta.ref === self.ref) world.unpublish(self._webIp, srv.port);
        });
      }
      self._webIp = ip;
      self.webServers.forEach(function (srv) {
        if (!srv.running) return;
        world.publish(ip, srv.port, function (req) { return self.dispatchWeb(srv, req); }, { ref: self.ref });
      });
    }
    // A interface (painel Wi-Fi) pode reconectar o robô sem recompilar o sketch;
    // o WebServer em execução precisa acompanhar o novo IP.
    self.republishWeb = function () {
      if (self.wifi && self.wifi.ip && self.wifi.ip !== '0.0.0.0') publishWebServers(self.wifi.ip);
    };
    /* Callbacks do usuário (MQTT, WebSocket, ESP-NOW) também são geradores no
       firmware compilado: executa até o fim e avança o tempo virtual nos delay(). */
    function callUser(fn, args) {
      if (typeof fn !== 'function') return null;
      let r;
      try { r = fn.apply(null, args || []); }
      catch (e) { self.logError('callback: ' + e.message); return null; }
      if (r && typeof r.next === 'function') {
        let guard = 0;
        while (guard++ < 20000) {
          const n = r.next();
          if (n.done) break;
          const y = n.value || {};
          if (y.type === 'delay') self.virtualTime += Math.max(0, Number(y.ms) || 0);
          else if (y.type === 'tick') self.loopCount++;
          else if (y.type === 'waitUntil') self.waitUntil = Math.max(self.waitUntil || 0, self.virtualTime + Math.max(0, Number(y.ms) || 0));
        }
      }
      return r;
    }
    const WiFi = {
      begin: function (ssid, pass) {
        const r = world.connect(self.ref + (self.index || ''), ssid, pass, { hostname: self.ref.toLowerCase() });
        self.wifi.ssid = ssid;
        self.wifi.status = r.ok ? 3 : 6;
        self.wifi.connected = r.ok;
        self.wifi.ap = false;
        self.wifi.ip = r.ip;
        if (r.ok) publishWebServers(r.ip);
        self.log('wifi', (r.ok ? 'Conectado a ' : 'Falha em ') + ssid + ' — IP ' + r.ip);
        return r.ok ? 3 : 6;
      },
      disconnect: function () { world.disconnect(self.ref); self.wifi = { connected: false, ip: '0.0.0.0', ssid: '', status: 6, ap: false, rssi: -80 }; },
      status: function () { return self.wifi.status; },
      localIP: function () { return self.wifi.ip; },
      SSID: function () { return self.wifi.ssid; },
      RSSI: function () { return self.wifi.connected ? -48 : 0; },
      macAddress: function () { return macOf(self.ref); },
      setHostname: function () {}, getHostname: function () { return self.ref.toLowerCase(); },
      setSleep: function () {}, setAutoReconnect: function () {}, persistent: function () {},
      setAutoConnect: function () {}, waitForConnectResult: function () { return self.wifi.status; },
      config: function () {}, setDNS: function () {}, softAPConfig: function () {},
      mode: function (m) { self.wifi.mode = m; },
      softAP: function (ssid, pass) {
        const r = world.addRouter(ssid, pass, { owner: self.ref, ap: true });
        self.wifi.ap = true; self.wifi.ip = r.gateway; self.wifi.connected = true; self.wifi.status = 3; self.wifi.ssid = ssid;
        publishWebServers(r.gateway);
        self.log('wifi', 'SoftAP "' + ssid + '" — gateway ' + r.gateway + (pass ? ' (protegido)' : ' (aberto)'));
        return true;
      },
      softAPdisconnect: function () {
        if (self.wifi.ap) world.stopRouter(self.wifi.ssid, self.ref);
        self.wifi.ap = false; self.wifi.ip = '0.0.0.0'; self.wifi.connected = false; self.wifi.status = 6;
        return true;
      },
      softAPgetStationNum: function () {
        const r = world.routers[self.wifi.ssid];
        return r ? Object.keys(r.clients).length : 0;
      },
      softAPSSID: function () { return self.wifi.ssid; },
      softAPIP: function () { return self.wifi.ap ? self.wifi.ip : '0.0.0.0'; },
      scanNetworks: function () { return Object.keys(world.routers).length; },
      networkName: function (i) { return Object.keys(world.routers)[i] || ''; },
      encryptionType: function () { return 3; },
      channel: function () { return 6; }
    };
    api.WiFi = WiFi;
    api.WiFiMulti = function () { this.addAP = function () {}; this.run = function () { return WiFi.begin(self.wifi.ssid || 'CircuitoLab', 'circuitolab'); }; };

    api.HTTPClient = function () {
      this.url = ''; this.body = ''; this.code = 0; this.headers = {};
      this.begin = function (url) { this.url = String(url); return true; };
      this.addHeader = function (k, v) { this.headers[k] = v; };
      this.GET = function () { const r = world.httpSync({ url: this.url, method: 'GET', fromIp: self.wifi.ip }); this.code = r.status; this.body = r.body || ''; return r.status; };
      this.POST = function (body) { const r = world.httpSync({ url: this.url, method: 'POST', body: String(body || ''), fromIp: self.wifi.ip }); this.code = r.status; this.body = r.body || ''; return r.status; };
      this.getString = function () { return this.body; };
      this.getSize = function () { return this.body.length; };
      this.end = function () {};
      this.setTimeout = function () {};
    };

    api.WiFiClient = function () {
      this.host = ''; this.port = 80; this.buf = ''; this.resp = ''; this.pos = 0; this.req = null;
      this.connect = function (host, port) { this.host = host; this.port = port || 80; this.req = { head: [] }; return 1; };
      this.print = function (s) {
        if (!this.req) return;
        this.req.head.push(String(s));
        const txt = this.req.head.join('');
        if (/\r?\n\r?\n/.test(txt)) {
          const line = txt.split(/\r?\n/)[0] || '';
          const parts = line.split(' ');
          const method = (parts[0] || 'GET').toUpperCase();
          const path = parts[1] || '/';
          const r = world.httpSync({ method: method, url: 'http://' + this.host + ':' + this.port + path, body: txt.split(/\r?\n\r?\n/)[1] || '', fromIp: self.wifi.ip });
          this.resp = 'HTTP/1.1 ' + r.status + ' OK\r\nContent-Type: text/plain\r\nContent-Length: ' + (r.body || '').length + '\r\n\r\n' + (r.body || '');
          this.req = null; this.pos = 0;
        }
      };
      this.println = function (s) { this.print(String(s) + '\r\n'); };
      this.write = function (s) { this.print(String(s)); };
      this.available = function () { return Math.max(0, this.resp.length - this.pos); };
      this.read = function () { return this.pos < this.resp.length ? this.resp.charCodeAt(this.pos++) : -1; };
      this.readStringUntil = function (ch) { const i = this.resp.indexOf(ch, this.pos); if (i < 0) { const s = this.resp.slice(this.pos); this.pos = this.resp.length; return s; } const s = this.resp.slice(this.pos, i); this.pos = i + 1; return s; };
      this.readString = function () { const s = this.resp.slice(this.pos); this.pos = this.resp.length; return s; };
      this.stop = function () { this.resp = ''; this.pos = 0; };
      this.connected = function () { return this.available() > 0 || !!this.req; };
      this.setTimeout = function () {};
      this.flush = function () {};
    };

    // WebServer
    function WebServer(port) {
      this.port = port || 80;
      this.routes = [];
      this.notFound = null;
      this.running = false;
      this.current = null;
      this.response = null;
      this.serverLabel = 'HTTP';
    }
    WebServer.prototype.on = function (path, a, b) {
      const h = typeof a === 'function' ? a : b;
      const method = typeof a === 'string' ? a : 'ANY';
      if (typeof h === 'function') this.routes.push({ path: path, method: method, handler: h });
      return this;
    };
    WebServer.prototype.onNotFound = function (h) { this.notFound = h; return this; };
    WebServer.prototype.begin = function () {
      this.running = true;
      self.webServers = self.webServers || [];
      if (self.webServers.indexOf(this) < 0) self.webServers.push(this);
      const ip = self.wifi.ip && self.wifi.ip !== '0.0.0.0' ? self.wifi.ip : '192.168.4.100';
      self.wifi.ip = ip;
      world.publish(ip, this.port, function (req) { return self.dispatchWeb(this, req); }.bind(this), { ref: self.ref });
      self.log('http', 'WebServer em http://' + ip + ':' + this.port);
      return true;
    };
    WebServer.prototype.handleClient = function () { /* requisições são atendidas no publish */ };
    WebServer.prototype.send = function (code, type, body) {
      let payload = body === undefined ? '' : body;
      if (payload && typeof payload === 'object' && payload.buffer && typeof payload.length === 'number' && !Array.isArray(payload)) {
        try { payload = Array.prototype.map.call(payload, function (b) { return String.fromCharCode(b & 0xFF); }).join(''); } catch (e) { payload = String(payload); }
      }
      this.response = {
        status: code,
        headers: Object.assign({}, this._headers || {}, { 'content-type': type || 'text/plain' }),
        body: String(payload)
      };
    };
    WebServer.prototype.send_P = WebServer.prototype.send;
    WebServer.prototype.sendHeader = function (k, v) { this._headers = this._headers || {}; this._headers[String(k)] = String(v); return true; };
    WebServer.prototype.collectHeaders = function () {};
    WebServer.prototype.setContentLength = function () {};
    WebServer.prototype.sendContent = function (body) {
      if (this.response) this.response.body += String(body === undefined ? '' : body);
      else this.response = { status: 200, headers: Object.assign({}, this._headers || {}, { 'content-type': 'text/plain' }), body: String(body === undefined ? '' : body) };
    };
    WebServer.prototype.streamFile = function () { return 0; };
    WebServer.prototype.arg = function (name) {
      if (!this.current) return '';
      if (this.current.query && this.current.query[name] !== undefined) return String(this.current.query[name]);
      const body = this.current.body || '';
      if (body.indexOf('=') >= 0) {
        const q = {};
        body.split('&').forEach(function (kv) { const i = kv.indexOf('='); q[decodeURIComponent(i < 0 ? kv : kv.slice(0, i))] = decodeURIComponent((i < 0 ? '' : kv.slice(i + 1)).replace(/\+/g, ' ')); });
        if (q[name] !== undefined) return String(q[name]);
      }
      if (name === 'plain' || name === undefined || name === null) return body;
      return '';
    };
    WebServer.prototype.hasArg = function (name) { return this.arg(name) !== ''; };
    WebServer.prototype.uri = function () { return this.current ? this.current.path : '/'; };
    WebServer.prototype.method = function () { return this.current ? this.current.method : 'GET'; };
    WebServer.prototype.client = function () { return { remoteIP: function () { return self.current ? self.current.fromIp : '192.168.4.2'; } }; };
    WebServer.prototype.close = function () { this.running = false; world.unpublish(self.wifi.ip, this.port); };
    api.WebServer = WebServer;
    api.WiFiServer = function (port) {
      this.port = port || 80; this.running = false;
      this.begin = function () { this.running = true; world.publish(self.wifi.ip || '192.168.4.100', this.port, function (req) { return { status: 200, body: 'TCP ' + req.url }; }); };
      this.available = function () { return null; };
      this.setNoDelay = function () {};
      this.stop = function () {};
    };
    api.WiFiUDP = function () {
      this.begin = function () {}; this.beginPacket = function () {}; this.write = function () {}; this.endPacket = function () {};
      this.parsePacket = function () { return 0; }; this.read = function () { return ''; }; this.remoteIP = function () { return '192.168.4.2'; }; this.stop = function () {};
    };

    // rádio
    function RF24(ce, csn) {
      this.ce = ce; this.csn = csn; this.channel = 76; this.waddr = 'base'; this.raddr = 'base'; this.last = null; this.listening = [];
    }
    RF24.prototype.begin = function () { return true; };
    RF24.prototype.setChannel = function (c) { this.channel = c; };
    RF24.prototype.setPALevel = function () {};
    RF24.prototype.setDataRate = function () {};
    RF24.prototype.setAutoAck = function () {};
    RF24.prototype.openWritingPipe = function (addr) { this.waddr = String(addr); };
    RF24.prototype.openReadingPipe = function (n, addr) { this.raddr = String(addr); };
    RF24.prototype.startListening = function () {};
    RF24.prototype.stopListening = function () {};
    RF24.prototype.write = function (data) {
      let payload = typeof data === 'string' ? data : Array.isArray(data) ? data.map(function (c) { return typeof c === 'number' ? String.fromCharCode(c) : String(c); }).join('') : String(data);
      world.radioSend({ from: self.ref, address: this.waddr, channel: this.channel, payload: payload, maxLen: 32 });
      return true;
    };
    RF24.prototype.available = function () { return world.radioPeek(this.raddr, this.channel); };
    RF24.prototype.read = function (target) {
      const p = world.radioPoll(this.raddr, this.channel);
      if (!p) return false;
      this.last = p.payload;
      if (Array.isArray(target)) { for (let i = 0; i < target.length; i++) target[i] = i < p.payload.length ? p.payload.charCodeAt(i) : 0; }
      return true;
    };
    RF24.prototype.readString = function () { const p = world.radioPoll(this.raddr, this.channel); return p ? p.payload : ''; };
    RF24.prototype.printDetails = function () {};
    api.RF24 = RF24;
    function LoRaClass() { this.channel = 915; this.buf = ''; this.raddr = 'base'; this.waddr = 'base'; }
    LoRaClass.prototype.begin = function (freq) { this.freq = freq; return 1; };
    LoRaClass.prototype.setFrequency = function () {};
    LoRaClass.prototype.setTxPower = function () {};
    LoRaClass.prototype.setSpreadingFactor = function () {};
    LoRaClass.prototype.beginPacket = function () { this.buf = ''; return 1; };
    LoRaClass.prototype.print = function (s) { this.buf += String(s); };
    LoRaClass.prototype.write = function (s) { this.buf += String(s); };
    LoRaClass.prototype.endPacket = function () { world.radioSend({ from: self.ref, address: this.waddr, channel: this.channel, payload: this.buf, maxLen: 255 }); return 1; };
    LoRaClass.prototype.parsePacket = function () { return world.radioPeek(this.raddr, this.channel) ? 1 : 0; };
    LoRaClass.prototype.readString = function () { const p = world.radioPoll(this.raddr, this.channel); return p ? p.payload : ''; };
    LoRaClass.prototype.read = function () { return 0; };
    LoRaClass.prototype.available = function () { return this.parsePacket(); };
    LoRaClass.prototype.RSSI = function () { return -70; };
    api.LoRaClass = LoRaClass;
    api.LoRa = new LoRaClass();
    /* ---- MQTT (PubSubClient) ---- */
    api.PubSubClient = function (server, port) {
      this.netClient = null;
      if (server && typeof server === 'object') { this.netClient = server; server = 'broker.local'; port = 1883; }
      this.host = String(server || 'broker.local');
      this.port = port || 1883;
      this.clientId = '';
      this.user = ''; this.pass = '';
      this._cb = null;
      this._connected = false;
      this._subs = [];
      this.setServer = function (h, p) { this.host = String(h || 'broker.local'); this.port = p || 1883; return true; };
      this.setClient = function (c) { this.netClient = c; return true; };
      this.setCallback = function (cb) { this._cb = cb; return true; };
      this.setKeepAlive = function () { return true; };
      this.setBufferSize = function () { return true; };
      this.setSocketTimeout = function () { return true; };
      this.connect = function (id, user, pass) {
        if (!world) return false;
        this.clientId = String(id || (self.ref + '-client'));
        if (user !== undefined) this.user = String(user);
        if (pass !== undefined) this.pass = String(pass);
        const r = world.mqttConnect({ clientId: this.clientId, host: this.host, port: this.port, fromIp: self.wifi.ip, user: this.user, pass: this.pass });
        this._connected = !!(r && r.ok);
        self.log('mqtt', (this._connected ? 'Conectado' : 'Falha') + ' ao broker ' + this.host + ':' + this.port + ' como ' + this.clientId);
        return this._connected;
      };
      this.subscribe = function (topic, qos) {
        if (!this._connected) return 0;
        const topicS = typeof topic === 'string' ? topic : String(topic);
        if (world.mqttSubscribe(this.clientId, topicS)) {
          this._subs.push(topicS);
          return 1;
        }
        return 0;
      };
      this.unsubscribe = function (topic) { return world.mqttUnsubscribe(this.clientId, topic) ? 1 : 0; };
      this.publish = function (topic, payload, retain) {
        if (!this._connected) return 0;
        const body = typeof payload === 'string' ? payload : String(payload === undefined ? '' : payload);
        return world.mqttPublish(this.clientId, String(topic), body, retain === true) ? 1 : 0;
      };
      this.loop = function () {
        if (!this._connected) return false;
        const msgs = world.mqttMessages(this.clientId);
        for (let i = 0; i < msgs.length; i++) {
          const m = msgs[i];
          if (!this._cb) continue;
          callUser(this._cb, [m.topic, m.payload, m.payload.length]);
        }
        return this._connected;
      };
      this.connected = function () { return this._connected; };
      this.state = function () { return this._connected ? 0 : -1; };
      this.disconnect = function () { world.mqttDisconnect(this.clientId); this._connected = false; this._subs = []; };
    };

    /* ---- WebSocket (WebSocketsServer / WebSocketsClient) ---- */
    api.WStype_DISCONNECTED = 'disconnected';
    api.WStype_CONNECTED = 'connected';
    api.WStype_TEXT = 'text';
    api.WStype_BIN = 'binary';
    api.WStype_PING = 'ping';
    api.WStype_PONG = 'pong';

    function WebSocketsServer(port) {
      this.port = port || 81;
      this.running = false;
      this._onEvent = null;
      this._events = [];
    }
    WebSocketsServer.prototype.begin = function () {
      this.running = true;
      self.wsServers = self.wsServers || [];
      if (self.wsServers.indexOf(this) < 0) self.wsServers.push(this);
      const srv = this;
      const ip = self.wifi.ip && self.wifi.ip !== '0.0.0.0' ? self.wifi.ip : '192.168.4.100';
      world.wsServe(ip, this.port, {
        onOpen: function (ev) { srv._events.push({ type: 'connected', ev: ev }); },
        onClose: function (ev) { srv._events.push({ type: 'disconnected', ev: ev }); },
        onMessage: function (ev) { srv._events.push({ type: 'text', ev: ev }); }
      });
      self.log('ws', 'WebSocket em ws://' + ip + ':' + this.port);
      return true;
    };
    WebSocketsServer.prototype.onEvent = function (cb) { this._onEvent = cb; return true; };
    WebSocketsServer.prototype.loop = function () {
      while (this._events.length) {
        const e = this._events.shift();
        if (!this._onEvent) continue;
        const num = Math.max(0, Number(e.ev.num) || 0);
        if (e.type === 'text') callUser(this._onEvent, [num, 'text', e.ev.data, e.ev.data.length]);
        else if (e.type === 'connected') callUser(this._onEvent, [num, 'connected', '', 0]);
        else callUser(this._onEvent, [num, 'disconnected', '', 0]);
      }
    };
    WebSocketsServer.prototype.broadcastTXT = function (msg) {
      return world.wsBroadcast(self.wifi.ip, this.port, typeof msg === 'string' ? msg : String(msg));
    };
    WebSocketsServer.prototype.sendTXT = function (num, msg) {
      const list = world.wsClients(self.wifi.ip, this.port);
      const c = list[num];
      return c ? world.wsSendTo(c.id, msg) : false;
    };
    WebSocketsServer.prototype.connectedClients = function () { return world.wsClients(self.wifi.ip, this.port).length; };
    WebSocketsServer.prototype.close = function () {
      this.running = false;
      const h = world.wsHub(self.wifi.ip, this.port);
      h.server = null;
    };
    api.WebSocketsServer = WebSocketsServer;

    api.WebSocketsClient = function () {
      this._id = null;
      this._onEvent = null;
      this._events = [];
      this.begin = function (host, port, path) {
        const url = /^wss?:\/\//i.test(String(host)) ? String(host) : ('ws://' + host + ':' + (port || 81) + (path || '/'));
        const r = world.wsConnect(url, { fromIp: self.wifi.ip });
        this._id = r.ok ? r.id : null;
        self.log('ws', (r.ok ? 'Conectado a ' : 'Falha em ') + url);
        return !!r.ok;
      };
      this.onEvent = function (cb) { this._onEvent = cb; return true; };
      this.sendTXT = function (msg) { return this._id ? world.wsSend(this._id, msg) : false; };
      this.loop = function () {
        if (!this._id) return;
        const msgs = world.wsMessages(this._id);
        for (let i = 0; i < msgs.length; i++) {
          if (!this._onEvent) continue;
          callUser(this._onEvent, [0, 'text', msgs[i].data, msgs[i].data.length]);
        }
      };
      this.disconnect = function () { if (this._id) world.wsClose(this._id); this._id = null; };
    };

    /* ---- ESP-NOW ---- */
    function espMacBytes(mac) {
      if (Array.isArray(mac)) return mac.map(function (b) { return (typeof b === 'number' ? b : parseInt(String(b), 10) || 0) & 0xFF; });
      const s = String(mac === undefined || mac === null ? '' : mac);
      if (/^([0-9a-f]{2}[:\-]){5}[0-9a-f]{2}$/i.test(s)) return s.split(/[:\-]/).map(function (h) { return parseInt(h, 16) & 0xFF; });
      const out = [];
      for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xFF);
      return out;
    }
    function espMacString(mac) {
      if (Array.isArray(mac)) {
        return mac.map(function (b) { return ('0' + ((Number(b) || 0) & 0xFF).toString(16).toUpperCase()).slice(-2); }).join(':');
      }
      return String(mac);
    }
    api.esp_now_init = function () { self.espNowPeers = self.espNowPeers || []; return 0; };
    api.esp_now_send = function (mac, data) {
      const addr = espMacString(mac);
      let payload;
      if (typeof data === 'string') payload = data;
      else if (Array.isArray(data)) payload = data.map(function (c) { return String.fromCharCode((Number(c) || 0) & 0xFF); }).join('');
      else payload = String(data === undefined || data === null ? '' : data);
      world.radioSend({ from: self.ref, address: addr, channel: 1, payload: payload, macBytes: espMacBytes(mac) });
      if (api.__espSendCb) { callUser(api.__espSendCb, [espMacBytes(mac), 0]); }
      return 0;
    };
    api.esp_now_register_recv_cb = function (cb) {
      if (typeof cb !== 'function' || !world) return 0;
      const mine = macOf(self.ref).toUpperCase();
      world.radioListeners = world.radioListeners.filter(function (fn) { return fn.__espRef !== self.ref; });
      const fn = function (p) {
        if (String(p.from) === String(self.ref)) return;
        if ((p.channel || 1) !== 1) return;
        const addr = String(p.address || '').toUpperCase();
        const isMac = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(addr);
        if (isMac && addr !== mine && addr !== 'FF:FF:FF:FF:FF:FF') return;
        const raw = String(p.payload === undefined || p.payload === null ? '' : p.payload);
        const bytes = [];
        for (let i = 0; i < raw.length; i++) bytes.push(raw.charCodeAt(i) & 0xFF);
        try { callUser(cb, [espMacBytes(macOf(p.from || 'U')), raw, bytes.length]); } catch (e) { self.logError('ESP-NOW recv: ' + e.message); }
      };
      fn.__espRef = self.ref;
      world.radioListeners.push(fn);
      self.log('radio', 'ESP-NOW recepção registrada — MAC ' + macOf(self.ref));
      return 0;
    };
    api.esp_now_unregister_recv_cb = function () {
      if (!world) return 0;
      world.radioListeners = world.radioListeners.filter(function (fn) { return fn.__espRef !== self.ref; });
      return 0;
    };
    api.esp_now_register_send_cb = function (cb) { api.__espSendCb = cb; return 0; };
    api.esp_now_add_peer = function (mac) {
      self.espNowPeers = self.espNowPeers || [];
      const addr = espMacString(mac);
      if (self.espNowPeers.indexOf(addr) < 0) self.espNowPeers.push(addr);
      return 0;
    };
    api.esp_now_del_peer = function (mac) {
      const addr = espMacString(mac);
      self.espNowPeers = (self.espNowPeers || []).filter(function (p) { return p !== addr; });
      return 0;
    };
    api.esp_now_is_peer_exist = function (mac) { return (self.espNowPeers || []).indexOf(espMacString(mac)) >= 0; };
    api.esp_now_set_self_role = function () { return 0; };
    api.esp_now_get_self_role = function () { return 1; };
    api.esp_now_get_version = function () { return 1; };
    api.esp_now_set_pmk = function () { return 0; };
    api.esp_now_peer_num = function () { return (self.espNowPeers || []).length; };
    api.ESP_OK = 0;

    // armazenamento
    api.EEPROM = {
      read: function (a) { return self.eeprom[a] || 0; },
      write: function (a, v) { self.eeprom[a] = v & 0xFF; },
      update: function (a, v) { self.eeprom[a] = v & 0xFF; },
      get: function (a, v) { return self.eeprom[a] === undefined ? v : self.eeprom[a]; },
      put: function (a, v) { self.eeprom[a] = v; },
      commit: function () {}, begin: function () {}
    };
    api.Preferences = function () {};
    api.SPIFFS = {
      begin: function () { return true; },
      open: function (path, mode) { return { path: path, size: function () { return (self.files[path] || '').length; }, readString: function () { return self.files[path] || ''; }, print: function (s) { self.files[path] = (self.files[path] || '') + s; }, println: function (s) { self.files[path] = (self.files[path] || '') + s + '\n'; }, close: function () {}, exists: function () { return self.files[path] !== undefined; } }; },
      exists: function (p) { return self.files[p] !== undefined; },
      remove: function (p) { delete self.files[p]; }
    };
    /* ---- barramentos reais: I2C, SPI e UARTs ligados aos componentes do projeto ---- */
    const projectParts = (self.project && self.project.parts) || [];
    const i2cMap = {};
    const uartParts = [];
    projectParts.forEach(function (p) {
      const pm = p.part.model || {};
      if (pm.iface === 'i2c' && pm.addr) {
        const a = parseInt(String(pm.addr), 16);
        if (!isNaN(a)) (i2cMap[a] = i2cMap[a] || []).push(p);
      }
      if (pm.iface === 'uart' || pm.iface === 'rs485+ethernet') uartParts.push(p);
    });
    const envNow = function () { return self.env || {}; };
    function i2cPayload(addr, n) {
      const list = i2cMap[addr] || [];
      const p = list[0];
      const out = [];
      for (let i = 0; i < n; i++) out.push(0);
      if (!p) return out;
      const m = p.part.model || {};
      const e = envNow();
      const pick = function (key, dflt) {
        const map = e[key + 'Refs'];
        if (map && map[p.ref] !== undefined) return map[p.ref];
        return e[key] !== undefined ? e[key] : dflt;
      };
      const num = function (key, dflt) { const v = Number(pick(key, dflt)); return isFinite(v) ? v : dflt; };
      const put16 = function (v, off) {
        const x = Math.max(0, Math.min(65535, Math.round(v)));
        if (off < out.length) out[off] = (x >> 8) & 0xFF;
        if (off + 1 < out.length) out[off + 1] = x & 0xFF;
      };
      const hexBytes = function (s) {
        const h = String(s || '').replace(/[^0-9a-f]/gi, '');
        const a = [];
        for (let i = 0; i + 1 < h.length; i += 2) a.push(parseInt(h.substr(i, 2), 16));
        return a;
      };
      if ((m.measures || []).indexOf('temperature') >= 0) put16(num('temperature', 24) * 100 + 4000, 0);
      if ((m.measures || []).indexOf('humidity') >= 0) put16(num('humidity', 55) * 100, 2);
      if ((m.measures || []).indexOf('pressure') >= 0) put16(num('pressure', 1013) * 10, 4);
      if ((m.measures || []).indexOf('lux') >= 0) put16(num('lux', 320), 0);
      if ((m.measures || []).indexOf('distance') >= 0) put16(num('distance', 35) * 10, 0);
      if ((m.measures || []).indexOf('co2') >= 0 || (m.measures || []).indexOf('eco2') >= 0) put16(400 + num('gas', 120) * 4, 0);
      if ((m.measures || []).indexOf('tvoc') >= 0) put16(120 + num('gas', 120), 2);
      if ((m.measures || []).indexOf('current') >= 0) put16(num('current', 0) * 1000, 0);
      if ((m.measures || []).indexOf('voltage') >= 0) put16(num('voltage', 12) * 100, 0);
      if ((m.measures || []).indexOf('weight') >= 0) put16(num('weight', 0) * 1000, 0);
      if ((m.measures || []).indexOf('angle') >= 0) put16(self.encoderAngle || 0, 0);
      if ((m.measures || []).indexOf('nfc_uid') >= 0) {
        // Cartão de teste editável na aba Ambiente (UID + bloco em hexadecimal).
        const uid = hexBytes(pick('nfcuid', '04A23B7C'));
        for (let i = 0; i < 4 && i < out.length; i++) out[i] = uid[i] === undefined ? 0 : uid[i];
        const blk = hexBytes(pick('nfcblock', 'DEADBEEF'));
        for (let i = 0; i < blk.length && 4 + i < out.length; i++) out[4 + i] = blk[i];
      }
      return out;
    }
    const wire = {
      _addr: 0, _tx: [], _rx: [], _ri: 0, _log: [],
      begin: function () { return true; },
      setClock: function () {},
      beginTransmission: function (a) { this._addr = Number(a) || 0; this._tx = []; },
      write: function () {
        for (let i = 0; i < arguments.length; i++) this._tx.push(Number(arguments[i]) & 0xFF);
        return arguments.length;
      },
      endTransmission: function () {
        const ok = !!i2cMap[this._addr];
        const st = { addr: this._addr, bytes: this._tx.slice(), t: Math.round(self.virtualTime), ok: ok };
        this._log.push(st);
        if (this._log.length > 60) this._log.shift();
        return ok ? 0 : 2;
      },
      requestFrom: function (a, n) {
        this._rx = i2cPayload(Number(a) || 0, Number(n) || 0);
        this._ri = 0;
        return this._rx.length;
      },
      read: function () { return this._ri < this._rx.length ? this._rx[this._ri++] : 0; },
      available: function () { return Math.max(0, this._rx.length - this._ri); },
      scan: function () {
        const found = Object.keys(i2cMap).map(function (k) { return Number(k); }).sort(function (a, b) { return a - b; });
        self.log('i2c', 'scan: ' + found.map(function (a) { return '0x' + a.toString(16); }).join(' ') || 'nenhum dispositivo');
        return found;
      },
      devices: function () {
        return Object.keys(i2cMap).map(function (k) {
          return { addr: Number(k), ref: i2cMap[k][0].ref, name: i2cMap[k][0].part.name };
        });
      }
    };
    api.Wire = wire;
    api.Wire1 = wire;
    const spi = {
      _count: 0, _spiParts: [],
      begin: function () { return true; },
      beginTransaction: function () {}, endTransaction: function () {},
      setFrequency: function () {}, setDataMode: function () {},
      transfer: function (v) { this._count++; return v === undefined ? 0 : (v & 0xFF); },
      transfer16: function (v) { return v === undefined ? 0 : (v & 0xFFFF); }
    };
    projectParts.forEach(function (p) { const pm = p.part.model || {}; if (pm.iface === 'spi') spi._spiParts.push(p); });
    api.SPIClass = function () { return spi; };
    api.SPI = spi;

    // UARTs: cada porta vê sensores UART conectados ao projeto.
    const uartLast = {};
    function uartInbox(port) {
      let text = '';
      uartParts.forEach(function (p) {
        const pm = p.part.model || {};
        const key = port + ':' + p.ref;
        const now = Math.round(self.virtualTime);
        if (uartLast[key] && now - uartLast[key] < 500) return;
        uartLast[key] = now;
        const e = envNow();
        if (/NEO6M/.test(p.part.id)) {
          const g = e.gps || { lat: -23.5505, lon: -46.6333, sats: 8 };
          text += '$GPGGA,' + String(120000 + (now / 1000 | 0)).padStart(6, '0') + '.00,' +
            Math.abs(g.lat).toFixed(4) + ',' + (g.lat >= 0 ? 'S' : 'N') + ',' +
            Math.abs(g.lon).toFixed(4) + ',' + (g.lon >= 0 ? 'W' : 'E') + ',1,' +
            String(g.sats || 8).padStart(2, '0') + ',0.9,12.3,M,0.0,M,,*7E\r\n';
        } else if (/MHZ19|PMSA|PMS5003/.test(p.part.id)) {
          const co2 = Math.round(400 + (e.gas || 120) * 4);
          text += 'CO2=' + co2 + ' ppm PM2.5=' + (e.gas || 12) + '\r\n';
        } else if (/TFMINI/.test(p.part.id)) {
          text += 'DIST=' + Math.round(e.distance || 35) + ' cm\r\n';
        } else if (/SIM800|SIM7600/.test(p.part.id)) {
          text += 'OK\r\n';
        }
      });
      return text;
    }
    function makeUart(name, rx, tx) {
      return {
        port: name, rxPin: rx, txPin: tx, _buf: '',
        begin: function (baud) { self.log('uart', name + '.begin(' + (baud || 9600) + ') rx=' + rx + ' tx=' + tx); return true; },
        end: function () {},
        print: function () { self.log('uart', name + ': ' + Array.prototype.slice.call(arguments).map(String).join('')); },
        println: function () { self.log('uart', name + ': ' + Array.prototype.slice.call(arguments).map(String).join('') + '\n'); },
        printf: function (fmt) { self.log('uart', name + ': ' + fmtPrintf(fmt, Array.prototype.slice.call(arguments, 1))); },
        write: function (v) { self.log('uart', name + ': ' + String.fromCharCode(Number(v) || 0)); },
        flush: function () {}, setTimeout: function () {},
        available: function () {
          if (!this._buf) this._buf = uartInbox(this.port);
          return this._buf.length;
        },
        read: function () {
          if (!this._buf) this._buf = uartInbox(this.port);
          return this._buf.length ? this._buf.charCodeAt(0) : -1;
        },
        readString: function () { const s = this._buf || uartInbox(this.port); this._buf = ''; return s; },
        readStringUntil: function (ch) {
          if (!this._buf) this._buf = uartInbox(this.port);
          const i = this._buf.indexOf(ch);
          if (i < 0) { const s = this._buf; this._buf = ''; return s; }
          const s = this._buf.slice(0, i); this._buf = this._buf.slice(i + 1); return s;
        }
      };
    }
    api.Serial1 = makeUart('Serial1', 16, 17);
    api.Serial2 = makeUart('Serial2', 26, 27);
    api.SoftwareSerial = function (rx, tx) { return makeUart('SW' + rx, rx, tx); };
    self.i2c = wire;
    self.spi = spi;

    // microSD (arquivos em memória, visíveis na aba "Arquivos")
    api.FILE_READ = 'r'; api.FILE_WRITE = 'w'; api.FILE_APPEND = 'a';
    function SDFile(path, mode) {
      this.path = path; this.mode = mode || 'r';
      if (this.mode === 'w') self.files[path] = '';
      if (!self.sdMsgs) self.sdMsgs = [];
    }
    SDFile.prototype.isOpen = function () { return true; };
    SDFile.prototype.print = function (s) { self.files[this.path] = (self.files[this.path] || '') + String(s === undefined ? '' : s); };
    SDFile.prototype.println = function (s) { this.print((s === undefined ? '' : String(s)) + '\n'); };
    SDFile.prototype.write = function (s) {
      if (typeof s === 'number') this.print(String.fromCharCode(s));
      else if (Array.isArray(s)) s.forEach(function (c) { self.files[this.path] += String.fromCharCode(c); }, this);
      else this.print(s);
    };
    SDFile.prototype.readString = function () { return self.files[this.path] || ''; };
    SDFile.prototype.available = function () { return (self.files[this.path] || '').length; };
    SDFile.prototype.size = function () { return (self.files[this.path] || '').length; };
    SDFile.prototype.close = function () {};
    SDFile.prototype.flush = function () {};
    SDFile.prototype.seek = function () {};
    SDFile.prototype.name = function () { return this.path; };
    api.SD = {
      begin: function (cs) { self.sdReady = true; self.log('sys', 'microSD montado (CS ' + (cs === undefined ? '?' : cs) + ')'); return true; },
      open: function (path, mode) {
        if (mode === 'w' || mode === api.FILE_WRITE) self.files[path] = '';
        if (!self.files[path]) self.files[path] = '';
        return new SDFile(path, mode);
      },
      exists: function (p) { return self.files[p] !== undefined; },
      remove: function (p) { delete self.files[p]; return true; },
      mkdir: function () { return true; },
      totalBytes: function () { return 4 * 1024 * 1024 * 1024; },
      usedBytes: function () { return Object.keys(self.files).reduce(function (a, k) { return a + (self.files[k] || '').length; }, 0); },
      cardSize: function () { return 4 * 1024 * 1024 * 1024; },
      cardType: function () { return 'SDHC'; }
    };
    api.SdFat = api.SD;
    api.SdFile = SDFile;
    api.WiFiClientSecure = api.WiFiClient;
    api.ESP = { getChipModel: function () { return 'ESP32'; }, getChipCores: function () { return 2; }, getFreeHeap: function () { return 250000; } };
    api.esp_restart = function () {};
    api.esp_sleep_enable_timer_wakeup = function () {};
    api.esp_deep_sleep_start = function () {};

    // utilidades
    api.millisToTime = function (ms) { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    api.print = function () { self.log('out', Array.prototype.slice.call(arguments).map(String).join(' ') + '\n'); };

    // buffers/strings C
    api.__sprintf = function (fmt) { return fmtPrintf(fmt, Array.prototype.slice.call(arguments, 1)); };
    api.__strlen = function (s) { return String(s === undefined || s === null ? '' : s).length; };
    api.__strcmp = function (a, b) { a = String(a); b = String(b); return a < b ? -1 : (a > b ? 1 : 0); };
    api.__strncmp = function (a, b, n) { return api.__strcmp(String(a).slice(0, n), String(b).slice(0, n)); };
    api.__strstr = function (h, n) { const i = String(h).indexOf(String(n)); return i < 0 ? null : String(h).slice(i); };
    api.__atoi = function (v) { return parseInt(v, 10) || 0; };
    api.__atof = function (v) { return parseFloat(v) || 0; };
    api.__dtostrf = function (v, width, prec) {
      let s = Number(v || 0).toFixed(prec === undefined ? 2 : (Number(prec) || 0));
      while (s.length < (Number(width) || 0)) s = ' ' + s;
      return s;
    };
    api.__jsonStringify = function (d) { return JSON.stringify(d); };

    // ArduinoJson mínimo (objeto indexável)
    api.JsonDocument = function () {
      const store = {};
      return new Proxy(store, {
        get: function (t, k) {
          if (k === '__obj') return t;
          if (k === 'containsKey') return function (key) { return Object.prototype.hasOwnProperty.call(t, key); };
          if (k === 'isNull') return function () { return Object.keys(t).length === 0; };
          if (k === 'size') return function () { return Object.keys(t).length; };
          if (k === 'clear') return function () { Object.keys(t).forEach(function (x) { delete t[x]; }); };
          return t[k];
        },
        set: function (t, k, v) { t[k] = v; return true; }
      });
    };
    api.serializeJson = function (doc, out) {
      const s = JSON.stringify(doc);
      if (out && typeof out.print === 'function') { out.print(s); return s.length; }
      return s.length;
    };
    api.deserializeJson = function (doc, text) {
      try {
        const o = JSON.parse(String(text));
        Object.keys(o).forEach(function (k) { doc[k] = o[k]; });
      } catch (e) { self.log('err', 'JSON inválido: ' + e.message); }
      return 0;
    };
    api.measureJson = function (doc) { return JSON.stringify(doc).length; };

    // constantes e utilidades do Arduino/ESP32
    api.FALLING = 2; api.RISING = 3; api.CHANGE = 1;
    api.ON = 1; api.OFF = 0; api.LSBFIRST = 0; api.MSBFIRST = 1;
    api.DEFAULT = 0; api.EXTERNAL = 1;
    api.digitalPinToInterrupt = function (p) { return p; };
    api.analogReadResolution = function () {};
    api.analogSetAttenuation = function () {};
    api.MDNS = { begin: function () { return true; }, addService: function () {}, end: function () {} };
    api.LittleFS = api.SPIFFS;
    api.CONTENT_LENGTH_UNKNOWN = -1;
    api.ESP.restart = function () {};
    api.ESP.getFreeHeap = function () { return 250000; };
    return api;
  };

  function errorLineOf(e) {
    const m = /<anonymous>:(\d+):(\d+)/.exec(String((e && e.stack) || ''));
    if (!m) return 0;
    return Math.max(1, parseInt(m[1], 10) - 1); // desconta a linha do wrapper "with"
  }

  Runtime.prototype.dispatchWeb = function (server, req) {
    server.current = req;
    server.response = null;
    server._headers = {};
    const method = String(req.method || 'GET').toUpperCase();
    const route = server.routes.filter(function (r) {
      const pathOk = r.path === req.path || (r.path.endsWith('*') && req.path.startsWith(r.path.slice(0, -1)));
      if (!pathOk) return false;
      const m = String(r.method || 'GET').toUpperCase();
      return m === 'ANY' || m === method;
    })[0];
    const handler = route ? route.handler : server.notFound;
    if (handler) {
      try {
        const r = handler();
        if (r && typeof r.next === 'function') {
          // handlers geradores: delay/tick são resolvidos na hora (HTTP é síncrono)
          const t0 = Date.now();
          let guard = 0;
          while (guard++ < 80000) {
            const n = r.next();
            if (n.done) break;
            const y = n.value || {};
            if (y.type === 'delay') this.virtualTime += Math.max(0, Number(y.ms) || 0);
            else if (y.type === 'tick') this.loopCount++;
            if (server.response) break; // já respondeu: não precisa continuar o handler
            if ((guard & 127) === 0 && Date.now() - t0 > 25) break;
          }
        }
      } catch (e) {
        const line = errorLineOf(e);
        this.logError('handler HTTP' + (line ? ' (linha ' + line + ')' : '') + ': ' + e.message);
        if (!server.response) server.send(500, 'text/plain', 'Erro no handler: ' + e.message);
      }
    }
    if (!server.response) server.send(404, 'text/plain', '404 — rota não encontrada em ' + req.path);
    const res = server.response;
    server.current = null;
    server.response = null;
    return res;
  };

  Runtime.prototype.logError = function (msg) {
    this.error = msg;
    this.log('err', msg);
  };

  Runtime.prototype.start = function (compiled) {
    this.compiled = compiled;
    if (!compiled.ok) { this.logError('Compile: ' + compiled.error); return false; }
    try {
      const mods = compiled.factory(this.api);
      this.setupFn = mods.setup;
      this.loopFn = mods.loop;
      if (!this.setupFn && !this.loopFn) { this.logError('Nenhuma função setup()/loop() encontrada.'); return false; }
      this.setupGen = this.setupFn ? this.setupFn() : null;
      this.setupDone = !this.setupGen;
      this.loopGen = null;
      this.running = true;
      this.virtualTime = 0;
      this.log('sys', 'Firmware iniciado para ' + this.ref + ' (' + ((this.mcu && this.mcu.type) || 'MCU') + ')');
      return true;
    } catch (e) {
      const line = errorLineOf(e);
      this.errorLine = line;
      this.logError('Runtime' + (line ? ' (linha ' + line + ')' : '') + ': ' + e.message);
      return false;
    }
  };

  Runtime.prototype.handleYield = function (y) {
    if (!y) return;
    if (y.type === 'delay') {
      // A pausa é respeitada: o gerador não avança até o tempo virtual alcançar waitUntil.
      this.waitUntil = Math.max(this.waitUntil, this.virtualTime + Math.max(0, Number(y.ms) || 0));
      return;
    }
    if (y.type === 'tick') { this.loopCount++; return; }
  };

  // Avança o tempo virtual em dtMs e executa firmware até uma pausa (delay) ou limite de ops.
  Runtime.prototype.step = function (dtMs) {
    if (!this.running || this.error) return this;
    dtMs = dtMs === undefined ? 8 : Math.max(0, Number(dtMs) || 0);
    this.virtualTime += dtMs;
    if (this.virtualTime < this.waitUntil) return this;

    const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const realBudget = 12; // ms de CPU por chamada (protege a UI de loops apertados)
    let ops = 0;
    try {
      if (!this.setupDone) {
        while (this.setupGen && ops < 20000) {
          const n = this.setupGen.next();
          ops++;
          if (n.done) { this.setupDone = true; break; }
          this.handleYield(n.value);
          if (this.waitUntil > this.virtualTime) break;
          if ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0 > realBudget) break;
        }
      }
      if (this.setupDone && this.loopFn) {
        while (ops < 60000) {
          if (!this.loopGen) {
            this.loopGen = this.loopFn();
            if (!this.loopGen || typeof this.loopGen.next !== 'function') {
              this.logError('loop() precisa ser um gerador (use delay() ou laços).');
              this.running = false; break;
            }
          }
          const n = this.loopGen.next();
          ops++;
          if (n.done) { this.loopGen = null; this.loopCount++; break; }
          this.handleYield(n.value);
          if (this.waitUntil > this.virtualTime) break;
          if ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0 > realBudget) break;
        }
      }
    } catch (e) {
      const line = errorLineOf(e);
      this.errorLine = line;
      this.logError('Execução' + (line ? ' (linha ' + line + ')' : '') + ': ' + e.message);
      this.running = false;
    }
    return this;
  };

  // Determinístico para testes: avança o tempo virtual em passos pequenos.
  Runtime.prototype.advance = function (totalMs, sliceMs) {
    sliceMs = sliceMs || 1;
    let left = Math.max(0, Number(totalMs) || 0);
    while (left > 0 && this.running && !this.error) {
      const dt = Math.min(sliceMs, left);
      this.step(dt);
      left -= dt;
    }
    return this;
  };

  Runtime.prototype.sendSerial = function (text) { this.serial.input += String(text || '') + '\n'; };
  Runtime.prototype.summary = function () {
    return {
      ref: this.ref, running: this.running, error: this.error, errorLine: this.errorLine, virtualTime: this.virtualTime,
      loopCount: this.loopCount, pins: this.pinState, outputs: this.outputs,
      servos: this.servos, tones: this.tones, displays: this.displays,
      wifi: this.wifi, serial: this.serial.lines.slice(-40), radio: [],
      ledStrips: this.ledStrips
    };
  };

  // Catálogo de bibliotecas: as marcadas com supported=true têm implementação
  // real no runtime JS (mesma API da biblioteca C++). As demais aparecem com o
  // link oficial para instalar no Arduino IDE/Library Manager.
  const LIBRARIES = [
    { id: 'servo', name: 'Servo', author: 'Arduino', version: '1.2.2', include: 'Servo.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/servo/', desc: 'Servo 1–2 ms em qualquer pino. No ESP32 use ESP32Servo.', tags: 'atuador motor' },
    { id: 'esp32servo', name: 'ESP32Servo', author: 'Kevin Harrington', version: '0.13.0', include: 'ESP32Servo.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/esp32servo/', desc: 'Servo com LEDC no ESP32 (attach/write).', tags: 'esp32 servo' },
    { id: 'stepper', name: 'Stepper', author: 'Arduino', version: '1.1.3', include: 'Stepper.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/stepper/', desc: 'Motor de passo de 4 fios (28BYJ-48 + ULN2003).', tags: 'passo motor' },
    { id: 'accelstepper', name: 'AccelStepper', author: 'Mike McCauley', version: '1.64', include: 'AccelStepper.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/accelstepper/', desc: 'Passo com aceleração, moveTo/run e driver STEP/DIR.', tags: 'passo driver a4988' },
    { id: 'newping', name: 'NewPing', author: 'Tim Eckel', version: '1.9.7', include: 'NewPing.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/newping/', desc: 'HC-SR04: ping(), ping_cm() e ping_median().', tags: 'ultrassonico distancia' },
    { id: 'wire', name: 'Wire', author: 'Arduino', version: '1.0', include: 'Wire.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/language/functions/communication/wire/', desc: 'I2C nativo: begin, requestFrom, read/write.', tags: 'i2c barramento' },
    { id: 'spi', name: 'SPI', author: 'Arduino', version: '1.0', include: 'SPI.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/language/functions/communication/spi/', desc: 'SPI nativo: begin, transfer, setClockDivider.', tags: 'barramento' },
    { id: 'eeprom', name: 'EEPROM', author: 'Arduino', version: '2.0', include: 'EEPROM.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/eeprom/', desc: 'Memória não volátil: read/write/update.', tags: 'memoria' },
    { id: 'sd', name: 'SD', author: 'Arduino', version: '1.3', include: 'SD.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/sd/', desc: 'Cartão SD via SPI (FS simulado).', tags: 'cartao arquivo' },
    { id: 'liquidcrystal', name: 'LiquidCrystal', author: 'Arduino', version: '1.0.7', include: 'LiquidCrystal.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/liquidcrystal/', desc: 'LCD 16x2 (paralelo ou I2C).', tags: 'display lcd' },
    { id: 'dht', name: 'DHT sensor library', author: 'Adafruit', version: '1.4.6', include: 'DHT.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/dht-sensor-library/', desc: 'DHT11/DHT22: readTemperature/readHumidity.', tags: 'temperatura umidade' },
    { id: 'bme280', name: 'Adafruit BME280', author: 'Adafruit', version: '2.2.4', include: 'Adafruit_BME280.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/adafruit-bme280-library/', desc: 'Temperatura, umidade e pressão por I2C.', tags: 'i2c clima' },
    { id: 'neopixel', name: 'Adafruit NeoPixel', author: 'Adafruit', version: '1.12.0', include: 'Adafruit_NeoPixel.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/adafruit-neopixel/', desc: 'WS2812B: setPixelColor/show.', tags: 'led rgb' },
    { id: 'ssd1306', name: 'Adafruit SSD1306', author: 'Adafruit', version: '2.5.9', include: 'Adafruit_SSD1306.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/adafruit-ssd1306/', desc: 'OLED 128x64 I2C: clearDisplay/display.', tags: 'display oled' },
    { id: 'tcs34725', name: 'Adafruit TCS34725', author: 'Adafruit', version: '1.4.4', include: 'Adafruit_TCS34725.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/adafruit-tcs34725/', desc: 'Sensor de cor RGB/clear por I2C.', tags: 'cor rgb' },
    { id: 'irremote', name: 'IRremote', author: 'Armin Joachimsmeyer', version: '4.4.1', include: 'IRremote.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/irremote/', desc: 'Receptor VS1838B: decode/resume.', tags: 'infravermelho controle' },
    { id: 'mpu6050', name: 'MPU6050', author: 'Electronic Cats', version: '1.0.0', include: 'MPU6050.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/mpu6050/', desc: 'Aceleração e giro por I2C.', tags: 'acelerometro giroscopio' },
    { id: 'wifi', name: 'WiFi', author: 'Espressif', version: '2.0', include: 'WiFi.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/wifi/', desc: 'ESP32/ESP8266: softAP, begin, localIP.', tags: 'rede esp32' },
    { id: 'webserver', name: 'WebServer', author: 'Espressif', version: '2.0', include: 'WebServer.h', supported: true,
      url: 'https://www.arduino.cc/reference/en/libraries/webserver/', desc: 'Servidor HTTP com rotas e query args.', tags: 'rede http pagina web' },
    { id: 'arduinojson', name: 'ArduinoJson', author: 'Benoit Blanchon', version: '7.x', include: 'ArduinoJson.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/arduinojson/', desc: 'JSON para firmware. Sem implementação JS — instale no IDE para gravar na placa real.', tags: 'json' },
    { id: 'fastled', name: 'FastLED', author: 'Daniel Garcia', version: '3.6', include: 'FastLED.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/fastled/', desc: 'Fitas endereçáveis avançadas. Use NeoPixel no simulador.', tags: 'led rgb' },
    { id: 'u8g2', name: 'U8g2', author: 'oliver', version: '2.35', include: 'U8g2lib.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/u8g2/', desc: 'Displays gráficos. Use SSD1306 no simulador.', tags: 'display oled' },
    { id: 'onewire', name: 'OneWire', author: 'Paul Stoffregen', version: '2.3.8', include: 'OneWire.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/onewire/', desc: 'Barramento 1-Wire (DS18B20).', tags: 'temperatura' },
    { id: 'dallastemperature', name: 'DallasTemperature', author: 'Miles Burton', version: '3.9', include: 'DallasTemperature.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/dallastemperature/', desc: 'DS18B20 sobre OneWire.', tags: 'temperatura' },
    { id: 'rtclib', name: 'RTClib', author: 'Adafruit', version: '2.1', include: 'RTClib.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/rtclib/', desc: 'DS1307/DS3231 por I2C.', tags: 'relogio rtc' },
    { id: 'ethernet', name: 'Ethernet', author: 'Arduino', version: '2.0', include: 'Ethernet.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/ethernet/', desc: 'W5100/W5500. No simulador use WiFi no ESP32.', tags: 'rede' },
    { id: 'tft-espi', name: 'TFT_eSPI', author: 'Bodmer', version: '2.5', include: 'TFT_eSPI.h', supported: false,
      url: 'https://www.arduino.cc/reference/en/libraries/tft_espi/', desc: 'Displays TFT SPI rápidos.', tags: 'display' }
  ];

  global.FW = { compile: compile, compilePython: compilePython, detectLanguage: detectLanguage, transpile: transpile, Runtime: Runtime, fmtPrintf: fmtPrintf, profileFor: profileFor, TOOLCHAINS: TOOLCHAINS, LIBRARIES: LIBRARIES };
})(typeof window !== 'undefined' ? window : globalThis);
