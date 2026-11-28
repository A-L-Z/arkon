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

function sources(root) {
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
function discover(root) {
  const seen = new Map();
  for (const src of sources(root)) {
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
  fs.rmSync(skill.dir, {recursive: true, force: true});
}

module.exports = {discover, importSkill, createSkill, removeSkill, ARKON_DIR};
