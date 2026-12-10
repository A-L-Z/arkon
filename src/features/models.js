'use strict';
const {vscode, fs, os, cfg, redact, lang, i18n, setupLib} = require('../shared');
const llm = require('../../lib/llm');

const G = vscode.ConfigurationTarget.Global;

// Modelos: IAs locales (Ollama, LM Studio), claves propias (OpenRouter, Gemini, DeepSeek) y modo privado.
class ModelsFeature {
  get privateMode() { return !!cfg().get('privateMode', false); }
  get localProvider() { return cfg().get('localProvider', 'ollama') === 'lmstudio' ? 'lmstudio' : 'ollama'; }
  /** Quién planea y responde: 'claude' o un proveedor de lib/llm. En modo privado, siempre el local. */
  get brain() {
    if (this.privateMode) return this.localProvider;
    const b = cfg().get('brain', 'claude');
    return b === 'claude' || llm.PROVIDERS[b] ? b : 'claude';
  }
  brainModel(provider) {
    if (llm.PROVIDERS[provider] && llm.PROVIDERS[provider].local) return cfg().get('localModel', '');
    return cfg().get('brainModel', '') || (llm.PROVIDERS[provider] || {}).defaultModel || '';
  }
  llmCfg() { return {ollamaUrl: cfg().get('ollamaUrl', '')}; }

  /** Argumentos de Codex para usar un modelo local. Van en TODAS las variantes: en modo privado nada sale a la nube. */
  codexLocalArgs() {
    if (!this.privateMode) return [];
    const model = cfg().get('localModel', '');
    const prov = this.localProvider;
    return ['--oss', ...(prov === 'lmstudio' ? ['--local-provider', 'lmstudio'] : []), ...(model ? ['-m', model] : [])];
  }

  async secretKey(provider) {
    try { return await this.context.secrets.get('arkon.key.' + provider) || ''; } catch { return ''; }
  }
  async refreshKeys() {
    const st = {};
    for (const [id, p] of Object.entries(llm.PROVIDERS)) if (p.key) st[id] = !!(await this.secretKey(id));
    this.keyState = st;
  }

  /** Planear o responder con el proveedor elegido (en lugar de Claude). */
  async brainCall(prompt, opts = {}) {
    const provider = this.brain;
    const model = this.brainModel(provider);
    if (!model) throw new Error(llm.PROVIDERS[provider].local ? 'Elige un modelo local en Ajustes › Modelos (o descarga uno).' : 'Elige un modelo de ' + llm.PROVIDERS[provider].label + ' en Ajustes › Modelos.');
    const key = llm.PROVIDERS[provider].key ? await this.secretKey(provider) : '';
    const system = opts.system || 'Eres el planificador de Arkon. Escribes planes técnicos concretos que otro agente (Codex) ejecutará al pie de la letra. No escribes código completo. Sé breve. Responde en español.';
    const extra = opts.images && opts.images.length ? '\n\n(El usuario adjuntó imágenes; Codex las verá al implementar: ' + opts.images.map(i => i.name || i.path).join(', ') + ')' : '';
    const ac = new AbortController();
    this.brainAbort = ac;
    try {
      const text = redact(prompt + extra + (prompt.includes('LANGUAGE: the user reads English') ? '' : i18n.replyInstruction(lang()))).text;
      const timeoutMs = cfg().get('claudeTimeoutMinutes', 10) * 60000;
      let r;
      if (llm.PROVIDERS[provider].local) {
        // Modelo local: contexto acotado y núcleos libres para que el equipo no se ponga lento
        await this.hardwareInfo();
        const ollama = provider === 'ollama' ? this.localOllama() : null;
        const budget = ollama ? Math.floor(ollama.options.num_ctx * 2.6) : 24000;
        const msg = text.length > budget ? text.slice(0, Math.floor(budget * 0.35)) + '\n…\n' + text.slice(-Math.floor(budget * 0.6)) : text;
        r = await llm.chatLocal({provider, model, messages: [{role: 'system', content: system}, {role: 'user', content: msg}], ollama, cfg: this.llmCfg(), signal: ac.signal, timeoutMs});
      } else r = await llm.chat({provider, model, key, system, prompt: text, cfg: this.llmCfg(), signal: ac.signal, timeoutMs});
      this.logUsage(llm.PROVIDERS[provider].label, {tokens: r.tokens || 0});
      if (!r.text) throw new Error(llm.PROVIDERS[provider].label + ' devolvió una respuesta vacía.');
      return {text: r.text, tokens: 0, cost: 0, provider: llm.PROVIDERS[provider].label + ' · ' + model, apiTokens: r.tokens};
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('Cancelado.');
      if (llm.PROVIDERS[provider].local && /fetch failed|ECONNREFUSED/i.test(String(e.message) + String(e.cause || ''))) throw new Error(llm.PROVIDERS[provider].label + ' no está abierto. Inícialo (en Linux: ollama serve) y vuelve a intentar.');
      throw e;
    } finally { this.brainAbort = null; }
  }

