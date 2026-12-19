'use strict';
// Funciones de editor: autocompletado con Tab (modelo local) y edición en línea sobre la selección.
const {vscode, t} = require('./shared');
const path = require('path');
const llm = require('../lib/llm');
const hardware = require('../lib/hardware');
const {isSecretFile} = require('../lib/mentions');
const {redact} = require('../lib/secrets');

const cfg = () => vscode.workspace.getConfiguration('duoAI');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Modelo para autocompletar: el elegido, o el modelo "coder" más pequeño que tenga Ollama. */
function pickCompletionModel(models) {
  const set = String(cfg().get('autocompleteModel', '') || '').trim();
  if (set) return set;
  const coders = (models || []).filter(m => /coder|starcoder|codegemma|deepseek-coder|codellama/i.test(m.name)).sort((a, b) => (a.size || 0) - (b.size || 0));
  return coders.length ? coders[0].name : '';
}

/** Limpia la sugerencia: sin bloques de código, sin repetir lo que ya está después del cursor. */
function cleanSuggestion(text, suffix) {
  let t = String(text || '').replace(/^```[\w-]*\n?/, '').replace(/\n?```\s*$/, '');
  const next = (suffix || '').split('\n')[0].trim();
  if (next && t.trimEnd().endsWith(next)) t = t.trimEnd().slice(0, -next.length);
  const lines = t.split('\n');
  if (lines.length > 12) t = lines.slice(0, 12).join('\n');
  return t.replace(/\s+$/, m => (m.includes('\n') ? '' : m));
}

function createAutocomplete(context) {
  let models = null, modelsAt = 0, lastErrorAt = 0;
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -9000);
  status.command = 'arkon.toggleAutocomplete';
  context.subscriptions.push(status);
  const paint = () => {
    const mode = cfg().get('autocomplete', 'auto');
    if (mode === 'off') { status.hide(); return; }
    const m = pickCompletionModel(models && models.models);
    status.text = m ? '$(sparkle) Tab' : '$(circle-slash) Tab';
    status.tooltip = t(m ? 'Autocompletado de Arkon con ' + m + ' (local). Clic para apagarlo.' : 'Autocompletado de Arkon: abre Ollama y descarga un modelo "coder" (p. ej. qwen2.5-coder:1.5b).');
    if (models) status.show();
  };
  const refresh = async (force) => {
    if (!force && Date.now() - modelsAt < 60000) return;
    modelsAt = Date.now();
    try { const s = await llm.localStatus({ollamaUrl: cfg().get('ollamaUrl', '')}); models = s.ollama.running ? s.ollama : {models: []}; }
    catch { models = {models: []}; }
    paint();
  };
  refresh(true);
  context.subscriptions.push(vscode.commands.registerCommand('arkon.toggleAutocomplete', async () => {
    const on = cfg().get('autocomplete', 'auto') !== 'off';
    await cfg().update('autocomplete', on ? 'off' : 'auto', vscode.ConfigurationTarget.Global);
    vscode.window.showInformationMessage('Arkon: autocompletado ' + (on ? 'apagado.' : 'encendido.'));
    refresh(true);
  }));
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('duoAI')) refresh(true); }));

  const provider = {
    async provideInlineCompletionItems(doc, pos, ctx, token) {
      if (cfg().get('autocomplete', 'auto') === 'off') return null;
      // Modo ligero: mientras la IA local hace una tarea, el autocompletado espera (no compiten por la memoria)
      if (hardware.busy.local && cfg().get('localLight', true) !== false) return null;
      if (doc.uri.scheme !== 'file' && doc.uri.scheme !== 'untitled') return null;
      if (isSecretFile(path.basename(doc.fileName)) || doc.lineCount > 20000) return null;
      await refresh(false);
      const model = pickCompletionModel(models && models.models);
      if (!model) return null;
      // Espera a que el usuario deje de escribir
      await sleep(ctx.triggerKind === vscode.InlineCompletionTriggerKind.Invoke ? 0 : cfg().get('autocompleteDelay', 300));
      if (token.isCancellationRequested) return null;
      const start = new vscode.Position(Math.max(0, pos.line - 120), 0);
      const end = new vscode.Position(Math.min(doc.lineCount - 1, pos.line + 40), 100000);
      const prefix = doc.getText(new vscode.Range(start, pos));
      const suffix = doc.getText(new vscode.Range(pos, end));
      if (!prefix.trim()) return null;
      const line = doc.lineAt(pos.line).text;
      if (line.slice(pos.character).trim() && !/^[\s)\]}>;,'"`]*$/.test(line.slice(pos.character))) return null; // en medio de una palabra
      const ac = new AbortController();
      token.onCancellationRequested(() => ac.abort());
      try {
        const hw = await hardware.cached();
        const ollama = hw ? hardware.ollamaOptions(hw, {light: cfg().get('localLight', true) !== false, ctx: 4096}) : null;
        const out = await llm.complete({provider: 'ollama', model, prefix: redact(prefix).text, suffix: redact(suffix).text, cfg: {ollamaUrl: cfg().get('ollamaUrl', '')}, signal: ac.signal, ollama});
        if (token.isCancellationRequested) return null;
        const text = cleanSuggestion(out, suffix);
        if (!text.trim()) return null;
        return [new vscode.InlineCompletionItem(text, new vscode.Range(pos, pos))];
      } catch (e) {
        if (e.name !== 'AbortError' && Date.now() - lastErrorAt > 300000) { lastErrorAt = Date.now(); models = null; modelsAt = 0; }
        return null;
      }
    }
  };
  context.subscriptions.push(vscode.languages.registerInlineCompletionItemProvider({pattern: '**'}, provider));
  return {provider, refresh};
}

