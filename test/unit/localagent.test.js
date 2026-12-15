'use strict';
// IA local ligera: recomendación según el equipo y el agente paso a paso para modelos pequeños.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const lib = name => require(path.join(__dirname, '..', '..', 'lib', name));
const hw = lib('hardware');
const agent = lib('localagent');

const mac = ram => ({ramGB: ram, freeGB: 2, cores: 10, platform: 'darwin', arch: 'arm64', cpu: 'Apple M4', appleSilicon: true, vramGB: 0, gpu: 'apple'});
const pc = (ram, vram = 0, cores = 8) => ({ramGB: ram, freeGB: 4, cores, platform: 'win32', arch: 'x64', cpu: 'Intel', appleSilicon: false, vramGB: vram, gpu: vram >= 4 ? 'nvidia' : 'cpu'});

test('equipo: Mac de 8 GB → modelo de 3B; de 16 GB → 7B; de 24 GB → 14B', () => {
  assert.equal(hw.recommend(mac(8)).agent, 'qwen2.5-coder:3b');
  assert.equal(hw.recommend(mac(16)).agent, 'qwen2.5-coder:7b');
  assert.equal(hw.recommend(mac(24)).agent, 'qwen2.5-coder:14b');
  assert.equal(hw.recommend(mac(64)).agent, 'qwen3-coder:30b');
  assert.match(hw.recommend(mac(16)).reason, /chip M4/);
});

test('equipo: sin tarjeta de video se recomienda un nivel menos y nunca más de 7B', () => {
  assert.equal(hw.recommend(pc(16)).agent, 'qwen2.5-coder:3b');
  assert.equal(hw.recommend(pc(8)).agent, 'qwen2.5-coder:1.5b');
  assert.equal(hw.recommend(pc(64)).agent, 'qwen2.5-coder:7b');
  assert.equal(hw.recommend(pc(16, 8)).agent, 'qwen2.5-coder:7b'); // NVIDIA de 8 GB
  assert.match(hw.recommend(pc(16)).reason, /solo procesador/);
});

test('equipo: modo ligero deja núcleos libres, acota el contexto y descarga el modelo pronto', () => {
  const o = hw.ollamaOptions(pc(16, 0, 8), {light: true});
  assert.equal(o.options.num_thread, 6);
  assert.equal(o.keep_alive, '3m');
  assert.ok(o.options.num_ctx <= 8192);
  assert.equal(hw.ollamaOptions(pc(16), {light: true, freeGB: 0.8}).options.num_ctx, 4096);
  const heavy = hw.ollamaOptions(pc(16), {light: false});
  assert.equal(heavy.options.num_thread, undefined);
  assert.equal(hw.threadsFor({cores: 4}), 3);
  assert.equal(hw.modelParams('qwen2.5-coder:7b'), 7);
  assert.equal(hw.modelParams('qwen2.5-coder:1.5b'), 1.5);
  assert.equal(hw.modelParams('gpt-oss:20b'), 20);
  assert.equal(hw.modelParams('mi-modelo'), 0);
});

test('bloques BUSCAR/REEMPLAZAR: exactos, con otra sangría y en inglés', () => {
  const src = 'function a() {\n    return 1;\n}\n\nfunction b() {\n    return 2;\n}\n';
  const blocks = agent.parseBlocks('Claro:\n<<<<<<< BUSCAR\nfunction b() {\n    return 2;\n=======\nfunction b() {\n    return 3;\n>>>>>>> REEMPLAZAR\n');
  assert.equal(blocks.length, 1);
  assert.match(agent.applyBlocks(src, blocks).content, /return 3;/);
  // el modelo escribió sin sangría: se ajusta a la del archivo
  const r = agent.applyBlocks(src, [{search: 'return 1;', replace: 'const x = 5;\nreturn x;'}]);
  assert.equal(r.failed.length, 0);
  assert.match(r.content, /\n {4}const x = 5;\n {4}return x;\n/);
  // formato en inglés de otras herramientas
  assert.equal(agent.parseBlocks('<<<<<<< SEARCH\na\n=======\nb\n>>>>>>> REPLACE').length, 1);
  // lo que no existe se informa
  assert.equal(agent.applyBlocks(src, [{search: 'no existe', replace: 'x'}]).failed.length, 1);
});

