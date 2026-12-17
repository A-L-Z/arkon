'use strict';
// Punto de entrada de la extensión: registra el panel, los comandos y los eventos del editor.
const vscode = require('vscode');
const path = require('path');
const {BASE_SCHEME, isArkonEditor} = require('./src/shared');
const {Arkon} = require('./src/arkon');
const {migrateStorage} = require('./src/migrate');
let provider;

function activate(context) {
  try { migrateStorage(context.globalStorageUri && context.globalStorageUri.fsPath); } catch {}
  provider = new Arkon(context);
  const sub = d => context.subscriptions.push(d);
  // Proyectos de GitHub en línea (carpetas arkon-gh:/dueño/repo)
  if (vscode.workspace.registerFileSystemProvider) {
    try { sub(vscode.workspace.registerFileSystemProvider('arkon-gh', provider.githubFsProvider(), {isCaseSensitive: true})); } catch {}
  }
  sub(vscode.window.registerWebviewViewProvider('arkon.chat', provider, {webviewOptions: {retainContextWhenHidden: true}}));
  // En el editor Arkon el chat es el panel principal: se muestra a la derecha al abrir cada ventana.
  if (isArkonEditor()) require('./src/zedbar').createZedBar(context);
  // En el editor Arkon: con un proyecto abierto se muestran sus archivos (a la derecha) y el chat (a la izquierda).
  // Varias ventanas: cada una avisa qué proyecto tiene y qué está haciendo (lo muestra el Inicio)
  try { provider.windowsWatch(); } catch {}
  sub({dispose: () => { try { clearInterval(provider._winTimer); provider.windows.remove(); } catch {} }});
  if (isArkonEditor()) setTimeout(async () => {
    const run = c => Promise.resolve(vscode.commands.executeCommand(c)).catch(() => {});
    // Sin proyecto abierto: la pantalla de inicio de Arkon (saludo y tus proyectos)
    if (!(vscode.workspace.workspaceFolders || []).length && vscode.workspace.getConfiguration('duoAI').get('homeOnStartup', true) !== false) { await provider.homeOnStartup(); return; }
    if ((vscode.workspace.workspaceFolders || []).length) await run('workbench.view.explorer');
    await run('workbench.view.extension.arkon');
  }, 800);
  sub(vscode.workspace.registerTextDocumentContentProvider(BASE_SCHEME, {provideTextDocumentContent: uri => provider.baseContent(uri)}));
  sub(vscode.languages.registerCodeLensProvider({scheme: 'file'}, provider.lens));
  const cmd = (id, fn) => sub(vscode.commands.registerCommand(id, fn));
  cmd('duoAI.open', () => vscode.commands.executeCommand('workbench.view.extension.arkon'));
  cmd('duoAI.refreshContext', () => provider.refreshContext(true));
  cmd('arkon.diagnose', () => provider.diagnose());
  cmd('arkon.testConnection', () => provider.testConnection());
  cmd('arkon.selectProject', () => provider.selectProject());
  cmd('arkon.clearHistory', () => provider.clearHistory());
  cmd('arkon.openMemory', () => provider.openMemory());
  cmd('arkon.showSkills', () => provider.showView('skills'));
  cmd('arkon.lensDiff', (msgId, rel) => provider.openDiff(msgId, rel));
  cmd('arkon.lensAccept', (msgId, rel) => provider.acceptFile(msgId, rel));
  cmd('arkon.lensRevert', (msgId, rel) => provider.revertFile(msgId, rel));
  cmd('arkon.hunkAccept', (msgId, rel, sig) => provider.acceptHunk(msgId, rel, sig));
  cmd('arkon.hunkRevert', (msgId, rel, sig) => provider.revertHunk(msgId, rel, sig));
  cmd('arkon.dictate', () => provider.dictate());
  cmd('arkon.dictationSend', () => provider.dictationSend());
  cmd('arkon.dictationCancel', () => provider.dictationCancel());
  cmd('arkon.fixDiagnostic', (uri, diag) => provider.fixDiagnostic(uri, diag));
  cmd('arkon.askSelection', () => provider.insertMention('selección'));
  cmd('arkon.mentionFile', uri => provider.insertMention(uri && provider.project ? path.relative(provider.project, uri.fsPath).replace(/\\/g, '/') : 'archivo'));
  cmd('arkon.runServers', () => provider.runServers());
  cmd('arkon.runSetup', () => { provider.activeView = 'skills'; provider.runSetup(true); });
  cmd('arkon.stopServers', () => provider.stopServers());
  // Autocompletado con Tab (modelo local) y edición en línea
  const editorFx = require('./src/editor');
  try { editorFx.createAutocomplete(context); } catch {}
  cmd('arkon.inlineEdit', () => editorFx.inlineEdit(provider));
  cmd('arkon.reviewPR', () => provider.reviewPR(''));
  cmd('arkon.openMap', () => provider.openMap());
  cmd('arkon.publish', () => provider.publish(''));
  cmd('arkon.newProject', () => provider.newProject());
  cmd('arkon.timeline', () => provider.timeline());
  cmd('arkon.conversations', () => provider.convPick());
  cmd('arkon.welcome', () => provider.welcomeStart());
  cmd('arkon.home', () => provider.openHome(false));
  cmd('arkon.githubProjects', () => provider.githubOpen());
  cmd('arkon.githubPush', () => provider.githubPush());
  cmd('arkon.security', () => provider.securityAudit(''));
  cmd('arkon.design', () => provider.designSetup());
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
}
function deactivate() { if (provider) { try { provider.windows.remove(); } catch {} provider.stop(); } }

module.exports = {activate, deactivate};
