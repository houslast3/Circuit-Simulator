/* CircuitoLab — menu de contexto (clique direito) reutilizável pelos editores. */
(function (global) {
  'use strict';

  const $ = function (s) { return document.querySelector(s); };
  let menuEl = null;
  let currentItems = [];

  function close() {
    if (menuEl && menuEl.parentNode) menuEl.parentNode.removeChild(menuEl);
    menuEl = null;
    currentItems = [];
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', onKey, true);
    global.removeEventListener('blur', close);
    global.removeEventListener('resize', close);
  }

  function outside(ev) {
    if (menuEl && !menuEl.contains(ev.target)) close();
  }

  function onKey(ev) {
    if (!menuEl) return;
    if (ev.key === 'Escape') { ev.preventDefault(); close(); return; }
    const items = Array.prototype.slice.call(menuEl.querySelectorAll('.ctx-item:not(.disabled)'));
    if (!items.length) return;
    let idx = items.indexOf(document.activeElement);
    if (ev.key === 'ArrowDown') { ev.preventDefault(); idx = (idx + 1) % items.length; items[idx].focus(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); idx = (idx - 1 + items.length) % items.length; items[idx].focus(); }
    else if (ev.key === 'Enter' && idx >= 0) { ev.preventDefault(); items[idx].click(); }
  }

  function iconSvg(name) {
    const paths = {
      edit: '<path d="M4 20h4L20 8l-4-4L4 16v4Z"/><path d="m13 7 4 4"/>',
      clone: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V4h11v1"/>',
      trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
      rotate: '<path d="M20 11a8 8 0 1 0-2.3 6.7"/><path d="M20 4v7h-7"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
      wire: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><path d="M8 6h5a4 4 0 0 1 4 4v6"/>',
      play: '<path d="m7 4 13 8-13 8V4Z"/>',
      eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
      expand: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
      link: '<path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/>',
      pin: '<path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z"/><circle cx="12" cy="9" r="2.5"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      sensor: '<circle cx="12" cy="12" r="3"/><path d="M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14"/>',
      bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5.9 1.2.9 1.9V16h5.2v-.2c0-.7.3-1.4.9-1.9A6 6 0 0 0 12 3Z"/>',
      palette: '<path d="M12 3a9 9 0 1 0 0 18h1.5a2 2 0 0 0 0-4H13a2 2 0 0 1 0-4h3a5 5 0 0 0 0-10"/><circle cx="7.5" cy="10" r="1"/><circle cx="10" cy="6.5" r="1"/><circle cx="15" cy="6.5" r="1"/>',
      magnet: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4H6Z"/><path d="M6 8h4M14 8h4"/>',
      sound: '<path d="M4 9v6h3l5 4V5L7 9H4Z"/><path d="M16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14"/>',
      heat: '<path d="M12 3c1 3-2 4-2 7a2 2 0 0 0 4 0c0-1 .3-2 1-2.5.7 1 2 2.6 2 5a5 5 0 0 1-10 0c0-4 4-6 5-9.5Z"/>',
      drop: '<path d="M12 3c3 4 6 6.6 6 10a6 6 0 0 1-12 0c0-3.4 3-6 6-10Z"/>',
      wave: '<path d="M3 12c2 0 2-6 4.5-6S10 18 12.5 18s2.5-12 5-12S19 12 21 12"/>',
      board: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h4M7 13h7M7 17h3"/>'
    };
    return '<svg viewBox="0 0 24 24">' + (paths[name] || paths.settings) + '</svg>';
  }

  function open(x, y, items) {
    close();
    if (!items || !items.length) return null;
    currentItems = items;
    const el = document.createElement('div');
    el.className = 'ctx-menu';
    el.setAttribute('role', 'menu');
    items.forEach(function (it) {
      if (it === '-' || it.sep) {
        const s = document.createElement('div');
        s.className = 'ctx-sep';
        el.appendChild(s);
        return;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ctx-item' + (it.danger ? ' danger' : '') + (it.disabled ? ' disabled' : '') + (it.on ? ' on' : '');
      b.setAttribute('role', 'menuitem');
      b.innerHTML = '<span class="ctx-ico">' + (it.icon ? iconSvg(it.icon) : '') + '</span>' +
        '<span class="ctx-lbl">' + String(it.label || '').replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }) + '</span>' +
        (it.hint ? '<span class="ctx-hint">' + String(it.hint) + '</span>' : '');
      if (it.disabled) b.disabled = true;
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        close();
        if (typeof it.action === 'function') it.action();
      });
      el.appendChild(b);
    });
    document.body.appendChild(el);
    menuEl = el;
    const r = el.getBoundingClientRect();
    const px = Math.min(x, Math.max(6, global.innerWidth - r.width - 8));
    const py = Math.min(y, Math.max(6, global.innerHeight - r.height - 8));
    el.style.left = px + 'px';
    el.style.top = py + 'px';
    setTimeout(function () {
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', onKey, true);
      global.addEventListener('blur', close);
      global.addEventListener('resize', close);
    }, 0);
    const first = el.querySelector('.ctx-item:not(.disabled)');
    if (first) first.focus();
    return el;
  }

  function attach(el, handler) {
    if (!el) return;
    el.addEventListener('contextmenu', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      const items = typeof handler === 'function' ? handler(ev) : handler;
      if (items && items.length) open(ev.clientX, ev.clientY, items);
    });
  }

  const api = { open: open, close: close, attach: attach, icon: iconSvg, isOpen: function () { return !!menuEl; } };
  global.ContextMenu = api;
  global.CTX = api;
})(typeof window !== 'undefined' ? window : globalThis);
