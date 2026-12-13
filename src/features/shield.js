'use strict';
const {vscode, fs, path, cfg, t, runProcess} = require('../shared');
const sec = require('../../lib/secscan');
const tl = require('../../lib/sectools');
const versions = require('../../lib/versions');
const design = require('../../lib/design');

const VISUAL = /(dise[nñ]o|estilo|css|color|bot[oó]n|p[aá]gina|landing|pantalla|vista|interfaz|ui\b|ux\b|layout|responsive|m[oó]vil|men[uú]|header|footer|hero|tarjeta|formulario|tipograf|fuente|animaci|componente|secci[oó]n|portada|design|style|page|screen|button|form)/i;

// Escudo: revisa la seguridad de lo que escriben las IAs y del proyecto completo.
class ShieldFeature {
  /** Reglas de código seguro para los prompts (se calculan por proyecto). */
  securityRules(root) {
    if (cfg().get('securityRules', true) === false) return '';
    try { return sec.rulesFor(root || this.project); } catch { return ''; }
  }

  /** Reglas de calidad para cualquier IA: código seguro, versiones actuales y, si es visual, diseño. */
  qualityContext(job, root) {
    root = root || this.project;
    const parts = [];
    const r = this.securityRules(root); if (r) parts.push(r);
    if (cfg().get('versionsContext', true) !== false) { try { const v = versions.versionsPrompt(root); if (v) parts.push(v); } catch {} }
    const text = (job.task || '') + ' ' + (job.plan || '');
    if (cfg().get('designRules', true) !== false && (VISUAL.test(text) || /\.(css|scss|html|jsx|tsx|vue|svelte)\b/.test(text))) { try { parts.push(design.designPrompt(root)); } catch {} }
    return parts.join('\n\n');
  }

  /** Después de cada tarea: solo las líneas que cambiaron. Devuelve los hallazgos (y agrega la tarjeta). */
  async shieldAfterTask(job, base, files) {
    if (cfg().get('securityCheck', 'auto') === 'off' || !base || !files || !files.length) return [];
    const findings = [];
    for (const f of files.slice(0, 80)) {
      if (f.status === 'D' || f.binary) continue;
      let text = '';
      try { text = fs.readFileSync(path.join(this.project, f.path), 'utf8'); } catch { continue; }
      let ranges;
      try { ranges = (await this.checkpoints.lineRanges(base, f.path)).ranges.map(([a, b]) => [a + 1, b + 1]); } catch {}
      findings.push(...sec.scanText(f.path, text, f.status === 'A' ? undefined : ranges));
      try { findings.push(...versions.scanObsolete(f.path, text, this.projectVersionsCache(), f.status === 'A' ? undefined : ranges)); } catch {}
    }
    findings.push(...sec.projectChecks(this.project).filter(x => files.some(f => f.path === '.gitignore' || /^\.env/.test(f.path)) || x.rule === 'env-not-ignored'));
    const list = sec.sortFindings(findings);
    if (!list.length) return [];
    this.add('seguridad', '', {findings: list.slice(0, 40), total: list.length, counts: sec.counts(list), scope: 'task', task: job.task});
    return list;
  }

  projectVersionsCache() {
    if (!this._verCache || this._verCache.project !== this.project || Date.now() - this._verCache.at > 60000) this._verCache = {project: this.project, at: Date.now(), list: versions.projectVersions(this.project)};
    return this._verCache.list;
  }

  /** Ejecuta un programa; si no existe devuelve code 127 en lugar de fallar. */
  async secExec(cmd, args, opts = {}) {
    try { return await runProcess(cmd, args, {cwd: opts.cwd, timeout: opts.timeout || 120000}); }
    catch (e) { return {code: 127, stdout: '', stderr: String(e.message || e), error: String(e.code || e.message || e)}; }
  }

