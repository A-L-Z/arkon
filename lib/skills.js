'use strict';
// Skills compartidas entre Claude y Codex.
// Arkon reúne las skills de varias carpetas; a Claude solo le envía nombre + descripción
// (muy pocos tokens) y a Codex le pasa la ruta del SKILL.md de las que el plan elige.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {exec, slug} = require('./util');

const HOME = os.homedir();
const ARKON_DIR = path.join(HOME, '.arkon', 'skills');

function sources(root, plugins) {
  const list = [
    {dir: ARKON_DIR, source: 'Arkon', removable: true},
    {dir: path.join(HOME, '.claude', 'skills'), source: 'Claude'},
    {dir: path.join(HOME, '.codex', 'skills'), source: 'Codex'},
    {dir: path.join(HOME, '.agents', 'skills'), source: 'Agents'}
  ];
  if (root) {
    list.push({dir: path.join(root, '.claude', 'skills'), source: 'Proyecto'});
    list.push({dir: path.join(root, '.agents', 'skills'), source: 'Proyecto'});
    list.push({dir: path.join(root, '.codex', 'skills'), source: 'Proyecto'});
  }
  for (const p of plugins || []) if (p.skillsDir) list.push({dir: p.skillsDir, source: 'Plugin ' + p.name});
  return list;
}

