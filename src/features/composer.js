'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// Compositor: selector de archivos (@) y dictado por voz.
class ComposerFeature {
  async pickFiles() {
    if (!this.project) return;
    const files = mentionsLib.projectFiles(this.project);
    const dirs = new Set();
    files.forEach(f => { const p = f.split('/'); for (let k = 1; k < p.length; k++) dirs.add(p.slice(0, k).join('/')); });
    const items = [
      ...[...dirs].sort().map(d => ({label: '$(folder) ' + d.slice(d.lastIndexOf('/') + 1), description: d, value: d + '/'})),
      ...files.map(f => ({label: '$(file) ' + f.slice(f.lastIndexOf('/') + 1), description: f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '', value: f}))
    ];
    const picked = await vscode.window.showQuickPick(items, {canPickMany: true, matchOnDescription: true, placeHolder: 'Busca archivos o carpetas del proyecto (puedes elegir varios)'});
    if (!picked || !picked.length) return;
    await vscode.commands.executeCommand('workbench.view.extension.arkon');
    setTimeout(() => this.post({type: 'insert', text: picked.map(x => '@' + x.value).join(' ') + ' '}), 200);
  }

  // ---------- dictado nativo (editor Arkon): micrófono en el panel + Whisper local ----------
  /** El panel graba con el micrófono solo dentro del editor Arkon, que le da ese permiso. */
  get nativeVoice() {
    const mode = cfg().get('voiceInput', 'auto');
    if (mode === 'editor') return false;
    if (mode === 'native') return true;
    return isArkonEditor();
  }
  async voiceAudio(m) {
    let wav = null;
    try {
      const bin = voiceLib.findWhisper(this.context.extensionUri.fsPath);
      if (!bin) {
        throw new Error('Falta whisper.cpp para transcribir. Instálalo (Mac: brew install whisper-cpp · Arch/Omarchy: yay -S whisper.cpp) o usa el editor Arkon, que ya lo incluye.');
      }
      const storage = this.context.globalStorageUri.fsPath;
      const exe = voiceLib.ensureExecutable(bin, storage);
      const name = cfg().get('voiceModel', 'base');
      const model = voiceLib.modelPath(storage, name);
      if (!voiceLib.isValidModel(model)) {
        const info = voiceLib.modelInfo(name);
        const ok = await vscode.window.showInformationMessage(
          `Para dictar sin enviar tu voz a internet, Arkon descargará una sola vez el modelo de voz Whisper "${name}" (${info.mb} MB). Después funciona sin conexión.`,
          {modal: true}, 'Descargar');
        if (ok !== 'Descargar') { this.post({type: 'dictation', on: false, final: null}); return; }
        await vscode.window.withProgress({location: vscode.ProgressLocation.Notification, title: 'Arkon: descargando el modelo de voz', cancellable: true}, (progress, token) => {
          let last = 0;
          return voiceLib.downloadModel(name, storage, f => {
            const pct = Math.round(f * 100);
            if (pct > last) { progress.report({increment: pct - last, message: pct + '%'}); last = pct; }
          }, token);
        });
      }
      wav = voiceLib.saveWav(m.data);
      const text = await voiceLib.transcribe({bin: exe, model, wavFile: wav, language: cfg().get('voiceLanguage', 'es')});
      this.post({type: 'dictation', on: false, final: text});
      if (!text) vscode.window.setStatusBarMessage('Arkon: no se entendió nada en la grabación.', 5000);
    } catch (e) {
      this.post({type: 'dictation', on: false, final: null});
      vscode.window.showErrorMessage('Arkon (dictado): ' + e.message);
    } finally {
      if (wav) { try { fs.rmSync(wav, {force: true}); } catch {} }
    }
  }
  async voiceError(m) {
    const denied = /NotAllowed|Permission|Security/i.test(String(m.name || ''));
    const msg = denied
      ? 'Arkon no tiene permiso para usar el micrófono. Revísalo en los ajustes de privacidad del sistema.'
      : 'Arkon no encontró un micrófono disponible.';
    const pick = await vscode.window.showWarningMessage(msg, 'Usar el dictado del editor');
    if (pick) await this.dictate();
  }

  // ---------- dictado ----------
  get dictationFile() { return path.join(this.context.globalStorageUri.fsPath, 'arkon-dictado.md'); }
  /** El micrófono funciona como interruptor: el primer clic empieza, el segundo termina y deja el texto en el chat. */
  async dictate() {
    if (this.dictating) { await this.dictationSend(); return; }
    fs.mkdirSync(path.dirname(this.dictationFile), {recursive: true});
    fs.writeFileSync(this.dictationFile, '');
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(this.dictationFile));
    await vscode.window.showTextDocument(doc, {viewColumn: vscode.ViewColumn.Beside, preview: true});
    this.dictating = true;
    await vscode.commands.executeCommand('setContext', 'arkon.dictating', true);
    this.post({type: 'dictation', on: true});
    try {
      await vscode.commands.executeCommand('workbench.action.editorDictation.start');
      vscode.window.setStatusBarMessage('Arkon: habla ahora; tu texto aparece en el chat. Pulsa el micrófono otra vez para terminar.', 8000);
    } catch (e) {
      vscode.window.showWarningMessage('Arkon: no se pudo iniciar el dictado de VS Code. Actívalo con el ajuste "dictation.enabled" (o instala la extensión VS Code Speech) y vuelve a intentarlo.');
      await this.dictationCancel();
    }
  }
  async dictationSend() {
    const doc = vscode.workspace.textDocuments.find(d => d.uri.fsPath === this.dictationFile);
    let text = doc ? doc.getText().trim() : '';
    if (!text) { try { text = fs.readFileSync(this.dictationFile, 'utf8').trim(); } catch {} }
    await this.dictationClose(doc);
    await vscode.commands.executeCommand('workbench.view.extension.arkon');
    this.post({type: 'dictation', on: false, final: text});
  }
  async dictationCancel() {
    const doc = vscode.workspace.textDocuments.find(d => d.uri.fsPath === this.dictationFile);
    await this.dictationClose(doc);
    this.post({type: 'dictation', on: false, final: null});
  }
  async dictationClose(doc) {
    this.dictating = false;
    try { await vscode.commands.executeCommand('workbench.action.editorDictation.stop'); } catch {}
    await vscode.commands.executeCommand('setContext', 'arkon.dictating', false);
    if (doc) {
      const ed = vscode.window.visibleTextEditors.find(e => e.document === doc);
      if (ed) { await vscode.window.showTextDocument(doc, {viewColumn: ed.viewColumn}); await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor'); }
    }
    try { fs.writeFileSync(this.dictationFile, ''); } catch {}
  }

}

module.exports = ComposerFeature;
