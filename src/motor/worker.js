'use strict';
// Motor de Arkon para UN proyecto: proceso aparte que ejecuta las tareas del chat.
// Lo inicia la ventana del proyecto; sigue trabajando si cierras el proyecto o el editor,
// y se apaga solo cuando no tiene nada pendiente y ninguna ventana lo está usando.
//
// Uso interno: <electron|node> worker.js <proyecto> <almacenamiento> <extensión> <arranque.json>
const Module = require('module');
const path = require('path');
const fs = require('fs');
const net = require('net');
const crypto = require('crypto');

// Arkon se carga con el "vscode" del motor (sin ventana)
const SHIM = path.join(__dirname, 'shim.js');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  if (request === 'vscode') return SHIM;
  return origResolve.call(this, request, ...rest);
};
// Los programas que lance Arkon (Claude, Codex, el editor…) no deben heredar el modo "solo Node" de Electron
delete process.env.ELECTRON_RUN_AS_NODE;

const P = require('./protocol');
const vscode = require(SHIM);
const bridge = vscode._bridge;

const [project, storage, extDir, bootFile] = process.argv.slice(2);
if (!project || !storage || !extDir) { console.error('motor: faltan argumentos'); process.exit(2); }
const hash = P.projectHash(project);
const IDLE_MS = Number(process.env.ARKON_MOTOR_IDLE_MS || 20000);
const log = (...a) => { try { console.log(new Date().toISOString(), ...a); } catch {} };

// ---------- arranque: configuración y estado que manda la ventana ----------
let boot = {};
if (bootFile) { boot = P.readJson(bootFile) || {}; try { fs.rmSync(bootFile, {force: true}); } catch {} }
bridge.state.project = project;
bridge.state.config = boot.config || {};
bridge.state.env = boot.env || {};
const globalValues = boot.globalState || {};
const wsFile = path.join(P.motorDir(storage), hash + '.estado.json');
const wsValues = Object.assign({}, boot.workspaceState || {}, P.readJson(wsFile) || {});
const secretCache = Object.assign({}, boot.secrets || {});

// ---------- una sola ventana conectada a la vez ----------
let client = null;          // {send, socket}
const waiting = new Map();  // id → {op, args, resolve}  preguntas que esperan respuesta de la ventana
const replay = [];          // avisos y acciones de pantalla que llegaron sin ventana
let seq = 0;
let lastActivity = Date.now();

function attached() { return !!client; }
function sendUi(id, op, args) { if (client) client.send({t: 'ui', id, op, args}); }

bridge.ask = (op, args, opts = {}) => new Promise(resolve => {
  if (!client && opts.noWait) { resolve(undefined); return; }
  const id = ++seq;
  waiting.set(id, {op, args, resolve});
  if (client) sendUi(id, op, args);
  else tickStatus();
});
bridge.tell = (op, args) => {
  if (client) { sendUi(0, op, args); return; }
  if (['message', 'terminal', 'showDocument', 'openExternal', 'configUpdate', 'globalState', 'secretStore', 'statusMessage'].includes(op)) {
    replay.push({op, args});
    if (replay.length > 80) replay.splice(0, replay.length - 80);
  }
};
bridge.onConfig = () => { try { arkon.push(); } catch {} };

function memento(values, onUpdate) {
  return {
    get: (k, d) => k in values ? values[k] : d,
    keys: () => Object.keys(values),
    update: async (k, v) => { if (v === undefined) delete values[k]; else values[k] = v; onUpdate(k, v); },
    setKeysForSync() {}
  };
}
const context = {
  subscriptions: [],
  extensionPath: extDir,
  extensionUri: vscode.Uri.file(extDir),
  globalStorageUri: vscode.Uri.file(storage),
  globalStoragePath: storage,
  storageUri: vscode.Uri.file(path.join(P.motorDir(storage), hash)),
  logUri: vscode.Uri.file(P.motorDir(storage)),
  extensionMode: 1,
  globalState: memento(globalValues, (k, v) => bridge.tell('globalState', {key: k, value: v})),
  workspaceState: memento(wsValues, () => { try { P.writePrivate(wsFile, JSON.stringify(wsValues)); } catch {} }),
  secrets: {
    get: async k => {
      if (k in secretCache) return secretCache[k];
      const v = await bridge.ask('secretGet', {key: k}, {noWait: true});
      if (typeof v === 'string') secretCache[k] = v;
      return v || undefined;
    },
    store: async (k, v) => { secretCache[k] = v; bridge.tell('secretStore', {key: k, value: v}); },
    delete: async k => { delete secretCache[k]; bridge.tell('secretStore', {key: k, value: undefined}); },
    onDidChange: () => ({dispose() {}})
  }
};

