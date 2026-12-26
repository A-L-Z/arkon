'use strict';
// Pruebas unitarias rápidas de las piezas que protegen al usuario (secretos, archivos, rutas)
// y de las decisiones que ahorran tokens (clasificación de tareas).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

process.env.NODE_PATH = path.join(__dirname, '..', 'mock', 'node_modules');
Module._initPaths();

const lib = name => require(path.join(__dirname, '..', '..', 'lib', name));
const {redact} = lib('secrets');
const docs = lib('docs');
const mentions = lib('mentions');
const router = lib('router');
const errors = lib('errors');
const {slug} = lib('util');

test('secretos: se ocultan claves de Anthropic, OpenAI, GitHub, AWS y Stripe', () => {
  const src = [
    'ANTHROPIC_API_KEY=sk-ant-api03-abcdefghijklmnopqrstuvwxyz',
    'const openai = "sk-proj-ABCDEFGHIJKLMNOPQRSTUV";',
    'token: ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123',
    'aws AKIAABCDEFGHIJKLMNOP',
    'stripe sk_live_ABCDEFGHIJKLMNOPQRST',
    'db = "postgres://admin:superclave123@localhost/app"'
  ].join('\n');
  const {text, count} = redact(src);
  assert.ok(count >= 6, 'debe ocultar al menos 6 secretos, ocultó ' + count);
  for (const leak of ['sk-ant-api03', 'sk-proj-ABC', 'ghp_ABC', 'AKIAABCD', 'sk_live_ABC', 'superclave123']) assert.ok(!text.includes(leak), 'se filtró ' + leak);
  assert.ok(text.includes('ANTHROPIC_API_KEY='), 'conserva el nombre de la variable');
});

test('secretos: una clave privada completa se reemplaza', () => {
  const {text} = redact('-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nabc\n-----END RSA PRIVATE KEY-----');
  assert.equal(text, '[CLAVE PRIVADA OCULTA]');
});

test('secretos: no toca referencias a variables de entorno', () => {
  const s = 'const apiKey = "process.env.API_KEY";\nconst password = "${PASSWORD}";';
  assert.equal(redact(s).text, s);
});

test('adjuntos: .env y llaves se bloquean, .env.example no', () => {
  for (const n of ['.env', 'config/.env', '.env.local', 'server.pem', 'id_rsa', 'cert.p12']) assert.equal(docs.kindOf(n, '').kind, 'blocked', n);
  assert.equal(docs.kindOf('.env.example', 'text/plain').kind, 'doc');
  assert.equal(docs.kindOf('foto.png', 'image/png').kind, 'image');
  assert.equal(docs.kindOf('requisitos.pdf', 'application/pdf').kind, 'doc');
});

test('menciones: no se puede salir del proyecto con ../', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-unit-'));
  fs.writeFileSync(path.join(root, 'a.js'), 'x');
  const outside = path.join(path.dirname(root), 'fuera-' + path.basename(root) + '.txt');
  fs.writeFileSync(outside, 'secreto');
  try {
    const found = mentions.parse('revisa @../' + path.basename(outside) + ' y @a.js', root);
    assert.deepEqual(found.map(m => m.value), ['a.js']);
    const res = mentions.resolve([{kind: 'file', value: '../' + path.basename(outside)}], root, 5000);
    assert.ok(!res.text.includes('secreto'), 'no debe leer archivos fuera del proyecto');
  } finally { fs.rmSync(root, {recursive: true, force: true}); fs.rmSync(outside, {force: true}); }
});

