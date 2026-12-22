'use strict';
// Punto de entrada de la extensión: registra el panel, los comandos y los eventos del editor.
const vscode = require('vscode');
const path = require('path');
const {BASE_SCHEME, isArkonEditor} = require('./src/shared');
const {Arkon} = require('./src/arkon');
const {migrateStorage} = require('./src/migrate');
let provider, motor;

/** Proyecto que usará el motor en segundo plano ('' = trabajar en la ventana, como antes). */
function motorProject() {
  if (process.env.ARKON_NO_MOTOR === '1') return '';
  if (vscode.workspace.getConfiguration('duoAI').get('backgroundEngine', true) === false) return '';
  const folders = vscode.workspace.workspaceFolders || [];
  // Un solo proyecto local (los de GitHub en línea y los espacios con varias carpetas siguen en la ventana)
  return folders.length === 1 && folders[0].uri.scheme === 'file' ? folders[0].uri.fsPath : '';
}

function activate(context) {
  try { migrateStorage(context.globalStorageUri && context.globalStorageUri.fsPath); } catch {}
  const proj = motorProject();
  provider = new Arkon(context, {passive: !!proj});
  // P(): a quién van los comandos. Con motor, lo del chat se hace en el motor y lo de la ventana aquí.
  let target = provider;
  const P = () => target;
  if (proj) {
    const {MotorClient} = require('./src/motor/client');
    motor = new MotorClient(context, provider, proj);
    provider.engineClient = motor;
    target = motor.proxy();
    motor.start().then(ok => {
      if (ok) return;
      // Sin motor (no pudo arrancar): Arkon trabaja en esta ventana como antes
      motor.fallback = true; provider.engineClient = null; provider.passive = false; target = provider;
      provider.project = ''; provider.switchProject();
      provider.notice('No se pudo iniciar el motor en segundo plano, así que Arkon trabaja en esta ventana: si la cierras, la tarea en curso se detiene. ' + (motor.lastError ? '(' + String(motor.lastError.message).slice(0, 160) + ')' : ''));
    });
  }
  const sub = d => context.subscriptions.push(d);
  // Proyectos de GitHub en línea (carpetas arkon-gh:/dueño/repo)
  if (vscode.workspace.registerFileSystemProvider) {
    try { sub(vscode.workspace.registerFileSystemProvider('arkon-gh', provider.githubFsProvider(), {isCaseSensitive: true})); } catch {}
  }
  const chatView = !motor ? provider : {resolveWebviewView: (v, ...rest) => !motor.fallback ? motor.resolveWebviewView(v, ...rest) : provider.resolveWebviewView(v, ...rest)};
  sub(vscode.window.registerWebviewViewProvider('arkon.chat', chatView, {webviewOptions: {retainContextWhenHidden: true}}));
  // En el editor Arkon el chat es el panel principal: se muestra a la derecha al abrir cada ventana.
  if (isArkonEditor()) require('./src/zedbar').createZedBar(context);
  // En el editor Arkon: con un proyecto abierto se muestran sus archivos (a la derecha) y el chat (a la izquierda).
  // Varias ventanas: cada una avisa qué proyecto tiene y qué está haciendo (lo muestra el Inicio)
  try { provider.windowsWatch(); } catch {}
  try { provider.syncWatch(); } catch {}
  sub({dispose: () => { try { clearInterval(provider._winTimer); provider.windows.remove(); } catch {} }});
  // Se volvió al Inicio con el botón (en VS Code u otros editores): el Inicio se abre en la ventana vacía
  if (!isArkonEditor() && !(vscode.workspace.workspaceFolders || []).length && Date.now() - (context.globalState.get('arkon.homeNext', 0) || 0) < 120000) {
    context.globalState.update('arkon.homeNext', 0);
    setTimeout(() => provider.openHome(true).catch(() => {}), 500);
  }
  if (isArkonEditor()) setTimeout(async () => {
    const run = c => Promise.resolve(vscode.commands.executeCommand(c)).catch(() => {});
    // Sin proyecto abierto: la pantalla de inicio de Arkon (saludo y tus proyectos)
    try { await provider.editorDefaults(); } catch {}
    if (!(vscode.workspace.workspaceFolders || []).length && vscode.workspace.getConfiguration('duoAI').get('homeOnStartup', true) !== false) { await provider.homeOnStartup(); return; }
    if ((vscode.workspace.workspaceFolders || []).length) await run('workbench.view.explorer');
    await run('workbench.view.extension.arkon');
  }, 800);
  sub(vscode.workspace.registerTextDocumentContentProvider(BASE_SCHEME, {provideTextDocumentContent: uri => provider.baseContent(uri)}));
  sub(vscode.languages.registerCodeLensProvider({scheme: 'file'}, provider.lens));
  const cmd = (id, fn) => sub(vscode.commands.registerCommand(id, fn));
  cmd('duoAI.open', () => vscode.commands.executeCommand('workbench.view.extension.arkon'));
  cmd('duoAI.refreshContext', () => P().refreshContext(true));
  cmd('arkon.diagnose', () => P().diagnose());
  cmd('arkon.testConnection', () => P().testConnection());
  cmd('arkon.selectProject', () => P().selectProject());
  cmd('arkon.clearHistory', () => P().clearHistory());
  cmd('arkon.openMemory', () => P().openMemory());
  cmd('arkon.showSkills', () => P().showView('skills'));
  cmd('arkon.lensDiff', (msgId, rel) => P().openDiff(msgId, rel));
  cmd('arkon.lensAccept', (msgId, rel) => P().acceptFile(msgId, rel));
  cmd('arkon.lensRevert', (msgId, rel) => P().revertFile(msgId, rel));
  cmd('arkon.hunkAccept', (msgId, rel, sig) => P().acceptHunk(msgId, rel, sig));
  cmd('arkon.hunkRevert', (msgId, rel, sig) => P().revertHunk(msgId, rel, sig));
  cmd('arkon.dictate', () => P().dictate());
  cmd('arkon.dictationSend', () => P().dictationSend());
  cmd('arkon.dictationCancel', () => P().dictationCancel());
  cmd('arkon.fixDiagnostic', (uri, diag) => P().fixDiagnostic(uri, diag));
  cmd('arkon.askSelection', () => P().insertMention('selección'));
  cmd('arkon.mentionFile', uri => P().insertMention(uri && P().project ? path.relative(P().project, uri.fsPath).replace(/\\/g, '/') : 'archivo'));
  cmd('arkon.runServers', () => P().runServers());
  cmd('arkon.runSetup', () => P().openSetup());
  cmd('arkon.stopServers', () => P().stopServers());
  // Autocompletado con Tab (modelo local) y edición en línea
  const editorFx = require('./src/editor');
  try { editorFx.createAutocomplete(context); } catch {}
  try { editorFx.createNextEdit(context); } catch {}
  cmd('arkon.inlineEdit', () => editorFx.inlineEdit(provider));
  cmd('arkon.reviewPR', () => P().reviewPR(''));
  cmd('arkon.openMap', () => P().openMap());
  cmd('arkon.publish', () => P().publish(''));
  cmd('arkon.newProject', () => P().newProject());
  cmd('arkon.timeline', () => P().timeline());
  cmd('arkon.conversations', () => P().convPick());
  cmd('arkon.welcome', () => P().welcomeStart());
  cmd('arkon.home', () => provider.goHome());
  cmd('arkon.githubProjects', () => P().githubOpen());
  cmd('arkon.githubPush', () => P().githubPush());
  cmd('arkon.security', () => P().securityAudit(''));
  cmd('arkon.design', () => P().designSetup());
  cmd('arkon.reportIssue', () => P().reportIssue(''));
  cmd('arkon.automations', () => P().autoSetup());
  cmd('arkon.addAgent', () => P().acpAdd());
  cmd('arkon.remote', () => require('./src/remote').openRemote());
  cmd('arkon.spec', () => P().specPick());
  // Actualizaciones y donaciones
  try { require('./src/updater').activateUpdater(context); } catch {}
  sub(vscode.languages.registerCodeActionsProvider({scheme: 'file'}, {
    provideCodeActions: (doc, range, context) => (context.diagnostics || [])
      .filter(d => d.severity === vscode.DiagnosticSeverity.Error).slice(0, 1)
      .map(d => {
        const a = new vscode.CodeAction('Arreglar con Arkon', vscode.CodeActionKind.QuickFix);
        a.command = {command: 'arkon.fixDiagnostic', title: 'Arreglar con Arkon', arguments: [doc.uri, {message: d.message, line: d.range.start.line, endLine: d.range.end.line, source: d.source || ''}]};
        a.diagnostics = [d];
        return a;
      })
  }, {providedCodeActionKinds: [vscode.CodeActionKind.QuickFix]}));
  sub(vscode.window.onDidCloseTerminal(t => provider.onTerminalClosed(t)));
  sub(vscode.workspace.onDidChangeWorkspaceFolders(() => provider.syncProject()));
  sub(vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('duoAI')) provider.push(); }));
  sub(vscode.window.onDidChangeActiveTextEditor(() => provider.syncProject()));
  sub(vscode.window.onDidChangeWindowState(e => { if (e.focused) provider.syncProject(); }));
  sub(vscode.window.onDidChangeVisibleTextEditors(() => provider.decorate()));
  sub(vscode.workspace.onDidChangeTextDocument(e => provider.onEdit(e)));
  // Automatizaciones al guardar (las hace el motor o esta ventana)
  if (vscode.workspace.onDidSaveTextDocument) sub(vscode.workspace.onDidSaveTextDocument(doc => { if (doc && doc.uri && doc.uri.scheme === 'file') Promise.resolve(P().onSaved(doc.uri.fsPath)).catch(() => {}); }));
}
function deactivate() {
  if (provider) provider.closed = true;
  if (motor) { try { motor.dispose(); } catch {} } // el motor sigue trabajando aunque se cierre la ventana
  if (provider) { try { provider.windows.remove(); } catch {} provider.stop(); }
}

module.exports = {activate, deactivate};
