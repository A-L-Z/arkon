'use strict';
// Herramientas de seguridad profesionales (gratuitas) que Arkon usa si están instaladas,
// la auditoría con IA de las partes delicadas y el informe para compartir.
//   · Semgrep: cientos de reglas por lenguaje (inyecciones, XSS, criptografía, frameworks).
//   · Gitleaks: claves y contraseñas en TODO el historial de Git, no solo en los archivos actuales.
//   · OSV-Scanner: dependencias con fallas conocidas leyendo los archivos de bloqueo (lockfiles).
// Los valores de las claves que encuentre Gitleaks nunca se guardan ni se muestran.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const {redact} = require('./secrets');

const SEV = s => /critical|high|error/i.test(s) ? 'alta' : /medium|moderate|warning/i.test(s) ? 'media' : 'baja';
const rel = (root, f) => { const r = path.isAbsolute(f || '') ? path.relative(root, f) : String(f || ''); return r.replace(/\\/g, '/').replace(/^\.\//, ''); };

const TOOLS = {
  semgrep: {
    label: 'Semgrep', what: 'cientos de reglas de seguridad por lenguaje y framework',
    install: {linux: 'pipx install semgrep   # o: pip install --user semgrep', darwin: 'brew install semgrep', win32: 'pip install semgrep   # Semgrep en Windows funciona mejor dentro de WSL'},
    url: 'https://semgrep.dev/docs/getting-started/'
  },
  gitleaks: {
    label: 'Gitleaks', what: 'claves y contraseñas en todo el historial de Git',
    install: {linux: 'sudo pacman -S gitleaks   # Arch/Omarchy · Ubuntu/Debian: sudo apt install gitleaks', darwin: 'brew install gitleaks', win32: 'winget install Gitleaks.Gitleaks'},
    url: 'https://github.com/gitleaks/gitleaks#installing'
  },
  'osv-scanner': {
    label: 'OSV-Scanner', what: 'dependencias con fallas conocidas (lee package-lock, requirements, go.sum…)',
    install: {linux: 'sudo pacman -S osv-scanner   # Arch/Omarchy · otros: go install github.com/google/osv-scanner/v2/cmd/osv-scanner@latest', darwin: 'brew install osv-scanner', win32: 'winget install Google.OSVScanner'},
    url: 'https://google.github.io/osv-scanner/installation/'
  }
};

/** exec(cmd, args, {cwd, timeout}) → {code, stdout, stderr}; missing → code 127 o ENOENT */
const missing = r => !r || r.code === 127 || r.code === 'ENOENT' || /ENOENT|not found|no se reconoce/i.test(String(r.error || ''));

async function available(exec, name) {
  try { const r = await exec(name, ['--version'], {timeout: 15000}); return !missing(r) && r.code === 0; } catch { return false; }
}

// ---------- Semgrep ----------
async function runSemgrep(exec, root, {timeout = 300000} = {}) {
  // Reglas de la comunidad (se descargan del registro de Semgrep); sin enviar métricas
  const r = await exec('semgrep', ['scan', '--config', 'p/default', '--config', 'p/secrets', '--json', '--quiet', '--metrics=off', '--timeout', '20',
    '--exclude', 'node_modules', '--exclude', 'dist', '--exclude', 'build', '--exclude', '.venv', '--exclude', '.arkon', '.'], {cwd: root, timeout});
  return parseSemgrep(r.stdout, root);
}
function parseSemgrep(out, root) {
  let j; try { j = JSON.parse(out); } catch { throw new Error('Semgrep no devolvió resultados legibles.'); }
  return (j.results || []).map(x => {
    const ex = x.extra || {};
    const md = ex.metadata || {};
    const title = String(ex.message || x.check_id).split('\n')[0].slice(0, 180);
    return {file: rel(root, x.path), line: (x.start && x.start.line) || 0, rule: 'semgrep:' + String(x.check_id).split('.').pop(), sev: SEV(md.impact || ex.severity),
      title, fix: md.cwe ? 'Ver ' + [].concat(md.cwe)[0] + (md.references && md.references[0] ? ' — ' + md.references[0] : '') : 'Revisa la regla ' + x.check_id + '.',
      snippet: redact(String(ex.lines || '').trim().split('\n')[0].slice(0, 160)).text, source: 'Semgrep'};
  });
}

// ---------- Gitleaks ----------
async function runGitleaks(exec, root, {timeout = 300000} = {}) {
  const report = path.join(os.tmpdir(), 'arkon-gitleaks-' + crypto.randomBytes(6).toString('hex') + '.json');
  try {
    const isGit = fs.existsSync(path.join(root, '.git'));
    const args = isGit ? ['git', '--no-banner', '--report-format', 'json', '--report-path', report, '--exit-code', '0', '.']
      : ['dir', '--no-banner', '--report-format', 'json', '--report-path', report, '--exit-code', '0', '.'];
    let r = await exec('gitleaks', args, {cwd: root, timeout});
    // Versiones anteriores a 8.19 usan "detect"
    if (r.code !== 0 && /unknown command/i.test(String(r.stderr))) r = await exec('gitleaks', ['detect', '--no-banner', '--report-format', 'json', '--report-path', report, '--exit-code', '0', '--source', '.'].concat(isGit ? [] : ['--no-git']), {cwd: root, timeout});
    let text = '';
    try { text = fs.readFileSync(report, 'utf8'); } catch {}
    return parseGitleaks(text || '[]', root);
  } finally { try { fs.rmSync(report, {force: true}); } catch {} }
}
function parseGitleaks(text, root) {
  let j; try { j = JSON.parse(text); } catch { throw new Error('Gitleaks no devolvió resultados legibles.'); }
  const seen = new Set();
  const out = [];
  for (const x of Array.isArray(j) ? j : []) {
    const file = rel(root, x.File);
    // Una huella del secreto (no el secreto) para no repetir el mismo en varios commits
    const key = file + '|' + crypto.createHash('sha256').update(String(x.Secret || x.Match || '')).digest('hex').slice(0, 12);
    if (seen.has(key)) continue;
    seen.add(key);
    const inHistory = !!x.Commit;
    out.push({file, line: x.StartLine || 0, rule: 'gitleaks:' + (x.RuleID || 'secreto'), sev: 'alta',
      title: 'Clave o contraseña' + (x.Description ? ' (' + String(x.Description).slice(0, 60) + ')' : '') + (inHistory ? ' en el historial de Git' : ''),
      fix: inHistory ? 'Cámbiala (revócala) en el servicio: aunque la borres del archivo sigue en el historial' + (x.Commit ? ' (commit ' + String(x.Commit).slice(0, 7) + ')' : '') + '. Después, muévela a .env.' : 'Muévela a una variable de entorno (.env) y cámbiala si ya se compartió.',
      snippet: '', source: 'Gitleaks'});
  }
  return out;
}

// ---------- OSV-Scanner ----------
async function runOsvScanner(exec, root, {timeout = 300000} = {}) {
  let r = await exec('osv-scanner', ['scan', 'source', '-r', '--format', 'json', '.'], {cwd: root, timeout});
  if (!String(r.stdout || '').trim().startsWith('{')) r = await exec('osv-scanner', ['--format', 'json', '-r', '.'], {cwd: root, timeout}); // versión 1
  return parseOsvScanner(r.stdout, root);
}
function parseOsvScanner(out, root) {
  let j; try { j = JSON.parse(out); } catch { throw new Error('OSV-Scanner no devolvió resultados legibles.'); }
  const deps = [];
  for (const res of j.results || []) {
    for (const p of res.packages || []) {
      const pk = p.package || {};
      const vulns = (p.vulnerabilities || []).map(v => {
        let fixed = '';
        for (const a of v.affected || []) for (const rg of a.ranges || []) for (const e of rg.events || []) if (e.fixed) fixed = e.fixed;
        const sevText = JSON.stringify(v.database_specific || v.severity || '');
        return {id: v.id, summary: String(v.summary || '').slice(0, 200), fixed, sev: /CRITICAL|HIGH/i.test(sevText) ? 'alta' : /MODERATE|MEDIUM/i.test(sevText) ? 'media' : 'baja'};
      });
      if (vulns.length) deps.push({name: pk.name, version: pk.version, ecosystem: pk.ecosystem, vulns, file: rel(root, (res.source && res.source.path) || '')});
    }
  }
  return deps;
}

// ---------- auditoría con IA ----------
const SENSITIVE_NAME = /(auth|login|logout|signin|signup|registro|session|sesion|token|jwt|password|contrase|permis|role|rol|admin|acl|guard|middleware|pago|payment|checkout|stripe|paypal|mercadopago|credito|credit|loan|prestamo|cobro|factura|invoice|user|usuario|cliente|account|cuenta|upload|subir|api|route|router|controller|handler|views?|model|db|database|query|sql|config|settings)/i;
const SENSITIVE_TEXT = /(req\.(body|query|params)|request\.(form|args|json)|\$_(GET|POST)|bcrypt|jwt|session|cookie|SELECT |INSERT |UPDATE |DELETE |findOne|findMany|where\(|role|isAdmin|permission|upload|stripe|paypal|amount|monto|saldo)/i;

/** Archivos con lógica delicada (sesión, permisos, pagos, datos personales), por relevancia. */
function sensitiveFiles(root, list, {maxFiles = 14, maxBytes = 70000} = {}) {
  const scored = [];
  for (const f of list) {
    if (!/\.(m?[jt]sx?|cjs|py|php|rb|go|java|kt|cs)$/i.test(f) || /\.(test|spec)\.|(^|\/)(tests?|__tests__)\//i.test(f) || /\.min\./.test(f)) continue;
    let text = '';
    try { const st = fs.statSync(path.join(root, f)); if (st.size > 60000) continue; text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    let score = (SENSITIVE_NAME.test(f) ? 3 : 0) + Math.min(6, (text.match(new RegExp(SENSITIVE_TEXT.source, 'gi')) || []).length);
    if (/(^|\/)(server|app|index|main)\.(m?[jt]s|py|php)$/.test(f)) score += 2;
    if (score >= 3) scored.push({file: f, score, text});
  }
  scored.sort((a, b) => b.score - a.score);
  const out = [];
  let used = 0;
  for (const s of scored) {
    if (out.length >= maxFiles) break;
    if (used + s.text.length > maxBytes) continue;
    out.push(s); used += s.text.length;
  }
  return out;
}

const AI_SYSTEM = 'Eres un auditor de seguridad de aplicaciones con experiencia en OWASP Top 10 y ASVS. Revisas código real y reportas solo problemas que puedas señalar en una línea concreta. No inventas: si no estás seguro, no lo reportas. Respondes solo con JSON válido.';

function aiPrompt(files, {stack, already = []} = {}) {
  const body = files.map(f => {
    const numbered = redact(f.text).text.split('\n').map((l, i) => (i + 1) + ': ' + l).join('\n');
    return '=== ' + f.file + ' ===\n' + numbered;
  }).join('\n\n');
  return [
    'Audita la seguridad de estos archivos' + (stack ? ' (' + stack + ')' : '') + '. Céntrate en lo que las herramientas automáticas NO ven:',
    '1. Control de acceso: ¿cada ruta revisa que haya sesión Y que el recurso sea de ese usuario? (IDOR: cambiar un id en la URL y ver datos de otro). ¿Hay rutas de administrador sin revisar el rol?',
    '2. Autenticación y sesión: contraseñas sin hash fuerte, sesiones que no expiran o no se invalidan al salir, recuperación de contraseña adivinable, sin límite de intentos.',
    '3. Lógica de negocio: montos, saldos o precios que vienen del cliente; operaciones que se pueden repetir o hacer en paralelo; estados que se saltan pasos.',
    '4. Datos personales: respuestas que devuelven más campos de los necesarios (contraseñas, tokens, datos de otros), registros con datos sensibles.',
    '5. Entrada del usuario: inyecciones, subida de archivos sin validar tipo y tamaño, rutas con ../, redirecciones abiertas, SSRF.',
    '6. Configuración: CORS, cabeceras, errores que muestran detalles internos, secretos por defecto.',
    already.length ? 'YA REPORTADO por otras herramientas (no lo repitas): ' + already.slice(0, 30).join('; ') : '',
    'Responde SOLO con JSON: {"hallazgos":[{"archivo":"ruta","linea":número,"gravedad":"alta|media|baja","titulo":"corto","explicacion":"qué puede hacer un atacante, en una frase","arreglo":"qué cambiar, concreto"}]}. Máximo 15. Si no encuentras nada real: {"hallazgos":[]}. Escribe en español.',
    '',
    body
  ].filter(Boolean).join('\n');
}

function parseAi(text, files) {
  const t = String(text || '');
  let j = null;
  try { j = JSON.parse(t); } catch { const m = /\{[\s\S]*\}/.exec(t); if (m) { try { j = JSON.parse(m[0]); } catch {} } }
  const known = new Set(files.map(f => f.file));
  const out = [];
  for (const h of (j && Array.isArray(j.hallazgos) ? j.hallazgos : []).slice(0, 15)) {
    const file = String(h.archivo || '').replace(/^\.\//, '');
    if (!known.has(file)) continue; // solo archivos que realmente le mostramos
    out.push({file, line: Math.max(0, parseInt(h.linea, 10) || 0), rule: 'ia', sev: ['alta', 'media', 'baja'].includes(h.gravedad) ? h.gravedad : 'media',
      title: String(h.titulo || 'Problema de seguridad').slice(0, 140), fix: String(h.arreglo || '').slice(0, 400),
      snippet: '', detail: String(h.explicacion || '').slice(0, 300), source: 'IA'});
  }
  return out;
}

// ---------- informe ----------
const SEV_NAME = {alta: 'Grave', media: 'Media', baja: 'Baja'};
function report({project, date, findings, deps, tools, ai}) {
  const n = {alta: 0, media: 0, baja: 0};
  for (const f of findings) n[f.sev]++;
  for (const d of deps) n[d.vulns.some(v => v.sev === 'alta') ? 'alta' : d.vulns.some(v => v.sev === 'media') ? 'media' : 'baja']++;
  const esc = s => String(s || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [
    '# Informe de seguridad — ' + project, '',
    'Fecha: ' + date + '  ', 'Generado con Arkon.', '',
    '## Resumen', '',
    '| Gravedad | Cantidad |', '|---|---|',
    '| Grave | ' + n.alta + ' |', '| Media | ' + n.media + ' |', '| Baja | ' + n.baja + ' |', '',
    '**Herramientas usadas:** ' + tools.map(t => t.label + (t.status === 'ok' ? ' (' + t.count + ')' : t.status === 'missing' ? ' (no instalada)' : ' (error)')).join(', ') + (ai ? ', auditoría con IA (' + ai + ')' : '') + '.', '',
    '> Ninguna revisión automática encuentra todo. Las claves encontradas no se incluyen en este informe.', ''
  ];
  for (const sev of ['alta', 'media', 'baja']) {
    const list = findings.filter(f => f.sev === sev);
    if (!list.length) continue;
    lines.push('## ' + SEV_NAME[sev] + ' (' + list.length + ')', '');
    for (const f of list) {
      lines.push('### ' + f.title, '', '- **Dónde:** `' + f.file + (f.line ? ':' + f.line : '') + '`', '- **Encontrado por:** ' + (f.source || 'Arkon'));
      if (f.detail) lines.push('- **Riesgo:** ' + f.detail);
      if (f.snippet) lines.push('- **Código:** `' + esc(f.snippet) + '`');
      lines.push('- **Cómo arreglarlo:** ' + f.fix, '');
    }
  }
  if (deps.length) {
    lines.push('## Dependencias con fallas conocidas (' + deps.length + ')', '', '| Paquete | Versión | Fallas | Actualizar a |', '|---|---|---|---|');
    for (const d of deps) lines.push('| ' + esc(d.name) + ' | ' + esc(d.version) + ' | ' + d.vulns.map(v => v.id).join(', ') + ' | ' + (d.vulns.map(v => v.fixed).filter(Boolean).sort().pop() || 'última versión') + ' |');
    lines.push('');
  }
  if (!findings.length && !deps.length) lines.push('No se encontraron problemas conocidos.', '');
  return lines.join('\n');
}

/** Junta hallazgos de varias fuentes sin repetir el mismo problema en la misma línea. */
function merge(lists) {
  const out = [];
  const seen = new Set();
  for (const f of [].concat(...lists)) {
    const k = f.file + ':' + f.line + ':' + (f.rule === 'secret' || /gitleaks|secret/i.test(f.rule) ? 'secreto' : f.title.slice(0, 30).toLowerCase());
    if (seen.has(k)) continue;
    seen.add(k); out.push(f);
  }
  return out;
}

module.exports = {TOOLS, available, runSemgrep, parseSemgrep, runGitleaks, parseGitleaks, runOsvScanner, parseOsvScanner, sensitiveFiles, aiPrompt, parseAi, AI_SYSTEM, report, merge};
