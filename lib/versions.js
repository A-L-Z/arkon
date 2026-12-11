'use strict';
// Versiones actuales: las IAs aprendieron con código de hace años y tienden a usar APIs viejas.
// Arkon les dice qué versiones exactas usa el proyecto y marca librerías o funciones obsoletas.
const fs = require('fs');
const path = require('path');

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

/** Versiones instaladas o declaradas: [{name, version, ecosystem}] */
function projectVersions(root) {
  const out = [];
  const pkg = readJson(path.join(root, 'package.json'));
  if (pkg) {
    const lock = readJson(path.join(root, 'package-lock.json'));
    const deps = {...pkg.devDependencies, ...pkg.dependencies};
    for (const [name, declared] of Object.entries(deps)) {
      let v = lock && lock.packages && lock.packages['node_modules/' + name] && lock.packages['node_modules/' + name].version;
      if (!v) { const p = readJson(path.join(root, 'node_modules', name, 'package.json')); v = p && p.version; }
      out.push({name, version: String(v || declared || '').replace(/^[\^~=]/, ''), ecosystem: 'npm', dev: !(pkg.dependencies && name in pkg.dependencies)});
    }
    if (pkg.engines && pkg.engines.node) out.push({name: 'node', version: pkg.engines.node, ecosystem: 'runtime'});
  }
  try {
    for (const line of fs.readFileSync(path.join(root, 'requirements.txt'), 'utf8').split('\n')) {
      const m = /^\s*([A-Za-z0-9_.\-]+)(?:\[[^\]]*\])?\s*(?:([=<>~!]=?)\s*([0-9][\w.\-]*))?/.exec(line);
      if (m && m[1] && !line.trim().startsWith('#') && !line.trim().startsWith('-')) out.push({name: m[1].toLowerCase(), version: m[3] ? (m[2] === '==' ? m[3] : m[2] + m[3]) : '', ecosystem: 'PyPI'});
    }
  } catch {}
  try {
    const py = fs.readFileSync(path.join(root, 'pyproject.toml'), 'utf8');
    const m = /requires-python\s*=\s*["']([^"']+)["']/.exec(py);
    if (m) out.push({name: 'python', version: m[1], ecosystem: 'runtime'});
  } catch {}
  try {
    const go = fs.readFileSync(path.join(root, 'go.mod'), 'utf8');
    const m = /^go\s+([\d.]+)/m.exec(go);
    if (m) out.push({name: 'go', version: m[1], ecosystem: 'runtime'});
  } catch {}
  return out;
}

const major = v => { const m = /(\d+)/.exec(String(v || '')); return m ? Number(m[1]) : 0; };

/**
 * Cosas obsoletas. dep: nombre del paquete (si está en las dependencias). re: patrón en el código.
 * when(versions): solo aplica si se cumple (por ejemplo, React 18+).
 */
