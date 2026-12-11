'use strict';
// Comandos personalizados ("/nombre") compatibles con Claude Code y Codex:
//  ~/.claude/commands/*.md, <proyecto>/.claude/commands/*.md, ~/.codex/prompts/*.md, ~/.arkon/commands/*.md
//  y los commands/ de los plugins de Claude Code. Admiten $ARGUMENTS y $1…$9.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = () => process.env.ARKON_HOME_OVERRIDE || os.homedir();
const RESERVED = new Set(['fix', 'arregla', 'test', 'pruebas', 'verifica', 'explica', 'explain', 'explicame', 'ask', 'commit', 'github', 'subir', 'run', 'correr', 'ejecutar', 'deshacer', 'undo', 'nuevo', 'clear', 'limpiar', 'ayuda', 'help', 'comandos', 'ver', 'mira', 'vista', 'captura', 'see', 'skill', 'skills', 'conector', 'conectores', 'mcp', 'local', 'privado', 'pr', 'revisa-pr', 'review', 'paralelo', 'paralela', 'parallel', 'bg', 'buscar', 'busca', 'search', 'encuentra', 'consumo', 'mapa', 'map', 'publicar', 'publica', 'deploy', 'publish', 'pruebas', 'tests', 'prueba', 'linea', 'línea', 'timeline', 'historia', 'nuevo-proyecto', 'new-project', 'plantilla', 'seguridad', 'security', 'escudo', 'audit', 'diseño', 'diseno', 'design', 'repos', 'repositorios', 'proyectos']);

function parse(file, source) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8').slice(0, 40000); } catch { return null; }
  const name = path.basename(file, '.md').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  let description = '', body = text;
  const fm = /^---\s*\n([\s\S]*?)\n---\s*\n?/.exec(text);
  if (fm) {
    body = text.slice(fm[0].length);
    const d = /^description:\s*(.+)$/m.exec(fm[1]); if (d) description = d[1].trim().replace(/^["']|["']$/g, '');
  }
  if (!description) description = (body.split('\n').map(l => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '').slice(0, 100);
  return {name, description: description.slice(0, 140), body: body.trim(), file, source};
}

function discover(root, plugins) {
  const dirs = [];
  if (root) dirs.push({dir: path.join(root, '.claude', 'commands'), source: 'Proyecto'});
  dirs.push({dir: path.join(HOME(), '.arkon', 'commands'), source: 'Arkon'});
  dirs.push({dir: path.join(HOME(), '.claude', 'commands'), source: 'Claude'});
  dirs.push({dir: path.join(process.env.CODEX_HOME || path.join(HOME(), '.codex'), 'prompts'), source: 'Codex'});
  const out = new Map();
  const addFile = (f, source) => { const c = parse(f, source); if (c && c.body && !RESERVED.has(c.name) && !out.has(c.name)) out.set(c.name, c); };
  for (const {dir, source} of dirs) {
    let files = [];
    try { files = fs.readdirSync(dir).filter(f => f.endsWith('.md')); } catch { continue; }
    for (const f of files) addFile(path.join(dir, f), source);
  }
  for (const p of plugins || []) for (const f of p.commands || []) addFile(f, 'Plugin ' + p.name);
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Texto final del comando con los argumentos aplicados. */
function expand(cmd, args) {
  const a = String(args || '').trim();
  const parts = a ? a.split(/\s+/) : [];
  let text = cmd.body.replace(/\$ARGUMENTS/g, a).replace(/\$([1-9])/g, (m, n) => parts[Number(n) - 1] || '');
  if (a && !/\$ARGUMENTS|\$[1-9]/.test(cmd.body)) text += '\n\n' + a;
  return text.trim();
}

module.exports = {discover, expand, parse, RESERVED};
