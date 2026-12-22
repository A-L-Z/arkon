'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor, lang, i18n, t} = require('./shared');

const runcheckLib = require('../lib/runcheck');
const notifyLib = require('../lib/notify');
// Núcleo de Arkon: estado, almacenamiento, comunicación con el panel y cola de tareas.
// Las demás capacidades viven en src/features/ y se agregan a la clase al final del archivo.
class Arkon {
  constructor(context, opts = {}) {
    this.context = context;
    // passive: ventana conectada al motor (solo muestra marcas y atiende el Inicio); motor: el proceso que trabaja
    this.passive = !!opts.passive;
    this.motor = !!opts.motor;
    this.windowsId = opts.windowsId || '';
    this.view = null;
    this.process = null;
    this.state = 'idle';
    this.paused = false;
    this.pending = null;
    this.messages = [];
    this.project = '';
    this.contextText = '';
    this.runId = 0;
    this.startedAt = 0;
    this.progress = '';
    this.activeView = 'chat';
    this.skillsCache = null;
    this.gitInfo = {isRepo: false};
    this.fileMarks = new Map(); // ruta absoluta → {msgId, rel, add, del, ranges, deletions}
    this.servers = [];          // [{port, url}]
    this.serverTerminals = [];  // terminales que abrió Arkon
    this.serverTimer = null;
    this.route = null;          // última decisión de la ruta inteligente
    this.setup = null;          // resultado del asistente de configuración
    this.codexSession = null;   // {id, at, project}: para continuar la conversación con Codex
    this.attachments = [];      // adjuntos en el compositor: [{id, name, path, kind: 'image'|'doc', size, text, note}]
    this.procs = new Set();     // procesos activos (pueden ser varios cuando los agentes trabajan a la vez)
    this.queue = [];            // tareas en espera: [{id, text, attachments}]
    this.queuePaused = false;
    this.queueDone = 0;
    this.agentHealth = context.globalState.get('arkon.agentHealth', {});
    this.manualRoot = context.workspaceState.get('arkon.manualRoot', '');
    const lensEmitter = new vscode.EventEmitter();
    this.lensEmitter = lensEmitter;
    this.lens = {onDidChangeCodeLenses: lensEmitter.event, provideCodeLenses: doc => this.codeLenses(doc)};
    this.switchProject();
  }

  get busy() { return this.state === 'planning' || this.state === 'running'; }
  get flowMode() { return cfg().get('flowMode', 'team'); }
  get accessMode() { return cfg().get('accessMode', 'workspace'); }

  get root() {
    // Proyecto de GitHub en línea: Arkon trabaja sobre su copia temporal (si ya existe)
    const onl = this.onlineRoot ? this.onlineRoot() : undefined;
    if (onl !== undefined) return onl;
    if (this.manualRoot && fs.existsSync(this.manualRoot)) return this.manualRoot;
    const folders = vscode.workspace.workspaceFolders || [];
    const active = vscode.window.activeTextEditor?.document?.uri;
    const match = active ? vscode.workspace.getWorkspaceFolder(active) : undefined;
    const folder = match || folders.find(f => f.uri.scheme === 'file');
    if (folder && folder.uri.scheme === 'file') return folder.uri.fsPath;
    if (active?.scheme === 'file') return path.dirname(active.fsPath);
    return null;
  }

  // ---------- almacenamiento ----------
  get store() { return path.join(this.context.globalStorageUri.fsPath, 'projects'); }
  get key() { return crypto.createHash('sha256').update(this.project).digest('hex').slice(0, 24); }
  // Conversaciones: la principal usa el archivo de siempre; las demás, uno propio.
  get file() { const c = this.convId || 'main'; return path.join(this.store, this.key + (c === 'main' ? '' : '.c-' + c) + '.json'); }
  get convIndexFile() { return path.join(this.store, this.key + '.convs.json'); }
  convIndex() {
    let ix = null;
    try { ix = JSON.parse(fs.readFileSync(this.convIndexFile, 'utf8')); } catch {}
    if (!ix || !Array.isArray(ix.list)) ix = {current: 'main', list: []};
    if (!ix.list.some(c => c.id === 'main')) ix.list.unshift({id: 'main', title: '', updatedAt: 0, count: 0});
    return ix;
  }
  saveConvIndex(ix) { try { fs.mkdirSync(this.store, {recursive: true}); fs.writeFileSync(this.convIndexFile, JSON.stringify(ix), {mode: 0o600}); } catch {} }
  get attachDir() { return path.join(this.context.globalStorageUri.fsPath, 'attachments'); }
  get memoryFile() { return path.join(this.store, this.key + '.memory.md'); }
  get checkpoints() { return new Checkpoints(this.store, this.key, this.project); }
  persist() {
    if (!this.project || this.passive) return;
    try {
      fs.mkdirSync(this.store, {recursive: true});
      fs.writeFileSync(this.file, JSON.stringify({project: this.project, messages: this.messages.slice(-150), pending: this.pending, contextText: this.contextText, running: this.busy && this.currentTask ? {text: this.currentTask, at: this.startedAt || Date.now()} : null}, null, 1), {mode: 0o600});
      // Índice de conversaciones: título (primer mensaje), fecha y número de mensajes
      const ix = this.convIndex();
      const id = this.convId || 'main';
      let e = ix.list.find(c => c.id === id);
      if (!e) { e = {id, title: ''}; ix.list.push(e); }
      const first = this.messages.find(m => m.role === 'user');
      if (!e.custom) e.title = first ? String(first.text).replace(/\s+/g, ' ').slice(0, 60) : '';
      e.updatedAt = this.messages.length ? Date.now() : (e.updatedAt || 0); e.count = this.messages.length;
      ix.current = id;
      this.saveConvIndex(ix);
    } catch (e) { console.error('Arkon: no se pudo guardar historial', e); }
  }

