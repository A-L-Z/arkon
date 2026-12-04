'use strict';
const {vscode, fs, os, path, crypto, cfg, ctx} = require('../shared');
const wt = require('../../lib/worktree');
const {runProcess, stripAnsi, killTree} = require('../../lib/util');

const MAX_PARALLEL = 3;

// Tareas en paralelo: Codex trabaja en una copia aparte del proyecto mientras tú sigues con otra cosa.
class ParallelFeature {
  get parallelRunning() { return this.messages.filter(m => m.role === 'paralela' && m.status === 'running').length; }

  async runParallel(text) {
    text = String(text || '').trim();
    if (!text) { this.notice('Escribe la tarea: /paralelo agrega la página de contacto'); return; }
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    if (this.parallelRunning >= MAX_PARALLEL) { this.notice('Ya hay ' + MAX_PARALLEL + ' tareas en paralelo. Espera a que termine una.'); return; }
    const id = crypto.randomBytes(3).toString('hex');
    let w;
    try { w = await wt.create(this.project, id); }
    catch (e) {
      this.notice(/not a git repository|no es un repositorio/i.test(e.message) ? 'Las tareas en paralelo necesitan que el proyecto use Git. Inicialízalo con /commit o desde el panel de Git.' : 'No se pudo preparar la copia en paralelo: ' + e.message.slice(0, 300));
      return;
    }
    const msg = this.add('paralela', '', {pid: id, task: text, status: 'running', dir: w.dir, branch: w.branch, base: w.base, top: w.top, dirty: w.dirty, started: Date.now()});
    this.execParallel(msg).catch(e => { msg.status = 'error'; msg.error = String(e.message || e).slice(0, 400); this.save(); this.push(); });
  }

  async execParallel(msg) {
    const c = cfg();
    const lastFile = path.join(os.tmpdir(), 'arkon-par-' + msg.pid + '.md');
    const args = this.codexArgs(lastFile, [])[0];
    const prompt = this.buildCodexPrompt({task: msg.task, images: [], cwd: msg.dir});
    this.parallelProcs = this.parallelProcs || new Map();
    const t0 = Date.now();
    let r;
    try {
      r = await runProcess(c.get('codexCommand', 'codex'), args, {cwd: msg.dir, input: prompt, timeout: c.get('codexTimeoutMinutes', 30) * 60000,
        onSpawn: ch => this.parallelProcs.set(msg.pid, ch), onExit: () => this.parallelProcs.delete(msg.pid)});
    } catch (e) { r = {code: -1, stdout: '', stderr: String(e.message || e)}; }
    const m = this.messages.find(x => x.id === msg.id) || msg;
    if (m.status !== 'running') { try { fs.rmSync(lastFile, {force: true}); } catch {} return; } // se detuvo
    let last = '';
    try { last = fs.readFileSync(lastFile, 'utf8').trim(); } catch {}
    try { fs.rmSync(lastFile, {force: true}); } catch {}
    const tok = /tokens used[:\s]*\n?\s*([\d,.]+)/i.exec(stripAnsi(r.stderr + '\n' + r.stdout));
    this.logUsage(this.privateMode ? 'Codex (local)' : 'Codex', {tokens: tok ? Number(tok[1].replace(/[,.]/g, '')) : 0, ms: Date.now() - t0});
    m.ended = Date.now();
    m.result = (last || stripAnsi(r.stdout).trim()).slice(0, 4000);
    try { m.files = await wt.changes(m.dir, m.base); } catch { m.files = []; }
    if (r.code !== 0 && !m.files.length) { m.status = 'error'; m.error = r.timedOut ? 'Tiempo agotado.' : stripAnsi(r.stderr || r.stdout).trim().slice(-500); }
    else m.status = 'done';
    this.save(); this.push();
    this.notifyPhone(m.status === 'done' ? 'parallel' : 'error', m.task, (m.ended - m.started) / 1000).catch(() => {});
    if (m.status === 'done') {
      vscode.window.showInformationMessage('Arkon: terminó la tarea en paralelo «' + m.task.slice(0, 60) + '» (' + m.files.length + ' archivos).', 'Ver').then(v => { if (v) vscode.commands.executeCommand('workbench.view.extension.arkon'); });
    }
  }

  async parallelStop(msgId) {
    const m = this.msg(msgId);
    if (!m || m.status !== 'running') return;
    m.status = 'stopped';
    const ch = this.parallelProcs && this.parallelProcs.get(m.pid);
    if (ch) killTree(ch, 'SIGTERM');
    await wt.remove(m.top, m.dir, m.branch);
    this.save(); this.push();
  }

  async parallelDiff(msgId) {
    const m = this.msg(msgId);
    if (!m || !fs.existsSync(m.dir)) return;
    const d = await wt.diff(m.dir, m.base);
    const doc = await vscode.workspace.openTextDocument({language: 'diff', content: d || '(sin cambios)'});
    await vscode.window.showTextDocument(doc, {preview: true});
  }

  /** Lleva los cambios al proyecto como cambios normales: aparecen en la revisión y se pueden deshacer. */
  async parallelApply(msgId) {
    const m = this.msg(msgId);
    if (!m || m.status !== 'done') return;
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso para aplicar estos cambios.'); return; }
    let base = null;
    try { base = await this.checkpoints.snapshot('antes de aplicar la tarea en paralelo: ' + m.task.slice(0, 60)); } catch {}
    const r = await wt.apply(m.top, m.dir, m.base);
    if (!r.applied && !r.empty) {
      this.add('system', 'No se pudieron aplicar los cambios de «' + m.task.slice(0, 80) + '» porque chocan con cambios del proyecto. ' + (r.conflicts && r.conflicts.length ? 'Detalle: ' + r.conflicts.join(' · ') : r.error || ''), {kind: 'error'});
      this.push();
      return;
    }
    m.status = 'applied';
    await wt.remove(m.top, m.dir, m.branch);
    if (base) {
      const files = await this.checkpoints.changes(base);
      if (files.length) {
        const add = files.reduce((a, f) => a + f.add, 0), del = files.reduce((a, f) => a + f.del, 0);
        this.add('changes', '', {base, files, status: 'pending', task: m.task, add, del});
        this.mapRecord(m.task, files, base);
        ctx.appendMemory(this.memoryFile, new Date().toISOString().slice(0, 10) + ' · (paralela) ' + m.task.slice(0, 120) + ' → ' + files.slice(0, 8).map(f => f.path).join(', '));
      }
    }
    if (r.conflicted) this.notice('Se aplicaron los cambios, pero algunos archivos quedaron con marcas de conflicto (<<<<<<<). Revísalos.');
    await this.refreshMarks();
    this.refreshGit();
    this.save(); this.push();
  }

  async parallelDiscard(msgId) {
    const m = this.msg(msgId);
    if (!m || !['done', 'error', 'stopped'].includes(m.status)) return;
    await wt.remove(m.top, m.dir, m.branch);
    m.status = 'discarded';
    this.save(); this.push();
  }

  /** Al cargar el proyecto: las tareas que seguían corriendo cuando se cerró el editor quedan como interrumpidas. */
  fixStaleParallel() {
    for (const m of this.messages) {
      if (m.role === 'paralela' && m.status === 'running' && !(this.parallelProcs && this.parallelProcs.has(m.pid))) {
        m.status = fs.existsSync(m.dir) ? 'done' : 'error';
        if (m.status === 'error') m.error = 'Se interrumpió al cerrar el editor.';
        else m.result = (m.result || '') + '\n(Se interrumpió al cerrar el editor; puede estar incompleta.)';
      }
    }
  }
}

module.exports = ParallelFeature;
