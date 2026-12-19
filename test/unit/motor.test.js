'use strict';
// 6.0: piezas del motor en segundo plano (protocolo y el "vscode" sin ventana).
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const {PassThrough} = require('stream');
const P = require('../../src/motor/protocol');
const shim = require('../../src/motor/shim');
const bridge = shim._bridge;

test('protocolo: mensajes por línea aunque lleguen en pedazos', () => {
  const s = new PassThrough();
  s.setEncoding = () => {};
  const got = [];
  P.frame(s, m => got.push(m));
  s.emit('data', '{"t":"a","n":1}\n{"t":');
  s.emit('data', '"b"}\nbasura\n');
  assert.deepStrictEqual(got, [{t: 'a', n: 1}, {t: 'b'}]);
});

test('protocolo: las rutas (Uri) viajan y se reconstruyen', () => {
  const u = shim.Uri.file('/tmp/a b/c.js');
  const wire = JSON.parse(JSON.stringify({x: [u]}, P.replacer));
  assert.ok(wire.x[0].$uri);
  const back = P.revive(wire, o => shim.Uri.from(o));
  assert.strictEqual(back.x[0].fsPath, '/tmp/a b/c.js');
  // Uri del editor (serializada con $mid)
  const vs = JSON.parse(JSON.stringify({u: {$mid: 1, scheme: 'file', path: '/x/y', fsPath: '/x/y'}}, P.replacer));
  assert.strictEqual(vs.u.$uri.path, '/x/y');
});

test('protocolo: llave comparada en tiempo constante y carpeta privada', () => {
  assert.ok(P.sameToken('abc', 'abc'));
  assert.ok(!P.sameToken('abc', 'abd'));
  assert.ok(!P.sameToken('', ''));
  if (process.platform !== 'win32') {
    const sock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-t-')), 'sub', 'x.sock');
    P.prepareSocketDir(sock);
    assert.strictEqual(fs.statSync(path.dirname(sock)).mode & 0o777, 0o700);
  }
  assert.ok(P.alive(process.pid));
  assert.ok(!P.alive(0));
});

test('sin ventana: los avisos se guardan y las preguntas esperan una respuesta', async () => {
  const told = [], asked = [];
  bridge.tell = (op, a) => told.push({op, a});
  bridge.ask = async (op, a) => { asked.push({op, a}); return op === 'message' ? 1 : op === 'quickPick' ? 2 : op === 'inputBox' ? 'hola' : undefined; };
  await shim.window.showInformationMessage('solo un aviso');
  assert.strictEqual(told[0].op, 'message');
  const r = await shim.window.showWarningMessage('¿Seguro?', {modal: true}, 'Sí', 'No');
  assert.strictEqual(r, 'No');
  assert.deepStrictEqual(asked[0].a.items, ['Sí', 'No']);
  assert.strictEqual(asked[0].a.opts.modal, true);
  const items = [{label: 'a', id: 1}, {label: 'b', id: 2}, {label: 'c', id: 3, buttons: [{iconPath: new shim.ThemeIcon('trash'), tooltip: 'Borrar'}]}];
  const pick = await shim.window.showQuickPick(items, {placeHolder: 'elige'});
  assert.strictEqual(pick, items[2], 'devuelve el mismo objeto que se ofreció');
  assert.strictEqual(asked[1].a.items[2].buttons[0].icon, 'trash');
  assert.strictEqual(await shim.window.showInputBox({prompt: 'x', validateInput: () => null}), 'hola');
  assert.ok(!('validateInput' in asked[2].a.opts), 'las funciones no viajan');
});

test('lista con botones (conversaciones): aceptar y botón', async () => {
  let answer = {accept: 1};
  bridge.ask = async () => answer;
  const qp = shim.window.createQuickPick();
  const del = {iconPath: new shim.ThemeIcon('trash'), tooltip: 'Borrar'};
  qp.items = [{label: 'uno', id: 'a'}, {label: 'dos', id: 'b', buttons: [del]}];
  let accepted = null, button = null;
  qp.onDidAccept(() => { accepted = qp.selectedItems[0]; });
  qp.onDidTriggerItemButton(e => { button = e; });
  qp.show(); await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(accepted.id, 'b');
  answer = {button: {item: 1, button: 0}};
  qp.show(); await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(button.button, del);
  assert.strictEqual(button.item.id, 'b');
});

