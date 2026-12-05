/* CircuitoLab — osciloscópio com render WebGPU (opcional).
   Desenha as formas de onda numa camada transparente sobre o canvas 2D,
   que continua desenhando grade, rótulos e cursor. Sem WebGPU, o ui.js
   desenha tudo no canvas 2D (fallback automático). */
(function (global) {
  'use strict';

  var WGSL = [
    'struct U { res: vec2f, pad: vec2f };',
    '@group(0) @binding(0) var<uniform> u: U;',
    'struct VOut { @builtin(position) pos: vec4f, @location(0) col: vec4f };',
    '@vertex fn vs(@location(0) p: vec2f, @location(1) c: vec4f) -> VOut {',
    '  var o: VOut;',
    '  o.pos = vec4f(p.x / u.res.x * 2.0 - 1.0, 1.0 - p.y / u.res.y * 2.0, 0.0, 1.0);',
    '  o.col = c;',
    '  return o;',
    '}',
    '@fragment fn fs(i: VOut) -> @location(0) vec4f { return i.col; }'
  ].join('\n');

  var st = {
    ready: false,
    canvas: null,
    ctx: null,
    device: null,
    pipeline: null,
    uniform: null,
    buffer: null,
    capacity: 0,
    width: 0,
    height: 0,
    error: '',
    drew: 0
  };
  var initPromise = null;

  function parseColor(c) {
    c = String(c || '#22d3ee').trim();
    var m;
    if ((m = /^#([0-9a-f]{3})$/i.exec(c))) {
      return [parseInt(m[1][0] + m[1][0], 16) / 255, parseInt(m[1][1] + m[1][1], 16) / 255, parseInt(m[1][2] + m[1][2], 16) / 255, 0.95];
    }
    if ((m = /^#([0-9a-f]{6})$/i.exec(c))) {
      return [parseInt(m[1].slice(0, 2), 16) / 255, parseInt(m[1].slice(2, 4), 16) / 255, parseInt(m[1].slice(4, 6), 16) / 255, 0.95];
    }
    if ((m = /^rgba?\(([^)]+)\)/i.exec(c))) {
      var p = m[1].split(',').map(function (x) { return parseFloat(x); });
      return [(p[0] || 0) / 255, (p[1] || 0) / 255, (p[2] || 0) / 255, p.length > 3 ? p[3] : 0.95];
    }
    return [0.13, 0.83, 0.93, 0.95];
  }

  function init(canvas) {
    if (st.ready) return Promise.resolve(true);
    if (initPromise) return initPromise;
    initPromise = (function () {
      if (typeof navigator === 'undefined' || !navigator.gpu) {
        st.error = 'navegador sem WebGPU';
        return Promise.resolve(false);
      }
      return navigator.gpu.requestAdapter().then(function (adapter) {
        if (!adapter) { st.error = 'sem adaptador GPU'; return false; }
        return adapter.requestDevice().then(function (device) {
          if (!device) { st.error = 'sem dispositivo GPU'; return false; }
          var ctx = canvas.getContext('webgpu');
          if (!ctx) { st.error = 'contexto webgpu indisponível'; return false; }
          var format = navigator.gpu.getPreferredCanvasFormat();
          ctx.configure({ device: device, format: format, alphaMode: 'premultiplied' });
          var module = device.createShaderModule({ code: WGSL });
          var pipeline = device.createRenderPipeline({
            layout: 'auto',
            vertex: {
              module: module,
              entryPoint: 'vs',
              buffers: [{
                arrayStride: 24,
                attributes: [
                  { shaderLocation: 0, offset: 0, format: 'float32x2' },
                  { shaderLocation: 1, offset: 8, format: 'float32x4' }
                ]
              }]
            },
            fragment: {
              module: module,
              entryPoint: 'fs',
              targets: [{
                format: format,
                blend: {
                  color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
                  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }
                }
              }]
            },
            primitive: { topology: 'triangle-list' }
          });
          var uniform = device.createBuffer({ size: 16, usage: global.GPUBufferUsage.UNIFORM | global.GPUBufferUsage.COPY_DST });
          st.device = device;
          st.ctx = ctx;
          st.canvas = canvas;
          st.pipeline = pipeline;
          st.uniform = uniform;
          st.ready = true;
          st.error = '';
          device.lost.then(function () { st.ready = false; st.error = 'dispositivo GPU perdido'; });
          return true;
        });
      }).catch(function (e) {
        st.error = e && e.message ? e.message : 'falha WebGPU';
        return false;
      });
    })();
    return initPromise;
  }

  function ensureBuffer(bytes) {
    if (st.buffer && st.capacity >= bytes) return;
    if (st.buffer && st.buffer.destroy) st.buffer.destroy();
    var size = 4096;
    while (size < bytes) size *= 2;
    st.buffer = st.device.createBuffer({ size: size, usage: global.GPUBufferUsage.VERTEX | global.GPUBufferUsage.COPY_DST });
    st.capacity = size;
  }

  // series: [{ points: [[x,y],...], color: '#rrggbb' }], coordenadas em px CSS.
  function draw(series, w, h, dpr) {
    if (!st.ready || !st.ctx) return false;
    try {
      var pw = Math.max(1, Math.round(w * dpr)), ph = Math.max(1, Math.round(h * dpr));
      if (st.canvas.width !== pw) st.canvas.width = pw;
      if (st.canvas.height !== ph) st.canvas.height = ph;
      var half = Math.max(0.9, 1.05 * dpr);
      var verts = [];
      series.forEach(function (line) {
        var pts = line.points || [];
        var col = parseColor(line.color);
        for (var i = 1; i < pts.length; i++) {
          var x0 = pts[i - 1][0] * dpr, y0 = pts[i - 1][1] * dpr;
          var x1 = pts[i][0] * dpr, y1 = pts[i][1] * dpr;
          var dx = x1 - x0, dy = y1 - y0;
          var len = Math.sqrt(dx * dx + dy * dy);
          if (!len) continue;
          var nx = -dy / len * half, ny = dx / len * half;
          // dois triângulos formando um quad
          verts.push(x0 + nx, y0 + ny, col[0], col[1], col[2], col[3]);
          verts.push(x0 - nx, y0 - ny, col[0], col[1], col[2], col[3]);
          verts.push(x1 + nx, y1 + ny, col[0], col[1], col[2], col[3]);
          verts.push(x1 + nx, y1 + ny, col[0], col[1], col[2], col[3]);
          verts.push(x0 - nx, y0 - ny, col[0], col[1], col[2], col[3]);
          verts.push(x1 - nx, y1 - ny, col[0], col[1], col[2], col[3]);
        }
      });
      var data = new Float32Array(verts.length ? verts : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      ensureBuffer(data.byteLength);
      st.device.queue.writeBuffer(st.buffer, 0, data.buffer, data.byteOffset, data.byteLength);
      st.device.queue.writeBuffer(st.uniform, 0, new Float32Array([pw, ph, 0, 0]));
      var enc = st.device.createCommandEncoder();
      var pass = enc.beginRenderPass({
        colorAttachments: [{
          view: st.ctx.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear',
          storeOp: 'store'
        }]
      });
      if (verts.length) {
        pass.setPipeline(st.pipeline);
        pass.setBindGroup(0, st.device.createBindGroup({
          layout: st.pipeline.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: st.uniform } }]
        }));
        pass.setVertexBuffer(0, st.buffer);
        pass.draw(data.length / 6);
      }
      pass.end();
      st.device.queue.submit([enc.finish()]);
      st.drew = data.length / 6;
      return true;
    } catch (e) {
      st.error = e && e.message ? e.message : 'erro ao desenhar';
      st.ready = false;
      return false;
    }
  }

  function clear() {
    if (!st.ready || !st.ctx) return;
    try {
      var enc = st.device.createCommandEncoder();
      var pass = enc.beginRenderPass({
        colorAttachments: [{
          view: st.ctx.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
          loadOp: 'clear', storeOp: 'store'
        }]
      });
      pass.end();
      st.device.queue.submit([enc.finish()]);
    } catch (e) { /* ignora */ }
  }

  global.GPU_SCOPE = { init: init, draw: draw, clear: clear, state: st };
})(typeof window !== 'undefined' ? window : globalThis);
