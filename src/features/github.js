'use strict';
const {vscode, fs, os, path, cfg, t, runProcess} = require('../shared');
const {GitHub, validBranch, validFull, validRepoName} = require('../../lib/github');
const templates = require('../../lib/templates');
const {RepoModel, norm} = require('../../lib/ghfs');

const SCHEME = 'arkon-gh';
const G = () => vscode.ConfigurationTarget.Global;
// Carpetas generadas que nunca se suben desde la copia temporal (por si el repo no tiene .gitignore)
const SKIP = /(^|\/)(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.venv|venv|__pycache__|\.pytest_cache|coverage|target|\.arkon-tmp)(\/|$)/;

// Proyectos de GitHub: iniciar sesión, ver tus repositorios, abrirlos en línea (sin clonar),
// subir cambios con un commit o una rama nueva + Pull Request, y clonar cuando lo necesites.
class GithubFeature {
  // ---------- sesión ----------
  get ghMethod() { return this.context.globalState.get('arkon.gh.method', ''); }

  /** Token de GitHub sin pedir nada (null si no hay sesión). */
  async ghToken() {
    if (this._ghToken) return this._ghToken;
    const m = this.ghMethod;
    try {
      if (m === 'token') this._ghToken = await this.context.secrets.get('arkon.github.token') || null;
      else if (m === 'gh') this._ghToken = await this.ghCliToken();
      else if (m === 'vscode' && vscode.authentication && vscode.authentication.getSession) {
        const s = await vscode.authentication.getSession('github', ['repo', 'read:org'], {silent: true});
        this._ghToken = s ? s.accessToken : null;
      }
    } catch { this._ghToken = null; }
    return this._ghToken;
  }

  async ghCliToken() {
    try {
      const r = await runProcess('gh', ['auth', 'token'], {timeout: 8000});
      const tok = String(r.stdout || '').trim();
      return r.code === 0 && /^[A-Za-z0-9_]{20,}$/.test(tok) ? tok : null;
    } catch { return null; }
  }

  /** Aviso del inicio de sesión: queda en el chat y también sale en pantalla (en el Inicio el chat está cerrado). */
  signInNotice(text) { this.notice(text); vscode.window.showWarningMessage('Arkon: ' + t(text)); }

  /**
   * method: 'auto' (usa la sesión de GitHub CLI si existe; si no, abre el navegador), 'vscode' (navegador), 'gh' o 'token'.
   */
  async githubSignIn(method) {
    this._ghToken = null;
    let token = null;
    if (method === 'auto') { token = await this.ghCliToken(); method = token ? 'gh' : 'vscode'; }
    if (method === 'vscode') {
      if (!vscode.authentication || !vscode.authentication.getSession) { this.signInNotice('Este editor no tiene inicio de sesión con GitHub integrado. Usa GitHub CLI o un token.'); return; }
      try { const s = await vscode.authentication.getSession('github', ['repo', 'read:org'], {createIfNone: true}); token = s && s.accessToken; }
      catch (e) { this.signInNotice('No se pudo iniciar sesión con GitHub desde el editor: ' + String(e.message || e).slice(0, 160) + '. Prueba con GitHub CLI (gh auth login) o con un token.'); return; }
    } else if (method === 'gh') {
      token = token || await this.ghCliToken();
      if (!token) {
        const go = await vscode.window.showWarningMessage(t('GitHub CLI no tiene una sesión iniciada en esta computadora.'), t('Iniciar sesión en el navegador'));
        if (go) return this.githubSignIn('vscode');
        this.notice('GitHub CLI no tiene una sesión iniciada. En una terminal ejecuta: gh auth login --web — y vuelve a intentarlo.');
        return;
      }
    } else if (method === 'token') {
      const v = await vscode.window.showInputBox({prompt: t('Token personal de GitHub (github.com/settings/tokens). Permisos: repo y read:org; para tokens de grano fino: Contents y Pull requests de lectura y escritura.'), password: true, ignoreFocusOut: true});
      if (!v) return;
      token = v.trim();
      if (!/^[A-Za-z0-9_]{20,}$/.test(token)) { this.signInNotice('Ese texto no parece un token de GitHub.'); return; }
    } else return;
    try {
      const user = await this.ghApi(token).user();
      if (method === 'token') await this.context.secrets.store('arkon.github.token', token);
      await this.context.globalState.update('arkon.gh.method', method);
      this._ghToken = token;
      this.ghState = {user: user.login, name: user.name || '', repos: null, loading: false, error: ''};
      this.push();
      await this.githubRefresh();
    } catch (e) { this.signInNotice('GitHub no aceptó la sesión: ' + String(e.message || e).slice(0, 200)); }
  }

