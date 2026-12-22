'use strict';
// "A la par con GitHub": ¿el proyecto está subido?, ¿va adelantado o atrasado respecto a GitHub?
// Subir un proyecto local por primera vez, traer lo nuevo y enviar lo tuyo.
// Solo usa git en la línea de comandos; el token (si lo hay) llega en `env` y nunca se guarda.
const fs = require('fs');
const path = require('path');
const {exec} = require('./util');

const GITIGNORE_BASE = ['node_modules/', 'dist/', 'build/', '.next/', '.venv/', '__pycache__/', '.env', '.env.*', '!.env.example', '.DS_Store'];

const git = (dir, args, opts = {}) => exec('git', args, dir, {timeout: opts.timeout || 20000, allowFail: opts.allowFail, env: opts.env});

/** dueño/repo si el remoto es de GitHub, o '' */
function githubFull(remote) {
  const m = /github\.com[:/]([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(String(remote || '').trim());
  return m ? m[1] : '';
}

/** Quita del texto de error cualquier cabecera con el token. */
function clean(text) {
  return String(text || '').replace(/AUTHORIZATION[^\n]*/gi, '').replace(/x-access-token:[^@\s]+@/gi, '').trim().slice(-400);
}

/**
 * Estado del proyecto frente a GitHub.
 * fetch: true pregunta primero a GitHub (lento, necesita internet); false usa lo último que se sabe.
 * Devuelve {git, top, branch, remote, github, commits, dirty, upstream, ahead, behind, fetched, fetchError}.
 * - git: false → la carpeta no tiene Git (se puede subir con publish()).
 * - remote: '' → tiene Git pero nunca se subió.
 */
async function status(dir, {fetch = false, env, timeoutMs = 30000} = {}) {
  if (!dir || !fs.existsSync(dir)) return {git: false, missing: true};
  const top = await git(dir, ['rev-parse', '--show-toplevel'], {allowFail: true});
  if (top.code !== 0) return {git: false};
  const root = top.stdout.trim();
  const out = {git: true, top: root, branch: '', remote: '', github: '', commits: false, dirty: 0, upstream: '', ahead: 0, behind: 0, fetched: false, fetchError: ''};
  out.branch = (await git(root, ['symbolic-ref', '--short', 'HEAD'], {allowFail: true})).stdout.trim();
  out.commits = (await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD'], {allowFail: true})).code === 0;
  out.remote = (await git(root, ['remote', 'get-url', 'origin'], {allowFail: true})).stdout.trim();
  out.github = githubFull(out.remote);
  out.dirty = (await git(root, ['status', '--porcelain'], {allowFail: true, timeout: 30000})).stdout.split('\n').filter(Boolean).length;
  if (!out.remote || !out.branch) return out;
  if (fetch) {
    const f = await git(root, ['fetch', '--quiet', '--prune', 'origin'], {allowFail: true, timeout: timeoutMs, env});
    if (f.code === 0) out.fetched = true; else out.fetchError = clean(f.stderr || f.stdout) || 'No se pudo consultar GitHub.';
  }
  let up = (await git(root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], {allowFail: true})).stdout.trim();
  if (!up && (await git(root, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/' + out.branch], {allowFail: true})).code === 0) up = 'origin/' + out.branch;
  out.upstream = up;
  if (!out.commits) return out;
  if (!up) { out.ahead = Number((await git(root, ['rev-list', '--count', 'HEAD'], {allowFail: true})).stdout.trim()) || 0; return out; }
  const c = await git(root, ['rev-list', '--left-right', '--count', 'HEAD...' + up], {allowFail: true});
  const [a, b] = c.stdout.trim().split(/\s+/).map(Number);
  out.ahead = a || 0; out.behind = b || 0;
  return out;
}

/** En pocas palabras, para la interfaz. */
function summary(s) {
  if (!s || !s.git) return {state: 'local', text: 'Solo en tu computadora'};
  if (!s.remote) return {state: 'local', text: 'Sin subir a GitHub'};
  if (!s.upstream) return {state: 'ahead', text: 'Rama sin subir'};
  if (s.ahead && s.behind) return {state: 'diverged', text: s.ahead + ' por enviar · ' + s.behind + ' por traer'};
  if (s.behind) return {state: 'behind', text: s.behind + (s.behind === 1 ? ' cambio nuevo en GitHub' : ' cambios nuevos en GitHub')};
  if (s.ahead) return {state: 'ahead', text: s.ahead + (s.ahead === 1 ? ' commit por enviar' : ' commits por enviar')};
  return {state: 'synced', text: 'Al día con GitHub'};
}

/** Agrega al .gitignore lo que nunca debe subirse (claves .env, node_modules…), sin borrar nada tuyo. */
function ensureGitignore(dir) {
  const f = path.join(dir, '.gitignore');
  let cur = '';
  try { cur = fs.readFileSync(f, 'utf8'); } catch {}
  const have = new Set(cur.split(/\r?\n/).map(l => l.trim()));
  const missing = GITIGNORE_BASE.filter(l => !have.has(l));
  if (!missing.length) return false;
  fs.writeFileSync(f, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + (cur ? '\n# Agregado por Arkon\n' : '') + missing.join('\n') + '\n');
  return true;
}

/**
 * Prepara un proyecto local para subirlo por primera vez: git init (rama main), .gitignore seguro
 * y un primer commit con todo. No toca GitHub. Devuelve {top, branch, committed}.
 */
async function prepareLocal(dir, {message = 'Primer commit'} = {}) {
  let s = await status(dir);
  if (!s.git) {
    const r = await git(dir, ['init', '-b', 'main'], {allowFail: true});
    if (r.code !== 0) { await git(dir, ['init']); await git(dir, ['checkout', '-b', 'main'], {allowFail: true}); }
    s = await status(dir);
  }
  ensureGitignore(s.top);
  await git(s.top, ['add', '-A'], {timeout: 180000});
  const staged = (await git(s.top, ['diff', '--cached', '--name-only'], {timeout: 60000})).stdout.trim();
  let committed = false;
  if (staged || !s.commits) {
    const id = await git(s.top, ['config', '--get', 'user.email'], {allowFail: true});
    if (id.code !== 0 || !id.stdout.trim()) { const e = new Error('Falta tu nombre y correo de Git.'); e.code = 'NO_IDENTITY'; throw e; }
    await git(s.top, ['commit', '-m', s.commits ? 'Cambios antes de subir a GitHub' : message].concat(staged ? [] : ['--allow-empty']), {timeout: 120000});
    committed = true;
  }
  const branch = (await git(s.top, ['symbolic-ref', '--short', 'HEAD'], {allowFail: true})).stdout.trim() || 'main';
  return {top: s.top, branch, committed};
}

/** Conecta con el repositorio recién creado y sube la rama. */
async function connectAndPush(top, url, branch, env) {
  const has = (await git(top, ['remote', 'get-url', 'origin'], {allowFail: true})).code === 0;
  await git(top, has ? ['remote', 'set-url', 'origin', url] : ['remote', 'add', 'origin', url]);
  const r = await git(top, ['push', '-u', 'origin', branch], {allowFail: true, timeout: 300000, env});
  if (r.code !== 0) throw new Error(clean(r.stderr || r.stdout) || 'No se pudo subir a GitHub.');
}

/** Trae lo nuevo de GitHub sin perder lo tuyo (rebase con autostash). */
async function pull(top, branch, env) {
  const r = await git(top, ['pull', '--rebase', '--autostash', 'origin', branch], {allowFail: true, timeout: 300000, env});
  if (r.code !== 0) {
    // Si quedó a medias por un conflicto, se deja todo como estaba
    await git(top, ['rebase', '--abort'], {allowFail: true});
    const e = new Error(clean(r.stderr || r.stdout) || 'No se pudieron traer los cambios.');
    e.conflict = /conflict|CONFLICT|could not apply/i.test(r.stderr + r.stdout);
    throw e;
  }
}

/** Envía tus commits a GitHub (crea la rama allá si no existe). */
async function pushBranch(top, branch, env) {
  const r = await git(top, ['push', '-u', 'origin', branch], {allowFail: true, timeout: 300000, env});
  if (r.code !== 0) {
    const e = new Error(clean(r.stderr || r.stdout) || 'No se pudo enviar a GitHub.');
    e.rejected = /rejected|non-fast-forward|fetch first/i.test(r.stderr);
    throw e;
  }
}

module.exports = {status, summary, githubFull, ensureGitignore, prepareLocal, connectAndPush, pull, pushBranch, GITIGNORE_BASE};
