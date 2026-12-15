'use strict';
// Agente de Arkon para IAs locales pequeñas (1.5B–14B).
// Un modelo pequeño se pierde con instrucciones largas y herramientas complejas, así que Arkon hace
// el trabajo pesado y al modelo solo le pide cosas cortas y concretas:
//   1. Arkon elige los archivos que importan (índice + mapa del proyecto).
//   2. El modelo divide la tarea en pocos pasos, con su respuesta obligada a un esquema JSON.
//   3. Cada paso toca un solo archivo; el modelo responde con bloques BUSCAR/REEMPLAZAR cortos.
//   4. Arkon aplica los bloques (tolerando sangría distinta), revisa la sintaxis y, si algo falla,
//      se lo devuelve al modelo con el error exacto para que lo corrija.
// El modelo nunca ejecuta comandos ni escribe fuera del proyecto, ni toca archivos con secretos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const {execFile} = require('child_process');
// Misma regla que lib/mentions.js (copiada para que este módulo no dependa del editor)
const SECRET_FILE = /(^|[\/\\])\.env($|\.(?!example$|sample$|template$))|\.(pem|key|p12|pfx|keystore|jks)$|(^|[\/\\])id_(rsa|dsa|ecdsa|ed25519)|(^|[\/\\])\.(npmrc|netrc|pypirc)$|credentials(\.json)?$/i;
const isSecretFile = p => SECRET_FILE.test(String(p || ''));

const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.venv|venv|__pycache__|vendor|target)(\/|$)/;
const MAX_FILE = 200 * 1024;
// Archivos que pueden ejecutar algo al abrir el proyecto o al hacer commit: la IA local no los toca.
const PROTECTED = /(^|\/)(\.vscode|\.husky|\.github\/workflows|\.devcontainer)(\/|$)|(^|\/)\.envrc$|(^|\/)\.gitattributes$/;