// ---------- Arkon ----------
const {Arkon} = require('../arkon');
// registryExtra se define antes de crear Arkon: el primer aviso al Inicio ya lleva "motor"
Arkon.prototype.registryExtra = function () { return registryExtra(); };
const arkon = new Arkon(context, {motor: true, windowsId: 'motor-' + hash});
function registryExtra () {
  const q = [...waiting.values()].find(w => ['message', 'quickPick', 'quickPickEx', 'inputBox', 'openDialog', 'saveDialog', 'authSession'].includes(w.op));
  return {engine: true, attached: attached(), needs: q ? String((q.args && (q.args.msg || (q.args.opts && (q.args.opts.placeHolder || q.args.opts.prompt)) || q.args.placeholder)) || 'Arkon necesita tu respuesta').slice(0, 160) : ''};
}
// Las imágenes del chat se convierten a direcciones del panel en la ventana
arkon.imageUri = p => p ? 'arkon-local:' + p : '';

// Panel virtual: lo que Arkon "dibuja" va a la ventana conectada
const viewListeners = [];
const view = {
  visible: false,
  webview: {
    options: {}, html: '', cspSource: 'vscode-webview:',
    asWebviewUri: u => ({toString: () => 'arkon-local:' + (u.fsPath || u.path)}),
    postMessage: m => { if (client) client.send({t: 'post', m}); return Promise.resolve(!!client); },
    onDidReceiveMessage: f => { viewListeners.push(f); return {dispose() {}}; }
  },
  onDidChangeVisibility: () => ({dispose() {}}),
  onDidDispose: () => ({dispose() {}}),
  show() {}
};
arkon.view = view;

// ---------- estado para el Inicio y avisos ----------
/** Procesos que de verdad siguen corriendo (los que ya terminaron se quitan de la lista). */
function liveProcs() {
  for (const ch of arkon.procs) if (ch.exitCode !== null || ch.signalCode !== null || ch.killed) arkon.procs.delete(ch);
  return arkon.procs.size;
}
function busyNow() {
  return arkon.busy || arkon.draining || (arkon.queue.length > 0 && !arkon.queuePaused) || (arkon.parallelRunning || 0) > 0 || liveProcs() > 0 || waiting.size > 0;
}
function tickStatus() { try { arkon.windowTick(); } catch {} }
const doneFile = path.join(P.motorDir(storage), hash + '.terminado.json');
let wasBusy = false;
function watchOutcome() {
  const b = busyNow();
  if (b) { wasBusy = true; lastActivity = Date.now(); return; }
  if (!wasBusy) return;
  wasBusy = false;
  // Terminó algo: queda anotado para el Inicio aunque el motor se apague después
  const o = arkon.lastOutcome || {outcome: 'done', task: arkon.currentTask || '', at: Date.now()};
  try { P.writePrivate(doneFile, JSON.stringify({project, name: path.basename(project), outcome: o.outcome, task: String(o.task || '').slice(0, 160), at: o.at || Date.now(), seen: attached() && bridge.state.focused})); } catch {}
}

// ---------- servidor local ----------
const sock = P.socketPath(hash);
const token = crypto.randomBytes(32).toString('hex');
const info = P.infoFile(storage, hash);

function handleClient(socket) {
  let authed = false;
  const send = P.frame(socket, msg => {
    if (!authed) {
      if (msg.t !== 'hello' || !P.sameToken(msg.token, token)) { socket.destroy(); return; }
      authed = true;
      onHello(socket, send, msg);
      return;
    }
    if (!client || client.socket !== socket) return; // conexión reemplazada
    onMessage(msg).catch(e => log('error', e && e.stack || e));
  }, e => log('mensaje inválido', e.message));
  socket.on('error', () => {});
  socket.on('close', () => { if (client && client.socket === socket) detach(); });
  setTimeout(() => { if (!authed) socket.destroy(); }, 5000).unref();
}

function onHello(socket, send, msg) {
  if (client) { try { client.send({t: 'kicked'}); client.socket.end(); } catch {} }
  client = {socket, send};
  lastActivity = Date.now();
  Object.assign(bridge.state, {attached: true, focused: !!msg.focused});
  if (msg.config) bridge.state.config = msg.config;
  if (msg.env) bridge.state.env = msg.env;
  if (msg.globalState) Object.assign(globalValues, msg.globalState);
  if (msg.secrets) Object.assign(secretCache, msg.secrets);
  if (msg.diagnostics) bridge.state.diagnostics = msg.diagnostics;
  view.visible = true;
  send({t: 'welcome', version: require('../../package.json').version, pid: process.pid, project});
  // Lo que pasó mientras no había ventana
  for (const r of replay.splice(0)) sendUi(0, r.op, r.args);
  for (const [id, w] of waiting) sendUi(id, w.op, w.args);
  try { const d = P.readJson(doneFile); if (d && !d.seen) { d.seen = true; P.writePrivate(doneFile, JSON.stringify(d)); } } catch {}
  tickStatus();
  log('ventana conectada');
}

