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
      if (!dir) return;
      let st, key = dir;
      try { st = fs.statSync(dir); if (!st.isDirectory()) return; } catch { return; }
      // En Mac y Windows «Proyectos» y «proyectos» son la misma carpeta: la ruta real evita repetirla
      try { key = fs.realpathSync.native(dir); } catch {}
      if (seen.has(key)) return;
      seen.set(key, {path: dir, name: path.basename(dir), at: at || st.mtimeMs, github: githubOf(dir), git: fs.existsSync(path.join(dir, '.git')), source});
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
    if (!this._windows) this._windows = new WindowRegistry(path.join(this.context.globalStorageUri.fsPath, 'ventanas'), this.windowsId || undefined);
    return this._windows;
  }

  /** Lo que esta ventana tiene abierto y qué está haciendo (lo ve el Inicio de todas las ventanas). */
  windowTick() {
    if (this.closed) return;
    const on = this.online;
    const proj = on ? 'arkon-gh:' + on.full : (this.project || '');
    if (!proj) { this.windows.remove(); this.windows.last = ''; return; }
    const base = {project: proj, path: on ? '' : this.project, full: on ? on.full : '', name: on ? on.repo : path.basename(this.project), online: !!on};
    // Ventana conectada al motor: solo avisa que tiene el proyecto abierto; el estado lo publica el motor.
    if (this.passive) { this.windows.write({...base, window: true, engine: true, state: 'idle', task: '', outcome: null}); return; }
    this.windows.write({...base, state: this.state || 'idle', task: this.busy || this.state === 'awaiting' ? String(this.currentTask || '').slice(0, 120) : '',
      outcome: this.lastOutcome || null, ...(this.registryExtra ? this.registryExtra() : {})});
  }

  /** Proyectos activos: ventanas abiertas y motores trabajando en segundo plano, uno por proyecto. */
  activeProjects() {
    let list = [];
    try { list = this.windows.list(); } catch {}
    const groups = new Map();
    for (const w of list) {
      const k = w.online ? 'gh:' + w.full : w.path;
      if (!k) continue;
      const g = groups.get(k) || {};
      if (String(w.id).startsWith('motor-')) g.engine = w; else g.win = w;
      groups.set(k, g);
    }
    const out = [];
    for (const [k, g] of groups) {
      const src = g.engine || g.win;
      out.push({key: k, id: (g.win || g.engine).id, name: src.name, path: src.path, full: src.full, online: !!src.online,
        state: src.state || 'idle', task: src.task || '', outcome: src.outcome || null, needs: (g.engine && !g.engine.attached && g.engine.needs) || '',
        self: !!(g.win && g.win.self), inWindow: !!g.win, background: !!g.engine && !g.win});
    }
    // Lo que terminó en segundo plano y todavía no has visto
    const dir = path.join(this.context.globalStorageUri.fsPath, 'motor');
    let names = [];
    try { names = fs.readdirSync(dir).filter(n => n.endsWith('.terminado.json')); } catch {}
    for (const n of names) {
      let d;
      try { d = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { continue; }
      if (!d || d.seen || !d.project || groups.has(d.project)) continue;
      if (Date.now() - (d.at || 0) > 7 * 864e5) continue;
      out.push({key: d.project, id: 'done-' + n.split('.')[0], name: d.name, path: d.project, state: 'idle', task: d.task || '', outcome: {outcome: d.outcome || 'done', task: d.task, at: d.at}, finished: true, background: true});
    }
    return out;
  }

  /** Botón de Inicio: guarda todo, cierra el proyecto en esta ventana y muestra el Inicio. Lo que se estaba haciendo sigue en el motor. */
  async goHome() {
    if (!this.hasWorkspace()) return this.openHome(false);
    const working = this.busy || (this.parallelRunning || 0) > 0;
    if (!this.passive && working) {
      const here = 'Abrir el Inicio aquí', close = 'Cerrar de todos modos';
      const pick = await vscode.window.showWarningMessage('Hay una tarea en curso y este proyecto no usa el motor en segundo plano: si lo cierras, la tarea se detiene.', here, close);
      if (pick === here) return this.openHome(false);
      if (pick !== close) return;
    }
    const run = c => Promise.resolve(vscode.commands.executeCommand(c)).catch(() => {});
    await run('workbench.action.files.saveAll');
    try { this.persist(); } catch {}
    await this.context.globalState.update('arkon.homeNext', Date.now());
    await run('workbench.action.closeFolder');
  }

  /** Abre un proyecto en esta misma ventana (lo de aquí sigue trabajando en el motor). */
  async openProjectHere(dir) {
    const run = c => Promise.resolve(vscode.commands.executeCommand(c)).catch(() => {});
    // Sin motor y trabajando: se abre en otra ventana para no detener la tarea
    const keep = this.hasWorkspace() && !this.passive && (this.busy || (this.parallelRunning || 0) > 0);
    if (this.hasWorkspace() && !keep) await run('workbench.action.files.saveAll');
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir), {forceNewWindow: keep});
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
          if (w.self || (w.window && w.engine)) continue;
          const motor = String(w.id).startsWith('motor-');
          if (motor && this.passive && w.path === this.project) continue; // ese proyecto lo estás viendo aquí
          const go = () => motor && !w.attached && w.path ? this.openProjectHere(w.path) : this.focusWindow(w);
          const btn = motor && !w.attached ? 'Abrir' : 'Ir';
          // Una pregunta esperando respuesta en un proyecto que no está abierto
          const nk = w.id + ':needs';
          const prevNeeds = this._winSeen[nk];
          this._winSeen[nk] = w.needs || '';
          if (w.needs && prevNeeds !== undefined && prevNeeds !== w.needs && focused) {
            vscode.window.showInformationMessage('Arkon · ' + w.name + ' ' + t('necesita tu respuesta') + ': «' + String(w.needs).slice(0, 80) + '»', btn).then(x => { if (x === btn) go(); });
          }
          const seen = this._winSeen[w.id];
          this._winSeen[w.id] = w.outcome ? w.outcome.at : 0;
          if (!w.outcome) continue;
          // Solo la ventana que estás viendo avisa (y solo de lo nuevo)
          if (seen === undefined || seen === w.outcome.at || !focused) continue;
          const label = {done: 'terminó', plan: 'tiene un plan para aprobar', error: 'necesita tu ayuda'}[w.outcome.outcome] || 'terminó';
          vscode.window.showInformationMessage('Arkon · ' + w.name + ' ' + t(label) + (w.outcome.task ? ': «' + String(w.outcome.task).slice(0, 60) + '»' : ''), btn).then(x => { if (x === btn) go(); });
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
    const open = this.activeProjects();
    const openBy = new Map(open.map(w => [w.key, w]));
    const st = w => w ? {state: w.state, task: w.task, self: !!w.self, outcome: w.outcome ? w.outcome.outcome : '', needs: w.needs || '', inWindow: !!w.inWindow, background: !!w.background, finished: !!w.finished} : null;
    return {
      type: 'home', lang: en ? 'en' : 'es', greeting: greeting(new Date(), en), name: first, fullName, user: s.user || '', signedIn: !!s.user,
      loading: !!s.loading, error: s.error || '',
      local: local.map((p, i) => ({...p, sync: i < 30 ? this.homeSyncView(p.path) : null, home: p.path.startsWith(os.homedir()) ? '~' + p.path.slice(os.homedir().length) : p.path, open: st(openBy.get(p.path))})),
      open: open.map(w => ({id: w.id, name: w.name, path: w.path, full: w.full, online: w.online, home: w.path && w.path.startsWith(os.homedir()) ? '~' + w.path.slice(os.homedir().length) : (w.full || w.path), ...st(w)})).sort((a, b) => (b.state !== 'idle' || !!b.needs) - (a.state !== 'idle' || !!a.needs)),
      repos: (s.repos || []).map(r => ({full: r.full, owner: r.owner, name: r.name, private: r.private, description: r.description, language: r.language, pushedAt: r.pushedAt, canPush: r.canPush, archived: r.archived, local: clones.get(r.full.toLowerCase()) || '', open: st(openBy.get('gh:' + r.full) || openBy.get(clones.get(r.full.toLowerCase())))})),
      inProject: this.hasWorkspace(),
      version: require('../../package.json').version
    };
  }

  /** Lo que el Inicio muestra del estado frente a GitHub. */
  homeSyncView(dir) {
    const s = this.homeSyncOf ? this.homeSyncOf(dir) : null;
    if (!s) return null;
    return {state: s.state, text: s.text, ahead: s.ahead || 0, behind: s.behind || 0, remote: !!s.remote, github: s.github || '', auto: this.isAutoSync(dir), working: this.syncWorking && this._syncDir === dir ? this.syncWorking : ''};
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
        // Abierto en otra ventana: se va a esa. Si no, se abre aquí (lo de este proyecto sigue en el motor).
        const there = this.activeProjects().find(w => w.path === dir && w.inWindow && !w.self);
        if (there) { await this.focusWindow(there); break; }
        if (this.project === dir && this.hasWorkspace()) { if (this.homePanel) this.homePanel.dispose(); await vscode.commands.executeCommand('workbench.view.extension.arkon'); break; }
        await this.openProjectHere(dir);
        break;
      }
      case 'openRepo': {
        const full = String(m.full || '');
        if (m.mode === 'clone') await this.githubClone(full);
        else await this.githubOpenOnline(full, '', this.hasWorkspace() && !this.passive && (this.busy || (this.parallelRunning || 0) > 0));
        break;
      }
      case 'openFolder': {
        const picked = await vscode.window.showOpenDialog({canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: t('Abrir')});
        if (picked && picked[0]) { this.rememberProject(picked[0].fsPath); await this.openProjectHere(picked[0].fsPath); }
        break;
      }
      case 'newProject': await this.newProject(); break;
      case 'sync': await this.syncDo(String(m.what || 'check'), String(m.path || '')); break;
      case 'remote': await require('../remote').openRemote(); break;
      case 'newRepo': await this.githubNewRepo(); await this.homePush(); break;
      case 'signIn': await this.githubSignIn(String(m.method || 'auto')); await this.homePush(); break;
      case 'chat': await vscode.commands.executeCommand('workbench.view.extension.arkon'); break;
      case 'focus': {
        const w = this.activeProjects().find(x => x.id === m.id);
        if (!w) { await this.homePush(); break; }
        if (w.self) { if (this.homePanel) this.homePanel.dispose(); await vscode.commands.executeCommand('workbench.view.extension.arkon'); }
        else if (w.inWindow || w.online) await this.focusWindow(w);
        else if (w.path) await this.openProjectHere(w.path);
        break;
      }
    }
  }

  /** Al arrancar: en el editor Arkon, sin carpeta abierta, se muestra el inicio en lugar de la bienvenida de VSCodium. */
  /**
   * Aspecto de editor tipo Zed, una sola vez (si después lo cambias, se respeta):
   * el menú (File, Edit, Selection…) se vuelve un solo botón ☰ en la barra de título.
   */
  async editorDefaults() {
    if (!isArkonEditor() || this.context.globalState.get('arkon.menuBarSet')) return;
    try {
      const win = vscode.workspace.getConfiguration('window');
      const cur = win.inspect ? win.inspect('menuBarVisibility') : null;
      if (!cur || cur.globalValue === undefined) await win.update('menuBarVisibility', 'compact', vscode.ConfigurationTarget.Global);
    } catch {}
    await this.context.globalState.update('arkon.menuBarSet', true);
  }

  async homeOnStartup() {
    try { await this.editorDefaults(); } catch {}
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
