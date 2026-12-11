'use strict';
const {vscode, cfg, lang} = require('../shared');
const llm = require('../../lib/llm');
const hardware = require('../../lib/hardware');
const localAgent = require('../../lib/localagent');

const G = vscode.ConfigurationTarget.Global;

// IA local ligera: Arkon detecta el equipo, recomienda el modelo que cabe sin trabarlo,
// y con modelos pequeños usa su propio agente paso a paso en lugar de Codex.
class LocalFeature {
  async hardwareInfo(force) {
    if (!this.hw || force) {
      try { this.hw = force ? await hardware.detect() : await hardware.cached(); } catch { this.hw = null; }
    }
    return this.hw;
  }

  /** Opciones de Ollama para no saturar el equipo (modo ligero). */
  localOllama() {
    const light = cfg().get('localLight', true) !== false;
    const ctxSet = Number(cfg().get('localContext', 0)) || 0;
    if (!this.hw) return {options: {}, keep_alive: light ? '3m' : '15m'};
    let freeGB;
    try { freeGB = require('os').freemem() / 1024 ** 3; } catch {}
    return hardware.ollamaOptions(this.hw, {light, ctx: ctxSet || undefined, freeGB});
  }

  /** ¿Las tareas las hace el agente de Arkon (modelos pequeños) en lugar de Codex --oss? */
  useLocalAgent() {
    if (!this.privateMode) return false;
    const mode = cfg().get('localAgent', 'auto');
    if (mode === 'arkon') return true;
    if (mode === 'codex') return false;
    const model = String(cfg().get('localModel', '') || '');
    if (/gpt-oss/i.test(model)) return false; // el modelo para el que Codex está hecho
    const b = hardware.modelParams(model);
    return !b || b < 20;
  }

  /** Una ejecución del agente local. Devuelve {result, error, tokens} como codexOnce. */
  async localAgentOnce(job, token) {
    await this.hardwareInfo();
    const provider = this.localProvider;
    const model = cfg().get('localModel', '');
    const ollama = provider === 'ollama' ? this.localOllama() : null;
    const ac = new AbortController();
    this.brainAbort = ac;
    const ctxTokens = (ollama && ollama.options.num_ctx) || 8192;
    // Candidatos: lo que encuentra el índice del proyecto para la tarea (o el error)
    const candidates = [];
    try {
      const ix = this.projectIndex;
      if (ix) {
        ix.update();
        for (const h of ix.search((job.verifyFailure || '') + ' ' + job.task, 10)) {
          if (candidates.some(c => c.file === h.file)) continue;
          candidates.push({file: h.file, symbols: h.symbol ? [h.symbol] : [], snippet: ix.snippet({...h, end: Math.min(h.end, h.start + 5)}, 6)});
        }
      }
    } catch {}
    // Vecinos en el mapa del primer archivo (lo que importa o lo que lo usa)
    try {
      const g = this.projectGraph;
      if (g && candidates.length) {
        g.update();
        const v = g.view();
        const first = candidates[0].file;
        for (const [from, to] of (v.edges || []).filter(e => e[0] === first || e[1] === first).slice(0, 4)) {
          const other = from === first ? to : from;
          if (other && !candidates.some(c => c.file === other)) candidates.push({file: other, symbols: []});
        }
      }
    } catch {}
    const previous = this.lastLocal && this.lastLocal.project === this.project && Date.now() - this.lastLocal.at < 45 * 60000 && this.isFollowUp(job.task) ? this.lastLocal : null;
    const t0 = Date.now();
    hardware.busy.local = true;
    try {
      const out = await localAgent.run({
        root: job.cwd || this.project,
        task: job.task,
        context: [job.plan, job.mentionsText].filter(Boolean).join('\n\n'),
        rules: this.qualityContext(job, job.cwd || this.project),
        failure: job.verifyFailure || '',
        previous,
        candidates,
        ctxChars: Math.floor(ctxTokens * 2.6),
        maxAttempts: cfg().get('localAttempts', 3),
        english: lang() === 'en',
        cancelled: () => token !== this.runId || ac.signal.aborted,
        onProgress: text => { this.progress = text; this.post({type: 'progress', text}); },
        ask: (messages, o) => llm.chatLocal({provider, model, messages, schema: o.schema, maxTokens: o.maxTokens, ollama, cfg: this.llmCfg(), signal: ac.signal,
          timeoutMs: cfg().get('codexTimeoutMinutes', 30) * 60000})
      });
      if (out.changed.length) this.lastLocal = {project: this.project, task: job.task, files: out.changed, at: Date.now()};
      return {result: out.result + '\n\n_' + model + ' · ' + Math.round((Date.now() - t0) / 1000) + ' s_', error: out.error, tokens: out.tokens};
    } catch (e) {
      if (e.name === 'AbortError' || ac.signal.aborted) return {result: '', error: null, tokens: 0};
      const msg = String(e.message || e) + String(e.cause || '');
      if (/fetch failed|ECONNREFUSED/i.test(msg)) return {result: '', error: new Error(llm.PROVIDERS[provider].label + ' no está abierto. Inícialo (en Linux: ollama serve) y vuelve a intentar.'), tokens: 0};
      if (/not found|pull/i.test(msg) && /model/i.test(msg)) return {result: '', error: new Error('El modelo ' + model + ' no está descargado. Ve a Ajustes › Modelos › Preparar IA local.'), tokens: 0};
      return {result: '', error: e, tokens: 0};
    } finally { hardware.busy.local = false; if (this.brainAbort === ac) this.brainAbort = null; }
  }

