'use strict';
const {vscode, t, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Skills, memoria del proyecto, selección de proyecto y diagnóstico.
class ProjectFeature {
  // ---------- skills ----------
  skillToggle(id) {
    const sk = this.skills().find(s => s.id === id);
    if (sk && sk.fromProject) {
      const on = new Set(this.context.globalState.get('arkon.skillsProjectEnabled', []));
      if (on.has(id)) on.delete(id); else on.add(id);
      this.context.globalState.update('arkon.skillsProjectEnabled', [...on]);
      this.skills(true); this.push();
      return;
    }
    const disabled = new Set(this.context.globalState.get('arkon.skillsDisabled', []));
    if (disabled.has(id)) disabled.delete(id); else disabled.add(id);
    this.context.globalState.update('arkon.skillsDisabled', [...disabled]);
    this.skills(true); this.push();
  }
  async skillOpen(id) {
    const s = this.skills().find(x => x.id === id);
    if (s) await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(s.file)));
  }
  async skillImport() {
    const kind = await vscode.window.showQuickPick([
      {label: 'Desde GitHub', description: 'Pega la dirección del repositorio o de la carpeta de la skill', value: 'git'},
      {label: 'Carpeta', description: 'Una carpeta que contiene SKILL.md', value: 'folder'},
      {label: 'Archivo .zip o .skill', value: 'zip'}
    ], {placeHolder: 'Instalar skill desde…'});
    if (!kind) return;
    if (kind.value === 'git') { await this.skillFromGit(''); return; }
    const picked = await vscode.window.showOpenDialog(kind.value === 'folder'
      ? {canSelectFolders: true, canSelectFiles: false, openLabel: 'Instalar skill'}
      : {canSelectFiles: true, canSelectFolders: false, filters: {'Skill': ['zip', 'skill']}, openLabel: 'Instalar skill'});
    if (!picked?.length) return;
    const s = await skillsLib.importSkill(picked[0].fsPath);
    if (s && cfg().get('shareSkills', true)) skillsLib.share(s.dir);
    this.skills(true); this.push();
    vscode.window.showInformationMessage('Arkon: skill "' + (s ? s.name : '') + '" instalada para Claude y Codex.');
  }
  async skillCreate() {
    const name = await vscode.window.showInputBox({prompt: 'Nombre de la nueva skill', placeHolder: 'p. ej. estilo-api-express'});
    if (!name) return;
    const file = skillsLib.createSkill(name.trim());
    this.skills(true); this.push();
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(file)));
  }
  async skillDelete(id) {
    const s = this.skills().find(x => x.id === id);
    if (!s) return;
    const ok = await vscode.window.showWarningMessage('¿Eliminar la skill "' + s.name + '"?', {modal: true}, 'Eliminar');
    if (ok !== 'Eliminar') return;
    skillsLib.removeSkill(s);
    this.skills(true); this.push();
  }
  async openMemory() {
    if (!this.project) { vscode.window.showWarningMessage('Arkon: selecciona un proyecto primero.'); return; }
    ctx.ensureMemory(this.memoryFile);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(this.memoryFile)));
  }

  // ---------- utilidades de proyecto ----------
  async selectProject() {
    if (this.busy) { vscode.window.showWarningMessage('Arkon: hay una tarea en curso. Detenla antes de cambiar de proyecto.'); return; }
    const folders = (vscode.workspace.workspaceFolders || []).filter(f => { try { return fs.statSync(f.uri.fsPath).isDirectory(); } catch { return false; } });
    const choices = [];
    // Si el chat usa un proyecto que no está abierto en el editor, ofrece abrirlo para que coincidan.
    if (this.project && !this.projectInWindow) {
      choices.push({label: `$(window) Abrir «${path.basename(this.project)}» en el editor`, description: 'Para que el chat y el editor muestren el mismo proyecto', path: this.project, kind2: 'openCurrent'});
    }
    choices.push(...folders.map(f => ({label: f.name, description: f.uri.fsPath, path: f.uri.fsPath})));
    choices.push({label: '$(folder-opened) Elegir carpeta local…', path: null, kind2: 'pick'});
    choices.push({label: '$(github) Proyectos de GitHub…', description: 'Abrir en línea o clonar', path: null, kind2: 'github'});
    choices.push({label: '$(home) Inicio de Arkon', description: 'Todos tus proyectos', path: null, kind2: 'home'});
    if (this.manualRoot) choices.push({label: '$(sync) Detección automática', description: 'Usar la carpeta abierta en VS Code', path: null, kind2: 'auto'});
    const selected = await vscode.window.showQuickPick(choices, {placeHolder: 'Proyecto que Arkon utilizará en esta ventana'});
    if (!selected) return;
    if (selected.kind2 === 'openCurrent') { await this.openInEditor(selected.path, 'here'); return; }
    if (selected.kind2 === 'github') { await this.githubOpen(); return; }
    if (selected.kind2 === 'home') { await this.openHome(false); return; }
    if (selected.kind2 === 'auto') this.manualRoot = '';
    else if (selected.path) this.manualRoot = selected.path;
    else {
      const picked = await vscode.window.showOpenDialog({canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Usar esta carpeta en Arkon'});
      if (!picked?.length) return;
      if (picked[0].scheme !== 'file' || !fs.existsSync(picked[0].fsPath)) { vscode.window.showErrorMessage('La carpeta no es accesible desde el host de Arkon.'); return; }
      this.manualRoot = picked[0].fsPath;
    }
    // Una carpeta que no está abierta: abrirla también en el editor (según duoAI.openProjectInEditor).
    if (this.manualRoot && !this.isOpenInWindow(this.manualRoot)) {
      const how = await this.askOpenInEditor(this.manualRoot);
      if (how === 'here' || how === 'new') { await this.openInEditor(this.manualRoot, how); return; }
      if (how === 'cancel') { this.manualRoot = this.context.workspaceState.get('arkon.manualRoot', ''); return; }
    }
    await this.context.workspaceState.update('arkon.manualRoot', this.manualRoot);
    this.syncProject();
  }

  /** ¿La carpeta está abierta en esta ventana (como carpeta del espacio de trabajo)? */
  isOpenInWindow(dir) {
    const target = path.resolve(dir);
    return (vscode.workspace.workspaceFolders || []).some(f => f.uri.scheme === 'file' && path.resolve(f.uri.fsPath) === target);
  }
  get projectInWindow() {
    return !this.project || this.isOpenInWindow(this.project);
  }
  /** 'here' | 'new' | 'chat'. En el editor Arkon el chat y el editor siempre van juntos. */
  async askOpenInEditor(dir) {
    let mode = cfg().get('openProjectInEditor', 'auto');
    if (mode === 'auto') mode = isArkonEditor() ? 'always' : 'ask';
    if (mode === 'always') return 'here';
    if (mode === 'never') return 'chat';
    const name = path.basename(dir);
    const pick = await vscode.window.showInformationMessage(
      `¿Abrir «${name}» también en el editor? Así el chat y los archivos que ves serán del mismo proyecto.`,
      {modal: true}, 'Abrir en esta ventana', 'Abrir en una ventana nueva', 'Solo en el chat');
    if (pick === 'Abrir en esta ventana') return 'here';
    if (pick === 'Abrir en una ventana nueva') return 'new';
    if (pick === 'Solo en el chat') return 'chat';
    return 'cancel';
  }
  async openInEditor(dir, how) {
    // Al abrir la carpeta, la ventana se recarga y Arkon la detecta sola: ya no hace falta la selección manual.
    if (how === 'here') { this.manualRoot = ''; await this.context.workspaceState.update('arkon.manualRoot', ''); }
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir), {forceNewWindow: how === 'new'});
  }

  // ---------- varias conversaciones por proyecto ----------
  async convNew() {
    if (!this.project) return;
    if (this.busy) { vscode.window.showWarningMessage('Arkon: hay una tarea en curso. Espera a que termine para cambiar de conversación.'); return; }
    if (!this.messages.length) return; // ya estás en una vacía
    this.persist();
    this.convId = crypto.randomBytes(4).toString('hex');
    this.messages = []; this.pending = null; this.paused = false; this.state = 'idle';
    await this.refreshMarks();
    this.save();
  }

  async convSwitch(id) {
    if (!this.project || id === (this.convId || 'main')) return;
    if (this.busy) { vscode.window.showWarningMessage('Arkon: hay una tarea en curso. Espera a que termine para cambiar de conversación.'); return; }
    this.persist();
    this.convId = id;
    this.loadConversation();
    this.paused = false; this.state = this.pending ? 'awaiting' : 'idle';
    await this.refreshMarks();
    this.save();
  }

  async convDelete(id) {
    const ix = this.convIndex();
    const e = ix.list.find(c => c.id === id);
    if (!e) return;
    const ok = await vscode.window.showWarningMessage('¿Borrar la conversación «' + (e.title || 'sin título') + '»?', {modal: true}, 'Borrar');
    if (ok !== 'Borrar') return;
    const file = path.join(this.store, this.key + (id === 'main' ? '' : '.c-' + id) + '.json');
    if (id === 'main') { try { const s = JSON.parse(fs.readFileSync(file, 'utf8')); fs.writeFileSync(file, JSON.stringify({project: this.project, messages: [], pending: null, contextText: s.contextText || ''}), {mode: 0o600}); } catch {} }
    else { try { fs.rmSync(file, {force: true}); } catch {} }
    ix.list = ix.list.filter(c => c.id !== id || id === 'main').map(c => c.id === 'main' && id === 'main' ? {...c, title: '', count: 0, updatedAt: 0} : c);
    this.saveConvIndex(ix);
    if (id === (this.convId || 'main')) { this.convId = 'main'; this.loadConversation(); this.state = this.pending ? 'awaiting' : 'idle'; }
    this.save();
  }

  /** Lista de conversaciones del proyecto (con renombrar y borrar). */
  async convPick() {
    if (!this.project) return;
    const ix = this.convIndex();
    const cur = this.convId || 'main';
    const list = ix.list.filter(c => c.count || c.id === cur).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const qp = vscode.window.createQuickPick();
    const tt = s => typeof t === 'function' ? t(s) : s;
    qp.placeholder = tt('Conversaciones de este proyecto');
    const del = {iconPath: new vscode.ThemeIcon('trash'), tooltip: tt('Borrar')}, ren = {iconPath: new vscode.ThemeIcon('edit'), tooltip: tt('Renombrar')};
    qp.items = [{label: '$(add) ' + tt('Nueva conversación'), id: '__new'}, ...list.map(c => ({label: (c.id === cur ? '$(check) ' : '') + (c.title || tt('Conversación sin título')), description: c.count ? c.count + ' ' + tt('mensajes') : '', detail: c.updatedAt ? new Date(c.updatedAt).toLocaleString() : '', id: c.id, buttons: [ren, del]}))];
    qp.onDidTriggerItemButton(async e => {
      qp.hide();
      if (e.button === del) await this.convDelete(e.item.id);
      else {
        const name = await vscode.window.showInputBox({prompt: tt('Nombre de la conversación'), value: (list.find(c => c.id === e.item.id) || {}).title || ''});
        if (name) { const ix2 = this.convIndex(); const x = ix2.list.find(c => c.id === e.item.id); if (x) { x.title = name.slice(0, 60); x.custom = true; this.saveConvIndex(ix2); this.push(); } }
      }
    });
    qp.onDidAccept(async () => {
      const it = qp.selectedItems[0]; qp.hide();
      if (!it) return;
      if (it.id === '__new') await this.convNew(); else await this.convSwitch(it.id);
    });
    qp.show();
  }

  async clearHistory() {
    if (this.busy) { vscode.window.showWarningMessage('Arkon: hay una tarea en curso. Detenla antes de empezar una nueva conversación.'); return; }
    if (this.messages.length) {
      // La conversación actual se guarda en la lista; se empieza una nueva (nada se borra)
      await this.convNew();
      return;
    }
    this.messages = []; this.pending = null; this.paused = false; this.state = 'idle';
    await this.refreshMarks();
    this.save();
  }

  async openJson(info) {
    const doc = await vscode.workspace.openTextDocument({language: 'json', content: JSON.stringify(info, null, 2)});
    await vscode.window.showTextDocument(doc, {preview: true});
  }

  async testConnection() {
    const c = cfg();
    const check = async (cmd, args) => {
      try {
        const r = await runProcess(cmd, args, {cwd: this.project || os.homedir(), timeout: 15000});
        return (r.code === 0 ? 'OK: ' : 'código ' + r.code + ': ') + stripAnsi(r.stdout + r.stderr).trim().split('\n')[0].slice(0, 160);
      } catch (e) { return 'NO ENCONTRADO: ' + e.message; }
    };
    const [claude, codex, git, node] = await Promise.all([
      check(c.get('claudeCommand', 'claude'), ['--version']),
      check(c.get('codexCommand', 'codex'), ['--version']),
      check('git', ['--version']),
      check('node', ['--version'])
    ]);
    const ok = [claude, codex, git].every(x => x.startsWith('OK'));
    (ok ? vscode.window.showInformationMessage : vscode.window.showWarningMessage)(
      'Arkon · Claude: ' + claude.split(':')[0] + ' · Codex: ' + codex.split(':')[0] + ' · Git: ' + git.split(':')[0] + ' · Node: ' + node.split(':')[0]);
    await this.openJson({version: VERSION, project: this.project, claude, codex, git, node, accessMode: this.accessMode, flowMode: this.flowMode, PATH: buildEnv().PATH});
  }

  async diagnose() {
    await this.openJson({
      version: VERSION, folders: (vscode.workspace.workspaceFolders || []).map(f => ({name: f.name, path: f.uri.fsPath})),
      manualRoot: this.manualRoot || null, resolvedRoot: this.root || null, project: this.project || null, state: this.state,
      flowMode: this.flowMode, accessMode: this.accessMode, git: this.gitInfo, skills: this.skills().length,
      host: process.platform, remoteName: vscode.env.remoteName || null, storage: this.store, memoryFile: this.memoryFile
    });
  }

}

module.exports = ProjectFeature;
