'use strict';
const {vscode, fs, path, cfg} = require('../shared');
const designLib = require('../../lib/design');
const llm = require('../../lib/llm');
const eyesLib = require('../../lib/eyes');
const runcheck = require('../../lib/runcheck');

const VISUAL_WORDS = /(?<!\p{L})(dise[ñn]o|color|colores|estilo|estilos|css|p[aá]gina|pantalla|vista|bot[oó]n|botones|men[uú]|header|footer|navbar|landing|hero|layout|responsive|m[oó]vil|celular|tablet|ui|interfaz|tarjeta|card|modal|formulario|fuente|tipograf[ií]a|logo|imagen|im[aá]genes|animaci[oó]n|se ve|bonito|centrar|alinea|espaciado|margen|padding|tema|oscuro|claro|igual a|como esta imagen|parecido)(?!\p{L})/iu;

// "Ojos": Arkon mira lo que construyó la IA (capturas + errores del navegador) y se lo enseña para que lo corrija.
class EyesFeature {
  get eyesMode() { return cfg().get('visualCheck', 'auto'); }

  /** Navegador configurado o detectado. */
  eyesBrowser() {
    const custom = String(cfg().get('visualBrowser', '') || '').trim();
    if (custom) { try { if (fs.statSync(custom).isFile()) return custom; } catch {} }
    return eyesLib.findBrowser();
  }

  /**
   * Páginas que conviene abrir, en orden: las .html que cambiaron, las que se mencionan en la tarea
   * y la que está abierta en el editor. Así Ojos mira la página en la que se trabajó y no siempre index.html.
   */
  eyesPrefer(job, files) {
    const out = [];
    for (const f of (files || [])) if (f && f.path && f.status !== 'D' && /\.html?$/i.test(f.path)) out.push(f.path);
    if (job) out.push(...eyesLib.htmlMentions([job.task, job.mentionsText, job.plan].filter(Boolean).join('\n')));
    try {
      const ed = vscode.window.activeTextEditor;
      const fp = ed && ed.document && ed.document.uri && ed.document.uri.fsPath;
      if (fp && this.project && /\.html?$/i.test(fp)) out.push(path.relative(this.project, fp));
    } catch {}
    return [...new Set(out)];
  }

  eyesTarget(job, files) { return eyesLib.pickTarget(this.project, this.servers, this.eyesPrefer(job, files)); }

  /** Captura el proyecto. label: 'antes' | 'después' | 'corrección N' | 'vista'. Devuelve null si no hay qué abrir. */
  async eyesCapture(label, url, job, files) {
    const target = url ? {url, kind: 'url'} : this.eyesTarget(job, files);
    if (!target) return null;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const dir = path.join(this.attachDir, 'ojos-tmp-' + id);
    const r = await eyesLib.capture({url: target.url, outDir: dir, browser: this.eyesBrowser(), audit: cfg().get('designAudit', true) !== false});
    // Se guardan junto a los adjuntos (limpieza automática a los 14 días)
    const shots = r.shots.map(s => {
      const dest = path.join(this.attachDir, 'ojos-' + id + '-' + s.view + '.png');
      fs.renameSync(s.file, dest);
      return {view: s.view, path: dest, width: s.width, height: s.height};
    });
    try { fs.rmSync(dir, {recursive: true, force: true}); } catch {}
    let design = null;
    if (r.design && r.design.escritorio) { try { design = designLib.score(r.design.escritorio, r.design.movil); } catch {} }
    return {label, url: target.url, kind: target.kind, shots, issues: r.issues, simple: !!r.simple, design};
  }