  async githubSignOut() {
    await this.context.secrets.delete('arkon.github.token');
    await this.context.globalState.update('arkon.gh.method', '');
    this._ghToken = null; this.ghState = null; this.ghModels = new Map();
    this.homePush && this.homePush();
    this.notice('Sesión de GitHub cerrada en Arkon.' + (this.ghMethod === 'gh' ? ' (GitHub CLI sigue con su propia sesión.)' : ''));
    this.push();
  }

  ghApi(token) {
    return new GitHub(token || this._ghToken, {base: cfg().get('githubApiUrl', '') || undefined});
  }

  // ---------- lista de proyectos ----------
  async githubOpen() {
    this.activeView = 'github';
    try { vscode.commands.executeCommand('workbench.view.extension.arkon'); } catch {}
    this.push();
    if (await this.ghToken()) await this.githubRefresh(!(this.ghState && this.ghState.repos));
  }

  async githubRefresh(force = true) {
    const token = await this.ghToken();
    if (!token) { this.ghState = null; this.push(); return; }
    if (!force && this.ghState && this.ghState.repos) return;
    this.ghState = {...(this.ghState || {}), loading: true, error: ''};
    this.push();
    try {
      const api = this.ghApi();
      let user = this.ghState.user, name = this.ghState.name;
      if (!user || name === undefined) { const me = await api.user(); user = me.login; name = me.name || ''; }
      const repos = await api.repos();
      this.ghState = {user, name, repos, loading: false, error: '', at: Date.now()};
    } catch (e) {
      if (e.status === 401) { this._ghToken = null; }
      this.ghState = {...(this.ghState || {}), loading: false, error: String(e.message || e).slice(0, 200)};
    }
    this.push();
  }

  githubSnapshot() {
    const on = this.online;
    const base = {method: this.ghMethod, online: on ? {...on, changes: this.ghModelFor(on) ? this.ghModelFor(on).changes().length : 0, copy: !!this.onlineCopyDir, readOnly: on.readOnly} : null};
    if (this.activeView !== 'github') return base;
    const s = this.ghState;
    return {...base, signedIn: !!(s && s.user), user: s && s.user, loading: !!(s && s.loading), error: s && s.error,
      repos: s && s.repos ? s.repos.map(r => ({full: r.full, owner: r.owner, ownerType: r.ownerType, name: r.name, private: r.private, description: r.description, language: r.language, pushedAt: r.pushedAt, canPush: r.canPush, fork: r.fork, archived: r.archived})) : null,
      ghCli: this._ghCliKnown};
  }

  repoInfo(full) { return this.ghState && this.ghState.repos ? this.ghState.repos.find(r => r.full === full) : null; }

  // ---------- en línea ----------
  get onlineFolder() { return (vscode.workspace.workspaceFolders || []).find(f => f.uri && f.uri.scheme === SCHEME) || null; }

  /** {owner, repo, full, branch} si esta ventana tiene un proyecto en línea. */
  get online() {
    const f = this.onlineFolder;
    if (!f) return null;
    const [owner, repo] = norm(f.uri.path).split('/');
    const full = owner + '/' + repo;
    if (!validFull(full)) return null;
    return {owner, repo, full, branch: this.context.globalState.get('arkon.gh.branch.' + full, '') || 'main', readOnly: !!this.context.globalState.get('arkon.gh.readonly.' + full, false)};
  }

  ghModelFor(on) {
    if (!on) return null;
    this.ghModels = this.ghModels || new Map();
    const key = on.full + '@' + on.branch;
    if (!this.ghModels.has(key)) {
      const store = path.join(this.context.globalStorageUri.fsPath, 'github', on.owner + '__' + on.repo + '.json');
      // El token se resuelve al usarlo (puede llegar después de abrir la ventana)
      const self = this;
      const api = new Proxy({}, {get: (o, name) => async (...args) => { const tok = await self.ghToken(); if (!tok) throw new Error('Inicia sesión con GitHub en Arkon (/github) para abrir este proyecto.'); return self.ghApi(tok)[name](...args); }});
      this.ghModels.set(key, new RepoModel(api, on.owner, on.repo, on.branch, {store}));
    }
    return this.ghModels.get(key);
  }

