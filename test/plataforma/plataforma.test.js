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

test('un programa que no está instalado da ENOENT en todos los sistemas', async () => {
  await assert.rejects(runProcess('arkon-no-existe', ['--version']), {code: 'ENOENT'});
});

test('Windows: el PATH siempre se lee como PATH, aunque el sistema lo llame Path', () => {
  const {buildEnv} = require('../../lib/util');
  const env = buildEnv();
  assert.ok(env.PATH.length > 0);
  assert.equal(Object.keys(env).filter(k => k.toUpperCase() === 'PATH').length, 1);
});

test('tarea en paralelo: aplica los cambios y al borrar la copia no toca tus dependencias', async () => {
  const wt = require('../../lib/worktree');
  const home = path.join(tmp, 'casa'), dir = path.join(tmp, 'proyecto paralelo');
  fs.mkdirSync(home); fs.mkdirSync(path.join(dir, 'node_modules', 'paquete'), {recursive: true});
  const old = process.env.ARKON_HOME_OVERRIDE; process.env.ARKON_HOME_OVERRIDE = home;
  try {
    const dep = path.join(dir, 'node_modules', 'paquete', 'index.js');
    const eol = isWin ? '\r\n' : '\n';
    fs.writeFileSync(dep, 'module.exports = 1;\n'); fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
    fs.writeFileSync(path.join(dir, 'app.js'), ['uno', 'dos', 'tres', ''].join(eol));
    const g = (...a) => execFileSync('git', a, {cwd: dir, stdio: 'pipe'});
    g('init', '-q', '-b', 'main'); g('config', 'core.autocrlf', String(isWin)); g('add', '-A'); g('-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'inicio');
    const c = await wt.create(dir, 'prueba');
    assert.ok(fs.existsSync(path.join(c.dir, 'node_modules', 'paquete', 'index.js')), 'la copia usa las dependencias del proyecto');
    fs.writeFileSync(path.join(c.dir, 'app.js'), ['uno', 'DOS', 'tres', ''].join(eol));
    const r = await wt.apply(c.top, c.dir, c.base);
    assert.equal(r.applied, true, r.error);
    assert.equal(fs.readFileSync(path.join(dir, 'app.js'), 'utf8').replace(/\r/g, ''), 'uno\nDOS\ntres\n');
    await wt.remove(c.top, c.dir, c.branch);
    assert.ok(!fs.existsSync(c.dir), 'la copia se borró');
    assert.ok(fs.existsSync(dep), 'node_modules del proyecto sigue completo');
  } finally { if (old === undefined) delete process.env.ARKON_HOME_OVERRIDE; else process.env.ARKON_HOME_OVERRIDE = old; }
});

test('actualizador: espera a que se cierre el editor e instala, también con acentos en la ruta', async () => {
  const {scheduleInstall} = require('../../src/updater');
  const dir = path.join(tmp, 'José Ñandú'); fs.mkdirSync(dir);
  const marca = path.join(tmp, 'instalado.txt');
  const editor = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},3000)'], {stdio: 'ignore'});
  const old = process.env.VSCODE_PID; process.env.VSCODE_PID = String(editor.pid);
  try {
    const nuevo = path.join(tmp, 'version nueva');
    if (isWin) {
      // Un .exe de verdad (node) que deja una marca cuando recibe las opciones del instalador
      const setup = path.join(dir, 'instalador.exe'), aviso = path.join(tmp, 'aviso.js');
      fs.copyFileSync(process.execPath, setup);
      fs.writeFileSync(aviso, 'if (process.argv.includes("/SILENT") || /SILENT/.test(process.argv.join(" "))) require("fs").writeFileSync(' + JSON.stringify(marca) + ', process.argv.join(" ") + " " + (process.env.ELECTRON_RUN_AS_NODE || ""))');
      const opts = process.env.NODE_OPTIONS;
      process.env.NODE_OPTIONS = '--require "' + aviso.replace(/\\/g, '/') + '"';
      try { scheduleInstall({platform: 'win32'}, setup); } finally { if (opts === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = opts; }
    } else if (process.platform === 'darwin') {
      const app = path.join(nuevo, 'Arkon.app'); fs.mkdirSync(app, {recursive: true}); fs.writeFileSync(path.join(app, 'v'), 'nueva');
      const bundle = path.join(tmp, 'Aplicaciones', 'Arkon.app'); fs.mkdirSync(bundle, {recursive: true}); fs.writeFileSync(path.join(bundle, 'v'), 'vieja');
      execFileSync('ditto', ['-c', '-k', '--keepParent', app, path.join(dir, 'a.zip')]);
      scheduleInstall({platform: 'darwin', bundle}, path.join(dir, 'a.zip'));
    } else {
      fs.mkdirSync(nuevo); fs.writeFileSync(path.join(nuevo, 'v'), 'nueva');
      const dest = path.join(tmp, 'arkon-editor'); fs.mkdirSync(dest); fs.writeFileSync(path.join(dest, 'v'), 'vieja');
      execFileSync('tar', ['-czf', path.join(dir, 'a.tar.gz'), '-C', nuevo, '.']);
      scheduleInstall({platform: 'linux', dest, launch: '/bin/true'}, path.join(dir, 'a.tar.gz'));
    }
    const listo = () => { try { return isWin ? /SILENT/.test(fs.readFileSync(marca, 'utf8')) : fs.readFileSync(process.platform === 'darwin' ? path.join(tmp, 'Aplicaciones', 'Arkon.app', 'v') : path.join(tmp, 'arkon-editor', 'v'), 'utf8') === 'nueva'; } catch { return false; } };
    await new Promise(r => setTimeout(r, 1000));
    assert.equal(listo(), false, 'no instala con el editor abierto');
    for (let i = 0; i < 60 && !listo(); i++) await new Promise(r => setTimeout(r, 500));
    assert.equal(listo(), true, 'instala al cerrarse. Archivos: ' + fs.readdirSync(tmp).join(', '));
  } finally { if (old === undefined) delete process.env.VSCODE_PID; else process.env.VSCODE_PID = old; }
});