test('rutas: nada fuera del proyecto, ni secretos, ni archivos que se ejecutan solos', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-la-'));
  assert.equal(agent.safeRel(root, 'src/app.js'), 'src/app.js');
  assert.equal(agent.safeRel(root, '../fuera.js'), '');
  assert.equal(agent.safeRel(root, '/etc/passwd'), '');
  assert.equal(agent.safeRel(root, '.env'), '');
  assert.equal(agent.safeRel(root, 'node_modules/x/index.js'), '');
  assert.equal(agent.safeRel(root, '.vscode/tasks.json'), '');
  assert.equal(agent.safeRel(root, '.github/workflows/ci.yml'), '');
  fs.symlinkSync(os.tmpdir(), path.join(root, 'enlace'));
  assert.equal(agent.safeRel(root, 'enlace/x.js'), '');
});

test('sintaxis: detecta JavaScript, JSON y CSS rotos', async () => {
  assert.equal(await agent.syntaxError('a.js', 'const a = 1;\n'), null);
  assert.match(await agent.syntaxError('a.js', 'const a = ;\n'), /SyntaxError|Unexpected/);
  assert.equal(await agent.syntaxError('m.js', 'import x from "y";\nexport default x;\n'), null);
  assert.match(await agent.syntaxError('p.json', '{"a": }'), /JSON/);
  assert.match(await agent.syntaxError('s.css', 'a { color: red;'), /Llaves/);
  assert.equal(await agent.syntaxError('x.html', '<div>'), null);
});

test('agente: plan en JSON, cambio con bloques y corrección cuando el modelo se equivoca', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-la-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/precio.js'), 'function total(a, b) {\n  return a + b;\n}\nmodule.exports = {total};\n');
  fs.writeFileSync(path.join(root, '.env'), 'CLAVE=secreta\n');
  const calls = [];
  let editTry = 0;
  const ask = async (messages, o) => {
    const u = messages[messages.length - 1].content;
    calls.push({u, schema: !!o.schema});
    if (o.schema) return {text: JSON.stringify({pasos: [{archivo: 'src/precio.js', accion: 'modificar', que: 'aplicar IVA del 16 %'}, {archivo: '.env', accion: 'modificar', que: 'x'}, {archivo: 'src/iva.js', accion: 'crear', que: 'constante IVA'}]}), tokens: 50};
    if (/crear el archivo nuevo/.test(u)) return {text: '```js\nmodule.exports = {IVA: 0.16};\n```', tokens: 20};
    editTry++;
    if (editTry === 1) return {text: '<<<<<<< BUSCAR\nreturn a - b;\n=======\nreturn (a + b) * 1.16;\n>>>>>>> REEMPLAZAR', tokens: 10}; // no existe
    if (editTry === 2) return {text: '<<<<<<< BUSCAR\nreturn a + b;\n=======\nreturn (a + b * 1.16;\n>>>>>>> REEMPLAZAR', tokens: 10}; // sintaxis rota
    return {text: '<<<<<<< BUSCAR\n  return a + b;\n=======\n  return (a + b) * 1.16;\n>>>>>>> REEMPLAZAR', tokens: 10};
  };
  const out = await agent.run({root, task: 'agrega el IVA al total', ask, candidates: [{file: 'src/precio.js', symbols: ['total']}]});
  assert.equal(out.error, null);
  assert.match(fs.readFileSync(path.join(root, 'src/precio.js'), 'utf8'), /\(a \+ b\) \* 1\.16/);
  assert.equal(fs.readFileSync(path.join(root, 'src/iva.js'), 'utf8'), 'module.exports = {IVA: 0.16};\n');
  assert.equal(fs.readFileSync(path.join(root, '.env'), 'utf8'), 'CLAVE=secreta\n', 'el .env no se toca');
  assert.ok(!calls.some(c => c.u.includes('CLAVE=secreta')), 'el .env nunca se le muestra al modelo');
  assert.deepEqual(out.changed.sort(), ['src/iva.js', 'src/precio.js']);
  assert.equal(editTry, 3, 'reintenta con el error exacto hasta que queda bien');
  assert.ok(calls.some(c => /no existen en el archivo/.test(c.u)), 'le dice qué líneas no encontró');
  assert.ok(calls.some(c => /error de sintaxis/.test(c.u)), 'le pasa el error de sintaxis');
  assert.match(out.result, /\*\*Hecho\*\*[\s\S]*src\/precio\.js/);
});

