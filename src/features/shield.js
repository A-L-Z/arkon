'use strict';
const {vscode, fs, path, cfg, t} = require('../shared');
const sec = require('../../lib/secscan');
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

  /** /seguridad: auditoría completa (código + dependencias) */
  async securityAudit(arg) {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    if (/^(ataque|ataques|pruebas|attack)/i.test(String(arg || ''))) { await this.attackTests(); return; }
    this.state = 'running'; this.startedAt = Date.now(); this.currentTask = 'Revisión de seguridad';
    this.progress = 'Revisando el código…'; this.push();
    const card = this.add('seguridad', '', {findings: [], total: 0, counts: {alta: 0, media: 0, baja: 0}, scope: 'project', status: 'running', deps: []});
    try {
      const findings = sec.scanProject(this.project);
      try { findings.push(...versions.obsoleteDeps(versions.projectVersions(this.project))); } catch {}
      let deps = [], depsError = '';
      const depList = sec.dependencies(this.project);
      if (depList.length && cfg().get('securityDeps', true) !== false && !this.privateMode) {
        this.progress = 'Revisando ' + depList.length + ' dependencias en la base pública de vulnerabilidades (OSV)…'; this.push();
        try { deps = await sec.checkDependencies(depList, {base: cfg().get('osvUrl', '') || undefined}); }
        catch (e) { depsError = 'No se pudo consultar OSV: ' + String(e.message || e).slice(0, 120); }
      } else if (depList.length && this.privateMode) depsError = 'Modo privado: las dependencias no se revisaron en internet.';
      Object.assign(card, {findings: findings.slice(0, 60), total: findings.length, counts: sec.counts(findings), status: 'done', deps, depsError, depsChecked: depList.length});
      this.lastAudit = {findings, deps, at: Date.now()};
    } catch (e) { Object.assign(card, {status: 'error', error: String(e.message || e).slice(0, 300)}); }
    this.state = 'idle'; this.progress = ''; this.save(); this.push();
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
