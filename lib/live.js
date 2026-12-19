'use strict';
// Ver a la IA trabajar en vivo: convierte los eventos de Codex (`codex exec --json`) en pasos cortos
// ("Lee src/app.js", "Ejecuta npm test", "Edita index.html") para mostrarlos mientras trabaja.
// Acepta el formato nuevo (item.started / item.completed) y el anterior (msg.type = exec_command_begin…).

const MAX_STEPS = 80;

function oneLine(s, n = 140) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n); }

/** Quita el envoltorio "bash -lc '…'" de los comandos de Codex. */
function cleanCommand(cmd) {
  if (Array.isArray(cmd) && cmd.length >= 3 && /(?:^|\/)(?:ba|z)?sh$/.test(cmd[0]) && /^-l?c$/.test(cmd[1])) return oneLine(cmd.slice(2).join(' '), 160);
  let c = Array.isArray(cmd) ? cmd.join(' ') : String(cmd || '');
  const m = /^(?:\/\S*\/)?(?:ba|z)?sh\s+-l?c\s+(['"])([\s\S]*)\1$/.exec(c.trim());
  if (m) c = m[2];
  return oneLine(c, 160);
}

/** ¿Es un comando que solo lee? (para decir "Lee" en lugar de "Ejecuta") */
function readTarget(cmd) {
  const m = /^(?:cat|head|tail|less|nl|sed -n [^ ]+|bat)\s+(?:-\S+\s+)*([^\s|;&]+)\s*$/.exec(cmd);
  return m ? m[1] : '';
}

class LiveSteps {
  constructor() { this.steps = []; this.buf = ''; this.byId = new Map(); this.tokens = 0; this.sessionId = ''; this.lastMessage = ''; }

  /** Pasa texto de la salida estándar; devuelve true si hubo pasos nuevos. */
  feed(chunk) {
    this.buf += String(chunk || '');
    let changed = false, i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
      if (!line || line[0] !== '{') continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (this.event(ev)) changed = true;
    }
    if (this.buf.length > 1e6) this.buf = '';
    return changed;
  }

  add(step, id) {
    const s = {k: step.k, t: step.t, ok: step.ok, at: Date.now()};
    if (id && this.byId.has(id)) { Object.assign(this.byId.get(id), s); return true; }
    this.steps.push(s);
    if (id) this.byId.set(id, s);
    if (this.steps.length > MAX_STEPS) this.steps.splice(0, this.steps.length - MAX_STEPS);
    return true;
  }

  event(ev) {
    // Formato nuevo
    if (ev.type === 'thread.started' && ev.thread_id) { this.sessionId = ev.thread_id; return false; }
    if (ev.type === 'turn.completed' && ev.usage) { this.tokens += (ev.usage.input_tokens || 0) + (ev.usage.output_tokens || 0); return false; }
    if ((ev.type === 'item.started' || ev.type === 'item.updated' || ev.type === 'item.completed') && ev.item) {
      const it = ev.item, done = ev.type === 'item.completed';
      switch (it.type) {
        case 'command_execution': {
          const cmd = cleanCommand(it.command);
          const file = readTarget(cmd);
          const ok = done ? (it.exit_code === undefined || it.exit_code === null ? undefined : it.exit_code === 0) : undefined;
          return this.add(file ? {k: 'read', t: file, ok} : {k: 'cmd', t: cmd, ok}, it.id);
        }
        case 'file_change': {
          const files = (it.changes || []).map(c => c.path).filter(Boolean);
          if (!files.length) return false;
          let any = false;
          for (const f of files.slice(0, 8)) any = this.add({k: 'edit', t: String(f).replace(/^\.\//, ''), ok: done ? it.status !== 'failed' : undefined}, it.id + ':' + f) || any;
          return any;
        }
        case 'reasoning': if (!done) return false; return it.text ? this.add({k: 'think', t: oneLine(String(it.text).replace(/\*\*/g, ''), 120)}, it.id) : false;
        case 'agent_message': if (done && it.text) this.lastMessage = String(it.text); return false;
        case 'mcp_tool_call': return this.add({k: 'tool', t: oneLine((it.server ? it.server + ' · ' : '') + (it.tool || '')), ok: done ? it.status !== 'failed' : undefined}, it.id);
        case 'web_search': return it.query ? this.add({k: 'search', t: oneLine(it.query)}, it.id) : false;
        case 'todo_list': return false;
        case 'error': return it.message ? this.add({k: 'error', t: oneLine(it.message)}, it.id) : false;
      }
      return false;
    }
    // Formato anterior
    const m = ev.msg || ev;
    switch (m.type) {
      case 'session_configured': if (m.session_id) this.sessionId = m.session_id; return false;
      case 'exec_command_begin': { const cmd = cleanCommand(m.command); const file = readTarget(cmd); return this.add(file ? {k: 'read', t: file} : {k: 'cmd', t: cmd}, m.call_id); }
      case 'exec_command_end': return m.call_id && this.byId.has(m.call_id) ? this.add({...this.byId.get(m.call_id), ok: m.exit_code === 0}, m.call_id) : false;
      case 'patch_apply_begin': { let any = false; for (const f of Object.keys(m.changes || {}).slice(0, 8)) any = this.add({k: 'edit', t: f}, (m.call_id || '') + ':' + f) || any; return any; }
      case 'agent_reasoning': return m.text ? this.add({k: 'think', t: oneLine(String(m.text).replace(/\*\*/g, ''), 120)}) : false;
      case 'agent_message': if (m.message) this.lastMessage = String(m.message); return false;
      case 'token_count': if (m.info && m.info.total_token_usage) this.tokens = m.info.total_token_usage.total_tokens || this.tokens; return false;
    }
    return false;
  }

  /** Últimos pasos, para mostrar. */
  recent(n = 12) { return this.steps.slice(-n).map(s => ({k: s.k, t: s.t, ok: s.ok})); }

  /** Resumen: cuántos archivos leyó/editó y cuántos comandos corrió. */
  summary() {
    const c = {read: new Set(), edit: new Set(), cmd: 0};
    for (const s of this.steps) { if (s.k === 'read') c.read.add(s.t); else if (s.k === 'edit') c.edit.add(s.t); else if (s.k === 'cmd') c.cmd++; }
    return {read: c.read.size, edit: c.edit.size, cmd: c.cmd};
  }
}

module.exports = {LiveSteps, cleanCommand, readTarget};
