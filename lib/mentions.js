'use strict';
// Menciones con @ en el chat: @ruta/archivo, @selección, @errores, @archivo (el abierto).
// Indican exactamente qué contexto usar, así no se envía código de más.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const SPECIAL = {
  'seleccion': 'selection', 'selección': 'selection', 'selection': 'selection',
  'errores': 'errors', 'error': 'errors', 'errors': 'errors', 'problemas': 'errors',
  'archivo': 'active', 'actual': 'active'
};

function parse(text, root) {
  const out = [];
  const re = /(^|\s)@([^\s,;]+)/g;
  let m;
  while ((m = re.exec(text))) {
    const raw = m[2].replace(/[.)\]]+$/, '');
    const special = SPECIAL[raw.toLowerCase()];
    if (special) { out.push({raw, kind: special}); continue; }
    if (root) {
      const full = path.resolve(root, raw);
      if (isSecretFile(raw)) continue;
      if (inside(root, full) && fs.existsSync(full)) {
        const st = fs.statSync(full);
        const rel = path.relative(root, full).replace(/\\/g, '/');
        if (st.isFile()) { out.push({raw, kind: 'file', value: rel}); continue; }
        if (st.isDirectory() && rel) { out.push({raw, kind: 'folder', value: rel}); continue; }
      }
      const guess = fuzzyFile(root, raw);
      if (guess) out.push({raw, kind: 'file', value: guess});
    }
  }
  return out;
}

// Busca un archivo aunque no se escriba el nombre exacto: "@Despliegue" → docs/DESPLIEGUE-LINUX.md
// Seguridad: nada fuera del proyecto y nunca archivos de secretos (.env, llaves, certificados).
const SECRET_FILE = /(^|[\/\\])\.env($|\.(?!example$|sample$|template$))|\.(pem|key|p12|pfx|keystore|jks)$|(^|[\/\\])id_(rsa|dsa|ecdsa|ed25519)|(^|[\/\\])\.(npmrc|netrc|pypirc)$|credentials(\.json)?$/i;
function inside(root, full) {
  const r = path.resolve(root), f = path.resolve(full);
  if (f !== r && !f.startsWith(r.endsWith(path.sep) ? r : r + path.sep)) return false;
  try { const real = fs.realpathSync(f), realRoot = fs.realpathSync(r); return real === realRoot || real.startsWith(realRoot + path.sep); } catch { return true; }
}
const isSecretFile = p => SECRET_FILE.test(String(p || ''));

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.venv', 'venv', '__pycache__', 'vendor', '.cache']);
const key = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
function fuzzyFile(root, raw) {
  const k = key(raw.replace(/\.[a-z0-9]+$/i, ''));
  if (k.length < 3) return null;
  const hits = [];
  let n = 0;
  (function walk(dir, depth) {
    if (depth > 6 || n > 5000) return;
    let items = [];
    try { items = fs.readdirSync(dir, {withFileTypes: true}); } catch { return; }
    for (const it of items) {
      if (SKIP.has(it.name) || isSecretFile(it.name)) continue;
      const full = path.join(dir, it.name);
      if (it.isDirectory()) { walk(full, depth + 1); continue; }
      n++;
      const base = key(it.name.replace(/\.[a-z0-9]+$/i, ''));
      if (base === k) hits.push({full, score: 0});
      else if (base.startsWith(k)) hits.push({full, score: 1 + base.length - k.length});
      else if (base.includes(k)) hits.push({full, score: 50 + base.length});
    }
  })(root, 0);
  if (!hits.length) return null;
  hits.sort((a, b) => a.score - b.score || a.full.length - b.full.length);
  return path.relative(root, hits[0].full).replace(/\\/g, '/');
}

function numbered(lines, from) { return lines.map((l, i) => (from + i + 1) + '| ' + l.slice(0, 240)).join('\n'); }

function readLines(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n'); } catch { return null; }
}