  syncProject() {
    if (this.onlineCopyDir && !this.busy) this.onlineSyncSoon();
    const next = this.root || '';
    if (next && next !== this.project && !this.onlineCopyDir && this.rememberProject) this.rememberProject(next);
    if (next === this.project || this.busy) { this.push(); return; }
    this.switchProject();
  }
  switchProject() {
    const next = this.root || '';
    if (next === this.project) { this.push(); return; }
    this.stop();
    this.project = next;
    this.messages = []; this.pending = null; this.contextText = ''; this.skillsCache = null;
    if (this.project) {
      this.convId = this.convIndex().current || 'main';
      this.loadConversation();
      if (!this.contextText) this.refreshContext(false);
      this.refreshGit();
    }
    this.paused = false;
    if (!this.passive) { try { this.fixStaleParallel(); } catch {} }
    this.state = this.pending ? 'awaiting' : 'idle';
    this.refreshMarks();
    this.push();
    if (!this.passive) { try { this.runPendingStart(); } catch {} try { this.autoStart(); } catch {} }
  }
  /** Carga la conversación actual del proyecto (mensajes, plan pendiente y contexto). */
  loadConversation() {
    this.messages = []; this.pending = null;
    {
      try {
        const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (saved.project === this.project) {
          this.messages = Array.isArray(saved.messages) ? saved.messages.slice(-150) : [];
          this.pending = saved.pending && saved.pending.id && saved.pending.plan ? saved.pending : null;
          this.contextText = saved.contextText || '';
          // El editor se cerró (o se recargó) a mitad de una tarea: se ofrece reintentarla.
          if (saved.running && saved.running.text && !this.pending) {
            this.messages.push({id: crypto.randomBytes(6).toString('hex'), role: 'system', kind: 'interrupted', retry: String(saved.running.text).slice(0, 20000), at: Date.now(),
              text: 'La tarea anterior se interrumpió porque el editor se cerró. Los cambios que alcanzó a hacer siguen en tus archivos (puedes revisarlos o deshacerlos).'});
          }
        }
      } catch {}
      if (!this.contextText && this.convId !== 'main') { try { this.contextText = JSON.parse(fs.readFileSync(path.join(this.store, this.key + '.json'), 'utf8')).contextText || ''; } catch {} }
    }
  }
  refreshContext(notify) {
    const root = this.project || this.root;
    if (!root) { if (notify) vscode.window.showWarningMessage('Arkon: selecciona una carpeta local primero.'); return; }
    this.contextText = ctx.projectSummary(root);
    this.persist(); this.push();
    if (notify) vscode.window.showInformationMessage('Arkon: contexto local actualizado.');
  }
  async refreshGit() {
    if (!this.project) return;
    this.gitInfo = await gitLib.info(this.project);
    this.push();
    if (this.syncRefresh) this.syncRefresh(false).catch(() => {});
  }

  // ---------- consumo ----------
  usageToday() {
    const u = this.context.globalState.get('arkon.usage', {});
    const today = new Date().toISOString().slice(0, 10);
    return u.date === today ? u : {date: today, tokens: 0, cost: 0, plans: 0};
  }
  addUsage(tokens, cost) {
    const u = this.usageToday();
    u.tokens += tokens || 0; u.cost += cost || 0; u.plans += 1;
    this.context.globalState.update('arkon.usage', u);
    this.logUsage('Claude', {tokens, cost});
  }
  /** Avisa al teléfono cuando termina algo largo y no estás mirando el editor. */
  watchForNotify() {
    if (this.busy) { if (!this.busySince) this.busySince = this.startedAt || Date.now(); return; }
    if (!this.busySince) return;
    const secs = (Date.now() - this.busySince) / 1000;
    this.busySince = 0;
    const last = [...this.messages].reverse().find(m => !['user', 'system'].includes(m.role)) || {};
    const outcome = this.state === 'awaiting' ? 'plan' : (last.role === 'error' || (last.role === 'verify' && !last.ok)) ? 'error' : 'done';
    this.lastOutcome = {outcome, task: this.currentTask, at: Date.now()};
    this.notifyPhone(outcome, this.currentTask, secs).catch(() => {});
  }
  async notifyPhone(outcome, task, secs) {
    const c = cfg();
    if (!c.get('notifyPhone', false)) return;
    const topic = this.context.globalState.get('arkon.notifyTopic');
    if (!topic || secs < c.get('notifyMinSeconds', 60)) return;
    if (vscode.window.state && vscode.window.state.focused && outcome !== 'test') return; // lo estás viendo
    const proj = this.project ? path.basename(this.project) : 'Arkon';
    const titles = {done: 'Tarea terminada', plan: 'Plan listo para aprobar', error: 'La tarea necesita tu ayuda', parallel: 'Tarea en paralelo lista', test: 'Prueba de avisos'};
    const msg = (c.get('notifyDetail', false) && task ? '«' + String(task).slice(0, 120) + '» · ' : '') + proj + (secs >= 60 ? ' · ' + Math.round(secs / 60) + ' min' : '');
    await notifyLib.send({server: c.get('notifyServer', 'https://ntfy.sh'), topic, title: t('Arkon: ' + titles[outcome]), message: t(msg), tags: [outcome === 'error' ? 'warning' : outcome === 'plan' ? 'memo' : 'white_check_mark']});
  }
  async notifySetup(action) {
    const G = vscode.ConfigurationTarget.Global;
    if (action === 'on') {
      if (!this.context.globalState.get('arkon.notifyTopic')) await this.context.globalState.update('arkon.notifyTopic', notifyLib.newTopic());
      await cfg().update('notifyPhone', true, G);
    } else if (action === 'off') await cfg().update('notifyPhone', false, G);
    else if (action === 'newTopic') await this.context.globalState.update('arkon.notifyTopic', notifyLib.newTopic());
    else if (action === 'copy') { await vscode.env.clipboard.writeText(this.context.globalState.get('arkon.notifyTopic') || ''); vscode.window.setStatusBarMessage(t('Arkon: tema copiado'), 2500); }
    else if (action === 'test') {
      try { await this.notifyPhone('test', '', 9999); vscode.window.showInformationMessage(t('Arkon: aviso de prueba enviado. Si no llega, revisa que estés suscrito al tema en la app ntfy.')); }
      catch (e) { vscode.window.showWarningMessage(t('Arkon: no se pudo enviar el aviso: ') + String(e.message || e).slice(0, 160)); }
    } else if (action === 'detail') await cfg().update('notifyDetail', !cfg().get('notifyDetail', false), G);
    this.push();
  }

