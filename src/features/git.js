'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Git/GitHub, asistente de configuración y acciones sugeridas en los errores.
class GitFeature {
  // ---------- Git / GitHub ----------
  async gitForm() {
    await this.refreshGit();
    const g = this.gitInfo;
    if (!g.isRepo) { this.notice('Esta carpeta no es un repositorio Git. Ejecuta "git init" y conecta GitHub con "git remote add origin <url>".'); return; }
    const last = [...this.messages].reverse().find(m => m.role === 'changes' && m.status !== 'reverted');
    const task = last ? last.task : '';
    const gen = commitMsg.generate(task || 'cambios', last ? last.files.filter(f => !(last.reverted || []).includes(f.path)) : []);
    const message = gen.subject;
    // Cierra formularios anteriores sin usar
    this.messages.forEach(m => { if (m.role === 'git' && m.status === 'form') m.status = 'cancelled'; });
    this.add('git', '', {status: 'form', message, body: gen.body, branch: g.branch, defaultBranch: g.defaultBranch, suggestedBranch: g.branch !== g.defaultBranch ? g.branch : 'arkon/' + slug(task || 'cambios'), dirty: g.dirty, remote: g.remote});
  }
  async gitSubmit(m) {
    const g = this.msg(m.msgId);
    if (!g || g.status !== 'form') return;
    g.status = 'working'; this.save();
    try {
      g.params = {message: String(m.message || g.message).trim(), body: g.body || '', branch: String(m.branch || '').trim(), newBranch: !!m.newBranch, push: m.push !== false};
      const r = await gitLib.commitAndPush(this.project, g.params);
      g.status = 'done';
      g.result = r;
      g.text = (r.committed ? 'Commit ' + r.hash : 'Sin cambios nuevos para commit (' + r.hash + ')') + (r.pushed ? ' subido a origin/' + r.branch + '.' : ' en la rama ' + r.branch + '.');
      // Los cambios subidos se dan por aceptados
      this.messages.forEach(x => { if (x.role === 'changes' && x.status === 'pending') x.status = 'accepted'; });
      await this.refreshMarks();
    } catch (e) {
      g.status = 'error';
      g.text = e.message.slice(0, 800);
      g.explain = errorsLib.explain(e.message);
    }
    this.save();
    this.refreshGit();
  }

  async createPR(msgId) {
    const g = this.msg(msgId);
    if (!g || !g.result) return;
    const title = (g.params && g.params.message) || g.message;
    const body = ((g.body || '') + '\n\n_Creado con Arkon._').trim();
    g.prStatus = 'working'; this.save();
    try {
      const pr = await gitLib.createPullRequest(this.project, {branch: g.result.branch, title, body});
      g.pr = pr; g.prStatus = 'done';
      if (!pr.created && !pr.existing) await vscode.env.openExternal(vscode.Uri.parse(pr.url));
    } catch (e) { g.prStatus = 'error'; g.prError = e.message.slice(0, 400); }
    this.save();
  }

  // ---------- asistente y acciones de errores ----------
  async runSetup(force) {
    const checks = await setupLib.check({claudeCmd: cfg().get('claudeCommand', 'claude'), codexCmd: cfg().get('codexCommand', 'codex'), project: this.project});
    const ag = await this.detectAgents();
    checks.push(ag.grok
      ? {id: 'grok', label: 'Grok (opcional)', status: 'ok', detail: 'Instalado. Pruébalo para confirmar tu sesión y elígelo en Ajustes › Agentes.', action: {id: 'testGrok', label: 'Probar'}}
      : {id: 'grok', label: 'Grok (opcional)', status: 'skip', detail: 'No instalado. Puede encargarse de tareas pequeñas y ahorrar uso de Codex.', action: {id: 'installGrok', label: 'Cómo instalarlo'}});
    this.setup = {checks, at: new Date().toISOString()};
    const problems = checks.filter(x => x.status === 'error' || x.status === 'warn');
    if (!this.context.globalState.get('arkon.setupShown') || force) {
      await this.context.globalState.update('arkon.setupShown', true);
      if (problems.length || force) {
        this.messages.forEach(m => { if (m.role === 'setup' && m.status === 'open') m.status = 'closed'; });
        if (this.activeView === 'chat' || !force) this.add('setup', problems.length ? 'Faltan ' + problems.length + (problems.length === 1 ? ' cosa' : ' cosas') + ' por configurar' : 'Todo listo', {status: 'open'});
      }
    }
    this.push();
    return checks;
  }