/** Construye el bloque de contexto para las menciones, dentro de un presupuesto de caracteres. */
function resolve(mentions, root, budget) {
  const parts = [];
  const labels = [];
  const per = Math.max(800, Math.floor(budget / Math.max(1, mentions.length)));
  const ed = vscode.window.activeTextEditor;
  for (const m of mentions) {
    if (m.kind === 'file' || m.kind === 'active') {
      const full = m.kind === 'file' ? path.join(root, m.value) : ed && ed.document.uri.scheme === 'file' ? ed.document.uri.fsPath : null;
      if (!full || isSecretFile(full)) continue;
      if (m.kind === 'file' && !inside(root, full)) continue;
      const lines = readLines(full);
      if (!lines) continue;
      const rel = path.relative(root, full).replace(/\\/g, '/');
      let body = numbered(lines, 0);
      if (body.length > per) body = body.slice(0, per) + '\n… (archivo recortado: ' + lines.length + ' líneas en total)';
      parts.push('### @' + rel + '\n' + body);
      labels.push(rel);
    } else if (m.kind === 'folder') {
      if (!inside(root, path.join(root, m.value))) continue;
      const list = [];
      (function walk(dir, depth) {
        if (depth > 2 || list.length > 120) return;
        let items = [];
        try { items = fs.readdirSync(dir, {withFileTypes: true}); } catch { return; }
        items.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name));
        for (const it of items) {
          if (SKIP.has(it.name) || isSecretFile(it.name)) continue;
          list.push('  '.repeat(depth) + it.name + (it.isDirectory() ? '/' : ''));
          if (it.isDirectory()) walk(path.join(dir, it.name), depth + 1);
        }
      })(path.join(root, m.value), 0);
      parts.push('### Carpeta @' + m.value + '/ (contenido)\n' + list.join('\n').slice(0, per));
      labels.push(m.value + '/');
    } else if (m.kind === 'selection') {
      if (!ed || ed.selection.isEmpty) continue;
      const doc = ed.document, sel = ed.selection;
      const rel = path.relative(root, doc.uri.fsPath).replace(/\\/g, '/');
      const from = Math.max(0, sel.start.line - 5), to = Math.min(doc.lineCount - 1, sel.end.line + 5);
      const lines = [];
      for (let i = from; i <= to; i++) lines.push(doc.lineAt(i).text);
      parts.push('### Selección en ' + rel + ' (líneas ' + (sel.start.line + 1) + '–' + (sel.end.line + 1) + ', con 5 de margen)\n' + numbered(lines, from).slice(0, per));
      labels.push('selección');
    } else if (m.kind === 'errors') {
      const diags = [];
      for (const [uri, list] of vscode.languages.getDiagnostics()) {
        if (uri.scheme !== 'file' || !inside(root, uri.fsPath)) continue;
        for (const d of list) if (d.severity === vscode.DiagnosticSeverity.Error) diags.push({uri, d});
      }
      // Prioriza el archivo abierto
      const active = ed ? ed.document.uri.fsPath : '';
      diags.sort((a, b) => (b.uri.fsPath === active) - (a.uri.fsPath === active));
      const chosen = diags.slice(0, 6);
      if (!chosen.length) { parts.push('### Errores\nNo hay errores en el panel de Problemas.'); continue; }
      let block = '### Errores del panel de Problemas\n';
      for (const {uri, d} of chosen) {
        const rel = path.relative(root, uri.fsPath).replace(/\\/g, '/');
        const lines = readLines(uri.fsPath) || [];
        const a = Math.max(0, d.range.start.line - 4), b = Math.min(lines.length - 1, d.range.end.line + 4);
        block += '- ' + rel + ':' + (d.range.start.line + 1) + ' — ' + d.message.split('\n')[0] + (d.source ? ' (' + d.source + ')' : '') + '\n' + numbered(lines.slice(a, b + 1), a) + '\n';
        if (block.length > per) break;
      }
      parts.push(block.slice(0, per));
      labels.push(chosen.length + (chosen.length === 1 ? ' error' : ' errores'));
    }
  }
  return {text: parts.join('\n\n'), labels};
}

