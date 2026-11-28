'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Agentes externos (Grok y otros): detección, prueba de conexión e inicio de sesión.
class AgentsFeature {
  async detectAgents() {
    const status = {};
    const c = cfg();
    for (const a of [{id: 'claude', command: c.get('claudeCommand', 'claude')}, {id: 'codex', command: c.get('codexCommand', 'codex')}, ...agentsLib.list(c).filter(x => !x.main)]) {
      try { const r = await runProcess(a.command, ['--version'], {timeout: 10000}); status[a.id] = r.code === 0; }
      catch { status[a.id] = false; }
    }
    this.agentStatus = status;
    this.push();
    return status;
  }

  /** Prueba real de un agente: una instrucción mínima para saber si responde (sesión, cuota). */
  async testAgent(id) {
    const c = cfg();
    const ask = 'Responde solo con la palabra OK.';
    const cwd = this.project || os.homedir();
    let cmd, args, input;
    if (id === 'claude') { cmd = c.get('claudeCommand', 'claude'); args = ['-p', '--output-format', 'json', '--max-turns', '1', '--model', 'haiku']; input = ask; }
    else if (id === 'codex') { cmd = c.get('codexCommand', 'codex'); args = ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '-']; input = ask; }
    else {
      const a = agentsLib.find(c, id);
      if (!a) return;
      const run = agentsLib.plan(a, {prompt: ask, cwd, images: []});
      const v = a.kind === 'grok' ? {args: ['-p', ask, '--output-format', 'json']} : run.variants[0];
      run.cleanup();
      cmd = a.command; args = v.args; input = v.input;
    }
    this.agentHealth[id] = {state: 'testing', at: new Date().toISOString()};
    this.push();
    let h;
    try {
      const r = await runProcess(cmd, args, {cwd, input, timeout: 180000});
      const all = stripAnsi(r.stdout + '\n' + r.stderr);
      if (r.code === 0 && /\bOK\b/i.test(all)) h = {state: 'ok', detail: 'Responde correctamente'};
      else if (/rate.?limit|usage limit|quota|429|limit reached|upgrade|subscription|credit/i.test(all)) h = {state: 'limit', detail: 'Sin cuota disponible por ahora'};
      else if (/not logged in|sign in|log in|login|unauthori[sz]ed|401|api key|authentication|oauth/i.test(all)) h = {state: 'auth', detail: 'Sin sesión iniciada'};
      else h = {state: 'error', detail: (all.trim().split('\n').find(l => l.trim()) || ('código ' + r.code)).slice(0, 160)};
    } catch (e) {
      h = {state: 'missing', detail: 'No está instalado o no se encuentra'};
    }
    h.at = new Date().toISOString();
    this.agentHealth[id] = h;
    await this.context.globalState.update('arkon.agentHealth', this.agentHealth);
    this.push();
    return h;
  }

  loginAgent(id) {
    const c = cfg();
    const map = {claude: c.get('claudeCommand', 'claude'), codex: c.get('codexCommand', 'codex') + ' login', grok: c.get('grokCommand', 'grok')};
    const cmd = map[id];
    if (!cmd) return;
    const t = vscode.window.createTerminal({name: 'Arkon · iniciar sesión', cwd: this.project || undefined, env: buildEnv()});
    t.show(); t.sendText(cmd);
    if (id === 'grok') vscode.window.showInformationMessage('Arkon: Grok abrirá el navegador para iniciar sesión. Al terminar, pulsa "Probar" en Ajustes › Agentes.');
    else vscode.window.showInformationMessage('Arkon: completa el inicio de sesión en la terminal y luego pulsa "Probar".');
  }

  agentRows() {
    const c = cfg();
    const st = this.agentStatus || {};
    const small = this.agentFor('smallTaskAgent'), planEx = c.get('planExecutor', 'codex');
    const rows = [{id: 'claude', name: 'Claude', roles: ['Planifica y divide']}, ...agentsLib.list(c).map(a => ({id: a.id, name: a.name, main: !!a.main, roles: []}))];
    for (const r of rows) {
      if (r.id === 'codex') r.roles.push('Principal y respaldo');
      if (small === r.id) r.roles.push('Tareas pequeñas');
      if (planEx === r.id && r.id !== 'codex') r.roles.push('Ejecuta planes');
      if (r.id === 'codex' && planEx === 'codex') r.roles.push('Ejecuta planes');
      r.installed = st[r.id] === undefined ? (r.id === 'claude' || r.id === 'codex') : st[r.id];
      r.health = this.agentHealth[r.id] || null;
      r.canLogin = ['claude', 'codex', 'grok'].includes(r.id);
      r.installUrl = r.id === 'grok' ? 'installGrok' : r.id === 'claude' ? 'installClaude' : r.id === 'codex' ? 'installCodex' : '';
    }
    return rows;
  }


  showView(name) { this.activeView = name; if (name === 'skills') this.skills(true); vscode.commands.executeCommand('workbench.view.extension.arkon'); this.push(); }
}

module.exports = AgentsFeature;