  // ---------- asistente de primer uso ----------
  async welcomeStart() {
    await this.context.globalState.update('arkon.setupShown', true);
    this.messages.forEach(m => { if (m.role === 'bienvenida') m.status = 'closed'; });
    this.add('bienvenida', '', {step: 'lang', status: 'open'});
  }

  async welcomeAction(step, value) {
    const m = [...this.messages].reverse().find(x => x.role === 'bienvenida' && x.status === 'open');
    if (!m) return;
    const G = vscode.ConfigurationTarget.Global;
    if (step === 'lang') {
      if (['es', 'en'].includes(value)) await cfg().update('language', value, G);
      m.step = 'tools'; m.checking = true; this.save();
      try {
        m.checks = await setupLib.check({claudeCmd: cfg().get('claudeCommand', 'claude'), codexCmd: cfg().get('codexCommand', 'codex'), project: this.project});
        const ag = await this.detectAgents();
        m.checks.push(ag.grok ? {id: 'grok', label: 'Grok (opcional)', status: 'ok', detail: 'Instalado.'} : {id: 'grok', label: 'Grok (opcional)', status: 'skip', detail: 'No instalado. Puede ayudar con tareas pequeñas.', action: {id: 'installGrok', label: 'Cómo instalarlo'}});
        const local = await require('../../lib/llm').localStatus({ollamaUrl: cfg().get('ollamaUrl', '')}).catch(() => null);
        m.ollama = !!(local && local.ollama.running);
        m.checks.push(m.ollama ? {id: 'ollama', label: 'Ollama (opcional)', status: 'ok', detail: local.ollama.models.length + ' modelos'} : {id: 'ollama', label: 'Ollama (opcional)', status: 'skip', detail: 'Para trabajar en modo privado, sin internet.', action: {id: 'installOllama', label: 'Instalar'}});
      } catch {}
      m.checking = false;
    } else if (step === 'recheck') {
      return this.welcomeAction('lang', null);
    } else if (step === 'tools') {
      m.step = 'mode';
    } else if (step === 'mode') {
      if (value === 'private') { await cfg().update('localProvider', 'ollama', G); await this.setPrivate(true); }
      else if (value === 'apikey') { await cfg().update('brain', 'openrouter', G); await this.saveKey('openrouter'); }
      else { await cfg().update('privateMode', false, G); await cfg().update('brain', 'claude', G); }
      m.mode = value; m.step = 'try';
    } else if (step === 'done' || step === 'skip') {
      m.status = 'closed'; m.step = 'done';
      await this.context.globalState.update('arkon.welcomeDone', true);
    } else if (step === 'try') {
      m.status = 'closed';
      await this.context.globalState.update('arkon.welcomeDone', true);
      this.save();
      if (value === 'explain') await this.task('/explica de qué trata este proyecto y cómo está organizado');
      else if (value === 'map') await this.openMap();
      else if (value === 'look') await this.task('/ver');
      return;
    }
    this.save();
  }

  async saveIdentity(name, email, msgId) {
    if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { vscode.window.showWarningMessage('Arkon: escribe tu nombre y un correo válido.'); return; }
    await gitLib.setIdentity(this.project, name, email);
    vscode.window.setStatusBarMessage('Arkon: identidad de Git guardada', 2500);
    const m = msgId ? this.msg(msgId) : null;
    if (m && m.role === 'identity') m.status = 'done';
    // Si un envío a GitHub falló por esto, se reintenta solo
    const g = [...this.messages].reverse().find(x => x.role === 'git' && x.status === 'error' && x.explain && /quién eres/.test(x.explain.title));
    if (g && g.params) { g.status = 'form'; this.save(); await this.gitSubmit({msgId: g.id, ...g.params}); }
    await this.runSetup(false);
    this.save();
  }