  async modelsRefresh() {
    await this.hardwareInfo();
    try { this.localInfo = await llm.localStatus(this.llmCfg()); } catch { this.localInfo = null; }
    await this.refreshKeys();
    this.push();
  }

  modelsSnapshot() {
    return {
      brain: cfg().get('brain', 'claude'), brainModel: cfg().get('brainModel', ''), privateMode: this.privateMode,
      localProvider: this.localProvider, localModel: cfg().get('localModel', ''),
      local: this.localInfo || null, keys: this.keyState || {}, pull: this.pullState || null,
      providers: Object.entries(llm.PROVIDERS).map(([id, p]) => ({id, label: p.label, local: !!p.local, key: !!p.key, defaultModel: p.defaultModel || ''})),
      recommended: llm.RECOMMENDED
    };
  }

  async setBrain(v) {
    if (v !== 'claude' && !llm.PROVIDERS[v]) return;
    await cfg().update('brain', v, G);
    const p = llm.PROVIDERS[v];
    if (p && p.key && !(await this.secretKey(v))) await this.saveKey(v);
    if (p && p.local) await cfg().update('localProvider', v, G);
    await this.modelsRefresh();
  }
  async setBrainModel(v) { await cfg().update('brainModel', String(v || '').trim(), G); this.push(); }
  async setLocalModel(v) { if (!v || llm.validModel(v)) await cfg().update('localModel', String(v || ''), G); this.push(); }

  async saveKey(provider) {
    const p = llm.PROVIDERS[provider];
    if (!p || !p.key) return;
    // Linux sin llavero: el editor guardaría la clave con una protección débil
    if (process.platform === 'linux') {
      const k = await setupLib.keyring().catch(() => ({ok: true}));
      if (!k.ok && !k.unknown) {
        const go = await vscode.window.showWarningMessage('No hay un llavero del sistema activo, así que la clave quedaría guardada con una protección débil. ' + setupLib.keyringHelp(), {modal: true}, 'Guardar de todos modos', 'Activar llavero');
        if (go === 'Activar llavero') { await this.doAction('installKeyring', {}); return; }
        if (go !== 'Guardar de todos modos') return;
      }
    }
    const pick = await vscode.window.showInputBox({prompt: 'Clave de API de ' + p.label + ' (se guarda cifrada en tu computadora)', password: true, ignoreFocusOut: true, placeHolder: 'Pégala aquí · consíguela en ' + p.keyUrl});
    if (!pick) return;
    await this.context.secrets.store('arkon.key.' + provider, pick.trim());
    await this.refreshKeys();
    this.push();
    vscode.window.showInformationMessage('Arkon: clave de ' + p.label + ' guardada en el almacén seguro del editor.');
  }
  async deleteKey(provider) {
    try { await this.context.secrets.delete('arkon.key.' + provider); } catch {}
    await this.refreshKeys();
    this.push();
  }