  /**
   * Lo que ven los Ojos, en texto para una IA sin visión: errores de consola, cosas que se salen de la
   * pantalla, contraste, botones pequeños… y, si hay un modelo de visión local (moondream, qwen2.5vl…),
   * su descripción de la captura. Devuelve '' si todo se ve bien.
   */
  async localEyesReport(shot) {
    const lines = [];
    for (const i of (shot.issues || []).slice(0, 10)) lines.push('- ' + (i.view ? '[' + i.view + '] ' : '') + (i.kind ? i.kind + ': ' : '') + String(i.text || '').slice(0, 300));
    if (shot.design) for (const i of shot.design.issues.filter(x => x.sev !== 'baja').slice(0, 6)) lines.push('- Diseño: ' + i.title + ' → ' + i.fix);
    const vision = cfg().get('localVisionModel', '');
    if (vision && this.localProvider === 'ollama' && shot.shots && shot.shots.length) {
      try {
        const desk = shot.shots.find(x => x.view === 'escritorio') || shot.shots[0];
        const img = fs.readFileSync(desk.path).toString('base64');
        const r = await llm.chatLocal({provider: 'ollama', model: vision, messages: [{role: 'user', content: 'Esta es una captura de una página web. Enumera en español, en máximo 5 viñetas cortas, solo problemas visuales concretos: texto cortado o encimado, elementos desalineados, partes vacías o rotas, imágenes que no cargan. Si se ve bien, responde solo OK.', images: [img]}],
          maxTokens: 200, ollama: this.localOllama(), cfg: this.llmCfg(), timeoutMs: 180000});
        const txt = String(r.text || '').trim();
        if (txt && !/^ok\.?$/i.test(txt)) lines.push('Lo que se ve en la captura (modelo de visión ' + vision + '):\n' + txt.slice(0, 800));
      } catch {}
    }
    return lines.length ? 'REVISIÓN VISUAL DE ' + (shot.url || 'la página') + ' (corrige estos problemas sin cambiar lo que ya funciona):\n' + lines.join('\n') : '';
  }

  /** Botón «Mejorar diseño» de la tarjeta de los Ojos. */
  async designFix(msgId) {
    const card = this.messages.find(m => m.id === msgId && m.role === 'vista');
    if (!card || !card.design || !card.design.issues.length) return;
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    await this.task(designLib.fixPrompt(card.design, card.url));
  }

  /** /diseño: dirección de diseño del proyecto. */
  async designSetup() {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    const exists = !!designLib.read(this.project);
    if (exists) {
      const pick = await vscode.window.showQuickPick([{label: 'Abrir la dirección de diseño', id: 'open'}, {label: 'Crear una nueva (reemplaza la actual)', id: 'new'}, {label: 'Revisar el diseño de la página con los Ojos', id: 'audit'}], {placeHolder: 'Este proyecto ya tiene .arkon/diseno.md'});
      if (!pick) return;
      if (pick.id === 'open') { await vscode.window.showTextDocument(vscode.Uri.file(designLib.FILE(this.project))); return; }
      if (pick.id === 'audit') { await this.eyesLook(''); return; }
    }
    const dir = await vscode.window.showQuickPick(Object.entries(designLib.DIRECTIONS).map(([id, d]) => ({label: d.label, detail: d.detail, id})), {placeHolder: '¿Qué carácter debe tener el diseño?'});
    if (!dir) return;
    const audience = await vscode.window.showInputBox({prompt: '¿Para quién es? (opcional)', placeHolder: 'Ej.: mujeres emprendedoras de Oaxaca que piden créditos pequeños desde el celular'});
    if (audience === undefined) return;
    const references = await vscode.window.showInputBox({prompt: 'Sitios o marcas que te gustan como referencia (opcional)', placeHolder: 'Ej.: stripe.com por lo claro, aesop.com por el tono'});
    if (references === undefined) return;
    const file = designLib.build(this.project, {direction: dir.id, audience: audience.trim(), references: references.trim(), name: path.basename(this.project)});
    this.add('system', 'Dirección de diseño creada en .arkon/diseno.md (' + dir.label + '). Claude, Codex y la IA local la seguirán en todo lo visual.', {kind: 'route'});
    await vscode.window.showTextDocument(vscode.Uri.file(file));
  }

  /** ¿Conviene mirar esta tarea? */
  eyesWanted(job, files) {
    const mode = this.eyesMode;
    if (mode === 'off') return false;
    if (mode === 'always') return true;
    const refs = job.images && job.images.length;
    return eyesLib.isVisualChange((files || []).map(f => f.path)) || (!files && (VISUAL_WORDS.test(job.task || '') || !!refs));
  }