  async doAction(id, m) {
    const msg = m.msgId ? this.msg(m.msgId) : null;
    const term = (name, cmd) => { const t = vscode.window.createTerminal({name, cwd: this.project || undefined, env: buildEnv()}); t.show(); t.sendText(cmd); };
    switch (id) {
      case 'gitIdentity': {
        const cur = await gitLib.getIdentity(this.project);
        this.messages.forEach(x => { if (x.role === 'identity' && x.status === 'open') x.status = 'closed'; });
        this.add('identity', '', {status: 'open', name: cur.name, email: cur.email});
        break;
      }
      case 'githubLogin':
        try { await vscode.authentication.getSession('github', ['repo'], {createIfNone: true}); vscode.window.showInformationMessage('Arkon: sesión de GitHub iniciada. Vuelve a intentar el envío.'); }
        catch (e) { vscode.window.showWarningMessage('Arkon: no se completó el inicio de sesión en GitHub.'); }
        if (msg && msg.role === 'git' && msg.params) { msg.status = 'form'; this.save(); await this.gitSubmit({msgId: msg.id, ...msg.params}); }
        break;
      case 'gitPullRetry': {
        const g = msg && msg.role === 'git' ? msg : null;
        try {
          const r = await gitLib.pullAndPush(this.project, g && g.params && g.params.newBranch ? g.params.branch : '');
          if (g) { g.status = 'done'; g.result = {...(g.result || {}), branch: r.branch, hash: r.hash, pushed: true, committed: true}; g.text = 'Cambios traídos y subidos a origin/' + r.branch + ' (' + r.hash + ').'; g.explain = null; }
        } catch (e) { if (g) { g.text = e.message.slice(0, 800); g.explain = errorsLib.explain(e.message); } else this.fail('No se pudo traer los cambios', e); }
        this.save(); this.refreshGit();
        break;
      }
      case 'gitPushUpstream':
        if (msg && msg.params) { msg.status = 'form'; this.save(); await this.gitSubmit({msgId: msg.id, ...msg.params, push: true}); }
        break;
      case 'gitInit':
        await require('./lib/util').exec('git', ['init'], this.project);
        this.notice('Git inicializado en el proyecto.');
        this.refreshGit();
        break;
      case 'openScm': await vscode.commands.executeCommand('workbench.view.scm'); break;
      case 'openSetup': this.activeView = 'skills'; await this.runSetup(false); break;
      case 'loginClaude': term('Arkon · Claude', cfg().get('claudeCommand', 'claude') + ' auth login'); break;
      case 'loginCodex': term('Arkon · Codex', cfg().get('codexCommand', 'codex') + ' login'); break;
      case 'flowDirect': await cfg().update('flowMode', 'direct', vscode.ConfigurationTarget.Global); this.push(); break;
      case 'stopServers': this.stopServers(); break;
      case 'askFix':
        if (msg && this.state === 'idle') {
          const task = 'Resuelve este problema: ' + (msg.explain ? msg.explain.title : 'error');
          this.add('user', task);
          await this.runCodex({task, plan: null, skills: [], mentionsText: 'Salida del error:\n' + (msg.raw || msg.text || '').slice(-2500)});
        }
        break;
      case 'installClaude': case 'installCodex': case 'installGit': case 'installNode': case 'installGrok':
        await vscode.env.openExternal(vscode.Uri.parse(setupLib.INSTALL[id]));
        break;
      case 'installKeyring': {
        const cmd = setupLib.KEYRING_CMD();
        if (!cmd) { vscode.window.showInformationMessage(setupLib.keyringHelp()); break; }
        const ok = await vscode.window.showInformationMessage('Arkon abrirá una terminal con este comando (te pedirá tu contraseña). Después cierra sesión y vuelve a entrar:\n' + cmd, {modal: true}, 'Abrir terminal');
        if (ok === 'Abrir terminal') term('Arkon · llavero', cmd);
        break;
      }
      case 'installOllama': await this.installOllama(); break;
      case 'dismiss': if (msg) { msg.status = 'closed'; this.save(); } break;
      case 'fixVerify':
        if (msg && this.state === 'idle') {
          msg.actions = []; this.save();
          const task = 'Haz que la verificación pase (' + (msg.results || []).filter(r => !r.ok).map(r => r.label).join(', ') + ')';
          this.add('user', task);
          await this.runCodex({task, plan: null, skills: [], agent: 'codex', mentionsText: 'Salida de la verificación que falló:\n' + (msg.failureText || '').slice(-4000)});
        }
        break;
      case 'testGrok': await this.testAgent('grok'); break;
      case 'loginGrok': this.loginAgent('grok'); break;
    }
  }