  async setPrivate(on) {
    if (on) {
      if (!this.localInfo) this.localInfo = await llm.localStatus(this.llmCfg()).catch(() => null);
      const info = this.localInfo && this.localInfo[this.localProvider];
      if (!info || !info.running) {
        const go = await vscode.window.showWarningMessage('Para el modo privado necesitas ' + llm.PROVIDERS[this.localProvider].label + ' abierto y al menos un modelo descargado.', 'Instalar Ollama', 'Cancelar');
        if (go === 'Instalar Ollama') await this.installOllama();
        return;
      }
      if (!cfg().get('localModel', '') && info.models.length) await cfg().update('localModel', info.models[0].name, G);
      if (!cfg().get('localModel', '')) { this.notice('Descarga un modelo primero (Ajustes › Modelos › Descargar).'); return; }
    }
    await cfg().update('privateMode', !!on, G);
    this.add('system', on
      ? 'Modo privado activado: Arkon planea, responde y programa con ' + cfg().get('localModel', '') + ' en tu computadora. Nada sale a internet (Claude y Grok quedan en pausa).'
      : 'Modo privado desactivado: vuelven Claude, Codex en la nube y los ayudantes.', {kind: 'route'});
    this.push();
  }

  async installOllama() {
    const isArch = fs.existsSync('/etc/arch-release');
    if (process.platform === 'linux') {
      const cmd = isArch ? 'sudo pacman -S --needed ollama && sudo systemctl enable --now ollama' : 'curl -fsSL https://ollama.com/install.sh | sh';
      const ok = await vscode.window.showInformationMessage('Arkon abrirá una terminal con este comando (te pedirá tu contraseña):\n' + cmd, {modal: true}, 'Abrir terminal');
      if (ok !== 'Abrir terminal') return;
      const t = vscode.window.createTerminal({name: 'Arkon · Ollama'});
      t.show(); t.sendText(cmd);
    } else vscode.env.openExternal(vscode.Uri.parse('https://ollama.com/download'));
  }

  /** Descarga un modelo de Ollama con progreso en el panel. */
  async modelPull(name) {
    if (!name) {
      const pick = await vscode.window.showQuickPick([
        ...llm.RECOMMENDED.map(r => ({label: r.name, description: r.size, detail: r.use, name: r.name})),
        {label: 'Otro…', detail: 'Escribe el nombre de cualquier modelo de ollama.com/library', name: ''}
      ], {placeHolder: 'Modelo para descargar con Ollama'});
      if (!pick) return;
      name = pick.name || await vscode.window.showInputBox({prompt: 'Nombre del modelo', placeHolder: 'p. ej. qwen2.5-coder:7b', validateInput: v => llm.validModel(v) ? null : 'Nombre no válido'});
      if (!name) return;
    }
    if (this.pullState && this.pullState.active) { this.notice('Ya hay una descarga en curso.'); return; }
    const ac = new AbortController();
    this.pullAbort = ac;
    this.pullState = {active: true, name, status: 'Conectando…', pct: 0};
    this.push();
    let lastPush = 0;
    try {
      await llm.ollamaPull(name, {cfg: this.llmCfg(), signal: ac.signal, onProgress: ({status, pct}) => {
        this.pullState = {active: true, name, status, pct: pct === null ? this.pullState.pct : pct};
        if (Date.now() - lastPush > 400) { lastPush = Date.now(); this.push(); }
      }});
      this.pullState = null;
      if (!cfg().get('localModel', '')) await cfg().update('localModel', name, G);
      vscode.window.showInformationMessage('Arkon: modelo ' + name + ' listo.');
    } catch (e) {
      this.pullState = null;
      if (e.name !== 'AbortError') this.notice('No se pudo descargar ' + name + ': ' + String(e.message || e).replace(/fetch failed/, 'Ollama no está abierto').slice(0, 200));
    }
    this.pullAbort = null;
    await this.modelsRefresh();
  }
  modelPullCancel() { if (this.pullAbort) this.pullAbort.abort(); }
}

module.exports = ModelsFeature;
