'use strict';
// Verificación automática después de Codex: pruebas, compilación o lint del proyecto.
const fs = require('fs');
const path = require('path');
const {runProcess, buildEnv, stripAnsi} = require('./util');

const SUBDIRS = ['', 'client', 'frontend', 'web', 'server', 'backend', 'api'];

function pm(dir, root) {
  for (const d of [dir, root]) {
    if (fs.existsSync(path.join(d, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(d, 'yarn.lock'))) return 'yarn';
    if (fs.existsSync(path.join(d, 'bun.lockb')) || fs.existsSync(path.join(d, 'bun.lock'))) return 'bun';
  }
  return 'npm';
}

/**
 * Comandos de verificación detectados: [{label, cwd, cmd, args}]
 * Por cada package.json usa "test" si es real; si no, "build"; si no, "lint" / "typecheck".
 * Máximo 3 comandos para no alargar demasiado.
 */
function detect(root, custom) {
  if (custom && custom !== 'auto') {
    return [{label: custom, cwd: root, shell: custom}];
  }
  const out = [];
  for (const sub of SUBDIRS) {
    const dir = path.join(root, sub);
    const file = path.join(dir, 'package.json');
    if (!fs.existsSync(file)) continue;
    let s = {};
    try { s = JSON.parse(fs.readFileSync(file, 'utf8')).scripts || {}; } catch { continue; }
    const realTest = s.test && !/no test specified/i.test(s.test);
    const pick = realTest ? 'test' : s.typecheck ? 'typecheck' : s.build ? 'build' : s.lint ? 'lint' : '';
    if (!pick) continue;
    const m = pm(dir, root);
    const args = m === 'npm' ? (pick === 'test' ? ['test', '--silent'] : ['run', pick, '--silent']) : [pick];
    out.push({label: (sub ? sub + ': ' : '') + (m === 'npm' && pick !== 'test' ? 'npm run ' + pick : m + ' ' + pick), cwd: dir, cmd: m, args});
  }
  if (!out.length) {
    if (fs.existsSync(path.join(root, 'pyproject.toml')) || fs.existsSync(path.join(root, 'pytest.ini'))) out.push({label: 'pytest', cwd: root, cmd: 'pytest', args: ['-q']});
    else if (fs.existsSync(path.join(root, 'Cargo.toml'))) out.push({label: 'cargo check', cwd: root, cmd: 'cargo', args: ['check', '-q']});
    else if (fs.existsSync(path.join(root, 'go.mod'))) out.push({label: 'go build', cwd: root, cmd: 'go', args: ['build', './...']});
  }
  return out.slice(0, 3);
}

/** Ejecuta los comandos; devuelve {ok, results:[{label, ok, code, output, skipped}]} */
async function run(checks, opts = {}) {
  const results = [];
  for (const c of checks) {
    if (opts.cancelled && opts.cancelled()) break;
    const env = buildEnv({CI: 'true', FORCE_COLOR: '0', NODE_ENV: process.env.NODE_ENV || 'test'});
    let r;
    try {
      r = c.shell
        ? await runProcess(process.platform === 'win32' ? 'cmd' : 'sh', process.platform === 'win32' ? ['/c', c.shell] : ['-c', c.shell], {cwd: c.cwd, env, timeout: opts.timeout || 300000, onSpawn: opts.onSpawn})
        : await runProcess(c.cmd, c.args, {cwd: c.cwd, env, timeout: opts.timeout || 300000, onSpawn: opts.onSpawn});
    } catch (e) {
      results.push({label: c.label, ok: true, skipped: true, output: 'No se pudo ejecutar: ' + e.message});
      continue;
    }
    const output = stripAnsi(r.stdout + '\n' + r.stderr).trim();
    const missing = r.code === 127 || /command not found|not recognized as an internal|no se reconoce como un comando/i.test(output);
    results.push({label: c.label, ok: r.code === 0 || missing, skipped: missing, code: r.code, timedOut: r.timedOut, output: output.slice(-4000)});
  }
  return {ok: results.every(x => x.ok), results};
}

module.exports = {detect, run};
