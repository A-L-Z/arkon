'use strict';
const {vscode, fs, path, cfg, skillsLib} = require('../shared');
const connectorsLib = require('../../lib/connectors');
const pluginsLib = require('../../lib/plugins');
const commandsLib = require('../../lib/commands');
const instructionsLib = require('../../lib/instructions');

// Compatibilidad con Claude Code y Codex: skills desde GitHub, conectores MCP, plugins, comandos y AGENTS.md.
class ConnectFeature {
  plugins(force) {
    if (!this.pluginsCache || force) { try { this.pluginsCache = pluginsLib.discover(); } catch { this.pluginsCache = []; } }
    return this.pluginsCache;
  }
  customCommands(force) {
    if (!this.commandsCache || force || this.commandsProject !== this.project) {
      try { this.commandsCache = commandsLib.discover(this.project, this.plugins()); } catch { this.commandsCache = []; }
      this.commandsProject = this.project;
    }
    return this.commandsCache;
  }
  connectorRows() {
    try { return connectorsLib.list(this.project); } catch { return []; }
  }
  /** Datos de esta sección para el panel. */
  connectSnapshot() {
    return {
      connectors: this.connectorRows(),
      catalog: connectorsLib.CATALOG.map(c => ({id: c.id, label: c.label, description: c.description})),
      plugins: this.plugins().map(p => ({name: p.name, version: p.version, description: p.description, skills: p.skills.length, commands: p.commands.length, mcp: Object.keys(p.mcp), unsupported: p.unsupported})),
      commands: this.customCommands().map(c => ({name: c.name, description: c.description, source: c.source})),
      instructions: instructionsLib.status(this.project),
      shareSkills: cfg().get('shareSkills', true)
    };
  }

  // ---------- skills desde GitHub ----------
  async skillFromGit(url) {
    if (!url) {
      url = await vscode.window.showInputBox({prompt: 'Dirección de la skill en GitHub, GitLab o Codeberg', placeHolder: 'https://github.com/usuario/repo/tree/main/skills/mi-skill', ignoreFocusOut: true});
      if (!url) return;
    }
    let got;
    this.progress = 'Descargando skill…'; this.push();
    try { got = await skillsLib.fetchFromGit(url.trim()); }
    catch (e) { this.progress = ''; this.notice(e.message); this.push(); return; }
    this.progress = '';
    try {
      if (!got.skills.length) { this.notice('No encontré ningún SKILL.md en ' + got.label + '.'); return; }
      let chosen = got.skills;
      if (got.skills.length > 1) {
        const picks = await vscode.window.showQuickPick(got.skills.map(s => ({label: s.info.name, description: s.scripts.length ? 'incluye ' + s.scripts.length + ' scripts' : '', detail: s.info.description, s})),
          {canPickMany: true, placeHolder: got.label + ' tiene ' + got.skills.length + ' skills. Elige cuáles instalar.', ignoreFocusOut: true});
        if (!picks || !picks.length) return;
        chosen = picks.map(p => p.s);
      }
      const scripts = chosen.flatMap(s => s.scripts.map(f => s.info.name + '/' + f));
      const detail = 'Se instalarán para Claude, Codex y Grok:\n' + chosen.map(s => '• ' + s.info.name + ' — ' + s.info.description.slice(0, 120)).join('\n') +
        (scripts.length ? '\n\nIncluye scripts (' + scripts.slice(0, 8).join(', ') + (scripts.length > 8 ? '…' : '') + '). Arkon no los ejecuta, pero la IA podría usarlos si la skill lo indica. Instala solo skills de fuentes en las que confíes.' : '');
      const ok = await vscode.window.showWarningMessage('¿Instalar ' + (chosen.length === 1 ? 'la skill «' + chosen[0].info.name + '»' : chosen.length + ' skills') + ' de ' + got.label + '?', {modal: true, detail}, 'Instalar');
      if (ok !== 'Instalar') return;
      const names = [];
      for (const s of chosen) {
        const info = skillsLib.installDir(s.dir);
        if (info && cfg().get('shareSkills', true)) skillsLib.share(info.dir);
        if (info) names.push(info.name);
      }
      this.skills(true);
      this.add('system', 'Skill' + (names.length > 1 ? 's' : '') + ' instalada' + (names.length > 1 ? 's' : '') + ': ' + names.join(', ') + '. Ya la' + (names.length > 1 ? 's' : '') + ' usan Claude, Codex y Grok' + (cfg().get('shareSkills', true) ? ', también fuera de Arkon.' : '.'), {kind: 'route'});
    } finally { got.cleanup(); this.push(); }
  }

