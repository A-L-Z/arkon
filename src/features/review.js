'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Revisión de cambios: diff, aceptar/deshacer por archivo y por bloque, marcas en el editor.
class ReviewFeature {
  // ---------- cambios: diff, aceptar, deshacer ----------
  changesMsg(msgId) {
    const m = this.msg(msgId);
    if (!m || m.role !== 'changes') throw new Error('No se encontraron esos cambios.');
    return m;
  }
  baseUri(base, rel) {
    return vscode.Uri.from({scheme: BASE_SCHEME, path: '/' + rel, query: 'base=' + base + '&key=' + this.key});
  }
  async baseContent(uri) {
    const q = new URLSearchParams(uri.query);
    const base = q.get('base');
    if (!base || base === 'empty' || q.get('key') !== this.key) return '';
    return this.checkpoints.baseContent(base, uri.path.replace(/^\//, ''));
  }
  /** Ruta absoluta de un archivo del proyecto, o null si la ruta intenta salir de él. */
  projectPath(rel) {
    if (!this.project || typeof rel !== 'string' || !rel) return null;
    const full = path.resolve(this.project, rel);
    return mentionsLib.inside(this.project, full) ? full : null;
  }
  async openDiff(msgId, rel) {
    if (!this.projectPath(rel)) return;
    const m = this.changesMsg(msgId);
    const f = m.files.find(x => x.path === rel) || {path: rel, status: 'M'};
    const right = f.status === 'D' ? this.baseUri('empty', rel) : vscode.Uri.file(path.join(this.project, rel));
    const left = f.status === 'A' ? this.baseUri('empty', rel) : this.baseUri(m.base, rel);
    await vscode.commands.executeCommand('vscode.diff', left, right, path.basename(rel) + ' — cambios de Codex', {preview: true});
  }
  async openFile(rel) {
    const full = this.projectPath(rel);
    if (!full) return;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(full));
    await vscode.window.showTextDocument(doc, {preview: true});
  }
  acceptFile(msgId, rel) {
    const m = this.changesMsg(msgId);
    m.accepted = Array.from(new Set([...(m.accepted || []), rel]));
    if (m.files.every(f => m.accepted.includes(f.path))) m.status = 'accepted';
    this.save(); this.refreshMarks();
  }
  async revertFile(msgId, rel) {
    const m = this.changesMsg(msgId);
    const f = m.files.find(x => x.path === rel);
    if (!f) return;
    await this.checkpoints.revertFile(m.base, f);
    m.reverted = Array.from(new Set([...(m.reverted || []), rel]));
    if (m.files.every(x => (m.reverted || []).includes(x.path))) m.status = 'reverted';
    else if (m.files.every(x => (m.reverted || []).includes(x.path) || (m.accepted || []).includes(x.path))) m.status = 'accepted';
    this.save(); await this.refreshMarks();
  }
  acceptAll(msgId) {
    const m = this.changesMsg(msgId);
    m.status = 'accepted';
    this.save(); this.refreshMarks();
  }
  async revertAll(msgId) {
    const m = this.changesMsg(msgId);
    const todo = m.files.filter(f => !(m.reverted || []).includes(f.path));
    await this.checkpoints.revertAll(m.base, todo);
    m.reverted = m.files.map(f => f.path);
    m.status = 'reverted';
    this.notice('Cambios deshechos: ' + todo.length + (todo.length === 1 ? ' archivo restaurado.' : ' archivos restaurados.'));
    await this.refreshMarks();
    this.refreshGit();
  }

  /** Recalcula las marcas por bloque para los cambios pendientes de revisar. */
  async refreshMarks() {
    this.fileMarks.clear();
    const pending = this.messages.filter(m => m.role === 'changes' && m.status === 'pending');
    for (const m of pending) {
      for (const f of m.files) {
        if (f.binary || f.status === 'D' || (m.reverted || []).includes(f.path) || (m.accepted || []).includes(f.path)) continue;
        try {
          const accepted = new Set(((m.acceptedHunks || {})[f.path]) || []);
          const hunks = (await this.checkpoints.hunks(m.base, f.path)).filter(h => !accepted.has(h.sig));
          if (!hunks.length) continue;
          this.fileMarks.set(path.join(this.project, f.path), {msgId: m.id, rel: f.path, add: f.add, del: f.del, status: f.status,
            hunks: hunks.map(h => ({sig: h.sig, start: h.start, end: h.end, deletion: h.deletion}))});
        } catch {}
      }
    }
    this.decorate();
    this.lensEmitter.fire();
  }
  decorate() {
    for (const ed of vscode.window.visibleTextEditors) {
      const mark = this.fileMarks.get(ed.document.uri.fsPath);
      const last = Math.max(0, ed.document.lineCount - 1);
      const hs = mark ? mark.hunks : [];
      ed.setDecorations(deco.added, hs.filter(h => !h.deletion).map(h => new vscode.Range(Math.min(h.start, last), 0, Math.min(h.end, last), 0)));
      ed.setDecorations(deco.removed, hs.filter(h => h.deletion).map(h => new vscode.Range(Math.min(h.start, last), 0, Math.min(h.start, last), 0)));
    }
  }
  onEdit(e) {
    if (this.dictating && e.document.uri.fsPath === this.dictationFile) {
      this.post({type: 'dictationLive', text: e.document.getText()});
      return;
    }
    // Si el usuario edita el archivo, las marcas dejan de ser fiables: se recalculan al guardar.
    if (e.contentChanges.length && this.fileMarks.has(e.document.uri.fsPath) && !e.document.isDirty) this.refreshMarks();
  }
  codeLenses(doc) {
    if (doc.uri.fsPath === this.dictationFile) {
      const r0 = new vscode.Range(0, 0, 0, 0);
      return [new vscode.CodeLens(r0, {title: 'Enviar a Arkon (Ctrl+Enter)', command: 'arkon.dictationSend'}), new vscode.CodeLens(r0, {title: 'Cancelar', command: 'arkon.dictationCancel'})];
    }
    const mark = this.fileMarks.get(doc.uri.fsPath);
    if (!mark) return [];
    const r = new vscode.Range(0, 0, 0, 0);
    const out = [
      new vscode.CodeLens(r, {title: 'Arkon: ' + mark.hunks.length + (mark.hunks.length === 1 ? ' bloque' : ' bloques') + ' · +' + mark.add + ' −' + mark.del, command: 'arkon.lensDiff', arguments: [mark.msgId, mark.rel]}),
      new vscode.CodeLens(r, {title: 'Ver cambios', command: 'arkon.lensDiff', arguments: [mark.msgId, mark.rel]}),
      new vscode.CodeLens(r, {title: 'Aceptar todo el archivo', command: 'arkon.lensAccept', arguments: [mark.msgId, mark.rel]}),
      new vscode.CodeLens(r, {title: 'Deshacer todo el archivo', command: 'arkon.lensRevert', arguments: [mark.msgId, mark.rel]})
    ];
    // Por bloque (solo en archivos modificados; un archivo nuevo es un único bloque)
    if (mark.status !== 'A' && mark.hunks.length > 1) {
      const last = Math.max(0, doc.lineCount - 1);
      for (const h of mark.hunks) {
        const line = Math.min(h.start, last);
        const hr = new vscode.Range(line, 0, line, 0);
        out.push(new vscode.CodeLens(hr, {title: 'Aceptar bloque', command: 'arkon.hunkAccept', arguments: [mark.msgId, mark.rel, h.sig]}));
        out.push(new vscode.CodeLens(hr, {title: 'Deshacer bloque', command: 'arkon.hunkRevert', arguments: [mark.msgId, mark.rel, h.sig]}));
      }
    }
    return out;
  }
  async acceptHunk(msgId, rel, sig) {
    const m = this.changesMsg(msgId);
    m.acceptedHunks = m.acceptedHunks || {};
    m.acceptedHunks[rel] = Array.from(new Set([...(m.acceptedHunks[rel] || []), sig]));
    const left = (await this.checkpoints.hunks(m.base, rel)).filter(h => !m.acceptedHunks[rel].includes(h.sig));
    if (!left.length) { this.acceptFile(msgId, rel); return; }
    this.save(); await this.refreshMarks();
  }
  async revertHunk(msgId, rel, sig) {
    const m = this.changesMsg(msgId);
    const ok = await this.checkpoints.revertHunk(m.base, rel, sig);
    if (!ok) { vscode.window.showWarningMessage('Arkon: ese bloque ya no coincide con el archivo (¿lo editaste?). Usa "Deshacer todo el archivo".'); return; }
    // Recalcula los números del archivo
    const now = (await this.checkpoints.changes(m.base)).find(f => f.path === rel);
    const f = m.files.find(x => x.path === rel);
    if (f) { if (now) { f.add = now.add; f.del = now.del; } else { m.reverted = Array.from(new Set([...(m.reverted || []), rel])); } }
    m.add = m.files.filter(x => !(m.reverted || []).includes(x.path)).reduce((a, x) => a + x.add, 0);
    m.del = m.files.filter(x => !(m.reverted || []).includes(x.path)).reduce((a, x) => a + x.del, 0);
    if (m.files.every(x => (m.reverted || []).includes(x.path))) m.status = 'reverted';
    this.save(); await this.refreshMarks();
  }

  /** Selector nativo de archivos del proyecto: búsqueda difusa y selección múltiple. Inserta las menciones en el chat. */
}

module.exports = ReviewFeature;