  /** Antes de que la IA toque nada: captura de cómo está ahora (solo si hay qué abrir y la tarea es visual). */
  async eyesBefore(job) {
    if (!this.eyesWanted(job, null) || !this.eyesTarget(job) || !this.eyesBrowser()) return null;
    try { return await this.eyesCapture('antes', undefined, job); } catch { return null; }
  }

  /**
   * Después de los cambios: mira, enseña y, si algo está mal, le pasa las capturas a Codex para que lo corrija.
   * Devuelve el último resultado de Codex de las correcciones (o '').
   */
  async eyesAfter(job, token, files, before) {
    if (!files || !files.length || !this.eyesWanted(job, files)) return '';
    if (!this.eyesBrowser()) {
      if (!this.context.globalState.get('arkon.eyesNoBrowserShown')) {
        this.context.globalState.update('arkon.eyesNoBrowserShown', true);
        this.notice('Para que Arkon revise visualmente lo que se construye, instala Chrome, Chromium, Edge o Brave (o indica su ruta en el ajuste duoAI.visualBrowser).');
      }
      return '';
    }
    if (!this.eyesTarget(job, files)) return '';
    // Misma página que la captura de "antes", salvo que la IA haya cambiado otra .html
    const changedHtml = files.some(f => f.status !== 'D' && /\.html?$/i.test(f.path));
    const sameUrl = before && before.url && before.kind === 'static' && !changedHtml ? before.url : undefined;
    const localEyes = this.useLocalAgent && this.useLocalAgent(job);
    const retries = localEyes ? Math.max(0, Math.min(2, cfg().get('localVisualRetries', 1))) : this.privateMode ? 0 : Math.max(0, Math.min(3, cfg().get('visualRetries', 1)));
    const refs = (job.images || []).filter(i => i && i.path && fs.existsSync(i.path));
    let fixResult = '';
    for (let round = 0; ; round++) {
      if (token !== this.runId) return fixResult;
      this.progress = round === 0 ? 'Revisando cómo se ve (escritorio, tableta y móvil)…' : 'Revisando la corrección visual…';
      this.post({type: 'progress', text: this.progress});
      let shot;
      try { shot = await this.eyesCapture(round === 0 ? 'después' : 'corrección ' + round, sameUrl, job, files); }
      catch (e) { this.notice('No se pudo revisar visualmente: ' + String(e.message || e).slice(0, 200)); return fixResult; }
      if (token !== this.runId || !shot) return fixResult;
      this.add('vista', '', {...shot, before: round === 0 && before ? before : null});
      if (round >= retries) return fixResult;
      // IA local pequeña: Arkon le "presta los ojos": le pasa en texto lo que se ve mal y ella lo corrige
      if (localEyes) {
        const report = await this.localEyesReport(shot);
        const last = [...this.messages].reverse().find(m => m.role === 'vista');
        if (!report) { if (last) { last.verdict = 'ok'; this.save(); this.push(); } return fixResult; }
        this.progress = 'La IA local corrige lo que se ve mal…';
        this.post({type: 'progress', text: this.progress});
        const out = await this.localAgentOnce({...job, verifyFailure: report, local: true}, token);
        if (token !== this.runId) return fixResult;
        if (out.error) return fixResult;
        fixResult = String(out.result || '');
        if (last) { last.verdict = 'fixed'; last.fix = report.slice(0, 600); this.save(); this.push(); }
        continue;
      }
      // Codex revisa las capturas (y la referencia del usuario, si la hay)
      this.progress = 'Codex revisa las capturas…';
      this.post({type: 'progress', text: this.progress});
      const designIssues = shot.design ? shot.design.issues.filter(i => i.sev !== 'baja').map(i => ({kind: 'Diseño', text: i.title + ' → ' + i.fix})) : [];
      const prompt = eyesLib.reviewPrompt({task: job.task, url: shot.url, issues: shot.issues.concat(designIssues), reference: refs.length > 0}) +
        (designIssues.length ? '\n\n' + designLib.designPrompt(this.project) : '');
      const images = [...shot.shots.map(s => ({name: s.view + '.png', path: s.path})), ...refs];
      const out = await this.codexOnce({task: prompt, images, visualReview: true}, token);
      if (token !== this.runId) return fixResult;
      if (out.error) { this.notice('La revisión visual no pudo terminar: ' + String(out.error.message || out.error).slice(0, 200)); return fixResult; }
      const text = String(out.result || '').trim();
      if (/^\W*VISUAL OK\W*$/i.test(text) || /^VISUAL OK\b/i.test(text)) {
        const last = [...this.messages].reverse().find(m => m.role === 'vista');
        if (last) { last.verdict = 'ok'; this.save(); this.push(); }
        return fixResult;
      }
      fixResult = text;
      const last = [...this.messages].reverse().find(m => m.role === 'vista');
      if (last) { last.verdict = 'fixed'; last.fix = text.slice(0, 600); this.save(); this.push(); }
    }
  }

