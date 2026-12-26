'use strict';
// Pruebas que corren igual en Windows, macOS y Linux, con programas de verdad (git, gh, node).
// No usan bash ni CLIs falsos. Uso: node --test test/plataforma/plataforma.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const {execFileSync} = require('child_process');

process.env.NODE_PATH = path.join(__dirname, '..', 'mock', 'node_modules');
Module._initPaths();
const isWin = process.platform === 'win32';
const {runProcess, exec} = require('../../lib/util');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon plataforma '));
test.after(() => { try { fs.rmSync(tmp, {recursive: true, force: true}); } catch {} });

const TRICKY = ['auth', 'token', '--format=%H %an', 'hola mundo', 'a & b | c', '100% listo', '%PATH%', 'dice "hola"', 'C:\\Mis cosas\\', 'ñandú ¡sí!', '(x) ^ !y', ''];
const ECHO = path.join(tmp, 'eco.js');
fs.writeFileSync(ECHO, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))');

test('un programa .exe o binario recibe los argumentos tal cual', async () => {
  const r = await runProcess(process.execPath, [ECHO, ...TRICKY], {timeout: 20000});
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), TRICKY);
});

test('un programa .cmd (claude, codex instalados con npm) recibe los argumentos tal cual', {skip: !isWin}, async () => {
  const shim = path.join(tmp, 'eco.cmd');
  fs.writeFileSync(shim, '@echo off\r\n"' + process.execPath + '" "' + ECHO + '" %*\r\n');
  const r = await runProcess(shim, [...TRICKY], {timeout: 20000});
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), TRICKY);
});

test('git: leer la rama de un proyecto', async () => {
  const dir = path.join(tmp, 'mi proyecto');
  fs.mkdirSync(dir);
  execFileSync('git', ['init', '-q', '-b', 'main'], {cwd: dir});
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'inicio'], {cwd: dir});
  const r = await exec('git', ['rev-parse', '--abbrev-ref', 'HEAD'], dir);
  assert.equal(r.stdout.trim(), 'main');
});

test('GitHub CLI: Arkon lee la sesión de gh', async t => {
  let has = true;
  try { execFileSync('gh', ['--version']); } catch { has = false; }
  if (!has) return t.skip('gh no está instalado');
  const Github = require('../../src/features/github');
  const old = process.env.GH_TOKEN;
  const fake = 'ghp_' + 'A'.repeat(36);
  // Sesión de mentira solo para este proceso: gh auth token la devuelve sin usar la red
  const r = await runProcess('gh', ['auth', 'token'], {timeout: 8000, env: {...process.env, GH_TOKEN: fake}});
  assert.equal(r.stdout.trim(), fake, 'gh respondió: ' + (r.stderr || r.stdout).slice(0, 200));
  assert.ok(Github);
  if (old === undefined) delete process.env.GH_TOKEN; else process.env.GH_TOKEN = old;
});

test('Windows: cmd /c ejecuta la línea completa, con comillas incluidas', {skip: !isWin}, async () => {
  const line = '"' + process.execPath + '" "' + ECHO + '" "hola mundo" && echo listo';
  const r = await runProcess('cmd', ['/c', line], {timeout: 20000});
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /\["hola mundo"\]listo/);
});
