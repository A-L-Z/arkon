'use strict';
// Tareas en paralelo: cada una trabaja en su propia copia del proyecto (git worktree) y en su propia rama,
// así no choca con lo que haces ni con otras tareas. Al terminar, sus cambios se aplican al proyecto
// como cambios normales (revisables y reversibles) o se descartan.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {runProcess} = require('./util');

const BASE = () => path.join(process.env.ARKON_HOME_OVERRIDE || os.homedir(), '.arkon', 'paralelas');

async function git(cwd, args, opts = {}) {
  const r = await runProcess('git', args, {cwd, timeout: opts.timeout || 60000, input: opts.input, maxBuffer: 30000000});
  if (r.code !== 0 && !opts.allowFail) throw new Error((r.stderr || r.stdout).trim().slice(-400) || 'git ' + args[0] + ' falló');
  return r;
}

/** Crea la copia de trabajo a partir del último commit. Devuelve {dir, branch, base, dirty}. */
async function create(root, id) {
  const top = (await git(root, ['rev-parse', '--show-toplevel'])).stdout.trim();
  const head = await git(top, ['rev-parse', 'HEAD'], {allowFail: true});
  if (head.code !== 0) throw new Error('El proyecto necesita al menos un commit para trabajar en paralelo.');
  const base = head.stdout.trim();
  const dirty = !!(await git(top, ['status', '--porcelain'])).stdout.trim();
  const branch = 'arkon/paralela-' + id;
  const dir = path.join(BASE(), path.basename(top).replace(/[^\w.-]/g, '_') + '-' + id);
  fs.mkdirSync(BASE(), {recursive: true});
  await git(top, ['worktree', 'add', '-b', branch, dir, base], {timeout: 120000});
  // Las dependencias instaladas (node_modules) se enlazan para no reinstalar todo
  for (const dep of ['node_modules', '.venv', 'venv', 'vendor']) {
    const src = path.join(top, dep), dst = path.join(dir, dep);
    try { if (fs.statSync(src).isDirectory() && !fs.existsSync(dst)) fs.symlinkSync(src, dst, process.platform === 'win32' ? 'junction' : 'dir'); } catch {}
  }
  return {dir, branch, base, top, dirty};
}

/** Archivos que cambió la tarea (sin contar los enlaces de dependencias). */
async function changes(dir, base) {
  await git(dir, ['add', '-A', '--', '.', ':(exclude)node_modules', ':(exclude).venv', ':(exclude)venv', ':(exclude)vendor'], {allowFail: true});
  const r = await git(dir, ['diff', '--cached', '--name-status', base], {allowFail: true});
  return r.stdout.split('\n').filter(Boolean).map(l => { const [st, ...p] = l.split('\t'); return {status: st[0], path: p[p.length - 1]}; });
}

async function diff(dir, base) {
  await changes(dir, base);
  return (await git(dir, ['diff', '--cached', '--no-color', '--no-ext-diff', base], {allowFail: true})).stdout;
}

/** Aplica los cambios al proyecto principal como cambios sin commit (con fusión a tres vías si hace falta). */
async function apply(top, dir, base) {
  const patch = await diff(dir, base);
  if (!patch.trim()) return {applied: false, empty: true};
  const r = await runProcess('git', ['apply', '--3way', '--whitespace=nowarn', '-'], {cwd: top, input: patch, timeout: 60000});
  if (r.code !== 0) {
    const conflicts = (r.stderr || '').split('\n').filter(l => /conflict|patch failed|does not apply/i.test(l)).slice(0, 6);
    return {applied: false, error: (r.stderr || r.stdout).trim().slice(-600), conflicts};
  }
  return {applied: true, conflicted: /with conflicts/i.test(r.stderr || '')};
}

async function remove(top, dir, branch) {
  // Primero se quitan los enlaces a las dependencias: en Windows, borrar la copia podría borrar las del proyecto
  for (const dep of ['node_modules', '.venv', 'venv', 'vendor']) {
    const link = path.join(dir, dep);
    try { if (fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link); } catch {}
  }
  await git(top, ['worktree', 'remove', '--force', dir], {allowFail: true});
  try { fs.rmSync(dir, {recursive: true, force: true}); } catch {}
  await git(top, ['worktree', 'prune'], {allowFail: true});
  if (branch) await git(top, ['branch', '-D', branch], {allowFail: true});
}

module.exports = {create, changes, diff, apply, remove, BASE};
