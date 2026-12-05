/* CircuitoLab — aceleração opcional.
   WebAssembly: solver linear (eliminação gaussiana com pivô parcial) usado pelo MNA.
   O binário é embutido em base64 para funcionar também via file:// sem fetch.
   Fonte: tools/wasm/solver.wat (compile com wabt). */
(function (global) {
  'use strict';

  var B64 = 'AGFzbQEAAAABCAFgA39/fwF/AwIBAAUFAQEQgCAHEgIGbWVtb3J5AgAFc29sdmUAAAqdBQGaBQQEfwV8BH8BfEEAIQMCQANAIAMgAk4NASADIAJsIQ0gAyEGIAAgDSADakEIbGorAwCZIQcgA0EBaiEEAkADQCAEIAJODQEgBCACbCEMIAAgDCADakEIbGorAwCZIQggCCAHZARAIAghByAEIQYLIARBAWohBAwACwsgB0SsQ9LRXXIyPGMEQCADQQFqIQMMAQsgBiADRwRAQQAhBQJAA0AgBSACTg0BIAAgBiACbCAFakEIbGohDiAAIA0gBWpBCGxqIQ8gDisDACEQIA4gDysDADkDACAPIBA5AwAgBUEBaiEFDAALCyABIAZBCGxqKwMAIRAgASAGQQhsaiABIANBCGxqKwMAOQMAIAEgA0EIbGogEDkDAAsgACANIANqQQhsaisDACEJIANBAWohBAJAA0AgBCACTg0BIAQgAmwhDCAAIAwgA2pBCGxqKwMAIAmjIQogCkQAAAAAAAAAAGIEQCADIQUCQANAIAUgAk4NASAAIAwgBWpBCGxqIQ4gACANIAVqQQhsaiEPIA4gDisDACAKIA8rAwCioTkDACAFQQFqIQUMAAsLIAEgBEEIbGogASAEQQhsaisDACAKIAEgA0EIbGorAwCioTkDAAsgBEEBaiEEDAALCyADQQFqIQMMAAsLIAJBAWshBAJAA0AgBEEASA0BIAQgAmwhDCABIARBCGxqKwMAIQsgBEEBaiEFAkADQCAFIAJODQEgCyAAIAwgBWpBCGxqKwMAIAEgBUEIbGorAwCioSELIAVBAWohBQwACwsgACAMIARqQQhsaisDACEJIAmZRKxD0tFdcjI8ZARAIAEgBEEIbGogCyAJozkDAAUgASAEQQhsakQAAAAAAAAAADkDAAsgBEEBayEEDAALC0EBCw==';

  /* WASM de cruzamentos de ratlines (usado no posicionamento): conta pares
     de segmentos de redes diferentes que se cruzam. Fonte:
     tools/wasm/crossings.wat. Binário minúsculo (417 B), sem dependências. */
  var CROSS_B64 = 'AGFzbQEAAAABCAFgA39/fwF/AwIBAAUDAQACBxYCBm1lbW9yeQIACWNyb3NzaW5ncwAACusCAegCAwd/DH0CfwJAA0AgAyACTg0BIAAgA0EEdGohBiABIANBAnRqIQggBioCACEKIAYqAgQhCyAGKgIIIQwgBioCDCENIAgoAgAhFiADQQFqIQQCQANAIAQgAk4NASAAIARBBHRqIQcgASAEQQJ0aiEJIAkoAgAhFyAWIBdHBEAgByoCACEOIAcqAgQhDyAHKgIIIRAgByoCDCERIAwgCpMgDyALk5QgDSALkyAOIAqTlJMhEiAMIAqTIBEgC5OUIA0gC5MgECAKk5STIRMgECAOkyALIA+TlCARIA+TIAogDpOUkyEUIBAgDpMgDSAPk5QgESAPkyAMIA6TlJMhFSASQwAAAABeIBNDAAAAAF1xIBJDAAAAAF0gE0MAAAAAXnFyIBRDAAAAAF4gFUMAAAAAXXEgFEMAAAAAXSAVQwAAAABecXJxBEAgBUEBaiEFCwsgBEEBaiEEDAALCyADQQFqIQMMAAsLIAUL';
  var crossExports = null;
  try {
    var crossBytes = decodeB64(CROSS_B64);
    if (crossBytes && typeof WebAssembly !== 'undefined') {
      crossExports = new WebAssembly.Instance(new WebAssembly.Module(crossBytes), {}).exports;
    }
  } catch (e) { crossExports = null; }

  function decodeB64(s) {
    if (typeof atob === 'function') {
      var bin = atob(s);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
    return null;
  }

  var exportsObj = null;
  var reason = '';
  try {
    var bytes = decodeB64(B64);
    if (bytes && typeof WebAssembly !== 'undefined') {
      var mod = new WebAssembly.Module(bytes);
      var inst = new WebAssembly.Instance(mod, {});
      exportsObj = inst.exports;
    } else reason = 'WebAssembly indisponível';
  } catch (e) {
    exportsObj = null;
    reason = e && e.message ? e.message : 'falha ao instanciar';
  }

  var memoryMax = 4096; // páginas de 64 KiB (256 MiB)
  function solveWasm(A, b) {
    if (!exportsObj) return null;
    var n = b.length;
    if (!n) return new Float64Array(0);
    var bytes = (n * n + n) * 8;
    var mem = exportsObj.memory;
    if (bytes > mem.buffer.byteLength) {
      var grow = Math.ceil((bytes - mem.buffer.byteLength) / 65536);
      try { mem.grow(grow); } catch (e) { return null; }
    }
    if (mem.buffer.byteLength > memoryMax * 65536) return null;
    var f = new Float64Array(mem.buffer);
    var p = 0, i, j, row;
    for (i = 0; i < n; i++) {
      row = A[i] || [];
      for (j = 0; j < n; j++) f[p++] = row[j] || 0;
    }
    var bp = p;
    for (i = 0; i < n; i++) f[p++] = b[i];
    exportsObj.solve(0, bp * 8, n);
    return f.slice(bp, bp + n);
  }

  function bench(n) {
    n = n || 32;
    var A = [], b = new Float64Array(n), i, j;
    for (i = 0; i < n; i++) {
      A.push(new Float64Array(n));
      for (j = 0; j < n; j++) A[i][j] = Math.random() - 0.5;
      A[i][i] += n;
      b[i] = Math.random();
    }
    var reps = 40, t0 = performance.now(), k;
    for (k = 0; k < reps; k++) {
      var Ac = A.map(function (r) { return new Float64Array(r); });
      solveWasm(Ac, b);
    }
    var tw = performance.now() - t0;
    return { n: n, reps: reps, wasmMs: tw / reps };
  }

  // conta cruzamentos entre segmentos de redes diferentes direto no WASM.
  // segs = Float32Array [x1,y1,x2,y2, ...]; ids = Int32Array (id da rede).
  // Retorna -1 quando o WASM não está disponível (o chamador usa JS).
  function crossingsWasm(segs, ids, n) {
    if (!crossExports) return -1;
    n = n || ids.length;
    if (!n) return 0;
    var need = n * 16 + n * 4;
    var mem = crossExports.memory;
    if (need > mem.buffer.byteLength) {
      var grow = Math.ceil((need - mem.buffer.byteLength) / 65536);
      try { mem.grow(grow); } catch (e) { return -1; }
    }
    var f = new Float32Array(mem.buffer);
    f.set(segs.subarray(0, n * 4), 0);
    new Int32Array(mem.buffer).set(ids.subarray(0, n), n * 4);
    return crossExports.crossings(0, n * 16, n);
  }

  var info = {
    wasm: !!exportsObj,
    wasmRouter: !!crossExports,
    gpu: false,
    gpuName: '',
    gpuReason: '',
    reason: reason
  };

  // Detecção de WebGPU (usado no render do osciloscópio quando disponível).
  var gpuPromise = null;
  function initGPU() {
    if (gpuPromise) return gpuPromise;
    gpuPromise = new Promise(function (resolve) {
      if (typeof navigator === 'undefined' || !navigator.gpu) {
        info.gpuReason = 'navegador sem WebGPU';
        resolve(info);
        return;
      }
      Promise.resolve(navigator.gpu.requestAdapter()).then(function (adapter) {
        if (!adapter) { info.gpuReason = 'sem adaptador GPU'; resolve(info); return; }
        var desc = adapter.info || {};
        info.gpuName = desc.description || desc.device || desc.vendor || 'GPU';
        return adapter.requestDevice().then(function (device) {
          if (!device) { info.gpuReason = 'sem dispositivo GPU'; resolve(info); return; }
          info.gpu = true;
          info.device = device;
          info.adapter = adapter;
          resolve(info);
        });
      }).catch(function (e) {
        info.gpuReason = e && e.message ? e.message : 'erro WebGPU';
        resolve(info);
      });
    });
    return gpuPromise;
  }

  global.ACCEL = {
    info: info,
    initGPU: initGPU,
    solveLinear: solveWasm,
    crossings: crossingsWasm,
    bench: bench,
    version: '2'
  };
})(typeof window !== 'undefined' ? window : globalThis);
