'use strict';
// "A la par con GitHub": estado adelantado/atrasado, subir un proyecto local, traer y enviar.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-sync-'));
const gcfg = path.join(tmp, 'gitconfig');
fs.writeFileSync(gcfg, '[user]\n\tname = Prueba\n\temail = prueba@example.com\n[init]\n\tdefaultBranch = main\n');
process.env.GIT_CONFIG_GLOBAL = gcfg;
process.env.GIT_CONFIG_NOSYSTEM = '1';
const sync = require('../../lib/gitsync');
const g = (cwd, ...args) => execFileSync('git', args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();

test('githubFull y summary', () => {
  assert.strictEqual(sync.githubFull('https://github.com/A-L-Z/arkon.git'), 'A-L-Z/arkon');
  assert.strictEqual(sync.githubFull('git@github.com:A-L-Z/arkon.git'), 'A-L-Z/arkon');
  assert.strictEqual(sync.githubFull('https://gitlab.com/a/b.git'), '');
  assert.strictEqual(sync.summary({git: false}).state, 'local');
  assert.strictEqual(sync.summary({git: true, remote: 'x', upstream: 'origin/main', ahead: 2, behind: 0}).state, 'ahead');
  assert.strictEqual(sync.summary({git: true, remote: 'x', upstream: 'origin/main', ahead: 1, behind: 3}).state, 'diverged');
  assert.strictEqual(sync.summary({git: true, remote: 'x', upstream: 'origin/main', ahead: 0, behind: 0}).state, 'synced');
});

test('ensureGitignore agrega .env sin borrar lo tuyo', () => {
  const d = fs.mkdtempSync(path.join(tmp, 'gi-'));
  fs.writeFileSync(path.join(d, '.gitignore'), 'mis-cosas/\n.env\n');
  assert.ok(sync.ensureGitignore(d));
  const txt = fs.readFileSync(path.join(d, '.gitignore'), 'utf8');
  assert.ok(txt.startsWith('mis-cosas/\n.env\n') && txt.includes('node_modules/') && txt.split('\n').filter(l => l === '.env').length === 1);
  assert.strictEqual(sync.ensureGitignore(d), false);
});

test('subir un proyecto local, luego atrasado, adelantado y de vuelta al día', async () => {
  const bare = path.join(tmp, 'remoto.git');
  g(tmp, 'init', '--bare', '-b', 'main', bare);
  const local = path.join(tmp, 'mi-proyecto');
  fs.mkdirSync(local);
  fs.writeFileSync(path.join(local, 'index.html'), '<p>hola</p>');
  fs.writeFileSync(path.join(local, '.env'), 'CLAVE=secreta');
  let s = await sync.status(local);
  assert.strictEqual(s.git, false);
  const prep = await sync.prepareLocal(local);
  assert.strictEqual(prep.branch, 'main');
  assert.ok(prep.committed);
  assert.ok(!g(local, 'ls-files').split('\n').includes('.env'), '.env nunca entra al commit');
  s = await sync.status(local);
  assert.strictEqual(sync.summary(s).text, 'Sin subir a GitHub');
  await sync.connectAndPush(prep.top, 'file://' + bare, prep.branch);
  s = await sync.status(local);
  assert.strictEqual(sync.summary(s).state, 'synced');

  // Alguien sube un cambio a GitHub → atrasado
  const other = path.join(tmp, 'otro');
  g(tmp, 'clone', '-q', 'file://' + bare, other);
  fs.writeFileSync(path.join(other, 'nuevo.txt'), 'x');
  g(other, 'add', '-A'); g(other, 'commit', '-qm', 'remoto'); g(other, 'push', '-q');
  s = await sync.status(local, {fetch: true});
  assert.ok(s.fetched);
  assert.deepStrictEqual([s.ahead, s.behind, sync.summary(s).state], [0, 1, 'behind']);

  // Cambio local sin commit + traer → no se pierde nada
  fs.writeFileSync(path.join(local, 'index.html'), '<p>hola de nuevo</p>');
  await sync.pull(s.top, s.branch);
  assert.ok(fs.existsSync(path.join(local, 'nuevo.txt')));
  assert.strictEqual(fs.readFileSync(path.join(local, 'index.html'), 'utf8'), '<p>hola de nuevo</p>');

  // Commit local → adelantado → enviar → al día
  g(local, 'commit', '-qam', 'local');
  s = await sync.status(local);
  assert.strictEqual(sync.summary(s).state, 'ahead');
  await sync.pushBranch(s.top, s.branch);
  s = await sync.status(local, {fetch: true});
  assert.strictEqual(sync.summary(s).state, 'synced');
});

test('un conflicto deja el proyecto como estaba', async () => {
  const bare = path.join(tmp, 'conf.git');
  g(tmp, 'init', '--bare', '-b', 'main', bare);
  const a = path.join(tmp, 'a'), b = path.join(tmp, 'b');
  fs.mkdirSync(a); fs.writeFileSync(path.join(a, 'f.txt'), 'uno\n');
  const prep = await sync.prepareLocal(a);
  await sync.connectAndPush(prep.top, 'file://' + bare, 'main');
  g(tmp, 'clone', '-q', 'file://' + bare, b);
  fs.writeFileSync(path.join(b, 'f.txt'), 'dos\n'); g(b, 'commit', '-qam', 'b'); g(b, 'push', '-q');
  fs.writeFileSync(path.join(a, 'f.txt'), 'tres\n'); g(a, 'commit', '-qam', 'a');
  const head = g(a, 'rev-parse', 'HEAD');
  await assert.rejects(sync.pull(a, 'main'), e => e.conflict === true);
  assert.strictEqual(g(a, 'rev-parse', 'HEAD'), head);
  assert.strictEqual(fs.readFileSync(path.join(a, 'f.txt'), 'utf8'), 'tres\n');
  const s = await sync.status(a);
  assert.strictEqual(sync.summary(s).state, 'diverged');
});
