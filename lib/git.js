'use strict';
// Git del usuario: rama actual, commit, push, ramas por tarea y Pull Requests.
// El push usa la extensión Git integrada de VS Code (reutiliza tu sesión de GitHub);
// si no está disponible, recurre a `git push` en la línea de comandos.
const vscode = require('vscode');
const {exec, runProcess, buildEnv, slug, samePath} = require('./util');

async function info(root) {
  try {
    const top = (await exec('git', ['rev-parse', '--show-toplevel'], root, {timeout: 8000})).stdout.trim();
    const branch = (await exec('git', ['rev-parse', '--abbrev-ref', 'HEAD'], root, {timeout: 8000, allowFail: true})).stdout.trim();
    const remote = (await exec('git', ['remote', 'get-url', 'origin'], root, {timeout: 8000, allowFail: true})).stdout.trim();
    const dirty = (await exec('git', ['status', '--porcelain'], root, {timeout: 15000, allowFail: true})).stdout.split('\n').filter(Boolean).length;
    return {isRepo: true, top, branch, remote, dirty, defaultBranch: await defaultBranch(top)};
  } catch { return {isRepo: false}; }
}

async function defaultBranch(top) {
  const r = await exec('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], top, {timeout: 8000, allowFail: true});
  if (r.code === 0 && r.stdout.trim()) return r.stdout.trim().replace(/^origin\//, '');
  for (const b of ['main', 'master']) {
    const x = await exec('git', ['show-ref', '--verify', '--quiet', 'refs/heads/' + b], top, {timeout: 8000, allowFail: true});
    if (x.code === 0) return b;
  }
  return 'main';
}

function vscodeRepo(top) {
  try {
    const ext = vscode.extensions.getExtension('vscode.git');
    if (!ext || !ext.isActive) return null;
    const api = ext.exports.getAPI(1);
    return api.repositories.find(r => samePath(r.rootUri.fsPath, top)) || null;
  } catch { return null; }
}

function webBase(remote) {
  const m = /github\.com[:\/](.+?)(?:\.git)?\/?$/.exec(remote || '');
  return m ? 'https://github.com/' + m[1] : '';
}

async function push(top, branch) {
  const repo = vscodeRepo(top);
  if (repo) {
    try { await repo.push('origin', branch, true); return; } catch (e) { /* se intenta por CLI */ }
  }
  await exec('git', ['push', '-u', 'origin', branch], top, {timeout: 180000, env: buildEnv({GIT_TERMINAL_PROMPT: '0'})});
}

/** Crea una rama nueva arkon/<tarea> si estás en la rama principal. Devuelve el nombre o ''. */
async function branchForTask(root, task) {
  const g = await info(root);
  if (!g.isRepo) return '';
  if (g.branch !== g.defaultBranch && !['main', 'master', 'develop', 'dev'].includes(g.branch)) return '';
  const base = 'arkon/' + slug(task);
  let name = base, n = 2;
  while ((await exec('git', ['show-ref', '--verify', '--quiet', 'refs/heads/' + name], g.top, {allowFail: true})).code === 0) name = base + '-' + n++;
  await exec('git', ['checkout', '-b', name], g.top);
  return name;
}

/**
 * Crea rama (opcional), hace commit de todo y sube a origin.
 * Devuelve {branch, hash, url, pushed, committed, defaultBranch}
 */
async function commitAndPush(root, {message, body, branch, newBranch, push: doPush}) {
  const g = await info(root);
  if (!g.isRepo) throw new Error('fatal: not a git repository');
  const top = g.top;
  let target = g.branch;
  if (newBranch && branch && branch !== g.branch) {
    const exists = (await exec('git', ['show-ref', '--verify', '--quiet', 'refs/heads/' + branch], top, {allowFail: true})).code === 0;
    await exec('git', exists ? ['checkout', branch] : ['checkout', '-b', branch], top);
    target = branch;
  }
  await exec('git', ['add', '-A'], top);
  const staged = (await exec('git', ['diff', '--cached', '--name-only'], top)).stdout.trim();
  if (staged) {
    // Sin nombre y correo, Git en Mac inventa uno (usuario@equipo.local) y el commit no queda a tu nombre: mejor preguntar
    const args = ['-c', 'user.useConfigOnly=true', 'commit', '-m', message || 'Cambios de Arkon'];
    if (body) args.push('-m', body);
    await exec('git', args, top);
  }
  const hash = (await exec('git', ['rev-parse', '--short', 'HEAD'], top)).stdout.trim();
  let pushed = false;
  if (doPush) {
    if (!g.remote) throw new Error("fatal: 'origin' does not appear to be a git repository");
    await push(top, target);
    pushed = true;
  }
  const base = webBase(g.remote);
  return {branch: target, hash, pushed, committed: !!staged, defaultBranch: g.defaultBranch, url: base ? base + '/tree/' + encodeURIComponent(target) : ''};
}

async function pullAndPush(root, branch) {
  const g = await info(root);
  const target = branch || g.branch;
  await exec('git', ['pull', '--rebase', '--autostash', 'origin', target], g.top, {timeout: 180000, env: buildEnv({GIT_TERMINAL_PROMPT: '0'})});
  await push(g.top, target);
  return {branch: target, hash: (await exec('git', ['rev-parse', '--short', 'HEAD'], g.top)).stdout.trim()};
}

/**
 * Abre un Pull Request. Con GitHub CLI (gh) lo crea directamente;
 * si no, devuelve el enlace de GitHub con el título y la descripción ya puestos.
 */
async function createPullRequest(root, {branch, title, body}) {
  const g = await info(root);
  const base = g.defaultBranch || 'main';
  try {
    const auth = await runProcess('gh', ['auth', 'status'], {cwd: g.top, timeout: 10000});
    if (auth.code === 0) {
      const r = await runProcess('gh', ['pr', 'create', '--base', base, '--head', branch, '--title', title, '--body', body || ''], {cwd: g.top, timeout: 60000});
      const url = (r.stdout.match(/https:\/\/github\.com\/\S+\/pull\/\d+/) || [])[0];
      if (r.code === 0 && url) return {created: true, url};
      const existing = (r.stderr.match(/https:\/\/github\.com\/\S+\/pull\/\d+/) || [])[0];
      if (existing) return {created: false, existing: true, url: existing};
    }
  } catch { /* gh no instalado: se usa el enlace */ }
  const web = webBase(g.remote);
  if (!web) throw new Error('El remoto no es de GitHub; crea el Pull Request desde tu proveedor.');
  const q = 'expand=1&title=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(body || '');
  return {created: false, url: web + '/compare/' + encodeURIComponent(base) + '...' + encodeURIComponent(branch) + '?' + q};
}

async function setIdentity(root, name, email) {
  await exec('git', ['config', '--global', 'user.name', name], root || process.cwd());
  await exec('git', ['config', '--global', 'user.email', email], root || process.cwd());
}

async function getIdentity(root) {
  const n = await exec('git', ['config', '--get', 'user.name'], root || process.cwd(), {allowFail: true});
  const e = await exec('git', ['config', '--get', 'user.email'], root || process.cwd(), {allowFail: true});
  return {name: n.stdout.trim(), email: e.stdout.trim()};
}

module.exports = {info, commitAndPush, pullAndPush, createPullRequest, branchForTask, setIdentity, getIdentity, defaultBranch};
