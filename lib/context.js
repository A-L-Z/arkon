'use strict';
// Contexto local: resumen del proyecto, fragmentos relevantes y memoria.
// Todo se calcula en la máquina, sin gastar tokens, para que Claude reciba
// solo lo necesario y no tenga que leer archivos por su cuenta.
const fs = require('fs');
const path = require('path');

const IGNORED = new Set(['.git', 'node_modules', 'dist', 'build', 'out', 'coverage', 'backups', 'uploads', '.next', '.nuxt',
  '.venv', 'venv', 'env', 'vendor', '__pycache__', 'secrets', 'credentials', 'private', '.DS_Store', '.cache', '.turbo',
  '.parcel-cache', '.svelte-kit', 'target', '.idea', '.vscode-test', '.arkon', 'tmp', 'logs']);
const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.json', '.md', '.css', '.scss',
  '.sass', '.less', '.html', '.htm', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.php', '.cs', '.c', '.h', '.cpp', '.hpp',
  '.swift', '.sql', '.prisma', '.graphql', '.gql', '.yml', '.yaml', '.toml', '.ini', '.sh', '.txt', '.xml', '.astro', '.dart']);
const SECRET = /^(\.env.*|.*\.(pem|key|p12|pfx|crt|sqlite|sqlite3|db|lock)|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i;
const STOP = new Set(('para como que con los las una unos unas del este esta estos estas quiero agrega agregar haz hacer crea crear ' +
  'pon poner cambia cambiar modifica modificar arregla arreglar necesito puedes favor todo toda todos todas cuando donde porque ' +
  'pero tambien también sobre entre desde hasta solo sola mas más muy bien mejor nueva nuevo nuevas nuevos usar usando ' +
  'the and for with that this from into make add create update fix change want need please should would could have will ' +
  'function file archivo archivos codigo código parte forma manera cosa algo sea ser hay tiene tener').split(/\s+/));

function ignoreName(name) { return IGNORED.has(name) || name.startsWith('.env'); }

function readSafe(file, limit) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > 400000) return '';
    return fs.readFileSync(file, 'utf8').slice(0, limit || 1500);
  } catch { return ''; }
}

function walkFiles(root, maxFiles) {
  const out = [];
  const stack = [{dir: root, depth: 0}];
  while (stack.length && out.length < maxFiles) {
    const {dir, depth} = stack.pop();
    let items;
    try { items = fs.readdirSync(dir, {withFileTypes: true}); } catch { continue; }
    for (const it of items) {
      if (ignoreName(it.name)) continue;
      const full = path.join(dir, it.name);
      if (it.isDirectory()) { if (depth < 8 && !it.isSymbolicLink()) stack.push({dir: full, depth: depth + 1}); continue; }
      if (!it.isFile() || SECRET.test(it.name)) continue;
      if (!TEXT_EXT.has(path.extname(it.name).toLowerCase())) continue;
      out.push(full);
      if (out.length >= maxFiles) break;
    }
  }
  return out;
}

function tree(root) {
  const out = []; let count = 0;
  (function walk(dir, depth) {
    if (depth > 2 || count >= 110) return;
    let items = [];
    try { items = fs.readdirSync(dir, {withFileTypes: true}); } catch { return; }
    items.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
    for (const it of items) {
      if (count >= 110) { out.push('  '.repeat(depth) + '…'); break; }
      if (ignoreName(it.name) || (it.name.startsWith('.') && it.name !== '.github')) continue;
      count++;
      out.push('  '.repeat(depth) + it.name + (it.isDirectory() ? '/' : ''));
      if (it.isDirectory() && !it.isSymbolicLink()) walk(path.join(dir, it.name), depth + 1);
    }
  })(root, 0);
  return out.join('\n');
}

function compactPackage(file) {
  try {
    const p = JSON.parse(fs.readFileSync(file, 'utf8'));
    const lines = [];
    if (p.name) lines.push('name: ' + p.name + (p.type ? ' (type ' + p.type + ')' : ''));
    if (p.scripts) lines.push('scripts: ' + Object.entries(p.scripts).map(([k, v]) => k + '=' + String(v).slice(0, 60)).join(' | '));
    if (p.dependencies) lines.push('deps: ' + Object.keys(p.dependencies).join(', '));
    if (p.devDependencies) lines.push('devDeps: ' + Object.keys(p.devDependencies).join(', '));
    if (p.engines) lines.push('engines: ' + JSON.stringify(p.engines));
    return lines.join('\n');
  } catch { return ''; }
}

/** Resumen estable del proyecto (se guarda y se reutiliza). */
function projectSummary(root) {
  const parts = ['Proyecto: ' + path.basename(root), '## Estructura', tree(root)];
  const pkgs = [];
  for (const rel of ['package.json', 'client/package.json', 'server/package.json', 'frontend/package.json', 'backend/package.json', 'web/package.json', 'api/package.json']) {
    const f = path.join(root, rel);
    if (fs.existsSync(f)) { const c = compactPackage(f); if (c) pkgs.push('### ' + rel + '\n' + c); }
  }
  for (const rel of ['pyproject.toml', 'requirements.txt', 'Cargo.toml', 'go.mod', 'composer.json', 'Gemfile']) {
    const f = path.join(root, rel);
    if (fs.existsSync(f)) pkgs.push('### ' + rel + '\n' + readSafe(f, 600));
  }
  if (pkgs.length) parts.push('## Manifiestos', pkgs.join('\n'));
  for (const rel of ['AGENTS.md', 'CLAUDE.md', 'README.md']) {
    const f = path.join(root, rel);
    if (fs.existsSync(f)) { parts.push('## ' + rel + ' (extracto)', readSafe(f, 700).replace(/\n{3,}/g, '\n\n')); break; }
  }
  return parts.join('\n');
}

