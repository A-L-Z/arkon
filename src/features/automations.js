'use strict';
const {vscode, fs, path, cfg, crypto, t, verifyLib, gitLib, runProcess, buildEnv, stripAnsi} = require('../shared');
const autoLib = require('../../lib/automations');
const secscan = require('../../lib/secscan');

// Automatizaciones: al guardar (seguridad, pruebas o una tarea) y GitHub (issues con etiqueta y fallos de Actions).
class AutomationsFeature {
  get autoKey() { return crypto.createHash('sha256').update(this.project || '').digest('hex').slice(0, 24); }

  autoConf() {
    if (!this.project) return null;
    const file = path.join(this.project, autoLib.FILE);
    let mt = 0;
    try { mt = fs.statSync(file).mtimeMs; } catch { this._autoConf = null; return null; }
    if (!this._autoConf || this._autoConf.mt !== mt || this._autoConf.project !== this.project) this._autoConf = {mt, project: this.project, conf: autoLib.load(this.project)};
    return this._autoConf.conf;
  }

  /** Activadas por ti en esta computadora para este contenido exacto del archivo. */
  autoTrusted(conf) {
    if (!conf || conf.error) return false;
    return (this.context.globalState.get('arkon.autoTrusted', {}) || {})[this.autoKey] === conf.hash;
  }

  autoSummary(conf) {
    const parts = [];
    for (const h of conf.save) parts.push('al guardar ' + h.archivos + ' → ' + (h.hacer === 'tarea' ? 'tarea para la IA: «' + h.tarea.slice(0, 80) + '»' : h.hacer));
    if (conf.issues) parts.push('trabajar los issues con la etiqueta «' + conf.issues.label + '» (solo de quien administra el repositorio) y abrir su PR');
    if (conf.ci) parts.push('avisar cuando falle GitHub Actions en tu rama');
    return parts;
  }

  /** Crear el archivo de ejemplo o activarlo/desactivarlo. */
  async autoSetup() {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    let conf = this.autoConf();
    if (!conf) {
      const file = path.join(this.project, autoLib.FILE);
      fs.mkdirSync(path.dirname(file), {recursive: true});
      fs.writeFileSync(file, JSON.stringify(autoLib.EXAMPLE, null, 2) + '\n');
      await vscode.window.showTextDocument(vscode.Uri.file(file));
      this.notice('Creé ' + autoLib.FILE + ' con un ejemplo: al guardar revisa la seguridad y corre las pruebas. Ajústalo y vuelve a pulsar Automatizaciones para activarlo.');
      return;
    }
    if (conf.error) { this.notice(conf.error); return; }
    if (this.autoTrusted(conf)) {
      const off = 'Desactivar', edit = 'Editar';
      const pick = await vscode.window.showInformationMessage('Automatizaciones activas en este proyecto: ' + this.autoSummary(conf).join('; ') + '.', edit, off);
      if (pick === off) { const all = this.context.globalState.get('arkon.autoTrusted', {}) || {}; delete all[this.autoKey]; await this.context.globalState.update('arkon.autoTrusted', all); this.autoStop(); this.notice('Automatizaciones desactivadas.'); }
      else if (pick === edit) await vscode.window.showTextDocument(vscode.Uri.file(path.join(this.project, autoLib.FILE)));
      return;
    }
    const on = 'Activar';
    const pick = await vscode.window.showWarningMessage('Este proyecto trae automatizaciones: ' + (this.autoSummary(conf).join('; ') || 'ninguna') + '. Actívalas solo si confías en este proyecto (las que piden tareas a la IA gastan tokens).', {modal: true}, on);
    if (pick !== on) return;
    const all = this.context.globalState.get('arkon.autoTrusted', {}) || {};
    all[this.autoKey] = conf.hash;
    await this.context.globalState.update('arkon.autoTrusted', all);
    this.notice('Automatizaciones activadas: ' + this.autoSummary(conf).join('; ') + '. Si el archivo cambia, te pediré activarlas de nuevo.');
    this.autoStart();
  }

  // ---------- al guardar ----------
  async onSaved(file) {
    if (!this.project || this.passive || !file) return;
    const abs = String(file.fsPath || file);
    if (!abs.startsWith(this.project + path.sep)) return;
    const conf = this.autoConf();
    if (!conf || conf.error) return;
    if (!this.autoTrusted(conf)) {
      if (!this._autoAsked && conf.save.length) { this._autoAsked = true; this.add('auto', 'Este proyecto tiene automatizaciones sin activar (' + autoLib.FILE + ').', {title: 'Automatizaciones', actions: [{id: 'autoSetup', label: 'Revisar y activar'}]}); }
      return;
    }
    const rel = path.relative(this.project, abs).replace(/\\/g, '/');
    this._autoLast = this._autoLast || {};
    for (const h of autoLib.onSave(conf, rel)) {
      const k = h.hacer + ':' + (h.hacer === 'pruebas' ? '*' : rel);
      if (Date.now() - (this._autoLast[k] || 0) < 3000) continue;
      this._autoLast[k] = Date.now();
      try {
        if (h.hacer === 'seguridad') this.autoSecurity(rel);
        else if (h.hacer === 'pruebas') await this.autoTests(rel);
        else if (h.hacer === 'tarea') this.autoTask(h, rel);
      } catch (e) { console.error('Arkon automatización', e); }
    }
  }