function detach() {
  client = null;
  view.visible = false;
  Object.assign(bridge.state, {attached: false, focused: false, editor: null});
  vscode._terminalClosed(); // las terminales eran de esa ventana
  bridge.sessions = null;
  lastActivity = Date.now();
  tickStatus();
  log('ventana desconectada');
}

async function onMessage(msg) {
  lastActivity = Date.now();
  switch (msg.t) {
    case 'msg': {
      const m = P.revive(msg.m, o => vscode.Uri.from(o));
      if (m && m.$editor !== undefined) { bridge.state.editor = m.$editor; delete m.$editor; }
      for (const f of viewListeners) f(m);
      if (!viewListeners.length) await arkon.handle(m);
      break;
    }
    case 'uiret': {
      const w = waiting.get(msg.id);
      if (w) { waiting.delete(msg.id); w.resolve(P.revive(msg.value, o => vscode.Uri.from(o))); tickStatus(); }
      break;
    }
    case 'call': {
      let value, error;
      try {
        const fn = arkon[msg.name];
        if (typeof fn !== 'function' || msg.name.startsWith('_') || ['constructor'].includes(msg.name)) throw new Error('No existe: ' + msg.name);
        value = await fn.apply(arkon, P.revive(msg.args || [], o => vscode.Uri.from(o)));
      } catch (e) { error = String(e && e.message || e); }
      let safe;
      try { safe = value === undefined ? undefined : JSON.parse(JSON.stringify(value, P.replacer)); } catch { safe = undefined; }
      if (msg.id && client) client.send({t: 'ret', id: msg.id, value: safe, error});
      break;
    }
    case 'state': {
      if ('focused' in msg) bridge.state.focused = !!msg.focused;
      if (msg.diagnostics) bridge.state.diagnostics = msg.diagnostics;
      if (msg.config) { bridge.state.config = msg.config; try { arkon.push(); } catch {} }
      if ('editor' in msg) bridge.state.editor = msg.editor;
      break;
    }
    case 'event': {
      if (msg.name === 'terminalClosed') vscode._terminalClosed(msg.id);
      break;
    }
    case 'status': {
      if (client) client.send({t: 'status', id: msg.id, busy: busyNow(), state: arkon.state, task: arkon.currentTask || ''});
      break;
    }
  }
}

function shutdown(reason) {
  log('apagando:', reason);
  try { arkon.persist(); } catch {}
  try { arkon.windows.remove(); } catch {}
  try { const cur = P.readJson(info); if (cur && cur.pid === process.pid) fs.rmSync(info, {force: true}); } catch {}
  try { if (process.platform !== 'win32') fs.rmSync(sock, {force: true}); } catch {}
  setTimeout(() => process.exit(0), 50);
}

function listen() {
  P.prepareSocketDir(sock);
  const server = net.createServer(handleClient);
  server.on('error', e => {
    if (e.code === 'EADDRINUSE') {
      // ¿Hay otro motor vivo para este proyecto? Entonces este sobra.
      const probe = net.connect(sock);
      probe.on('connect', () => { probe.destroy(); log('ya hay un motor para este proyecto'); process.exit(0); });
      probe.on('error', () => { try { fs.rmSync(sock, {force: true}); } catch {} server.listen(sock); });
      return;
    }
    log('error del servidor', e.message); process.exit(1);
  });
  server.listen(sock, () => {
    try { if (process.platform !== 'win32') fs.chmodSync(sock, 0o600); } catch {}
    P.writePrivate(info, JSON.stringify({pid: process.pid, socket: sock, token, project, started: Date.now(), version: require('../../package.json').version}));
    log('motor listo para', project);
  });
}

process.on('uncaughtException', e => log('error no controlado', e && e.stack || e));
process.on('unhandledRejection', e => log('promesa rechazada', e && e.stack || e));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

listen();
// Cada pocos segundos: estado para el Inicio y, si ya no hay nada que hacer ni ventana, apagarse.
setInterval(() => {
  watchOutcome();
  tickStatus();
  if (!attached() && !busyNow() && Date.now() - lastActivity > IDLE_MS) shutdown('sin trabajo y sin ventana');
}, Math.min(3000, Math.max(200, IDLE_MS / 4)));
