'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Procesos en curso, atajos desde el editor y botón de detener.
class ProcessFeature {
  // ---------- atajos desde el editor ----------
  insertMention(value) {
    vscode.commands.executeCommand('workbench.view.extension.arkon');
    this.activeView = 'chat';
    this.push();
    setTimeout(() => this.post({type: 'insert', text: '@' + value + ' '}), 300);
  }

  async fixDiagnostic(uri, d) {
    if (!this.project) { this.syncProject(); }
    if (!uri || !d) return;
    await vscode.commands.executeCommand('workbench.view.extension.arkon');
    this.activeView = 'chat';
    if (this.state !== 'idle') { this.notice('Hay una tarea en curso. Termínala antes de arreglar otro error.'); return; }
    const rel = path.relative(this.project, uri.fsPath).replace(/\\/g, '/');
    let lines = [];
    try { lines = fs.readFileSync(uri.fsPath, 'utf8').split('\n'); } catch {}
    const a = Math.max(0, d.line - 15), b = Math.min(lines.length - 1, (d.endLine || d.line) + 15);
    const snippet = lines.slice(a, b + 1).map((l, i) => (a + i + 1) + '| ' + l).join('\n');
    const task = 'Arregla este error en ' + rel + ':' + (d.line + 1) + ' — ' + d.message.split('\n')[0];
    this.add('user', task);
    const fixAgent = this.agentFor('smallTaskAgent');
    this.route = {size: 'small', label: 'Error puntual → ' + ((agentsLib.find(cfg(), fixAgent) || {name: 'Codex'}).name) + ' directo'};
    this.add('system', this.route.label, {kind: 'route'});
    await this.runCodex({task, plan: null, skills: [], agent: fixAgent, mentionsText: '### ' + rel + ' (líneas ' + (a + 1) + '–' + (b + 1) + ')\n' + snippet + (d.source ? '\nOrigen del error: ' + d.source : '')});
  }

  /** Lanza un proceso registrado como "activo" para que Detener pueda terminarlo. */
  spawnTracked(command, args, timeout, input, env, progress) {
    let child;
    const onLine = s => {
      const lines = stripAnsi(s).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (lines.length) this.setProgress(lines[lines.length - 1]);
    };
    return runProcess(command, args, {
      cwd: this.project, env: env || buildEnv(), timeout, input,
      onSpawn: ch => { child = ch; this.process = ch; this.procs.add(ch); },
      onExit: () => { this.procs.delete(child); if (this.process === child) this.process = null; },
      onStderr: progress ? onLine : undefined
    }).catch(e => { throw new Error('No se pudo iniciar "' + command + '": ' + e.message + '. Usa "Probar Claude y Codex" o indica la ruta completa en Ajustes › duoAI.'); });
  }

  setProgress(line) {
    const clean = line.replace(/\s+/g, ' ').trim();
    if (!clean || clean === this.progress) return;
    this.progress = clean.slice(0, 160);
    const now = Date.now();
    if (now - (this.lastProgressPost || 0) < 250) return;
    this.lastProgressPost = now;
    this.post({type: 'progress', text: this.progress});
  }

  stop(report = false) {
    const wasBusy = this.busy;
    this.runId++;
    const all = new Set([...this.procs, ...(this.process ? [this.process] : [])]);
    this.process = null; this.procs.clear();
    if (this.brainAbort) { try { this.brainAbort.abort(); } catch {} }
    for (const child of all) {
      killTree(child, 'SIGTERM');
      setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child, 'SIGKILL'); }, 2000).unref?.();
    }
    this.state = 'idle'; this.pending = null; this.paused = false; this.progress = '';
    if (report && this.queue.length) this.queuePaused = true;
    if (report) this.notice(wasBusy ? 'Proceso detenido. Si Codex ya había cambiado archivos, puedes deshacerlos con "deshaz".' : 'No había ningún proceso en ejecución.');
    else { this.persist(); this.push(); }
  }

}

module.exports = ProcessFeature;