  /** /pr [número]: revisión de código del PR (con gh) o de la rama actual contra la principal. */
  async reviewPR(arg, fromChat) {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    const num = /^#?(\d{1,7})$/.exec(String(arg || '').trim());
    // Con GitHub conectado: lista de PRs o el PR con su diff, comentarios en línea y revisión con IA
    if (!/^(local|rama|mi rama)$/i.test(String(arg || '').trim()) && this.prRepo && await this.prRepo().catch(() => null)) {
      if (!fromChat) this.add('user', '/pr ' + (arg || '').trim());
      if (num) await this.prOpen(+num[1]); else await this.prList();
      return;
    }
    let diff = '', label = '';
    try {
      if (num) {
        const r = await runProcess('gh', ['pr', 'diff', num[1], '--color=never'], {cwd: this.project, timeout: 60000});
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().slice(-300) || 'gh no respondió');
        diff = r.stdout; label = 'el pull request #' + num[1];
      } else {
        const g = await gitLib.info(this.project);
        if (!g.isRepo) { this.notice('Este proyecto no es un repositorio de Git.'); return; }
        const base = g.defaultBranch || 'main';
        const mb = await runProcess('git', ['merge-base', 'HEAD', base], {cwd: this.project, timeout: 20000});
        const from = mb.code === 0 ? mb.stdout.trim() : 'HEAD';
        const r = await runProcess('git', ['diff', '--no-color', '--no-ext-diff', from], {cwd: this.project, timeout: 60000, maxBuffer: 20000000});
        diff = r.stdout; label = g.branch && g.branch !== base ? 'la rama ' + g.branch + ' contra ' + base : 'los cambios sin commit';
      }
    } catch (e) { this.notice('No se pudo obtener el diff' + (num ? ' (¿instalaste gh y tienes sesión? gh auth login)' : '') + ': ' + String(e.message || e).slice(0, 200)); return; }
    // Nunca se envían archivos de claves
    const blocks = diff.split(/^(?=diff --git )/m).filter(b => b.trim() && !mentionsLib.isSecretFile((/^diff --git a\/(\S+)/.exec(b) || [])[1] || ''));
    diff = blocks.join('');
    if (!diff.trim()) { this.notice('No hay cambios que revisar en ' + label + '.'); return; }
    const max = 60000;
    const cut = diff.length > max;
    if (!fromChat) this.add('user', '/pr ' + (arg || '').trim());
    await this.answer({task: 'Revisa ' + label + ' como un revisor de código senior. Ordena los hallazgos por gravedad (errores, seguridad, rendimiento, legibilidad), cita archivo y línea, y propone la corrección concreta. Si todo está bien, dilo en una línea.' + (cut ? ' (El diff se recortó por tamaño.)' : ''),
      mentionsText: 'DIFF DE ' + label.toUpperCase() + ':\n```diff\n' + redact(diff.slice(0, max)).text + '\n```', images: []});
  }
}

module.exports = GitFeature;
