'use strict';
// Banco de pruebas de la IA local: tareas pequeñas y reales sobre un proyecto de ejemplo, para medir
// cuántas resuelve tu modelo con las herramientas de Arkon (y comparar después de cada mejora).
// Todo corre en una carpeta temporal; nada toca tus proyectos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFile} = require('child_process');
const agent = require('./localagent');

const FILES = {
  'package.json': JSON.stringify({name: 'banco', version: '1.0.0', main: 'math.js'}, null, 2) + '\n',
  'math.js': "function suma(a, b) {\n  return a - b;\n}\n\nfunction doble(n) {\n  return n * 2;\n}\n\nmodule.exports = {suma, doble};\n",
  'util.js': "function mayusculas(texto) {\n  return String(texto).toUpperCase();\n}\n\nmodule.exports = {mayusculas};\n",
  'calc.js': "function calcular(precios) {\n  let x = 0;\n  for (const p of precios) {\n    x += p;\n  }\n  return x;\n}\n\nmodule.exports = {calcular};\n",
  'styles.css': ".btn {\n  background: #333333;\n  color: #ffffff;\n  padding: 8px 16px;\n}\n\n.titulo {\n  font-size: 24px;\n}\n",
  'index.html': "<!DOCTYPE html>\n<html lang=\"es\">\n<head>\n  <meta charset=\"utf-8\">\n  <title>Contacto</title>\n  <link rel=\"stylesheet\" href=\"styles.css\">\n</head>\n<body>\n  <h1 class=\"titulo\">Contacto</h1>\n  <form id=\"contacto\">\n    <label for=\"nombre\">Nombre</label>\n    <input id=\"nombre\" name=\"nombre\">\n  </form>\n</body>\n</html>\n"
};

// check(dir) → true si quedó bien. Las comprobaciones con código corren en otro proceso con tiempo límite.
const TASKS = [
  {id: 'css', title: 'Cambiar un color en CSS', task: 'Cambia el color de fondo de .btn a #0a7d4f en @styles.css',
    check: d => /\.btn\s*\{[^}]*background(-color)?\s*:\s*#0a7d4f/i.test(read(d, 'styles.css'))},
  {id: 'bug', title: 'Corregir un error', task: 'La función suma de @math.js resta en lugar de sumar. Corrígela.',
    check: d => node(d, "const m=require('./math.js');process.exit(m.suma(2,3)===5&&m.doble(4)===8?0:1)")},
  {id: 'func', title: 'Agregar una función', task: 'Agrega a @util.js una función minusculas(texto) que regrese el texto en minúsculas y expórtala junto a mayusculas.',
    check: d => node(d, "const u=require('./util.js');process.exit(u.minusculas('HoLa')==='hola'&&u.mayusculas('a')==='A'?0:1)")},
  {id: 'html', title: 'Agregar un botón en HTML', task: 'Agrega dentro del formulario de @index.html un botón de tipo submit con el texto Enviar.',
    check: d => /<form[\s\S]*<button[^>]*type=["']submit["'][^>]*>\s*Enviar\s*<\/button>[\s\S]*<\/form>/i.test(read(d, 'index.html'))},
  {id: 'rename', title: 'Renombrar una variable', task: 'En @calc.js renombra la variable x a total.',
    check: d => !/\bx\b/.test(read(d, 'calc.js')) && /\btotal\b/.test(read(d, 'calc.js')) && node(d, "process.exit(require('./calc.js').calcular([1,2,3])===6?0:1)")},
  {id: 'new', title: 'Crear un archivo nuevo', task: 'Crea @saludo.js que exporte con module.exports una función saludar(nombre) que regrese "Hola, " seguido del nombre.',
    check: d => node(d, "process.exit(require('./saludo.js').saludar('Ana')==='Hola, Ana'?0:1)")}
];

const read = (d, f) => { try { return fs.readFileSync(path.join(d, f), 'utf8'); } catch { return ''; } };
let nodeResults = null;
function node(dir, code) {
  // Síncrono en apariencia para el check; se resuelve en run() con una promesa
  nodeResults.push(new Promise(resolve => execFile(process.execPath, ['-e', code], {cwd: dir, timeout: 8000, windowsHide: true}, err => resolve(!err))));
  return true;
}

async function check(t, dir) {
  nodeResults = [];
  const sync = t.check(dir);
  const results = await Promise.all(nodeResults);
  nodeResults = null;
  return !!sync && results.every(Boolean);
}

/** opts: {ask, ctxChars, tiny, onProgress, cancelled, only:[ids]} → {passed, total, ms, results:[{id, title, ok, error}]} */
async function runBench(opts) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-banco-'));
  const t0 = Date.now();
  const results = [];
  try {
    const list = TASKS.filter(t => !opts.only || opts.only.includes(t.id));
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (opts.cancelled && opts.cancelled()) break;
      const dir = path.join(base, t.id);
      fs.mkdirSync(dir);
      for (const [f, c] of Object.entries(FILES)) fs.writeFileSync(path.join(dir, f), c);
      if (opts.onProgress) opts.onProgress('Prueba ' + (i + 1) + ' de ' + list.length + ': ' + t.title + '…');
      let error = '';
      try {
        const out = await agent.run({root: dir, task: t.task, ask: opts.ask, ctxChars: opts.ctxChars, tiny: opts.tiny, maxAttempts: 3, cancelled: opts.cancelled});
        if (out.error) error = String(out.error.message || out.error).slice(0, 160);
      } catch (e) { error = String(e.message || e).slice(0, 160); }
      results.push({id: t.id, title: t.title, ok: await check(t, dir), error});
    }
  } finally { try { fs.rmSync(base, {recursive: true, force: true}); } catch {} }
  return {passed: results.filter(r => r.ok).length, total: results.length, ms: Date.now() - t0, results};
}

module.exports = {runBench, TASKS, FILES};
