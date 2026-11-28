'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Skills, memoria del proyecto, selección de proyecto y diagnóstico.
class ProjectFeature {
  // ---------- skills ----------
  skillToggle(id) {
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
      {label: 'Carpeta', description: 'Una carpeta que contiene SKILL.md', value: 'folder'},
      {label: 'Archivo .zip o .skill', value: 'zip'}
    ], {placeHolder: 'Instalar skill desde…'});
    if (!kind) return;
    const picked = await vscode.window.showOpenDialog(kind.value === 'folder'
      ? {canSelectFolders: true, canSelectFiles: false, openLabel: 'Instalar skill'}
      : {canSelectFiles: true, canSelectFolders: false, filters: {'Skill': ['zip', 'skill']}, openLabel: 'Instalar skill'});
    if (!picked?.length) return;
    const s = await skillsLib.importSkill(picked[0].fsPath);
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
    const choices = folders.map(f => ({label: f.name, description: f.uri.fsPath, path: f.uri.fsPath}));
    choices.push({label: '$(folder-opened) Elegir carpeta local…', path: null, kind2: 'pick'});
    if (this.manualRoot) choices.push({label: '$(sync) Detección automática', description: 'Usar la carpeta abierta en VS Code', path: null, kind2: 'auto'});
    const selected = await vscode.window.showQuickPick(choices, {placeHolder: 'Proyecto que Arkon utilizará en esta ventana'});
    if (!selected) return;
    if (selected.kind2 === 'auto') this.manualRoot = '';
    else if (selected.path) this.manualRoot = selected.path;
    else {
      const picked = await vscode.window.showOpenDialog({canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Usar esta carpeta en Arkon'});
      if (!picked?.length) return;
      if (picked[0].scheme !== 'file' || !fs.existsSync(picked[0].fsPath)) { vscode.window.showErrorMessage('La carpeta no es accesible desde el host de Arkon.'); return; }
      this.manualRoot = picked[0].fsPath;
    }
    await this.context.workspaceState.update('arkon.manualRoot', this.manualRoot);
    this.syncProject();
  }

  async clearHistory() {
    if (this.busy) { vscode.window.showWarningMessage('Arkon: hay una tarea en curso. Detenla antes de empezar una nueva conversación.'); return; }
    if (this.messages.length) {
      const ok = await vscode.window.showWarningMessage('¿Empezar una nueva conversación? Se borra el historial del chat (la memoria del proyecto se conserva).', {modal: true}, 'Nueva conversación');
      if (ok !== 'Nueva conversación') return;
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