  async setShareSkills(on) {
    await cfg().update('shareSkills', !!on, vscode.ConfigurationTarget.Global);
    const n = skillsLib.shareAll(!!on);
    this.skills(true); this.push();
    if (n) vscode.window.showInformationMessage(on ? 'Arkon: tus skills también están disponibles en Claude Code y Codex.' : 'Arkon: se quitaron los enlaces de tus skills en Claude Code y Codex.');
  }

  // ---------- conectores MCP ----------
  get claudeCmd() { return cfg().get('claudeCommand', 'claude'); }

  async connectorAdd(id) {
    let name, config;
    if (!id) {
      const items = [...connectorsLib.CATALOG.map(c => ({label: c.label, description: c.name, detail: c.description, id: c.id})), {label: 'Personalizado…', detail: 'Cualquier servidor MCP: un comando (npx, uvx, node…) o una dirección https', id: 'custom'}];
      const pick = await vscode.window.showQuickPick(items, {placeHolder: 'Conector para Claude Code y Codex', matchOnDetail: true});
      if (!pick) return;
      id = pick.id;
    }
    try {
      if (id === 'custom') {
        name = await vscode.window.showInputBox({prompt: 'Nombre del conector', placeHolder: 'mi-servidor', validateInput: v => connectorsLib.validName(v) ? null : 'Usa letras, números, - o _'});
        if (!name) return;
        const spec = await vscode.window.showInputBox({prompt: 'Comando completo o dirección https', placeHolder: 'npx -y @empresa/mcp-server   o   https://ejemplo.com/mcp', ignoreFocusOut: true});
        if (!spec) return;
        config = /^https?:\/\//i.test(spec.trim()) ? {type: 'http', url: spec.trim()} : (() => { const parts = spec.trim().match(/"[^"]*"|'[^']*'|\S+/g).map(p => p.replace(/^["']|["']$/g, '')); return {command: parts[0], args: parts.slice(1)}; })();
      } else {
        const item = connectorsLib.CATALOG.find(c => c.id === id);
        if (!item) return;
        const answers = {};
        for (const q of item.ask || []) {
          if (q.folder) {
            const f = await vscode.window.showOpenDialog({canSelectFolders: true, canSelectFiles: false, openLabel: 'Permitir esta carpeta', defaultUri: this.project ? vscode.Uri.file(this.project) : undefined});
            if (!f || !f.length) return;
            answers[q.key] = f[0].fsPath;
          } else {
            const v = await vscode.window.showInputBox({prompt: q.label, password: !!q.secret, ignoreFocusOut: true});
            if (!v) return;
            answers[q.key] = v.trim();
          }
        }
        ({name, config} = connectorsLib.fromCatalog(id, answers));
      }
      this.progress = 'Configurando ' + name + ' en Claude Code y Codex…'; this.push();
      const r = await connectorsLib.add(name, config, {claudeCmd: this.claudeCmd, root: this.project});
      this.progress = '';
      this.reportSync(name, r, 'agregado');
    } catch (e) { this.progress = ''; this.notice('No se pudo agregar el conector: ' + String(e.message || e).slice(0, 300)); }
    this.push();
  }

