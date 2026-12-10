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

module.exports = {createAutocomplete, inlineEdit, cleanSuggestion, pickCompletionModel, stripFences};
