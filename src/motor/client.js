'use strict';
// Lado de la ventana: arranca (o encuentra) el motor del proyecto, le pasa lo que escribes en el chat
// y hace en pantalla lo que el motor pide (preguntas, abrir archivos, terminales, iniciar sesión).
// Si la ventana se cierra, el motor sigue trabajando; al volver a abrir el proyecto, se reconecta.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const {spawn} = require('child_process');
const P = require('./protocol');

// Mensajes del chat que se atienden en la propia ventana (micrófono, vistas propias de la ventana)
const LOCAL_VIEW = new Set(['openHome', 'dictate', 'voiceAudio', 'voiceError', 'openMap', 'selectProject']);
// Métodos que se quedan en la ventana cuando se llaman desde comandos del editor
const LOCAL_METHODS = new Set(['openHome', 'homeOnStartup', 'goHome', 'selectProject', 'dictate', 'dictationSend', 'dictationCancel', 'openMap',
  'windowsWatch', 'windowTick', 'focusWindow', 'githubFsProvider', 'baseContent', 'codeLenses', 'decorate', 'onEdit', 'refreshMarks',
  'syncProject', 'onTerminalClosed', 'push', 'post', 'html', 'mirror', 'hasWorkspace', 'homeData', 'homePush', 'homeHandle', 'localProjects', 'rememberProject']);

function settingsSnapshot() {
  const out = {};
  let props = {};
  try { const pj = require('../../package.json'); const c = pj.contributes.configuration; props = Array.isArray(c) ? Object.assign({}, ...c.map(x => x.properties || {})) : (c.properties || {}); } catch {}
  const conf = vscode.workspace.getConfiguration('duoAI');
  for (const full of Object.keys(props)) {
    if (!full.startsWith('duoAI.')) continue;
    const v = conf.get(full.slice(6));
    if (v !== undefined) out[full] = v;
  }
  // Ajustes que existen solo en pruebas o versiones nuevas
  if (conf && typeof conf === 'object') for (const k of Object.keys(conf)) { if (typeof conf[k] !== 'function' && !(('duoAI.' + k) in out) && conf[k] !== undefined && typeof conf[k] !== 'object') out['duoAI.' + k] = conf[k]; }
  return out;
}

class MotorClient {
  constructor(context, provider, project) {
    this.context = context;
    this.provider = provider;          // Arkon de la ventana en modo pasivo (marcas, Inicio, dictado)
    this.project = project;
    this.storage = context.globalStorageUri.fsPath;
    this.hash = P.projectHash(project);
    this.calls = new Map();
    this.callSeq = 0;
    this.terminals = new Map();
    this.view = null;
    this.outbox = [];
    this.connected = false;
    this.disposed = false;
    this.kicked = false;
    this.subs = [];
  }

  get infoFile() { return P.infoFile(this.storage, this.hash); }
  get logFile() { return path.join(P.motorDir(this.storage), this.hash + '.log'); }
  workerScript() { return path.join(__dirname, 'worker.js'); }

  /** Conecta con el motor del proyecto (lo arranca si hace falta). true si quedó conectado. */
  async start() {
    try {
      await this.connectOrSpawn();
      this.watchEditor();
      return true;
    } catch (e) {
      this.lastError = e;
      console.error('Arkon motor:', e && e.message);
      return false;
    }
  }