  /** Abre un repositorio en línea en esta ventana (los archivos se leen de GitHub). */
  async githubOpenOnline(full, branch, newWindow = false) {
    if (!validFull(full)) return;
    const info = this.repoInfo(full);
    const br = branch && validBranch(branch) ? branch : (info && info.defaultBranch) || 'main';
    await this.context.globalState.update('arkon.gh.branch.' + full, br);
    await this.context.globalState.update('arkon.gh.readonly.' + full, info ? !info.canPush : false);
    const uri = vscode.Uri.from({scheme: SCHEME, path: '/' + full});
    await vscode.commands.executeCommand('vscode.openFolder', uri, {forceNewWindow: !!newWindow});
  }

  /** El sistema de archivos virtual que usa el editor para las carpetas arkon-gh:/dueño/repo */
  githubFsProvider() {
    const self = this;
    const emitter = new vscode.EventEmitter();
    const FT = vscode.FileType || {File: 1, Directory: 2};
    const FE = vscode.FileSystemError;
    const parse = uri => {
      const parts = norm(uri.path).split('/');
      const full = parts[0] + '/' + parts[1];
      if (!validFull(full)) throw (FE ? FE.FileNotFound(uri) : new Error('No existe'));
      const on = self.online && self.online.full === full ? self.online : {owner: parts[0], repo: parts[1], full, branch: self.context.globalState.get('arkon.gh.branch.' + full, '') || 'main'};
      return {model: self.ghModelFor(on), rel: parts.slice(2).join('/')};
    };
    const wrap = async (uri, fn) => {
      const {model, rel} = parse(uri);
      try { await model.load(); return await fn(model, rel); }
      catch (e) {
        if (e.code === 'ENOENT') throw (FE ? FE.FileNotFound(uri) : e);
        if (FE && /sesión|token|401/i.test(String(e.message))) throw FE.NoPermissions(String(e.message));
        throw e;
      }
    };
    const changed = (uri, type) => emitter.fire([{type, uri}]);
    return {
      onDidChangeFile: emitter.event,
      watch: () => ({dispose() {}}),
      stat: uri => wrap(uri, (m, rel) => { const s = m.stat(rel); return {type: s.type === 'dir' ? FT.Directory : FT.File, ctime: 0, mtime: s.changed ? Date.now() : 0, size: s.size}; }),
      readDirectory: uri => wrap(uri, (m, rel) => m.list(rel).map(([n, ty]) => [n, ty === 'dir' ? FT.Directory : FT.File])),
      readFile: uri => wrap(uri, async (m, rel) => new Uint8Array(await m.read(rel))),
      writeFile: (uri, content, opts) => wrap(uri, async (m, rel) => {
        const exists = m.fileExists(rel);
        if (!exists && opts && opts.create === false) throw FE ? FE.FileNotFound(uri) : new Error('No existe');
        if (exists && opts && opts.overwrite === false) throw FE ? FE.FileExists(uri) : new Error('Ya existe');
        if (!exists) { try { await m.read(rel); } catch {} }
        else { try { await m.read(rel); } catch {} } // carga el original para saber si volvió a quedar igual
        m.write(rel, Buffer.from(content));
        self.mirrorToCopy(rel, Buffer.from(content));
        changed(uri, exists ? 1 : 2);
        self.push();
      }),
      createDirectory: uri => wrap(uri, (m, rel) => { m.mkdir(rel); changed(uri, 2); }),
      delete: uri => wrap(uri, (m, rel) => { m.remove(rel); self.mirrorToCopy(rel, null); changed(uri, 3); self.push(); }),
      rename: (a, b) => wrap(a, async (m, rel) => {
        const to = parse(b).rel;
        await m.rename(rel, to);
        self.mirrorToCopy(rel, null);
        if (m.fileExists(to)) self.mirrorToCopy(to, await m.read(to));
        changed(a, 3); changed(b, 2); self.push();
      })
    };
  }

