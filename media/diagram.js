// Diagramas en el chat: dibuja los diagramas de flujo de Mermaid (graph / flowchart) como SVG,
// sin librerías externas y sin insertar HTML (todo se crea con nodos). Lo que no entiende se
// muestra como código.
(function (root) {
  'use strict';

  const SHAPES = [
    [/^\(\[(.*)\]\)$/, 'stadium'], [/^\[\[(.*)\]\]$/, 'sub'], [/^\[\((.*)\)\]$/, 'db'], [/^\(\((.*)\)\)$/, 'circle'],
    [/^\{\{(.*)\}\}$/, 'hex'], [/^\[(.*)\]$/, 'rect'], [/^\((.*)\)$/, 'round'], [/^\{(.*)\}$/, 'diamond'], [/^>(.*)\]$/, 'flag']
  ];

  function unquote(s) { s = String(s || '').trim(); return /^".*"$/.test(s) ? s.slice(1, -1) : s; }
  function cleanLabel(s) { return unquote(s).replace(/<br\s*\/?>/gi, '\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\*\*/g, ''); }

  /** "A[Texto]" → {id:'A', label:'Texto', shape:'rect'} */
  function parseNode(tok) {
    tok = String(tok || '').trim().replace(/:::\w+$/, '');
    const m = /^([A-Za-z0-9_\-.$áéíóúñÁÉÍÓÚÑ]+)\s*(.*)$/.exec(tok);
    if (!m) return null;
    const rest = m[2].trim();
    if (!rest) return {id: m[1]};
    for (const [re, shape] of SHAPES) { const x = re.exec(rest); if (x) return {id: m[1], label: cleanLabel(x[1]), shape}; }
    return null;
  }

  /** Texto de Mermaid → {dir, nodes:[{id,label,shape}], edges:[{from,to,label,dashed,arrow}]} o null si no es un diagrama de flujo. */
  function parse(src) {
    const lines = String(src || '').replace(/%%.*$/gm, '').split(/\n|;/).map(l => l.trim()).filter(Boolean);
    if (!lines.length) return null;
    const head = /^(graph|flowchart)\b\s*(TD|TB|BT|LR|RL)?/i.exec(lines[0]);
    if (!head) return null;
    const dir = (head[2] || 'TD').toUpperCase();
    const nodes = new Map(), edges = [];
    const touch = n => {
      if (!n) return null;
      const cur = nodes.get(n.id);
      if (!cur) nodes.set(n.id, {id: n.id, label: n.label || n.id, shape: n.shape || 'rect'});
      else if (n.label) { cur.label = n.label; cur.shape = n.shape; }
      return n.id;
    };
    for (const line of lines.slice(1)) {
      if (/^(classDef|class|style|linkStyle|click|subgraph|end|direction)\b/i.test(line)) continue;
      // Cadena A --> B -->|x| C
      let rest = line, prev = null, guard = 0;
      while (rest && guard++ < 50) {
        const e = splitEdge(rest);
        if (!e) { touch(parseNode(rest)); break; }
        const a = e.left ? touch(parseNode(e.left)) : prev;
        const b = touch(parseNode(e.rightNode));
        if (a && b) edges.push({from: a, to: b, label: e.label ? cleanLabel(e.label) : '', dashed: /\./.test(e.op), thick: /=/.test(e.op), arrow: />$/.test(e.op)});
        prev = b; rest = e.after;
        if (!rest) break;
      }
    }
    if (!nodes.size) return null;
    return {dir, nodes: [...nodes.values()], edges};
  }

  /** Separa "IZQ --op--> DER resto" respetando corchetes. */
  function splitEdge(s) {
    let depth = 0, inQ = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '"') inQ = !inQ;
      if (inQ) continue;
      if ('[({'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
      else if (depth === 0 && (c === '-' || c === '=' || c === '<') && /^(<?(?:-{2,3}|-\.+-|={2,3})(?:>|o|x)?|--\s[^-]+\s-->|==\s[^=]+\s==>)/.test(s.slice(i))) {
        const left = s.slice(0, i).trim();
        let after = s.slice(i);
        let op, label = '';
        const textual = /^(--|==)\s([^-=]+?)\s(-->|==>)/.exec(after);
        if (textual) { op = textual[3]; label = textual[2]; after = after.slice(textual[0].length); }
        else { const m = /^<?(?:-{2,3}|-\.+-|={2,3})(?:>|o|x)?/.exec(after); op = m[0]; after = after.slice(op.length); }
        after = after.trim();
        const pipe = /^\|([^|]*)\|\s*/.exec(after);
        if (pipe) { label = pipe[1]; after = after.slice(pipe[0].length); }
        // El nodo de la derecha termina donde empieza la siguiente flecha (fuera de corchetes)
        let d = 0, j = 0, q = false;
        for (; j < after.length; j++) {
          const ch = after[j];
          if (ch === '"') q = !q;
          if (q) continue;
          if ('[({'.includes(ch)) d++;
          else if (')]}'.includes(ch)) d--;
          else if (d === 0 && /^\s*(<?(?:-{2,3}|-\.+-|={2,3})(?:>|o|x)?)/.test(after.slice(j)) && j > 0 && /\s|[\])}]/.test(after[j - 1] || ' ')) break;
          else if (d === 0 && /^&/.test(after.slice(j))) break;
        }
        return {left, op, label, rightNode: after.slice(0, j).trim(), after: after.slice(j).trim()};
      }
    }
    return null;
  }

  function wrap(text, max = 22) {
    const out = [];
    for (const part of String(text).split('\n')) {
      let line = '';
      for (const w of part.split(/\s+/)) {
        if (line && (line + ' ' + w).length > max) { out.push(line); line = w; } else line = line ? line + ' ' + w : w;
      }
      out.push(line);
    }
    return out.slice(0, 4);
  }

  /** Capas (más largo camino desde los inicios) y posiciones. */
  function layout(g) {
    const ids = g.nodes.map(n => n.id);
    const out = new Map(ids.map(id => [id, []])), indeg = new Map(ids.map(id => [id, 0]));
    for (const e of g.edges) if (e.from !== e.to) { out.get(e.from).push(e.to); indeg.set(e.to, indeg.get(e.to) + 1); }
    const layer = new Map();
    // Orden topológico tolerante a ciclos
    const visiting = new Set();
    const depth = id => {
      if (layer.has(id)) return layer.get(id);
      if (visiting.has(id)) return 0;
      visiting.add(id);
      let d = 0;
      for (const e of g.edges) if (e.to === id && e.from !== id) d = Math.max(d, depth(e.from) + 1);
      visiting.delete(id);
      layer.set(id, d);
      return d;
    };
    ids.forEach(depth);
    const layers = [];
    for (const id of ids) { const l = layer.get(id); (layers[l] = layers[l] || []).push(id); }
    // Ordenar cada capa por el promedio de la posición de sus padres (menos cruces)
    for (let l = 1; l < layers.length; l++) {
      const prev = layers[l - 1] || [];
      const pos = id => { const ps = g.edges.filter(e => e.to === id && prev.includes(e.from)).map(e => prev.indexOf(e.from)); return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 1e3; };
      layers[l] = (layers[l] || []).sort((a, b) => pos(a) - pos(b));
    }
    const horizontal = g.dir === 'LR' || g.dir === 'RL';
    const size = new Map();
    for (const n of g.nodes) {
      const lines = wrap(n.label);
      const w = Math.max(60, Math.min(220, Math.max(...lines.map(s => s.length)) * 7 + 28));
      const h = 18 + lines.length * 15 + (n.shape === 'diamond' ? 18 : 0);
      size.set(n.id, {w: n.shape === 'diamond' ? w + 24 : n.shape === 'circle' ? Math.max(w, h) : w, h: n.shape === 'circle' ? Math.max(w, h) : h, lines});
    }
    const gapMain = horizontal ? 70 : 54, gapCross = horizontal ? 24 : 28;
    const pos = new Map();
    let main = 16, maxCross = 0;
    const rows = Array.from(layers, x => x || []).filter(r => r.length);
    const crossLen = rows.map(r => r.reduce((a, id) => a + (horizontal ? size.get(id).h : size.get(id).w), 0) + Math.max(0, r.length - 1) * gapCross);
    const widest = Math.max(...crossLen, 0);
    for (const r of rows) {
      const thick = Math.max(0, ...r.map(id => horizontal ? size.get(id).w : size.get(id).h));
      let cross = 16 + (widest - (r.reduce((a, id) => a + (horizontal ? size.get(id).h : size.get(id).w), 0) + Math.max(0, r.length - 1) * gapCross)) / 2;
      for (const id of r) {
        const s = size.get(id);
        if (horizontal) { pos.set(id, {x: main + (thick - s.w) / 2, y: cross, ...s}); cross += s.h + gapCross; }
        else { pos.set(id, {x: cross, y: main + (thick - s.h) / 2, ...s}); cross += s.w + gapCross; }
      }
      maxCross = Math.max(maxCross, cross);
      main += thick + gapMain;
    }
    let width = horizontal ? main - gapMain + 16 : widest + 32;
    let height = horizontal ? widest + 32 : main - gapMain + 16;
    // Abajo-arriba o derecha-izquierda: se voltea
    if (g.dir === 'BT') for (const p of pos.values()) p.y = height - p.y - p.h;
    if (g.dir === 'RL') for (const p of pos.values()) p.x = width - p.x - p.w;
    return {pos, width: Math.max(width, 80), height: Math.max(height, 60), horizontal};
  }

  /** Punto del borde del nodo en dirección a (tx, ty). */
  function border(p, tx, ty) {
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2, dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return {x: cx, y: cy};
    const sx = (p.w / 2) / Math.abs(dx || 1e-9), sy = (p.h / 2) / Math.abs(dy || 1e-9);
    const s = Math.min(sx, sy);
    return {x: cx + dx * s, y: cy + dy * s};
  }

  /** Construye el SVG con el documento dado (en el panel: document). */
  function render(src, doc) {
    const g = parse(src);
    if (!g || g.nodes.length > 80) return null;
    const L = layout(g);
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, text) => { const e = doc.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
    const svg = mk('svg', {class: 'mm', viewBox: '0 0 ' + Math.ceil(L.width) + ' ' + Math.ceil(L.height), width: Math.ceil(L.width), role: 'img'});
    const defs = mk('defs', {});
    const marker = mk('marker', {id: 'mm-arrow', viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '7', markerHeight: '7', orient: 'auto-start-reverse'});
    marker.append(mk('path', {d: 'M0,0 L10,5 L0,10 z', class: 'mm-arrowhead'}));
    defs.append(marker); svg.append(defs);
    for (const e of g.edges) {
      const a = L.pos.get(e.from), b = L.pos.get(e.to);
      if (!a || !b) continue;
      const p1 = border(a, b.x + b.w / 2, b.y + b.h / 2), p2 = border(b, a.x + a.w / 2, a.y + a.h / 2);
      const line = mk('line', {x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, class: 'mm-edge' + (e.dashed ? ' dashed' : '') + (e.thick ? ' thick' : '')});
      if (e.arrow) line.setAttribute('marker-end', 'url(#mm-arrow)');
      svg.append(line);
      if (e.label) {
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2, w = Math.min(160, e.label.length * 6.2 + 10);
        svg.append(mk('rect', {x: mx - w / 2, y: my - 9, width: w, height: 18, rx: 3, class: 'mm-label-bg'}));
        svg.append(mk('text', {x: mx, y: my + 4, 'text-anchor': 'middle', class: 'mm-label'}, e.label.slice(0, 26)));
      }
    }
    for (const n of g.nodes) {
      const p = L.pos.get(n.id);
      const grp = mk('g', {class: 'mm-node'});
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      if (n.shape === 'diamond') grp.append(mk('polygon', {points: [cx + ',' + p.y, (p.x + p.w) + ',' + cy, cx + ',' + (p.y + p.h), p.x + ',' + cy].join(' ')}));
      else if (n.shape === 'circle') grp.append(mk('circle', {cx, cy, r: p.w / 2}));
      else if (n.shape === 'hex') { const k = 12; grp.append(mk('polygon', {points: [(p.x + k) + ',' + p.y, (p.x + p.w - k) + ',' + p.y, (p.x + p.w) + ',' + cy, (p.x + p.w - k) + ',' + (p.y + p.h), (p.x + k) + ',' + (p.y + p.h), p.x + ',' + cy].join(' ')})); }
      else grp.append(mk('rect', {x: p.x, y: p.y, width: p.w, height: p.h, rx: n.shape === 'stadium' ? p.h / 2 : n.shape === 'round' ? 10 : n.shape === 'db' ? 8 : 3}));
      const lines = p.lines;
      const top = cy - (lines.length - 1) * 7.5 + 4;
      lines.forEach((l, i) => grp.append(mk('text', {x: cx, y: top + i * 15, 'text-anchor': 'middle'}, l)));
      svg.append(grp);
    }
    return svg;
  }

  const api = {parse, layout, render, wrap};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ArkonDiagram = api;
})(typeof window !== 'undefined' ? window : this);
