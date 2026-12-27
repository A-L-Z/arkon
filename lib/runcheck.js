'use strict';
// "Ojos" para programas sin interfaz web (Python, Node, Go, Rust…): los ejecuta un momento, captura lo que
// imprimen y detecta errores (tracebacks, excepciones, panics) para que la IA los vea y los corrija.
const fs = require('fs');
const path = require('path');
const {runProcess, buildEnv} = require('./util');

const PY = process.platform === 'win32' ? 'python' : 'python3';
const ISSUE_RE = /(Traceback \(most recent call last\)|^\s*[\w.]*(Error|Exception)\b[:(]|panic:|^error(\[E\d+\])?:|Uncaught|UnhandledPromiseRejection|FAILED|Segmentation fault|command not found|is not recognized as an internal|no se reconoce como un comando|No such file or directory|ModuleNotFoundError|Cannot find module)/m;

/** Comando para ejecutar el programa principal del proyecto, o null. */
function detectCommand(root, custom) {
  if (custom) return {command: custom, label: custom};
  const has = f => fs.existsSync(path.join(root, f));
  for (const f of ['main.py', 'app.py', 'run.py', 'bot.py', 'cli.py', 'src/main.py']) if (has(f)) return {command: PY + ' ' + f, label: PY + ' ' + f};
  if (has('go.mod')) return {command: 'go run .', label: 'go run .'};
  if (has('Cargo.toml')) return {command: 'cargo run --quiet', label: 'cargo run'};
  if (has('package.json')) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
      const s = pkg.scripts || {};
      if (s.start && !/vite|next|nuxt|webpack|serve|react-scripts|astro|http-server|nodemon/i.test(s.start)) return {command: 'npm start --silent', label: 'npm start'};
      // Solo rutas simples: un package.json ajeno no puede colar otros comandos
      if (typeof pkg.main === 'string' && /^[\w./-]+$/.test(pkg.main) && !pkg.main.split('/').includes('..') && has(pkg.main)) return {command: 'node ' + pkg.main, label: 'node ' + pkg.main};
    } catch {}
    for (const f of ['index.js', 'main.js', 'src/index.js']) if (has(f)) return {command: 'node ' + f, label: 'node ' + f};
  }
  for (const f of ['main.sh', 'run.sh']) if (has(f)) return {command: 'bash ' + f, label: 'bash ' + f};
  return null;
}

/** Ejecuta el comando unos segundos (sin entrada del teclado) y devuelve lo que pasó. */
async function run(root, command, {timeoutMs = 15000} = {}) {
  const env = buildEnv({CI: '1', PYTHONUNBUFFERED: '1', FORCE_COLOR: '0', NO_COLOR: '1', TERM: 'dumb'});
  const t0 = Date.now();
  const r = process.platform === 'win32'
    ? await runProcess('cmd', ['/d', '/s', '/c', command], {cwd: root, env, timeout: timeoutMs, input: '', maxBuffer: 200000})
    : await runProcess('sh', ['-c', command], {cwd: root, env, timeout: timeoutMs, input: '', maxBuffer: 200000});
  const output = ((r.stdout || '') + (r.stderr ? (r.stdout ? '\n' : '') + r.stderr : '')).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const lines = output.split('\n');
  const issues = [];
  lines.forEach((l, i) => { if (ISSUE_RE.test(l) && issues.length < 8) issues.push({kind: 'Salida', text: (l.trim() + (lines[i + 1] && /^\s+/.test(lines[i + 1]) ? ' ' + lines[i + 1].trim() : '')).slice(0, 300)}); });
  const failed = !r.timedOut && r.code !== 0 && r.code !== null;
  if (failed && !issues.length) issues.push({kind: 'Salida', text: 'Terminó con código ' + r.code});
  return {command, code: r.code, timedOut: !!r.timedOut, ms: Date.now() - t0, output: output.slice(-8000), issues, ok: !failed && !issues.length};
}

module.exports = {detectCommand, run};