  /** Registro diario por IA (últimos 30 días): ejecuciones, tokens, tiempo y costo estimado. */
  logUsage(agent, {tokens = 0, cost = 0, ms = 0} = {}) {
    const log = this.context.globalState.get('arkon.usageLog', {});
    const day = new Date().toISOString().slice(0, 10);
    const d = log[day] = log[day] || {};
    const a = d[agent] = d[agent] || {runs: 0, tokens: 0, cost: 0, ms: 0};
    a.runs++; a.tokens += tokens || 0; a.cost += cost || 0; a.ms += ms || 0;
    for (const k of Object.keys(log).sort().slice(0, -30)) delete log[k];
    this.context.globalState.update('arkon.usageLog', log);
  }
  /** Resumen para el panel: hoy y los últimos 7 días, por IA. */
  usageSummary() {
    const log = this.context.globalState.get('arkon.usageLog', {});
    const days = Object.keys(log).sort().slice(-7);
    const today = new Date().toISOString().slice(0, 10);
    const agents = {};
    for (const day of days) for (const [name, v] of Object.entries(log[day])) {
      const a = agents[name] = agents[name] || {name, today: {runs: 0, tokens: 0, cost: 0, ms: 0}, week: {runs: 0, tokens: 0, cost: 0, ms: 0}, daily: {}};
      for (const k of ['runs', 'tokens', 'cost', 'ms']) { a.week[k] += v[k] || 0; if (day === today) a.today[k] += v[k] || 0; }
      a.daily[day] = v.runs || 0;
    }
    const labels = [];
    for (let i = 6; i >= 0; i--) labels.push(new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
    return {days: labels, agents: Object.values(agents).sort((x, y) => y.week.runs - x.week.runs)};
  }

  // ---------- skills ----------
  skills(force) {
    if (!this.skillsCache || force) {
      const disabled = new Set(this.context.globalState.get('arkon.skillsDisabled', []));
      // Las skills que vienen dentro de un proyecto no se usan hasta que tú las actives (podrían traer instrucciones ajenas)
      const projOk = new Set(this.context.globalState.get('arkon.skillsProjectEnabled', []));
      this.skillsCache = skillsLib.discover(this.project, this.plugins()).map(s => ({...s, enabled: s.source === 'Proyecto' ? projOk.has(s.id) : !disabled.has(s.id), fromProject: s.source === 'Proyecto'}));
    }
    return this.skillsCache;
  }
  enabledSkills() { return this.skills().filter(s => s.enabled); }

  // ---------- webview ----------
  resolveWebviewView(view) {
    this.view = view;
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    try { fs.mkdirSync(this.attachDir, {recursive: true}); this.cleanAttachments(); } catch {}
    view.webview.options = {enableScripts: true, localResourceRoots: [media, vscode.Uri.file(this.attachDir)]};
    view.webview.html = this.html(view.webview, media);
    const subs = [
      view.onDidChangeVisibility(() => { if (view.visible) this.syncProject(); }),
      view.webview.onDidReceiveMessage(m => { void this.handle(m); })
    ];
    view.onDidDispose(() => { if (this.view === view) this.view = null; subs.forEach(d => d.dispose()); });
    this.onViewOpened();
  }
  openSetup() { this.activeView = 'skills'; return this.runSetup(true); }
  /** El panel del chat se abrió: bienvenida la primera vez; después, revisar qué IAs hay instaladas. */
  onViewOpened() {
    if (!this.context.globalState.get('arkon.setupShown')) setTimeout(() => this.context.globalState.get('arkon.welcomeDone') ? this.runSetup(false) : this.welcomeStart(), 600);
    else setTimeout(() => this.detectAgents().catch(() => {}), 800);
  }
  post(msg) {
    if (!this.view) return;
    try { Promise.resolve(this.view.webview.postMessage(msg)).catch(() => {}); } catch { this.view = null; }
  }
  push() {
    if (this.passive) { if (this.windowTick) this.windowTick(); return; } // el estado del chat lo manda el motor
    this.watchForNotify();
    if (this.windowTick) this.windowTick();
    const usage = this.usageToday();
    // Diccionario de la interfaz: se envía una vez y cuando cambia el idioma
    const L = lang();
    if (this.sentLang !== L || this.viewGen !== this.sentGen) { this.sentLang = L; this.sentGen = this.viewGen; this.post({type: 'i18n', lang: L, dict: L === 'en' ? i18n.dict() : null}); }
    this.post({
      type: 'snapshot', version: VERSION, nativeVoice: this.nativeVoice, projectInWindow: this.projectInWindow, inArkonEditor: isArkonEditor(),
      project: this.online ? this.online.repo : this.project ? path.basename(this.project) : '', projectPath: this.project,
      github: this.githubSnapshot(),
      messages: this.withImageUris(this.messages), pending: this.pending, state: this.state, paused: this.paused, task: this.busy || this.state === 'awaiting' ? String(this.currentTask || '').slice(0, 300) : '', motor: !!this.motor,
      contextSize: this.contextText.length, startedAt: this.startedAt, progress: this.progress, live: this.busy && this.live ? this.live.recent(10) : [], canSteer: this.state === 'running' && !!this.codexProc,
      flowMode: this.flowMode, accessMode: this.accessMode, view: this.activeView,
      claudeModel: cfg().get('claudeModel', 'sonnet'), claudeReadFiles: cfg().get('claudeReadFiles', false),
      usage: {tokens: usage.tokens, cost: usage.cost, plans: usage.plans, label: compactNumber(usage.tokens)},
      skills: this.activeView === 'skills' || this.skillsCache ? this.skills().map(s => ({id: s.id, name: s.name, description: s.description, source: s.source, enabled: s.enabled, removable: s.removable})) : [],
      memorySize: (ctx.readMemory(this.memoryFile) || '').length,
      git: this.gitInfo,
      sync: this.syncInfo ? {state: this.syncInfo.state, text: this.syncInfo.text, ahead: this.syncInfo.ahead, behind: this.syncInfo.behind, dirty: this.syncInfo.dirty, github: this.syncInfo.github, remote: !!this.syncInfo.remote, auto: !!this.syncInfo.auto, hidden: !!this.syncInfo.hidden, working: this.syncWorking || ''} : null,
      servers: this.servers, serversRunning: this.serverTerminals.length > 0, lan: serversLib.lanAddress(),
      verify: cfg().get('verifyCommand', 'auto'), verifyRetries: cfg().get('verifyRetries', 2),
      route: this.route,
      setup: this.setup,
      budget: cfg().get('dailyTokenBudget', 0),
      branchPerTask: cfg().get('branchPerTask', false),
      canResume: !!this.resumable(),
      attachments: this.attachments.map(a => ({id: a.id, name: a.name, kind: a.kind || 'image', size: docsLib.human(a.size || 0), reading: !!a.reading, note: a.note || '', uri: a.kind === 'doc' ? '' : this.imageUri(a.path)})),
      agents: agentsLib.list(cfg()).map(a => ({id: a.id, name: a.name, main: !!a.main, installed: a.main || (this.agentStatus || {})[a.id] === true})),
      agentRows: this.agentRows(), orchestrate: cfg().get('splitTasks', true),
      queue: this.queue.map(q => ({id: q.id, text: q.text.slice(0, 140), files: q.attachments.length})), queuePaused: this.queuePaused,
      conv: this.project ? (() => { const ix = this.convIndex(); const e = ix.list.find(c => c.id === (this.convId || 'main')) || {}; return {id: this.convId || 'main', title: e.title || '', count: ix.list.filter(c => c.count || c.id === (this.convId || 'main')).length}; })() : null,
      notify: this.activeView === 'skills' ? {on: cfg().get('notifyPhone', false), topic: this.context.globalState.get('arkon.notifyTopic') || '', detail: cfg().get('notifyDetail', false), min: cfg().get('notifyMinSeconds', 60)} : null,
      toggles: {projectMap: cfg().get('projectMap', true), learnMode: cfg().get('learnMode', false)},
      lang: lang(), langSetting: cfg().get('language', 'auto'), privateMode: this.privateMode, usageLog: this.activeView === 'skills' ? this.usageSummary() : null, brainLabel: this.brain === 'claude' ? '' : (this.brain + ' · ' + this.brainModel(this.brain)),
      ...(this.activeView === 'skills' ? {...this.connectSnapshot(), models: {...this.modelsSnapshot(), machine: this.localSnapshot()}} : {commands: this.customCommands().map(c => ({name: c.name, description: c.description, source: c.source}))}),
      helpersAllowed: this.helpersAllowed, smallAgent: cfg().get('smallTaskAgent', 'auto'), smallResolved: this.agentFor('smallTaskAgent'), planAgent: cfg().get('planExecutor', 'codex'), questionAgent: cfg().get('questionAgent', 'codex')
    });
  }
  /** Ventana conectada al motor: copia lo que el motor muestra, para las marcas en el código y el Inicio. */
  mirror(s) {
    this.messages = Array.isArray(s.messages) ? s.messages : this.messages;
    this.state = s.state || 'idle'; this.pending = s.pending || null; this.progress = s.progress || ''; this.currentTask = s.task || '';
    const sig = this.messages.filter(m => m.role === 'changes').map(m => m.id + ':' + m.status + ':' + (m.reverted || []).length + ':' + (m.accepted || []).length + ':' + JSON.stringify(m.acceptedHunks || {}).length).join('|');
    if (sig !== this._mirrorSig) { this._mirrorSig = sig; this.refreshMarks(); }
    if (this.windowTick) this.windowTick();
  }
  imageUri(p) {
    try { return this.view ? this.view.webview.asWebviewUri(vscode.Uri.file(p)).toString() : ''; } catch { return ''; }
  }
  withImageUris(list) {
    return list.map(m => {
      if (m.role === 'vista') return this.vistaUris(m);
      if (m.role !== 'user' || (!(m.images && m.images.length) && !(m.files && m.files.length))) return m;
      return {...m, images: (m.images || []).map(i => ({name: i.name, uri: this.imageUri(i.path)})), files: (m.files || []).map(f => ({name: f.name, size: f.size, note: f.note}))};
    });
  }
  cleanAttachments() {
    const limit = Date.now() - 14 * 86400000;
    for (const f of fs.readdirSync(this.attachDir)) {
      const full = path.join(this.attachDir, f);
      try { if (fs.statSync(full).mtimeMs < limit) fs.rmSync(full, {force: true}); } catch {}
    }
  }
  async saveAttachment(name, mime, data) {
    if (this.attachments.length >= 6) { vscode.window.showWarningMessage('Arkon: máximo 6 archivos por mensaje.'); return; }
    const k = docsLib.kindOf(name, mime);
    if (k.kind === 'blocked') { vscode.window.showWarningMessage('Arkon: por seguridad no se adjuntan archivos de claves ni .env.'); return; }
    if (k.kind === 'unknown') { vscode.window.showWarningMessage('Arkon: formato no compatible. Adjunta imágenes, PDF, Word, Excel, código o texto.'); return; }
    const buf = Buffer.from(String(data || ''), 'base64');
    const max = k.kind === 'image' ? 8 : 20;
    if (!buf.length || buf.length > max * 1024 * 1024) { vscode.window.showWarningMessage('Arkon: el archivo está vacío o pesa más de ' + max + ' MB.'); return; }
    fs.mkdirSync(this.attachDir, {recursive: true});
    const id = crypto.randomBytes(6).toString('hex');
    const safe = String(name || ('archivo' + k.ext)).replace(/[^\w.\- ()áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 80);
    const file = path.join(this.attachDir, id + '-' + (path.extname(safe) ? safe : safe + k.ext));
    fs.writeFileSync(file, buf);
    const att = {id, name: safe, path: file, kind: k.kind, size: buf.length};
    if (k.kind === 'doc') {
      this.attachments.push({...att, reading: true}); this.push();
      const ex = await docsLib.extract(file);
      const a = this.attachments.find(x => x.id === id);
      if (a) { a.text = ex.text; a.note = ex.note; delete a.reading; }
    } else this.attachments.push(att);
    this.push();
  }
  add(role, text, extra = {}) {
    const m = {id: crypto.randomUUID(), role, text: String(text).slice(0, 30000), at: new Date().toISOString(), ...extra};
    this.messages.push(m);
    this.persist(); this.push();
    return m;
  }
  notice(s) { return this.add('system', s); }
  /** Error con explicación en español y acciones para resolverlo. */
  fail(prefix, err, extra = {}) {
    const raw = String(err && err.message ? err.message : err || '');
    const ex = errorsLib.explain(raw);
    if (!ex) return this.add('system', prefix + ': ' + raw.slice(0, 1500), {kind: 'error', ...extra});
    return this.add('system', ex.title, {kind: 'error', explain: ex, raw: raw.slice(-3000), prefix, ...extra});
  }
  msg(id) { return this.messages.find(m => m.id === id); }
  save() { this.persist(); this.push(); }

  async handle(m) {
    if (!m || typeof m.type !== 'string') return;
    try {
      switch (m.type) {
        case 'ready': this.sentLang = null; this.syncProject(); break;
        case 'task': {
          const text = String(m.text || '').trim();
          if (!text) break;
          // Las tareas en paralelo no esperan turno: se lanzan aunque haya otra en curso
          const par = /^\/(paralelo|paralela|parallel|bg)(?:\s+([\s\S]*))?$/i.exec(text);
          if (par) { this.syncProject(); this.add('user', text); await this.runParallel(par[2] || ''); break; }
          if (this.state !== 'idle' || this.draining || (this.queue.length && !this.queuePaused)) { this.enqueue(text); break; }
          await this.task(text);
          break;
        }
        case 'steer': await this.steer(m.text); break;
        case 'specApprove': await this.specApprove(String(m.spec || '')); break;
        case 'specRevise': await this.specRevise(String(m.spec || ''), m.text); break;
        case 'specRun': if (!this.busy) await this.specRun(String(m.spec || '')); break;
        case 'specOpen': await this.specOpen(String(m.spec || ''), String(m.which || '')); break;
        case 'specCancel': this.specCancel(String(m.spec || '')); this.save(); break;
        case 'acpAdd': await this.acpAdd(); break;
        case 'prOpen': await this.prOpen(Number(m.number)); break;
        case 'prAi': await this.prAiReview(String(m.msgId || '')); break;
        case 'prToggle': this.prDraftToggle(String(m.msgId || ''), String(m.id || '')); break;
        case 'prPublish': await this.prPublish(String(m.msgId || ''), String(m.event || 'comment')); break;
        case 'prReply': await this.prReply(String(m.msgId || ''), Number(m.id)); break;
        case 'prFix': await this.prFixComment(String(m.msgId || ''), String(m.id || '')); break;
        case 'prLocal': await this.reviewPR('local', true); break;
        case 'autoSetup': await this.autoSetup(); break;
        case 'openUrl': { const u = String(m.url || ''); if (/^https:\/\/(github\.com|[\w.-]+\.github\.com)\//.test(u)) await vscode.env.openExternal(vscode.Uri.parse(u)); break; }
        case 'reportIssue': await this.reportIssue(m.msgId ? String(m.msgId) : ''); break;
        case 'queueEdit': {
          // Sale de la cola y vuelve al cuadro de texto (con sus adjuntos) para editarla
          const i = this.queue.findIndex(q => q.id === m.id);
          if (i < 0) break;
          const [it] = this.queue.splice(i, 1);
          for (const a of it.attachments || []) if (this.attachments.length < 6) this.attachments.push(a);
          this.post({type: 'setInput', text: it.text});
          this.push();
          break;
        }
        case 'queueRemove': this.queue = this.queue.filter(q => q.id !== m.id); this.push(); break;
        case 'queueClear': this.queue = []; this.queuePaused = false; this.push(); break;
        case 'queueResume': this.queuePaused = false; this.push(); break;
        case 'queueRunNow': { const i = this.queue.findIndex(q => q.id === m.id); if (i > 0) { const [it] = this.queue.splice(i, 1); this.queue.unshift(it); } this.push(); break; }
        case 'dictate': await this.dictate(); break;
        case 'voiceAudio': await this.voiceAudio(m); break;
        case 'voiceError': await this.voiceError(m); break;
        case 'pickFiles': await this.pickFiles(); break;
        case 'approve': await this.approve(String(m.id || '')); break;
        case 'reject': this.reject(String(m.id || '')); break;
        case 'revise': await this.revise(String(m.text || '').trim()); break;
        case 'stop': this.stop(true); break;
        case 'pause': if (this.state === 'awaiting') { this.paused = !this.paused; this.push(); } break;
        case 'refresh': this.refreshContext(true); break;
        case 'clear': await this.clearHistory(); break;
        case 'selectProject': await this.selectProject(); break;
        case 'diagnose': await this.diagnose(); break;
        case 'testConnection': await this.testConnection(); break;
        case 'view': if (m.view === 'github') { await this.githubOpen(); break; } this.activeView = m.view === 'skills' ? 'skills' : 'chat'; if (this.activeView === 'skills') { this.skills(true); this.refreshGit(); this.detectAgents(); this.modelsRefresh().catch(() => {}); } this.push(); break;
        case 'setFlow': if (['team', 'smart', 'auto', 'approve', 'direct'].includes(m.value)) await cfg().update('flowMode', m.value, vscode.ConfigurationTarget.Global); this.push(); break;
        case 'setAccess': await this.setAccess(m.value); break;
        case 'setReadFiles': await cfg().update('claudeReadFiles', !!m.value, vscode.ConfigurationTarget.Global); this.push(); break;
        case 'setModel': await cfg().update('claudeModel', String(m.value || ''), vscode.ConfigurationTarget.Global); this.push(); break;
        case 'openDiff': await this.openDiff(m.msgId, m.path); break;
        case 'openFile': await this.openFile(m.path); break;
        case 'skillFromGit': await this.skillFromGit(String(m.url || '')); break;
        case 'setShareSkills': await this.setShareSkills(!!m.value); break;
        case 'connectorAdd': await this.connectorAdd(String(m.id || '')); break;
        case 'connectorRemove': await this.connectorRemove(String(m.name || '')); break;
        case 'connectorShare': await this.connectorShare(String(m.name || '')); break;
        case 'instructionsUnify': await this.instructionsUnify(); break;
        case 'connectRefresh': this.connectRefresh(); break;
        case 'setBrain': await this.setBrain(String(m.value || 'claude')); break;
        case 'setBrainModel': await this.setBrainModel(m.value); break;
        case 'setLocalModel': await this.setLocalModel(String(m.value || '')); break;
        case 'setPrivate': await this.setPrivate(!!m.value); break;
        case 'saveKey': await this.saveKey(String(m.provider || '')); break;
        case 'deleteKey': await this.deleteKey(String(m.provider || '')); break;
        case 'modelPull': await this.modelPull(String(m.name || '')); break;
        case 'localSetup': await this.localSetup(); break;
        case 'localSetupStop': this.localSetupStop(); break;
        case 'githubSignIn': await this.githubSignIn(String(m.method || '')); break;
        case 'githubSignOut': await this.githubSignOut(); break;
        case 'githubRefresh': await this.githubRefresh(true); break;
        case 'githubOpenOnline': await this.githubOpenOnline(String(m.full || ''), m.branch ? String(m.branch) : ''); break;
        case 'githubNewRepo': await this.githubNewRepo(); break;
        case 'githubClone': await this.githubClone(String(m.full || '')); break;
        case 'githubPush': await this.githubPush(); break;
        case 'githubDiscard': await this.githubDiscard(); break;
        case 'githubBranch': await this.githubBranch(); break;
        case 'githubOpenWeb': this.githubOpenWeb(String(m.full || '')); break;
        case 'securityFix': await this.securityFix(String(m.msgId || '')); break;
        case 'securityAudit': await this.securityAudit(String(m.mode || '')); break;
        case 'securityAi': await this.securityAiAudit(String(m.msgId || '')); break;
        case 'securityReport': await this.securityReport(String(m.msgId || '')); break;
        case 'securityInstall': this.securityInstall(String(m.tool || '')); break;
        case 'attackTests': await this.attackTests(); break;
        case 'designFix': await this.designFix(String(m.msgId || '')); break;
        case 'designSetup': await this.designSetup(); break;
        case 'setLocalLight': await this.setLocalLight(!!m.value); break;
        case 'openHome': await this.goHome(); break;
        case 'localBench': await this.localBench(); break;
        case 'setLocalVision': await cfg().update('localVisionModel', String(m.value || ''), vscode.ConfigurationTarget.Global); this.push(); break;
        case 'setLocalUse': await this.setLocalUse(String(m.value || '')); break;
        case 'setLocalAgent': await this.setLocalAgentMode(String(m.value || '')); break;
        case 'modelPullCancel': this.modelPullCancel(); break;
        case 'modelsRefresh': await this.modelsRefresh(); break;
        case 'installOllama': await this.installOllama(); break;
        case 'setLanguage': if (['auto', 'es', 'en'].includes(m.value)) { await cfg().update('language', m.value, vscode.ConfigurationTarget.Global); this.push(); } break;
        case 'checkUpdates': vscode.commands.executeCommand('arkon.checkUpdates'); break;
        case 'donate': vscode.commands.executeCommand('arkon.donate'); break;
        case 'terminalFix': await this.terminalFix(String(m.msgId || '')); break;
        case 'terminalRerun': { const c = runcheckLib.detectCommand(this.project || '', cfg().get('runCheckCommand', '')); if (c) await this.eyesTerminal(c); break; }
        case 'notify': await this.notifySetup(String(m.action || '')); break;
        case 'welcome': await this.welcomeAction(String(m.step || ''), m.value); break;
        case 'convPick': await this.convPick(); break;
        case 'convNew': await this.convNew(); break;
        case 'setToggle': if (['projectMap', 'learnMode'].includes(m.key)) { await cfg().update(m.key, !!m.value, vscode.ConfigurationTarget.Global); this.push(); } break;
        case 'publishOpen': { const pm = this.msg(String(m.msgId || '')); if (pm && pm.role === 'publicado' && /^https:\/\//.test(pm.url || '')) vscode.env.openExternal(vscode.Uri.parse(pm.url)); break; }
        case 'publishLogin': this.publishLogin(String(m.msgId || '')); break;
        case 'explainChanges': await this.explainChanges(String(m.msgId || '')); break;
        case 'openMap': await this.openMap(); break;
        case 'openAt': await this.openAt(String(m.path || ''), m.line); break;
        case 'parallelStop': await this.parallelStop(String(m.msgId || '')); break;
        case 'parallelDiff': await this.parallelDiff(String(m.msgId || '')); break;
        case 'parallelApply': await this.parallelApply(String(m.msgId || '')); break;
        case 'parallelDiscard': await this.parallelDiscard(String(m.msgId || '')); break;
        case 'retryInterrupted': { const msg = this.msg(String(m.msgId || '')); if (msg && msg.retry && this.state === 'idle') { const t = msg.retry; msg.retry = ''; this.save(); await this.task(t); } break; }
        case 'eyesOpen': await this.eyesOpen(m.path); break;
        case 'eyesFix': await this.eyesFix(String(m.msgId || '')); break;
        case 'eyesLook': await this.eyesLook(''); break;
        case 'acceptFile': this.acceptFile(m.msgId, m.path); break;
        case 'revertFile': await this.revertFile(m.msgId, m.path); break;
        case 'acceptAll': this.acceptAll(m.msgId); break;
        case 'revertAll': await this.revertAll(m.msgId); break;
        case 'gitOpen': await this.gitForm(); break;
        case 'sync': await this.syncDo(String(m.what || 'check')); break;
        case 'gitSubmit': await this.gitSubmit(m); break;
        case 'gitCancel': { const g = this.msg(m.msgId); if (g) { g.status = 'cancelled'; this.save(); } break; }
        case 'skillToggle': this.skillToggle(m.id); break;
        case 'skillOpen': await this.skillOpen(m.id); break;
        case 'skillImport': await this.skillImport(); break;
        case 'skillCreate': await this.skillCreate(); break;
        case 'skillDelete': await this.skillDelete(m.id); break;
        case 'skillsRefresh': this.skills(true); this.push(); break;
        case 'openMemory': await this.openMemory(); break;
        case 'action': await this.doAction(String(m.id || ''), m); break;
        case 'attachImage': case 'attachFile': await this.saveAttachment(m.name, m.mime, m.data); break;
        case 'testAgent': await this.testAgent(String(m.id || '')); break;
        case 'loginAgent': this.loginAgent(String(m.id || '')); break;
        case 'setSplitTasks': await cfg().update('splitTasks', !!m.value, vscode.ConfigurationTarget.Global); this.push(); break;
        case 'removeAttachment': this.attachments = this.attachments.filter(a => a.id !== m.id); this.push(); break;
        case 'setUnprotectedHelpers': await this.setUnprotectedHelpers(!!m.value); break;
        case 'setSmallAgent': await cfg().update('smallTaskAgent', String(m.value || 'auto'), vscode.ConfigurationTarget.Global); this.push(); break;
        case 'setPlanAgent': await cfg().update('planExecutor', String(m.value || 'codex'), vscode.ConfigurationTarget.Global); this.push(); break;
        case 'detectAgents': await this.detectAgents(); break;
        case 'setQuestionAgent': await cfg().update('questionAgent', m.value === 'claude' ? 'claude' : 'codex', vscode.ConfigurationTarget.Global); this.push(); break;
        case 'setIdentity': await this.saveIdentity(String(m.name || '').trim(), String(m.email || '').trim(), m.msgId); break;
        case 'runSetup': await this.runSetup(true); break;
        case 'setBudget': await cfg().update('dailyTokenBudget', Number(m.value) || 0, vscode.ConfigurationTarget.Global); this.push(); break;
        case 'setBranchPerTask': await cfg().update('branchPerTask', !!m.value, vscode.ConfigurationTarget.Global); this.push(); break;
        case 'createPR': await this.createPR(m.msgId); break;
        case 'mentionQuery': this.post({type: 'mentionResults', seq: m.seq, items: await mentionsLib.suggest(m.q, this.project)}); break;
        case 'runServers': await this.runServers(); break;
        case 'stopServers': this.stopServers(); break;
        case 'serverOpen': await this.openUrl(String(m.url || ''), m.where); break;
        case 'copy': await vscode.env.clipboard.writeText(String(m.text || '')); vscode.window.setStatusBarMessage('Arkon: copiado', 1500); break;
        case 'setVerify': await cfg().update('verifyCommand', m.value ? 'auto' : 'off', vscode.ConfigurationTarget.Global); this.push(); break;
        case 'openSettings': await vscode.commands.executeCommand('workbench.action.openSettings', 'duoAI'); break;
        case 'openAgentSettings': await vscode.commands.executeCommand('workbench.action.openSettings', 'duoAI.customAgents'); break;
      }
    } catch (e) {
      if (!this.busy) this.state = this.pending ? 'awaiting' : 'idle';
      this.fail('Error', e);
      this.push();
    }
    if (m.type !== 'ready' && this.queue.length && !this.queuePaused && this.state === 'idle') await this.drainQueue();
  }

  /** /test: ejecuta la verificación del proyecto ahora mismo. */
  async verifyNow() {
    const checks = verifyLib.detect(this.project, cfg().get('verifyCommand', 'auto') === 'off' ? 'auto' : cfg().get('verifyCommand', 'auto'));
    if (!checks.length) { this.notice('No encontré pruebas ni compilación que ejecutar (test, typecheck, build o lint en package.json).'); return; }
    const token = ++this.runId;
    this.state = 'running'; this.startedAt = Date.now(); this.progress = 'Verificando: ' + checks.map(c => c.label).join(' · '); this.push();
    const v = await verifyLib.run(checks, {cancelled: () => token !== this.runId, onSpawn: ch => { this.process = ch; this.procs.add(ch); ch.on('exit', () => this.procs.delete(ch)); }});
    this.procs.clear(); this.process = null;
    if (token !== this.runId) return;
    this.state = 'idle'; this.progress = '';
    const failed = v.results.filter(r => !r.ok);
    this.add('verify', v.ok ? 'Verificación correcta' : 'La verificación falló', {ok: v.ok, attempts: 1,
      results: v.results.map(r => ({label: r.label, ok: r.ok, skipped: !!r.skipped, output: r.ok ? '' : r.output.slice(-1800)})),
      failureText: failed.map(r => '$ ' + r.label + '\n' + r.output.slice(-2500)).join('\n\n'),
      actions: v.ok ? [] : [{id: 'fixVerify', label: 'Pedir que lo arreglen'}]});
  }

  // ---------- cola de tareas ----------
  enqueue(text) {
    const item = {id: crypto.randomBytes(5).toString('hex'), text, attachments: this.attachments.splice(0)};
    this.queue.push(item);
    vscode.window.setStatusBarMessage('Arkon: tarea en cola (' + this.queue.length + ')', 2500);
    this.push();
  }
  async drainQueue() {
    if (this.draining) return;
    this.draining = true;
    try {
      while (!this.queuePaused && this.state === 'idle' && this.queue.length) {
        const it = this.queue.shift();
        this.attachments = it.attachments;
        this.push();
        await this.task(it.text);
        this.queueDone++;
      }
    } finally { this.draining = false; }
    if (!this.queue.length && this.queueDone > 0 && this.state === 'idle') {
      const n = this.queueDone; this.queueDone = 0;
      if (!vscode.window.state.focused) vscode.window.showInformationMessage('Arkon terminó ' + n + (n === 1 ? ' tarea de la cola.' : ' tareas de la cola.'));
    }
    this.push();
  }

  /** Grok y los agentes personalizados no tienen modo protegido: se activan solo con permiso explícito. */
  async setUnprotectedHelpers(on) {
    if (on) {
      const ok = await vscode.window.showWarningMessage('Grok y los agentes personalizados se ejecutan sin modo protegido: pueden correr cualquier comando, usar internet y leer archivos fuera del proyecto. Úsalos solo con proyectos de confianza.', {modal: true}, 'Permitir ayudantes');
      if (ok !== 'Permitir ayudantes') { this.push(); return; }
    }
    await cfg().update('allowUnprotectedHelpers', !!on, vscode.ConfigurationTarget.Global);
    this.push();
  }

  async setAccess(value) {
    if (!['full', 'network', 'workspace'].includes(value)) return;
    if (value === 'full' && !this.context.globalState.get('arkon.fullAccessAck')) {
      const ok = await vscode.window.showWarningMessage(
        'Con acceso total, Codex puede instalar programas, usar internet y modificar archivos fuera del proyecto sin pedir permiso. Si abres un proyecto que no es tuyo, instrucciones escondidas en sus archivos podrían hacer que lea tus sesiones de Claude o Codex y las envíe por internet. Úsalo solo con proyectos de confianza. Arkon guarda un punto de control para deshacer los cambios dentro del proyecto.',
        {modal: true}, 'Activar acceso total');
      if (ok !== 'Activar acceso total') { this.push(); return; }
      await this.context.globalState.update('arkon.fullAccessAck', true);
    }
    await cfg().update('accessMode', value, vscode.ConfigurationTarget.Global);
    this.push();
  }

}

const FEATURES = ['agents', 'flow', 'codex', 'servers', 'process', 'review', 'composer', 'git', 'project', 'html', 'eyes', 'connect', 'models', 'parallel', 'search', 'map', 'ship', 'local', 'shield', 'github', 'home', 'report', 'spec', 'automations', 'prs', 'acpui', 'sync'];
for (const name of FEATURES) {
  const Feature = require('./features/' + name);
  for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(Feature.prototype))) {
    if (key === 'constructor') continue;
    if (Object.prototype.hasOwnProperty.call(Arkon.prototype, key)) throw new Error('Método duplicado: ' + key);
    Object.defineProperty(Arkon.prototype, key, d);
  }
}

module.exports = {Arkon};
