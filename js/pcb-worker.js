/* CircuitoLab — autorouter fora da thread da interface.
   A placa é gerada aqui (catalog + DSL + PCB), de fora para dentro, e o
   resultado volta pronto: layout, trilhas, vias e DRC. O navegador continua
   desenhando e respondendo enquanto a rota é calculada. */
'use strict';

importScripts('catalog.js', 'dsl.js', 'pcb.js');

function quality(res) {
  const st = (res && res.stats) || {};
  return (res.failed ? res.failed.length : 0) * 1e6 + (st.links || 0) * 1000 +
    (st.vias || 0) * 5 + (st.totalLength || 0) * 0.01;
}

function applyPlace(project, place) {
  const moved = {};
  (place.parts || []).forEach(function (p) { moved[p.ref] = p; });
  const parts = (project.parts || []).map(function (inst) {
    const p = moved[inst.ref];
    return p ? Object.assign({}, inst, { x: p.x, y: p.y, rot: p.rot }) : inst;
  });
  return Object.assign({}, project, { parts: parts, netlist: project.netlist });
}

function tryAutoplace(project, lay, first, mode, report) {
  const base = quality(first);
  const variants = [];
  const seen = {};
  const opts = { crossWeight: 45 };
  [{}, { gap: 1.6, step: 2.54 }, { anchor: 'left' }, { anchor: 'right' }].forEach(function (extra) {
    const place = PCB.autoPlace(project, Object.assign({}, opts, extra));
    if (!place || !place.moved) return;
    const key = place.parts.map(function (q) { return q.ref + ':' + q.x.toFixed(2) + ',' + q.y.toFixed(2) + 'r' + q.rot; }).join('|');
    if (seen[key]) return;
    seen[key] = 1;
    variants.push(place);
  });
  if (!variants.length) return null;
  let best = { place: null, route: first, layout: lay, q: base };
  for (let i = 0; i < variants.length; i++) {
    report(0.55 + 0.1 * i, 'Reorganizando componentes para abrir corredores…');
    const movedProject = applyPlace(project, variants[i]);
    const movedLayout = PCB.layout(movedProject);
    const route = PCB.route(movedProject, movedLayout, { mode: mode, tries: 2 });
    const q = quality(route);
    if (!best.place || q < best.q) best = { place: variants[i], route: route, layout: movedLayout, q: q };
    // fechou 100%: as demais variantes não podem melhorar a conectividade
    if (!route.failed.length && !((route.stats || {}).links || 0)) break;
  }
  return best.place ? best : null;
}

self.onmessage = function (ev) {
  const data = ev.data || {};
  const id = data.id || 0;
  const report = function (pct, msg) {
    self.postMessage({ id: id, stage: 'progress', pct: pct, msg: msg });
  };
  try {
    const source = String(data.source || '');
    if (!source.trim()) throw new Error('Projeto vazio: não há circuito para rotear.');
    report(0.05, 'Lendo o circuito…');
    const project = DSL.parse(source);
    report(0.12, 'Distribuindo os componentes…');
    let lay = PCB.layout(project);
    report(0.2, 'Roteando de fora para dentro…');
    let route = PCB.route(project, lay, { mode: data.mode || 'dupla' });
    let place = null;
    const st = route.stats || {};
    const needsHelp = route.failed.length > 0 || (st.oneSide && (st.links || 0) > 0);
    if (needsHelp && data.mode !== 'laser' && (project.parts || []).length <= 60) {
      report(0.5, 'Ajustando a posição dos componentes…');
      const fixed = tryAutoplace(project, lay, route, data.mode || 'dupla', report);
      if (fixed && fixed.place) {
        place = fixed.place;
        route = fixed.route;
        lay = fixed.layout;
      }
    }
    report(0.9, 'Conferindo as regras de fabricação…');
    // o DRC também é pesado: vem pronto daqui para a interface só desenhar
    const drc = PCB.drc(project, lay, route);
    const clean = {
      traces: route.traces,
      vias: route.vias,
      failed: route.failed.map(function (f) { return { net: f.net, refA: f.refA, refB: f.refB }; }),
      mode: route.mode,
      grid: route.grid,
      stats: route.stats
    };
    self.postMessage({
      id: id, ok: true, stage: 'done', layout: lay, route: clean, drc: drc,
      place: place ? { moved: true, parts: place.parts } : null
    });
  } catch (err) {
    self.postMessage({ id: id, ok: false, error: String((err && err.message) || err) });
  }
};