  /** Descarga lo recomendado para este equipo y deja todo listo para el modo privado. */
  async localSetup() {
    const hw = await this.hardwareInfo(true);
    if (!hw) { this.notice('No se pudo revisar el equipo.'); return; }
    const rec = hardware.recommend(hw);
    if (!this.localInfo) this.localInfo = await llm.localStatus(this.llmCfg()).catch(() => null);
    if (!this.localInfo || !this.localInfo.ollama.running) {
      const go = await vscode.window.showWarningMessage('Para la IA local necesitas Ollama abierto.', 'Instalar Ollama', 'Cancelar');
      if (go === 'Instalar Ollama') await this.installOllama();
      return;
    }
    const have = new Set(this.localInfo.ollama.models.map(m => m.name));
    const need = [rec.agent, rec.complete].filter(m => !have.has(m));
    const msg = 'Tu equipo: ' + rec.reason + '.\nRecomendado (nivel ' + rec.label + '):\n• ' + rec.agent + ' (' + rec.sizes.agent + ') para programar\n• ' + rec.complete + ' (' + rec.sizes.complete + ') para autocompletar' +
      (need.length ? '\n\nSe descargará: ' + need.join(', ') + '.' : '\n\nYa los tienes descargados.');
    const ok = await vscode.window.showInformationMessage(msg, {modal: true}, need.length ? 'Descargar y usar' : 'Usar estos modelos');
    if (!ok) return;
    for (const m of need) {
      await this.modelPull(m);
      const st = await llm.localStatus(this.llmCfg()).catch(() => null);
      if (!st || !st.ollama.models.some(x => x.name === m)) return; // falló o se canceló
    }
    await cfg().update('localProvider', 'ollama', G);
    await cfg().update('localModel', rec.agent, G);
    await cfg().update('autocompleteModel', rec.complete, G);
    await this.modelsRefresh();
    const priv = this.privateMode ? null : await vscode.window.showInformationMessage('Listo. ¿Activar el modo privado para programar solo con la IA local?', 'Activar', 'Ahora no');
    if (priv === 'Activar') await this.setPrivate(true);
  }

  localSnapshot() {
    if (!this.hw) return null;
    const rec = hardware.recommend(this.hw);
    const model = cfg().get('localModel', '');
    const b = hardware.modelParams(model);
    const recB = hardware.modelParams(rec.agent);
    return {
      reason: rec.reason, tier: rec.label, agent: rec.agent, complete: rec.complete, sizes: rec.sizes,
      heavy: !!(model && b && recB && b > recB), // el modelo elegido es más grande de lo que conviene
      light: cfg().get('localLight', true) !== false,
      agentMode: cfg().get('localAgent', 'auto'),
      usingAgent: this.useLocalAgent()
    };
  }

  async setLocalLight(on) { await cfg().update('localLight', !!on, G); this.push(); }
  async setLocalAgentMode(v) { if (['auto', 'arkon', 'codex'].includes(v)) await cfg().update('localAgent', v, G); this.push(); }
}

module.exports = LocalFeature;