  /** /seguridad: auditoría completa. "/seguridad ia" o "completa" agrega la auditoría con IA. */
  async securityAudit(arg) {
    arg = String(arg || '').trim();
    if (!this.project && this.online) { await this.ensureOnlineCopy(); this.syncProject(); }
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    if (/^(ataque|ataques|pruebas|attack)/i.test(arg)) { await this.attackTests(); return; }
    if (/^(informe|reporte|report)/i.test(arg)) { await this.securityReport(); return; }
    const withAi = /^(ia|ai|completa|completo|full|todo)$/i.test(arg) || cfg().get('securityAi', 'manual') === 'always';
    const root = this.project;
    this.state = 'running'; this.startedAt = Date.now(); this.currentTask = 'Revisión de seguridad';
    const step = text => { this.progress = text; this.push(); };
    step('Revisando el código con las reglas de Arkon…');
    const card = this.add('seguridad', '', {findings: [], total: 0, counts: {alta: 0, media: 0, baja: 0}, scope: 'project', status: 'running', deps: [], tools: []});
    try {
      const lists = [sec.scanProject(root).map(f => ({...f, source: 'Arkon'}))];
      try { lists[0].push(...versions.obsoleteDeps(versions.projectVersions(root)).map(f => ({...f, source: 'Arkon'}))); } catch {}
      const tools = [];
      let scannerDeps = null;
      const exec = (c, a, o) => this.secExec(c, a, o);
      if (cfg().get('securityTools', true) !== false) {
        for (const [id, run] of [['semgrep', tl.runSemgrep], ['gitleaks', tl.runGitleaks], ['osv-scanner', tl.runOsvScanner]]) {
          const t = {id, label: tl.TOOLS[id].label, what: tl.TOOLS[id].what, status: 'missing', count: 0};
          tools.push(t);
          // Semgrep descarga sus reglas y OSV-Scanner consulta la base en internet: no en modo privado
          if (this.privateMode && id !== 'gitleaks') { t.status = 'private'; continue; }
          if (!(await tl.available(exec, id))) continue;
          step('Revisando con ' + t.label + '…');
          try {
            const res = await run(exec, root, {timeout: cfg().get('securityToolTimeout', 300) * 1000});
            if (id === 'osv-scanner') { scannerDeps = res; t.count = res.length; }
            else { lists.push(res); t.count = res.length; }
            t.status = 'ok';
          } catch (e) { t.status = 'error'; t.error = String(e.message || e).slice(0, 160); }
        }
      }
      let deps = scannerDeps || [], depsError = '', depsChecked = 0;
      if (!scannerDeps) {
        const depList = sec.dependencies(root);
        depsChecked = depList.length;
        if (depList.length && cfg().get('securityDeps', true) !== false && !this.privateMode) {
          step('Revisando ' + depList.length + ' dependencias en la base pública de vulnerabilidades (OSV)…');
          try { deps = await sec.checkDependencies(depList, {base: cfg().get('osvUrl', '') || undefined}); }
          catch (e) { depsError = 'No se pudo consultar OSV: ' + String(e.message || e).slice(0, 120); }
        } else if (depList.length && this.privateMode) depsError = 'Modo privado: las dependencias no se revisaron en internet.';
      }
      let findings = sec.sortFindings(tl.merge(lists));
      Object.assign(card, {findings: findings.slice(0, 80), total: findings.length, counts: sec.counts(findings), deps, depsError, depsChecked, tools});
      this.lastAudit = {project: root, findings, deps, tools, ai: 0, at: Date.now()};
      if (withAi) await this.securityAiAudit(card.id, true);
      card.status = 'done';
    } catch (e) { Object.assign(card, {status: 'error', error: String(e.message || e).slice(0, 300)}); }
    this.state = 'idle'; this.progress = ''; this.save(); this.push();
  }

