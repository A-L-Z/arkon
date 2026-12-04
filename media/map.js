// Mapa del proyecto: grafo de archivos (nodos) e importaciones (líneas), con zoom, búsqueda y detalle.
(function () {
  const vscode = acquireVsCodeApi();
  const T = window.ARKON_T || {};
  const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
  const q = document.getElementById('q'), recentBox = document.getElementById('recent');
  const info = document.getElementById('info'), hist = document.getElementById('hist'), stats = document.getElementById('stats');
  let G = null, nodes = [], byId = new Map(), edges = [], sel = null, hover = null;
  let view = {x: 0, y: 0, k: 1}, dpr = window.devicePixelRatio || 1, alpha = 1, running = false;
  const css = n => getComputedStyle(document.body).getPropertyValue(n).trim();

  // Color por carpeta: tonos discretos sobre el tema (sin colores chillones)
  const PALETTE = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#7dcfff', '#f7768e', '#73daca', '#ff9e64', '#c0caf5', '#b4f9f8'];
  const dirColor = {};
  const colorFor = d => dirColor[d] || (dirColor[d] = PALETTE[Object.keys(dirColor).length % PALETTE.length]);

  function resize() {
    const r = cv.parentElement.getBoundingClientRect();
    cv.width = Math.max(100, r.width - (document.getElementById('side').offsetWidth || 0)) * dpr;
    cv.height = Math.max(100, r.height) * dpr;
    cv.style.width = cv.width / dpr + 'px'; cv.style.height = cv.height / dpr + 'px';
    draw();
  }

  function load(g) {
    G = g;
    const prev = new Map(nodes.map(n => [n.id, n]));
    nodes = g.nodes.map((n, i) => {
      const p = prev.get(n.id);
      const a = i * 2.399, r = 30 * Math.sqrt(i + 1);
      return Object.assign(n, {x: p ? p.x : Math.cos(a) * r, y: p ? p.y : Math.sin(a) * r, vx: 0, vy: 0, deg: n.imports.length + n.importedBy.length});
    });
    byId = new Map(nodes.map(n => [n.id, n]));
    edges = g.edges.map(([a, b]) => [byId.get(a), byId.get(b)]).filter(e => e[0] && e[1]);
    stats.textContent = nodes.length + ' ' + T.archivos + ' · ' + edges.length + ' ' + T.conexiones;
    renderHistory();
    const dirs = {};
    for (const n of nodes) dirs[n.dir] = (dirs[n.dir] || 0) + 1;
    let lg = document.getElementById('legend');
    if (!lg) { lg = document.createElement('div'); lg.id = 'legend'; info.parentElement.insertBefore(lg, info); }
    lg.innerHTML = Object.entries(dirs).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([d, c]) => '<span class="lg"><i style="background:' + colorFor(d) + '"></i>' + esc(d) + ' ' + c + '</span>').join('');
    if (!prev.size) { alpha = 1; simulate(); setTimeout(fit, 900); } else draw();
    if (sel) select(byId.get(sel.id) || null);
  }

  // Disposición por fuerzas: los archivos conectados se acercan, los demás se separan
  function step() {
    const n = nodes.length; if (!n) return;
    const rep = 900, spring = 0.02, len = 70;
    // Rejilla espacial: cada archivo solo se compara con sus vecinos cercanos (rápido aun con miles)
    const C = 300, grid = new Map();
    for (const a of nodes) { const k = Math.floor(a.x / C) + ',' + Math.floor(a.y / C); (grid.get(k) || grid.set(k, []).get(k)).push(a); }
    for (const a of nodes) {
      const cx = Math.floor(a.x / C), cy = Math.floor(a.y / C);
      for (let gx = cx - 1; gx <= cx + 1; gx++) for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const cell = grid.get(gx + ',' + gy); if (!cell) continue;
        for (const b of cell) {
          if (b === a) continue;
          let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy || 0.01;
          if (d2 > 90000) continue;
          const f = rep / d2 * alpha * 0.5, d = Math.sqrt(d2);
          a.vx += dx / d * f; a.vy += dy / d * f;
        }
      }
      a.vx -= a.x * 0.002 * alpha; a.vy -= a.y * 0.002 * alpha;
    }
    for (const [a, b] of edges) {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1, f = (d - len) * spring * alpha;
      a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
    }
    for (const a of nodes) { a.vx *= 0.6; a.vy *= 0.6; a.x += a.vx; a.y += a.vy; }
    alpha *= 0.985;
  }
  function simulate() {
    if (running) return; running = true;
    const tick = () => { for (let i = 0; i < 3; i++) step(); draw(); if (alpha > 0.02) requestAnimationFrame(tick); else running = false; };
    requestAnimationFrame(tick);
  }

  const radius = n => 3 + Math.min(10, Math.sqrt(n.deg) * 1.6);
  const toScreen = (x, y) => [(x * view.k + view.x) * dpr + cv.width / 2, (y * view.k + view.y) * dpr + cv.height / 2];
  const toWorld = (sx, sy) => [((sx * dpr - cv.width / 2) / dpr - view.x) / view.k, ((sy * dpr - cv.height / 2) / dpr - view.y) / view.k];

  function matches(n) {
    const s = q.value.trim().toLowerCase();
    if (recentBox.checked && !n.changedAt) return false;
    if (!s) return true;
    return n.id.toLowerCase().includes(s) || n.symbols.some(x => x.toLowerCase().includes(s));
  }

  function draw() {
    if (!G) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const fg = css('--vscode-foreground') || '#ccc';
    const filtering = q.value.trim() || recentBox.checked;
    const focus = sel ? new Set([sel.id, ...sel.imports, ...sel.importedBy]) : null;
    const newest = Math.max(1, ...nodes.map(n => n.changedAt || 0));
    // líneas
    ctx.lineWidth = 1 * dpr;
    for (const [a, b] of edges) {
      const on = focus ? (a === sel || b === sel) : true;
      ctx.strokeStyle = fg; ctx.globalAlpha = on ? (focus ? 0.7 : 0.18) : 0.05;
      const [x1, y1] = toScreen(a.x, a.y), [x2, y2] = toScreen(b.x, b.y);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (on && focus) { // flecha: a usa b
        const ang = Math.atan2(y2 - y1, x2 - x1), r = radius(b) * view.k * dpr + 2 * dpr;
        const ax = x2 - Math.cos(ang) * r, ay = y2 - Math.sin(ang) * r;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - Math.cos(ang - 0.4) * 6 * dpr, ay - Math.sin(ang - 0.4) * 6 * dpr); ctx.lineTo(ax - Math.cos(ang + 0.4) * 6 * dpr, ay - Math.sin(ang + 0.4) * 6 * dpr); ctx.closePath(); ctx.fillStyle = fg; ctx.fill();
      }
    }
    // nodos
    for (const n of nodes) {
      const [x, y] = toScreen(n.x, n.y), r = radius(n) * Math.max(0.6, Math.min(1.6, view.k)) * dpr;
      const dim = (filtering && !matches(n)) || (focus && !focus.has(n.id));
      ctx.globalAlpha = dim ? 0.12 : 1;
      ctx.fillStyle = colorFor(n.dir);
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      if (n.changedAt) { // anillo: cambió hace poco (más intenso = más reciente)
        ctx.globalAlpha = dim ? 0.1 : 0.35 + 0.65 * (n.changedAt / newest);
        ctx.strokeStyle = fg; ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.arc(x, y, r + 3 * dpr, 0, Math.PI * 2); ctx.stroke();
      }
      if (n === sel || n === hover) { ctx.globalAlpha = 1; ctx.strokeStyle = fg; ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.arc(x, y, r + 1.5 * dpr, 0, Math.PI * 2); ctx.stroke(); }
      const showLabel = !dim && (view.k > 1.3 || n.deg > 6 || n === sel || n === hover || (focus && focus.has(n.id)) || (filtering && matches(n)));
      if (showLabel) {
        ctx.globalAlpha = dim ? 0.2 : 0.9; ctx.fillStyle = fg;
        ctx.font = (11 * dpr) + 'px ' + (css('--vscode-font-family') || 'sans-serif');
        ctx.fillText(n === sel || n === hover ? n.id : n.id.split('/').pop(), x + r + 4 * dpr, y + 4 * dpr);
      }
    }
    ctx.globalAlpha = 1;
  }

  function fit() {
    if (!nodes.length) return;
    const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
    const w = Math.max(...xs) - Math.min(...xs) + 80, h = Math.max(...ys) - Math.min(...ys) + 80;
    view.k = Math.min(2, Math.min(cv.width / dpr / w, cv.height / dpr / h));
    view.x = -((Math.max(...xs) + Math.min(...xs)) / 2) * view.k; view.y = -((Math.max(...ys) + Math.min(...ys)) / 2) * view.k;
    draw();
  }

  function nodeAt(sx, sy) {
    const [wx, wy] = toWorld(sx, sy);
    let best = null, bd = Infinity;
    for (const n of nodes) { const d = Math.hypot(n.x - wx, n.y - wy); const r = radius(n) + 4 / view.k; if (d < r && d < bd) { best = n; bd = d; } }
    return best;
  }

  const esc = s => String(s).replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  function list(title, items, fmt) {
    if (!items.length) return '';
    return '<div class="sec"><div class="lbl">' + esc(title) + '</div>' + items.slice(0, 40).map(fmt).join('') + (items.length > 40 ? '<div class="muted">… +' + (items.length - 40) + '</div>' : '') + '</div>';
  }
  function select(n) {
    sel = n;
    if (!n) { info.innerHTML = ''; draw(); return; }
    const ago = n.changedAt ? new Date(n.changedAt).toLocaleString() : '';
    const impact = new Set(n.importedBy);
    for (const f of n.importedBy) for (const g of (byId.get(f) || {importedBy: []}).importedBy) if (g !== n.id) impact.add(g);
    info.innerHTML = '<div class="title">' + esc(n.id) + '</div><div class="muted">' + n.lines + ' ' + T.lineas + (ago ? ' · ' + T.cambio + ' ' + esc(ago) : '') + '</div>' +
      '<button class="open" data-f="' + esc(n.id) + '">' + T.abrir + '</button>' +
      list(T.define, n.symLines, s => '<a data-f="' + esc(n.id) + '" data-l="' + s.l + '">' + esc(s.n) + '</a>') +
      list(T.usa, n.imports, f => '<a data-sel="' + esc(f) + '">' + esc(f) + '</a>') +
      list(T.loUsan, n.importedBy, f => '<a data-sel="' + esc(f) + '">' + esc(f) + '</a>') +
      list(T.llama, n.uses, u => '<div class="mono">' + esc(u.replace('#', ' → ')) + '</div>') +
      list(T.paquetes, n.pkgs, p => '<span class="pkg">' + esc(p) + '</span>') +
      (impact.size ? '<div class="sec"><div class="lbl">' + esc(T.impacto) + '</div><div class="muted">' + impact.size + ' ' + T.archivos + '</div></div>' : '');
    draw();
  }
  info.addEventListener('click', e => {
    const a = e.target.closest('[data-f],[data-sel]'); if (!a) return;
    if (a.dataset.sel) { const n = byId.get(a.dataset.sel); if (n) { select(n); view.x = -n.x * view.k; view.y = -n.y * view.k; draw(); } }
    else vscode.postMessage({type: 'open', file: a.dataset.f, line: Number(a.dataset.l) || 1});
  });

  function renderHistory() {
    hist.innerHTML = (G.history || []).map(h => '<div class="h"><div class="muted">' + esc(new Date(h.at).toLocaleString()) + '</div><div>' + esc(h.task) + '</div>' +
      h.files.slice(0, 8).map(f => '<a data-hsel="' + esc(f) + '">' + esc(f) + '</a>').join('') + '</div>').join('') || '<div class="muted">—</div>';
  }
  hist.addEventListener('click', e => { const a = e.target.closest('[data-hsel]'); if (a) { const n = byId.get(a.dataset.hsel); if (n) { select(n); view.x = -n.x * view.k; view.y = -n.y * view.k; draw(); } } });

  // Interacción: arrastrar para mover, rueda para acercar, clic para elegir, doble clic para abrir
  let drag = null;
  cv.addEventListener('mousedown', e => { const n = nodeAt(e.offsetX, e.offsetY); drag = {n, sx: e.offsetX, sy: e.offsetY, vx: view.x, vy: view.y, moved: false}; });
  window.addEventListener('mouseup', e => {
    if (drag && !drag.moved) select(drag.n);
    drag = null;
  });
  cv.addEventListener('mousemove', e => {
    if (drag) {
      const dx = e.offsetX - drag.sx, dy = e.offsetY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (drag.n) { const [wx, wy] = toWorld(e.offsetX, e.offsetY); drag.n.x = wx; drag.n.y = wy; }
      else { view.x = drag.vx + dx; view.y = drag.vy + dy; }
      draw(); return;
    }
    const h = nodeAt(e.offsetX, e.offsetY);
    if (h !== hover) { hover = h; cv.style.cursor = h ? 'pointer' : 'grab'; draw(); }
  });
  cv.addEventListener('dblclick', e => { const n = nodeAt(e.offsetX, e.offsetY); if (n) vscode.postMessage({type: 'open', file: n.id, line: 1}); });
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const k = Math.min(6, Math.max(0.15, view.k * Math.exp(-e.deltaY * 0.0015)));
    const [wx, wy] = toWorld(e.offsetX, e.offsetY);
    view.k = k;
    view.x = e.offsetX - cv.width / dpr / 2 - wx * k; view.y = e.offsetY - cv.height / dpr / 2 - wy * k;
    draw();
  }, {passive: false});
  // Pantallas táctiles: un dedo mueve, dos dedos acercan
  let touch = null;
  cv.addEventListener('touchstart', e => { const t = [...e.touches]; touch = {t: t.map(x => [x.clientX, x.clientY]), vx: view.x, vy: view.y, k: view.k}; }, {passive: true});
  cv.addEventListener('touchmove', e => {
    if (!touch) return; e.preventDefault();
    const t = [...e.touches].map(x => [x.clientX, x.clientY]);
    if (t.length === 1 && touch.t.length === 1) { view.x = touch.vx + t[0][0] - touch.t[0][0]; view.y = touch.vy + t[0][1] - touch.t[0][1]; }
    else if (t.length === 2 && touch.t.length === 2) { const d0 = Math.hypot(touch.t[0][0] - touch.t[1][0], touch.t[0][1] - touch.t[1][1]), d1 = Math.hypot(t[0][0] - t[1][0], t[0][1] - t[1][1]); view.k = Math.min(6, Math.max(0.15, touch.k * d1 / d0)); }
    draw();
  }, {passive: false});

  q.addEventListener('input', () => {
    draw();
    const s = q.value.trim().toLowerCase();
    if (s) { const n = nodes.find(x => x.id.toLowerCase().includes(s)) || nodes.find(x => x.symbols.some(y => y.toLowerCase().includes(s))); if (n) select(n); }
  });
  recentBox.addEventListener('change', draw);
  document.getElementById('fit').addEventListener('click', fit);
  window.addEventListener('resize', resize);
  window.addEventListener('message', e => { if (e.data && e.data.type === 'graph') { load(e.data.graph); } });
  resize();
  vscode.postMessage({type: 'ready'});
})();