  autoSecurity(rel) {
    let text = '';
    try { text = fs.readFileSync(path.join(this.project, rel), 'utf8'); } catch { return; }
    const found = secscan.sortFindings ? secscan.sortFindings(secscan.scanText(rel, text)) : secscan.scanText(rel, text);
    // Sin repetir el mismo aviso para el mismo archivo
    const sig = found.map(f => f.rule + ':' + f.line).join(',');
    this._autoSec = this._autoSec || {};
    if (this._autoSec[rel] === sig) return;
    this._autoSec[rel] = sig;
    if (!found.length) return;
    this.add('auto', 'Al guardar ' + rel + ': ' + found.length + (found.length === 1 ? ' posible problema de seguridad' : ' posibles problemas de seguridad') + '.', {
      title: 'Seguridad al guardar', items: found.slice(0, 6).map(f => 'Línea ' + f.line + ': ' + f.title + ' — ' + f.fix),
      fixTask: 'Corrige estos problemas de seguridad en @' + rel + ':\n' + found.slice(0, 8).map(f => '- línea ' + f.line + ': ' + f.title + ' (' + f.fix + ')').join('\n')});
  }

  async autoTests(rel) {
    if (this.busy || this._autoTesting) return;
    const checks = verifyLib.detect(this.project, cfg().get('verifyCommand', 'auto') === 'off' ? 'auto' : cfg().get('verifyCommand', 'auto'));
    if (!checks.length) return;
    this._autoTesting = true;
    try {
      vscode.window.setStatusBarMessage(t('Arkon: probando después de guardar…'), 4000);
      const v = await verifyLib.run(checks, {cancelled: () => false});
      const failed = v.results.filter(r => !r.ok && !r.skipped);
      const was = this._autoTestsFailing;
      this._autoTestsFailing = failed.length > 0;
      if (!failed.length) { if (was) this.add('auto', 'Las pruebas vuelven a pasar.', {title: 'Pruebas al guardar', ok: true}); else vscode.window.setStatusBarMessage(t('Arkon: las pruebas pasan'), 3000); return; }
      const out = failed.map(r => '$ ' + r.label + '\n' + String(r.output || '').slice(-1500)).join('\n\n');
      this.add('auto', 'Después de guardar ' + rel + ' fallan: ' + failed.map(r => r.label).join(', ') + '.', {title: 'Pruebas al guardar', output: out.slice(-3000),
        fixTask: 'Las pruebas fallan después de mi cambio en @' + rel + '. Corrige la causa sin desactivar ni borrar pruebas:\n' + out.slice(-2500)});
    } finally { this._autoTesting = false; }
  }

  autoTask(h, rel) {
    const text = (h.tarea || 'Revisa el archivo').replace(/\{archivo\}/g, rel) + (/\{archivo\}/.test(h.tarea || '') ? '' : ' @' + rel);
    this.add('auto', 'Al guardar ' + rel + ': tarea para la IA en la cola.', {title: 'Tarea al guardar'});
    if (this.state !== 'idle' || this.draining || this.queue.length) this.enqueue(text);
    else { this.queue.push({id: crypto.randomBytes(5).toString('hex'), text, attachments: []}); this.drainQueue(); }
  }

  // ---------- GitHub ----------
  autoStop() { if (this._autoTimer) { clearInterval(this._autoTimer); this._autoTimer = null; } }

  /** Revisa GitHub cada pocos minutos mientras el proyecto esté abierto o su motor trabajando. */
  autoStart() {
    this.autoStop();
    if (this.passive || !this.project) return;
    const conf = this.autoConf();
    if (!conf || !this.autoTrusted(conf) || !(conf.issues || conf.ci)) return;
    const every = Math.max(1000, Number(cfg().get('automationPollMs', 300000)) || 300000);
    const tick = () => this.autoGithub().catch(e => console.error('Arkon automatización GitHub', e && e.message));
    this._autoTimer = setInterval(tick, every);
    if (this._autoTimer.unref) this._autoTimer.unref();
    setTimeout(tick, Math.min(5000, every)).unref?.();
  }

  autoRepo() {
    const full = require('./home').githubOf(this.project);
    return full ? {owner: full.split('/')[0], repo: full.split('/')[1], full} : null;
  }