// ---------- rutas seguras ----------
/** Ruta relativa válida dentro del proyecto, o '' si no se permite. */
function safeRel(root, rel) {
  rel = String(rel || '').trim().replace(/^[`'"]+|[`'"]+$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!rel || rel.length > 240 || path.isAbsolute(rel) || /^[a-z]:/i.test(rel)) return '';
  const full = path.resolve(root, rel);
  const r = path.relative(root, full).replace(/\\/g, '/');
  if (!r || r.startsWith('..') || path.isAbsolute(r)) return '';
  if (SKIP_DIR.test(r) || isSecretFile(r) || PROTECTED.test(r)) return '';
  // Un enlace simbólico no puede llevar fuera del proyecto
  try {
    const real = fs.realpathSync(fs.existsSync(full) ? full : path.dirname(full));
    const realRoot = fs.realpathSync(root);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return '';
  } catch {}
  return r;
}

// ---------- bloques BUSCAR / REEMPLAZAR ----------
const BLOCK_RE = /<{5,9}\s*(?:BUSCAR|SEARCH)[^\n]*\n([\s\S]*?)\n?={5,9}[^\n]*\n([\s\S]*?)\n?>{5,9}\s*(?:REEMPLAZAR|REPLACE)[^\n]*/g;

/** Extrae los bloques de la respuesta del modelo: [{search, replace}] */
function parseBlocks(text) {
  const out = [];
  let m;
  const t = String(text || '').replace(/\r\n/g, '\n');
  BLOCK_RE.lastIndex = 0;
  while ((m = BLOCK_RE.exec(t))) out.push({search: stripFence(m[1]), replace: stripFence(m[2])});
  return out;
}
const stripFence = s => String(s).replace(/^```[\w-]*\n/, '').replace(/\n```\s*$/, '');

const indentOf = l => (/^[ \t]*/.exec(l) || [''])[0];

/**
 * Aplica los bloques al contenido. Primero coincidencia exacta; si no, línea por línea ignorando la sangría
 * y los espacios al final (los modelos pequeños suelen equivocarse ahí) y se ajusta la sangría del reemplazo.
 * Devuelve {content, applied, failed:[{search}]}
 */
function applyBlocks(content, blocks) {
  let text = String(content);
  const failed = [];
  let applied = 0;
  for (const b of blocks) {
    const search = b.search, replace = b.replace;
    if (!search.trim()) {
      // BUSCAR vacío: agregar al final del archivo
      text = text.replace(/\s*$/, '') + '\n' + replace.replace(/\s*$/, '') + '\n';
      applied++; continue;
    }
    const i = text.indexOf(search);
    if (i >= 0) {
      // Si el modelo copió la línea sin su sangría, las líneas nuevas del reemplazo la heredan
      const lineStart = text.lastIndexOf('\n', i - 1) + 1;
      const lead = text.slice(lineStart, i);
      let rep = replace;
      if (lead && !lead.trim() && !indentOf(search)) rep = replace.split('\n').map((l, k) => k && l.trim() && !l.startsWith(lead) ? lead + l : l).join('\n');
      text = text.slice(0, i) + rep + text.slice(i + search.length); applied++; continue;
    }
    const lines = text.split('\n');
    const sl = search.split('\n');
    while (sl.length && !sl[sl.length - 1].trim()) sl.pop();
    while (sl.length && !sl[0].trim()) sl.shift();
    const norm = l => l.trim().replace(/\s+/g, ' ');
    const target = sl.map(norm);
    let at = -1;
    for (let s = 0; s + target.length <= lines.length && at < 0; s++) {
      let k = 0;
      while (k < target.length && norm(lines[s + k]) === target[k]) k++;
      if (k === target.length) at = s;
    }
    if (at < 0) { failed.push({search}); continue; }
    // Ajuste de sangría: la diferencia entre lo que escribió el modelo y lo que hay en el archivo
    const have = indentOf(lines[at]), wrote = indentOf(sl[0]);
    const rl = replace.split('\n').map(l => {
      if (!l.trim()) return l;
      if (wrote && l.startsWith(wrote)) return have + l.slice(wrote.length);
      if (!wrote) return have + l;
      return l;
    });
    lines.splice(at, target.length, ...rl);
    text = lines.join('\n');
    applied++;
  }
  return {content: text, applied, failed};
}

/** Contenido completo de un archivo nuevo: el bloque de código más largo, o el texto tal cual. */
function extractFile(text) {
  const t = String(text || '').replace(/\r\n/g, '\n');
  const fences = [...t.matchAll(/```[\w.+-]*\n([\s\S]*?)```/g)].map(m => m[1]);
  if (fences.length) return fences.sort((a, b) => b.length - a.length)[0].replace(/\s*$/, '') + '\n';
  return t.trim() ? t.trim() + '\n' : '';
}

// ---------- revisión de sintaxis (sin ejecutar el código) ----------
function execQuiet(cmd, args, timeout = 15000) {
  return new Promise(resolve => {
    try {
      execFile(cmd, args, {timeout, windowsHide: true, maxBuffer: 1 << 20}, (err, out, errOut) => {
        if (err && err.code === 'ENOENT') return resolve({missing: true});
        resolve({ok: !err, output: String(errOut || out || (err && err.message) || '')});
      });
    } catch { resolve({missing: true}); }
  });
}

/** null si está bien (o no se puede revisar); texto del error si la sintaxis está rota. */
async function syntaxError(rel, content) {
  const ext = path.extname(rel).toLowerCase();
  if (ext === '.json') {
    try { JSON.parse(content); return null; } catch (e) { return 'JSON no válido: ' + e.message; }
  }
  if (['.js', '.cjs', '.mjs'].includes(ext)) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-sx-'));
    try {
      const check = async e => {
        const f = path.join(tmpDir, 'archivo' + e);
        fs.writeFileSync(f, content);
        return execQuiet(process.execPath, ['--check', f]);
      };
      let r = await check(ext);
      // Módulos ES dentro de un .js
      if (!r.ok && ext === '.js' && /Cannot use import statement|Unexpected token 'export'|import\.meta/.test(r.output)) r = await check('.mjs');
      if (r.missing || r.ok) return null;
      return r.output.split('\n').filter(l => l.trim() && !/^\s+at |^Node\.js v/.test(l)).slice(0, 6).join('\n').replace(new RegExp(tmpDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\\\/]archivo\\.m?[cj]s', 'g'), rel);
    } finally { try { fs.rmSync(tmpDir, {recursive: true, force: true}); } catch {} }
  }
  if (ext === '.py') {
    const tmp = path.join(os.tmpdir(), 'arkon-sx-' + crypto.randomBytes(5).toString('hex') + '.py');
    fs.writeFileSync(tmp, content);
    try {
      const code = 'import ast,sys\nsrc=open(sys.argv[1],encoding="utf-8").read()\ntry:\n ast.parse(src)\nexcept SyntaxError as e:\n print("linea",e.lineno,":",e.msg);sys.exit(1)';
      for (const py of process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']) {
        const r = await execQuiet(py, ['-c', code, tmp]);
        if (r.missing) continue;
        return r.ok ? null : r.output.trim().slice(0, 400);
      }
      return null;
    } finally { try { fs.unlinkSync(tmp); } catch {} }
  }
  if (ext === '.css' || ext === '.scss') {
    const clean = content.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(["'])(?:\\.|(?!\1).)*\1/g, '');
    const open = (clean.match(/{/g) || []).length, close = (clean.match(/}/g) || []).length;
    return open === close ? null : 'Llaves desbalanceadas: ' + open + ' "{" y ' + close + ' "}".';
  }
  return null;
}

// ---------- contexto para el modelo ----------
/** Fragmentos del archivo alrededor de lo que menciona la tarea, dentro de un presupuesto. */
function excerpt(content, query, budget) {
  if (content.length <= budget) return {text: content, whole: true};
  const lines = content.split('\n');
  const words = [...new Set(String(query).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z_][a-z0-9_-]{2,}/g) || [])];
  const score = lines.map(l => { const s = l.toLowerCase(); return words.reduce((a, w) => a + (s.includes(w) ? 1 : 0), 0); });
  const order = score.map((s, i) => [s, i]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).map(x => x[1]);
  const keep = new Set();
  let used = 0;
  for (const i of order.length ? order : [0]) {
    for (let j = Math.max(0, i - 8); j <= Math.min(lines.length - 1, i + 12); j++) {
      if (keep.has(j)) continue;
      if (used + lines[j].length + 1 > budget) break;
      keep.add(j); used += lines[j].length + 1;
    }
    if (used >= budget * 0.9) break;
  }
  const idx = [...keep].sort((a, b) => a - b);
  const out = [];
  let prev = -2;
  for (const i of idx) { if (i !== prev + 1) out.push('… (líneas omitidas) …'); out.push(lines[i]); prev = i; }
  if (prev < lines.length - 1) out.push('… (líneas omitidas) …');
  return {text: out.join('\n'), whole: false};
}

// ---------- recetas: esqueletos para lo más común ----------
const RECIPES = [
  {re: /\bcomponente|component\b/i, when: s => s.react, text: 'Componente de React: export default function Nombre(props) { … return (<div>…</div>); } — un archivo por componente, nombre en PascalCase, estilos con className.'},
  {re: /\b(endpoint|ruta|api|route)\b/i, when: s => s.express, text: 'Ruta de Express: const router = require("express").Router(); router.get("/ruta", async (req, res) => { try { … res.json(datos); } catch (e) { res.status(500).json({error: "…"}); } }); module.exports = router; — valida req.body antes de usarlo.'},
  {re: /\b(endpoint|ruta|api|route)\b/i, when: s => s.fastapi, text: 'FastAPI: @app.get("/ruta") async def nombre(): return {…} — usa modelos de Pydantic para los datos que llegan.'},
  {re: /\bformulario|form\b/i, when: () => true, text: 'Formulario: cada campo con <label for>, validación antes de enviar, mensaje de error junto al campo y botón deshabilitado mientras se envía.'},
  {re: /\b(pagina|página|seccion|sección|landing|page)\b/i, when: s => s.html, text: 'Página HTML: estructura con <header>, <main> y <footer>, títulos en orden (h1, h2…), imágenes con alt, y estilos en el archivo CSS que ya usa el proyecto.'},
  {re: /\bprueba|test\b/i, when: s => s.node, text: 'Pruebas: casos pequeños e independientes, un caso por comportamiento, nombres que digan qué se espera.'}
];

function projectStack(root) {
  const s = {};
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const deps = {...pkg.dependencies, ...pkg.devDependencies};
    s.node = true; s.react = !!deps.react; s.express = !!deps.express;
  } catch {}
  try { s.fastapi = /fastapi/i.test(fs.readFileSync(path.join(root, 'requirements.txt'), 'utf8')); } catch {}
  try { s.html = fs.readdirSync(root).some(f => /\.html?$/i.test(f)); } catch {}
  return s;
}

function recipesFor(task, root) {
  const s = projectStack(root);
  return RECIPES.filter(r => r.re.test(task) && r.when(s)).slice(0, 2).map(r => r.text);
}


// ---------- herramientas para que un modelo pequeño acierte ----------
/** Cómo está hecho el proyecto, en pocas líneas (framework, estilos, módulos, sangría, comillas). */
function projectNotes(root, sampleText) {
  const notes = [];
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch {}
  const deps = pkg ? {...pkg.dependencies, ...pkg.devDependencies} : {};
  const fw = deps.next ? 'Next.js' : deps.react ? 'React' + (deps.vite ? ' con Vite' : '') : deps.vue ? 'Vue' : deps.svelte ? 'Svelte' : deps.express ? 'Express (Node)' : deps.fastify ? 'Fastify (Node)' : '';
  if (fw) notes.push('Framework: ' + fw + '.');
  try { if (/fastapi/i.test(fs.readFileSync(path.join(root, 'requirements.txt'), 'utf8'))) notes.push('Backend: FastAPI (Python).'); } catch {}
  if (pkg) notes.push('Módulos: ' + (pkg.type === 'module' || deps.vite || deps.next ? 'import/export (ES modules)' : 'require/module.exports (CommonJS)') + '.');
  if (deps.typescript) notes.push('Usa TypeScript.');
  if (deps.tailwindcss) notes.push('Estilos con clases de Tailwind' + (/^\^?4/.test(String(deps.tailwindcss)) ? ' 4' : '') + '.');
  else if (deps['styled-components']) notes.push('Estilos con styled-components.');
  else { try { const css = fs.readdirSync(root).concat(fs.existsSync(path.join(root, 'src')) ? fs.readdirSync(path.join(root, 'src')) : []).filter(f => /\.css$/.test(f)); if (css.length) notes.push('Estilos en CSS: ' + css.slice(0, 3).join(', ') + '.'); } catch {} }
  if (sampleText) {
    const lines = String(sampleText).split('\n').filter(l => /^\s+\S/.test(l)).slice(0, 80);
    const tabs = lines.filter(l => l.startsWith('\t')).length;
    const two = lines.filter(l => /^ {2}\S/.test(l)).length, four = lines.filter(l => /^ {4}\S/.test(l) && !/^ {2}\S/.test(l)).length;
    if (lines.length) notes.push('Sangría: ' + (tabs > lines.length / 2 ? 'tabulador' : four > two ? '4 espacios' : '2 espacios') + '.');
    const dq = (sampleText.match(/"/g) || []).length, sq = (sampleText.match(/'/g) || []).length;
    if (dq + sq > 10) notes.push('Comillas: ' + (sq > dq ? 'simples' : 'dobles') + '.');
  }
  return notes.length ? 'CÓMO ESTÁ HECHO EL PROYECTO: ' + notes.join(' ') : '';
}

/** Un archivo parecido del propio proyecto para que el modelo imite su estilo (mismo tipo, misma carpeta o cercana). */
function similarExample(root, rel, budget) {
  const ext = path.extname(rel).toLowerCase();
  if (!ext) return '';
  const dir = path.dirname(rel);
  const dirs = [dir, path.dirname(dir), 'src', 'src/components', 'components', '.'].filter((d, i, a) => a.indexOf(d) === i);
  const words = path.basename(rel, ext).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
  let best = null;
  for (const d of dirs) {
    let names = [];
    try { names = fs.readdirSync(path.join(root, d)); } catch { continue; }
    for (const n of names) {
      const r = path.posix.join(d === '.' ? '' : d.replace(/\\/g, '/'), n);
      if (r === rel || path.extname(n).toLowerCase() !== ext || !safeRel(root, r)) continue;
      let size = 0;
      try { const st = fs.statSync(path.join(root, r)); if (!st.isFile()) continue; size = st.size; } catch { continue; }
      if (size < 80 || size > budget * 1.5) continue;
      const score = (d === dir ? 3 : 1) + words.filter(w => n.toLowerCase().includes(w)).length * 2 - size / 4000;
      if (!best || score > best.score) best = {r, score};
    }
    if (best && d === dir) break;
  }
  if (!best) return '';
  const text = fs.readFileSync(path.join(root, best.r), 'utf8').slice(0, budget);
  return 'EJEMPLO DEL PROYECTO `' + best.r + '` (imita su estilo, nombres e importaciones):\n```\n' + text + '\n```';
}

/** Nombres que de verdad exporta cada paquete importado (de sus tipos instalados), para que no invente funciones. */
function packageApis(root, code, budget) {
  const pk = new Set();
  for (const m of String(code || '').matchAll(/(?:from\s+['"]|require\(\s*['"]|import\s+['"])([^'"./][^'"]*)['"]/g)) {
    const name = m[1].startsWith('@') ? m[1].split('/').slice(0, 2).join('/') : m[1].split('/')[0];
    if (!/^(node:|fs$|path$|os$|crypto$|http$|https$|url$|util$|events$|child_process$|stream$)/.test(name)) pk.add(name);
  }
  const out = [];
  for (const name of [...pk].slice(0, 4)) {
    const base = path.join(root, 'node_modules', name);
    let pj;
    try { pj = JSON.parse(fs.readFileSync(path.join(base, 'package.json'), 'utf8')); } catch { continue; }
    const cands = [pj.types, pj.typings, 'index.d.ts', 'dist/index.d.ts'].filter(Boolean);
    let dts = '';
    for (const c of cands) { try { dts = fs.readFileSync(path.join(base, c), 'utf8'); break; } catch {} }
    if (!dts) { try { const td = path.join(root, 'node_modules', '@types', name.replace(/^@/, '').replace('/', '__')); const tpj = JSON.parse(fs.readFileSync(path.join(td, 'package.json'), 'utf8')); dts = fs.readFileSync(path.join(td, tpj.types || tpj.typings || 'index.d.ts'), 'utf8'); } catch {} }
    const names = new Set();
    for (const m of dts.matchAll(/export\s+(?:declare\s+)?(?:default\s+)?(?:function|const|let|class|interface|type|enum|namespace)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
    for (const m of dts.matchAll(/export\s*\{([^}]{1,2000})\}/g)) for (const x of m[1].split(',')) { const n = x.trim().split(/\s+as\s+/).pop().replace(/^type\s+/, ''); if (/^[A-Za-z_$][\w$]*$/.test(n)) names.add(n); }
    if (names.size) out.push(name + ' ' + pj.version + ': ' + [...names].slice(0, 40).join(', '));
  }
  const text = out.length ? 'API REAL DE LOS PAQUETES INSTALADOS (usa solo estos nombres):\n- ' + out.join('\n- ') : '';
  return text.slice(0, budget);
}

// ---------- el agente ----------
const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    pasos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          archivo: {type: 'string'},
          accion: {type: 'string', enum: ['modificar', 'crear']},
          que: {type: 'string'}
        },
        required: ['archivo', 'accion', 'que']
      }
    }
  },
  required: ['pasos']
};

