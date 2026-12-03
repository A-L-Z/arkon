'use strict';
// Índice del proyecto: búsqueda por significado aproximado (BM25 sobre fragmentos + nombres de funciones y
// clases), incremental y 100 % local. Si Ollama tiene un modelo de embeddings, reordena los mejores
// resultados por similitud semántica. Los archivos de claves nunca se indexan.
const fs = require('fs');
const path = require('path');
const {walkFiles, STOP} = require('./context');

const VERSION = 2, CHUNK = 40, OVERLAP = 8, MAX_FILES = 5000, MAX_TERMS = 160;

const SYMBOL_RES = [
  /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/,
  /^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/, /^\s*class\s+([A-Za-z_]\w*)\s*[(:]/,
  /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/, /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/,
  /^\s*(?:pub\s+)?(?:struct|trait|impl)\s+([A-Za-z_]\w*)/,
  /^\s*(?:public|private|protected|internal|static|\s)*\s*(?:[\w<>\[\],]+\s+)+([A-Za-z_]\w*)\s*\([^;]*\)\s*\{?\s*$/
];

function terms(text) {
  const norm = String(text).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const out = new Map();
  for (const w of norm.match(/[A-Za-z_][A-Za-z0-9_]{1,}/g) || []) {
    const parts = [w, ...w.split(/(?<=[a-z0-9])(?=[A-Z])|_/)];
    for (const p0 of parts) {
      const p = p0.toLowerCase();
      if (p.length < 3 || p.length > 40 || STOP.has(p)) continue;
      out.set(p, (out.get(p) || 0) + 1);
    }
  }
  return out;
}

function symbolsOf(lines) {
  const out = [];
  lines.forEach((l, i) => {
    if (l.length > 300) return;
    for (const re of SYMBOL_RES) { const m = re.exec(l); if (m && m[1] && !/^(if|for|while|switch|return|catch|new)$/.test(m[1])) { out.push({name: m[1], line: i + 1}); break; } }
  });
  return out.slice(0, 400);
}

function indexFile(full, rel) {
  let text;
  try { const st = fs.statSync(full); if (st.size > 400000) return null; text = fs.readFileSync(full, 'utf8'); } catch { return null; }
  if (text.includes('\u0000')) return null;
  const lines = text.split('\n');
  const chunks = [];
  for (let s = 0; s < lines.length; s += CHUNK - OVERLAP) {
    const e = Math.min(lines.length, s + CHUNK);
    const tf = terms(rel.replace(/[\/.]/g, ' ') + '\n' + lines.slice(s, e).join('\n'));
    const top = [...tf.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_TERMS);
    chunks.push({s: s + 1, e, tf: Object.fromEntries(top), len: top.reduce((a, x) => a + x[1], 0)});
    if (e >= lines.length) break;
  }
  return {chunks, symbols: symbolsOf(lines)};
}

class ProjectIndex {
  constructor(root, file) { this.root = root; this.file = file; this.data = null; }

  load() {
    if (this.data) return this.data;
    try { const d = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (d.v === VERSION && d.root === this.root) this.data = d; } catch {}
    if (!this.data) this.data = {v: VERSION, root: this.root, files: {}, builtAt: 0};
    return this.data;
  }

  /** Actualiza solo lo que cambió. Devuelve {files, changed}. */
  update() {
    const d = this.load();
    const seen = new Set();
    let changed = 0;
    for (const full of walkFiles(this.root, MAX_FILES)) {
      const rel = path.relative(this.root, full).split(path.sep).join('/');
      seen.add(rel);
      let st; try { st = fs.statSync(full); } catch { continue; }
      const prev = d.files[rel];
      if (prev && prev.m === st.mtimeMs && prev.z === st.size) continue;
      const ix = indexFile(full, rel);
      if (ix) { d.files[rel] = {m: st.mtimeMs, z: st.size, ...ix}; changed++; } else delete d.files[rel];
    }
    for (const rel of Object.keys(d.files)) if (!seen.has(rel)) { delete d.files[rel]; changed++; }
    if (changed || !d.builtAt) {
      d.builtAt = Date.now();
      try { fs.mkdirSync(path.dirname(this.file), {recursive: true}); fs.writeFileSync(this.file, JSON.stringify(d), {mode: 0o600}); } catch {}
    }
    return {files: Object.keys(d.files).length, changed};
  }

  stats() { const d = this.load(); return {files: Object.keys(d.files).length, symbols: Object.values(d.files).reduce((a, f) => a + f.symbols.length, 0), builtAt: d.builtAt}; }

  /** Búsqueda BM25 + nombres de símbolos + ruta. Devuelve [{file, start, end, score, symbol}] */
  search(query, k = 8) {
    const d = this.load();
    const q = [...terms(query).keys()];
    if (!q.length) return [];
    const all = [];
    for (const [rel, f] of Object.entries(d.files)) for (const c of f.chunks) all.push({rel, c, f});
    const N = all.length || 1;
    const avg = all.reduce((a, x) => a + x.c.len, 0) / N || 1;
    const df = {};
    for (const t of q) df[t] = all.reduce((a, x) => a + (x.c.tf[t] ? 1 : 0), 0);
    const k1 = 1.2, b = 0.75;
    const res = [];
    for (const x of all) {
      let score = 0;
      for (const t of q) {
        const tf = x.c.tf[t]; if (!tf) continue;
        const idf = Math.log(1 + (N - df[t] + 0.5) / (df[t] + 0.5));
        score += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * x.c.len / avg));
      }
      if (!score) continue;
      let symbol = '';
      for (const s of x.f.symbols) {
        if (s.line < x.c.s || s.line > x.c.e) continue;
        const ls = s.name.toLowerCase();
        if (q.some(t => ls === t || ls.includes(t))) { score *= 1.6; symbol = s.name; break; }
      }
      if (q.some(t => x.rel.toLowerCase().includes(t))) score *= 1.3;
      res.push({file: x.rel, start: x.c.s, end: x.c.e, score, symbol});
    }
    res.sort((a, b2) => b2.score - a.score);
    // Un máximo de 2 fragmentos por archivo
    const per = {}, out = [];
    for (const r of res) { per[r.file] = (per[r.file] || 0) + 1; if (per[r.file] <= 2) out.push(r); if (out.length >= k) break; }
    return out;
  }

  /** Texto de un resultado (con números de línea). */
  snippet(r, maxLines = 40) {
    try {
      const lines = fs.readFileSync(path.join(this.root, r.file), 'utf8').split('\n').slice(r.start - 1, Math.min(r.end, r.start - 1 + maxLines));
      return lines.map((l, i) => (r.start + i) + '| ' + l.slice(0, 220)).join('\n');
    } catch { return ''; }
  }

  /** Fragmentos para el planificador dentro de un presupuesto de caracteres (mismo formato que antes). */
  snippetsFor(query, budget) {
    if (budget < 400) return {text: '', files: []};
    const hits = this.search(query, 6);
    const parts = [], files = [];
    let total = 0;
    for (const h of hits) {
      const piece = '### ' + h.file + (h.symbol ? ' (' + h.symbol + ')' : '') + '\n' + this.snippet(h, 36) + '\n…\n';
      if (total + piece.length > budget) { if (!parts.length) parts.push(piece.slice(0, budget)); break; }
      parts.push(piece); total += piece.length;
      if (!files.includes(h.file)) files.push(h.file);
    }
    return {text: parts.join('\n'), files};
  }
}

/** Reordena resultados por similitud con embeddings de Ollama (opcional). */
async function semanticRerank(results, query, {embed, readText}) {
  if (!results.length) return results;
  const texts = results.map(r => readText(r).slice(0, 2000));
  const vecs = await embed([query, ...texts]);
  if (!vecs || vecs.length !== texts.length + 1) return results;
  const cos = (a, b) => { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / (Math.sqrt(x * y) || 1); };
  const maxB = Math.max(...results.map(r => r.score)) || 1;
  return results.map((r, i) => ({...r, sem: cos(vecs[0], vecs[i + 1]), score: 0.45 * r.score / maxB + 0.55 * cos(vecs[0], vecs[i + 1])})).sort((a, b) => b.score - a.score);
}

module.exports = {ProjectIndex, semanticRerank, terms, symbolsOf};