  // ---------- copia temporal para las IAs ----------
  onlineCopyPath(on) { return path.join(this.context.globalStorageUri.fsPath, 'en-linea', on.owner + '__' + on.repo); }

  /** Carpeta de trabajo de Arkon en modo en línea: la copia temporal (o null si todavía no existe). undefined = no es en línea. */
  onlineRoot() {
    const on = this.online;
    if (!on) return undefined;
    const dir = this.onlineCopyPath(on);
    if (fs.existsSync(path.join(dir, '.git'))) { this.onlineCopyDir = dir; return dir; }
    this.onlineCopyDir = null;
    return null;
  }

  gitAuthEnv(token) {
    const env = {...process.env, GIT_TERMINAL_PROMPT: '0'};
    if (token) {
      // El token va solo en el entorno de este proceso, no en la configuración ni en la URL
      env.GIT_CONFIG_COUNT = '1';
      env.GIT_CONFIG_KEY_0 = 'http.https://github.com/.extraheader';
      const user = 'x-access-' + 'token';
      env.GIT_CONFIG_VALUE_0 = 'AUTHORIZATION: basic ' + Buffer.from(user + ':' + token).toString('base64');
    }
    return env;
  }

  cloneUrl(full) {
    const base = cfg().get('githubCloneBase', '');
    if (base && /^file:\/\//.test(base)) return base.replace(/\/+$/, '') + '/' + full + '.git'; // pruebas
    return 'https://github.com/' + full + '.git';
  }

  async ensureOnlineCopy() {
    const on = this.online;
    if (!on) return null;
    const dir = this.onlineCopyPath(on);
    if (!fs.existsSync(path.join(dir, '.git'))) {
      const token = await this.ghToken();
      if (!token && !cfg().get('githubCloneBase', '')) { this.notice('Inicia sesión con GitHub en Arkon (/github) para que las IAs trabajen en este proyecto.'); return null; }
      this.progress = 'Preparando una copia temporal de ' + on.full + ' para las IAs…'; this.push();
      try { fs.rmSync(dir, {recursive: true, force: true}); } catch {}
      fs.mkdirSync(path.dirname(dir), {recursive: true});
      const r = await runProcess('git', ['clone', '--depth', '1', '--single-branch', '--branch', on.branch, this.cloneUrl(on.full), dir], {timeout: 300000, env: this.gitAuthEnv(token)});
      this.progress = '';
      if (r.code !== 0) { this.notice('No se pudo preparar la copia temporal: ' + String(r.stderr || '').replace(/AUTHORIZATION[^\n]*/gi, '').slice(-300)); return null; }
      // Los cambios que ya hiciste en línea pasan a la copia
      const model = this.ghModelFor(on);
      try { await model.load(); } catch {}
      for (const c of model.changes()) {
        const full = path.join(dir, c.path);
        if (c.status === 'D') { try { fs.rmSync(full, {force: true}); } catch {} }
        else { fs.mkdirSync(path.dirname(full), {recursive: true}); fs.writeFileSync(full, model.pending.get(c.path).content); }
      }
    }
    this.onlineCopyDir = dir;
    this.syncProject();
    return dir;
  }

  /** Lo que escribes en el editor también llega a la copia de las IAs. */
  mirrorToCopy(rel, buf) {
    if (!this.onlineCopyDir || !rel) return;
    const full = path.join(this.onlineCopyDir, rel);
    if (!full.startsWith(this.onlineCopyDir + path.sep)) return;
    try {
      if (buf === null) fs.rmSync(full, {recursive: true, force: true});
      else { fs.mkdirSync(path.dirname(full), {recursive: true}); fs.writeFileSync(full, buf); }
    } catch {}
  }

  /** Lo que cambiaron las IAs en la copia pasa a los cambios pendientes del proyecto en línea. */
  async onlineSyncBack() {
    const on = this.online;
    const dir = this.onlineCopyDir;
    if (!on || !dir || !fs.existsSync(dir)) return;
    const model = this.ghModelFor(on);
    try { await model.load(); } catch { return; }
    const r = await runProcess('git', ['-C', dir, 'status', '--porcelain', '-uall', '--no-renames', '-z'], {timeout: 60000});
    if (r.code !== 0) return;
    const seen = new Set();
    let skipped = 0;
    for (const item of String(r.stdout).split('\0').filter(Boolean)) {
      const code = item.slice(0, 2), rel = item.slice(3).replace(/\\/g, '/');
      if (!rel || SKIP.test(rel)) { skipped++; continue; }
      if (seen.size >= 400) { skipped++; continue; }
      seen.add(rel);
      if (code.includes('D')) { if (model.fileExists(rel)) model.remove(rel); continue; }
      let buf;
      try { buf = fs.readFileSync(path.join(dir, rel)); } catch { continue; }
      if (buf.length > 20 * 1024 * 1024) { skipped++; continue; }
      try { await model.read(rel); } catch {}
      const cur = model.pending.get(rel);
      if (!cur || cur.deleted || !cur.content.equals(buf)) model.write(rel, buf);
    }
    // Lo que se deshizo en la copia deja de estar pendiente
    for (const p of [...model.pending.keys()]) if (!seen.has(p)) model.discard(p);
    if (skipped && !this._skipWarned) { this._skipWarned = true; this.notice('Algunos archivos generados (node_modules, dist…) no se subirán a GitHub.'); }
    this.refreshOnlineExplorer();
    this.push();
  }

  onlineSyncSoon() {
    clearTimeout(this._syncTimer);
    this._syncTimer = setTimeout(() => this.onlineSyncBack().catch(() => {}), 400);
  }

  refreshOnlineExplorer() {
    try { vscode.commands.executeCommand('workbench.files.action.refreshFilesExplorer'); } catch {}
  }

  // ---------- subir ----------
  async githubPush() {
    const on = this.online;
    if (!on) { await this.gitForm(); return; }
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    await this.onlineSyncBack();
    const model = this.ghModelFor(on);
    await model.load();
    const changes = model.changes();
    if (!changes.length) { this.notice('No hay cambios para subir a ' + on.full + '.'); return; }
    const where = await vscode.window.showQuickPick([
      {label: t('Subir a') + ' ' + on.branch, detail: changes.length + ' ' + t(changes.length === 1 ? 'archivo' : 'archivos') + ': ' + changes.slice(0, 4).map(c => c.path).join(', ') + (changes.length > 4 ? '…' : ''), id: 'same'},
      {label: t('Subir a una rama nueva'), detail: t('No toca') + ' ' + on.branch + '.', id: 'branch'},
      {label: t('Rama nueva y Pull Request'), detail: t('Para que alguien revise antes de unirlo a') + ' ' + on.branch + '.', id: 'pr'}
    ], {placeHolder: t('¿A dónde subes los cambios de') + ' ' + on.full + '?'});
    if (!where) return;
    let newBranch = '';
    if (where.id !== 'same') {
      const v = await vscode.window.showInputBox({prompt: t('Nombre de la rama nueva'), value: 'arkon/' + new Date().toISOString().slice(0, 10) + '-' + Math.random().toString(36).slice(2, 6), validateInput: x => validBranch(x) ? null : t('Nombre de rama no válido')});
      if (!v) return;
      newBranch = v.trim();
    }
    const last = [...this.messages].reverse().find(m => m.role === 'user');
    const message = await vscode.window.showInputBox({prompt: t('Mensaje del commit'), value: last ? String(last.text).split('\n')[0].slice(0, 72) : 'Cambios desde Arkon', ignoreFocusOut: true});
    if (!message) return;
    this.progress = 'Subiendo ' + changes.length + ' cambios a GitHub…'; this.push();
    try {
      const res = await model.commit({message, newBranch: newBranch || undefined});
      let prUrl = '';
      if (where.id === 'pr') {
        try { const pr = await this.ghApi(await this.ghToken()).createPull(on.owner, on.repo, {title: message, head: newBranch, base: on.branch, body: 'Hecho con Arkon.'}); prUrl = pr && pr.html_url; }
        catch (e) { this.notice('Se subió la rama, pero no se pudo crear el Pull Request: ' + String(e.message || e).slice(0, 160)); }
      }
      if (newBranch) {
        await this.context.globalState.update('arkon.gh.branch.' + on.full, newBranch);
        const oldKey = on.full + '@' + on.branch;
        this.ghModels.delete(oldKey); this.ghModels.set(on.full + '@' + newBranch, model);
      }
      await this.resetOnlineCopy(res.branch);
      this.progress = '';
      this.add('system', 'Subido a GitHub: ' + res.files + ' ' + (res.files === 1 ? 'archivo' : 'archivos') + ' en ' + on.full + ' (rama ' + res.branch + ', commit ' + res.commit.slice(0, 7) + ').' + (prUrl ? ' Pull Request: ' + prUrl : ''), {kind: 'route'});
      this.refreshOnlineExplorer();
    } catch (e) {
      this.progress = '';
      const msg = String(e.message || e);
      if (e.status === 403 || e.status === 404) this.notice('GitHub no te deja subir a ' + on.full + ' (no tienes permiso de escritura). Tus cambios siguen guardados: clona el proyecto o pide acceso.');
      else this.notice('No se pudo subir: ' + msg.slice(0, 300));
    }
    this.push();
  }

  /** Tras subir: la copia temporal queda igual a GitHub sin volver a descargar todo. */
  async resetOnlineCopy(branch) {
    const dir = this.onlineCopyDir;
    if (!dir || !fs.existsSync(dir)) return;
    const env = this.gitAuthEnv(await this.ghToken());
    const f = await runProcess('git', ['-C', dir, 'fetch', '--depth', '1', 'origin', branch], {timeout: 120000, env});
    if (f.code === 0) {
      await runProcess('git', ['-C', dir, 'checkout', '-q', '-B', branch], {timeout: 30000});
      await runProcess('git', ['-C', dir, 'reset', '-q', 'FETCH_HEAD'], {timeout: 30000});
    } else { try { fs.rmSync(dir, {recursive: true, force: true}); } catch {} this.onlineCopyDir = null; this.syncProject(); }
  }

  async githubDiscard() {
    const on = this.online;
    if (!on) return;
    const model = this.ghModelFor(on);
    const n = model.changes().length;
    if (!n) return;
    const ok = await vscode.window.showWarningMessage(t('¿Descartar') + ' ' + n + ' ' + t(n === 1 ? 'cambio sin subir' : 'cambios sin subir') + ' ' + t('en') + ' ' + on.full + '?', {modal: true}, 'Descartar');
    if (ok !== 'Descartar') return;
    model.discard();
    if (this.onlineCopyDir) {
      await runProcess('git', ['-C', this.onlineCopyDir, 'checkout', '--', '.'], {timeout: 30000});
      await runProcess('git', ['-C', this.onlineCopyDir, 'clean', '-fdq'], {timeout: 30000});
    }
    this.refreshOnlineExplorer();
    this.push();
  }

  async githubBranch() {
    const on = this.online;
    if (!on) return;
    let branches = [];
    try { branches = await this.ghApi(await this.ghToken()).branches(on.owner, on.repo); } catch (e) { this.notice('No se pudieron leer las ramas: ' + String(e.message || e).slice(0, 160)); return; }
    const pick = await vscode.window.showQuickPick([{label: '$(add) ' + t('Crear rama nueva desde') + ' ' + on.branch, id: '+'}, ...branches.map(b => ({label: b, description: b === on.branch ? t('actual') : '', id: b}))], {placeHolder: t('Rama de') + ' ' + on.full});
    if (!pick || pick.id === on.branch) return;
    const model = this.ghModelFor(on);
    await model.load();
    if (pick.id === '+') {
      const v = await vscode.window.showInputBox({prompt: t('Nombre de la rama nueva'), validateInput: x => validBranch(x) ? null : t('Nombre de rama no válido')});
      if (!v) return;
      try { await this.ghApi(await this.ghToken()).createRef(on.owner, on.repo, v.trim(), model.base.commit); }
      catch (e) { this.notice('No se pudo crear la rama: ' + String(e.message || e).slice(0, 160)); return; }
      // Los cambios sin subir se van contigo a la rama nueva
      model.branch = v.trim(); model.save();
      await this.context.globalState.update('arkon.gh.branch.' + on.full, v.trim());
      this.ghModels.delete(on.full + '@' + on.branch); this.ghModels.set(on.full + '@' + v.trim(), model);
      if (this.onlineCopyDir) await runProcess('git', ['-C', this.onlineCopyDir, 'checkout', '-q', '-b', v.trim()], {timeout: 30000});
      this.add('system', 'Ahora trabajas en la rama ' + v.trim() + ' de ' + on.full + '.', {kind: 'route'});
      this.push();
      return;
    }
    if (model.changes().length) {
      const ok = await vscode.window.showWarningMessage(t('Tienes cambios sin subir en') + ' ' + on.branch + '. ' + t('Súbelos o descártalos antes de cambiar de rama.'), 'Subir ahora');
      if (ok === 'Subir ahora') await this.githubPush();
      return;
    }
    await this.context.globalState.update('arkon.gh.branch.' + on.full, pick.id);
    if (this.onlineCopyDir) { try { fs.rmSync(this.onlineCopyDir, {recursive: true, force: true}); } catch {} this.onlineCopyDir = null; }
    await vscode.commands.executeCommand('workbench.action.reloadWindow');
  }

  // ---------- crear repositorio ----------
  /** Pregunta dónde va el repositorio y si es privado. Devuelve {org, priv} o null. */
  async askRepoPlace(api, user) {
    let orgs = [];
    try { orgs = await api.orgs(); } catch {}
    let org = '';
    if (orgs.length) {
      const pick = await vscode.window.showQuickPick([{label: user, description: t('tu cuenta'), id: ''}, ...orgs.map(o => ({label: o, description: t('organización'), id: o}))], {placeHolder: t('¿Dónde se crea el repositorio?')});
      if (!pick) return null;
      org = pick.id;
    }
    const vis = await vscode.window.showQuickPick([{label: t('Privado'), detail: t('Solo tú y quien invites pueden verlo (recomendado).'), id: 'private'}, {label: t('Público'), detail: t('Cualquiera puede ver el código.'), id: 'public'}], {placeHolder: t('¿Quién puede verlo?')});
    if (!vis) return null;
    return {org, priv: vis.id === 'private'};
  }

  /** Nuevo repositorio en GitHub con una plantilla, abierto en línea para editarlo ahí mismo. */
  async githubNewRepo() {
    const token = await this.ghToken();
    if (!token) { this.notice('Inicia sesión con GitHub primero.'); await this.githubOpen(); return; }
    const api = this.ghApi(token);
    const user = (this.ghState && this.ghState.user) || (await api.user()).login;
    const name = await vscode.window.showInputBox({prompt: t('Nombre del repositorio'), placeHolder: 'mi-proyecto', validateInput: v => validRepoName(v.trim()) ? null : t('Usa letras, números, punto, - o _ (sin espacios)')});
    if (!name) return;
    const place = await this.askRepoPlace(api, user);
    if (!place) return;
    const tpl = await vscode.window.showQuickPick([{label: t('Vacío'), detail: t('Solo README y .gitignore.'), id: ''}, ...templates.LIST.map(x => ({label: x.label, detail: x.detail, id: x.id}))], {placeHolder: t('Plantilla para empezar')});
    if (!tpl) return;
    this.progress = 'Creando ' + (place.org || user) + '/' + name.trim() + ' en GitHub…'; this.push();
    let repo;
    try {
      repo = await api.createRepo({name: name.trim(), org: place.org, private: place.priv, description: tpl.id ? 'Creado con Arkon' : '', autoInit: true});
      // GitHub tarda un momento en dejar lista la rama principal
      let model;
      for (let i = 0; i < 8; i++) {
        try { model = new RepoModel(api, repo.owner, repo.name, repo.defaultBranch); await model.load(); break; }
        catch (e) { model = null; if (i === 7) throw e; await new Promise(r => setTimeout(r, Number(cfg().get('githubCreateWaitMs', 900)))); }
      }
      const files = templates.allFiles(tpl.id, repo.name);
      for (const [rel, content] of Object.entries(files)) model.write(rel, content);
      if (model.changes().length) await model.commit({message: tpl.id ? 'Proyecto creado con Arkon (' + tpl.label + ')' : 'Proyecto creado con Arkon'});
    } catch (e) {
      this.progress = ''; this.push();
      if (e.status === 422) this.notice('Ya existe un repositorio llamado ' + name.trim() + ' en ' + (place.org || user) + '. Elige otro nombre.');
      else if (repo) this.notice('El repositorio se creó, pero no se pudo subir la plantilla: ' + String(e.message || e).slice(0, 160));
      else this.notice('No se pudo crear el repositorio: ' + String(e.message || e).slice(0, 200));
      if (!repo) return;
    }
    this.progress = '';
    if (this.ghState && this.ghState.repos) this.ghState.repos.unshift(repo);
    this.push();
    const how = await vscode.window.showInformationMessage(t('Repositorio creado:') + ' ' + repo.full + (repo.private ? ' (' + t('privado') + ')' : ''), 'Abrir en línea', 'Clonar', 'Ahora no');
    if (how === 'Abrir en línea') await this.githubOpenOnline(repo.full, repo.defaultBranch);
    else if (how === 'Clonar') await this.githubClone(repo.full);
  }

  /** /nuevo-proyecto: además de la carpeta local, crea el repositorio y sube el primer commit. */
  async githubPublishLocal(dir, name) {
    const token = await this.ghToken();
    if (!token) return false;
    const api = this.ghApi(token);
    let user;
    try { user = (this.ghState && this.ghState.user) || (await api.user()).login; } catch { return false; }
    const place = await this.askRepoPlace(api, user);
    if (!place) return false;
    this.progress = 'Subiendo ' + name + ' a GitHub…'; this.push();
    try {
      const repo = await api.createRepo({name, org: place.org, private: place.priv, autoInit: false});
      await runProcess('git', ['remote', 'add', 'origin', this.cloneUrl(repo.full)], {cwd: dir, timeout: 20000});
      const r = await runProcess('git', ['push', '-u', 'origin', 'main'], {cwd: dir, timeout: 180000, env: this.gitAuthEnv(token)});
      if (r.code !== 0) throw new Error(String(r.stderr || '').replace(/AUTHORIZATION[^\n]*/gi, '').slice(-200));
      if (this.ghState && this.ghState.repos) this.ghState.repos.unshift(repo);
      this.progress = ''; this.push();
      this.add('system', 'Proyecto subido a GitHub: ' + repo.full + (repo.private ? ' (privado)' : '') + '.', {kind: 'route'});
      return true;
    } catch (e) {
      this.progress = ''; this.push();
      this.notice(e.status === 422 ? 'Ya existe un repositorio llamado ' + name + '. El proyecto quedó solo en tu computadora.' : 'No se pudo subir a GitHub: ' + String(e.message || e).slice(0, 200) + '. El proyecto quedó en tu computadora.');
      return false;
    }
  }

  // ---------- clonar ----------
  async githubClone(full) {
    if (!full && this.online) full = this.online.full;
    if (!validFull(full)) return;
    const home = os.homedir();
    const guess = ['Proyectos', 'Projects', 'proyectos', 'projects', 'Code', 'code'].map(d => path.join(home, d)).find(d => fs.existsSync(d)) || home;
    const picked = await vscode.window.showOpenDialog({canSelectFolders: true, canSelectFiles: false, canSelectMany: false, defaultUri: vscode.Uri.file(guess), openLabel: t('Clonar aquí')});
    if (!picked || !picked.length) return;
    const parent = picked[0].fsPath;
    const dest = path.join(parent, full.split('/')[1]);
    if (fs.existsSync(dest)) { this.notice('Ya existe la carpeta ' + dest + '. Elige otra ubicación.'); return; }
    this.progress = 'Clonando ' + full + '…'; this.push();
    const r = await runProcess('git', ['clone', this.cloneUrl(full), dest], {timeout: 900000, env: this.gitAuthEnv(await this.ghToken())});
    this.progress = '';
    if (r.code !== 0) { this.notice('No se pudo clonar: ' + String(r.stderr || '').replace(/AUTHORIZATION[^\n]*/gi, '').slice(-300)); this.push(); return; }
    this.add('system', 'Clonado ' + full + ' en ' + dest + '.', {kind: 'route'});
    const how = await this.askOpenInEditor(dest);
    if (how === 'here' || how === 'new') await this.openInEditor(dest, how);
    this.push();
  }

  githubOpenWeb(full) {
    if (!full && this.online) full = this.online.full;
    if (validFull(full)) vscode.env.openExternal(vscode.Uri.parse ? vscode.Uri.parse('https://github.com/' + full) : 'https://github.com/' + full);
  }
}

module.exports = GithubFeature;