const SYSTEM = 'Eres el programador de Arkon y trabajas con un modelo local. Haces cambios pequeños y exactos en un solo archivo a la vez. ' +
  'Respondes solo en el formato pedido, sin explicaciones. Nunca inventas archivos que no te muestran salvo que el paso sea crear uno.';

function parseJson(text) {
  const t = String(text || '').trim();
  try { return JSON.parse(t); } catch {}
  const m = /\{[\s\S]*\}/.exec(t);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  return null;
}

/** Rutas de archivos mencionadas en un texto (errores, tareas). */
function pathsIn(text, root) {
  const out = [];
  for (const m of String(text || '').matchAll(/(?:^|[\s(`'"@])((?:[\w.-]+\/)*[\w.@-]+\.(?:jsx?|tsx?|mjs|cjs|vue|svelte|py|css|scss|html?|json|go|rs|php|rb|java|kt|md))(?::\d+)?/g)) {
    let p = m[1].replace(/^@+/, '').replace(/^\.\//, '');
    if (root && path.isAbsolute(p)) p = path.relative(root, p);
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/**
 * Ejecuta una tarea con un modelo local pequeño.
 * opts: {root, task, context, failure, previous, candidates:[{file, symbols, snippet}], ask(messages,{schema,maxTokens})→{text,tokens},
 *        ctxChars, maxAttempts, onProgress(text), cancelled()}
 * Devuelve {result, error, tokens, changed:[rel], steps:[{archivo, accion, que, ok, note}]}
 */
async function run(opts) {
  const {root, task, ask} = opts;
  const budget = Math.max(2500, opts.ctxChars || 12000);
  const maxAttempts = Math.max(1, Math.min(4, opts.maxAttempts || 3));
  const cancelled = opts.cancelled || (() => false);
  const progress = opts.onProgress || (() => {});
  let tokens = 0;
  const call = async (messages, o) => { const r = await ask(messages, o || {}); tokens += r.tokens || 0; return r.text || ''; };
  const goal = (opts.failure ? 'CORREGIR ESTE ERROR (sin borrar ni desactivar pruebas):\n' + String(opts.failure).slice(-2500) + '\n\nTAREA ORIGINAL: ' : '') + task;

  // 1) Archivos candidatos: los que mencionan la tarea o el error, y los que encontró el índice
  const cands = [];
  const addCand = (file, extra = {}) => {
    const rel = safeRel(root, file);
    if (!rel || cands.some(c => c.file === rel)) return;
    const full = path.join(root, rel);
    let exists = false, size = 0;
    try { const st = fs.statSync(full); exists = st.isFile(); size = st.size; } catch {}
    if (exists && size > MAX_FILE) return;
    cands.push({file: rel, exists, symbols: extra.symbols || [], snippet: extra.snippet || ''});
  };
  for (const p of pathsIn((opts.failure || '') + '\n' + task + '\n' + (opts.context || ''), root)) addCand(p);
  for (const p of (opts.previous && opts.previous.files) || []) addCand(p);
  for (const c of opts.candidates || []) addCand(c.file, c);
  const listed = cands.filter(c => c.exists).slice(0, 10);

  // 2) Plan corto con respuesta en JSON.
  // Si la tarea nombra un solo archivo que existe, Arkon ya sabe dónde trabajar: se salta el plan
  // (una llamada menos al modelo, que en equipos modestos son varios segundos).
  const recipes = recipesFor(task, root);
  let notes = '';
  try { const sample = (opts.candidates || []).map(c => c.file).concat(pathsIn(task, root)).map(p => safeRel(root, p)).find(p => p && fs.existsSync(path.join(root, p))); notes = projectNotes(root, sample ? fs.readFileSync(path.join(root, sample), 'utf8').slice(0, 20000) : ''); } catch {}
  const named = opts.failure ? [] : pathsIn(task + '\n' + (opts.context || ''), root).map(p => safeRel(root, p)).filter(p => p && fs.existsSync(path.join(root, p)));
  const tiny = !!opts.tiny;
  if (named.length === 1 && !opts.previous) {
    return runSteps([{archivo: named[0], accion: 'modificar', que: task}]);
  }
  // Un archivo nuevo mencionado ("crea @saludo.js …"): directo a crearlo
  if (!named.length && !opts.previous && !opts.failure && /\b(crea|cre[aá]r|nuevo|nueva|haz un archivo|create|new file)\b/i.test(task)) {
    const fresh = pathsIn(task, root).map(p => safeRel(root, p)).filter(p => p && !fs.existsSync(path.join(root, p)));
    if (fresh.length === 1) return runSteps([{archivo: fresh[0], accion: 'crear', que: task}]);
  }
  progress('IA local: dividiendo la tarea en pasos…');
  const planMsg = [
    'TAREA:\n' + goal,
    opts.previous ? 'TAREA ANTERIOR (esta es una continuación): ' + opts.previous.task + (opts.previous.files && opts.previous.files.length ? ' · archivos: ' + opts.previous.files.join(', ') : '') : '',
    opts.context ? 'CONTEXTO DEL USUARIO:\n' + String(opts.context).slice(0, Math.floor(budget * 0.3)) : '',
    'ARCHIVOS DEL PROYECTO QUE PARECEN RELEVANTES:\n' + (listed.length ? listed.map(c => '- ' + c.file + (c.symbols.length ? ' (' + c.symbols.slice(0, 6).join(', ') + ')' : '') + (c.snippet ? '\n' + c.snippet.split('\n').slice(0, 6).map(l => '    ' + l).join('\n') : '')).join('\n') : '(ninguno encontrado; probablemente hay que crear archivos)'),
    (opts.english ? 'Write "que" in English. ' : '') + 'Divide la tarea en 1 a 4 pasos. Cada paso toca UN archivo. "accion": "modificar" para un archivo de la lista, "crear" para uno nuevo. "que": qué cambiar, en una o dos frases concretas. Usa la menor cantidad de pasos posible.'
  ].filter(Boolean).join('\n\n');
  let steps = [];
  for (let a = 0; a < 2 && !steps.length; a++) {
    if (cancelled()) return {result: '', error: null, tokens, changed: [], steps: []};
    const raw = await call([{role: 'system', content: SYSTEM}, {role: 'user', content: planMsg}], {schema: PLAN_SCHEMA, maxTokens: 600});
    const j = parseJson(raw);
    steps = j && Array.isArray(j.pasos) ? j.pasos : [];
  }
  // Pasos limpios: rutas seguras, acción coherente con lo que existe, sin repetir
  const clean = [];
  for (const s of steps.slice(0, tiny ? 2 : 5)) {
    const rel = safeRel(root, s && s.archivo);
    if (!rel) continue;
    const exists = fs.existsSync(path.join(root, rel));
    const accion = exists ? 'modificar' : 'crear';
    const que = String((s && s.que) || task).slice(0, 600);
    const same = clean.find(c => c.archivo === rel);
    if (same) { same.que += ' Además: ' + que; continue; }
    clean.push({archivo: rel, accion, que});
  }
  if (!clean.length && listed.length) clean.push({archivo: listed[0].file, accion: 'modificar', que: task});
  if (!clean.length) return {result: '', error: new Error('La IA local no supo qué archivos cambiar. Menciona el archivo con @ (por ejemplo @src/app.js) o describe la tarea con más detalle.'), tokens, changed: [], steps: []};
  return runSteps(clean);

  async function runSteps(clean) {
  // 3) Cada paso: un archivo, cambios cortos, revisión de sintaxis y reintentos con el error exacto
  const changed = [], done = [];
  const created = clean.filter(s => s.accion === 'crear').length;
  if (created > 5) clean.splice(0, clean.length, ...clean.filter(s => s.accion !== 'crear').concat(clean.filter(s => s.accion === 'crear').slice(0, 5)));
  for (let n = 0; n < clean.length; n++) {
    const step = clean[n];
    if (cancelled()) break;
    const full = path.join(root, step.archivo);
    const before = step.accion === 'modificar' ? fs.readFileSync(full, 'utf8') : '';
    const beforeBroken = before ? await syntaxError(step.archivo, before) : null; // si ya estaba roto, no culpamos al modelo
    let feedback = '', ok = false, note = '';
    for (let attempt = 0; attempt < maxAttempts && !ok; attempt++) {
      if (cancelled()) break;
      progress('IA local · paso ' + (n + 1) + ' de ' + clean.length + ': ' + (step.accion === 'crear' ? 'crear ' : 'modificar ') + step.archivo + (attempt ? ' (corrige, intento ' + (attempt + 1) + ')' : '') + '…');
      const others = done.length ? 'YA HECHO EN PASOS ANTERIORES: ' + done.map(d => d.archivo + ' — ' + d.que).join(' | ') : '';
      let msg;
      if (step.accion === 'modificar') {
        const cur = fs.readFileSync(full, 'utf8');
        const ex = excerpt(cur, step.que + ' ' + task, Math.floor(budget * (tiny ? 0.5 : 0.6)));
        msg = [
          'TAREA GENERAL: ' + goal.slice(0, 1500), others,
          'PASO: en `' + step.archivo + '` → ' + step.que,
          recipes.length ? 'GUÍA:\n- ' + recipes.join('\n- ') : '',
          notes,
          opts.rules ? String(opts.rules).slice(0, Math.floor(budget * (tiny ? 0.1 : 0.15))) : '',
          packageApis(root, cur, Math.floor(budget * 0.08)),
          'ARCHIVO `' + step.archivo + '`' + (ex.whole ? '' : ' (solo fragmentos relevantes)') + ':\n```\n' + ex.text + '\n```',
          'Responde SOLO con uno o más bloques así:\n<<<<<<< BUSCAR\nlíneas que existen en el archivo, copiadas exactamente (3 a 15 líneas)\n=======\nlas mismas líneas ya cambiadas\n>>>>>>> REEMPLAZAR\n' +
          'Para agregar código, en BUSCAR pon la línea junto a la que va y repítela en REEMPLAZAR junto con lo nuevo. No reescribas el archivo completo.',
          feedback
        ].filter(Boolean).join('\n\n');
      } else {
        msg = [
          'TAREA GENERAL: ' + goal.slice(0, 1500), others,
          'PASO: crear el archivo nuevo `' + step.archivo + '` → ' + step.que,
          recipes.length ? 'GUÍA:\n- ' + recipes.join('\n- ') : '',
          notes,
          opts.rules ? String(opts.rules).slice(0, Math.floor(budget * (tiny ? 0.1 : 0.15))) : '',
          (() => { const exm = similarExample(root, step.archivo, Math.floor(budget * 0.3)); return exm ? exm + '\n' + packageApis(root, exm, Math.floor(budget * 0.08)) : ''; })(),
          listed.length ? 'ARCHIVOS QUE YA EXISTEN (para usar los mismos nombres e importaciones): ' + listed.map(c => c.file).join(', ') : '',
          'Responde SOLO con el contenido completo del archivo dentro de un bloque ```.',
          feedback
        ].filter(Boolean).join('\n\n');
      }
      const raw = await call([{role: 'system', content: SYSTEM}, {role: 'user', content: msg}], {maxTokens: step.accion === 'crear' ? 3000 : 1800});
      if (cancelled()) break;
      let next = '';
      if (step.accion === 'modificar') {
        const cur = fs.readFileSync(full, 'utf8');
        const blocks = parseBlocks(raw);
        if (!blocks.length) { feedback = 'Tu respuesta anterior no tenía bloques BUSCAR/REEMPLAZAR. Usa exactamente ese formato.'; note = 'sin bloques'; continue; }
        const r = applyBlocks(cur, blocks);
        if (r.failed.length) {
          feedback = 'Estas líneas de BUSCAR no existen en el archivo (cópialas exactamente del archivo mostrado):\n' + r.failed.map(f => f.search.split('\n').slice(0, 6).join('\n')).join('\n---\n');
          note = 'no coincidió lo que buscaba'; continue;
        }
        if (r.content === cur) { feedback = 'Tus bloques no cambiaron nada. Haz el cambio pedido.'; note = 'sin cambios'; continue; }
        next = r.content;
      } else {
        next = extractFile(raw);
        if (!next.trim()) { feedback = 'La respuesta estaba vacía. Escribe el archivo completo dentro de un bloque ```.'; note = 'vacío'; continue; }
      }
      const err = beforeBroken ? null : await syntaxError(step.archivo, next);
      if (err) { feedback = 'El cambio dejó un error de sintaxis; corrígelo:\n' + err; note = 'error de sintaxis'; continue; }
      fs.mkdirSync(path.dirname(full), {recursive: true});
      fs.writeFileSync(full, next);
      ok = true; note = '';
    }
    step.ok = ok; step.note = note;
    if (ok) { done.push(step); if (!changed.includes(step.archivo)) changed.push(step.archivo); }
  }

  const en = !!opts.english;
  const lines = [en ? '**Done**' : '**Hecho**'];
  if (done.length) for (const s of done) lines.push('- `' + s.archivo + '` — ' + s.que);
  else lines.push(en ? '- No changes applied.' : '- Ningún cambio aplicado.');
  const pending = clean.filter(s => !s.ok);
  if (pending.length) {
    lines.push('', en ? '**Pending**' : '**Pendiente**');
    for (const s of pending) lines.push('- `' + s.archivo + '` — ' + s.que + (s.note ? ' (' + s.note + ')' : cancelled() ? (en ? ' (stopped)' : ' (detenido)') : ''));
  }
  lines.push('', en ? '**Commands**' : '**Comandos**', en ? '- None (the local AI does not run commands).' : '- Ninguno (la IA local no ejecuta comandos).');
  const error = !done.length && !cancelled() ? new Error('La IA local no logró aplicar los cambios (' + (pending[0] && pending[0].note || 'sin respuesta útil') + '). Prueba con un modelo más grande, menciona el archivo con @ o divide la tarea.') : null;
  return {result: lines.join('\n'), error, tokens, changed, steps: clean};
  }
}

module.exports = {run, projectNotes, similarExample, packageApis, parseBlocks, applyBlocks, extractFile, syntaxError, excerpt, safeRel, recipesFor, pathsIn, PLAN_SCHEMA};
