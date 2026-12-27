'use strict';
// El "vscode" que ve Arkon dentro del motor (proceso aparte, sin ventana).
// Lo que no necesita pantalla se resuelve aquí mismo (archivos, configuración, procesos).
// Lo que sí la necesita (preguntas, abrir archivos, terminales, iniciar sesión) se le pide a la
// ventana conectada; si no hay ninguna, las preguntas esperan a que vuelvas a abrir el proyecto.
const fs = require('fs');
const path = require('path');

// Lo conecta worker.js: {ask(op, args) → Promise (espera ventana), tell(op, args) (si hay ventana), state}
const bridge = {
  ask: async () => undefined,
  tell: () => {},
  state: {config: {}, env: {}, diagnostics: [], editor: null, focused: false, attached: false},
  onConfig: null
};

const isWin = process.platform === 'win32';
function fsPathOf(p, scheme) {
  if (scheme !== 'file') return p;
  if (isWin && /^\/[a-zA-Z]:/.test(p)) return p.slice(1).replace(/\//g, '\\');
  return p;
}

class Uri {
  constructor(o) {
    this.scheme = o.scheme || 'file';
    this.authority = o.authority || '';
    this.path = o.path || '';
    this.query = o.query || '';
    this.fragment = o.fragment || '';
    this.fsPath = o.fsPath || fsPathOf(this.path, this.scheme);
  }
  static file(p) {
    const abs = String(p);
    const pth = isWin ? '/' + abs.replace(/\\/g, '/').replace(/^\/+/, '') : abs;
    return new Uri({scheme: 'file', path: pth, fsPath: abs});
  }
  static from(o) { return new Uri(o); }
  static parse(s) {
    const m = /^([a-zA-Z][\w+.-]*):(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/.exec(String(s));
    if (!m) return Uri.file(String(s));
    return new Uri({scheme: m[1], authority: m[2] || '', path: decodeURIComponent(m[3] || ''), query: m[4] || '', fragment: m[5] || ''});
  }
  static joinPath(u, ...parts) {
    if (u.scheme === 'file') return Uri.file(path.join(u.fsPath, ...parts));
    return new Uri({...u, path: path.posix.join(u.path, ...parts)});
  }
  with(ch) { return new Uri({...this, ...ch, fsPath: undefined}); }
  toString() { return this.scheme + '://' + this.authority + encodeURI(this.path).replace(/#/g, '%23') + (this.query ? '?' + this.query : '') + (this.fragment ? '#' + this.fragment : ''); }
  toJSON() { return {$uri: {scheme: this.scheme, authority: this.authority, path: this.path, fsPath: this.fsPath, query: this.query, fragment: this.fragment}}; }
}
const toUri = o => new Uri(o);

class Position { constructor(line, character) { this.line = line; this.character = character; } }
class Range {
  constructor(a, b, c, d) {
    if (a instanceof Position) { this.start = a; this.end = b; }
    else { this.start = new Position(a, b); this.end = new Position(c, d); }
  }
  get isEmpty() { return this.start.line === this.end.line && this.start.character === this.end.character; }
}
class Selection extends Range {
  constructor(a, b, c, d) { super(a, b, c, d); this.anchor = this.start; this.active = this.end; }
}
class EventEmitter {
  constructor() { this.l = []; this.event = f => { this.l.push(f); return {dispose: () => { this.l = this.l.filter(x => x !== f); }}; }; }
  fire(x) { for (const f of [...this.l]) { try { f(x); } catch {} } }
  dispose() { this.l = []; }
}
class Disposable { constructor(f) { this.f = f; } dispose() { if (this.f) this.f(); } static from(...d) { return new Disposable(() => d.forEach(x => x && x.dispose && x.dispose())); } }
const noopDisposable = () => ({dispose() {}});
class ThemeColor { constructor(id) { this.id = id; } }
class ThemeIcon { constructor(id) { this.id = id; } }
class CodeLens { constructor(r, c) { this.range = r; this.command = c; } }
class CodeAction { constructor(t, k) { this.title = t; this.kind = k; } }
class InlineCompletionItem { constructor(t, r) { this.insertText = t; this.range = r; } }
class CancellationTokenSource { constructor() { this.token = {isCancellationRequested: false, onCancellationRequested: noopDisposable}; } cancel() { this.token.isCancellationRequested = true; } dispose() {} }
class FileSystemError extends Error { static FileNotFound(m) { const e = new FileSystemError(String(m || 'FileNotFound')); e.code = 'FileNotFound'; return e; } static FileExists(m) { const e = new FileSystemError(String(m || 'FileExists')); e.code = 'FileExists'; return e; } static NoPermissions(m) { return new FileSystemError(String(m || 'NoPermissions')); } }

// ---------- documentos ----------
const openDocs = new Map(); // fsPath → doc
function makeDoc(uri, content, language) {
  const isFile = uri && uri.scheme === 'file';
  const text = () => content !== undefined ? content : (isFile ? fs.readFileSync(uri.fsPath, 'utf8') : '');
  const doc = {
    uri, fileName: isFile ? uri.fsPath : String(uri), languageId: language || (isFile ? path.extname(uri.fsPath).slice(1) : 'plaintext'),
    isUntitled: !isFile, isDirty: false, version: 1,
    getText: r => { const t = text(); if (!r) return t; const L = t.split('\n'); if (r.start.line === r.end.line) return (L[r.start.line] || '').slice(r.start.character, r.end.character); return [L[r.start.line].slice(r.start.character), ...L.slice(r.start.line + 1, r.end.line), (L[r.end.line] || '').slice(0, r.end.character)].join('\n'); },
    get lineCount() { return text().split('\n').length; },
    lineAt: n => { const s = text().split('\n')[typeof n === 'number' ? n : n.line] || ''; return {text: s, range: new Range(n, 0, n, s.length)}; },
    save: async () => true,
    _content: content, _language: language
  };
  return doc;
}

// ---------- configuración ----------
function configuration(section) {
  const all = bridge.state.config || {};
  const pre = section ? section + '.' : '';
  return {
    get: (k, d) => { const v = all[pre + k]; return v === undefined ? d : v; },
    has: k => all[pre + k] !== undefined,
    inspect: k => ({key: pre + k, globalValue: all[pre + k]}),
    update: async (k, v, target) => {
      if (v === undefined) delete all[pre + k]; else all[pre + k] = v;
      bridge.tell('configUpdate', {key: pre + k, value: v, global: target === true || target === 1 || target === undefined});
      if (bridge.onConfig) bridge.onConfig(pre + k);
    }
  };
}

// ---------- preguntas y avisos ----------
// Sin ventana: los avisos se guardan para mostrarlos después; las preguntas esperan.
function splitItems(items) {
  let opts = {};
  if (items.length && items[0] && typeof items[0] === 'object' && !Array.isArray(items[0]) && !('title' in items[0])) opts = items.shift();
  return {opts, items};
}
function message(level) {
  return async (msg, ...rest) => {
    const {opts, items} = splitItems(rest);
    if (!items.length) { bridge.tell('message', {level, msg: String(msg), opts}); return undefined; }
    const labels = items.map(i => typeof i === 'string' ? i : (i && i.title) || String(i));
    const idx = await bridge.ask('message', {level, msg: String(msg), opts, items: labels});
    return typeof idx === 'number' && idx >= 0 ? items[idx] : undefined;
  };
}
function cleanItem(it) {
  if (typeof it === 'string') return it;
  const o = {};
  for (const k of ['label', 'description', 'detail', 'picked', 'alwaysShow', 'kind']) if (it[k] !== undefined) o[k] = it[k];
  if (it.buttons) o.buttons = it.buttons.map(b => ({tooltip: b.tooltip || '', icon: b.iconPath && b.iconPath.id ? b.iconPath.id : ''}));
  return o;
}
async function showQuickPick(items, opts = {}) {
  const list = await Promise.resolve(items);
  if (!list || !list.length) return undefined;
  const o = {...opts}; delete o.onDidSelectItem;
  const r = await bridge.ask('quickPick', {items: list.map(cleanItem), opts: o});
  if (r === undefined || r === null) return undefined;
  if (Array.isArray(r)) return r.map(i => list[i]).filter(x => x !== undefined);
  return list[r];
}
function createQuickPick() {
  const accept = new EventEmitter(), hide = new EventEmitter(), button = new EventEmitter(), changeValue = new EventEmitter(), changeSel = new EventEmitter();
  const qp = {
    items: [], selectedItems: [], activeItems: [], placeholder: '', title: '', value: '', canSelectMany: false, matchOnDescription: false, matchOnDetail: false, busy: false, enabled: true,
    onDidAccept: accept.event, onDidHide: hide.event, onDidTriggerItemButton: button.event, onDidChangeValue: changeValue.event, onDidChangeSelection: changeSel.event, onDidChangeActive: noopDisposable, onDidTriggerButton: noopDisposable,
    show() {
      bridge.ask('quickPickEx', {items: qp.items.map(cleanItem), placeholder: qp.placeholder, title: qp.title, canSelectMany: qp.canSelectMany}).then(r => {
        if (r && typeof r.button === 'object' && r.button) {
          const item = qp.items[r.button.item];
          const b = item && item.buttons ? item.buttons[r.button.button] : null;
          if (item && b) button.fire({item, button: b});
        } else if (r && r.accept !== undefined && r.accept !== null) {
          const sel = (Array.isArray(r.accept) ? r.accept : [r.accept]).map(i => qp.items[i]).filter(Boolean);
          qp.selectedItems = sel; qp.activeItems = sel;
          accept.fire();
        }
        hide.fire();
      });
    },
    hide() {}, dispose() {}
  };
  return qp;
}

// ---------- terminales ----------
const terminals = new Map(); // id → terminal
const closeTerminal = new EventEmitter();
let termSeq = 0;
function createTerminal(opts) {
  const o = typeof opts === 'string' ? {name: opts} : (opts || {});
  const id = 't' + (++termSeq);
  const term = {
    _id: id, name: o.name || 'Arkon', processId: Promise.resolve(undefined), exitStatus: undefined, creationOptions: o,
    sendText(text, addNewLine = true) { bridge.tell('terminal', {id, op: 'sendText', text: String(text), addNewLine}); },
    show(preserveFocus) { bridge.tell('terminal', {id, op: 'show', preserveFocus: !!preserveFocus}); },
    hide() { bridge.tell('terminal', {id, op: 'hide'}); },
    dispose() { bridge.tell('terminal', {id, op: 'dispose'}); terminals.delete(id); }
  };
  terminals.set(id, term);
  const env = o.env ? Object.fromEntries(Object.entries(o.env).filter(([k]) => k === 'PATH' || /^npm_config_/.test(k))) : undefined;
  bridge.tell('terminal', {id, op: 'create', name: term.name, cwd: o.cwd ? String(o.cwd.fsPath || o.cwd) : undefined, env, shellPath: o.shellPath});
  return term;
}
/** La ventana avisó que cerró una terminal (o la ventana se cerró y con ella todas). */
function terminalClosed(id) {
  const ids = id ? [id] : [...terminals.keys()];
  for (const i of ids) { const t = terminals.get(i); if (t) { terminals.delete(i); t.exitStatus = {code: undefined}; closeTerminal.fire(t); } }
}

// ---------- editor activo (lo envía la ventana con cada mensaje) ----------
function activeEditor() {
  const e = bridge.state.editor;
  if (!e || !e.file) return undefined;
  const uri = Uri.file(e.file);
  const doc = makeDoc(uri, e.text, e.language);
  const s = e.selection || {start: {line: 0, character: 0}, end: {line: 0, character: 0}};
  const sel = new Selection(s.start.line, s.start.character, s.end.line, s.end.character);
  return {document: doc, selection: sel, selections: [sel], viewColumn: 1, visibleRanges: [], setDecorations() {}, revealRange() {}, edit: async () => false};
}

function diagnostics(uri) {
  const list = (bridge.state.diagnostics || []).map(([file, ds]) => [Uri.file(file), ds.map(d => ({
    message: d.message, severity: d.severity, source: d.source || '', code: d.code,
    range: new Range(d.range.start.line, d.range.start.character, d.range.end.line, d.range.end.character)
  }))]);
  if (uri) { const hit = list.find(([u]) => u.fsPath === uri.fsPath); return hit ? hit[1] : []; }
  return list;
}

const workspace = {
  get workspaceFolders() { return bridge.state.project ? [{name: path.basename(bridge.state.project), index: 0, uri: Uri.file(bridge.state.project)}] : undefined; },
  get name() { return bridge.state.project ? path.basename(bridge.state.project) : undefined; },
  get rootPath() { return bridge.state.project; },
  getWorkspaceFolder: uri => { const p = bridge.state.project; if (p && uri && uri.fsPath && (uri.fsPath === p || uri.fsPath.startsWith(p + path.sep))) return workspace.workspaceFolders[0]; return undefined; },
  getConfiguration: configuration,
  get textDocuments() { return [...openDocs.values()]; },
  openTextDocument: async arg => {
    if (arg && (arg.content !== undefined || arg.language) && !arg.scheme) return makeDoc(Uri.parse('untitled:Arkon-' + Date.now()), String(arg.content || ''), arg.language);
    const uri = typeof arg === 'string' ? Uri.file(arg) : arg;
    const doc = makeDoc(uri);
    if (uri.scheme === 'file') openDocs.set(uri.fsPath, doc);
    return doc;
  },
  findFiles: async (pattern, exclude, max = 1000) => {
    const base = pattern && pattern.base ? String(pattern.base.fsPath || pattern.base) : bridge.state.project;
    const pat = pattern && pattern.pattern ? pattern.pattern : String(pattern || '**/*');
    const ext = /\*\.(\w+)$/.exec(pat);
    const out = [];
    (function walk(d, depth) {
      if (out.length >= max || depth > 12) return;
      let ents = [];
      try { ents = fs.readdirSync(d, {withFileTypes: true}); } catch { return; }
      for (const e of ents) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full, depth + 1);
        else if (!ext || e.name.endsWith('.' + ext[1])) out.push(Uri.file(full));
        if (out.length >= max) return;
      }
    })(base, 0);
    return out;
  },
  saveAll: async () => { bridge.tell('command', {id: 'workbench.action.files.saveAll', args: []}); return true; },
  applyEdit: async () => false,
  fs: {
    readFile: async u => fs.readFileSync(u.fsPath), writeFile: async (u, b) => fs.writeFileSync(u.fsPath, b),
    stat: async u => { const s = fs.statSync(u.fsPath); return {type: s.isDirectory() ? 2 : 1, size: s.size, mtime: s.mtimeMs, ctime: s.ctimeMs}; },
    readDirectory: async u => fs.readdirSync(u.fsPath, {withFileTypes: true}).map(e => [e.name, e.isDirectory() ? 2 : 1]),
    createDirectory: async u => fs.mkdirSync(u.fsPath, {recursive: true}), delete: async u => fs.rmSync(u.fsPath, {recursive: true, force: true})
  },
  onDidChangeWorkspaceFolders: noopDisposable, onDidChangeConfiguration: noopDisposable, onDidChangeTextDocument: noopDisposable,
  onDidSaveTextDocument: noopDisposable, onDidOpenTextDocument: noopDisposable, onDidCloseTextDocument: noopDisposable, onDidCreateFiles: noopDisposable, onDidDeleteFiles: noopDisposable,
  registerTextDocumentContentProvider: noopDisposable, registerFileSystemProvider: noopDisposable,
  createFileSystemWatcher: () => ({onDidChange: noopDisposable, onDidCreate: noopDisposable, onDidDelete: noopDisposable, dispose() {}}),
  isTrusted: true
};

const windowApi = {
  get state() { return {focused: !!(bridge.state.attached && bridge.state.focused), active: !!bridge.state.attached}; },
  get activeTextEditor() { return activeEditor(); },
  get visibleTextEditors() { const e = activeEditor(); return e ? [e] : []; },
  get terminals() { return [...terminals.values()]; },
  activeTerminal: undefined,
  showInformationMessage: message('info'),
  showWarningMessage: message('warning'),
  showErrorMessage: message('error'),
  showQuickPick,
  createQuickPick,
  showInputBox: async (opts = {}) => { const o = {...opts}; delete o.validateInput; const v = await bridge.ask('inputBox', {opts: o}); return v === null ? undefined : v; },
  showOpenDialog: async (opts = {}) => { const r = await bridge.ask('openDialog', {opts}); return Array.isArray(r) ? r.map(toUri) : undefined; },
  showSaveDialog: async (opts = {}) => { const r = await bridge.ask('saveDialog', {opts}); return r ? toUri(r) : undefined; },
  showTextDocument: async (docOrUri, opts) => {
    const isDoc = docOrUri && docOrUri.getText && docOrUri.uri;
    const uri = isDoc ? docOrUri.uri : docOrUri;
    const o = opts && typeof opts === 'object' ? {preview: opts.preview, column: opts.viewColumn, selection: opts.selection ? {start: opts.selection.start, end: opts.selection.end} : undefined} : {};
    if (isDoc && docOrUri.isUntitled) bridge.tell('showDocument', {content: docOrUri._content || '', language: docOrUri._language || 'plaintext', ...o});
    else bridge.tell('showDocument', {uri, ...o});
    return {document: isDoc ? docOrUri : makeDoc(uri), selection: new Selection(0, 0, 0, 0), viewColumn: 1, setDecorations() {}, revealRange() {}};
  },
  setStatusBarMessage: (text, ms) => { bridge.tell('statusMessage', {text: String(text), ms: typeof ms === 'number' ? ms : 3000}); return {dispose() {}}; },
  withProgress: async (opts, task) => task({report() {}}, new CancellationTokenSource().token),
  createTerminal,
  createOutputChannel: () => ({append() {}, appendLine() {}, clear() {}, show() {}, hide() {}, dispose() {}}),
  createStatusBarItem: () => ({text: '', tooltip: '', command: undefined, show() {}, hide() {}, dispose() {}}),
  createTextEditorDecorationType: () => ({dispose() {}}),
  createWebviewPanel: () => { throw new Error('Esta vista se abre desde la ventana del proyecto.'); },
  registerWebviewViewProvider: (id, provider) => { bridge.viewProvider = provider; return {dispose() {}}; },
  registerUriHandler: noopDisposable,
  onDidCloseTerminal: closeTerminal.event, onDidOpenTerminal: noopDisposable, onDidChangeActiveTextEditor: noopDisposable, onDidChangeWindowState: noopDisposable,
  onDidChangeVisibleTextEditors: noopDisposable, onDidChangeTextEditorSelection: noopDisposable, onDidChangeActiveTerminal: noopDisposable
};

const commands = {
  registerCommand: noopDisposable, registerTextEditorCommand: noopDisposable,
  executeCommand: async (id, ...args) => {
    // Comandos sin pantalla que el motor puede resolver solo
    if (id === 'setContext') return undefined;
    if (!bridge.state.attached) return undefined;
    return bridge.ask('command', {id, args}, {noWait: true});
  },
  getCommands: async () => []
};

const env = {
  get appName() { return bridge.state.env.appName || 'Arkon'; },
  get appRoot() { return bridge.state.env.appRoot || ''; },
  get language() { return bridge.state.env.language || 'es'; },
  get remoteName() { return bridge.state.env.remoteName; },
  get uriScheme() { return bridge.state.env.uriScheme || 'vscode'; },
  get machineId() { return bridge.state.env.machineId || ''; },
  get sessionId() { return 'motor'; },
  shell: process.env.SHELL || '',
  clipboard: {writeText: async t => { bridge.tell('clipboard', {text: String(t)}); }, readText: async () => (await bridge.ask('clipboardRead', {}, {noWait: true})) || ''},
  openExternal: async u => { bridge.tell('openExternal', {uri: String(u)}); return true; },
  asExternalUri: async u => u
};

const authentication = {
  getSession: async (providerId, scopes, opts = {}) => {
    const key = providerId + ':' + (scopes || []).join(',');
    if (bridge.sessions && bridge.sessions[key]) return bridge.sessions[key];
    if (!bridge.state.attached && opts.silent) return undefined;
    const s = await bridge.ask('authSession', {providerId, scopes, opts: {silent: !!opts.silent, createIfNone: !!opts.createIfNone}}, {noWait: !!opts.silent});
    if (s && s.accessToken) { bridge.sessions = bridge.sessions || {}; bridge.sessions[key] = s; }
    return s || undefined;
  },
  onDidChangeSessions: noopDisposable
};

const languages = {
  getDiagnostics: diagnostics,
  registerCodeLensProvider: noopDisposable, registerCodeActionsProvider: noopDisposable, registerInlineCompletionItemProvider: noopDisposable,
  registerHoverProvider: noopDisposable, registerCompletionItemProvider: noopDisposable,
  onDidChangeDiagnostics: noopDisposable
};

module.exports = {
  _bridge: bridge, _terminalClosed: terminalClosed, _isMotor: true,
  Uri, Position, Range, Selection, EventEmitter, Disposable, ThemeColor, ThemeIcon, CodeLens, CodeAction, InlineCompletionItem, CancellationTokenSource, FileSystemError,
  RelativePattern: class { constructor(b, p) { this.base = b; this.pattern = p; } },
  workspace, window: windowApi, commands, env, authentication, languages,
  extensions: {getExtension: () => undefined, all: []},
  ConfigurationTarget: {Global: 1, Workspace: 2, WorkspaceFolder: 3},
  ViewColumn: {Active: -1, Beside: -2, One: 1, Two: 2, Three: 3},
  StatusBarAlignment: {Left: 1, Right: 2},
  DiagnosticSeverity: {Error: 0, Warning: 1, Information: 2, Hint: 3},
  CodeActionKind: {QuickFix: 'quickfix', Refactor: 'refactor'},
  OverviewRulerLane: {Left: 1, Center: 2, Right: 4, Full: 7},
  ProgressLocation: {SourceControl: 1, Window: 10, Notification: 15},
  TextEditorRevealType: {Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3},
  InlineCompletionTriggerKind: {Invoke: 0, Automatic: 1},
  FileType: {Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64},
  QuickPickItemKind: {Separator: -1, Default: 0},
  UIKind: {Desktop: 1, Web: 2},
  version: '1.99.0-motor'
};