  /** /ver [url] — enseña cómo se ve ahora el proyecto, sin cambiar nada. */
  async eyesLook(arg) {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    const url = /^(https?:\/\/|file:\/\/)\S+$/i.test(arg || '') ? arg : (/^:?\d{2,5}$/.test(arg || '') ? 'http://localhost:' + arg.replace(':', '') : '');
    if (!url && !this.eyesTarget(null)) {
      // Sin interfaz web: se ejecuta el programa y se muestra su salida
      const cmd = runcheck.detectCommand(this.project, cfg().get('runCheckCommand', ''));
      if (cmd) { await this.eyesTerminal(cmd); return; }
      this.notice('No hay nada que abrir: arranca el proyecto con /run (o escribe /ver http://localhost:3000). Si es una web estática, necesita un index.html. Para programas de terminal, indica el comando en el ajuste duoAI.runCheckCommand.');
      return;
    }
    if (!this.eyesBrowser()) { this.notice('No encontré Chrome, Chromium, Edge ni Brave. Instala uno o indica su ruta en el ajuste duoAI.visualBrowser.'); return; }
    this.progress = 'Tomando capturas…'; this.push();
    try {
      const shot = await this.eyesCapture('vista', url || undefined);
      this.progress = '';
      if (shot) this.add('vista', '', {...shot, manual: true});
    } catch (e) { this.progress = ''; this.notice('No se pudieron tomar las capturas: ' + String(e.message || e).slice(0, 200)); }
    this.push();
  }

  /** Programas de terminal (Python, Node, Go, Rust…): ejecutar unos segundos y mostrar la salida. */
  async eyesTerminal(cmd) {
    const ok = this.context.globalState.get('arkon.runCheckOk.' + this.key) === cmd.command || await vscode.window.showInformationMessage('Arkon ejecutará «' + cmd.command + '» en tu proyecto durante unos segundos para ver qué imprime.', {modal: true}, 'Ejecutar') === 'Ejecutar';
    if (!ok) return;
    this.context.globalState.update('arkon.runCheckOk.' + this.key, cmd.command);
    this.progress = 'Ejecutando ' + cmd.command + '…'; this.push();
    let r;
    try { r = await runcheck.run(this.project, cmd.command, {timeoutMs: cfg().get('runCheckSeconds', 15) * 1000}); }
    catch (e) { this.progress = ''; this.notice('No se pudo ejecutar ' + cmd.command + ': ' + String(e.message || e).slice(0, 200)); return; }
    this.progress = '';
    this.add('salida', '', r);
  }

  async terminalFix(msgId) {
    const m = this.msg(msgId);
    if (!m || m.role !== 'salida' || this.state !== 'idle') return;
    await this.task('Al ejecutar «' + m.command + '» el programa falla. Corrige el error. Salida (últimas líneas):\n```\n' + String(m.output || '').split('\n').slice(-60).join('\n') + '\n```');
  }

