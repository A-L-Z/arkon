'use strict';
const {vscode, fs, os, path, cfg, t, lang, isArkonEditor} = require('../shared');
const {WindowRegistry} = require('../../lib/windows');

const PROJECT_DIRS = ['Proyectos', 'Projects', 'proyectos', 'projects', 'Code', 'code', 'dev', 'Developer', 'src', 'repos', 'workspace'];

/** "Buenos días" / "Buenas tardes" / "Buenas noches" según la hora local. */
function greeting(date = new Date(), en = false) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return en ? 'Good morning' : 'Buenos días';
  if (h >= 12 && h < 19) return en ? 'Good afternoon' : 'Buenas tardes';
  return en ? 'Good evening' : 'Buenas noches';
}

/** dueño/repo de GitHub del remoto origin, o '' */
function githubOf(dir) {
  try {
    const conf = fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8');
    const m = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec(conf);
    if (!m) return '';
    const g = /github\.com[:/]([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(m[1]);
    return g ? g[1] : '';
  } catch { return ''; }
}

// Pantalla de inicio: saludo, tus proyectos locales y de GitHub, y acciones rápidas.
class HomeFeature {
  /** Lleva la cuenta de los proyectos que se abren en Arkon (para la lista de recientes). */
  rememberProject(dir) {
    if (!dir || !path.isAbsolute(dir)) return;
    const list = this.context.globalState.get('arkon.recentProjects', []).filter(p => p.path !== dir);
    list.unshift({path: dir, at: Date.now()});
    this.context.globalState.update('arkon.recentProjects', list.slice(0, 40));
  }

  /** Proyectos en la computadora: recientes de Arkon y del editor, más carpetas con git en ~/Proyectos y similares. */
  async localProjects() {
    const seen = new Map();
    const add = (dir, at, source) => {
      if (!dir || seen.has(dir)) return;
      let st;
      try { st = fs.statSync(dir); if (!st.isDirectory()) return; } catch { return; }
      seen.set(dir, {path: dir, name: path.basename(dir), at: at || st.mtimeMs, github: githubOf(dir), git: fs.existsSync(path.join(dir, '.git')), source});
    };
    for (const p of this.context.globalState.get('arkon.recentProjects', [])) add(p.path, p.at, 'reciente');
    try {
      const r = await vscode.commands.executeCommand('_workbench.getRecentlyOpened');
      for (const w of (r && r.workspaces) || []) {
        const u = w.folderUri || (w.uri && w.uri);
        if (u && u.scheme === 'file') add(u.fsPath, 0, 'reciente');
      }
    } catch {}
    const home = os.homedir();
    for (const d of PROJECT_DIRS) {
      const base = path.join(home, d);
      let entries = [];
      try { entries = fs.readdirSync(base, {withFileTypes: true}); } catch { continue; }
      for (const e of entries.slice(0, 200)) if (e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(base, e.name, '.git'))) add(path.join(base, e.name), 0, 'carpeta');
    }
    return [...seen.values()].sort((a, b) => (b.source === 'reciente') - (a.source === 'reciente') || b.at - a.at).slice(0, 60);
  }

  // ---------- varias ventanas ----------
  get windows() {
    if (!this._windows) this._windows = new WindowRegistry(path.join(this.context.globalStorageUri.fsPath, 'ventanas'));
    return this._windows;
  }

  /** Lo que esta ventana tiene abierto y qué está haciendo (lo ve el Inicio de todas las ventanas). */
  windowTick() {
    const on = this.online;
    const proj = on ? 'arkon-gh:' + on.full : (this.project || '');
    if (!proj) { this.windows.remove(); this.windows.last = ''; return; }
    this.windows.write({project: proj, path: on ? '' : this.project, full: on ? on.full : '', name: on ? on.repo : path.basename(this.project), online: !!on,
      state: this.state || 'idle', task: this.busy || this.state === 'awaiting' ? String(this.currentTask || '').slice(0, 120) : '',
      outcome: this.lastOutcome || null});
  }

  /** Cada pocos segundos: señal de vida y avisos de lo que terminó en otras ventanas. */
  windowsWatch() {
    if (this._winTimer) return;
    this._winSeen = this._winSeen || {};
    this._winTimer = setInterval(() => {
      try {
        this.windowTick();
        const list = this.windows.list();
        const focused = !vscode.window.state || vscode.window.state.focused;
        for (const w of list) {
          if (w.self) continue;
          const seen = this._winSeen[w.id];
          this._winSeen[w.id] = w.outcome ? w.outcome.at : 0;
          if (!w.outcome) continue;
          // Solo la ventana que estás viendo avisa (y solo de lo nuevo)
          if (seen === undefined || seen === w.outcome.at || !focused) continue;
          const label = {done: 'terminó', plan: 'tiene un plan para aprobar', error: 'necesita tu ayuda'}[w.outcome.outcome] || 'terminó';
          vscode.window.showInformationMessage('Arkon · ' + w.name + ' ' + t(label) + (w.outcome.task ? ': «' + String(w.outcome.task).slice(0, 60) + '»' : ''), 'Ir').then(go => { if (go === 'Ir') this.focusWindow(w); });
        }
        if (this.homePanel && this.homePanel.visible !== false) this.homePush();
      } catch {}
    }, Number(cfg().get('windowsPollMs', 4000)));
    if (this._winTimer.unref) this._winTimer.unref(); // no mantiene vivo el proceso por sí solo
  }

  /** Lleva a la ventana de ese proyecto (el editor enfoca la que ya lo tiene abierto). */
  async focusWindow(w) {
    if (w.online && w.full) await this.githubOpenOnline(w.full, '', true);
    else if (w.path) await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(w.path), {forceNewWindow: true});
  }

  async homeData() {
    const en = lang() === 'en';
    const token = await this.ghToken().catch(() => null);
    if (token && !(this.ghState && this.ghState.repos && this.ghState.name !== undefined)) await this.githubRefresh(true).catch(() => {});
    const s = this.ghState || {};
    let local = [];
    try { local = await this.localProjects(); } catch {}
    const clones = new Map(local.filter(p => p.github).map(p => [p.github.toLowerCase(), p.path]));
    const fullName = String(s.name || '').trim();
    let first = fullName.split(/\s+/)[0] || '';
    if (!first) { try { first = os.userInfo().username; } catch { first = ''; } first = first ? first[0].toUpperCase() + first.slice(1) : ''; }
    let open = [];
    try { open = this.windows.list(); } catch {}
    const openBy = new Map(open.map(w => [w.online ? 'gh:' + w.full : w.path, w]));
    const st = w => w ? {state: w.state, task: w.task, self: !!w.self, outcome: w.outcome ? w.outcome.outcome : ''} : null;
    return {
      type: 'home', lang: en ? 'en' : 'es', greeting: greeting(new Date(), en), name: first, fullName, user: s.user || '', signedIn: !!s.user,
      loading: !!s.loading, error: s.error || '',
      local: local.map(p => ({...p, home: p.path.startsWith(os.homedir()) ? '~' + p.path.slice(os.homedir().length) : p.path, open: st(openBy.get(p.path))})),
      open: open.map(w => ({id: w.id, name: w.name, path: w.path, full: w.full, online: w.online, home: w.path && w.path.startsWith(os.homedir()) ? '~' + w.path.slice(os.homedir().length) : (w.full || w.path), ...st(w)})).sort((a, b) => (b.state !== 'idle') - (a.state !== 'idle')),
      repos: (s.repos || []).map(r => ({full: r.full, owner: r.owner, name: r.name, private: r.private, description: r.description, language: r.language, pushedAt: r.pushedAt, canPush: r.canPush, archived: r.archived, local: clones.get(r.full.toLowerCase()) || '', open: st(openBy.get('gh:' + r.full) || openBy.get(clones.get(r.full.toLowerCase())))})),
      inProject: this.hasWorkspace(),
      version: require('../../package.json').version
    };
  }

  async homePush() {
    if (!this.homePanel) return;
    try { this.homePanel.webview.postMessage(await this.homeData()); } catch {}
  }

  hasWorkspace() { return (vscode.workspace.workspaceFolders || []).length > 0; }

  /** Abre la pantalla de inicio. auto = al arrancar el editor sin proyecto. */
  async openHome(auto) {
    if (this.homePanel) { this.homePanel.reveal(); this.homePush(); return; }
    const panel = vscode.window.createWebviewPanel('arkon.home', t('Inicio'), vscode.ViewColumn.One,
      {enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')]});
    this.homePanel = panel;
    try { panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'media', 'icon.svg'); } catch {}
    const w = panel.webview;
    const nonce = require('crypto').randomBytes(16).toString('hex');
    const js = w.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'home.js'));
    const css = w.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'home.css'));
    w.html = `<!DOCTYPE html><html lang="${lang()}"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}';"><meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="stylesheet" href="${css}"></head>
<body><main id="app"></main><script nonce="${nonce}" src="${js}"></script></body></html>`;
    w.onDidReceiveMessage(m => this.homeHandle(m).catch(e => this.notice(String(e.message || e))));
    this.windowsWatch();
    panel.onDidDispose(() => { this.homePanel = null; });
    // Al arrancar sin proyecto: pantalla completa, sin barras laterales
    if (auto) {
      const run = c => Promise.resolve(vscode.commands.executeCommand(c)).catch(() => {});
      await run('workbench.action.closeSidebar');
      await run('workbench.action.closeAuxiliaryBar');
      await run('workbench.action.closePanel');
    }
  }

  async homeHandle(m) {
    switch (m.type) {
      case 'ready': case 'refresh': if (m.type === 'refresh') await this.githubRefresh(true).catch(() => {}); await this.homePush(); break;
      case 'openLocal': {
        const dir = String(m.path || '');
        if (!dir || !fs.existsSync(dir)) { this.notice('Esa carpeta ya no existe.'); await this.homePush(); return; }
        this.rememberProject(dir);
        // Si esta ventana ya tiene un proyecto (quizá trabajando), el otro se abre en otra ventana
        await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir), {forceNewWindow: this.hasWorkspace()});
        break;
      }
      case 'openRepo': {
        const full = String(m.full || '');
        if (m.mode === 'clone') await this.githubClone(full);
        else await this.githubOpenOnline(full, '', this.hasWorkspace());
        break;
      }
      case 'openFolder': {
        const picked = await vscode.window.showOpenDialog({canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: t('Abrir')});
        if (picked && picked[0]) { this.rememberProject(picked[0].fsPath); await vscode.commands.executeCommand('vscode.openFolder', picked[0], {forceNewWindow: this.hasWorkspace()}); }
        break;
      }
      case 'newProject': await this.newProject(); break;
      case 'newRepo': await this.githubNewRepo(); await this.homePush(); break;
      case 'signIn': await this.githubSignIn(String(m.method || 'gh')); await this.homePush(); break;
      case 'chat': await vscode.commands.executeCommand('workbench.view.extension.arkon'); break;
      case 'focus': { const w = this.windows.list().find(x => x.id === m.id); if (w && w.self) { if (this.homePanel) this.homePanel.dispose(); await vscode.commands.executeCommand('workbench.view.extension.arkon'); } else if (w) await this.focusWindow(w); break; }
    }
  }

  /** Al arrancar: en el editor Arkon, sin carpeta abierta, se muestra el inicio en lugar de la bienvenida de VSCodium. */
  async homeOnStartup() {
    if (!isArkonEditor() || cfg().get('homeOnStartup', true) === false) return;
    // La bienvenida genérica del editor se apaga una sola vez (el usuario puede volver a activarla)
    if (!this.context.globalState.get('arkon.startupEditorSet')) {
      try {
        const sec = vscode.workspace.getConfiguration('workbench');
        const cur = sec.inspect ? sec.inspect('startupEditor') : null;
        if (!cur || cur.globalValue === undefined) await sec.update('startupEditor', 'none', vscode.ConfigurationTarget.Global);
      } catch {}
      await this.context.globalState.update('arkon.startupEditorSet', true);
    }
    if ((vscode.workspace.workspaceFolders || []).length) return;
    await this.openHome(true);
  }
}

HomeFeature.greeting = greeting;
HomeFeature.githubOf = githubOf;
module.exports = HomeFeature;
