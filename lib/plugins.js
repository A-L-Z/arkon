'use strict';
// Plugins de Claude Code: Arkon reutiliza lo que se puede traducir a las otras IAs.
// - skills/  → se comparten con Codex y Grok (Arkon les pasa la ruta del SKILL.md)
// - commands/ → comandos "/nombre" en el chat de Arkon
// - .mcp.json → conectores que se pueden llevar a Codex
// - hooks y agentes: son exclusivos de Claude Code; se informan pero no se traducen.
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = () => process.env.ARKON_HOME_OVERRIDE || os.homedir();
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const isDir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };

/** Busca carpetas de plugin (contienen .claude-plugin/plugin.json). */
function findRoots(dir, depth, out) {
  if (depth < 0 || !isDir(dir)) return;
  if (fs.existsSync(path.join(dir, '.claude-plugin', 'plugin.json'))) { out.add(dir); return; }
  let items = [];
  try { items = fs.readdirSync(dir, {withFileTypes: true}); } catch { return; }
  for (const it of items) if (it.isDirectory() && !it.name.startsWith('.') && it.name !== 'node_modules') findRoots(path.join(dir, it.name), depth - 1, out);
}

function roots() {
  const base = path.join(HOME(), '.claude', 'plugins');
  const out = new Set();
  // Rutas registradas por Claude Code
  const inst = readJson(path.join(base, 'installed_plugins.json'));
  if (inst && inst.plugins) {
    for (const v of Object.values(inst.plugins)) for (const e of (Array.isArray(v) ? v : [v])) if (e && e.installPath && isDir(e.installPath)) out.add(e.installPath);
  }
  if (!out.size) findRoots(base, 6, out);
  return [...out];
}

function listFiles(dir, ext) {
  try { return fs.readdirSync(dir).filter(f => f.endsWith(ext)).map(f => path.join(dir, f)); } catch { return []; }
}

/** Plugins instalados y qué aporta cada uno. */
function discover() {
  const seen = new Map();
  for (const root of roots()) {
    const man = readJson(path.join(root, '.claude-plugin', 'plugin.json')) || {};
    const name = String(man.name || path.basename(root));
    if (seen.has(name)) continue;
    const skillsDir = path.join(root, 'skills');
    const skills = isDir(skillsDir) ? fs.readdirSync(skillsDir).filter(d => fs.existsSync(path.join(skillsDir, d, 'SKILL.md'))) : [];
    const commands = listFiles(path.join(root, 'commands'), '.md');
    const agents = listFiles(path.join(root, 'agents'), '.md');
    const mcpFile = [path.join(root, '.mcp.json'), path.join(root, 'mcp.json')].find(f => fs.existsSync(f));
    const mcp = (mcpFile && (readJson(mcpFile) || {}).mcpServers) || (man.mcpServers && typeof man.mcpServers === 'object' ? man.mcpServers : {}) || {};
    const hooks = fs.existsSync(path.join(root, 'hooks', 'hooks.json')) || !!man.hooks;
    const unsupported = [];
    if (hooks) unsupported.push('hooks (automatismos de Claude Code)');
    if (agents.length) unsupported.push(agents.length + (agents.length === 1 ? ' subagente' : ' subagentes') + ' de Claude Code');
    seen.set(name, {name, version: man.version || '', description: String(man.description || '').slice(0, 200), root,
      skillsDir: skills.length ? skillsDir : null, skills, commands, mcp, unsupported});
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = {discover, roots};
