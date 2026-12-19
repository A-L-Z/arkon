'use strict';
// Agentes que ejecutan trabajo (además de Codex): Grok y cualquier CLI que el usuario agregue.
// Claude decide QUÉ hacer; estos agentes lo HACEN. Todos se controlan igual:
// se lanzan sin intervención, se lee su respuesta y, si fallan, Arkon pasa la tarea a Codex.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

/**
 * Agentes disponibles según la configuración.
 * customAgents (ajuste duoAI.customAgents): [{name, command, args:[…], stdin?:bool}]
 * En args se pueden usar {prompt}, {promptFile}, {cwd} e {images}.
 */
function list(cfg) {
  const out = [{id: 'codex', name: 'Codex', main: true}];
  out.push({id: 'grok', name: 'Grok', command: cfg.get('grokCommand', 'grok'), kind: 'grok', model: cfg.get('grokModel', '')});
  for (const a of cfg.get('customAgents', []) || []) {
    if (!a || !a.name || !a.command) continue;
    if (a.protocol === 'acp') { out.push({id: 'custom:' + a.name, name: a.name, command: a.command, kind: 'acp', args: Array.isArray(a.args) ? a.args.map(String) : []}); continue; }
    out.push({id: 'custom:' + a.name, name: a.name, command: a.command, kind: 'custom', args: Array.isArray(a.args) ? a.args : ['{prompt}'], stdin: !!a.stdin});
  }
  return out;
}

function find(cfg, id) { return list(cfg).find(a => a.id === id) || null; }

function tmpFile(ext, content) {
  const f = path.join(os.tmpdir(), 'arkon-' + crypto.randomBytes(6).toString('hex') + ext);
  fs.writeFileSync(f, content);
  return f;
}

/**
 * Variantes de ejecución, de la más completa a la más simple.
 * Si la versión instalada no reconoce una opción, Arkon prueba la siguiente.
 * Devuelve {variants:[{args, input}], cleanup()}
 */
function plan(agent, {prompt, cwd, images, resumeId}) {
  const files = [];
  const cleanup = () => files.forEach(f => { try { fs.rmSync(f, {force: true}); } catch {} });
  if (agent.kind === 'grok') {
    const pf = tmpFile('.md', prompt); files.push(pf);
    const model = agent.model ? ['-m', agent.model] : [];
    const resume = resumeId ? ['-r', resumeId] : [];
    return {cleanup, variants: [
      {args: ['--prompt-file', pf, '--output-format', 'json', '--always-approve', '--cwd', cwd, ...model, ...resume]},
      {args: ['-p', prompt, '--output-format', 'json', '--yolo', '--cwd', cwd, ...model]},
      {args: ['-p', prompt, '--yolo']},
      {args: ['-p', prompt]}
    ]};
  }
  // Agente personalizado
  let pf = '';
  const need = agent.args.some(a => String(a).includes('{promptFile}'));
  if (need) { pf = tmpFile('.md', prompt); files.push(pf); }
  const args = [];
  for (const a of agent.args) {
    const s = String(a);
    if (s === '{images}') { (images || []).forEach(i => args.push(i.path)); continue; }
    args.push(s.replace('{prompt}', prompt).replace('{promptFile}', pf).replace('{cwd}', cwd));
  }
  return {cleanup, variants: [{args, input: agent.stdin ? prompt : undefined}]};
}

/** Interpreta la salida: {text, sessionId, tokens, cost, isError} */
function parse(agent, stdout) {
  const t = String(stdout || '').trim();
  if (agent.kind === 'grok' && t.startsWith('{')) {
    try {
      // Puede venir más de un objeto; el último es el resultado
      const lines = t.split('\n').filter(l => l.trim().startsWith('{'));
      const obj = JSON.parse(lines.length > 1 ? lines[lines.length - 1] : t);
      const u = obj.usage || {};
      const tokens = (u.input_tokens || u.prompt_tokens || 0) + (u.output_tokens || u.completion_tokens || 0);
      return {text: String(obj.text || obj.result || ''), sessionId: obj.sessionId || obj.session_id || null, tokens, cost: obj.cost || 0,
        isError: !!obj.is_error || /error|refus/i.test(String(obj.stopReason || ''))};
    } catch { /* texto plano */ }
  }
  return {text: t, sessionId: null, tokens: 0, cost: 0, isError: false};
}

/** Señales de que el agente gratuito llegó a su límite o no tiene sesión: se pasa a Codex. */
function isLimitOrAuth(text) {
  return /rate.?limit|usage limit|quota|429|limit reached|upgrade|subscription|not logged in|sign in|log in|unauthori[sz]ed|401|api key/i.test(text || '');
}

module.exports = {list, find, plan, parse, isLimitOrAuth};
