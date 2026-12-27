#!/usr/bin/env node
'use strict';
// Ejecuta todas las pruebas de Arkon.
// Cada carpeta de test/suites/ es un escenario completo: un proyecto git de prueba,
// CLIs falsos (claude, codex, grok, gh) en bin/ y un módulo `vscode` simulado en mock/.
// Uso: npm test            → todas las suites
//      npm test -- team    → solo las suites o archivos cuyo nombre contenga "team"
const {spawnSync} = require('child_process');
const fs = require('fs');
const path = require('path');

// ARKON_ROOT permite probar un paquete .vsix ya extraído en lugar del código fuente.
const ROOT = process.env.ARKON_ROOT ? path.resolve(process.env.ARKON_ROOT) : path.resolve(__dirname, '..');
const SUITES = path.join(__dirname, 'suites');
const filter = process.argv[2] || '';
const isWin = process.platform === 'win32';
const win = isWin ? require('./windows') : null;
const BASH = win ? win.BASH : 'bash';
if (win) Object.assign(process.env, win.env());

let pass = 0, fail = 0;
const failures = [];
const started = Date.now();

// 1) Pruebas unitarias (node:test), segundos.
if (!filter || 'unit'.includes(filter)) {
  const u = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...fs.readdirSync(path.join(__dirname, 'unit')).filter(f => f.endsWith('.test.js')).map(f => path.join(__dirname, 'unit', f))], {encoding: 'utf8'});
  const out = u.stdout + u.stderr;
  const p = +((out.match(/^# pass (\d+)/m) || [])[1] || 0), f = +((out.match(/^# fail (\d+)/m) || [])[1] || 0);
  pass += p; fail += f;
  out.split('\n').filter(l => l.startsWith('not ok')).forEach(l => failures.push('unit: ' + l));
  console.log(`${f || !p ? '✗' : '✓'} unit  ${p} ok${f ? ', ' + f + ' fallaron' : ''}`);
}

// 2) Escenarios completos con VS Code simulado y CLIs falsos.

for (const suite of fs.readdirSync(SUITES).sort()) {
  const dir = path.join(SUITES, suite);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
  const wanted = files.filter(f => !filter || suite.includes(filter) || f.includes(filter));
  if (!wanted.length) continue;
  const made = win ? win.shims(path.join(dir, 'bin')) : [];
  for (const file of wanted) {
    // Cada archivo empieza desde un proyecto limpio.
    const setup = spawnSync(BASH, ['setup.sh'], {cwd: dir, encoding: 'utf8'});
    if (setup.status !== 0) { fail++; failures.push(`${suite}/${file}: setup.sh falló\n${setup.stderr}`); continue; }
    const env = {ARKON_NO_MOTOR: '1', ...process.env, ARKON_ROOT: ROOT, PROJ: path.join(dir, 'proj'), PATH: path.join(dir, 'bin') + path.delimiter + process.env.PATH};
    if (fs.existsSync(path.join(dir, 'home'))) env.HOME = path.join(dir, 'home');
    if (win) { env.HOME = fs.existsSync(path.join(dir, 'home')) ? env.HOME : process.env.USERPROFILE; env.ARKON_TEST_PRELOAD = '1'; for (const k of Object.keys(env)) if (k !== 'PATH' && k.toUpperCase() === 'PATH') delete env[k]; }
    const t0 = Date.now();
    const runOnce = () => {
      const r = spawnSync(process.execPath, [...(win ? ['--require', path.join(__dirname, 'windows.js')] : []), file], {cwd: dir, env, encoding: 'utf8', timeout: 300000});
      const out = (r.stdout || '') + (r.stderr || '');
      return {r, out, p: (out.match(/^PASS /gm) || []).length, f: (out.match(/^FAIL /gm) || []).length};
    };
    let res = runOnce();
    if (res.f || res.r.status !== 0) {
      // Un fallo puede ser por lentitud de la máquina: se repite una vez desde un proyecto limpio.
      const firstFails = res.out.split('\n').filter(l => l.startsWith('FAIL ')).map(l => l.slice(5));
      if (process.env.CI) console.log('::group::primer intento de ' + file + '\n' + res.out.slice(-14000) + '\n::endgroup::');
      if (win) win.killLeftovers(t0);
      spawnSync(BASH, ['setup.sh'], {cwd: dir, encoding: 'utf8'});
      const again = runOnce();
      if (!again.f && again.r.status === 0) {
        console.log(`  ⚠ ${suite}/${file}: falló al primer intento y pasó al segundo (inestable): ${firstFails.join('; ') || 'sin detalle'}`);
      }
      res = again;
    }
    if (win) win.killLeftovers(t0);
    const {r, out, p, f} = res;
    pass += p; fail += f;
    const broken = r.status !== 0 && !f;
    if (broken || p === 0) { fail++; failures.push(`${suite}/${file}: no terminó correctamente (código ${r.status})\n${out.split('\n').slice(-12).join('\n')}`); }
    if ((broken || f || p === 0) && process.env.CI) console.log('::group::salida de ' + file + '\n' + out.slice(-14000) + '\n::endgroup::');
    out.split('\n').filter(l => l.startsWith('FAIL ')).forEach(l => failures.push(`${suite}/${file}: ${l.slice(5)}`));
    console.log(`${f || broken || p === 0 ? '✗' : '✓'} ${suite}/${file}  ${p} ok${f ? ', ' + f + ' fallaron' : ''}  (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  // Limpia lo que genera setup.sh para no dejar basura en el repositorio.
  for (const f of made) fs.rmSync(f, {force: true});
  for (const junk of ['proj', 'remote.git', 'home']) { try { fs.rmSync(path.join(dir, junk), {recursive: true, force: true, maxRetries: 5, retryDelay: 300}); } catch (e) { console.log('  no se pudo borrar ' + junk + ': ' + e.code); } }
}

console.log(`\n${pass} pruebas correctas, ${fail} con fallos — ${((Date.now() - started) / 1000).toFixed(0)}s`);
if (failures.length) { console.log('\nFallos:\n- ' + failures.join('\n- ')); process.exit(1); }