/** Lista de archivos del proyecto (en caché unos segundos para que el autocompletado sea rápido). */
let fileCache = {root: '', at: 0, files: []};
function projectFiles(root) {
  if (fileCache.root === root && Date.now() - fileCache.at < 15000) return fileCache.files;
  const files = [];
  (function walk(dir, depth) {
    if (depth > 10 || files.length > 8000) return;
    let items = [];
    try { items = fs.readdirSync(dir, {withFileTypes: true}); } catch { return; }
    for (const it of items) {
      if (SKIP.has(it.name) || isSecretFile(it.name) || it.name === '.DS_Store') continue;
      const full = path.join(dir, it.name);
      if (it.isDirectory()) walk(full, depth + 1);
      else if (it.isFile()) files.push(path.relative(root, full).replace(/\\/g, '/'));
    }
  })(root, 0);
  fileCache = {root, at: Date.now(), files};
  return files;
}

function listDir(root, rel) {
  if (!inside(root, path.join(root, rel))) return [];
  let items = [];
  try { items = fs.readdirSync(path.join(root, rel), {withFileTypes: true}); } catch { return []; }
  return items.filter(it => !SKIP.has(it.name) && !isSecretFile(it.name) && it.name !== '.DS_Store' && (it.isDirectory() || it.isFile()))
    .sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name))
    .map(it => {
      const r = (rel ? rel.replace(/\/$/, '') + '/' : '') + it.name;
      return it.isDirectory()
        ? {value: r + '/', label: it.name + '/', detail: 'carpeta', folder: true}
        : {value: r, label: it.name, detail: rel ? rel.replace(/\/$/, '') : ''};
    });
}

/**
 * Sugerencias para el autocompletado del chat:
 *  "@"              → especiales + contenido de la raíz (carpetas primero)
 *  "@client/src/"   → contenido de esa carpeta
 *  "@client/src/Pa" → archivos de esa carpeta que empiezan así
 *  "@pagos"         → búsqueda en todo el proyecto (nombre, ruta y letras salteadas)
 */
async function suggest(query, root) {
  const q = String(query || '');
  const items = [];
  const specials = [
    {value: 'selección', label: '@selección', detail: 'Código seleccionado en el editor'},
    {value: 'errores', label: '@errores', detail: 'Errores del panel de Problemas'},
    {value: 'archivo', label: '@archivo', detail: 'Archivo abierto'}
  ];
  const nq = key(q);
  if (!q.includes('/')) for (const s of specials) if (!q || key(s.value).startsWith(nq)) items.push(s);
  if (!root) return items;
  if (!q) return items.concat(listDir(root, '')).slice(0, 60);
  const slash = q.lastIndexOf('/');
  if (slash >= 0) {
    const dir = q.slice(0, slash), rest = key(q.slice(slash + 1));
    if (fs.existsSync(path.join(root, dir))) {
      return listDir(root, dir).filter(it => !rest || key(it.label).startsWith(rest) || key(it.label).includes(rest)).slice(0, 60);
    }
  }
  const lq = q.toLowerCase();
  const scored = [];
  for (const f of projectFiles(root)) {
    const base = f.slice(f.lastIndexOf('/') + 1).toLowerCase(), lf = f.toLowerCase();
    let sc = -1;
    if (base === lq) sc = 0;
    else if (base.startsWith(lq)) sc = 1;
    else if (base.includes(lq)) sc = 2;
    else if (lf.includes(lq)) sc = 3;
    else { let i = 0; for (const ch of lf) if (ch === lq[i]) i++; if (i === lq.length) sc = 4; }
    if (sc >= 0) scored.push({f, sc});
  }
  scored.sort((a, b) => a.sc - b.sc || a.f.length - b.f.length);
  // Carpetas que coinciden por nombre
  const dirs = new Set();
  for (const {f} of scored.slice(0, 400)) { const parts = f.split('/'); for (let k = 1; k < parts.length; k++) { const d = parts.slice(0, k).join('/'); if (key(parts[k - 1]).includes(nq)) dirs.add(d); } }
  for (const d of [...dirs].slice(0, 4)) items.push({value: d + '/', label: d.slice(d.lastIndexOf('/') + 1) + '/', detail: d.includes('/') ? d.slice(0, d.lastIndexOf('/')) : 'carpeta', folder: true});
  for (const {f} of scored.slice(0, 40)) items.push({value: f, label: f.slice(f.lastIndexOf('/') + 1), detail: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : ''});
  return items.slice(0, 50);
}

module.exports = {parse, resolve, suggest, projectFiles, inside, isSecretFile};