  /** /ver ventana: abre el programa de escritorio, espera a que aparezca su ventana y la captura. */
  async eyesWindow() {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    const cmd = runcheck.detectCommand(this.project, cfg().get('runCheckCommand', ''));
    if (!cmd) { this.notice('No sé cómo abrir este programa. Indica el comando en el ajuste duoAI.runCheckCommand (por ejemplo «python3 app.py»).'); return; }
    const ok = await vscode.window.showInformationMessage('Arkon abrirá «' + cmd.command + '», esperará a que aparezca la ventana y tomará una captura de la ventana activa (en algunos sistemas, de toda la pantalla). La captura solo se envía a la IA si pulsas «Que la IA lo corrija».', {modal: true}, 'Abrir y capturar');
    if (ok !== 'Abrir y capturar') return;
    const {spawn} = require('child_process');
    const {buildEnv, killTree} = require('../../lib/util');
    this.progress = 'Abriendo ' + cmd.command + '…'; this.push();
    let out = '';
    const child = spawn(process.platform === 'win32' ? 'cmd' : 'sh', process.platform === 'win32' ? ['/d', '/s', '/c', cmd.command] : ['-c', cmd.command], {cwd: this.project, env: buildEnv({PYTHONUNBUFFERED: '1'}), detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe']});
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    let exited = null;
    child.on('exit', code => { exited = code; });
    await new Promise(r => setTimeout(r, Math.max(2, cfg().get('windowWaitSeconds', 4)) * 1000));
    let shot = null, err = '';
    if (exited === null) {
      try { shot = await require('../../lib/screen').captureWindow(path.join(this.attachDir, 'ojos-' + Date.now().toString(36) + '-ventana.png')); }
      catch (e) { err = String(e.message || e); }
    }
    killTree(child);
    this.progress = '';
    const issues = [];
    const text = out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    for (const l of text.split('\n')) if (/Traceback|Error\b|Exception|panic:/.test(l) && issues.length < 6) issues.push({kind: 'Salida', text: l.trim().slice(0, 300)});
    if (exited !== null) issues.unshift({kind: 'Salida', text: 'El programa se cerró antes de mostrar una ventana (código ' + exited + ').'});
    if (err) issues.push({kind: 'Aviso', text: err});
    if (shot) this.add('vista', '', {label: 'ventana', manual: true, url: cmd.command, kind: 'window', shots: [{view: 'ventana', path: shot.file, width: 0, height: 0}], issues, scope: shot.scope});
    else this.add('salida', '', {command: cmd.command, code: exited, timedOut: false, ms: 0, output: text.slice(-6000), issues, ok: false});
    this.push();
  }

  /** Botón de la tarjeta: que la IA corrija lo que se ve. */
  async eyesFix(msgId) {
    const m = this.msg(msgId);
    if (!m || m.role !== 'vista' || this.state !== 'idle') return;
    const issues = (m.issues || []).map(i => '- [' + i.kind + '] ' + i.text).join('\n');
    const text = 'Revisa cómo se ve el proyecto en las capturas adjuntas (escritorio y móvil) y corrige lo que esté mal' + (issues ? '. Errores del navegador:\n' + issues : '.');
    const imgs = (m.shots || []).filter(s => fs.existsSync(s.path)).map(s => ({id: 'ojos-' + s.view + '-' + Date.now(), name: s.view + '.png', path: s.path, kind: 'image'}));
    this.attachments = [...(this.attachments || []), ...imgs];
    await this.task(text);
  }

  /** Abre una captura en una pestaña del editor. */
  async eyesOpen(p) {
    const full = path.resolve(String(p || ''));
    if (!full.startsWith(path.resolve(this.attachDir) + path.sep) || !/\.png$/i.test(full) || !fs.existsSync(full)) return;
    await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(full), {preview: true});
  }

  /** Rutas de imagen → URIs del webview para las tarjetas de vista. */
  vistaUris(m) {
    const map = list => (list || []).map(s => ({view: s.view, width: s.width, height: s.height, path: s.path, uri: this.imageUri(s.path)}));
    return {...m, shots: map(m.shots), before: m.before ? {...m.before, shots: map(m.before.shots)} : null};
  }
}

module.exports = EyesFeature;
