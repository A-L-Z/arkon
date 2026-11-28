'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Servidores locales: arrancar el proyecto, detectar puertos y abrir localhost.
class ServersFeature {
  // ---------- servidores / localhost ----------
  detectUrls(text) {
    const found = String(text || '').match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)(?::\d+)?[^\s)`'"<>]*/g) || [];
    let changed = false;
    for (const u of found) {
      const url = u.replace('0.0.0.0', 'localhost').replace(/[.,;:]+$/, '');
      const port = Number((/:(\d+)/.exec(url.replace(/^https?:\/\//, '')) || [])[1] || 80);
      if (!this.servers.some(sv => sv.port === port)) { this.servers.push({port, url: url.replace(/\/$/, '')}); changed = true; }
    }
    if (changed) { this.watchServers(); this.push(); }
  }

  async runServers() {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    const scripts = serversLib.detectRunScripts(this.project);
    if (!scripts.length) { this.notice('No encontré un script para arrancar el proyecto (dev, start o serve en package.json).'); return; }
    let chosen = scripts;
    if (scripts.length > 1) {
      const savedIds = this.context.workspaceState.get('arkon.runScripts', null);
      const picks = await vscode.window.showQuickPick(scripts.map(s => ({label: s.label, description: s.command, detail: s.hint, picked: savedIds ? savedIds.includes(s.id) : true, s})),
        {canPickMany: true, placeHolder: 'Qué arrancar (se recordará para este proyecto)'});
      if (!picks || !picks.length) return;
      chosen = picks.map(p => p.s);
      await this.context.workspaceState.update('arkon.runScripts', chosen.map(s => s.id));
    }
    const ports = {...this.context.workspaceState.get('arkon.scriptPorts', {})};
    const running = [], toStart = [];
    for (const s of chosen) {
      const name = 'Arkon · ' + s.label;
      const term = this.serverTerminals.find(t => t.name === name);
      const known = ports[s.id];
      if (known && await serversLib.isOpen(known)) { running.push({s, port: known, own: !!term}); continue; }
      if (term) { term.dispose(); this.serverTerminals = this.serverTerminals.filter(t => t !== term); }
      toStart.push(s);
    }
    for (const r of running) if (!this.servers.some(sv => sv.port === r.port)) this.servers.push({port: r.port, url: 'http://localhost:' + r.port});
    if (running.length) this.add('system', 'Ya estaba corriendo: ' + running.map(r => r.s.label + ' en http://localhost:' + r.port).join(' · ') + '. No se abrió otra copia.', {kind: 'run'});
    if (!toStart.length) { this.watchServers(); this.push(); return; }

    this.add('system', 'Arrancando: ' + toStart.map(s => s.command + (path.relative(this.project, s.cwd) ? ' (' + path.relative(this.project, s.cwd) + ')' : '')).join(' · '), {kind: 'run'});
    // Se arrancan de uno en uno para saber qué puerto es de cada script
    for (const s of toStart) {
      const before = await serversLib.listeningPorts();
      const term = vscode.window.createTerminal({name: 'Arkon · ' + s.label, cwd: s.cwd, env: buildEnv()});
      term.sendText(s.command);
      this.serverTerminals.push(term);
      term.show(true);
      this.push();
      const t0 = Date.now();
      let port = 0;
      while (Date.now() - t0 < 60000 && this.serverTerminals.includes(term)) {
        await new Promise(r => setTimeout(r, 1200));
        const now = await serversLib.listeningPorts();
        const fresh = [...now].filter(p => !before.has(p) && p >= 1024).sort((a, b) => a - b);
        if (fresh.length) { port = fresh[0]; break; }
      }
      if (port) {
        ports[s.id] = port;
        if (!this.servers.some(sv => sv.port === port)) this.servers.push({port, url: 'http://localhost:' + port});
      } else this.notice('No detecté el puerto de ' + s.label + '. Revisa su terminal por si hubo un error.');
      this.push();
    }
    await this.context.workspaceState.update('arkon.scriptPorts', ports);
    if (this.servers.length) this.watchServers();
    this.push();
  }

  watchServers() {
    if (this.serverTimer) return;
    this.serverTimer = setInterval(async () => {
      const alive = [];
      for (const sv of this.servers) if (await serversLib.isOpen(sv.port)) alive.push(sv);
      if (alive.length !== this.servers.length) { this.servers = alive; this.push(); }
      if (!this.servers.length && !this.serverTerminals.length) { clearInterval(this.serverTimer); this.serverTimer = null; }
    }, 8000);
  }

  stopServers() {
    const n = this.serverTerminals.length;
    this.serverTerminals.forEach(t => t.dispose());
    this.serverTerminals = [];
    if (n) this.servers = [];
    if (n) this.notice('Servidores detenidos.');
    else this.notice('Arkon no arrancó ningún servidor. Si lo iniciaste tú, detenlo en su terminal con Ctrl+C.');
    this.push();
  }

  onTerminalClosed(t) {
    const before = this.serverTerminals.length;
    this.serverTerminals = this.serverTerminals.filter(x => x !== t);
    if (before !== this.serverTerminals.length) setTimeout(() => this.watchServers(), 0);
  }

  async openUrl(url, where) {
    if (!/^https?:\/\//.test(url)) return;
    if (where === 'external') await vscode.env.openExternal(vscode.Uri.parse(url));
    else {
      try { await vscode.commands.executeCommand('simpleBrowser.show', url); }
      catch { await vscode.commands.executeCommand('simpleBrowser.api.open', vscode.Uri.parse(url), {viewColumn: vscode.ViewColumn.Beside}); }
    }
  }

}

module.exports = ServersFeature;
