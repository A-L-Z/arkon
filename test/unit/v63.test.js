'use strict';
// 6.3: revisión de PRs, ACP y predicción de la siguiente edición (piezas sin editor).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const pr = require('../../lib/prreview');
const acp = require('../../lib/acp');
const ne = require('../../lib/nextedit');

test('PR: diff con números de línea y comentarios solo en líneas del diff', () => {
  const patch = '@@ -10,3 +10,4 @@ function x() {\n a\n-b\n+B\n+c\n d\n\\ No newline at end of file';
  const rows = pr.parsePatch(patch);
  assert.deepStrictEqual(rows.map(r => r.t + (r.newLine || '')), ['hunk', 'ctx10', 'del', 'add11', 'add12', 'ctx13']);
  assert.deepStrictEqual([...pr.commentableLines(patch)], [10, 11, 12, 13]);
  const r = pr.parseReview('ok {"resumen":"r","veredicto":"raro","comentarios":[{"archivo":"./a.js","linea":11,"gravedad":"alta","comentario":"mal"},{"archivo":"a.js","linea":99,"comentario":"fuera"},{"linea":1}]}', [{filename: 'a.js', patch}]);
  assert.deepStrictEqual(r.comments.map(c => c.path + ':' + c.line + ':' + c.sev), ['a.js:11:alta']);
  assert.strictEqual(r.general.length, 1);
  assert.strictEqual(r.verdict, 'cambios', 'con algo grave, pide cambios');
  assert.ok(/a\.js:99/.test(pr.reviewBody('Resumen', r.general)));
  const ai = pr.diffForAi([{filename: '.env', patch: '@@ -0,0 +1 @@\n+K=1'}, {filename: 'a.js', patch: '@@ -1 +1 @@\n-x\n+const token = "ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";'}], 60000, f => /\.env/.test(f));
  assert.ok(!/\.env/.test(ai) && !/ghp_/.test(ai) && /### a\.js/.test(ai));
});

test('ACP: rutas solo dentro del proyecto y sin archivos de claves; permisos', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-acp-'));
  fs.mkdirSync(path.join(root, 'src'));
  assert.strictEqual(acp.safePath(root, 'src/a.js'), path.join(root, 'src/a.js'));
  assert.strictEqual(acp.safePath(root, path.join(root, 'src/a.js')), path.join(root, 'src/a.js'));
  assert.strictEqual(acp.safePath(root, '../x'), null);
  assert.strictEqual(acp.safePath(root, '/etc/passwd'), null);
  assert.strictEqual(acp.safePath(root, '.env.local'), null);
  assert.strictEqual(acp.safePath(root, '.git/config'), null);
  // Carpeta real fuera del proyecto (en Windows no existe /etc)
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-fuera-'));
  fs.writeFileSync(path.join(fuera, 'passwd'), 'x');
  fs.symlinkSync(fuera, path.join(root, 'enlace'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.strictEqual(acp.safePath(root, 'enlace/passwd'), null, 'un enlace no sirve para salirse');
  const opts = [{optionId: 'a', kind: 'allow_once'}, {optionId: 'aa', kind: 'allow_always'}, {optionId: 'r', kind: 'reject_once'}];
  assert.strictEqual(acp.pickPermission({toolCall: {kind: 'edit'}, options: opts}, {allowExecute: false}).outcome.optionId, 'a', 'nunca «siempre», solo una vez');
  assert.strictEqual(acp.pickPermission({toolCall: {kind: 'execute'}, options: opts}, {allowExecute: false}).outcome.optionId, 'r');
  assert.strictEqual(acp.pickPermission({toolCall: {kind: 'execute'}, options: opts}, {allowExecute: true}).outcome.optionId, 'a');
  assert.strictEqual(acp.pickPermission({toolCall: {kind: 'delete'}, options: [{optionId: 'a', kind: 'allow_once'}]}, {allowExecute: false}).outcome.outcome, 'cancelled');
  assert.ok(acp.PRESETS.some(p => p.name === 'Gemini CLI'));
});

test('siguiente edición: seguir un cambio de nombre y validar lo que propone la IA', () => {
  assert.deepStrictEqual(ne.wordChange('const total = 1;', 'const subtotal = 1;'), {from: 'total', to: 'subtotal'});
  assert.deepStrictEqual(ne.wordChange('fetchUser(id)', 'fetchCliente(id)'), {from: 'fetchUser', to: 'fetchCliente'});
  assert.strictEqual(ne.wordChange('a + b', 'a - b'), null, 'cambiar un signo no es un cambio de nombre');
  assert.strictEqual(ne.wordChange('x', 'xy'), null, 'nombres de una letra no');
  const lines = ['let total = 0;', 'for (const p of lista) total += p;', 'return totales + total;'];
  const p1 = ne.nextRename(lines, 0, {from: 'total', to: 'subtotal'});
  assert.deepStrictEqual([p1.line, p1.col], [1, 23]);
  const lines2 = lines.slice(); lines2[1] = 'for (const p of lista) subtotal += p;';
  const p2 = ne.nextRename(lines2, 1, {from: 'total', to: 'subtotal'});
  assert.deepStrictEqual([p2.line, p2.col], [2, 17], 'salta «totales» (otra palabra)');
  assert.strictEqual(ne.nextRename(['nada'], 0, {from: 'total', to: 'x'}), null);
  const L = ['function a() {', '  return 1;', '}'];
  assert.deepStrictEqual(ne.parse('{"linea": 2, "antes": "return 1;", "despues": "return 2;"}', L), {line: 1, before: '  return 1;', after: '  return 2;'});
  assert.strictEqual(ne.parse('{"linea": 2, "antes": "no existe", "despues": "x"}', L), null);
  assert.strictEqual(ne.parse('{"linea": 0}', L), null);
});

test('servidores: netstat de Windows en cualquier idioma y servidores que solo escuchan en IPv6', async () => {
  const servers = require('../../lib/servers');
  const out = '\r\n  TCP    0.0.0.0:135       0.0.0.0:0          LISTENING       996\r\n  TCP    127.0.0.1:49700   127.0.0.1:5000     ESTABLISHED     10\r\n  TCP    [::1]:5173        [::]:0             ESCUCHANDO      77\r\n';
  assert.deepEqual([...servers.parseNetstat(out)], [135, 5173]);
  const srv = require('net').createServer();
  const listening = await new Promise(r => { srv.once('error', () => r(false)); srv.listen(0, '::1', () => r(true)); });
  if (listening) { assert.equal(await servers.isOpen(srv.address().port), true); srv.close(); }
});

test('git: espera si otro programa tiene bloqueado el repositorio', async () => {
  const {exec, samePath} = require('../../lib/util');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-lock-'));
  await exec('git', ['init', '-q'], dir);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
  const lock = path.join(dir, '.git', 'index.lock');
  fs.writeFileSync(lock, ''); setTimeout(() => fs.unlinkSync(lock), 400);
  await exec('git', ['add', '-A'], dir);
  assert.match((await exec('git', ['status', '--porcelain'], dir)).stdout, /^A {2}a\.txt/);
  assert.equal(samePath((await exec('git', ['rev-parse', '--show-toplevel'], dir)).stdout.trim(), fs.realpathSync.native(dir)), true);
  fs.rmSync(dir, {recursive: true, force: true});
});
