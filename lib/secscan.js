'use strict';
// Escudo de Arkon: busca en el código los errores de seguridad que más cometen las IAs
// (y las personas): HTML con datos sin escapar, SQL armado con texto, comandos con variables,
// claves escritas en el código, criptografía débil, etc. Todo corre en tu computadora.
// Las dependencias se revisan contra OSV (base pública de vulnerabilidades): solo se envían
// nombres y versiones de paquetes, nunca código.
const fs = require('fs');
const path = require('path');
const {redact} = require('./secrets');

const JS = /\.(m?[jt]sx?|cjs|vue|svelte|astro)$/i;
const HTML = /\.html?$/i;
const PY = /\.py$/i;
const PHP = /\.php$/i;
const SKIP_DIR = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.venv|venv|__pycache__|vendor|target|coverage|\.arkon)(\/|$)/;
const SECRET_FILE = /(^|\/)\.env($|\.(?!example$|sample$|template$))|\.(pem|key|p12|pfx)$/i;
const TEST_FILE = /(^|\/)(tests?|__tests__|spec|fixtures?)\/|\.(test|spec)\.[a-z]+$/i;

const lit = s => /^\s*(['"])[^'"$]*\1\s*;?\s*$/.test(s) || /^\s*`[^`$]*`\s*;?\s*$/.test(s);

/**
 * Reglas. test(line, ctx) → true si la línea tiene el problema.
 * sev: alta (se puede atacar directamente) | media (riesgo según el uso) | baja.
 */
const RULES = [
  // ---- JavaScript / TypeScript / plantillas
  {id: 'xss-innerhtml', files: JS, sev: 'alta', title: 'HTML insertado sin escapar (XSS)',
    fix: 'Usa textContent para texto, o limpia el HTML con DOMPurify.sanitize() antes de insertarlo.',
    test: l => { const m = /\.(?:inner|outer)HTML\s*\+?=\s*(.+)$/.exec(l); return !!m && !lit(m[1]) && !/sanitize|DOMPurify|escapeHtml|escape\(/.test(m[1]); }},
  {id: 'xss-adjacent', files: JS, sev: 'alta', title: 'insertAdjacentHTML / document.write con datos (XSS)',
    fix: 'Crea los elementos con document.createElement y textContent, o limpia el HTML con DOMPurify.',
    test: l => { const m = /(?:insertAdjacentHTML\s*\([^,]+,|document\.write(?:ln)?\s*\()\s*(.+)\)/.exec(l); return !!m && !lit(m[1]) && !/sanitize|DOMPurify/.test(m[1]); }},
  {id: 'xss-react', files: JS, sev: 'alta', title: 'dangerouslySetInnerHTML sin limpiar (XSS)',
    fix: 'Muestra el texto normalmente en JSX, o pásalo por DOMPurify.sanitize() antes.',
    test: l => /dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:/.test(l) && !/sanitize|DOMPurify/.test(l)},
  {id: 'xss-vhtml', files: /\.vue$/i, sev: 'media', title: 'v-html con contenido que puede venir del usuario',
    fix: 'Usa {{ }} (escapa solo) o limpia el HTML con DOMPurify.', test: l => /\bv-html\s*=/.test(l) && !/sanitize|purify/i.test(l)},
  {id: 'eval', files: JS, sev: 'alta', title: 'eval / new Function ejecutan texto como código',
    fix: 'Usa JSON.parse para datos y funciones normales para la lógica.',
    test: l => /(^|[^\w.])eval\s*\(|new\s+Function\s*\(|set(?:Timeout|Interval)\s*\(\s*['"`]/.test(l) && !/^\s*(\/\/|\*)/.test(l)},
  {id: 'sql-concat', files: JS, sev: 'alta', title: 'Consulta SQL armada con texto (inyección SQL)',
    fix: 'Usa parámetros: db.query("SELECT … WHERE id = $1", [id]) o el equivalente de tu librería.',
    test: l => /\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b[^;]*?(\$\{|['"]\s*\+\s*[\w.[\]]+)/i.test(l) && /(query|execute|raw|exec|prepare|sql)\s*\(|`\s*(SELECT|INSERT|UPDATE|DELETE)/i.test(l) && !/\$\{\s*(table|column)Name\s*\}/.test(l)},
  {id: 'cmd-inject', files: JS, sev: 'alta', title: 'Comando del sistema armado con variables (inyección de comandos)',
    fix: 'Usa execFile/spawn con la lista de argumentos separada, sin pasar por la terminal.',
    test: l => /\b(?:exec|execSync)\s*\(\s*(`[^`]*\$\{|['"][^'"]*['"]\s*\+)/.test(l)},
  {id: 'cors-any', files: JS, sev: 'media', title: 'CORS abierto a cualquier sitio',
    fix: 'Pon la lista de dominios permitidos: cors({origin: ["https://tu-sitio.com"]}).',
    test: l => /origin\s*:\s*(['"]\*['"]|true\b)/.test(l) || /Access-Control-Allow-Origin['"]\s*,\s*['"]\*/.test(l)},
  {id: 'jwt-decode', files: JS, sev: 'media', title: 'Token JWT leído sin verificar la firma',
    fix: 'Usa jwt.verify(token, clave, {algorithms: ["HS256"]}) antes de confiar en su contenido.',
    test: l => /\bjwt\.decode\s*\(/.test(l) || /algorithms\s*:\s*\[[^\]]*['"]none['"]/i.test(l)},
  {id: 'weak-random', files: JS, sev: 'media', title: 'Math.random() para algo secreto',
    fix: 'Usa crypto.randomUUID() o crypto.getRandomValues() / crypto.randomBytes().',
    test: l => /Math\.random\s*\(/.test(l) && /token|secret|password|contrase|clave|session|otp|codigo|code|salt|nonce/i.test(l)},
  {id: 'weak-hash', files: JS, sev: 'media', title: 'MD5 o SHA-1 (algoritmos débiles)',
    fix: 'Para contraseñas usa bcrypt, scrypt o argon2; para huellas, SHA-256.',
    test: l => /createHash\s*\(\s*['"](md5|sha1)['"]/i.test(l) || /\bmd5\s*\(/i.test(l)},
  {id: 'token-storage', files: JS, sev: 'media', title: 'Token o contraseña guardado en localStorage',
    fix: 'Guarda la sesión en una cookie httpOnly y Secure; localStorage lo puede leer cualquier script de la página.',
    test: l => /(localStorage|sessionStorage)\.setItem\s*\(\s*['"`][^'"`]*(token|jwt|password|contrase|secret|session)/i.test(l)},
  {id: 'tls-off', files: JS, sev: 'alta', title: 'Verificación de certificados desactivada',
    fix: 'Quita rejectUnauthorized: false / NODE_TLS_REJECT_UNAUTHORIZED=0; arregla el certificado.',
    test: l => /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=?\s*['"]?0/.test(l)},
  {id: 'cookie-flags', files: JS, sev: 'media', title: 'Cookie de sesión sin httpOnly',
    fix: 'res.cookie(nombre, valor, {httpOnly: true, secure: true, sameSite: "lax"}).',
    test: l => /\bres\.cookie\s*\(/.test(l) && /sess|token|auth|jwt/i.test(l) && !/httpOnly\s*:\s*true/.test(l)},
  // ---- HTML
  {id: 'html-inline-js', files: HTML, sev: 'baja', title: 'Enlace con javascript:', fix: 'Usa un botón con addEventListener.',
    test: l => /href\s*=\s*["']\s*javascript:/i.test(l)},
  {id: 'html-blank', files: /\.(html?|[jt]sx|vue)$/i, sev: 'baja', title: 'target="_blank" sin rel="noopener"', fix: 'Agrega rel="noopener noreferrer".',
    test: l => /target\s*=\s*["']_blank["']/.test(l) && !/rel\s*=\s*["'][^"']*noopener/.test(l) && !/\bdownload\b/.test(l)},
  // ---- Python
  {id: 'py-sql', files: PY, sev: 'alta', title: 'Consulta SQL armada con texto (inyección SQL)',
    fix: 'cursor.execute("SELECT … WHERE id = %s", (id,)) — los valores van aparte.',
    test: l => /\.execute(many)?\s*\(\s*(f['"]|['"][^'"]*['"]\s*(%\s*[\w(]|\.format\s*\(|\+))/.test(l)},
  {id: 'py-shell', files: PY, sev: 'alta', title: 'Comando del sistema con shell=True u os.system',
    fix: 'subprocess.run(["programa", arg1, arg2]) sin shell=True.',
    test: l => /subprocess\.\w+\([^)]*shell\s*=\s*True/.test(l) || /\bos\.(system|popen)\s*\(\s*(f['"]|[^'")]+\+|\w)/.test(l)},
  {id: 'py-deserialize', files: PY, sev: 'alta', title: 'Deserialización insegura (pickle / yaml.load)',
    fix: 'Usa json, o yaml.safe_load; nunca pickle con datos de afuera.',
    test: l => /\bpickle\.loads?\s*\(|\byaml\.load\s*\((?![^)]*SafeLoader)/.test(l)},
  {id: 'py-eval', files: PY, sev: 'alta', title: 'eval / exec ejecutan texto como código',
    fix: 'Usa json.loads o ast.literal_eval para datos.', test: l => /(^|[^\w.])(eval|exec)\s*\(/.test(l) && !/literal_eval/.test(l) && !/^\s*#/.test(l)},
  {id: 'py-debug', files: PY, sev: 'media', title: 'Modo depuración activado',
    fix: 'Lee DEBUG de una variable de entorno y apágalo en producción.',
    test: l => /\.run\([^)]*debug\s*=\s*True/.test(l) || /^\s*DEBUG\s*=\s*True\b/.test(l)},
  {id: 'py-tls', files: PY, sev: 'alta', title: 'Verificación de certificados desactivada', fix: 'Quita verify=False.',
    test: l => /verify\s*=\s*False/.test(l)},
  {id: 'py-hash', files: PY, sev: 'media', title: 'MD5 o SHA-1 (algoritmos débiles)', fix: 'Para contraseñas usa bcrypt o argon2; para huellas, sha256.',
    test: l => /hashlib\.(md5|sha1)\s*\(/.test(l)},
  // ---- PHP
  {id: 'php-sql', files: PHP, sev: 'alta', title: 'Consulta SQL con datos del usuario (inyección SQL)', fix: 'Usa consultas preparadas (PDO::prepare con ? o :nombre).',
    test: l => /(query|mysqli_query)\s*\([^)]*\$_(GET|POST|REQUEST|COOKIE)/.test(l) || /["'](SELECT|INSERT|UPDATE|DELETE)[^"']*["']\s*\.\s*\$/i.test(l)},
  {id: 'php-xss', files: PHP, sev: 'alta', title: 'Se imprime lo que manda el usuario (XSS)', fix: 'echo htmlspecialchars($valor, ENT_QUOTES, "UTF-8").',
    test: l => /\b(echo|print)\b[^;]*\$_(GET|POST|REQUEST|COOKIE)/.test(l) && !/htmlspecialchars|htmlentities/.test(l)}
];

const SEV_ORDER = {alta: 0, media: 1, baja: 2};

/** Revisa un archivo. ranges: [[desde, hasta]] para revisar solo esas líneas (1 = primera). */
function scanText(rel, text, ranges) {
  const out = [];
  if (SECRET_FILE.test(rel)) return out;
  const lines = String(text).split('\n');
  const inRange = n => !ranges || ranges.some(([a, b]) => n >= a && n <= b);
  const rules = RULES.filter(r => r.files.test(rel));
  const isTest = TEST_FILE.test(rel);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.length > 2000 || !inRange(i + 1)) continue;
    if (/arkon-ignorar|nosec\b|eslint-disable-line\s+security/.test(l)) continue;
    for (const r of rules) {
      let hit = false;
      try { hit = r.test(l); } catch {}
      if (hit) out.push({file: rel, line: i + 1, rule: r.id, sev: r.sev, title: r.title, fix: r.fix, snippet: l.trim().slice(0, 160)});
    }
    // Claves escritas en el código (las mismas reglas que ocultan secretos al enviar contexto)
    if (/\.(m?[jt]sx?|cjs|py|php|rb|go|java|kt|cs|ya?ml|json|toml|vue|svelte|swift|dart)$/i.test(rel) && redact(l).count) {
      out.push({file: rel, line: i + 1, rule: 'secret', sev: isTest ? 'media' : 'alta', title: 'Clave o contraseña escrita en el código',
        fix: 'Muévela a una variable de entorno (.env, que no se sube) y léela con process.env / os.environ. Si ya se subió a GitHub, cámbiala.',
        snippet: redact(l.trim().slice(0, 160)).text});
    }
  }
  return out;
}

/** Problemas del proyecto completo, no de una línea: .env sin ignorar, etc. */
function projectChecks(root) {
  const out = [];
  let gi = '';
  try { gi = fs.readFileSync(path.join(root, '.gitignore'), 'utf8'); } catch {}
  let envs = [];
  try { envs = fs.readdirSync(root).filter(f => /^\.env($|\.(?!example$|sample$|template$))/.test(f)); } catch {}
  if (envs.length && !/^\s*\/?\.env(\*|\.\*)?\s*$/m.test(gi) && !/^\s*\.env/m.test(gi)) {
    out.push({file: '.gitignore', line: 0, rule: 'env-not-ignored', sev: 'alta', title: envs.join(', ') + ' no está en .gitignore',
      fix: 'Agrega ".env*" a .gitignore para que tus claves nunca se suban a GitHub.', snippet: ''});
  }
  return out;
}

/** Lista de archivos de código del proyecto (para la auditoría completa). */
function listFiles(root, max = 4000) {
  const out = [];
  const walk = (dir, rel) => {
    if (out.length >= max) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, {withFileTypes: true}); } catch { return; }
    for (const e of entries) {
      const r = rel ? rel + '/' + e.name : e.name;
      if (SKIP_DIR.test(r)) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else if (e.isFile() && (JS.test(r) || HTML.test(r) || PY.test(r) || PHP.test(r) || /\.(ya?ml|json|toml|rb|go|java|kt|cs)$/i.test(r))) out.push(r);
      if (out.length >= max) return;
    }
  };
  walk(root, '');
  return out;
}

function scanProject(root) {
  const findings = projectChecks(root);
  for (const rel of listFiles(root)) {
    let text = '';
    try { const st = fs.statSync(path.join(root, rel)); if (st.size > 400000) continue; text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
    if (/\.min\.(js|css)$/.test(rel) || /package-lock\.json$|yarn\.lock$|pnpm-lock/.test(rel)) continue;
    findings.push(...scanText(rel, text));
  }
  return sortFindings(findings);
}

const sortFindings = f => f.sort((a, b) => SEV_ORDER[a.sev] - SEV_ORDER[b.sev] || a.file.localeCompare(b.file) || a.line - b.line);

// ---------- dependencias ----------
/** Paquetes con versión exacta: [{name, version, ecosystem}] */
function dependencies(root) {
  const out = [];
  const seen = new Set();
  const add = (name, version, ecosystem) => {
    version = String(version || '').replace(/^[\^~=v\s]+/, '');
    if (!name || !/^\d+\.\d+/.test(version)) return;
    const k = ecosystem + ':' + name;
    if (seen.has(k)) return;
    seen.add(k); out.push({name, version, ecosystem});
  };
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch {}
  if (pkg) {
    const direct = Object.keys({...pkg.dependencies, ...pkg.devDependencies});
    let lock = null;
    try { lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')); } catch {}
    for (const name of direct) {
      let v = lock && lock.packages && lock.packages['node_modules/' + name] && lock.packages['node_modules/' + name].version;
      if (!v && lock && lock.dependencies && lock.dependencies[name]) v = lock.dependencies[name].version;
      if (!v) { try { v = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version; } catch {} }
      if (!v) v = (pkg.dependencies && pkg.dependencies[name]) || (pkg.devDependencies && pkg.devDependencies[name]);
      add(name, v, 'npm');
    }
  }
  try {
    for (const line of fs.readFileSync(path.join(root, 'requirements.txt'), 'utf8').split('\n')) {
      const m = /^\s*([A-Za-z0-9_.\-]+)(?:\[[^\]]*\])?\s*==\s*([0-9][\w.\-]*)/.exec(line);
      if (m) add(m[1].toLowerCase(), m[2], 'PyPI');
    }
  } catch {}
  return out.slice(0, 500);
}

const fixedVersion = v => {
  for (const a of (v && v.affected) || []) for (const r of a.ranges || []) for (const e of r.events || []) if (e.fixed) return e.fixed;
  return '';
};

/**
 * Consulta OSV. fetchJson(url, opts) inyectable para pruebas.
 * Devuelve [{name, version, ecosystem, vulns:[{id, summary, fixed, sev}]}] solo de los paquetes con fallas.
 */
async function checkDependencies(deps, {fetchJson, base = 'https://api.osv.dev'} = {}) {
  if (!deps.length) return [];
  const fj = fetchJson || (async (url, opts) => { const r = await fetch(url, opts); if (!r.ok) throw new Error('OSV respondió ' + r.status); return r.json(); });
  const res = await fj(base + '/v1/querybatch', {method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify({queries: deps.map(d => ({package: {name: d.name, ecosystem: d.ecosystem}, version: d.version}))})});
  const out = [];
  const results = (res && res.results) || [];
  let details = 0;
  for (let i = 0; i < deps.length; i++) {
    const vulns = (results[i] && results[i].vulns) || [];
    if (!vulns.length) continue;
    const item = {...deps[i], vulns: []};
    for (const v of vulns.slice(0, 5)) {
      let info = null;
      if (details < 25) { details++; try { info = await fj(base + '/v1/vulns/' + encodeURIComponent(v.id), {}); } catch {} }
      const sevText = JSON.stringify((info && (info.database_specific || info.severity)) || '');
      item.vulns.push({id: v.id, summary: String((info && info.summary) || '').slice(0, 200), fixed: fixedVersion(info),
        sev: /CRITICAL|HIGH/i.test(sevText) ? 'alta' : /MODERATE|MEDIUM/i.test(sevText) ? 'media' : 'baja'});
    }
    out.push(item);
  }
  return out;
}

// ---------- reglas para las IAs ----------
function stackOf(root) {
  const s = {};
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const d = {...pkg.dependencies, ...pkg.devDependencies};
    s.node = true; s.react = !!(d.react || d.next); s.express = !!(d.express || d.fastify || d.koa); s.db = !!(d.pg || d.mysql || d.mysql2 || d.sqlite3 || d['better-sqlite3'] || d.mongoose || d.mongodb || d.prisma || d['@prisma/client']);
    s.vue = !!d.vue;
  } catch {}
  try { const r = fs.readFileSync(path.join(root, 'requirements.txt'), 'utf8'); s.python = true; s.flask = /flask/i.test(r); s.django = /django/i.test(r); s.fastapi = /fastapi/i.test(r); } catch {}
  try { if (fs.readdirSync(root).some(f => /\.php$/.test(f)) || fs.existsSync(path.join(root, 'composer.json'))) s.php = true; } catch {}
  return s;
}

/** Reglas de código seguro según el proyecto, para las instrucciones de Claude, Codex y la IA local. */
function rulesFor(root) {
  const s = stackOf(root);
  const r = [
    'Valida y limita todo lo que llega de afuera (formularios, URL, API, archivos subidos) antes de usarlo.',
    'Nunca escribas claves, tokens ni contraseñas en el código: léelos de variables de entorno y asegúrate de que .env esté en .gitignore.',
    'Mensajes de error sin detalles internos para el usuario; los detalles van solo al registro del servidor.'
  ];
  r.push('Para mostrar texto en la página usa textContent o el escape automático del framework; nunca innerHTML/insertAdjacentHTML con datos (si hace falta HTML, DOMPurify.sanitize).');
  if (s.react) r.push('React: evita dangerouslySetInnerHTML; si es inevitable, limpia con DOMPurify.');
  if (s.vue) r.push('Vue: evita v-html con datos del usuario.');
  if (s.db || s.python || s.php) r.push('Bases de datos: siempre consultas con parámetros (nunca SQL armado con texto o plantillas).');
  if (s.express || s.flask || s.django || s.fastapi || s.php) {
    r.push('Servidor: contraseñas con bcrypt/argon2, sesión en cookie httpOnly + Secure + SameSite, CORS solo con los dominios permitidos, límite de intentos en el inicio de sesión, y revisar permisos en CADA ruta (no solo ocultar botones).');
    r.push('Comandos del sistema: execFile/spawn o subprocess.run con lista de argumentos, nunca la terminal con texto armado.');
  }
  if (s.python) r.push('Python: nada de eval/exec, pickle con datos de afuera ni yaml.load (usa yaml.safe_load); DEBUG apagado en producción.');
  if (s.php) r.push('PHP: htmlspecialchars al imprimir y PDO con consultas preparadas.');
  r.push('Para algo secreto (tokens, códigos) usa crypto.randomUUID / randomBytes, nunca Math.random. Nada de MD5 ni SHA-1.');
  return 'CÓDIGO SEGURO (obligatorio):\n- ' + r.join('\n- ');
}

/** Texto para que una IA corrija los hallazgos. */
function fixPrompt(findings, deps) {
  const lines = ['Corrige estos problemas de seguridad sin cambiar el comportamiento de la aplicación. Para cada uno aplica la corrección indicada; si alguno es un falso positivo, déjalo y explica por qué en el resumen.'];
  for (const f of findings.slice(0, 30)) lines.push('- ' + f.file + (f.line ? ':' + f.line : '') + ' [' + f.sev + '] ' + f.title + ' → ' + f.fix + (f.snippet ? '\n    ' + f.snippet : ''));
  for (const d of (deps || []).slice(0, 15)) {
    const fixed = d.vulns.map(v => v.fixed).filter(Boolean).sort().pop();
    lines.push('- Dependencia ' + d.name + '@' + d.version + ' tiene fallas conocidas (' + d.vulns.map(v => v.id).join(', ') + ')' + (fixed ? ' → actualiza al menos a ' + fixed : ' → actualiza a la última versión estable') + ' en el archivo de dependencias.');
  }
  return lines.join('\n');
}

const counts = f => ({alta: f.filter(x => x.sev === 'alta').length, media: f.filter(x => x.sev === 'media').length, baja: f.filter(x => x.sev === 'baja').length});

module.exports = {RULES, scanText, scanProject, projectChecks, listFiles, dependencies, checkDependencies, rulesFor, stackOf, fixPrompt, counts, sortFindings};