const OBSOLETE = [
  {dep: 'request', re: /require\(['"]request['"]\)|from ['"]request['"]/, title: 'La librería request está abandonada', use: 'fetch nativo (Node 18+) o undici'},
  {dep: 'moment', re: /require\(['"]moment['"]\)|from ['"]moment['"]/, title: 'moment.js ya no se desarrolla', use: 'Intl.DateTimeFormat, date-fns o dayjs'},
  {dep: 'react-scripts', title: 'Create React App ya no se mantiene', use: 'Vite (npm create vite@latest) o un framework como Next.js'},
  {dep: 'node-sass', title: 'node-sass está obsoleto', use: 'el paquete sass'},
  {dep: 'tslint', title: 'TSLint está obsoleto', use: 'ESLint con typescript-eslint'},
  {dep: 'enzyme', title: 'Enzyme no funciona con React moderno', use: 'React Testing Library'},
  {re: /ReactDOM\.render\s*\(/, when: v => major(ver(v, 'react-dom') || ver(v, 'react')) >= 18, title: 'ReactDOM.render ya no se usa en React 18+', use: 'createRoot(elemento).render(<App />) de react-dom/client'},
  {re: /\b(componentWillMount|componentWillReceiveProps|componentWillUpdate)\s*\(/, title: 'Métodos de ciclo de vida obsoletos de React', use: 'componentes con funciones y hooks (useEffect)'},
  {re: /new Buffer\s*\(/, title: 'new Buffer() está obsoleto', use: 'Buffer.from() o Buffer.alloc()'},
  {re: /\burl\.parse\s*\(/, title: 'url.parse() está obsoleto', use: 'new URL(texto)'},
  {re: /require\(['"]querystring['"]\)/, title: 'El módulo querystring es antiguo', use: 'URLSearchParams'},
  {re: /@tailwind\s+(base|components|utilities)\s*;/, when: v => major(ver(v, 'tailwindcss')) >= 4, title: 'Directivas @tailwind de la versión 3', use: '@import "tailwindcss"; (Tailwind 4)'},
  {re: /^\s*(from\s+distutils|import\s+distutils)/m, title: 'distutils ya no existe en Python 3.12+', use: 'setuptools'},
  {re: /^\s*import\s+imp\b/m, title: 'El módulo imp ya no existe en Python 3.12+', use: 'importlib'},
  {re: /datetime\.utcnow\s*\(/, title: 'datetime.utcnow() está obsoleto', use: 'datetime.now(timezone.utc)'},
  {re: /\bpkg_resources\b/, title: 'pkg_resources está obsoleto', use: 'importlib.metadata / importlib.resources'},
  {re: /<(center|font|marquee|blink)\b/i, title: 'Etiquetas HTML obsoletas', use: 'CSS (text-align, font-family, animaciones)'},
  {re: /\bvar\s+[A-Za-z_$]/, files: /\.(m?[jt]sx?|cjs)$/i, title: 'var en JavaScript moderno', use: 'const o let'}
];

const ver = (versions, name) => { const x = versions.find(v => v.name === name); return x ? x.version : ''; };

function obsoleteDeps(versions) {
  return OBSOLETE.filter(o => o.dep && versions.some(v => v.name === o.dep)).map(o => ({file: 'package.json', line: 0, rule: 'obsoleto', sev: 'baja', title: o.title, fix: 'Cambia a ' + o.use + '.', snippet: o.dep}));
}

/** Hallazgos de código obsoleto en un archivo (solo en las líneas indicadas, 1 = primera). */
function scanObsolete(rel, text, versions, ranges) {
  const out = [];
  if (!/\.(m?[jt]sx?|cjs|vue|svelte|py|html?|css|scss)$/i.test(rel)) return out;
  const lines = String(text).split('\n');
  const inRange = n => !ranges || ranges.some(([a, b]) => n >= a && n <= b);
  for (const o of OBSOLETE) {
    if (!o.re) continue;
    if (o.files && !o.files.test(rel)) continue;
    if (o.when && !o.when(versions)) continue;
    for (let i = 0; i < lines.length; i++) {
      if (!inRange(i + 1) || lines[i].length > 1500) continue;
      if (o.re.test(lines[i])) { out.push({file: rel, line: i + 1, rule: 'obsoleto', sev: 'baja', title: o.title, fix: 'Usa ' + o.use + '.', snippet: lines[i].trim().slice(0, 160)}); break; }
    }
  }
  return out;
}

/** Texto para los prompts. */
function versionsPrompt(root, max = 30) {
  let v = [];
  try { v = projectVersions(root); } catch {}
  if (!v.length) return '';
  const main = v.filter(x => !x.dev || /^(typescript|vite|tailwindcss|eslint|vitest|jest|@playwright\/test)$/.test(x.name)).slice(0, max);
  const list = main.filter(x => x.version).map(x => x.name + ' ' + x.version).join(', ');
  if (!list) return '';
  const obs = obsoleteDeps(v).map(o => o.snippet + ' → ' + o.fix.replace(/^Cambia a /, '').replace(/\.$/, ''));
  return 'VERSIONES DEL PROYECTO (escribe código para estas versiones exactas, con su API actual; no uses funciones antiguas ni librerías abandonadas. Si dudas de una API, revisa la documentación del paquete instalado en node_modules o el conector de documentación):\n' + list +
    (obs.length ? '\nYA OBSOLETO EN ESTE PROYECTO (no lo amplíes; si tocas esa parte, migra): ' + obs.join('; ') : '');
}

module.exports = {projectVersions, scanObsolete, obsoleteDeps, versionsPrompt, OBSOLETE};