// ---------- predicción de la siguiente edición ----------
/** Después de un cambio, propone el siguiente (mismo cambio de nombre más abajo) y se acepta con Tab. */
function createNextEdit(context) {
  const ne = require('../lib/nextedit');
  const deco = vscode.window.createTextEditorDecorationType({after: {color: new vscode.ThemeColor('editorCodeLens.foreground'), margin: '0 0 0 2em'}, isWholeLine: false});
  const hit = vscode.window.createTextEditorDecorationType({backgroundColor: new vscode.ThemeColor('editor.wordHighlightStrongBackground'), borderRadius: '2px'});
  context.subscriptions.push(deco, hit);
  const snaps = new Map(); // uri → líneas antes del último cambio
  let burst = null;        // {uri, line, before}
  let timer = null, pending = null, applying = false;
  const on = () => cfg().get('nextEdit', 'on') !== 'off';
  const setCtx = v => Promise.resolve(vscode.commands.executeCommand('setContext', 'arkon.nextEdit', v)).catch(() => {});
  const clear = () => {
    pending = null; setCtx(false);
    for (const ed of vscode.window.visibleTextEditors || []) { try { ed.setDecorations(deco, []); ed.setDecorations(hit, []); } catch {} }
  };
  const show = (ed, p) => {
    pending = {...p, uri: ed.document.uri.toString(), version: ed.document.version};
    const r = new vscode.Range(p.line, p.col, p.line, p.col + p.from.length);
    ed.setDecorations(hit, [r]);
    ed.setDecorations(deco, [{range: new vscode.Range(p.line, 100000, p.line, 100000), renderOptions: {after: {contentText: '⇥ Tab  ' + p.from + ' → ' + p.to}}}]);
    setCtx(true);
  };
  const okDoc = doc => { try { return !!(doc && doc.uri && doc.uri.scheme === 'file' && !isSecretFile(path.basename(doc.fileName || doc.uri.fsPath || '')) && doc.lineCount < 50000 && typeof doc.getText === 'function'); } catch { return false; } };
  const remember = doc => { try { snaps.set(doc.uri.toString(), doc.getText().split('\n')); } catch {} };
  const predict = (ed, line, change) => {
    const p = ne.nextRename(ed.document.getText().split('\n'), line, change);
    if (p && !(p.line === line && ed.selection && ed.selection.active.line === line && Math.abs(ed.selection.active.character - p.col) < 1)) show(ed, p); else clear();
  };
  if (vscode.window.onDidChangeActiveTextEditor) context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(ed => { clear(); burst = null; if (ed && okDoc(ed.document)) remember(ed.document); }));
  if (vscode.window.activeTextEditor && okDoc(vscode.window.activeTextEditor.document)) remember(vscode.window.activeTextEditor.document);
  context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(e => { try { onChange(e); } catch {} }));
  function onChange(e) {
    const doc = e.document;
    if (applying || !on() || !okDoc(doc) || !e.contentChanges || !e.contentChanges.length) { if (okDoc(doc)) remember(doc); return; }
    const key = doc.uri.toString();
    const prev = snaps.get(key);
    const ch = e.contentChanges[0];
    const single = e.contentChanges.length === 1 && ch.range.start.line === ch.range.end.line && !/\n/.test(ch.text);
    if (pending && pending.uri === key) clear();
    if (!single || !prev) { burst = null; remember(doc); return; }
    const line = ch.range.start.line;
    if (!burst || burst.uri !== key || burst.line !== line) burst = {uri: key, line, before: prev[line] || ''};
    remember(doc);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const ed = vscode.window.activeTextEditor;
      if (!ed || ed.document.uri.toString() !== key || !burst) return;
      const change = ne.wordChange(burst.before, ed.document.lineAt(burst.line).text);
      if (change) predict(ed, burst.line, change);
    }, Number(cfg().get('nextEditDelay', 500)));
  }
  context.subscriptions.push(vscode.commands.registerCommand('arkon.nextEditAccept', async () => {
    const ed = vscode.window.activeTextEditor;
    if (!pending || !ed || ed.document.uri.toString() !== pending.uri) { clear(); return vscode.commands.executeCommand('tab'); }
    const p = pending;
    const r = new vscode.Range(p.line, p.col, p.line, p.col + p.from.length);
    if (ed.document.getText(r) !== p.from) { clear(); return; }
    applying = true;
    try { await ed.edit(b => b.replace(r, p.to)); } finally { applying = false; }
    remember(ed.document);
    const pos = new vscode.Position(p.line, p.col + p.to.length);
    ed.selection = new vscode.Selection(pos, pos);
    ed.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    // Encadena: la siguiente aparición del mismo nombre
    predict(ed, p.line, {from: p.from, to: p.to});
  }));
  context.subscriptions.push(vscode.commands.registerCommand('arkon.nextEditDismiss', () => clear()));
  return {clear, get pending() { return pending; }};
}