  async autoGithub() {
    const conf = this.autoConf();
    if (!conf || !this.autoTrusted(conf) || !this.project) return;
    const r = this.autoRepo();
    if (!r) return;
    const token = await this.ghToken().catch(() => null);
    if (!token) return;
    const gh = this.ghApi(token);
    if (conf.issues) {
      const key = 'arkon.autoIssues.' + r.full;
      const done = this.context.globalState.get(key, []) || [];
      const list = autoLib.pickIssues(await gh.issues(r.owner, r.repo, conf.issues.label), conf.issues.label, done);
      for (const issue of list.slice(0, 3)) {
        done.push(issue.number);
        await this.context.globalState.update(key, done.slice(-200));
        this.add('auto', 'Issue #' + issue.number + ' «' + String(issue.title).slice(0, 120) + '»: Arkon lo trabaja en la rama arkon/issue-' + issue.number + ' y abre el PR.', {title: 'Issue de GitHub', url: issue.html_url});
        const text = autoLib.issueTask(issue);
        if (this.state !== 'idle' || this.draining || this.queue.length) this.enqueue(text);
        else { this.queue.push({id: crypto.randomBytes(5).toString('hex'), text, attachments: []}); this.drainQueue(); }
      }
    }
    if (conf.ci) {
      const branch = (this.gitInfo && this.gitInfo.branch) || '';
      if (!branch) return;
      const run = autoLib.latestRun(await gh.runs(r.owner, r.repo, branch), branch);
      const key = 'arkon.autoCi.' + r.full;
      if (!run || this.context.globalState.get(key) === run.id) return;
      await this.context.globalState.update(key, run.id);
      if (run.conclusion !== 'failure') return;
      let log = '';
      try {
        const out = await runProcess('gh', ['run', 'view', String(run.id), '--log-failed', '-R', r.full], {cwd: this.project, timeout: 30000, env: buildEnv()});
        if (out.code === 0) log = stripAnsi(out.stdout).split('\n').slice(-60).join('\n');
      } catch {}
      this.add('auto', 'Falló GitHub Actions en ' + branch + ': ' + (run.name || 'workflow') + '.', {title: 'GitHub Actions', url: run.html_url, output: log.slice(-3000),
        fixTask: 'GitHub Actions falla en la rama ' + branch + ' (' + (run.name || 'workflow') + '). Encuentra la causa y corrígela sin desactivar pruebas.' + (log ? '\nRegistro del fallo:\n' + log.slice(-2500) : ' Revisa el registro con: gh run view ' + run.id + ' --log-failed')});
    }
  }

  /** Después de una tarea de un issue: si quedó bien, rama + commit + push + PR que lo cierra. */
  async autoAfterTask(job) {
    const m = /^Resuelve el issue #(\d+) de GitHub: «([\s\S]*?)»/.exec(String(job.task || ''));
    if (!m || !this.project) return;
    const n = m[1];
    const last = this.messages.slice(-12);
    const changes = [...last].reverse().find(x => x.role === 'changes' && x.status === 'pending');
    const failed = last.some(x => (x.role === 'verify' && !x.ok) || (x.role === 'system' && x.kind === 'error'));
    if (!changes || failed) { this.add('auto', 'El issue #' + n + ' no quedó listo para PR' + (failed ? ' (algo falló)' : ' (no hubo cambios)') + '. Revísalo tú.', {title: 'Issue de GitHub'}); return; }
    const r = this.autoRepo();
    let prev = '';
    try { prev = (await gitLib.info(this.project)).branch || ''; } catch {}
    try {
      const res = await gitLib.commitAndPush(this.project, {message: 'Resuelve #' + n + ': ' + m[2].slice(0, 60), body: 'Hecho con Arkon.', branch: 'arkon/issue-' + n, newBranch: true, push: true});
      changes.status = 'accepted';
      const pr = await gitLib.createPullRequest(this.project, {branch: res.branch, title: 'Resuelve #' + n + ': ' + m[2].slice(0, 80), body: 'Cierra #' + n + '\n\n_Hecho con Arkon._'});
      this.add('auto', 'PR del issue #' + n + (pr && pr.url ? ': ' + pr.url : ' listo.'), {title: 'Issue de GitHub', url: pr && pr.url});
      if (r) { try { const token = await this.ghToken(); await this.ghApi(token).comment(r.owner, r.repo, n, 'Arkon preparó un PR para este issue' + (pr && pr.url ? ': ' + pr.url : '.')); } catch {} }
    } catch (e) { this.fail('No se pudo abrir el PR del issue #' + n, e); }
    // De vuelta a la rama en la que estabas (el siguiente issue empieza desde ahí)
    if (prev && prev !== 'arkon/issue-' + n) { try { await runProcess('git', ['checkout', prev], {cwd: this.project, timeout: 30000}); } catch {} }
    this.refreshGit();
  }
}

module.exports = AutomationsFeature;
