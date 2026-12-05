/* CircuitoLab — integração com IA multi-provedor (OpenRouter, OpenAI/GPT,
   Anthropic/Claude, Google/Gemini e DeepSeek) + modo manual com prompt/cola/executa. */
(function (global) {
  'use strict';

  const API_BASE = 'https://openrouter.ai/api/v1';
  const MAX_CONTEXT_PARTS = 60;

  const FALLBACK_MODELS = [
    'meta-llama/llama-3.3-70b-instruct:free',
    'deepseek/deepseek-r1:free',
    'qwen/qwen-2.5-coder-32b-instruct:free',
    'google/gemini-2.0-flash-exp:free',
    'mistralai/mistral-small-3.1-24b-instruct:free'
  ];

  const PROVIDERS = {
    openrouter: {
      id: 'openrouter', name: 'OpenRouter', kind: 'openai', base: API_BASE,
      keyHint: 'sk-or-v1-...', keyLabel: 'Chave OpenRouter',
      models: FALLBACK_MODELS.map(function (id) { return { id: id, name: id, context: 0, free: true }; })
    },
    openai: {
      id: 'openai', name: 'OpenAI (GPT)', kind: 'openai', base: 'https://api.openai.com/v1',
      keyHint: 'sk-...', keyLabel: 'Chave OpenAI',
      models: [
        { id: 'gpt-4.1-mini', name: 'GPT-4.1 mini', context: 1047576 },
        { id: 'gpt-4.1', name: 'GPT-4.1', context: 1047576 },
        { id: 'gpt-4o-mini', name: 'GPT-4o mini', context: 128000 },
        { id: 'gpt-4o', name: 'GPT-4o', context: 128000 },
        { id: 'o4-mini', name: 'o4-mini (raciocínio)', context: 200000 }
      ]
    },
    anthropic: {
      id: 'anthropic', name: 'Anthropic (Claude)', kind: 'anthropic', base: 'https://api.anthropic.com/v1',
      keyHint: 'sk-ant-...', keyLabel: 'Chave Anthropic',
      models: [
        { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', context: 200000 },
        { id: 'claude-opus-4-1', name: 'Claude Opus 4.1', context: 200000 },
        { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', context: 200000 },
        { id: 'claude-3-7-sonnet-latest', name: 'Claude 3.7 Sonnet', context: 200000 }
      ]
    },
    google: {
      id: 'google', name: 'Google (Gemini)', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta',
      keyHint: 'AIza...', keyLabel: 'Chave Google AI Studio',
      models: [
        { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', context: 1048576 },
        { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', context: 1048576 },
        { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', context: 1048576 }
      ]
    },
    deepseek: {
      id: 'deepseek', name: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com/v1',
      keyHint: 'sk-...', keyLabel: 'Chave DeepSeek',
      models: [
        { id: 'deepseek-chat', name: 'DeepSeek Chat (V3)', context: 131072 },
        { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner (R1)', context: 131072 }
      ]
    }
  };

  function providerInfo(id) {
    const key = String(id || 'openrouter').toLowerCase();
    const alias = { claude: 'anthropic', anthropic: 'anthropic', gpt: 'openai', openai: 'openai', gemini: 'google', google: 'google', deepseek: 'deepseek', openrouter: 'openrouter' };
    return PROVIDERS[alias[key] || key] || PROVIDERS.openrouter;
  }

  function catalogBrief(catalog) {
    const byCat = {};
    catalog.list().forEach(function (p) {
      (byCat[p.cat] = byCat[p.cat] || []).push(p);
    });
    const lines = [];
    Object.keys(byCat).forEach(function (cat) {
      const info = (catalog.cats || []).filter(function (c) { return c.id === cat; })[0];
      lines.push('## ' + (info ? info.name : cat) + ' (' + byCat[cat].length + ')');
      byCat[cat].forEach(function (p) {
        const m = p.model || {};
        const pins = Object.keys(p.pins).map(function (k) {
          const pads = p.pins[k];
          return pads.length > 1 ? (k + '(' + pads.length + 'x)') : k;
        }).join(' ');
        let meta = [];
        if (p.vendor) meta.push(p.vendor);
        if (m.iface) meta.push(m.iface + (m.addr ? '@' + m.addr : ''));
        if (m.measures) meta.push('mede=' + m.measures.join('/'));
        const spec = [p.w + 'x' + p.h + 'mm', p.pkg].filter(Boolean).join(' ');
        const desc = String(p.desc || '').replace(/\s+/g, ' ').slice(0, 120);
        lines.push('- ' + p.id + ' = ' + p.name + ' [' + spec + (meta.length ? '; ' + meta.join('; ') : '') + '] pinos: ' + pins +
          (p.defaultValue ? ' | valor=' + p.defaultValue : '') + (desc ? ' | ' + desc : ''));
      });
    });
    return lines.join('\n');
  }

  function buildPrompt(opts) {
    opts = opts || {};
    const catalog = opts.catalog || global.CATALOG;
    const request = String(opts.request || '').trim();
    const currentDsl = opts.currentDsl || '';
    const currentNodes = opts.currentNodes || {};
    const includeCatalog = opts.includeCatalog !== false;

    const parts = [];
    parts.push('Você é um engenheiro de eletrônica que projeta placas no CircuitoLab, um simulador elétrico + autorouter + firmware behavioral.');
    parts.push('');
    parts.push('TAREFA DO USUÁRIO:');
    parts.push(request || '(descreva o circuito desejado)');
    parts.push('');
    parts.push('Você deve responder SOMENTE com um objeto JSON válido, sem texto fora do JSON, neste formato:');
    parts.push('{');
    parts.push('  "name": "Nome curto do projeto",');
    parts.push('  "explanation": "2 a 5 frases explicando o circuito e o firmware",');
    parts.push('  "dsl": "texto completo do circuito no DSL abaixo",');
    parts.push('  "nodes": { "U1": "código C++/Arduino completo do firmware deste MCU" },');
    parts.push('  "checks": ["o que deve ser observado no debug"]');
    parts.push('}');
    parts.push('Se houver mais de um microcontrolador, use uma chave por referência em "nodes".');
    parts.push('');
    parts.push('=== DSL DO CIRCUITO (uma instrução por linha) ===');
    parts.push('project "Nome" LARGURAxALTURA      # mm, entre 20 e 300');
    parts.push('rules clearance=0.2 trace=0.3 via=0.6 edge=1');
    parts.push('place REF TIPO at X,Y [rot 0|90|180|270] [value 10k] [color red|green|blue|yellow|white]');
    parts.push('net NOME REF.PINO REF2.PINO ...   # pelo menos 2 pinos; GND é obrigatório');
    parts.push('pins REF.PINO = output high|low | pwm 0..1 | input [pullup]');
    parts.push('env temperature=24 humidity=55 pressure=1013 lux=300 pot=0.5 motion=0 soil=40 rain=0 gas=0 flame=0 sound=0 distance=100 current=1 usb=1');
    parts.push('');
    parts.push('Regras do DSL:');
    parts.push('- Use SOMENTE tipos e pinos listados no catálogo. Nomes de rede: letras, números, _ + -.');
    parts.push('- Todo componente precisa de alimentação e GND coerentes; não invente pinos.');
    parts.push('- Componentes não podem sair da placa nem se sobrepor (courtyard).');
    parts.push('- Roteamento, DRC e Gerber são gerados automaticamente pelo app.');
    parts.push('- Para LEDs use R0805 em série (220 Ω para 3V3, 330 Ω para 5 V).');
    parts.push('- Módulos de 5 V (relé, PIR, HC-SR04, servo) precisam de 5 V; ESP32 aceita 3,3 V na lógica.');
    parts.push('- Prefira pinos com ADC (IO34/35/32/33/36/39 no ESP32; A0..A7 no Nano) para sensores analógicos.');
    parts.push('- O relé RELAY_MODULE_5V é ATIVO EM LOW: LOW liga.');
    if (includeCatalog) {
      parts.push('');
      parts.push('=== CATÁLOGO COMPLETO (id = nome [medidas; fornecedor; protocolo@endereço] pinos | descrição) ===');
      parts.push('Use SOMENTE estes IDs. Cada módulo tem VCC/GND e pinos de sinal exatamente como listados.');
      parts.push(catalogBrief(catalog));
    }
    parts.push('');
    parts.push('=== PROTOCOLOS E BIBLIOTECAS (funcionam de verdade no simulador) ===');
    parts.push('- I2C: Wire.begin(); Wire.beginTransmission(0x76); Wire.write(reg); Wire.endTransmission(); Wire.requestFrom(0x76, 2); Wire.read(). Wire.scan() lista os endereços dos módulos I2C ligados. Endereços reais estão no catálogo (BME280 0x76, SHT31 0x44, BH1750 0x23, MPU6050 0x68, VL53L0X 0x29, SCD40 0x62, OLED 0x3C, LCD 0x27, PCF8574 0x27, MCP23017 0x20, PCA9685 0x40, MCP4725 0x60).');
    parts.push('- Bibliotecas de sensor prontas: DHT (DHT22), Adafruit_SHT31/SHT31, Adafruit_BME280, Adafruit_BME680, Adafruit_SGP30, Adafruit_CCS811, Adafruit_INA219, Adafruit_VL53L0X, Adafruit_MLX90614, Adafruit_MAX31865, MAX6675, HX711, BH1750, Keypad, TinyGPSPlus, Adafruit_TSL2561, ADS1115, MCP4725, Adafruit_PWMServoDriver (PCA9685). Elas leem o ambiente de bancada (temperatura, umidade, pressão, lux, distância, gás, peso) e não travam.');
    parts.push('- UART: Serial1 (RX=16/TX=17), Serial2 (26/27) e SoftwareSerial(rx,tx). Sensores UART do projeto injetam dados: NEO-6M envia $GPGGA, MH-Z19/PMSA enviam linhas CO2/PM, TFmini envia DIST, SIM800 responde OK.');
    parts.push('- SPI: SPI.begin(); SPI.transfer(x) responde; use para RC522, MCP2515, MAX31865, MCP3008, TFT, MAX7219, W5500.');
    parts.push('- Wi-Fi/Web: WiFi.begin(ssid,senha) conecta à rede virtual. Use SEMPRE a rede padrão: ssid "CircuitoLab" e senha "circuitolab" (outra senha é rejeitada). WebServer server(80) com server.on("/rota", handler), server.begin(), server.send(codigo, "text/html", pagina). O HTML pode ter CSS e JS e aparece na aba Web View.');
    parts.push('- Rádio: RF24 (nRF24L01, endereço/canal) e LoRa (SX1278). Pacotes aparecem no painel Rede e podem ser recebidos por outro MCU do projeto.');
    parts.push('- PWM de potência: analogWrite/ledc para MOSFET, IGBT, SSR, driver de motor, VFD (AI1 0–10 V = 0–50 Hz).');
    parts.push('');
    parts.push('=== RECEITAS VALIDADAS (siga estes padrões de ligação) ===');
    parts.push('Fonte AC→DC: AC_SOURCE_220.L/N → HLK_PM01.L/N; HLK_PM01.+5V→net 5V e GND→net GND; capacitor 1000u entre 5V e GND; AMS1117_33 para 3V3.');
    parts.push('Inversor VFD: AC_SOURCE_220.L/N → VFD_1P5KW.L/N; VFD.U/V/W → AC_MOTOR_3P.U/V/W; potenciômetro 10k entre 5V e GND com cursor em VFD.AI1; VFD.COM no GND.');
    parts.push('Motor DC: 5V/12V → driver (BTS7960 BAT+/BAT-, M+/M-→motor) ou MOSFET_IRFZ44N com gate por PWM e diodo de roda livre; GND comum.');
    parts.push('Sensor I2C: módulo VCC no trilho correto (3V3 ou 5V conforme catálogo), GND no GND, SDA/SCL no MCU; exemplos: BME280 0x76, SHT31 0x44.');
    parts.push('Sensor analógico: módulo VCC/GND + AOUT no ADC do MCU (IO34/IO35 no ESP32, A0/A1 no Arduino). MQ de gás precisam de 5 V.');
    parts.push('Relé: RELAY_MODULE_5V VCC=5V, GND, IN no GPIO (ATIVO EM LOW); COM no 12V e NO na carga; GND comum.');
    parts.push('Laser/barreira: LASER_5MW A→resistor 100Ω→GPIO, K→GND; LASER_RX_LDR na direção do feixe, AOUT em ADC.');
    parts.push('NFC RC522: VCC=3V3, GND, SCK/MOSI/MISO/CS no SPI, RST no GPIO. PN532 em I2C 0x24.');
    parts.push('');
    parts.push('=== EXEMPLO DE RESPOSTA VÁLIDA (formato exato) ===');
    parts.push('{');
    parts.push('  "name": "Pisca LED",');
    parts.push('  "explanation": "ESP32 pisca um LED no IO2 a cada segundo.",');
    parts.push('  "dsl": "project \\"Pisca LED\\" 60x40\\nplace U1 ESP32_DEVKIT_V1 at 20,20\\nplace R1 R0805 at 40,15 value 220\\nplace D1 LED_5MM at 50,15 color green\\nnet GND U1.GND D1.K\\nnet IO U1.IO2 R1.1\\nnet LED R1.2 D1.A\\npins U1.IO2 output high",');
    parts.push('  "nodes": { "U1": "void setup(){ pinMode(2, OUTPUT); }\\nvoid loop(){ digitalWrite(2, HIGH); delay(1000); digitalWrite(2, LOW); delay(1000); }" },');
    parts.push('  "checks": ["LED acende no IO2", "corrente ~8 mA"]');
    parts.push('}');
    parts.push('Nunca deixe de incluir GND; toda rede precisa de pelo menos 2 pinos; não coloque dois componentes no mesmo lugar.');
    parts.push('');
    parts.push('=== API DE FIRMWARE (subconjunto Arduino/ESP32) ===');
    parts.push('- pinMode, digitalWrite, digitalRead, analogRead, analogWrite, delay, millis, micros, map, constrain, random, tone/noTone.');
    parts.push('- Serial.begin/print/println/printf/readString.');
    parts.push('- WiFi.begin(ssid,senha), WiFi.status(), WL_CONNECTED, WiFi.localIP(), WiFi.softAP(ssid,senha), WiFi.RSSI(). Rede virtual padrão: ssid "CircuitoLab", senha "circuitolab".');
    parts.push('- WebServer server(80): server.on("/rota", handler), server.onNotFound, server.begin(), server.send(codigo,"text/html",String), server.arg("x"), server.hasArg, server.uri(), server.method(); handler pode ser void.');
    parts.push('- HTTPClient: begin(url), GET(), POST(body), getString(), this.code. WiFiClient: connect(host,porta), print, readStringUntil.');
    parts.push('- DHT dht(pino, DHT22): begin, readTemperature, readHumidity. Adafruit_BME280 bme: begin(0x76), readTemperature, readHumidity, readPressure, readAltitude.');
    parts.push('- Adafruit_SSD1306 display(128,64): begin, clearDisplay, setCursor, print, println, display. LiquidCrystal_I2C lcd(0x27,16,2): init, backlight, clear, setCursor, print.');
    parts.push('- Servo: attach, write(0..180). Adafruit_NeoPixel(n,pino): begin, setPixelColor, show, Color(r,g,b).');
    parts.push('- RF24 radio(ce,csn): begin, setChannel, openWritingPipe(addr), openReadingPipe(n,addr), write(str), available, readString, startListening. LoRa: begin(freq), beginPacket, print, endPacket, parsePacket, readString.');
    parts.push('- SD.begin(cs), SD.open("/arquivo.csv", FILE_WRITE), File print/println/readString/close; SPIFFS e EEPROM também existem.');
    parts.push('- Use delay() no loop (obrigatório para o escalonador). Não use classes, templates, ponteiros nem bibliotecas fora desta lista.');
    parts.push('');
    parts.push('Formato do firmware: C++ Arduino, com void setup() e void loop(); funções auxiliares são permitidas.');
    parts.push('O app transpila: tipos viram JS, delay() vira pausa cooperativa, chamadas viram geradores.');
    if (currentDsl) {
      parts.push('');
      parts.push('=== CIRCUITO ATUAL (modifique ou reescreva) ===');
      parts.push(currentDsl.slice(0, 12000));
    }
    const nodeKeys = Object.keys(currentNodes);
    if (nodeKeys.length) {
      parts.push('');
      parts.push('=== FIRMWARE ATUAL ===');
      nodeKeys.slice(0, 4).forEach(function (k) {
        parts.push('--- ' + k + ' ---');
        parts.push(String(currentNodes[k]).slice(0, 6000));
      });
    }
    if (opts.debugReport) {
      parts.push('');
      parts.push('=== RELATÓRIO DE DEBUG DA ÚLTIMA EXECUÇÃO (corrija os erros) ===');
      parts.push(String(opts.debugReport).slice(0, 9000));
    }
    parts.push('');
    parts.push('Lembre-se: responda apenas JSON válido; use IDs reais do catálogo; GND sempre presente.');
    return parts.join('\n');
  }

  function extractJson(text) {
    if (!text) return null;
    let s = String(text).trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
    function tryParse(t) {
      try { return JSON.parse(t); } catch (e) { return null; }
    }
    let obj = tryParse(s);
    if (obj) return obj;
    const first = s.indexOf('{');
    const last = s.lastIndexOf('}');
    if (first >= 0 && last > first) {
      obj = tryParse(s.slice(first, last + 1));
      if (obj) return obj;
      // tenta reparar quebras de linha literais dentro de strings
      const fixed = s.slice(first, last + 1).replace(/\r/g, '');
      obj = tryParse(fixed);
      if (obj) return obj;
    }
    return null;
  }

  function parseResponse(text) {
    const raw = String(text || '');
    const out = { ok: false, name: null, explanation: '', dsl: '', nodes: {}, checks: [], raw: raw, warnings: [] };
    const obj = extractJson(raw);
    if (obj && typeof obj === 'object') {
      out.name = obj.name || obj.title || null;
      out.explanation = obj.explanation || obj.description || '';
      out.dsl = typeof obj.dsl === 'string' ? obj.dsl : (obj.circuit || obj.project || '');
      if (obj.nodes && typeof obj.nodes === 'object' && !Array.isArray(obj.nodes)) {
        Object.keys(obj.nodes).forEach(function (k) {
          const v = obj.nodes[k];
          out.nodes[String(k).toUpperCase()] = typeof v === 'string' ? v : (v.code || v.firmware || '');
        });
      } else if (Array.isArray(obj.nodes)) {
        obj.nodes.forEach(function (n) { if (n.ref && n.code) out.nodes[String(n.ref).toUpperCase()] = n.code; });
      }
      if (typeof obj.firmware === 'string' && !Object.keys(out.nodes).length) out.nodes.U1 = obj.firmware;
      out.checks = Array.isArray(obj.checks) ? obj.checks : [];
    }
    if (!out.dsl) {
      // fallback: blocos <dsl>...</dsl> ou cerca ```dsl
      const m = /```(?:dsl|circuito|circuit)\s*([\s\S]*?)```/i.exec(raw) || /<dsl>([\s\S]*?)<\/dsl>/i.exec(raw);
      if (m) out.dsl = m[1].trim();
    }
    if (!Object.keys(out.nodes).length) {
      const re = /<code(?:\s+ref=["']([A-Za-z0-9_]+)["'])?>([\s\S]*?)<\/code>/gi;
      let m, i = 0;
      while ((m = re.exec(raw))) { out.nodes[(m[1] || ('U' + (++i))).toUpperCase()] = m[2]; }
      if (!Object.keys(out.nodes).length) {
        const fences = [];
        const fre = /```(?:cpp|c\+\+|arduino|ino)\s*([\s\S]*?)```/gi;
        let fm;
        while ((fm = fre.exec(raw))) fences.push(fm[1]);
        if (fences.length) {
          const merged = fences.join('\n\n');
          if (/void\s+loop\s*\(/.test(merged)) out.nodes.U1 = merged;
        }
      }
    }
    // normaliza DSL em uma string
    if (Array.isArray(out.dsl)) out.dsl = out.dsl.join('\n');
    out.dsl = String(out.dsl || '').replace(/\\n/g, '\n').trim();
    Object.keys(out.nodes).forEach(function (k) {
      out.nodes[k] = String(out.nodes[k] || '').replace(/\\n/g, '\n').replace(/\\"/g, '"');
    });
    out.ok = !!out.dsl && Object.keys(out.nodes).length > 0;
    if (!out.dsl) out.warnings.push('Resposta sem DSL de circuito.');
    if (!Object.keys(out.nodes).length) out.warnings.push('Resposta sem firmware (nodes).');
    return out;
  }

  // monta a requisição HTTP de cada provedor (função pura: usada nos testes)
  function buildRequest(opts) {
    opts = opts || {};
    const prov = providerInfo(opts.provider);
    const key = String(opts.key || '').trim();
    if (!key) throw new Error('Informe a chave de API da ' + prov.name + '.');
    const model = opts.model || (prov.models[0] && prov.models[0].id);
    if (!model) throw new Error('Escolha um modelo da ' + prov.name + '.');
    const messages = Array.isArray(opts.messages) ? opts.messages : [];
    const temperature = opts.temperature === undefined ? 0.2 : opts.temperature;
    const maxTokens = opts.maxTokens || 6000;

    if (prov.kind === 'anthropic') {
      const system = messages.filter(function (m) { return m.role === 'system'; }).map(function (m) { return String(m.content || ''); }).filter(Boolean).join('\n\n');
      const msgs = messages.filter(function (m) { return m.role !== 'system'; }).map(function (m) {
        return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') };
      });
      const body = { model: model, max_tokens: maxTokens, temperature: temperature, messages: msgs };
      if (system) body.system = system;
      return {
        provider: prov.id, kind: prov.kind,
        url: prov.base + '/messages',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          // permite chamada direta do navegador (CORS) com a chave do usuário
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: body
      };
    }

    if (prov.kind === 'gemini') {
      const system = messages.filter(function (m) { return m.role === 'system'; }).map(function (m) { return String(m.content || ''); }).filter(Boolean).join('\n\n');
      const contents = messages.filter(function (m) { return m.role !== 'system'; }).map(function (m) {
        return { role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content || '') }] };
      });
      const cfg = { temperature: temperature, maxOutputTokens: maxTokens };
      if (opts.json) cfg.responseMimeType = 'application/json';
      const body = { contents: contents, generationConfig: cfg };
      if (system) body.systemInstruction = { parts: [{ text: system }] };
      return {
        provider: prov.id, kind: prov.kind,
        url: prov.base + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key),
        headers: { 'Content-Type': 'application/json' },
        body: body
      };
    }

    // OpenAI, OpenRouter e DeepSeek: chat/completions compatível
    const body = { model: model, messages: messages, temperature: temperature, max_tokens: maxTokens };
    if (opts.json) body.response_format = { type: 'json_object' };
    const headers = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key };
    if (prov.id === 'openrouter') {
      headers['HTTP-Referer'] = 'https://circuitolab.local';
      headers['X-Title'] = 'CircuitoLab';
    }
    return { provider: prov.id, kind: prov.kind, url: prov.base + '/chat/completions', headers: headers, body: body };
  }

  function parseReply(prov, data, model) {
    if (prov.kind === 'anthropic') {
      const blocks = (data.content || []).filter(function (b) { return b.type === 'text' || b.text; });
      const content = blocks.map(function (b) { return b.text || ''; }).join('');
      if (!content) throw new Error('A Claude não retornou conteúdo.');
      const u = data.usage || {};
      return {
        content: content, model: data.model || model,
        usage: { prompt_tokens: u.input_tokens, completion_tokens: u.output_tokens, total_tokens: (u.input_tokens || 0) + (u.output_tokens || 0) },
        finish: data.stop_reason || ''
      };
    }
    if (prov.kind === 'gemini') {
      const cand = data.candidates && data.candidates[0];
      const content = cand && cand.content && Array.isArray(cand.content.parts)
        ? cand.content.parts.map(function (p) { return p.text || ''; }).join('') : '';
      if (!content) throw new Error('O Gemini não retornou conteúdo.');
      const u = data.usageMetadata || {};
      return {
        content: content, model: data.modelVersion || model,
        usage: { prompt_tokens: u.promptTokenCount, completion_tokens: u.candidatesTokenCount, total_tokens: u.totalTokenCount },
        finish: (cand && cand.finishReason) || ''
      };
    }
    const msg = data.choices && data.choices[0] && data.choices[0].message;
    let content = msg ? (typeof msg.content === 'string' ? msg.content : (Array.isArray(msg.content) ? msg.content.map(function (c) { return c.text || ''; }).join('') : '')) : '';
    if (!content && msg && typeof msg.reasoning_content === 'string') content = msg.reasoning_content;
    if (!content) throw new Error('A IA não retornou conteúdo.');
    return {
      content: content, model: data.model || model, usage: data.usage || {},
      finish: data.choices && data.choices[0] && data.choices[0].finish_reason
    };
  }

  async function listModels(key, provider) {
    const prov = providerInfo(provider);
    if (prov.id !== 'openrouter') {
      // listas curadas: não exigem rede e funcionam offline no seletor
      return prov.models.map(function (m) { return { id: m.id, name: m.name, context: m.context || 0 }; });
    }
    const headers = {};
    if (key) headers.Authorization = 'Bearer ' + key;
    const res = await fetch(API_BASE + '/models', { headers: headers });
    if (!res.ok) throw new Error('OpenRouter /models: HTTP ' + res.status);
    const data = await res.json();
    const models = (data.data || []).filter(function (m) {
      const price = m.pricing && m.pricing.prompt;
      return price === '0' || price === 0 || (m.id && /:free$/.test(m.id));
    }).map(function (m) {
      return { id: m.id, name: m.name || m.id, context: m.context_length || 0 };
    }).sort(function (a, b) { return (b.context || 0) - (a.context || 0); });
    return models.length ? models : FALLBACK_MODELS.map(function (id) { return { id: id, name: id, context: 0 }; });
  }

  async function chat(opts) {
    opts = opts || {};
    const prov = providerInfo(opts.provider);
    const req = buildRequest(opts);
    const res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) });
    const text = await res.text();
    if (!res.ok) {
      let msg = text.slice(0, 400);
      try {
        const j = JSON.parse(text);
        msg = (j.error && (j.error.message || j.error.code || (Array.isArray(j.error) && j.error[0] && j.error[0].message))) || j.message || msg;
      } catch (e) {}
      throw new Error(prov.name + ' HTTP ' + res.status + ': ' + msg);
    }
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('Resposta não-JSON da ' + prov.name + '.'); }
    return parseReply(prov, data, opts.model);
  }

  // Executa o ciclo: pedido -> IA -> parse -> simula (callback) -> devolve debug -> tenta de novo.
  async function autoGenerate(opts) {
    const key = opts.key, model = opts.model;
    if (!model) throw new Error('Escolha um modelo gratuito.');
    const maxTries = Math.max(1, Math.min(4, opts.maxTries || 3));
    const history = [];
    const system = buildPrompt({
      request: opts.request,
      catalog: opts.catalog,
      includeCatalog: true
    });
    const messages = [
      { role: 'system', content: system },
      { role: 'user', content: 'Projete o circuito e o firmware para: ' + String(opts.request || '').trim() }
    ];
    let last = null;
    for (let attempt = 1; attempt <= maxTries; attempt++) {
      if (opts.onStatus) opts.onStatus({ phase: 'request', attempt: attempt, maxTries: maxTries });
      const reply = await chat({ provider: opts.provider, key: key, model: model, messages: messages, json: true });
      const parsed = parseResponse(reply.content);
      parsed.attempt = attempt;
      parsed.usage = reply.usage;
      last = parsed;
      if (!parsed.ok) {
        const why = 'Resposta inválida: ' + parsed.warnings.join(' ') + '. Responda apenas JSON com dsl e nodes.';
        history.push({ attempt: attempt, error: why });
        messages.push({ role: 'assistant', content: reply.content });
        messages.push({ role: 'user', content: why + '\n\nReenvie o JSON COMPLETO corrigido.' });
        if (opts.onStatus) opts.onStatus({ phase: 'retry', attempt: attempt, error: why });
        continue;
      }
      if (opts.onStatus) opts.onStatus({ phase: 'simulate', attempt: attempt });
      let sim = { ok: true, report: '' };
      if (opts.simulate) {
        try { sim = await opts.simulate(parsed); } catch (e) { sim = { ok: false, report: 'Falha ao simular: ' + e.message }; }
      }
      parsed.sim = sim;
      if (sim.ok) {
        parsed.ok = true;
        parsed.history = history;
        return parsed;
      }
      history.push({ attempt: attempt, error: sim.report });
      if (opts.onStatus) opts.onStatus({ phase: 'autofix', attempt: attempt, report: sim.report });
      messages.push({ role: 'assistant', content: reply.content });
      messages.push({
        role: 'user',
        content: 'A simulação falhou. Corrija o circuito/firmware e devolva o JSON completo.\n\nRELATÓRIO:\n' + String(sim.report).slice(0, 9000)
      });
    }
    if (last) { last.ok = false; last.history = history; }
    return last;
  }

  function buildDebugReport(ctx) {
    const p = ctx.project;
    const sim = ctx.result;
    const lines = [];
    lines.push('PROJETO: ' + (p.name || '?') + '  placa ' + p.w + 'x' + p.h + ' mm');
    lines.push('COMPONENTES: ' + p.parts.length + ' | REDES: ' + p.nets.length);
    if (p.errors && p.errors.length) {
      lines.push('ERROS DE PROJETO:');
      p.errors.slice(0, 20).forEach(function (e) { lines.push('- [' + (e.line || 0) + '] ' + e.msg); });
    }
    if (p.warnings && p.warnings.length) {
      lines.push('AVISOS:');
      p.warnings.slice(0, 15).forEach(function (w) { lines.push('- ' + w.msg); });
    }
    if (sim) {
      lines.push('SOLVER: convergiu=' + sim.converged + ' iterações=' + sim.iters + ' tempo=' + (sim.solveMs || 0).toFixed(1) + 'ms');
      const rails = ['5V', '3V3', '12V', 'GND', 'VBUS', 'VIN', 'VM'];
      const found = rails.filter(function (n) { return sim.V[n] !== undefined; }).map(function (n) { return n + '=' + sim.V[n].toFixed(2) + 'V'; });
      if (found.length) lines.push('TRILHOS: ' + found.join('  '));
      const tel = [];
      Object.keys(sim.tel || {}).slice(0, 25).forEach(function (ref) {
        const t = sim.tel[ref];
        const bits = ['V=' + (t.v || 0).toFixed(2)];
        if (t.i) bits.push('I=' + (t.i * 1000).toFixed(1) + 'mA');
        if (t.brightness !== undefined) bits.push('brilho=' + t.brightness.toFixed(2));
        if (t.rpm !== undefined) bits.push('rpm=' + Math.round(t.rpm));
        if (t.energized !== undefined) bits.push('relé=' + (t.energized ? 'ON' : 'OFF'));
        if (t.powered !== undefined) bits.push('alimentado=' + t.powered);
        tel.push(ref + '[' + bits.join(' ') + ']');
      });
      if (tel.length) lines.push('TELEMETRIA: ' + tel.join(' '));
    }
    (ctx.runtimes || []).forEach(function (rt) {
      lines.push('FIRMWARE ' + rt.ref + ': rodando=' + rt.running + ' tempo=' + Math.round(rt.virtualTime) + 'ms loops=' + rt.loopCount);
      if (rt.error) lines.push('  ERRO: ' + rt.error);
      const ser = (rt.serial.lines || []).slice(-8).map(function (l) { return l.text.trim(); }).filter(Boolean);
      if (ser.length) lines.push('  SERIAL: ' + ser.join(' | ').replace(/\n/g, ' / '));
      const pins = Object.keys(rt.pinState || {}).slice(0, 16).map(function (k) {
        const s = rt.pinState[k];
        return k + '=' + (s.mode === 'pwm' ? 'pwm:' + s.value.toFixed(2) : (s.value ? 'HIGH' : 'LOW'));
      });
      if (pins.length) lines.push('  PINOS: ' + pins.join(' '));
    });
    if (ctx.drc) {
      lines.push('PCB: ' + (ctx.drc.connectedPct !== undefined ? ctx.drc.connectedPct.toFixed(1) + '% conectado' : '') +
        ' | erros=' + ((ctx.drc.errors || []).length) + ' | avisos=' + ((ctx.drc.warnings || []).length));
    }
    return lines.join('\n');
  }

  global.AI = {
    API_BASE: API_BASE,
    FALLBACK_MODELS: FALLBACK_MODELS,
    PROVIDERS: PROVIDERS,
    providerInfo: providerInfo,
    buildPrompt: buildPrompt,
    buildDebugReport: buildDebugReport,
    buildRequest: buildRequest,
    parseReply: parseReply,
    parseResponse: parseResponse,
    extractJson: extractJson,
    listModels: listModels,
    chat: chat,
    autoGenerate: autoGenerate
  };
})(typeof window !== 'undefined' ? window : globalThis);