  reportSync(name, r, verb) {
    const notes = [];
    if (r.codexSkipped && r.codexSkipped.includes(name)) notes.push('Codex ya tenía uno con ese nombre en su configuración y no se tocó');
    if (r.claudeErrors && r.claudeErrors.length) notes.push('Claude Code no lo aceptó (' + r.claudeErrors.join('; ').slice(0, 200) + ')');
    this.add('system', 'Conector «' + name + '» ' + verb + (notes.length ? '. ' + notes.join('. ') + '.' : ' en Claude Code y Codex.'), {kind: 'route'});
  }

  async connectorRemove(name) {
    const ok = await vscode.window.showWarningMessage('¿Quitar el conector «' + name + '» de Claude Code y Codex?', {modal: true}, 'Quitar');
    if (ok !== 'Quitar') return;
    try { const r = await connectorsLib.remove(name, {claudeCmd: this.claudeCmd}); this.reportSync(name, r, 'quitado'); }
    catch (e) { this.notice('No se pudo quitar: ' + String(e.message || e).slice(0, 300)); }
    this.push();
  }

  /** Comparte con la otra IA un conector que solo tenía Claude o Codex (incluidos los de plugins). */
  async connectorShare(name) {
    try {
      let r;
      const fromPlugin = this.plugins().find(p => p.mcp[name]);
      const known = this.connectorRows().find(c => c.name === name);
      if (!known && fromPlugin) r = await connectorsLib.add(name, fromPlugin.mcp[name], {claudeCmd: this.claudeCmd, root: this.project});
      else r = await connectorsLib.adopt(name, {claudeCmd: this.claudeCmd, root: this.project});
      this.reportSync(name, r, 'compartido');
    } catch (e) { this.notice('No se pudo compartir: ' + String(e.message || e).slice(0, 300)); }
    this.push();
  }

  // ---------- AGENTS.md / CLAUDE.md ----------
  async instructionsUnify() {
    if (!this.project) return;
    const r = instructionsLib.unify(this.project);
    const msg = {created: 'Creé AGENTS.md (instrucciones para todas las IAs) y CLAUDE.md, que lo importa.',
      moved: 'Moví tus instrucciones de CLAUDE.md a AGENTS.md; CLAUDE.md ahora lo importa. Claude, Codex y Grok leen lo mismo.',
      linked: 'Creé CLAUDE.md importando AGENTS.md: Claude ya lee las mismas instrucciones que Codex.',
      imported: 'CLAUDE.md ahora importa AGENTS.md (tu contenido de CLAUDE.md se conserva debajo).',
      already: 'Las instrucciones ya están unificadas.'}[r];
    this.add('system', msg, {kind: 'route'});
    if (r === 'created' || r === 'moved') await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(this.project, 'AGENTS.md'))));
    this.push();
  }

  /** "/nombre args" de un comando personalizado → texto de la tarea, o null. */
  expandCustomCommand(name, arg) {
    const c = this.customCommands().find(x => x.name === name);
    if (!c) return null;
    return {text: commandsLib.expand(c, arg), source: c.source, name: c.name, body: c.body};
  }

  /** Los comandos que vienen dentro de un proyecto se muestran y se aprueban antes de usarlos la primera vez. */
  async approveProjectCommand(cc) {
    if (cc.source !== 'Proyecto') return true;
    const hash = require('crypto').createHash('sha256').update(cc.body).digest('hex').slice(0, 16);
    const key = 'arkon.cmdOk.' + this.key + '.' + cc.name;
    if (this.context.globalState.get(key) === hash) return true;
    const ok = await vscode.window.showWarningMessage('El comando /' + cc.name + ' viene dentro de este proyecto, no de ti. Revisa lo que le pedirá a la IA:', {modal: true, detail: cc.body.slice(0, 1500) + (cc.body.length > 1500 ? '\n…' : '')}, 'Usar este comando');
    if (ok !== 'Usar este comando') return false;
    this.context.globalState.update(key, hash);
    return true;
  }

  connectRefresh() { this.plugins(true); this.customCommands(true); this.skills(true); this.push(); }
}

module.exports = ConnectFeature;