  async connectOrSpawn() {
    const info = P.readJson(this.infoFile);
    if (info && info.pid && P.alive(info.pid) && info.project === this.project) {
      try { await this.connect(info); return; } catch {}
    }
    const pid = await this.spawnWorker();
    const deadline = Date.now() + Number(process.env.ARKON_MOTOR_START_MS || 15000);
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 100));
      const cur = P.readJson(this.infoFile);
      if (cur && cur.pid && P.alive(cur.pid) && cur.project === this.project && (cur.pid === pid || Date.now() - (cur.started || 0) < 60000)) {
        try { await this.connect(cur); return; } catch {}
      }
      if (!P.alive(pid) && !(cur && P.alive(cur.pid))) break;
    }
    throw new Error('El motor de Arkon no arrancó. Revisa ' + this.logFile);
  }

  async bootSnapshot() {
    const gs = {};
    try { for (const k of (this.context.globalState.keys ? this.context.globalState.keys() : [])) gs[k] = this.context.globalState.get(k); } catch {}
    const ws = {};
    try { for (const k of (this.context.workspaceState.keys ? this.context.workspaceState.keys() : [])) ws[k] = this.context.workspaceState.get(k); } catch {}
    return {config: settingsSnapshot(), globalState: gs, workspaceState: ws, env: this.envSnapshot()};
  }

  envSnapshot() {
    const e = vscode.env || {};
    return {appName: e.appName, appRoot: e.appRoot, language: e.language, remoteName: e.remoteName, uriScheme: e.uriScheme, machineId: e.machineId};
  }

  async secretsSnapshot() {
    const out = {};
    const keys = ['arkon.github.token'];
    try { for (const [id, p] of Object.entries(require('../../lib/llm').PROVIDERS)) if (p.key) keys.push('arkon.key.' + id); } catch {}
    for (const k of keys) { try { const v = await this.context.secrets.get(k); if (v) out[k] = v; } catch {} }
    return out;
  }

  async spawnWorker() {
    const dir = P.motorDir(this.storage);
    fs.mkdirSync(dir, {recursive: true, mode: 0o700});
    const bootFile = path.join(dir, 'arranque-' + crypto.randomBytes(6).toString('hex') + '.json');
    P.writePrivate(bootFile, JSON.stringify(await this.bootSnapshot()));
    try { if (fs.statSync(this.logFile).size > 2e6) fs.rmSync(this.logFile, {force: true}); } catch {}
    const out = fs.openSync(this.logFile, 'a', 0o600);
    const ext = this.context.extensionUri ? this.context.extensionUri.fsPath : path.join(__dirname, '..', '..');
    const child = spawn(process.execPath, [this.workerScript(), this.project, this.storage, ext, bootFile], {
      cwd: this.project, detached: true, windowsHide: true, stdio: ['ignore', out, out],
      env: {...process.env, ELECTRON_RUN_AS_NODE: '1', ARKON_MOTOR: '1'}
    });
    child.on('error', () => {});
    child.unref();
    try { fs.closeSync(out); } catch {}
    return child.pid;
  }

  connect(info) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(info.socket);
      let settled = false;
      const fail = e => { if (!settled) { settled = true; socket.destroy(); reject(e); } };
      const timer = setTimeout(() => fail(new Error('sin respuesta del motor')), 5000);
      socket.on('error', fail);
      socket.on('connect', async () => {
        this.socket = socket;
        this.send = P.frame(socket, m => this.onMessage(m, () => { if (!settled) { settled = true; clearTimeout(timer); resolve(); } }), () => {});
        this.send({t: 'hello', token: info.token, focused: !!(vscode.window.state && vscode.window.state.focused), config: settingsSnapshot(), env: this.envSnapshot(),
          secrets: await this.secretsSnapshot(), diagnostics: this.diagnosticsSnapshot()});
      });
      socket.on('close', () => {
        clearTimeout(timer);
        if (!settled) { settled = true; reject(new Error('el motor cerró la conexión')); return; }
        if (this.socket === socket) this.onClosed();
      });
    });
  }

  onClosed() {
    this.connected = false;
    this.socket = null;
    for (const [, c] of this.calls) c.reject(new Error('Se perdió la conexión con el motor'));
    this.calls.clear();
    this.terminals.clear(); // las terminales quedan abiertas en la ventana
    if (this.disposed || this.kicked) return;
    // El motor se cayó o se reinició: se vuelve a conectar (y se arranca de nuevo si hace falta)
    this.toView({type: 'progress', text: 'Reconectando con el motor de Arkon…'});
    this.reconnect(0);
  }

  async reconnect(n) {
    if (this.disposed || this.connected) return;
    await new Promise(r => setTimeout(r, Math.min(8000, 400 * Math.pow(2, n))));
    if (this.disposed || this.connected) return;
    try { await this.connectOrSpawn(); }
    catch { if (n < 6) this.reconnect(n + 1); else vscode.window.showWarningMessage('Arkon: no se pudo reconectar con el motor. Cierra y abre el proyecto.'); }
  }

  onMessage(m, ready) {
    if (this.disposed) return;
    switch (m.t) {
      case 'welcome':
        this.connected = true; this.kicked = false; this.workerPid = m.pid;
        ready();
        if (this.view) { this.forward({type: 'ready'}); this.call('onViewOpened').catch(() => {}); }
        for (const x of this.outbox.splice(0)) this.forward(x);
        break;
      case 'post': this.toView(m.m); break;
      case 'ui': this.ui(m.id, m.op, P.revive(m.args, o => vscode.Uri.from(o))); break;
      case 'ret': { const c = this.calls.get(m.id); if (c) { this.calls.delete(m.id); m.error ? c.reject(new Error(m.error)) : c.resolve(m.value); } break; }
      case 'kicked':
        this.kicked = true; this.connected = false;
        this.toView({type: 'progress', text: 'Este proyecto está abierto en otra ventana. Haz clic aquí para seguir en esta.'});
        break;
    }
  }

  /** Llama a un método de Arkon dentro del motor. */
  call(name, args = []) {
    if (!this.connected) return Promise.reject(new Error('El motor no está conectado'));
    const id = ++this.callSeq;
    return new Promise((resolve, reject) => {
      this.calls.set(id, {resolve, reject});
      this.send({t: 'call', id, name, args});
    });
  }

  /** Objeto que se usa como "provider" en los comandos: lo del chat va al motor, lo de la ventana se queda aquí. */
  proxy() {
    const p = this.provider;
    return new Proxy(p, {
      get: (target, name) => {
        const v = target[name];
        if (typeof name !== 'string' || typeof v !== 'function' || LOCAL_METHODS.has(name)) return typeof v === 'function' ? v.bind(target) : v;
        return (...args) => this.call(name, args).catch(e => vscode.window.showWarningMessage('Arkon: ' + e.message));
      }
    });
  }

  // ---------- el panel del chat ----------
  resolveWebviewView(view) {
    this.view = view;
    const p = this.provider;
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    try { fs.mkdirSync(p.attachDir, {recursive: true}); } catch {}
    view.webview.options = {enableScripts: true, localResourceRoots: [media, vscode.Uri.file(p.attachDir), this.context.globalStorageUri, vscode.Uri.file(require('os').tmpdir())]};
    view.webview.html = p.html(view.webview, media);
    p.view = view; // el Arkon de la ventana solo envía mensajes sueltos (dictado); el estado lo manda el motor
    const subs = [
      view.onDidChangeVisibility(() => { if (view.visible) this.forward({type: 'ready'}); }),
      view.webview.onDidReceiveMessage(m => this.fromView(m))
    ];
    view.onDidDispose(() => { if (this.view === view) { this.view = null; p.view = null; } subs.forEach(d => d.dispose()); });
    if (this.connected) this.call('onViewOpened').catch(() => {});
  }

  fromView(m) {
    if (!m || typeof m.type !== 'string') return;
    if (LOCAL_VIEW.has(m.type)) { void this.provider.handle(m); return; }
    if (this.kicked) { this.takeOver(); this.outbox.push(m); return; }
    this.forward(m);
  }

  forward(m) {
    if (!this.connected) { this.outbox.push(m); if (this.outbox.length > 50) this.outbox.shift(); return; }
    this.send({t: 'msg', m: {...m, $editor: this.editorSnapshot()}});
  }

  toView(m) {
    if (m && m.type === 'snapshot') { try { this.provider.mirror(m); } catch {} }
    if (!this.view) return;
    const fix = v => {
      if (typeof v === 'string') return v.startsWith('arkon-local:') ? this.view.webview.asWebviewUri(vscode.Uri.file(v.slice(12))).toString() : v;
      if (Array.isArray(v)) return v.map(fix);
      if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = fix(x); return o; }
      return v;
    };
    try { Promise.resolve(this.view.webview.postMessage(fix(m))).catch(() => {}); } catch {}
  }

  /** Esta ventana vuelve a tomar el control del proyecto (estaba abierto en otra). */
  async takeOver() {
    if (this.taking) return;
    this.taking = true;
    try { this.kicked = false; await this.connectOrSpawn(); } catch {} finally { this.taking = false; }
  }

  // ---------- lo que la ventana le cuenta al motor ----------
  editorSnapshot() {
    const ed = vscode.window.activeTextEditor;
    if (!ed || !ed.document || !ed.document.uri || ed.document.uri.scheme !== 'file') return null;
    const d = ed.document, s = ed.selection;
    let text;
    try { if (d.isDirty) { const t = d.getText(); if (t.length < 400000) text = t; } } catch {}
    return {file: d.uri.fsPath, language: d.languageId, text,
      selection: s ? {start: {line: s.start.line, character: s.start.character}, end: {line: s.end.line, character: s.end.character}} : null};
  }

  diagnosticsSnapshot() {
    const out = [];
    try {
      for (const [uri, ds] of vscode.languages.getDiagnostics()) {
        if (!uri || uri.scheme !== 'file' || !(uri.fsPath === this.project || uri.fsPath.startsWith(this.project + path.sep))) continue;
        const list = ds.filter(d => d.severity <= 1).slice(0, 50).map(d => ({message: String(d.message), severity: d.severity, source: d.source || '', code: typeof d.code === 'object' ? String(d.code && d.code.value) : d.code,
          range: {start: {line: d.range.start.line, character: d.range.start.character}, end: {line: d.range.end.line, character: d.range.end.character}}}));
        if (list.length) out.push([uri.fsPath, list]);
        if (out.length > 300) break;
      }
    } catch {}
    return out;
  }

  watchEditor() {
    if (this.watching) return;
    this.watching = true;
    const state = obj => { if (this.connected) this.send({t: 'state', ...obj}); };
    const on = (ev, f) => { try { if (ev) this.subs.push(ev(f)); } catch {} };
    on(vscode.window.onDidChangeWindowState, e => { state({focused: !!e.focused}); if (e.focused && this.kicked) this.takeOver(); });
    on(vscode.workspace.onDidChangeConfiguration, e => { if (!e || !e.affectsConfiguration || e.affectsConfiguration('duoAI')) state({config: settingsSnapshot()}); });
    let t = null;
    on(vscode.languages.onDidChangeDiagnostics, () => { clearTimeout(t); t = setTimeout(() => state({diagnostics: this.diagnosticsSnapshot()}), 800); });
    on(vscode.window.onDidCloseTerminal, term => {
      for (const [id, x] of this.terminals) if (x === term) { this.terminals.delete(id); if (this.connected) this.send({t: 'event', name: 'terminalClosed', id}); }
    });
  }

  // ---------- lo que el motor pide en pantalla ----------
  async ui(id, op, a) {
    let value;
    try { value = await this.uiOp(op, a || {}); } catch (e) { value = undefined; }
    if (id && this.connected) {
      let safe;
      try { safe = value === undefined ? null : JSON.parse(JSON.stringify(value, P.replacer)); } catch { safe = null; }
      this.send({t: 'uiret', id, value: safe});
    }
  }

  async uiOp(op, a) {
    const W = vscode.window;
    switch (op) {
      case 'message': {
        const fn = a.level === 'error' ? W.showErrorMessage : a.level === 'warning' ? W.showWarningMessage : W.showInformationMessage;
        const items = a.items || [];
        const args = a.opts && Object.keys(a.opts).length ? [a.msg, a.opts, ...items] : [a.msg, ...items];
        const r = await fn.apply(W, args);
        return items.length ? items.indexOf(r) : undefined;
      }
      case 'quickPick': {
        const items = (a.items || []).map((it, i) => typeof it === 'string' ? {label: it, $i: i} : {...it, buttons: undefined, $i: i});
        const r = await W.showQuickPick(items, a.opts || {});
        if (r === undefined || r === null) return null;
        return Array.isArray(r) ? r.map(x => x.$i) : r.$i;
      }
      case 'quickPickEx': return new Promise(resolve => {
        const qp = W.createQuickPick();
        const items = (a.items || []).map((it, i) => ({...(typeof it === 'string' ? {label: it} : it), $i: i,
          buttons: (it.buttons || []).map((b, j) => ({iconPath: new vscode.ThemeIcon(b.icon || 'circle'), tooltip: b.tooltip, $j: j}))}));
        qp.items = items; qp.placeholder = a.placeholder || ''; if (a.title) qp.title = a.title; qp.canSelectMany = !!a.canSelectMany;
        let done = false;
        const finish = v => { if (!done) { done = true; resolve(v); qp.hide(); } };
        qp.onDidTriggerItemButton(e => finish({button: {item: e.item.$i, button: e.button.$j}}));
        qp.onDidAccept(() => finish({accept: qp.canSelectMany ? qp.selectedItems.map(x => x.$i) : (qp.selectedItems[0] ? qp.selectedItems[0].$i : null)}));
        qp.onDidHide(() => { finish(null); qp.dispose(); });
        qp.show();
      });
      case 'inputBox': { const r = await W.showInputBox(a.opts || {}); return r === undefined ? null : r; }
      case 'openDialog': return W.showOpenDialog(a.opts || {});
      case 'saveDialog': return W.showSaveDialog(a.opts || {});
      case 'showDocument': {
        const o = {preview: a.preview !== false};
        if (a.column) o.viewColumn = a.column;
        if (a.selection) o.selection = new vscode.Range(a.selection.start.line, a.selection.start.character, a.selection.end.line, a.selection.end.character);
        const doc = a.uri ? await vscode.workspace.openTextDocument(a.uri) : await vscode.workspace.openTextDocument({content: a.content || '', language: a.language || 'plaintext'});
        await W.showTextDocument(doc, o);
        return true;
      }
      case 'terminal': {
        if (a.op === 'create') {
          const t = W.createTerminal({name: a.name, cwd: a.cwd, env: a.env, ...(a.shellPath ? {shellPath: a.shellPath} : {})});
          this.terminals.set(a.id, t);
          return;
        }
        const t = this.terminals.get(a.id);
        if (!t) return;
        if (a.op === 'sendText') t.sendText(a.text, a.addNewLine !== false);
        else if (a.op === 'show') t.show(a.preserveFocus);
        else if (a.op === 'hide') t.hide && t.hide();
        else if (a.op === 'dispose') { this.terminals.delete(a.id); t.dispose(); }
        return;
      }
      case 'command': {
        const r = await vscode.commands.executeCommand(a.id, ...(a.args || []));
        return r === undefined ? null : r;
      }
      case 'clipboard': return vscode.env.clipboard.writeText(a.text);
      case 'clipboardRead': return vscode.env.clipboard.readText();
      case 'openExternal': return vscode.env.openExternal(vscode.Uri.parse(a.uri));
      case 'statusMessage': return W.setStatusBarMessage(a.text, a.ms), undefined;
      case 'configUpdate': {
        const [sec, ...rest] = String(a.key).split('.');
        return vscode.workspace.getConfiguration(sec).update(rest.join('.'), a.value, vscode.ConfigurationTarget ? vscode.ConfigurationTarget.Global : true);
      }
      case 'globalState': return this.context.globalState.update(a.key, a.value);
      case 'secretStore': return a.value === undefined || a.value === null ? this.context.secrets.delete(a.key) : this.context.secrets.store(a.key, a.value);
      case 'secretGet': return this.context.secrets.get(a.key);
      case 'authSession': {
        if (!vscode.authentication || !vscode.authentication.getSession) return null;
        const s = await vscode.authentication.getSession(a.providerId, a.scopes || [], a.opts || {});
        return s ? {id: s.id, accessToken: s.accessToken, scopes: s.scopes, account: s.account ? {id: s.account.id, label: s.account.label} : undefined} : null;
      }
    }
    return undefined;
  }

  /** La ventana se cierra: el motor sigue con lo suyo. */
  dispose() {
    this.disposed = true;
    for (const s of this.subs) { try { s.dispose(); } catch {} }
    try { if (this.socket) this.socket.end(); } catch {}
  }
}

module.exports = {MotorClient, LOCAL_VIEW, LOCAL_METHODS, settingsSnapshot};