function tokenize(text) {
  const norm = String(text).normalize('NFD').replace(/[̀-ͯ]/g, '');
  const raw = norm.match(/[A-Za-z_][A-Za-z0-9_.\/-]{2,}/g) || [];
  const out = new Set();
  for (const w of raw) {
    const lw = w.toLowerCase().replace(/[.\/-]+$/, '');
    if (lw.length < 3 || STOP.has(lw)) continue;
    out.add(lw);
    // camelCase y snake_case → partes
    w.split(/(?=[A-Z])|[_.\/-]/).map(x => x.toLowerCase()).filter(x => x.length >= 4 && !STOP.has(x)).forEach(x => out.add(x));
  }
  return [...out].slice(0, 24);
}

/**
 * Busca localmente los archivos más relacionados con la solicitud y devuelve
 * fragmentos alrededor de las coincidencias, dentro de un presupuesto de caracteres.
 */
function relevantSnippets(root, query, budget) {
  const terms = tokenize(query);
  if (!terms.length || budget < 400) return {text: '', files: []};
  const files = walkFiles(root, 3000);
  const scored = [];
  let bytes = 0;
  for (const f of files) {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    const lrel = rel.toLowerCase();
    let score = 0;
    for (const t of terms) if (lrel.includes(t)) score += 8;
    let content = '';
    if (bytes < 25e6) {
      content = readSafe(f, 120000);
      bytes += content.length;
      const lc = content.toLowerCase();
      for (const t of terms) {
        let idx = 0, n = 0;
        while (n < 15 && (idx = lc.indexOf(t, idx)) !== -1) { n++; idx += t.length; }
        if (n) score += 1 + Math.log2(1 + n);
      }
    }
    if (score > 0) scored.push({rel, score, content});
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 5);
  const per = Math.floor(budget / Math.max(1, Math.min(top.length, 4)));
  const parts = [], used = [];
  let total = 0;
  for (const s of top) {
    if (total >= budget) break;
    const lines = s.content.split('\n');
    const hits = [];
    lines.forEach((l, i) => { const ll = l.toLowerCase(); if (terms.some(t => ll.includes(t))) hits.push(i); });
    const ranges = [];
    for (const h of hits.slice(0, 30)) {
      const a = Math.max(0, h - 8), b = Math.min(lines.length - 1, h + 12);
      if (ranges.length && a <= ranges[ranges.length - 1][1] + 2) ranges[ranges.length - 1][1] = b; else ranges.push([a, b]);
    }
    if (!ranges.length) ranges.push([0, Math.min(lines.length - 1, 30)]);
    let chunk = '### ' + s.rel + '\n';
    for (const [a, b] of ranges) {
      const piece = lines.slice(a, b + 1).map((l, i) => (a + i + 1) + '| ' + l.slice(0, 220)).join('\n');
      if (chunk.length + piece.length > per) { chunk += lines.length > 1 ? '…\n' : ''; break; }
      chunk += piece + '\n…\n';
    }
    chunk = chunk.slice(0, Math.min(per, budget - total));
    parts.push(chunk);
    used.push(s.rel);
    total += chunk.length;
  }
  return {text: parts.join('\n'), files: used};
}

// ---------- memoria del proyecto ----------
const MEMORY_TEMPLATE = '# Memoria del proyecto\n\n## Notas\n<!-- Escribe aquí reglas o datos que Claude y Codex deben saber siempre (stack, convenciones, comandos). -->\n\n## Historial\n';

function readMemory(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return ''; }
}
function ensureMemory(file) {
  if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, MEMORY_TEMPLATE); }
  return file;
}
function appendMemory(file, entry) {
  ensureMemory(file);
  let text = readMemory(file);
  const idx = text.indexOf('## Historial');
  const head = idx >= 0 ? text.slice(0, idx + '## Historial'.length) : text.trimEnd() + '\n\n## Historial';
  const entries = (idx >= 0 ? text.slice(idx + '## Historial'.length) : '').split('\n').filter(l => l.startsWith('- '));
  entries.push('- ' + entry.replace(/\s+/g, ' ').slice(0, 260));
  fs.writeFileSync(file, head + '\n' + entries.slice(-25).join('\n') + '\n');
}
/** Versión compacta para el prompt: notas sin comentarios + últimas entradas. */
function memoryForPrompt(file, limit) {
  const text = readMemory(file).replace(/<!--[\s\S]*?-->/g, '');
  if (!text.trim()) return '';
  const idx = text.indexOf('## Historial');
  const notes = (idx >= 0 ? text.slice(0, idx) : text).replace('# Memoria del proyecto', '').replace('## Notas', '').trim();
  const hist = idx >= 0 ? text.slice(idx).split('\n').filter(l => l.startsWith('- ')).slice(-8) : [];
  let out = '';
  if (notes) out += 'Notas:\n' + notes + '\n';
  if (hist.length) out += 'Cambios recientes:\n' + hist.join('\n');
  return out.slice(0, limit || 1500);
}

module.exports = {walkFiles, STOP, projectSummary, relevantSnippets, tokenize, readMemory, ensureMemory, appendMemory, memoryForPrompt, MEMORY_TEMPLATE};
