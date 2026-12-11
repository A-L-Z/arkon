'use strict';
// Conectores (servidores MCP): se configuran una vez en Arkon y se llevan a Claude Code y a Codex.
// Fuente de verdad: ~/.arkon/mcp.json (formato estándar {mcpServers:{nombre:{...}}}).
// - Codex: bloque administrado dentro de ~/.codex/config.toml (con copia de seguridad).
// - Claude Code: con su propio CLI (`claude mcp add-json --scope user`), sin editar sus archivos a mano.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {exec} = require('./util');

const HOME = () => process.env.ARKON_HOME_OVERRIDE || os.homedir();
const ARKON_FILE = () => path.join(HOME(), '.arkon', 'mcp.json');
const CODEX_FILE = () => path.join(process.env.CODEX_HOME || path.join(HOME(), '.codex'), 'config.toml');
const CLAUDE_FILE = () => path.join(HOME(), '.claude.json');
const BEGIN = '# >>> conectores de Arkon (no editar este bloque; se cambia desde Arkon)';
const END = '# <<< conectores de Arkon';

/** Conectores populares listos para agregar. `ask` = datos que hay que pedir al usuario. */
const CATALOG = [
  {id: 'playwright', name: 'playwright', label: 'Playwright', description: 'Controla un navegador: abrir páginas, hacer clic, llenar formularios y tomar capturas.', config: {command: 'npx', args: ['-y', '@playwright/mcp@latest']}},
  {id: 'context7', name: 'context7', label: 'Context7', description: 'Documentación actualizada de librerías y frameworks.', config: {command: 'npx', args: ['-y', '@upstash/context7-mcp']}},
  {id: 'github', name: 'github', label: 'GitHub', description: 'Issues, pull requests y repositorios. Necesita un token personal de GitHub.', config: {type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: {Authorization: 'Bearer {token}'}}, ask: [{key: 'token', label: 'Token personal de GitHub (github.com/settings/tokens)', secret: true}]},
  {id: 'google-docs', name: 'google-docs', label: 'Documentación de Google', description: 'Documentación oficial y al día de Firebase, Android, Flutter, Google Cloud y más (Developer Knowledge de Google). Necesita una clave de API de tu proyecto de Google Cloud.', config: {type: 'http', url: 'https://developerknowledge.googleapis.com/mcp', headers: {'X-Goog-Api-Key': '<key>'}}, ask: [{key: 'key', label: 'Clave de API de Google Cloud con Developer Knowledge API activada (console.cloud.google.com › APIs y servicios › Credenciales)', secret: true}]},
  {id: 'filesystem', name: 'filesystem', label: 'Archivos', description: 'Lee y escribe en una carpeta que elijas.', config: {command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '{folder}']}, ask: [{key: 'folder', label: 'Carpeta permitida', folder: true}]},
  {id: 'memory', name: 'memory', label: 'Memoria', description: 'Memoria persistente en forma de grafo de conocimiento.', config: {command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory']}},
  {id: 'sequential-thinking', name: 'sequential-thinking', label: 'Pensamiento secuencial', description: 'Ayuda a razonar problemas largos paso a paso.', config: {command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking']}}
];

const validName = n => /^[A-Za-z0-9_-]{1,64}$/.test(String(n || ''));

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function readArkon() {
  const j = readJson(ARKON_FILE()) || {};
  return {servers: j.mcpServers && typeof j.mcpServers === 'object' ? j.mcpServers : {}, synced: j.arkonSynced || {}};
}
function writeArkon(servers, synced) {
  const f = ARKON_FILE();
  fs.mkdirSync(path.dirname(f), {recursive: true});
  fs.writeFileSync(f, JSON.stringify({mcpServers: servers, arkonSynced: synced}, null, 2) + '\n', {mode: 0o600});
  try { fs.chmodSync(f, 0o600); } catch {}
}

/** Valida y normaliza una configuración (stdio o http). */
function normalize(cfg) {
  if (!cfg || typeof cfg !== 'object') throw new Error('Configuración vacía.');
  if (cfg.url) {
    if (!/^https?:\/\//i.test(cfg.url)) throw new Error('La dirección debe empezar con http:// o https://');
    const out = {type: cfg.type === 'sse' ? 'sse' : 'http', url: String(cfg.url)};
    if (cfg.headers && Object.keys(cfg.headers).length) out.headers = Object.fromEntries(Object.entries(cfg.headers).map(([k, v]) => [String(k), String(v)]));
    return out;
  }
  if (!cfg.command || typeof cfg.command !== 'string') throw new Error('Falta el comando del conector.');
  const out = {command: cfg.command, args: Array.isArray(cfg.args) ? cfg.args.map(String) : []};
  if (cfg.env && Object.keys(cfg.env).length) out.env = Object.fromEntries(Object.entries(cfg.env).map(([k, v]) => [String(k), String(v)]));
  return out;
}

// ---------- TOML mínimo (solo lo que usan las tablas mcp_servers) ----------
const tq = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
const tkey = k => /^[A-Za-z0-9_-]+$/.test(k) ? k : tq(k);
function toToml(name, c) {
  const lines = ['[mcp_servers.' + tkey(name) + ']'];
  if (c.url) {
    lines.push('url = ' + tq(c.url));
    if (c.headers) lines.push('http_headers = { ' + Object.entries(c.headers).map(([k, v]) => tkey(k) + ' = ' + tq(v)).join(', ') + ' }');
  } else {
    lines.push('command = ' + tq(c.command));
    lines.push('args = [' + (c.args || []).map(tq).join(', ') + ']');
    if (c.env) lines.push('env = { ' + Object.entries(c.env).map(([k, v]) => tkey(k) + ' = ' + tq(v)).join(', ') + ' }');
  }
  return lines.join('\n');
}

function parseTomlValue(v) {
  v = v.trim();
  if (v.startsWith('"')) { try { return JSON.parse(v.replace(/\\'/g, "'")); } catch { return v.slice(1, -1); } }
  if (v.startsWith("'")) return v.slice(1, v.lastIndexOf("'"));
  if (v.startsWith('[')) { try { return JSON.parse(v.replace(/'([^']*)'/g, (m, s) => JSON.stringify(s)).replace(/,\s*]/, ']')); } catch { return []; } }
  if (v.startsWith('{')) {
    const o = {};
    for (const m of v.slice(1, -1).matchAll(/("?[\w.-]+"?)\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*')/g)) o[m[1].replace(/"/g, '')] = parseTomlValue(m[2]);
    return o;
  }
  return v;
}

/** Lee los mcp_servers de config.toml de Codex: {nombre: {config, managed}} */
function readCodex() {
  let text = '';
  try { text = fs.readFileSync(CODEX_FILE(), 'utf8'); } catch { return {}; }
  const out = {};
  let cur = null, inBlock = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === BEGIN) { inBlock = true; continue; }
    if (line === END) { inBlock = false; continue; }
    const h = /^\[mcp_servers\.("?)([^"\]]+)\1\]$/.exec(line);
    if (h) { cur = out[h[2]] = {config: {}, managed: inBlock}; continue; }
    if (/^\[/.test(line)) { cur = null; continue; }
    if (!cur || !line || line.startsWith('#')) continue;
    const kv = /^([\w-]+)\s*=\s*(.+)$/.exec(line);
    if (kv) cur.config[kv[1] === 'http_headers' ? 'headers' : kv[1]] = parseTomlValue(kv[2]);
  }
  return out;
}

/** Reescribe el bloque administrado de Arkon en config.toml. Nunca toca lo que el usuario escribió fuera. */
function writeCodex(servers) {
  const file = CODEX_FILE();
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  const mine = readCodex();
  const skipped = [];
  const blocks = [];
  for (const [name, c] of Object.entries(servers)) {
    if (mine[name] && !mine[name].managed) { skipped.push(name); continue; } // ya lo tiene el usuario a mano
    blocks.push(toToml(name, c));
  }
  const re = new RegExp('\\n?' + BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?' + END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\n?');
  const stripped = text.replace(re, '\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '');
  const block = blocks.length ? BEGIN + '\n' + blocks.join('\n\n') + '\n' + END + '\n' : '';
  const next = (stripped ? stripped.replace(/\s*$/, '\n') + (block ? '\n' : '') : '') + block;
  if (next === text) return {skipped, changed: false};
  fs.mkdirSync(path.dirname(file), {recursive: true});
  if (text && !fs.existsSync(file + '.arkon-respaldo')) fs.writeFileSync(file + '.arkon-respaldo', text, {mode: 0o600});
  fs.writeFileSync(file, next, {mode: 0o600});
  try { fs.chmodSync(file, 0o600); } catch {} // puede contener tokens de los conectores
  return {skipped, changed: true};
}

/** Conectores que Claude Code ya tiene (usuario y proyecto), solo lectura. */
function readClaude(root) {
  const out = {};
  const j = readJson(CLAUDE_FILE());
  if (j && j.mcpServers) for (const [n, c] of Object.entries(j.mcpServers)) out[n] = {config: c, scope: 'user'};
  if (j && root && j.projects && j.projects[root] && j.projects[root].mcpServers) for (const [n, c] of Object.entries(j.projects[root].mcpServers)) out[n] = out[n] || {config: c, scope: 'local'};
  const pj = root && readJson(path.join(root, '.mcp.json'));
  if (pj && pj.mcpServers) for (const [n, c] of Object.entries(pj.mcpServers)) out[n] = out[n] || {config: c, scope: 'project'};
  return out;
}

async function claudeRun(claudeCmd, args) {
  try { const r = await exec(claudeCmd, args, os.homedir(), {timeout: 30000, input: ''}); return {ok: true, out: r.stdout || ''}; }
  catch (e) { return {ok: false, out: String(e.message || e)}; }
}

/** Lleva los conectores de Arkon a Claude Code; quita los que Arkon puso y ya no existen. */
async function syncClaude(servers, synced, claudeCmd) {
  const have = readClaude(null);
  const errors = [], added = [];
  const prev = Object.keys(synced.claude || {});
  for (const name of prev) {
    if (!servers[name]) await claudeRun(claudeCmd, ['mcp', 'remove', name, '-s', 'user']); // solo los que puso Arkon
  }
  const now = {};
  for (const [name, c] of Object.entries(servers)) {
    const sig = JSON.stringify(c);
    if (have[name] && !(synced.claude || {})[name]) continue; // el usuario ya lo tenía configurado
    if (have[name] && (synced.claude || {})[name] === sig) { now[name] = sig; continue; }
    if (have[name]) await claudeRun(claudeCmd, ['mcp', 'remove', name, '-s', 'user']);
    const r = await claudeRun(claudeCmd, ['mcp', 'add-json', name, JSON.stringify(c), '-s', 'user']);
    if (r.ok) { now[name] = sig; added.push(name); } else errors.push(name + ': ' + r.out.slice(-200));
  }
  return {synced: now, errors, added};
}

/** Lista combinada para el panel. Los valores secretos se ocultan. */
function list(root) {
  const {servers} = readArkon();
  const codex = readCodex(), claude = readClaude(root);
  const names = new Set([...Object.keys(servers), ...Object.keys(codex), ...Object.keys(claude)]);
  return [...names].sort().map(name => {
    const c = servers[name] || (claude[name] && claude[name].config) || (codex[name] && codex[name].config) || {};
    return {name, arkon: !!servers[name], claude: !!claude[name], claudeScope: claude[name] && claude[name].scope, codex: !!codex[name],
      summary: describe(c)};
  });
}

function describe(c) {
  if (!c) return '';
  if (c.url) return c.url;
  const args = (c.args || []).map(a => /token|key|secret|password/i.test(a) ? '•••' : a);
  return [c.command, ...args].join(' ').slice(0, 160);
}

/** Agrega o reemplaza un conector y lo sincroniza. */
async function add(name, cfg, {claudeCmd = 'claude', root} = {}) {
  if (!validName(name)) throw new Error('Nombre no válido: usa letras, números, guiones o guion bajo.');
  const {servers, synced} = readArkon();
  servers[name] = normalize(cfg);
  return sync(servers, synced, claudeCmd);
}

async function remove(name, {claudeCmd = 'claude'} = {}) {
  const {servers, synced} = readArkon();
  delete servers[name];
  return sync(servers, synced, claudeCmd);
}

/** Copia a Arkon un conector que ya existe en Claude o Codex (para compartirlo con el otro). */
async function adopt(name, {claudeCmd = 'claude', root} = {}) {
  const claude = readClaude(root), codex = readCodex();
  const src = (claude[name] && claude[name].config) || (codex[name] && codex[name].config);
  if (!src) throw new Error('No encontré el conector ' + name + '.');
  return add(name, src, {claudeCmd, root});
}

async function sync(servers, synced, claudeCmd) {
  const cx = writeCodex(servers);
  const cl = await syncClaude(servers, synced, claudeCmd);
  writeArkon(servers, {claude: cl.synced});
  return {codexSkipped: cx.skipped, claudeErrors: cl.errors};
}

/** Rellena una plantilla del catálogo con las respuestas del usuario. */
function fromCatalog(id, answers = {}) {
  const item = CATALOG.find(c => c.id === id);
  if (!item) throw new Error('Conector desconocido: ' + id);
  const fill = v => typeof v === 'string' ? v.replace(/\{(\w+)\}|<(\w+)>/g, (m, a, b) => answers[a || b] !== undefined ? String(answers[a || b]) : m) : v;
  const c = JSON.parse(JSON.stringify(item.config));
  if (c.args) c.args = c.args.map(fill);
  if (c.headers) for (const k of Object.keys(c.headers)) c.headers[k] = fill(c.headers[k]);
  if (c.url) c.url = fill(c.url);
  { const miss = /\{(\w+)\}|<(\w+)>/.exec(JSON.stringify(c)); if (miss) throw new Error('Falta el dato: ' + (miss[1] || miss[2])); }
  return {name: item.name, config: c};
}

module.exports = {CATALOG, list, add, remove, adopt, fromCatalog, readArkon, readCodex, readClaude, writeCodex, toToml, normalize, describe, validName, ARKON_FILE, CODEX_FILE};
