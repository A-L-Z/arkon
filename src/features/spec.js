'use strict';
const {vscode, fs, path, cfg, ctx, t} = require('../shared');
const specLib = require('../../lib/spec');

// Modo especificación: requisitos → diseño → tareas (tú apruebas cada paso) → Codex hace las tareas una por una.
class SpecFeature {
  /** Tarjeta de la especificación en el chat (una por paso; solo la última tiene botones). */
  specCard(st, extra = {}) {
    for (const m of this.messages) if (m.role === 'spec' && m.spec === st.id) m.active = false;
    const tasks = st.stage === 'ejecutando' || st.stage === 'terminado' || st.stage === 'tareas' ? specLib.parseTasks(specLib.read(this.project, st.id, 'tareas')).map(x => ({n: x.n, text: x.text, done: x.done})) : undefined;
    const doc = specLib.FILES[st.stage] ? specLib.read(this.project, st.id, st.stage) : '';
    return this.add('spec', doc, {spec: st.id, stage: st.stage, title: st.title, active: true, file: specLib.FILES[st.stage] ? '.arkon/specs/' + st.id + '/' + specLib.FILES[st.stage] : '', tasks, ...extra});
  }

  /** Contexto del proyecto para Claude (resumen y código relacionado). */
  specContext(request) {
    const summary = (this.contextText || ctx.projectSummary(this.project)).slice(0, 3000);
    let code = '';
    try { code = this.indexSnippets(request, 3500).text || ''; } catch {}
    return {summary, code};
  }

