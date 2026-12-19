'use strict';
const {vscode, fs, os, path, cfg, VERSION, t} = require('../shared');
const reportLib = require('../../lib/report');
const P = require('../motor/protocol');

// Reportar un problema: informe sin datos personales que tú revisas antes de abrirlo en GitHub.
class ReportFeature {
  reportInfo(what, msgId) {
    const c = cfg();
    const errs = this.messages.filter(m => m.role === 'system' && m.kind === 'error').slice(-3)
      .map(m => (m.prefix ? m.prefix + ': ' : '') + (m.text || '') + (m.raw ? '\n' + String(m.raw).slice(-900) : ''));
    if (msgId) { const m = this.msg(msgId); if (m) errs.push((m.prefix ? m.prefix + ': ' : '') + (m.text || '') + (m.raw ? '\n' + String(m.raw).slice(-900) : '')); }
    let log = '';
    if (this.motor && this.project) {
      try { log = fs.readFileSync(path.join(P.motorDir(this.context.globalStorageUri.fsPath), P.projectHash(this.project) + '.log'), 'utf8').split('\n').slice(-40).join('\n'); } catch {}
    }
    const agents = {};
    for (const [k, v] of Object.entries(this.agentStatus || {})) agents[k] = v === true;
    return {
      what, version: VERSION, editor: vscode.env.appName || '', vscodeVersion: vscode.version || '',
      platform: process.platform, arch: process.arch, release: os.release(), node: process.versions.node, motor: !!this.motor,
      agents,
      settings: {flujo: c.get('flowMode', 'team'), acceso: c.get('accessMode', 'workspace'), iaLocal: c.get('localUse', 'auto'), modeloLocal: c.get('localModel', '') ? 'sí' : 'no', privado: this.privateMode ? 'sí' : 'no', idioma: c.get('language', 'auto')},
      errors: [...new Set(errs)], log
    };
  }

  /** msgId: un error del chat para incluirlo. */
  async reportIssue(msgId) {
    const what = await vscode.window.showInputBox({prompt: t('¿Qué pasó? Qué hiciste, qué esperabas y qué salió'), placeHolder: t('Ej.: pedí agregar un formulario y Codex se quedó trabajando sin terminar'), ignoreFocusOut: true});
    if (what === undefined) return;
    const body = reportLib.build(this.reportInfo(what, msgId));
    const doc = await vscode.workspace.openTextDocument({language: 'markdown', content: body});
    await vscode.window.showTextDocument(doc, {preview: true});
    const open = 'Abrir en GitHub', copy = 'Copiar';
    const pick = await vscode.window.showInformationMessage('Revisa el informe que se abrió: no lleva tus claves, tu usuario, tu correo ni tus rutas. Nada se envía hasta que tú lo publiques en GitHub.', open, copy);
    if (!pick) return;
    await vscode.env.clipboard.writeText(body);
    if (pick === copy) { vscode.window.setStatusBarMessage(t('Arkon: informe copiado'), 2500); return; }
    await vscode.env.openExternal(vscode.Uri.parse(reportLib.issueUrl(String(what).split('\n')[0])));
    vscode.window.setStatusBarMessage(t('Arkon: informe copiado; pégalo en GitHub con Ctrl+V'), 6000);
  }
}

module.exports = ReportFeature;
