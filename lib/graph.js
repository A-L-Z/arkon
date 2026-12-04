'use strict';
// Mapa del proyecto: qué archivo usa a cuál, qué funciones define cada uno y cuáles usa de otros.
// Se calcula en tu computadora leyendo el código (sin IA ni tokens) y se actualiza solo con lo que cambió.
// Las IAs reciben un resumen y la parte del mapa que toca la tarea, en vez de explorar todo otra vez.
const fs = require('fs');
const path = require('path');
const {walkFiles} = require('./context');
const {symbolsOf} = require('./search');

const VERSION = 1, MAX_FILES = 6000;
const CODE = /\.(m?[jt]sx?|cjs|cts|mts|vue|svelte|astro|py|go|rs|java|kt|php|rb|cs|c|cc|cpp|h|hpp|swift|dart|css|scss|sass|less|html?)$/i;
const JS_EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte', '.json', '/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs'];

const rel = (root, full) => path.relative(root, full).split(path.sep).join('/');

/** Rutas importadas por un archivo, tal como aparecen en el código. */
function importSpecs(text, file) {
  const out = [];
  const add = s => { if (s && s.length < 300) out.push(s); };
  if (/\.(m?[jt]sx?|cjs|cts|mts|vue|svelte|astro)$/i.test(file)) {
    for (const m of text.matchAll(/(?:import|export)\s+(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]/g)) add(m[1]);
    for (const m of text.matchAll(/(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) add(m[1]);
  } else if (/\.py$/i.test(file)) {
    for (const m of text.matchAll(/^\s*from\s+([.\w]+)\s+import\s+([\w*, ()]+)/gm)) { add('py:' + m[1]); for (const n of m[2].replace(/[()]/g, '').split(',')) if (n.trim() && n.trim() !== '*') add('py:' + m[1] + (m[1].endsWith('.') ? '' : '.') + n.trim().split(/\s+as\s+/)[0]); }
    for (const m of text.matchAll(/^\s*import\s+([\w.]+(?:\s*,\s*[\w.]+)*)/gm)) for (const n of m[1].split(',')) add('py:' + n.trim());
  } else if (/\.(css|scss|sass|less)$/i.test(file)) {
    for (const m of text.matchAll(/@(?:import|use|forward)\s+(?:url\()?['"]([^'"]+)['"]/g)) add(m[1]);
  } else if (/\.html?$/i.test(file)) {
    for (const m of text.matchAll(/<(?:script|img)[^>]+src=["']([^"']+)["']/gi)) add(m[1]);
    for (const m of text.matchAll(/<link[^>]+href=["']([^"']+)["']/gi)) add(m[1]);
  } else if (/\.go$/i.test(file)) {
    for (const m of text.matchAll(/^\s*(?:import\s+)?(?:\w+\s+)?"([\w./-]+)"/gm)) add('go:' + m[1]);
  } else if (/\.rs$/i.test(file)) {
    for (const m of text.matchAll(/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm)) add('rsmod:' + m[1]);
  } else if (/\.(c|cc|cpp|h|hpp)$/i.test(file)) {
    for (const m of text.matchAll(/^\s*#include\s+"([^"]+)"/gm)) add(m[1]);
  } else if (/\.php$/i.test(file)) {
    for (const m of text.matchAll(/(?:require|include)(?:_once)?\s*\(?\s*['"]([^'"]+)['"]/g)) add(m[1]);
  }
  return out;
}

/** Convierte una ruta importada en un archivo del proyecto, o en un paquete externo. */
function resolveSpec(spec, fromRel, files) {
  const dir = path.posix.dirname(fromRel);
  if (spec.startsWith('py:')) {
    let mod = spec.slice(3);
    let base = '';
    const dots = /^\.+/.exec(mod);
    if (dots) { base = dir; for (let i = 1; i < dots[0].length; i++) base = path.posix.dirname(base); mod = mod.slice(dots[0].length); }
    const p = path.posix.join(base, mod.replace(/\./g, '/'));
    for (const c of [p + '.py', p + '/__init__.py']) { const n = c.replace(/^\.\//, ''); if (files.has(n)) return {file: n}; }
    if (!dots) {
      // también desde src/ (estructura habitual)
      for (const c of ['src/' + p + '.py', 'src/' + p + '/__init__.py']) if (files.has(c)) return {file: c};
      // «from modulo import nombre»: si el módulo es del proyecto, el nombre no es un paquete externo
      const parent = mod.split('.').slice(0, -1).join('/');
      if (parent && [parent + '.py', parent + '/__init__.py', 'src/' + parent + '.py'].some(c => files.has(c))) return null;
      return {pkg: mod.split('.')[0]};
    }
    return null;
  }
  if (spec.startsWith('go:')) { const s = spec.slice(3); for (const f of files.keys()) if (f.endsWith('.go') && path.posix.dirname(f) !== '.' && s.endsWith('/' + path.posix.dirname(f))) return {file: f, dirOnly: true}; return {pkg: s}; }
  if (spec.startsWith('rsmod:')) { const n = spec.slice(6); for (const c of [path.posix.join(dir, n + '.rs'), path.posix.join(dir, n, 'mod.rs')]) if (files.has(c)) return {file: c}; return null; }
  if (/^(https?:)?\/\//.test(spec) || spec.startsWith('data:')) return null;
  if (spec.startsWith('.') || spec.startsWith('/')) {
    const clean = spec.split(/[?#]/)[0];
    const base = clean.startsWith('/') ? clean.slice(1) : path.posix.normalize(path.posix.join(dir, clean));
    for (const ext of JS_EXT.concat(['.css', '.scss', '.h', '.hpp'])) if (files.has(base + ext)) return {file: base + ext};
    return null;
  }
  // Alias habituales: @/x o ~/x → src/x
  if (/^[@~]\//.test(spec)) { const b = 'src/' + spec.slice(2); for (const ext of JS_EXT) if (files.has(b + ext)) return {file: b + ext}; }
  return {pkg: spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]};
}

class ProjectGraph {
  constructor(root, file) { this.root = root; this.file = file; this.data = null; }

  load() {
    if (this.data) return this.data;
    try { const d = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (d.v === VERSION && d.root === this.root) this.data = d; } catch {}
    if (!this.data) this.data = {v: VERSION, root: this.root, files: {}, history: [], builtAt: 0};
    return this.data;
  }
  save() {
    try { fs.mkdirSync(path.dirname(this.file), {recursive: true}); fs.writeFileSync(this.file, JSON.stringify(this.data), {mode: 0o600}); } catch {}
  }

  /** Actualiza solo los archivos que cambiaron (y vuelve a enlazar los que dependen de ellos). */
  update() {
    const d = this.load();
    const all = new Map();
    for (const full of walkFiles(this.root, MAX_FILES)) { const r = rel(this.root, full); if (CODE.test(r)) all.set(r, full); }
    let changed = 0;
    const dirty = new Set();
    for (const [r, full] of all) {
      let st; try { st = fs.statSync(full); } catch { continue; }
      const prev = d.files[r];
      if (prev && prev.m === st.mtimeMs && prev.z === st.size) continue;
      let text = '';
      try { if (st.size <= 500000) text = fs.readFileSync(full, 'utf8'); } catch {}
      if (text.includes('\u0000')) text = '';
      const lines = text.split('\n');
      d.files[r] = {m: st.mtimeMs, z: st.size, lines: lines.length, specs: importSpecs(text, r), symbols: symbolsOf(lines).map(s => ({n: s.name, l: s.line}))};
      dirty.add(r); changed++;
    }
    for (const r of Object.keys(d.files)) if (!all.has(r)) { delete d.files[r]; changed++; }
    if (changed || !d.builtAt) {
      // Enlazar importaciones (todas: es barato) y calcular qué funciones de otros archivos usa cada uno
      const names = new Map(Object.keys(d.files).map(f => [f, true]));
      for (const [r, f] of Object.entries(d.files)) {
        const imps = new Set(), pkgs = new Set();
        for (const s of f.specs) { const res = resolveSpec(s, r, names); if (!res) continue; if (res.file && res.file !== r) imps.add(res.file); else if (res.pkg) pkgs.add(res.pkg); }
        const prevImps = (f.imports || []).join('\n');
        f.imports = [...imps].sort(); f.pkgs = [...pkgs].sort().slice(0, 40);
        if (dirty.has(r) || prevImps !== f.imports.join('\n') || f.imports.some(i => dirty.has(i))) {
          let text = '';
          try { text = fs.readFileSync(all.get(r), 'utf8'); } catch {}
          const used = [];
          for (const i of f.imports) for (const s of (d.files[i] && d.files[i].symbols) || []) {
            if (s.n.length > 2 && new RegExp('\\b' + s.n.replace(/[$]/g, '\\$') + '\\b').test(text)) used.push(i + '#' + s.n);
          }
          f.uses = used.slice(0, 200);
        }
      }
      d.builtAt = Date.now();
      this.save();
    }
    return {files: Object.keys(d.files).length, changed};
  }

  /** Quién importa a cada archivo. */
  reverse() {
    const d = this.load(), rev = {};
    for (const [r, f] of Object.entries(d.files)) for (const i of f.imports || []) (rev[i] = rev[i] || []).push(r);
    return rev;
  }

  /** Registra qué archivos cambió una tarea (historial del mapa). */
  recordChange(task, files, base) {
    const d = this.load();
    d.history.push({at: Date.now(), task: String(task || '').slice(0, 160), files: (files || []).slice(0, 60), base: base || ''});
    d.history = d.history.slice(-200);
    this.save();
  }

  /** Datos para el panel visual. */
  view() {
    const d = this.load(), rev = this.reverse();
    const recent = {};
    const now = Date.now();
    for (const h of d.history) for (const f of h.files) recent[f] = Math.max(recent[f] || 0, h.at);
    const nodes = Object.entries(d.files).map(([r, f]) => ({id: r, dir: r.includes('/') ? r.split('/')[0] : '.', lines: f.lines, symbols: f.symbols.map(s => s.n).slice(0, 60), symLines: f.symbols.slice(0, 60),
      imports: f.imports || [], importedBy: rev[r] || [], pkgs: f.pkgs || [], uses: (f.uses || []).slice(0, 60), changedAt: recent[r] || 0}));
    const edges = [];
    for (const n of nodes) for (const i of n.imports) edges.push([n.id, i]);
    return {nodes, edges, history: d.history.slice(-40).reverse(), builtAt: d.builtAt, now};
  }

  /** Resumen para las IAs: estructura, archivos centrales, puntos de entrada y lo que cambió hace poco. */
  overview(maxChars = 1800) {
    const d = this.load(), rev = this.reverse();
    const files = Object.entries(d.files);
    if (!files.length) return '';
    const dirs = {};
    for (const [r] of files) { const k = r.includes('/') ? r.split('/').slice(0, r.split('/').length > 2 ? 2 : 1).join('/') : '(raíz)'; dirs[k] = (dirs[k] || 0) + 1; }
    const hubs = files.map(([r, f]) => [r, (rev[r] || []).length, (f.imports || []).length]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const entries = files.filter(([r, f]) => !(rev[r] || []).length && (f.imports || []).length > 1).map(([r]) => r).slice(0, 6);
    const pkgs = {};
    for (const [, f] of files) for (const p of f.pkgs || []) pkgs[p] = (pkgs[p] || 0) + 1;
    const topPkgs = Object.entries(pkgs).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
    const lines = [];
    lines.push('Carpetas: ' + Object.entries(dirs).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => k + ' (' + n + ')').join(', '));
    if (entries.length) lines.push('Puntos de entrada probables: ' + entries.join(', '));
    if (hubs.length) lines.push('Archivos centrales (los usan muchos; cambiarlos afecta a varios): ' + hubs.map(h => h[0] + ' ← ' + h[1]).join(', '));
    if (topPkgs.length) lines.push('Paquetes externos: ' + topPkgs.join(', '));
    const last = d.history.slice(-4).reverse();
    if (last.length) lines.push('Cambios recientes: ' + last.map(h => '«' + h.task.slice(0, 60) + '» → ' + h.files.slice(0, 5).join(', ')).join(' | '));
    return lines.join('\n').slice(0, maxChars);
  }

  /** La parte del mapa que toca la tarea: archivos dados + sus vecinos directos. */
  neighborhood(seedFiles, maxChars = 2200) {
    const d = this.load(), rev = this.reverse();
    const out = [];
    let total = 0;
    for (const r of [...new Set(seedFiles)].filter(f => d.files[f]).slice(0, 10)) {
      const f = d.files[r];
      const parts = [r];
      if (f.symbols.length) parts.push('  define: ' + f.symbols.slice(0, 12).map(s => s.n + ':' + s.l).join(', '));
      if ((f.imports || []).length) parts.push('  usa: ' + f.imports.slice(0, 10).join(', '));
      if ((rev[r] || []).length) parts.push('  lo usan: ' + rev[r].slice(0, 10).join(', ') + (rev[r].length > 10 ? ' (+' + (rev[r].length - 10) + ')' : ''));
      const calls = (f.uses || []).slice(0, 10);
      if (calls.length) parts.push('  llama a: ' + calls.join(', '));
      const piece = parts.join('\n');
      if (total + piece.length > maxChars) break;
      out.push(piece); total += piece.length;
    }
    return out.join('\n');
  }

  /** Archivos afectados si se cambia `file` (quién lo usa, hasta 2 niveles). */
  impact(file) {
    const rev = this.reverse();
    const one = rev[file] || [];
    const two = [...new Set(one.flatMap(f => rev[f] || []))].filter(f => f !== file && !one.includes(f));
    return {direct: one, indirect: two};
  }
}

module.exports = {ProjectGraph, importSpecs, resolveSpec};
