'use strict';
// Agent Client Protocol (ACP): el estándar abierto para conectar editores con agentes de IA
// (Gemini CLI, Claude Code y Codex con su adaptador, Goose, OpenCode, Qwen Code…).
// Arkon actúa como "cliente": lanza el agente, le da la tarea y atiende lo que pide:
//  - leer/escribir archivos: SOLO dentro del proyecto y nunca archivos de claves (.env, llaves…)
//  - permisos: se aprueban una vez (allow_once) los de editar/leer; ejecutar comandos solo si tú
//    permitiste ayudantes sin modo protegido (allowExecute)
// Mensajes JSON-RPC 2.0, uno por línea, por la entrada y salida estándar del agente.
const fs = require('fs');
const path = require('path');
const {spawn} = require('child_process');

const SECRET = /(^|[\\/])(\.env(\.[^\\/]*)?|id_rsa|id_ed25519|.*\.pem|.*\.key|credentials(\.json)?|\.npmrc|\.netrc|\.git-credentials)$/i;

/** ¿La ruta está dentro del proyecto (sin trucos con .. o enlaces) y no es de claves? */
function safePath(root, p) {
  if (!p || typeof p !== 'string') return null;
  const abs = path.resolve(root, p);
  let realRoot = root;
  try { realRoot = fs.realpathSync(root); } catch {}
  let real = abs;
  try { real = fs.realpathSync(abs); } catch { try { real = path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs)); } catch {} }
  const inside = r => r === realRoot || r.startsWith(realRoot + path.sep);
  if (!inside(real) && !(abs === root || abs.startsWith(root + path.sep))) return null;
  if (!inside(real)) return null;
  if (SECRET.test(abs) || /[\\/]\.git[\\/]/.test(abs)) return null;
  return abs;
}

/** Elige la opción de permiso: aprobar una vez lo permitido; si no, rechazar. */
function pickPermission(params, {allowExecute}) {
  const tc = params && params.toolCall || {};
  const kind = String(tc.kind || '').toLowerCase();
  const opts = (params && params.options) || [];
  const allow = opts.find(o => o.kind === 'allow_once') || opts.find(o => /allow/.test(o.kind || ''));
  const reject = opts.find(o => o.kind === 'reject_once') || opts.find(o => /reject/.test(o.kind || ''));
  const risky = kind === 'execute' || kind === 'delete' || kind === 'move' || kind === 'fetch';
  if (allow && (!risky || allowExecute)) return {outcome: {outcome: 'selected', optionId: allow.optionId}};
  if (reject) return {outcome: {outcome: 'selected', optionId: reject.optionId}};
  return {outcome: {outcome: 'cancelled'}};
}

/**
 * Ejecuta una tarea con un agente ACP.
 * opts: {command, args, cwd, prompt, env, timeout, allowExecute, onStep(step), onSpawn(child)}
 * Devuelve {text, stopReason, steps, error}
 */