test('menciones: .env nunca aparece en las sugerencias', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-unit-'));
  fs.writeFileSync(path.join(root, '.env'), 'TOKEN=1');
  fs.writeFileSync(path.join(root, 'env.js'), 'x');
  try {
    const items = await mentions.suggest('env', root);
    assert.ok(items.some(i => i.value === 'env.js'));
    assert.ok(!items.some(i => i.value === '.env'));
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('ruteo: tareas pequeñas y grandes se distinguen', () => {
  assert.equal(router.classify('cambia el color del botón').size, 'small');
  assert.equal(router.classify('refactoriza la arquitectura del sistema de pagos y migra la base de datos, además agrega pruebas y también documenta el módulo').size, 'large');
});

test('errores: se explican en español con acciones', () => {
  const e = errors.explain('Author identity unknown\n*** Please tell me who you are.');
  assert.ok(e && e.title, 'debe reconocer el error de identidad de git');
  assert.equal(errors.explain('algo totalmente desconocido xyz'), null);
});

test('util: slug genera nombres de rama válidos', () => {
  const s = slug('Agregar botón de Exportar a Excel!!');
  assert.match(s, /^[a-z0-9-]+$/);
});

test('menciones: carpetas vecinas con nombre parecido no cuentan como el proyecto', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-unit-'));
  const root = path.join(base, 'app'), twin = path.join(base, 'app-secretos');
  fs.mkdirSync(root); fs.mkdirSync(twin); fs.writeFileSync(path.join(twin, 'x.txt'), 'secreto');
  try {
    assert.equal(mentions.inside(root, path.join(twin, 'x.txt')), false);
    assert.equal(mentions.parse('@../app-secretos/x.txt', root).length, 0);
  } finally { fs.rmSync(base, {recursive: true, force: true}); }
});

test('menciones: @.env y llaves nunca se leen aunque se escriban a mano', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-unit-'));
  fs.writeFileSync(path.join(root, '.env'), 'TOKEN=abc');
  fs.writeFileSync(path.join(root, 'server.key'), 'k');
  fs.writeFileSync(path.join(root, '.env.example'), 'TOKEN=');
  try {
    assert.deepEqual(mentions.parse('@.env @server.key @.env.example', root).map(m => m.value), ['.env.example']);
    assert.equal(mentions.resolve([{kind: 'file', value: '.env'}], root, 5000).text, '');
  } finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('menciones: "@../" no lista la carpeta de arriba', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-unit-'));
  try { assert.equal((await mentions.suggest('../', root)).length, 0); }
  finally { fs.rmSync(root, {recursive: true, force: true}); }
});

test('Windows: los argumentos no pueden ejecutar comandos extra en cmd.exe', () => {
  const {winQuoteArg, winCommandLine} = lib('util');
  const q = winQuoteArg('hola & del /q * | calc "x"');
  // Todo metacarácter queda escapado con ^ y el texto va entre comillas
  assert.ok(!/(^|[^^])[&|<>]/.test(q), q);
  assert.equal(winQuoteArg('línea 1\nlínea 2').includes('\n'), false);
  assert.equal(winCommandLine("codex", ["exec", "-"]), "codex ^^^\"exec^^^\" ^^^\"-^^^\"");
});

test('package.json: los comandos solo se configuran en Ajustes de usuario, no en el repositorio', () => {
  const pkg = require('../../package.json');
  const props = pkg.contributes.configuration.properties || pkg.contributes.configuration[0].properties;
  for (const k of ['duoAI.claudeCommand', 'duoAI.codexCommand', 'duoAI.grokCommand', 'duoAI.customAgents', 'duoAI.verifyCommand']) assert.equal(props[k].scope, 'machine', k);
  assert.equal(pkg.capabilities.untrustedWorkspaces.supported, false);
});

test('migración: al cambiar de identificador se copian historial y memoria, sin borrar lo anterior', () => {
  const {migrateStorage} = require('../../src/migrate');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-gs-'));
  const old = path.join(base, 'local-duo.duo-ai-local'), cur = path.join(base, 'mialias.arkon');
  fs.mkdirSync(path.join(old, 'projects'), {recursive: true});
  fs.writeFileSync(path.join(old, 'projects', 'abc.json'), '{"messages":[]}');
  fs.mkdirSync(path.join(base, 'otra.extension'));
  fs.writeFileSync(path.join(base, 'otra.extension', 'x'), 'no tocar');
  try {
    assert.equal(migrateStorage(cur), old);
    assert.equal(fs.readFileSync(path.join(cur, 'projects', 'abc.json'), 'utf8'), '{"messages":[]}');
    assert.ok(fs.existsSync(path.join(old, 'projects', 'abc.json')), 'no borra la carpeta antigua');
    assert.equal(migrateStorage(cur), null, 'no vuelve a copiar si ya hay datos');
  } finally { fs.rmSync(base, {recursive: true, force: true}); }
});

test('voz: si el ejecutable perdió el permiso de ejecución, usa una copia ejecutable', {skip: process.platform === 'win32' && 'Windows no usa permiso de ejecución'}, () => {
  const voice = lib('voice');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-voz-'));
  const bin = path.join(base, 'whisper-cli');
  fs.writeFileSync(bin, '#!/bin/sh\necho hola\n', {mode: 0o644});
  try {
    const exe = voice.ensureExecutable(bin, path.join(base, 'store'));
    assert.notEqual(exe, bin);
    fs.accessSync(exe, fs.constants.X_OK);
    fs.chmodSync(bin, 0o755);
    assert.equal(voice.ensureExecutable(bin, path.join(base, 'store')), bin);
  } finally { fs.rmSync(base, {recursive: true, force: true}); }
});

test('voz: valida el modelo por su marca "ggml" y su tamaño', () => {
  const voice = lib('voice');
  const f = path.join(os.tmpdir(), 'arkon-modelo-' + process.pid + '.bin');
  try {
    fs.writeFileSync(f, Buffer.alloc(1024));
    assert.equal(voice.isValidModel(f), false, 'demasiado pequeño');
    const b = Buffer.alloc(11 * 1024 * 1024); fs.writeFileSync(f, b);
    assert.equal(voice.isValidModel(f), false, 'sin la marca ggml');
    b.writeUInt32LE(0x67676d6c, 0); fs.writeFileSync(f, b);
    assert.equal(voice.isValidModel(f), true);
  } finally { fs.rmSync(f, {force: true}); }
});
