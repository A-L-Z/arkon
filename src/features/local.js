'use strict';
const path = require('path');
const {vscode, fs, cfg, lang, t, runProcess, buildEnv} = require('../shared');
const {winResolve, winSpawn} = require('../../lib/util');
const {spawn} = require('child_process');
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

  /** ¿Hay una IA local configurada para trabajar? */
  localReady() { return !!(cfg().get('localModel', '') && llm.PROVIDERS[this.localProvider] && llm.PROVIDERS[this.localProvider].local); }

  /** ¿Hay internet? (consulta DNS rápida a los servicios de Claude y Codex; se recuerda 30 s) */
  async isOnline() {
    if (this._online && Date.now() - this._online.at < 30000) return this._online.ok;
    const forced = cfg().get('localForceOffline', false);
    let ok = !forced;
    if (ok) {
      ok = await new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), 2500);
        require('dns').lookup('api.anthropic.com', err => {
          if (!err) { clearTimeout(timer); return resolve(true); }
          require('dns').lookup('api.openai.com', err2 => { clearTimeout(timer); resolve(!err2); });
        });
      });
    }
    this._online = {ok, at: Date.now()};
    return ok;
  }

  /**
   * ¿Esta tarea la hace la IA local aunque no estés en modo privado?
   * Devuelve el motivo ('sin internet' | 'tarea sencilla') o ''.
   * localUse: auto = solo sin internet o si Claude/Codex no están disponibles · small = además las tareas sencillas · off = nunca.
   */
  async localRouteReason(text, mentions, images) {
    if (this.privateMode || !this.localReady() || (images && images.length)) return '';
    const use = cfg().get('localUse', 'auto');
    if (use === 'off') return '';
    if (!(await this.isOnline())) return 'sin internet';
    if (use === 'small') {
      try { if (require('../../lib/router').classify(text, mentions || []).size === 'small' && !this.isRepeatedProblem(text)) return 'tarea sencilla'; } catch {}
    }
    return '';
  }

  /** ¿Las tareas las hace el agente de Arkon (modelos pequeños) en lugar de Codex --oss? */
  useLocalAgent(job) {
    if (job && job.local) return this.localReady();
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
        tiny: (() => { const b = hardware.modelParams(model); return b > 0 && b <= 3; })(),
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

  /** Comando para instalar Ollama en este sistema (null = solo con el instalador de ollama.com). */
  ollamaInstallCmd() {
    if (process.platform === 'linux') {
      if (fs.existsSync('/etc/arch-release')) return 'sudo pacman -S --needed ollama && sudo systemctl enable --now ollama';
      return 'curl -fsSL https://ollama.com/install.sh | sh';
    }
    if (process.platform === 'darwin') return fs.existsSync('/opt/homebrew/bin/brew') || fs.existsSync('/usr/local/bin/brew') ? 'brew install ollama && brew services start ollama' : null;
    if (process.platform === 'win32') return 'winget install --id Ollama.Ollama -e';
    return null;
  }

  /** En Windows, el PATH del editor no ve un programa recién instalado hasta reiniciar: se busca donde lo deja su instalador. */
  ollamaCmd() {
    if (process.platform === 'win32' && !winResolve('ollama', buildEnv())) {
      const exe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');
      if (fs.existsSync(exe)) return exe;
    }
    return 'ollama';
  }

  async ollamaInstalled() {
    try { const r = await runProcess(this.ollamaCmd(), ['--version'], {timeout: 8000}); return r.code === 0; } catch { return false; }
  }

  /** Arranca Ollama sin pedir contraseña (queda corriendo en segundo plano). */
  startOllama() {
    try {
      if (process.platform === 'darwin' && fs.existsSync('/Applications/Ollama.app')) { spawn('open', ['-a', 'Ollama'], {detached: true, stdio: 'ignore'}).unref(); return true; }
      const opts = {detached: true, stdio: 'ignore', windowsHide: true, env: buildEnv()};
      const child = process.platform === 'win32' ? winSpawn(this.ollamaCmd(), ['serve'], opts) : spawn('ollama', ['serve'], opts);
      child.on('error', () => {});
      child.unref();
      return true;
    } catch { return false; }
  }

  setupStep(text, extra = {}) { this.localSetupState = text ? {text, ...extra} : null; this.push(); }

  /** Espera a que Ollama responda (mientras se instala en la terminal o arranca). */
  async waitOllama(seconds) {
    const until = Date.now() + seconds * 1000;
    const every = Number(cfg().get('localSetupPollMs', 2500));
    while (Date.now() < until) {
      if (this.localSetupCancel) return null;
      const st = await llm.localStatus(this.llmCfg()).catch(() => null);
      if (st && st.ollama.running) return st;
      await new Promise(r => setTimeout(r, every));
    }
    return null;
  }

  /**
   * Preparar IA local, todo en un clic: instala o arranca Ollama, descarga el modelo recomendado
   * para este equipo (programar + autocompletar), lo deja configurado y prueba que responda.
   */
  async localSetup() {
    if (this.localSetupState) { this.notice('Ya se está preparando la IA local.'); return; }
    const hw = await this.hardwareInfo(true);
    if (!hw) { this.notice('No se pudo revisar el equipo.'); return; }
    const rec = hardware.recommend(hw);
    let st = await llm.localStatus(this.llmCfg()).catch(() => null);
    const running = !!(st && st.ollama.running);
    const installed = running || await this.ollamaInstalled();
    const have = new Set(running ? st.ollama.models.map(m => m.name) : []);
    const need = [rec.agent, rec.complete].filter(m => !have.has(m));
    const steps = [];
    if (!installed) steps.push(t('Instalar Ollama (el programa que corre la IA en tu computadora)'));
    else if (!running) steps.push(t('Abrir Ollama'));
    for (const m of need) steps.push(t('Descargar') + ' ' + m + ' (' + (m === rec.agent ? rec.sizes.agent + ', ' + t('para programar') : rec.sizes.complete + ', ' + t('para autocompletar')) + ')');
    steps.push(t('Probar que responda rápido'));
    const ok = await vscode.window.showInformationMessage(t('Tu equipo:') + ' ' + rec.reason + '.\n' + t('Lo ideal para no ponerlo lento (nivel') + ' ' + t(rec.label) + '): ' + rec.agent + '.\n\n' + t('Arkon va a:') + '\n' + steps.map((x, i) => (i + 1) + '. ' + x).join('\n'),
      {modal: true}, 'Preparar todo');
    if (ok !== 'Preparar todo') return;
    this.localSetupCancel = false;
    try {
      // 1) Ollama
      if (!running) {
        if (installed) {
          this.setupStep('Abriendo Ollama…');
          this.startOllama();
          st = await this.waitOllama(40);
          if (!st) throw new Error(t('Ollama está instalado pero no arrancó. Ábrelo tú (en Linux: ollama serve) y vuelve a presionar Preparar IA local.'));
        } else {
          const cmd = this.ollamaInstallCmd();
          if (!cmd) {
            vscode.env.openExternal(vscode.Uri.parse('https://ollama.com/download'));
            this.setupStep('Instala Ollama desde la página que se abrió; Arkon sigue solo cuando esté listo…', {cancel: true});
          } else {
            const term = vscode.window.createTerminal({name: 'Arkon · Ollama'});
            term.show();
            term.sendText(cmd);
            this.setupStep('Instalando Ollama en la terminal (escribe tu contraseña si te la pide). Arkon sigue solo cuando termine…', {cancel: true});
          }
          st = await this.waitOllama(Number(cfg().get('localSetupWaitSec', 900)));
          if (!st && !this.localSetupCancel && await this.ollamaInstalled()) { this.startOllama(); st = await this.waitOllama(40); }
          if (!st) throw new Error(this.localSetupCancel ? '' : t('No se detectó Ollama funcionando. Cuando termine de instalarse, vuelve a presionar Preparar IA local.'));
        }
      }
      // 2) Modelos
      const now = new Set(st.ollama.models.map(m => m.name));
      for (const m of [rec.agent, rec.complete]) {
        if (now.has(m) || this.localSetupCancel) continue;
        this.setupStep('Descargando ' + m + '…');
        await this.modelPull(m);
        const after = await llm.localStatus(this.llmCfg()).catch(() => null);
        if (!after || !after.ollama.models.some(x => x.name === m)) throw new Error(this.localSetupCancel ? '' : t('No se pudo descargar') + ' ' + m + '.');
      }
      if (this.localSetupCancel) throw new Error('');
      // 3) Configurar
      await cfg().update('localProvider', 'ollama', G);
      await cfg().update('localModel', rec.agent, G);
      await cfg().update('autocompleteModel', rec.complete, G);
      if (cfg().get('autocomplete', 'auto') === 'off') await cfg().update('autocomplete', 'auto', G);
      // 4) Probar (y dejarlo cargado para que la primera tarea no espere)
      this.setupStep('Probando ' + rec.agent + '…');
      await this.hardwareInfo();
      let speed = 0, secs = 0;
      try {
        const t0 = Date.now();
        const r = await llm.chatLocal({provider: 'ollama', model: rec.agent, messages: [{role: 'user', content: 'Escribe una función de JavaScript que sume dos números. Solo el código.'}], maxTokens: 80, ollama: this.localOllama(), cfg: this.llmCfg(), timeoutMs: 180000});
        secs = Math.round((Date.now() - t0) / 100) / 10;
        speed = r.speed || 0;
      } catch {}
      this.setupStep('');
      await this.modelsRefresh();
      const speedTxt = speed ? ' · ' + Math.round(speed) + ' ' + t('palabras por segundo') + (speed < 6 ? ' (' + t('lento: usa tareas cortas y menciona el archivo con @') + ')' : '') : secs ? ' · ' + t('primera respuesta en') + ' ' + secs + ' s' : '';
      this.add('system', 'IA local lista: ' + rec.agent + ' para programar y ' + rec.complete + ' para autocompletar' + speedTxt + '. Arkon le da a la IA solo lo necesario, un archivo a la vez, y revisa cada cambio.', {kind: 'route'});
      if (!this.privateMode) this.add('system', cfg().get('localUse', 'auto') === 'off' ? 'La IA local está apagada en Ajustes › Modelos › Cuándo trabaja la IA local.' : 'Claude y Codex siguen haciendo el trabajo; la IA local entra sola cuando no hay internet o no están disponibles' + (cfg().get('localUse', 'auto') === 'small' ? ', y también en tareas sencillas' : '') + '. Puedes cambiarlo en Ajustes › Modelos.', {kind: 'route'});
    } catch (e) {
      this.setupStep('');
      if (e && e.message) this.notice(e.message);
    }
    this.localSetupCancel = false;
    this.push();
  }

  /** Banco de pruebas: cuántas tareas pequeñas resuelve tu IA local con las herramientas de Arkon. */
  async localBench() {
    if (!this.localReady()) { this.notice('Primero prepara la IA local.'); return; }
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    await this.hardwareInfo();
    const provider = this.localProvider, model = cfg().get('localModel', '');
    const ollama = provider === 'ollama' ? this.localOllama() : null;
    const ac = new AbortController();
    this.brainAbort = ac;
    this.state = 'running'; this.startedAt = Date.now(); this.currentTask = 'Prueba de la IA local';
    hardware.busy.local = true;
    try {
      const b = hardware.modelParams(model);
      const r = await require('../../lib/localbench').runBench({
        ctxChars: Math.floor(((ollama && ollama.options.num_ctx) || 8192) * 2.6), tiny: b > 0 && b <= 3,
        cancelled: () => ac.signal.aborted,
        onProgress: text => { this.progress = text; this.post({type: 'progress', text}); },
        ask: (messages, o) => llm.chatLocal({provider, model, messages, schema: o.schema, maxTokens: o.maxTokens, ollama, cfg: this.llmCfg(), signal: ac.signal, timeoutMs: 600000})
      });
      const mins = Math.max(1, Math.round(r.ms / 60000));
      await this.context.globalState.update('arkon.localBench', {model, passed: r.passed, total: r.total, at: Date.now(), mins});
      const failed = r.results.filter(x => !x.ok).map(x => x.title.toLowerCase());
      this.add('system', 'Prueba de la IA local (' + model + '): resolvió ' + r.passed + ' de ' + r.total + ' tareas en ' + mins + ' min.' + (failed.length ? ' Falló en: ' + failed.join(', ') + '.' : ' ¡Todas bien!'), {kind: 'route'});
    } catch (e) { if (!ac.signal.aborted) this.notice('La prueba no pudo terminar: ' + String(e.message || e).slice(0, 200)); }
    hardware.busy.local = false;
    if (this.brainAbort === ac) this.brainAbort = null;
    this.state = 'idle'; this.progress = ''; this.save(); this.push();
  }

  localSetupStop() { this.localSetupCancel = true; this.modelPullCancel && this.modelPullCancel(); this.setupStep(''); }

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
      usingAgent: this.useLocalAgent(),
      localUse: cfg().get('localUse', 'auto'),
      ready: this.localReady(),
      vision: cfg().get('localVisionModel', ''),
      bench: (() => { const b = this.context.globalState.get('arkon.localBench'); return b && b.model === cfg().get('localModel', '') ? b : null; })(),
      setup: this.localSetupState || null
    };
  }

  async setLocalUse(v) { if (['auto', 'small', 'off'].includes(v)) await cfg().update('localUse', v, G); this.push(); }
  async setLocalLight(on) { await cfg().update('localLight', !!on, G); this.push(); }
  async setLocalAgentMode(v) { if (['auto', 'arkon', 'codex'].includes(v)) await cfg().update('localAgent', v, G); this.push(); }
}

module.exports = LocalFeature;