// ---------- edición en línea ----------
const INLINE_SYSTEM = 'Eres un editor de código. Recibes un fragmento y una instrucción. Devuelve SOLO el fragmento reescrito, completo, ' +
  'con la misma indentación y sin explicaciones ni bloques ```. Si la instrucción pide código nuevo y el fragmento está vacío, escribe solo ese código.';

function stripFences(t) {
  const m = /```[\w-]*\n([\s\S]*?)\n?```/.exec(t);
  return (m ? m[1] : t).replace(/^\n+/, '').replace(/\s+$/, '');
}

async function inlineEdit(arkon) {
  const ed = vscode.window.activeTextEditor;
  if (!ed) { vscode.window.showInformationMessage('Arkon: abre un archivo y selecciona el código que quieres cambiar.'); return; }
  const doc = ed.document;
  if (isSecretFile(path.basename(doc.fileName))) { vscode.window.showWarningMessage('Arkon: por seguridad no se editan archivos de claves con IA.'); return; }
  let sel = ed.selection;
  if (sel.isEmpty) sel = new vscode.Selection(doc.lineAt(sel.active.line).range.start, doc.lineAt(sel.active.line).range.end);
  const original = doc.getText(sel);
  const instruction = await vscode.window.showInputBox({prompt: sel.isEmpty || !original.trim() ? 'Qué código escribir aquí' : 'Cómo cambiar lo seleccionado', placeHolder: 'p. ej. "maneja el error si la respuesta no es 200"', ignoreFocusOut: true});
  if (!instruction) return;
  const before = doc.getText(new vscode.Range(new vscode.Position(Math.max(0, sel.start.line - 30), 0), sel.start));
  const after = doc.getText(new vscode.Range(sel.end, new vscode.Position(Math.min(doc.lineCount - 1, sel.end.line + 15), 100000)));
  const prompt = redact('ARCHIVO: ' + path.basename(doc.fileName) + ' (' + doc.languageId + ')\n\nCONTEXTO ANTERIOR:\n' + before.slice(-2500) +
    '\n\nFRAGMENTO A REESCRIBIR:\n' + original + '\n\nCONTEXTO POSTERIOR:\n' + after.slice(0, 1200) + '\n\nINSTRUCCIÓN: ' + instruction).text;
  let result;
  try {
    result = await vscode.window.withProgress({location: vscode.ProgressLocation.Notification, title: 'Arkon: editando…', cancellable: true}, async (_p, token) => {
      const brain = arkon.brain;
      let r;
      if (brain === 'claude') r = await arkon.callClaude(prompt, cfg().get('inlineEditModel', 'haiku'), {system: INLINE_SYSTEM});
      else r = await arkon.brainCall(prompt, {system: INLINE_SYSTEM});
      if (token.isCancellationRequested) return null;
      if (r.tokens) arkon.addUsage(r.tokens, r.cost || 0);
      return stripFences(r.text);
    });
  } catch (e) { vscode.window.showErrorMessage('Arkon: no se pudo editar: ' + String(e.message || e).slice(0, 200)); return; }
  if (result === null || result === undefined) return;
  if (doc.version !== ed.document.version) { vscode.window.showWarningMessage('Arkon: el archivo cambió mientras se editaba. Vuelve a intentarlo.'); return; }
  const range = new vscode.Range(sel.start, sel.end);
  await ed.edit(b => b.replace(range, result));
  const endPos = doc.positionAt(doc.offsetAt(sel.start) + result.length);
  const changed = new vscode.Range(sel.start, endPos);
  const deco = vscode.window.createTextEditorDecorationType({backgroundColor: new vscode.ThemeColor('diffEditor.insertedTextBackground'), isWholeLine: true});
  ed.setDecorations(deco, [changed]);
  ed.revealRange(changed, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  const choice = await vscode.window.showInformationMessage('Arkon: cambio aplicado.', 'Aceptar', 'Deshacer');
  deco.dispose();
  if (choice === 'Deshacer') await ed.edit(b => b.replace(changed, original));
}

module.exports = {createAutocomplete, createNextEdit, inlineEdit, cleanSuggestion, pickCompletionModel, stripFences};