  /** Auditoría con IA: lee las partes delicadas y busca lo que las reglas no ven (permisos, lógica, datos). */
  async securityAiAudit(msgId, inner) {
    const card = this.messages.find(m => m.id === msgId && m.role === 'seguridad');
    if (!card || !this.project) return;
    if (!inner && this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    if (!inner) { this.state = 'running'; this.startedAt = Date.now(); this.currentTask = 'Auditoría con IA'; }
    const root = this.project;
    card.aiStatus = 'running'; this.progress = 'La IA está leyendo las partes delicadas del proyecto…'; this.push();
    try {
      const files = tl.sensitiveFiles(root, sec.listFiles(root));
      if (!files.length) { card.aiStatus = 'none'; card.aiNote = 'No se encontraron archivos con sesión, permisos, pagos o datos de usuarios.'; }
      else {
        const prev = (this.lastAudit && this.lastAudit.project === root ? this.lastAudit.findings : card.findings) || [];
        const prompt = tl.aiPrompt(files, {stack: Object.keys(sec.stackOf(root)).filter(k => sec.stackOf(root)[k]).join(', '), already: prev.map(f => f.file + ':' + f.line + ' ' + f.title)});
        const r = await this.callClaude(prompt, cfg().get('securityAiModel', '') || undefined, {system: tl.AI_SYSTEM});
        const found = tl.parseAi(r && r.text, files);
        const all = sec.sortFindings(tl.merge([prev, found]));
        Object.assign(card, {findings: all.slice(0, 80), total: all.length, counts: sec.counts(all), aiStatus: 'done', aiCount: found.length, aiFiles: files.map(f => f.file)});
        if (this.lastAudit && this.lastAudit.project === root) Object.assign(this.lastAudit, {findings: all, ai: found.length});
      }
    } catch (e) { card.aiStatus = 'error'; card.aiNote = 'La IA no pudo hacer la auditoría: ' + String(e.message || e).slice(0, 200); }
    if (!inner) { this.state = 'idle'; this.progress = ''; }
    this.save(); this.push();
  }

  /** Informe en Markdown para compartir (sin valores de claves). */
  async securityReport(msgId) {
    const card = msgId ? this.messages.find(m => m.id === msgId && m.role === 'seguridad') : [...this.messages].reverse().find(m => m.role === 'seguridad' && m.scope === 'project' && m.status === 'done');
    if (!card) { this.notice('Primero ejecuta /seguridad.'); return; }
    const a = this.lastAudit && this.lastAudit.project === this.project ? this.lastAudit : {findings: card.findings, deps: card.deps || [], tools: card.tools || [], ai: card.aiCount || 0};
    const date = new Date().toISOString().slice(0, 10);
    const name = this.online ? this.online.full : path.basename(this.project || 'proyecto');
    const md = tl.report({project: name, date, findings: a.findings, deps: a.deps || [], tools: a.tools || [], ai: a.ai});
    let target = null;
    const def = path.join(this.online ? require('os').homedir() : this.project, 'informe-seguridad-' + date + '.md');
    if (vscode.window.showSaveDialog) {
      const u = await vscode.window.showSaveDialog({defaultUri: vscode.Uri.file(def), filters: {Markdown: ['md']}, saveLabel: t('Guardar informe')});
      if (!u) return;
      target = u.fsPath;
    } else target = def;
    fs.writeFileSync(target, md);
    card.report = target; this.save();
    try { await vscode.window.showTextDocument(vscode.Uri.file(target)); } catch {}
    this.notice('Informe guardado en ' + target + '. No incluye los valores de las claves encontradas.');
    this.push();
  }

  /** Abre una terminal con el comando para instalar la herramienta (el usuario lo ve y lo confirma). */
  securityInstall(id) {
    const tool = tl.TOOLS[id];
    if (!tool) return;
    const cmd = tool.install[process.platform] || tool.install.linux;
    const term = vscode.window.createTerminal({name: 'Instalar ' + tool.label});
    term.show();
    // Solo se escribe el comando; se ejecuta cuando el usuario presiona Enter
    term.sendText(cmd.split('   #')[0], false);
    this.notice('Revisa el comando en la terminal y presiona Enter para instalar ' + tool.label + '. Guía: ' + tool.url);
  }

  /** Botón Corregir: una tarea normal para la IA con los hallazgos. */
  async securityFix(msgId) {
    const card = this.messages.find(m => m.id === msgId && m.role === 'seguridad');
    if (!card) return;
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    const findings = card.scope === 'project' && this.lastAudit ? this.lastAudit.findings : card.findings;
    const deps = card.deps || [];
    if (!findings.length && !deps.length) return;
    card.fixing = true; this.save();
    await this.task(sec.fixPrompt(findings, deps), {securityFix: true});
  }

  /** Pruebas de ataque: la IA escribe pruebas que intentan romper la app (XSS, inyección, sin sesión) y las deja pasando. */
  async attackTests() {
    const prompt = 'Escribe pruebas automáticas de seguridad para este proyecto con el framework de pruebas que ya use (si no hay, elige el más común para el lenguaje e instálalo como dependencia de desarrollo). ' +
      'Las pruebas deben intentar romper la aplicación como lo haría un atacante, solo contra el código local: ' +
      '1) enviar <script>alert(1)</script> y "\'><img src=x onerror=alert(1)> en cada formulario o ruta que muestre datos y comprobar que sale escapado; ' +
      '2) enviar \' OR 1=1 -- y similares en búsquedas, filtros e inicio de sesión y comprobar que no cambian el resultado; ' +
      '3) llamar a cada ruta privada sin sesión y con la sesión de otro usuario, y comprobar que responde 401/403; ' +
      '4) probar archivos subidos con extensiones peligrosas y rutas con ../ si el proyecto los maneja. ' +
      'Si una prueba encuentra un problema real, corrige el código para que pase. No uses servicios externos ni direcciones de internet.';
    await this.task(prompt, {securityFix: true});
  }

  /** Antes de publicar: ¿hay problemas graves? Devuelve true si se puede seguir. */
  async shieldBeforePublish() {
    if (cfg().get('securityCheck', 'auto') === 'off') return true;
    let findings = [];
    try { findings = sec.scanProject(this.project).filter(f => f.sev === 'alta'); } catch { return true; }
    if (!findings.length) return true;
    const list = findings.slice(0, 5).map(f => '• ' + f.file + (f.line ? ':' + f.line : '') + ' — ' + t(f.title)).join('\n');
    const pick = await vscode.window.showWarningMessage(t('Hay problemas de seguridad graves que quedarían expuestos en internet:') + '\n' + list + (findings.length > 5 ? '\n…' : ''),
      {modal: true}, 'Corregir primero', 'Publicar de todos modos');
    if (pick === 'Corregir primero') {
      const card = this.add('seguridad', '', {findings: findings.slice(0, 40), total: findings.length, counts: sec.counts(findings), scope: 'publish'});
      await this.securityFix(card.id);
      return false;
    }
    return pick === 'Publicar de todos modos';
  }
}

module.exports = ShieldFeature;