test('agente: si nunca acierta, no deja el archivo roto y lo explica', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-la-'));
  fs.writeFileSync(path.join(root, 'a.js'), 'const a = 1;\n');
  const ask = async (m, o) => o.schema ? {text: '{"pasos":[{"archivo":"a.js","accion":"modificar","que":"x"}]}'} : {text: 'no sé'};
  const out = await agent.run({root, task: 'cambia a', ask, maxAttempts: 2});
  assert.ok(out.error);
  assert.equal(fs.readFileSync(path.join(root, 'a.js'), 'utf8'), 'const a = 1;\n');
  assert.match(out.result, /Pendiente/);
});

test('recetas: esqueletos según el proyecto', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-la-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({dependencies: {react: '1', express: '1'}}));
  assert.match(agent.recipesFor('crea un componente de tarjeta', root).join(' '), /React/);
  assert.match(agent.recipesFor('agrega un endpoint de usuarios', root).join(' '), /Express/);
  assert.equal(agent.recipesFor('cambia el color', root).length, 0);
});

test('herramientas: notas del proyecto, ejemplo a imitar y API real de los paquetes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-la-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({type: 'module', dependencies: {react: '19.0.0', vite: '7.0.0', tailwindcss: '^4.1.0', 'mini-lib': '1.2.3'}}));
  fs.mkdirSync(path.join(root, 'src/components'), {recursive: true});
  const card = "import {formatea} from 'mini-lib';\n\nexport default function TarjetaProducto({nombre}) {\n  return <div className='p-4'>{formatea(nombre)}</div>;\n}\n";
  fs.writeFileSync(path.join(root, 'src/components/TarjetaProducto.jsx'), card);
  fs.mkdirSync(path.join(root, 'node_modules/mini-lib'), {recursive: true});
  fs.writeFileSync(path.join(root, 'node_modules/mini-lib/package.json'), JSON.stringify({name: 'mini-lib', version: '1.2.3', types: 'index.d.ts'}));
  fs.writeFileSync(path.join(root, 'node_modules/mini-lib/index.d.ts'), 'export declare function formatea(x: string): string;\nexport declare const VERSION: string;\nexport { a as alias, type B };\n');
  const notes = agent.projectNotes(root, card);
  assert.match(notes, /React con Vite/);
  assert.match(notes, /ES modules/);
  assert.match(notes, /Tailwind 4/);
  assert.match(notes, /2 espacios/);
  const ex = agent.similarExample(root, 'src/components/TarjetaServicio.jsx', 4000);
  assert.match(ex, /TarjetaProducto\.jsx/);
  const api = agent.packageApis(root, card, 2000);
  assert.match(api, /mini-lib 1\.2\.3: formatea, VERSION, alias, B/);
  assert.equal(agent.packageApis(root, "import fs from 'fs';", 2000), '');
});

test('banco de pruebas: cuenta las tareas que de verdad quedaron bien', async () => {
  const bench = require(path.join(__dirname, '..', '..', 'lib', 'localbench'));
  // Un "modelo" que acierta todo menos el HTML
  const answers = {
    'styles.css': '<<<<<<< BUSCAR\n  background: #333333;\n=======\n  background: #0a7d4f;\n>>>>>>> REEMPLAZAR',
    'math.js': '<<<<<<< BUSCAR\n  return a - b;\n=======\n  return a + b;\n>>>>>>> REEMPLAZAR',
    'util.js': '<<<<<<< BUSCAR\nmodule.exports = {mayusculas};\n=======\nfunction minusculas(texto) {\n  return String(texto).toLowerCase();\n}\n\nmodule.exports = {mayusculas, minusculas};\n>>>>>>> REEMPLAZAR',
    'index.html': 'no sé',
    'calc.js': '<<<<<<< BUSCAR\n  let x = 0;\n  for (const p of precios) {\n    x += p;\n  }\n  return x;\n=======\n  let total = 0;\n  for (const p of precios) {\n    total += p;\n  }\n  return total;\n>>>>>>> REEMPLAZAR',
    'saludo.js': "```js\nfunction saludar(nombre) {\n  return 'Hola, ' + nombre;\n}\nmodule.exports = {saludar};\n```"
  };
  const ask = async (messages) => {
    const u = messages[messages.length - 1].content;
    const m = /PASO:[^`]*`([^`]+)`/.exec(u);
    return {text: m && answers[m[1]] ? answers[m[1]] : '', tokens: 1};
  };
  const r = await bench.runBench({ask, ctxChars: 8000});
  assert.equal(r.total, 6);
  assert.equal(r.passed, 5, JSON.stringify(r.results));
  assert.equal(r.results.find(x => x.id === 'html').ok, false);
});