function parseSkill(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8').slice(0, 6000); } catch { return null; }
  const dir = path.dirname(file);
  let name = path.basename(dir), description = '';
  const fm = /^---\s*\n([\s\S]*?)\n---/.exec(text);
  if (fm) {
    const n = /^name:\s*(.+)$/m.exec(fm[1]); if (n) name = n[1].trim().replace(/^["']|["']$/g, '');
    const d = /^description:\s*(.+)$/m.exec(fm[1]); if (d) description = d[1].trim().replace(/^["']|["']$/g, '');
  }
  if (!description) {
    const body = fm ? text.slice(fm[0].length) : text;
    description = (body.split('\n').map(l => l.trim()).find(l => l && !l.startsWith('#')) || '').slice(0, 200);
  }
  return {name, description: description.slice(0, 300), dir, file};
}

/** Devuelve todas las skills encontradas, sin duplicados por nombre (gana la primera fuente). */
function discover(root, plugins) {
  const seen = new Map();
  for (const src of sources(root, plugins)) {
    let items = [];
    try { items = fs.readdirSync(src.dir, {withFileTypes: true}); } catch { continue; }
    for (const it of items) {
      if (!it.isDirectory() && !it.isSymbolicLink()) continue;
      const file = path.join(src.dir, it.name, 'SKILL.md');
      if (!fs.existsSync(file)) continue;
      const s = parseSkill(file);
      if (!s) continue;
      const id = src.source + ':' + it.name;
      const key = s.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.set(key, {id, source: src.source, removable: !!src.removable, ...s});
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function copyDir(from, to) {
  fs.mkdirSync(to, {recursive: true});
  for (const it of fs.readdirSync(from, {withFileTypes: true})) {
    if (it.name === '.git' || it.name === 'node_modules') continue;
    const a = path.join(from, it.name), b = path.join(to, it.name);
    if (it.isDirectory()) copyDir(a, b); else if (it.isFile()) fs.copyFileSync(a, b);
  }
}

function findSkillRoot(dir, depth = 0) {
  if (fs.existsSync(path.join(dir, 'SKILL.md'))) return dir;
  if (depth > 2) return null;
  for (const it of fs.readdirSync(dir, {withFileTypes: true})) {
    if (it.isDirectory()) { const r = findSkillRoot(path.join(dir, it.name), depth + 1); if (r) return r; }
  }
  return null;
}

/** Importa una skill desde una carpeta o un .zip/.skill a ~/.arkon/skills. */
async function importSkill(src) {
  let folder = src, tmp = null;
  if (/\.(zip|skill)$/i.test(src)) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-skill-'));
    await exec('unzip', ['-q', '-o', src, '-d', tmp], tmp);
    folder = tmp;
  }
  const rootDir = findSkillRoot(folder);
  if (!rootDir) throw new Error('No se encontró un SKILL.md en lo que seleccionaste.');
  const info = parseSkill(path.join(rootDir, 'SKILL.md'));
  const dest = path.join(ARKON_DIR, slug(info && info.name ? info.name : path.basename(rootDir)));
  if (fs.existsSync(dest)) fs.rmSync(dest, {recursive: true, force: true});
  copyDir(rootDir, dest);
  if (tmp) fs.rmSync(tmp, {recursive: true, force: true});
  return parseSkill(path.join(dest, 'SKILL.md'));
}

function createSkill(name) {
  const dir = path.join(ARKON_DIR, slug(name));
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, 'SKILL.md');
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, '---\nname: ' + name + '\ndescription: Cuándo usar esta skill, en una línea.\n---\n\n# ' + name +
      '\n\n## Instrucciones\n- Paso o regla 1\n- Paso o regla 2\n');
  }
  return file;
}

function removeSkill(skill) {
  if (!skill || !skill.removable || !skill.dir.startsWith(ARKON_DIR)) throw new Error('Solo se pueden eliminar skills instaladas en Arkon.');
  unshare(skill.dir);
  fs.rmSync(skill.dir, {recursive: true, force: true});
}

// ---------- instalar desde GitHub / GitLab ----------
/** Convierte la dirección pegada en {repo, branch, sub}. Solo https de servicios conocidos. */
function parseGitUrl(input) {
  const u = String(input || '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
  const m = /^https:\/\/(github\.com|gitlab\.com|codeberg\.org)\/([\w.-]+)\/([\w.-]+)(?:\/(?:-\/)?(?:tree|blob)\/([^/]+)(?:\/(.+))?)?$/i.exec(u);
  if (!m) return null;
  let sub = m[5] || '';
  if (/(^|\/)SKILL\.md$/i.test(sub)) sub = sub.replace(/\/?SKILL\.md$/i, '');
  if (sub.split('/').includes('..')) return null;
  return {repo: 'https://' + m[1] + '/' + m[2] + '/' + m[3] + '.git', branch: m[4] || '', sub, label: m[2] + '/' + m[3] + (sub ? '/' + sub : '')};
}

/** Todas las carpetas con SKILL.md bajo dir (hasta 4 niveles). */
function findAllSkillRoots(dir, depth = 0, out = []) {
  if (fs.existsSync(path.join(dir, 'SKILL.md'))) { out.push(dir); return out; }
  if (depth > 4) return out;
  let items = [];
  try { items = fs.readdirSync(dir, {withFileTypes: true}); } catch { return out; }
  for (const it of items) if (it.isDirectory() && it.name !== '.git' && it.name !== 'node_modules') findAllSkillRoots(path.join(dir, it.name), depth + 1, out);
  return out;
}

/** Archivos ejecutables o scripts que trae una skill (para avisar antes de instalar). */
function scriptsIn(dir) {
  const out = [];
  const walk = (d, rel) => {
    let items = [];
    try { items = fs.readdirSync(d, {withFileTypes: true}); } catch { return; }
    for (const it of items) {
      if (it.name === '.git') continue;
      const r = rel ? rel + '/' + it.name : it.name;
      if (it.isDirectory()) walk(path.join(d, it.name), r);
      else if (/\.(sh|bash|zsh|ps1|bat|cmd|py|js|mjs|cjs|ts|rb|pl|exe)$/i.test(it.name)) out.push(r);
    }
  };
  walk(dir, '');
  return out.slice(0, 30);
}

/** Descarga el repositorio (sin ejecutar nada) y devuelve las skills que contiene. */
async function fetchFromGit(input) {
  const g = parseGitUrl(input);
  if (!g) throw new Error('Pega una dirección https de GitHub, GitLab o Codeberg (por ejemplo https://github.com/usuario/repo o …/tree/main/skills/mi-skill).');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-skillgit-'));
  const args = ['clone', '--depth', '1', '--quiet', ...(g.branch ? ['--branch', g.branch] : []), g.repo, path.join(tmp, 'repo')];
  try { await exec('git', args, tmp, {timeout: 120000, env: {...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1'}}); }
  catch (e) { fs.rmSync(tmp, {recursive: true, force: true}); throw new Error('No se pudo descargar ' + g.label + '. ¿Existe y es público? ' + String(e.message).slice(-200)); }
  const base = path.join(tmp, 'repo', g.sub);
  if (!path.resolve(base).startsWith(path.resolve(tmp, 'repo')) || !fs.existsSync(base)) { fs.rmSync(tmp, {recursive: true, force: true}); throw new Error('No existe la carpeta ' + g.sub + ' en el repositorio.'); }
  const found = findAllSkillRoots(base).map(dir => ({dir, info: parseSkill(path.join(dir, 'SKILL.md')), scripts: scriptsIn(dir)})).filter(x => x.info);
  return {tmp, label: g.label, skills: found, cleanup: () => fs.rmSync(tmp, {recursive: true, force: true})};
}

/** Copia una carpeta de skill ya descargada a ~/.arkon/skills. */
function installDir(dir) {
  const info = parseSkill(path.join(dir, 'SKILL.md'));
  const dest = path.join(ARKON_DIR, slug(info && info.name ? info.name : path.basename(dir)));
  if (fs.existsSync(dest)) fs.rmSync(dest, {recursive: true, force: true});
  copyDir(dir, dest);
  return parseSkill(path.join(dest, 'SKILL.md'));
}

// ---------- compartir con Claude Code y Codex fuera de Arkon ----------
const shareTargets = () => [path.join(HOME, '.claude', 'skills'), path.join(process.env.CODEX_HOME || path.join(HOME, '.codex'), 'skills')];

/** Enlaza una skill de Arkon en las carpetas de Claude Code y Codex (sin pisar nada existente). */
function share(dir) {
  const done = [];
  for (const t of shareTargets()) {
    const link = path.join(t, path.basename(dir));
    try {
      const st = fs.lstatSync(link);
      if (st.isSymbolicLink() && path.resolve(path.dirname(link), fs.readlinkSync(link)) === path.resolve(dir)) done.push(t);
      continue; // ya existe algo con ese nombre: no se toca
    } catch {}
    try {
      fs.mkdirSync(t, {recursive: true});
      fs.symlinkSync(dir, link, process.platform === 'win32' ? 'junction' : 'dir');
      done.push(t);
    } catch {}
  }
  return done;
}

/** Quita solo los enlaces que apuntan a esta skill de Arkon. */
function unshare(dir) {
  for (const t of shareTargets()) {
    const link = path.join(t, path.basename(dir));
    try {
      const st = fs.lstatSync(link);
      if (st.isSymbolicLink() && path.resolve(path.dirname(link), fs.readlinkSync(link)) === path.resolve(dir)) fs.unlinkSync(link);
    } catch {}
  }
}

/** Enlaza todas las skills de Arkon (o las quita si on=false). */
function shareAll(on) {
  let items = [];
  try { items = fs.readdirSync(ARKON_DIR, {withFileTypes: true}).filter(i => i.isDirectory()); } catch {}
  for (const it of items) { const d = path.join(ARKON_DIR, it.name); if (on) share(d); else unshare(d); }
  return items.length;
}

module.exports = {discover, importSkill, createSkill, removeSkill, parseGitUrl, fetchFromGit, installDir, scriptsIn, share, unshare, shareAll, ARKON_DIR};