test('terminales, documentos y ajustes se piden a la ventana', async () => {
  const told = [];
  bridge.tell = (op, a) => told.push({op, a});
  const t = shim.window.createTerminal({name: 'Arkon · web', cwd: '/tmp', env: {PATH: '/bin', SECRETO: 'x'}});
  t.sendText('npm run dev'); t.show();
  assert.deepStrictEqual(told.map(x => x.a.op), ['create', 'sendText', 'show']);
  assert.ok(!('SECRETO' in told[0].a.env), 'solo viaja lo necesario del entorno');
  let closed = null;
  shim.window.onDidCloseTerminal(x => { closed = x; });
  shim._terminalClosed(t._id);
  assert.strictEqual(closed, t);
  const doc = await shim.workspace.openTextDocument({language: 'diff', content: '+hola'});
  await shim.window.showTextDocument(doc, {preview: true});
  assert.strictEqual(told.pop().a.content, '+hola');
  bridge.state.config = {'duoAI.flowMode': 'team'};
  const c = shim.workspace.getConfiguration('duoAI');
  assert.strictEqual(c.get('flowMode'), 'team');
  assert.strictEqual(c.get('nada', 7), 7);
  await c.update('flowMode', 'direct', shim.ConfigurationTarget.Global);
  assert.strictEqual(c.get('flowMode'), 'direct');
  assert.deepStrictEqual(told.pop(), {op: 'configUpdate', a: {key: 'duoAI.flowMode', value: 'direct', global: true}});
});

test('editor activo y errores del panel llegan de la ventana', () => {
  bridge.state.editor = {file: '/p/a.js', language: 'javascript', text: 'uno\ndos\ntres', selection: {start: {line: 1, character: 0}, end: {line: 1, character: 3}}};
  const ed = shim.window.activeTextEditor;
  assert.strictEqual(ed.document.getText(ed.selection), 'dos');
  bridge.state.diagnostics = [['/p/a.js', [{message: 'falta ;', severity: 0, range: {start: {line: 2, character: 0}, end: {line: 2, character: 4}}}]]];
  const all = shim.languages.getDiagnostics();
  assert.strictEqual(all[0][0].fsPath, '/p/a.js');
  assert.strictEqual(all[0][1][0].range.start.line, 2);
  assert.strictEqual(shim.languages.getDiagnostics(shim.Uri.file('/p/a.js'))[0].message, 'falta ;');
  bridge.state.editor = null;
  assert.strictEqual(shim.window.activeTextEditor, undefined);
});

test('en vivo: eventos de Codex (formato anterior) y comandos envueltos', () => {
  const {LiveSteps, cleanCommand, readTarget} = require('../../lib/live');
  assert.strictEqual(cleanCommand(['bash', '-lc', 'ls -la']), 'ls -la');
  assert.strictEqual(cleanCommand("/bin/zsh -lc 'npm run build'"), 'npm run build');
  assert.strictEqual(readTarget('sed -n 1,200p src/x.js'), 'src/x.js');
  assert.strictEqual(readTarget('npm test'), '');
  const l = new LiveSteps();
  l.feed('{"msg":{"type":"session_configured","session_id":"abc"}}\n{"msg":{"type":"exec_command_begin","call_id":"c1","command":["bash","-lc","npm test"]}}\n');
  l.feed('{"msg":{"type":"exec_command_end","call_id":"c1","exit_code":1}}\n{"msg":{"type":"patch_apply_begin","call_id":"p1","changes":{"a.js":{},"b.js":{}}}}\n');
  assert.strictEqual(l.sessionId, 'abc');
  assert.deepStrictEqual(l.recent().map(s => s.k + ':' + s.t + ':' + s.ok), ['cmd:npm test:false', 'edit:a.js:undefined', 'edit:b.js:undefined']);
  assert.deepStrictEqual(l.summary(), {read: 0, edit: 2, cmd: 1});
  l.feed('{"type":"item.completed","item":{"id":"m","type":"agent_message","text":"listo"}}\n{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":5}}\n');
  assert.strictEqual(l.lastMessage, 'listo');
  assert.strictEqual(l.tokens, 15);
});
