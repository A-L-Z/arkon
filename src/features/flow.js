'use strict';
const {vscode, lang, COMMAND_HELP_EN, i18n, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Flujo principal: interpretar la petición, responder preguntas, planear con Claude y aprobar.
const autoreview = require('../../lib/autoreview');
/** "sigue", "continúa"… no abren una especificación nueva. */
const resumeLike = text => /^(sigue|continua|continúa|otra vez|de nuevo)\b/i.test(String(text).trim());

class FlowFeature {
  // ---------- flujo principal ----------
  localIntent(text) {
    const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (t.length < 160 && (/\bgithub\b/.test(t) || /^(sube|subelo|subir|subelos|envia|envialo|manda|mandalo|publica|haz (un )?commit|commit|push|has commit)\b/.test(t))) return 'git';
    if (t.length < 80 && /^(deshaz|deshacer|revierte|revertir|anula|regresa)\b/.test(t)) return 'undo';
    if (t.length < 80 && /^(deten|detener|para|apaga|cierra)\b.*\b(servidor|servidores|proyecto|localhost|dev)\b/.test(t)) return 'stopServers';
    if (t.length < 90 && /^(corre|correr|ejecuta|ejecutar|inicia|iniciar|arranca|arrancar|levanta|levantar|abre|abrir|run|start)\b.*\b(proyecto|servidor|servidores|app|aplicacion|localhost|dev|frontend|backend)\b/.test(t)) return 'run';
    return '';
  }

  async task(text) {
    if (!text) return;
    this.syncProject();
    if (!this.project && this.online && !text.startsWith('/')) { await this.ensureOnlineCopy(); this.syncProject(); }
    if (!this.project) { this.notice('No se detectó una carpeta local. Selecciona el proyecto en la parte superior del panel.'); return; }
    if (this.state !== 'idle') { this.notice('Hay una tarea en curso o un plan pendiente. Termínala antes de enviar otra.'); return; }
    if (!this.contextText) this.refreshContext(false);
    if (this.attachments.some(a => a.reading)) { vscode.window.showInformationMessage('Arkon: espera a que terminen de leerse los documentos adjuntos.'); return; }
    this.currentTask = text;
    const attached = this.attachments.splice(0);
    const images = attached.filter(a => (a.kind || 'image') === 'image');
    const docs = attached.filter(a => a.kind === 'doc');
    const extraMsg = {};
    if (images.length) extraMsg.images = images.map(i => ({name: i.name, path: i.path}));
    if (docs.length) extraMsg.files = docs.map(d => ({name: d.name, path: d.path, size: docsLib.human(d.size), note: d.text ? '' : d.note}));
    this.add('user', text, extraMsg);
    // Comandos rápidos: /fix /test /explica /commit /run /deshacer /nuevo /ayuda
    const sc = /^\/([a-záéíóúñ]+)\b\s*([\s\S]*)$/i.exec(text.trim());
    if (sc) {
      const name = sc[1].toLowerCase(), arg = sc[2].trim();
      if (['fix', 'arregla'].includes(name)) text = 'Arregla los errores del panel de Problemas' + (arg ? ': ' + arg : '') + ' @errores';
      else if (['test', 'verifica'].includes(name)) { await this.verifyNow(); return; }
      else if (['explica', 'explain', 'explicame'].includes(name)) text = '/ask Explica ' + (arg || 'cómo funciona este proyecto');
      else if (['commit', 'subir'].includes(name)) { await this.gitForm(); return; }
      else if (['run', 'correr', 'ejecutar'].includes(name)) { await this.runServers(); return; }
      else if (['ver', 'mira', 'vista', 'captura', 'see'].includes(name)) { if (/^(ventana|window|app)$/i.test(arg)) await this.eyesWindow(); else await this.eyesLook(arg); return; }
      else if (['mapa', 'map'].includes(name)) { await this.openMap(); return; }
      else if (['seguridad', 'security', 'escudo', 'audit'].includes(name)) { this.messages.pop(); await this.securityAudit(arg); return; }
      else if (['diseño', 'diseno', 'design'].includes(name)) { this.messages.pop(); await this.designSetup(); return; }
      else if (['github', 'repos', 'repositorios', 'proyectos'].includes(name)) { if (/^(commit|subir|push)/i.test(arg)) await this.gitForm(); else { this.messages.pop(); await this.githubOpen(); } return; }
      else if (['publicar', 'publica', 'deploy', 'publish'].includes(name)) { await this.publish(arg); return; }
      else if (['pruebas', 'prueba', 'escribe-pruebas'].includes(name)) { this.messages.pop(); await this.writeTests(arg); return; }
      else if (['linea', 'línea', 'timeline', 'historia'].includes(name)) { await this.timeline(); return; }
      else if (['nuevo-proyecto', 'new-project', 'plantilla'].includes(name)) { await this.newProject(); return; }
      else if (['buscar', 'busca', 'search', 'encuentra'].includes(name)) { await this.searchProject(arg); return; }
      else if (['paralelo', 'paralela', 'parallel', 'bg'].includes(name)) { await this.runParallel(arg); return; }
      else if (['spec', 'especificacion', 'especificación', 'requisitos'].includes(name)) { await this.specStart(arg); return; }
      else if (['pr', 'revisa-pr', 'review'].includes(name)) { await this.reviewPR(arg, true); return; }
      else if (['skill', 'skills'].includes(name)) { if (arg) await this.skillFromGit(arg); else this.showView('skills'); return; }
      else if (['conector', 'conectores', 'mcp'].includes(name)) { await this.connectorAdd(''); return; }
      else if (['deshacer', 'undo'].includes(name)) text = 'deshaz';
      else if (['nuevo', 'clear', 'limpiar'].includes(name)) { this.messages.pop(); await this.clearHistory(); return; }
      else if (['ayuda', 'help', 'comandos'].includes(name)) { this.add('system', lang() === 'en' ? COMMAND_HELP_EN : COMMAND_HELP); return; }
      else {
        const cc = this.expandCustomCommand(name, arg);
        if (cc) {
          if (!(await this.approveProjectCommand(cc))) { this.add('system', 'Comando /' + cc.name + ' cancelado.', {kind: 'route'}); return; }
          this.add('system', 'Comando /' + cc.name + ' (' + cc.source + ')', {kind: 'route'}); text = cc.text;
        }
      }
    }
    const gitSkill = /^(instala|instalar|agrega|agregar|añade|añadir|install)\b.{0,30}\bskills?\b.*?(https:\/\/\S+)/i.exec(text.trim());
    if (gitSkill && text.length < 300) { await this.skillFromGit(gitSkill[2]); return; }
    const intent = attached.length ? '' : this.localIntent(text);
    if (intent === 'git') { await this.gitForm(); return; }
    if (intent === 'run') { await this.runServers(); return; }
    if (intent === 'stopServers') { this.stopServers(); return; }
    if (intent === 'undo') {
      const last = [...this.messages].reverse().find(m => m.role === 'changes' && (m.status === 'pending' || m.status === 'accepted'));
      if (!last) { this.notice('No hay cambios recientes de Codex que deshacer.'); return; }
      await this.revertAll(last.id); return;
    }
    // Menciones con @: contexto exacto elegido por el usuario
    const mentions = mentionsLib.parse(text, this.project);
    const mctx = mentions.length ? mentionsLib.resolve(mentions, this.project, cfg().get('maxContextChars', 6500) * 2) : {text: '', labels: []};
    // Documentos adjuntos: su texto (extraído en local) entra como contexto indicado por el usuario
    const docsText = docsLib.contextBlock(docs, Math.round(cfg().get('maxContextChars', 6500) * 1.5));
    const needRead = docs.filter(d => !d.text).map(d => ({name: d.name, path: d.path}));
    const job = {task: text, mentionsText: [mctx.text, docsText].filter(Boolean).join('\n\n'), mentionLabels: mctx.labels, images, docs: docs.map(d => ({name: d.name, path: d.path})), readFiles: [...images, ...needRead]};
    const smallAgent = this.flowMode !== 'team' && images.length ? 'codex' : this.agentFor('smallTaskAgent');
    // Preguntas: se responden en el chat, sin crear ni modificar archivos
    if (this.isQuestion(text)) { await this.answer(job); return; }
    // IA local pequeña: sin plan aparte; el agente de Arkon divide la tarea en pasos cortos y la hace
    // También sin modo privado: sin internet, o tareas sencillas si así lo elegiste
    const localWhy = this.useLocalAgent() ? '' : await this.localRouteReason(text, mentions, images);
    if (this.useLocalAgent() || localWhy) {
      const label = (localWhy === 'sin internet' ? 'Sin internet → ' : localWhy === 'tarea sencilla' ? 'Tarea sencilla → ' : '') + 'IA local (' + cfg().get('localModel', '') + ') → Arkon divide la tarea en pasos y revisa cada cambio' + (mctx.labels.length ? ' · contexto: ' + mctx.labels.join(', ') : '');
      this.route = {size: 'small', label};
      this.add('system', label, {kind: 'route'});
      await this.runCodex({...job, plan: null, skills: [], agent: 'codex', local: true});
      return;
    }
    let flow = this.flowMode;
    let model = cfg().get('claudeModel', 'sonnet');
    // Especificación: requisitos → diseño → tareas antes de programar
    if (flow === 'spec' && !resumeLike(text)) { await this.specStart(text); return; }
    // Trabajo largo: como Equipo, pero sin pedirte aprobación salvo en lo delicado (revisión automática)
    const longMode = flow === 'long';
    if (longMode) flow = 'team';
    // Continuación de la tarea anterior: se retoma la sesión de Codex sin repetir contexto
    const resume = this.resumable();
    if (resume && this.isFollowUp(text) && flow !== 'approve' && !attached.length) {
      this.route = {size: 'small', label: 'Continuación → Codex retoma la sesión anterior'};
      this.add('system', this.route.label, {kind: 'route'});
      await this.runCodex({...job, plan: null, skills: [], resumeId: resume.id});
      return;
    }
    // Límite diario de Claude
    const budget = cfg().get('dailyTokenBudget', 0);
    const used = this.usageToday().tokens;
    if (budget > 0 && flow !== 'direct') {
      if (used >= budget) {
        this.add('system', 'Llegaste a tu límite diario de Claude (' + compactNumber(budget) + ' tokens). Esta tarea va directo a Codex.', {kind: 'route'});
        flow = 'direct';
      } else if (used >= budget * 0.8 && this.context.globalState.get('arkon.budgetWarned') !== this.usageToday().date) {
        this.context.globalState.update('arkon.budgetWarned', this.usageToday().date);
        this.add('system', 'Llevas ' + compactNumber(used) + ' de ' + compactNumber(budget) + ' tokens de Claude hoy (80 %).', {kind: 'route'});
      }
    }
    // Problema que se repite (ya se intentó antes o el usuario dice que sigue fallando): lo analiza Claude a fondo
    const repeated = this.isRepeatedProblem(text);
    if (flow === 'team') {
      // Equipo: Claude analiza siempre, Arkon reparte entre Codex y el ayudante, Codex integra
      const r = router.classify(text, mentions);
      const big = repeated || r.size === 'large';
      if (big) model = model || 'sonnet'; else model = 'haiku';
      const helperId = this.agentFor('smallTaskAgent');
      const helperName = helperId === 'codex' ? '' : ((agentsLib.find(cfg(), helperId) || {}).name || helperId);
      const label = 'Claude analiza' + (images.length ? ' (ve la imagen)' : '') + ' con ' + (big ? model.charAt(0).toUpperCase() + model.slice(1) : 'Haiku') +
        (repeated ? ' · problema que se repite' : '') + ' → reparte entre Codex' + (helperName ? ' y ' + helperName : '');
      this.route = {size: big ? 'large' : r.size, label};
      this.add('system', label + (mctx.labels.length ? ' · contexto: ' + mctx.labels.join(', ') : ''), {kind: 'route'});
      const note = this.helperNote();
      if (note) this.add('system', note, {kind: 'route'});
      flow = 'auto';
    }
    if (flow === 'smart') {
      const r = router.classify(text, mentions);
      if (repeated) { r.size = 'large'; }
      const mainModel = model || 'sonnet';
      const smallName = (agentsLib.find(cfg(), smallAgent) || {name: 'Codex'}).name;
      this.route = {size: r.size, label: r.size === 'small' ? 'Tarea pequeña → ' + smallName + ' directo' : r.size === 'medium' ? 'Tarea mediana → plan con Haiku' : 'Tarea grande → plan con ' + mainModel.charAt(0).toUpperCase() + mainModel.slice(1)};
      this.add('system', this.route.label + (repeated ? ' · problema que se repite' : '') + (mctx.labels.length ? ' · contexto: ' + mctx.labels.join(', ') : ''), {kind: 'route'});
      // Con imágenes, las tareas pequeñas y medianas van directo a Codex: las ve sin gastar tokens de Claude
      if (images.length && r.size === 'medium') {
        this.messages[this.messages.length - 1].text = 'Con imagen → Codex directo (la analiza sin gastar tokens de Claude)' + (mctx.labels.length ? ' · contexto: ' + mctx.labels.join(', ') : '');
        this.save();
        await this.runCodex({...job, plan: null, skills: [], agent: 'codex'}); return;
      }
      if (r.size === 'small') { await this.runCodex({...job, plan: null, skills: [], agent: smallAgent}); return; }
      if (r.size === 'medium') model = 'haiku';
      flow = 'auto';
    }
    if (flow === 'direct') { await this.runCodex({...job, plan: null, skills: []}); return; }
    const ok = await this.plan(text, text, {model, mentionsText: job.mentionsText, images: job.readFiles, docs: job.docs, codexImages: images, history: repeated ? this.recentAttempts() : ''});
    if (ok === 'unavailable') {
      this.add('system', 'Claude no está disponible ahora; Codex hace la tarea directamente.', {kind: 'route'});
      await this.runCodex({...job, plan: null, skills: [], agent: 'codex'});
      return;
    }
    if (ok === 'maxturns') {
      this.add('system', 'Claude no terminó de revisar los archivos adjuntos a tiempo. Codex trabaja directamente con ellos.', {kind: 'route'});
      await this.runCodex({...job, plan: null, skills: [], agent: 'codex'});
      return;
    }
    if (ok && flow === 'auto' && this.pending) {
      if (longMode) {
        const risks = autoreview.reviewPlan(this.pending.plan + '\n' + text);
        if (risks.length) {
          this.add('system', 'Revisión automática: este plan ' + risks.map(r => r.why).join('; ') + '. Revísalo y apruébalo si estás de acuerdo.', {kind: 'review', risks});
          if (this.queue.length) this.queuePaused = true;
          this.push();
          return;
        }
        this.pending.long = true;
      }
      await this.approve(this.pending.id, true);
    }
  }

  /** ¿El usuario vuelve sobre un problema que no se ha resuelto? */
  isRepeatedProblem(text) {
    const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const t = norm(text);
    if (/\b(sigue|siguen|todavia|aun|otra vez|de nuevo|ya van|varias veces|no he podido|no se ha|no se soluciono|no funciono|no quedo|sigue fallando|mismo error|el error persiste|vuelve a)\b/.test(t)) return true;
    const words = s => new Set((norm(s).match(/[a-z0-9_]{4,}/g) || []).filter(w => !['tenemos', 'quiero', 'error', 'favor', 'archivo', 'este', 'esta', 'para', 'como'].includes(w)));
    const now = words(text);
    if (now.size < 3) return false;
    const prev = this.messages.filter(m => m.role === 'user').slice(-8, -1);
    let similar = 0;
    for (const m of prev) {
      const w = words(m.text);
      const inter = [...now].filter(x => w.has(x)).length;
      if (inter / Math.min(now.size, Math.max(1, w.size)) >= 0.5) similar++;
    }
    return similar >= 1;
  }

  /** Resumen de los intentos anteriores (para que Claude no repita lo que ya falló). */
  recentAttempts() {
    const out = [];
    for (const m of this.messages.slice(-24)) {
      if (m.role === 'user') out.push('Usuario: ' + m.text.slice(0, 200));
      else if (m.role === 'result') out.push((m.agent || 'Codex') + ': ' + m.text.replace(/\s+/g, ' ').slice(0, 300));
      else if (m.role === 'verify' && !m.ok) out.push('Verificación falló: ' + (m.results || []).filter(r => !r.ok).map(r => r.label + ' → ' + String(r.output || '').slice(-200)).join(' | '));
      else if (m.role === 'system' && m.kind === 'error') out.push('Error: ' + (m.raw || m.text).slice(0, 200));
    }
    return out.slice(-12).join('\n');
  }

  /** Explica por qué el ayudante (p. ej. Grok) no va a participar, si es el caso. */
  helperNote() {
    const want = cfg().get('smallTaskAgent', 'auto');
    const grokInstalled = (this.agentStatus || {}).grok === true;
    const id = want === 'auto' ? (grokInstalled ? 'grok' : '') : want;
    if (!id || id === 'codex') return grokInstalled && want === 'codex' ? 'Grok está instalado pero no asignado: elígelo en Ajustes › Agentes › Tareas pequeñas para que ayude.' : '';
    const name = (agentsLib.find(cfg(), id) || {}).name || id;
    if (this.agentStatus && this.agentStatus[id] === false) return name + ' no está instalado; Codex hace todo.';
    const h = this.agentHealth[id];
    if (h && ['auth', 'limit', 'missing'].includes(h.state) && Date.now() - Date.parse(h.at) < 6 * 3600000) {
      return name + ' no participa: ' + ({auth: 'no tiene sesión iniciada', limit: 'se quedó sin cuota', missing: 'no se encontró'})[h.state] + '. Ve a Ajustes › Agentes, pulsa Iniciar sesión o Probar.';
    }
    if (!cfg().get('splitTasks', true)) return 'El trabajo en equipo está desactivado en Ajustes › Agentes; Codex hace todo.';
    return '';
  }

  /** ¿Es una pregunta (respuesta en el chat) o una petición de cambios? Se decide en local. */
  isQuestion(text) {
    const raw = String(text || '').trim();
    if (/^\/(ask|pregunta)\b/i.test(raw) || /^\?/.test(raw)) return true;
    const t = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/@\S+/g, ' ').replace(/^[¿\s]+/, '');
    const action = /\b(agrega|agregar|agregale|anade|anadir|crea|crear|creame|cambia|cambiar|cambialo|modifica|modificar|arregla|arreglar|arreglalo|corrige|corregir|corrigelo|implementa|implementar|haz|hazlo|hazme|haga|pon|ponle|quita|quitale|quitar|elimina|eliminar|borra|borrar|instala|instalar|actualiza|actualizar|refactoriza|mueve|mover|renombra|configura|configurar|despliega|desplegalo|sube|subelo|genera|generar|escribe|escribir|documenta|migra|optimiza|conecta|integra|reemplaza|reemplazar|aplica|ejecuta|corre|arranca|levanta|prueba|testea)\b/;
    if (action.test(t)) return false;
    if (/\?\s*$/.test(raw)) return true;
    return /^(que|como|cual|cuales|por que|porque|donde|cuando|cuanto|cuantos|cuantas|quien|explica|explicame|dime|describe|describeme|resume|resumeme|resumen|analiza|revisa|de que|para que|es posible|se puede|hay|tiene|existe|me puedes (decir|explicar)|puedes (decirme|explicarme)|necesito saber|quiero saber|quisiera saber)\b/.test(t);
  }

  /** Responde una pregunta en el chat. Codex en modo solo lectura (no puede crear ni cambiar archivos) o Claude con el contexto local. */
  async answer(job) {
    const token = ++this.runId;
    const who = this.brain !== 'claude' && cfg().get('questionAgent', 'codex') === 'claude' ? 'claude' : (this.privateMode ? 'claude' : cfg().get('questionAgent', 'codex'));
    const brainName = this.brain === 'claude' ? 'Claude' : this.brainModel(this.brain) || this.brain;
    this.add('system', 'Pregunta → ' + (who === 'claude' ? brainName : 'Codex') + ' responde en el chat (sin modificar archivos)', {kind: 'route'});
    this.state = 'running'; this.startedAt = Date.now(); this.progress = who === 'claude' ? 'Preparando contexto…' : 'Codex está leyendo el proyecto…'; this.push();
    let text = '', error = null, agentName = who === 'claude' ? brainName : 'Codex', extra = {};
    try {
      if (who === 'claude') {
        const {prompt} = this.buildPlanPrompt(job.task, job.task, job.mentionsText, job.readFiles || job.images);
        const q = prompt.replace(/^Formato de respuesta[\s\S]*?\n\n(?=PROYECTO:)/, '');
        const res = await this.callClaude(q, 'haiku', {images: job.readFiles || job.images, system: 'Eres el asistente de Arkon. Respondes preguntas sobre el proyecto del usuario de forma clara y breve, en español y en Markdown, usando solo el contexto dado. Si falta información, dilo y sugiere qué archivo revisar.'});
        if (token !== this.runId) return;
        text = res.text; this.addUsage(res.tokens, res.cost);
        if (res.tokens) extra.usage = {label: compactNumber(res.tokens) + ' tokens · haiku'};
        else if (res.provider) extra.usage = {label: res.provider};
      } else {
        const c = cfg();
        const lastFile = path.join(os.tmpdir(), 'arkon-' + crypto.randomBytes(6).toString('hex') + '.md');
        const memory = ctx.memoryForPrompt(this.memoryFile, 900);
        const prompt = redact([
          'Responde la PREGUNTA del usuario sobre el proyecto en ' + this.project + '.',
          'Puedes leer archivos y ejecutar comandos de solo lectura para investigar. NO crees ni modifiques ningún archivo.',
          'Responde directamente en tu mensaje final, en español y en Markdown: claro, ordenado y sin relleno. Si la respuesta incluye pasos (por ejemplo, desplegar), numéralos y usa los comandos reales del proyecto.',
          job.images && job.images.length ? 'IMÁGENES ADJUNTAS:\n' + job.images.map(i => '- ' + i.path).join('\n') : '',
          job.mentionsText ? 'CONTEXTO INDICADO POR EL USUARIO:\n' + job.mentionsText : '',
          memory ? 'MEMORIA DEL PROYECTO:\n' + memory : '',
          'PREGUNTA:\n' + job.task
        ].filter(Boolean).join('\n\n') + i18n.replyInstruction(lang())).text;
        const extraArgs = [];
        const local = this.codexLocalArgs();
        const model = c.get('codexModel', ''); if (model && !local.length) extraArgs.push('-m', model);
        const effort = c.get('codexReasoning', 'medium'); if (effort) extraArgs.push('-c', 'model_reasoning_effort="' + effort + '"');
        const imgs = (job.images || []).flatMap(i => ['-i', i.path]);
        const variants = [
          ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', ...local, ...extraArgs, ...imgs, '--output-last-message', lastFile, '-'],
          ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', ...local, ...imgs, '-']
        ];
        try {
          for (let i = 0; i < variants.length; i++) {
            const r = await this.spawnTracked(c.get('codexCommand', 'codex'), variants[i], c.get('codexTimeoutMinutes', 30) * 60000, prompt, undefined, true);
            if (token !== this.runId) return;
            const out = stripAnsi(r.stdout), err = stripAnsi(r.stderr);
            if (r.code !== 0 && isUnknownOption(err + out) && i < variants.length - 1) continue;
            let last = '';
            try { last = fs.readFileSync(lastFile, 'utf8').trim(); } catch {}
            text = last || out.trim();
            if (r.timedOut) error = new Error('Tiempo agotado.');
            else if (r.code !== 0) error = new Error('Código ' + r.code + ': ' + (err.slice(-2000) || out.slice(-800)));
            break;
          }
        } finally { try { fs.rmSync(lastFile, {force: true}); } catch {} }
      }
    } catch (e) { error = e; }
    if (token !== this.runId) return;
    this.state = 'idle'; this.progress = '';
    if (error) this.fail(agentName + ' no pudo responder', error);
    if (text) this.add('answer', text, {agent: agentName, ...extra});
    this.detectUrls(text);
    this.syncProject();
  }

  /** Agente elegido en Ajustes para un rol; si no está instalado, Codex. */
  /** Los ayudantes sin modo protegido solo trabajan con acceso total o si el usuario lo permitió. */
  get helpersAllowed() { return this.accessMode === 'full' || !!cfg().get('allowUnprotectedHelpers', false); }

  agentFor(setting) {
    if (this.privateMode || !this.helpersAllowed) return 'codex';
    let id = cfg().get(setting, setting === 'smallTaskAgent' ? 'auto' : 'codex');
    // Automático: Grok si está instalado (y no está marcado sin sesión o sin cuota); si no, Codex
    if (id === 'auto') id = (this.agentStatus || {}).grok === true ? 'grok' : 'codex';
    if (id === 'codex') return 'codex';
    const a = agentsLib.find(cfg(), id);
    if (!a) return 'codex';
    if (this.agentStatus && this.agentStatus[id] === false) return 'codex';
    const h = this.agentHealth[id];
    if (h && ['auth', 'limit', 'missing'].includes(h.state) && Date.now() - Date.parse(h.at) < 6 * 3600000) return 'codex';
    return id;
  }

  /** Reparto de subtareas activo: hay un agente ayudante disponible y el ajuste está encendido (o modo Equipo). */
  orchestrationActive() {
    return cfg().get('splitTasks', true) && this.agentFor('smallTaskAgent') !== 'codex';
  }

  async revise(text) {
    if (!text || this.state !== 'awaiting' || !this.pending) return;
    const old = this.pending;
    this.pending = null; this.paused = false; this.state = 'idle';
    this.add('user', 'Modificar plan: ' + text);
    const ok = await this.plan('Ajusta el PLAN ANTERIOR según estas indicaciones: ' + text + '\n\nPLAN ANTERIOR:\n' + old.plan.slice(0, 9000), old.task || text, {model: old.model, mentionsText: old.mentionsText});
    if (ok && (this.flowMode === 'auto' || this.flowMode === 'smart') && this.pending) await this.approve(this.pending.id, true);
  }

  buildPlanPrompt(request, originalTask, mentionsText, images, history) {
    const c = cfg();
    const budget = c.get('maxContextChars', 6500);
    const readFiles = c.get('claudeReadFiles', false);
    const memory = ctx.memoryForPrompt(this.memoryFile, 1200);
    const summary = this.contextText.slice(0, Math.floor(budget * 0.45));
    // Si el usuario mencionó contexto con @, no se busca más código: ya sabe dónde mirar.
    const snippets = readFiles || mentionsText ? {text: '', files: []} : this.indexSnippets(originalTask || request, Math.max(0, budget - summary.length - memory.length));
    const skills = this.enabledSkills();
    const parts = [];
    parts.push('Formato de respuesta (Markdown, en español, sin texto antes ni después):\n## Resumen\n1–2 frases.\n## Archivos\n- `ruta/relativa` — crear | modificar | eliminar: qué cambia\n## Pasos\n1. Acción concreta: archivo, función y qué escribir.\n## Comandos\n- Comandos a ejecutar (instalar dependencias, pruebas). "Ninguno" si no aplica.\n' +
      (skills.length ? '## Skills\n- Nombres exactos de las skills que Codex debe aplicar, o "Ninguna".\n' : '') +
      '## Riesgos\n- Breve.\n## Pruebas\n- Cómo verificar.');
    parts.push('PROYECTO:\n' + summary);
    if (memory) parts.push('MEMORIA DEL PROYECTO:\n' + memory);
    if (history) parts.push('INTENTOS ANTERIORES QUE NO RESOLVIERON EL PROBLEMA (identifica la causa real y no repitas lo mismo):\n' + history);
    if (mentionsText) parts.push('CONTEXTO INDICADO POR EL USUARIO:\n' + mentionsText);
    if (snippets.text) parts.push('CÓDIGO RELEVANTE (seleccionado localmente; no tienes acceso a más archivos):\n' + snippets.text);
    const mapText = this.mapForPrompt([...(snippets.files || []), ...((mentionsText || '').match(/[\w./-]+\.\w{1,5}/g) || [])], 2400);
    if (mapText) parts.push('MAPA DEL PROYECTO (estructura real calculada localmente; úsalo para saber qué archivos se conectan y qué se rompe si cambias algo):\n' + mapText);
    const quality = this.qualityContext({task: request});
    if (quality) parts.push(quality + '\nIncluye en el plan lo necesario para cumplir estas reglas.');
    if (skills.length) parts.push('SKILLS DISPONIBLES:\n' + skills.map(s => '- ' + s.name + ': ' + s.description.slice(0, 140)).join('\n'));
    if (images && images.length) parts.push('ARCHIVOS ADJUNTOS (ábrelos con la herramienta Read antes de planificar):\n' + images.map(i => '- ' + i.path).join('\n'));
    if (this.orchestrationActive()) parts.push('SUBTAREAS: al final del plan agrega un bloque ```json con {"subtareas":[{"id":"S1","tamano":"pequena|grande","archivos":["ruta/relativa"],"depende":[],"descripcion":"qué hacer exactamente"}]}. ' +
      'Divide en 2 a 6 subtareas (una sola si la tarea es simple). Marca "pequena" solo lo muy acotado que un modelo menos capaz pueda hacer sin más contexto: un componente simple, estilos, textos, una validación, una función aislada. ' +
      'Todo lo que toque lógica de negocio, base de datos, varias capas o requiera entender el proyecto es "grande". No repitas archivos entre subtareas salvo que una dependa de otra.');
    parts.push('SOLICITUD:\n' + request);
    const safe = redact(parts.join('\n\n'));
    return {prompt: safe.text, snippetFiles: snippets.files, secrets: safe.count};
  }

  async plan(request, originalTask, opts = {}) {
    const id = ++this.runId;
    this.state = 'planning'; this.startedAt = Date.now(); this.progress = 'Preparando contexto local…'; this.push();
    try {
      const {prompt, snippetFiles, secrets} = this.buildPlanPrompt(request, originalTask, opts.mentionsText, opts.images, opts.history);
      this.progress = (snippetFiles.length ? 'Contexto: ' + snippetFiles.join(', ') : 'Enviando a Claude…') + (secrets ? ' · ' + secrets + ' secreto(s) ocultos' : '');
      this.push();
      const res = await this.callClaude(prompt, opts.model, {images: opts.images});
      if (id !== this.runId) return false;
      const plan = res.text.trim();
      if (!plan) throw new Error('Claude respondió vacío. Comprueba que tengas sesión iniciada ejecutando "claude" en una terminal.');
      const split = this.parseSubtasks(plan);
      const planText = split.text;
      const skills = this.pickSkills(planText);
      const subtasks = split.subtasks.length ? this.assignSubtasks(split.subtasks, opts.codexImages && opts.codexImages.length) : null;
      this.pending = {id: crypto.randomUUID(), plan: planText.slice(0, 28000), task: originalTask || request, skills, model: opts.model, mentionsText: opts.mentionsText || '', images: opts.codexImages || [], readFiles: opts.images || [], docs: opts.docs || [], subtasks};
      this.state = 'awaiting';
      this.addUsage(res.tokens, res.cost);
      const label = [res.tokens ? compactNumber(res.tokens) + ' tokens' : '', opts.model ? opts.model : '', secrets ? secrets + ' secreto(s) ocultos' : ''].filter(Boolean).join(' · ');
      this.add('plan', this.pending.plan, {planId: this.pending.id, usage: {tokens: res.tokens, cost: res.cost, label}, subtasks: subtasks || undefined});
      return true;
    } catch (e) {
      if (id !== this.runId) return false;
      this.state = 'idle'; this.progress = '';
      if (/error_max_turns/.test(e.message) && opts.images && opts.images.length) return 'maxturns';
      // Claude sin sesión o sin cuota: se avisa una vez y Codex hace la tarea para no dejarte esperando
      const ex = errorsLib.explain(String(e.message || ''));
      if (ex && /sesión válida|límite de uso/.test(ex.title) && this.brain === 'claude') { this.fail('Claude no pudo generar el plan', e); return 'unavailable'; }
      this.fail('Claude no pudo generar el plan', e);
      return false;
    } finally { if (id === this.runId) this.push(); }
  }

  pickSkills(plan) {
    const m = /##\s*Skills\s*\n([\s\S]*?)(?:\n##\s|$)/i.exec(plan);
    if (!m) return [];
    const text = m[1].toLowerCase();
    return this.enabledSkills().filter(s => text.includes(s.name.toLowerCase())).map(s => ({name: s.name, file: s.file}));
  }

  /**
   * Llama a Claude Code en modo no interactivo con el mínimo de tokens:
   * prompt de sistema propio y corto, sin herramientas, sin MCP y un solo turno.
   * Si la versión instalada no reconoce alguna opción, se reintenta sin ella.
   */
  async callClaude(prompt, modelOverride, opts = {}) {
    prompt += i18n.replyInstruction(lang());
    if (this.brain !== 'claude') return this.brainCall(prompt, opts);
    const c = cfg();
    const model = modelOverride || c.get('claudeModel', 'sonnet');
    // Con imágenes, Claude necesita la herramienta Read para verlas (solo eso)
    const withImages = !!(opts.images && opts.images.length);
    const readFiles = c.get('claudeReadFiles', false) || withImages;
    const system = opts.system || ('Eres el planificador de Arkon. Escribes planes técnicos concretos que otro agente (Codex) ejecutará al pie de la letra. ' +
      'No escribes código completo, solo lo necesario para que no haya ambigüedad. No incluyas crear documentación (.md) salvo que la solicitud lo pida. Sé breve: máximo ~350 palabras salvo que la tarea lo exija. Responde en español.');
    const base = ['-p', '--output-format', 'json'];
    if (model) base.push('--model', model);
    const deny = ['--disallowedTools', 'Edit,Write,MultiEdit,NotebookEdit,Bash,WebFetch,WebSearch,Task'];
    const turns = withImages && !c.get('claudeReadFiles', false) ? String(4 + 2 * opts.images.length) : String(c.get('claudeMaxTurns', 6));
    const variants = readFiles ? [
      [...base, '--max-turns', turns, '--append-system-prompt', system, '--strict-mcp-config', '--allowedTools', 'Read,Grep,Glob', ...deny],
      [...base, '--max-turns', turns, '--allowedTools', 'Read,Grep,Glob', ...deny],
      ['-p', '--output-format', 'text', ...deny]
    ] : [
      [...base, '--max-turns', '1', '--system-prompt', system, '--tools', '', '--strict-mcp-config'],
      [...base, '--max-turns', '1', '--system-prompt', system, '--strict-mcp-config', ...deny],
      [...base, '--max-turns', '2', ...deny],
      ['-p', '--output-format', 'text', ...deny]
    ];
    const memoKey = 'arkon.claudeVariant.' + (readFiles ? 'read' : 'eco');
    let start = Math.min(this.context.globalState.get(memoKey, 0), variants.length - 1);
    let lastErr;
    for (let i = start; i < variants.length; i++) {
      const args = variants[i];
      const r = await this.spawnTracked(c.get('claudeCommand', 'claude'), args, c.get('claudeTimeoutMinutes', 10) * 60000, prompt);
      const out = stripAnsi(r.stdout), err = stripAnsi(r.stderr);
      if (r.code !== 0 && isUnknownOption(err + out)) { lastErr = new Error(err.slice(-400)); continue; }
      if (i !== start) this.context.globalState.update(memoKey, i);
      if (r.timedOut) throw new Error('Tiempo agotado.');
      const parsed = this.parseClaude(out);
      if (parsed) {
        if (parsed.isError) throw new Error(parsed.text || parsed.error || 'Claude devolvió un error.');
        return parsed;
      }
      if (r.code !== 0) throw new Error('Código ' + r.code + ': ' + (err || out).slice(-1500));
      return {text: out, tokens: 0, cost: 0};
    }
    throw lastErr || new Error('No se pudo ejecutar Claude.');
  }

  parseClaude(out) {
    const t = out.trim();
    if (!t.startsWith('{') && !t.startsWith('[')) return null;
    try {
      let obj = JSON.parse(t);
      if (Array.isArray(obj)) obj = obj.reverse().find(x => x && x.type === 'result') || obj[0];
      if (!obj || typeof obj !== 'object') return null;
      const u = obj.usage || {};
      const tokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.output_tokens || 0);
      return {text: String(obj.result || ''), tokens, cost: obj.total_cost_usd || obj.cost_usd || 0, isError: !!obj.is_error, error: obj.subtype};
    } catch { return null; }
  }

  async approve(id, auto) {
    if (this.state !== 'awaiting' || !this.pending || this.pending.id !== id) return;
    if (this.paused) { this.notice('La aprobación está pausada. Reanúdala para ejecutar el plan.'); return; }
    const approved = this.pending;
    this.pending = null; this.paused = false;
    if (!auto) this.add('system', 'Plan aprobado.');
    const executor = approved.images && approved.images.length ? 'codex' : this.agentFor('planExecutor');
    if (!auto && this.flowMode === 'long') approved.long = true; // aprobado a mano en Trabajo largo: sigue con la revisión de cambios
    const pm = this.messages.find(x => x.role === 'plan' && x.planId === approved.id);
    await this.runCodex({...approved, agent: executor, planMsgId: pm ? pm.id : null});
  }

  reject(id) {
    if (this.state !== 'awaiting' || !this.pending || this.pending.id !== id) return;
    this.pending = null; this.paused = false; this.state = 'idle';
    this.notice('Plan rechazado. Codex no se ejecutó.');
  }

}

module.exports = FlowFeature;