  async specClaude(prompt, label) {
    this.state = 'planning'; this.startedAt = Date.now(); this.progress = label; this.push();
    try {
      const res = await this.callClaude(prompt, cfg().get('claudeModel', 'sonnet') || 'sonnet', {system: specLib.SYSTEM});
      this.addUsage(res.tokens, res.cost);
      const text = String(res.text || '').trim().replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/i, '$1');
      if (!text) throw new Error('Claude respondió vacío.');
      return text;
    } finally { this.state = 'idle'; this.progress = ''; this.push(); }
  }

  /** /spec <qué quieres> — empieza una especificación nueva (o sin texto: elegir una para seguir). */
  async specStart(request) {
    request = String(request || '').trim();
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    if (!request) return this.specPick();
    const st = specLib.create(this.project, request);
    this.add('system', 'Especificación «' + st.title + '»: primero los requisitos; tú apruebas cada paso antes de programar.', {kind: 'route'});
    try {
      const {summary} = this.specContext(request);
      const doc = await this.specClaude(specLib.requirementsPrompt(request, summary), 'Claude escribe los requisitos…');
      specLib.write(this.project, st.id, 'requisitos', doc);
      this.specCard(st);
    } catch (e) { this.fail('No se pudieron escribir los requisitos', e); }
  }

  async specPick() {
    const list = specLib.list(this.project);
    if (!list.length) { this.notice('Escribe qué quieres construir: /spec agrega pagos con tarjeta'); return; }
    const pick = await vscode.window.showQuickPick(list.map(s => ({label: s.title, description: specLib.TITLES[s.stage] || s.stage, id: s.id})), {placeHolder: t('Especificación para continuar')});
    if (!pick) return;
    const st = specLib.state(this.project, pick.id);
    if (st) this.specCard(st);
  }

  /** Aprobar el paso actual: genera el siguiente (o empieza las tareas). */
  async specApprove(id) {
    const st = specLib.state(this.project, id);
    if (!st || this.busy) return;
    try {
      if (st.stage === 'requisitos') {
        const req = specLib.read(this.project, id, 'requisitos');
        const {summary, code} = this.specContext(st.request + '\n' + req.slice(0, 1500));
        const doc = await this.specClaude(specLib.designPrompt(st.request, req, summary, code), 'Claude escribe el diseño…');
        specLib.write(this.project, id, 'diseno', doc);
        st.stage = 'diseno';
      } else if (st.stage === 'diseno') {
        const doc = await this.specClaude(specLib.tasksPrompt(specLib.read(this.project, id, 'requisitos'), specLib.read(this.project, id, 'diseno')), 'Claude divide el trabajo en tareas…');
        specLib.write(this.project, id, 'tareas', doc);
        st.stage = 'tareas';
      } else if (st.stage === 'tareas' || st.stage === 'ejecutando') {
        st.stage = 'ejecutando';
        st.updated = Date.now(); specLib.saveState(this.project, id, st);
        return this.specRun(id);
      } else return;
      st.updated = Date.now(); specLib.saveState(this.project, id, st);
      this.specCard(st);
    } catch (e) { this.fail('No se pudo continuar la especificación', e); }
  }

  /** Pedir cambios al documento del paso actual. */
  async specRevise(id, feedback) {
    const st = specLib.state(this.project, id);
    feedback = String(feedback || '').trim();
    if (!st || !feedback || !specLib.FILES[st.stage] || this.busy) return;
    this.add('user', 'Cambios a ' + specLib.TITLES[st.stage].toLowerCase() + ': ' + feedback);
    try {
      const doc = await this.specClaude(specLib.revisePrompt(st.stage, specLib.read(this.project, id, st.stage), feedback), 'Claude ajusta ' + specLib.TITLES[st.stage].toLowerCase() + '…');
      specLib.write(this.project, id, st.stage, doc);
      this.specCard(st);
    } catch (e) { this.fail('No se pudo ajustar la especificación', e); }
  }

  /** Codex hace las tareas pendientes, una por una, y las marca en tareas.md. Se detiene si algo falla. */
  async specRun(id) {
    let st = specLib.state(this.project, id);
    if (!st) return;
    this.specStop = false;
    while (!this.specStop) {
      const md = specLib.read(this.project, id, 'tareas');
      const task = specLib.nextTask(md);
      if (!task) {
        st.stage = 'terminado'; st.updated = Date.now(); specLib.saveState(this.project, id, st);
        this.specCard(st);
        return;
      }
      const card = this.specCard(st, {current: task.n});
      const from = this.messages.length;
      await this.runCodex({task: 'Especificación «' + st.title + '» — tarea ' + task.n + ': ' + task.text, plan: specLib.taskContext(this.project, id, task), skills: [], agent: 'codex', spec: id});
      const after = this.messages.slice(from);
      const failed = after.some(m => (m.role === 'system' && m.kind === 'error') || (m.role === 'verify' && !m.ok));
      if (this.specStop || failed) {
        if (card) { card.current = task.n; card.stopped = true; }
        this.add('system', failed ? 'La tarea ' + task.n + ' no quedó bien: la especificación se pausó. Revisa el resultado y pulsa Continuar.' : 'Especificación pausada.', {kind: 'route'});
        st = specLib.state(this.project, id) || st;
        this.specCard(st, {paused: true});
        return;
      }
      specLib.write(this.project, id, 'tareas', specLib.markTask(specLib.read(this.project, id, 'tareas'), task.n, true));
      st = specLib.state(this.project, id) || st;
    }
  }

  async specOpen(id, which) {
    const st = specLib.state(this.project, id);
    if (!st) return;
    const stage = specLib.FILES[which] ? which : (specLib.FILES[st.stage] ? st.stage : 'tareas');
    await vscode.window.showTextDocument(vscode.Uri.file(path.join(specLib.dir(this.project, id), specLib.FILES[stage])));
  }

  specCancel(id) {
    const st = specLib.state(this.project, id);
    if (!st) return;
    this.specStop = true;
    for (const m of this.messages) if (m.role === 'spec' && m.spec === id) m.active = false;
    this.notice('Especificación cerrada. Sus archivos quedan en .arkon/specs/' + id + ' (puedes retomarla con /spec).');
  }
}

module.exports = SpecFeature;