function run(opts) {
  return new Promise(resolve => {
    const {command, args = [], cwd, prompt, env, timeout = 30 * 60000, allowExecute = false, onStep, onSpawn} = opts;
    let child;
    try { child = spawn(command, args, {cwd, env: env || process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: process.platform === 'win32'}); }
    catch (e) { resolve({text: '', error: e}); return; }
    if (onSpawn) onSpawn(child);
    let buf = '', stderr = '', seq = 0, done = false, sessionId = null, text = '';
    const pending = new Map();
    const steps = [];
    const tools = new Map();
    const finish = res => { if (done) return; done = true; clearTimeout(timer); try { child.stdin.end(); } catch {} setTimeout(() => { try { child.kill(); } catch {} }, 500); resolve({...res, steps, text: res.text !== undefined ? res.text : text}); };
    const timer = setTimeout(() => finish({error: new Error('Tiempo agotado.')}), timeout);
    const write = obj => { try { child.stdin.write(JSON.stringify(obj) + '\n'); } catch {} };
    const call = (method, params) => new Promise((res, rej) => { const id = ++seq; pending.set(id, {res, rej}); write({jsonrpc: '2.0', id, method, params}); });
    const reply = (id, result, error) => write(error ? {jsonrpc: '2.0', id, error} : {jsonrpc: '2.0', id, result: result === undefined ? null : result});
    const step = s => { steps.push(s); if (steps.length > 200) steps.shift(); if (onStep) onStep(s); };

    const onRequest = (msg) => {
      const p = msg.params || {};
      try {
        switch (msg.method) {
          case 'session/request_permission': return reply(msg.id, pickPermission(p, {allowExecute}));
          case 'fs/read_text_file': {
            const f = safePath(cwd, p.path);
            if (!f) return reply(msg.id, null, {code: -32602, message: 'Fuera del proyecto o archivo protegido'});
            let content = fs.readFileSync(f, 'utf8');
            if (p.line || p.limit) { const L = content.split('\n'); const a = Math.max(0, (p.line || 1) - 1); content = L.slice(a, p.limit ? a + p.limit : undefined).join('\n'); }
            return reply(msg.id, {content});
          }
          case 'fs/write_text_file': {
            const f = safePath(cwd, p.path);
            if (!f) return reply(msg.id, null, {code: -32602, message: 'Fuera del proyecto o archivo protegido'});
            fs.mkdirSync(path.dirname(f), {recursive: true});
            fs.writeFileSync(f, String(p.content || ''));
            step({k: 'edit', t: path.relative(cwd, f).replace(/\\/g, '/'), ok: true});
            return reply(msg.id, null);
          }
          default: return reply(msg.id, null, {code: -32601, message: 'Arkon no ofrece ' + msg.method});
        }
      } catch (e) { reply(msg.id, null, {code: -32603, message: String(e.message || e).slice(0, 200)}); }
    };

    const onUpdate = (u) => {
      if (!u) return;
      switch (u.sessionUpdate) {
        case 'agent_message_chunk': if (u.content && u.content.type === 'text') text += u.content.text; break;
        case 'agent_thought_chunk': break;
        case 'tool_call': {
          const kind = String(u.kind || '');
          const k = kind === 'read' ? 'read' : kind === 'edit' ? 'edit' : kind === 'execute' ? 'cmd' : kind === 'search' ? 'search' : 'tool';
          const loc = (u.locations || [])[0];
          const s = {k, t: String(loc && loc.path ? path.relative(cwd, loc.path).replace(/\\/g, '/') : (u.title || kind)).slice(0, 160)};
          tools.set(u.toolCallId, s); step(s); break;
        }
        case 'tool_call_update': { const s = tools.get(u.toolCallId); if (s && (u.status === 'completed' || u.status === 'failed')) { s.ok = u.status === 'completed'; if (onStep) onStep(s); } break; }
        case 'plan': break;
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line || line[0] !== '{') continue;
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        if (msg.method && msg.id !== undefined) onRequest(msg);
        else if (msg.method === 'session/update') onUpdate(msg.params && msg.params.update);
        else if (msg.id !== undefined && pending.has(msg.id)) { const p = pending.get(msg.id); pending.delete(msg.id); msg.error ? p.rej(Object.assign(new Error(msg.error.message || 'Error del agente'), {code: msg.error.code})) : p.res(msg.result); }
      }
      if (buf.length > 5e6) buf = '';
    });
    child.stderr.on('data', d => { stderr = (stderr + d).slice(-20000); });
    child.on('error', e => finish({error: e}));
    child.on('close', code => { if (!done) finish({error: new Error('El agente terminó (código ' + code + '). ' + stderr.slice(-800))}); });

    (async () => {
      try {
        const init = await call('initialize', {protocolVersion: 1, clientCapabilities: {fs: {readTextFile: true, writeTextFile: true}, terminal: false}, clientInfo: {name: 'Arkon', version: '6'}});
        const s = await call('session/new', {cwd, mcpServers: []}).catch(async e => {
          // El agente pide iniciar sesión: se intenta con su primer método (normalmente la sesión que ya tienes en su CLI)
          if (e.code === -32000 && init && (init.authMethods || []).length) { await call('authenticate', {methodId: init.authMethods[0].id}); return call('session/new', {cwd, mcpServers: []}); }
          throw e;
        });
        sessionId = s && s.sessionId;
        if (!sessionId) throw new Error('El agente no abrió la sesión.');
        const r = await call('session/prompt', {sessionId, prompt: [{type: 'text', text: prompt}]});
        finish({stopReason: r && r.stopReason, error: r && r.stopReason === 'refusal' ? new Error('El agente se negó a hacer la tarea.') : null});
      } catch (e) {
        finish({error: new Error((e.code === -32000 ? 'El agente necesita que inicies sesión en él: ' : '') + String(e.message || e).slice(0, 600) + (stderr ? ' · ' + stderr.slice(-400) : ''))});
      }
    })();
  });
}

/** Agentes ACP conocidos (el comando lo instalas tú). */
const PRESETS = [
  {name: 'Gemini CLI', command: 'gemini', args: ['--experimental-acp'], url: 'https://github.com/google-gemini/gemini-cli'},
  {name: 'Claude Code (ACP)', command: 'npx', args: ['-y', '@zed-industries/claude-code-acp'], url: 'https://github.com/zed-industries/claude-code-acp'},
  {name: 'Codex (ACP)', command: 'npx', args: ['-y', '@zed-industries/codex-acp'], url: 'https://github.com/zed-industries/codex-acp'},
  {name: 'Qwen Code', command: 'qwen', args: ['--experimental-acp'], url: 'https://github.com/QwenLM/qwen-code'},
  {name: 'Goose', command: 'goose', args: ['acp'], url: 'https://block.github.io/goose/'},
  {name: 'OpenCode', command: 'opencode', args: ['acp'], url: 'https://opencode.ai'}
];

module.exports = {run, safePath, pickPermission, PRESETS};
