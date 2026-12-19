'use strict';
// Modo especificación: antes de programar, Arkon escribe con Claude
//   1. requisitos.md  — qué debe hacer (historias y criterios de aceptación)
//   2. diseno.md      — cómo se hará (componentes, datos, archivos)
//   3. tareas.md      — tareas pequeñas, en orden, ligadas a los requisitos
// Tú apruebas cada paso; después Codex hace las tareas una por una y las va marcando.
// Todo vive en tu proyecto (.arkon/specs/<nombre>/) y puedes editarlo a mano: Arkon siempre lee lo último.
const fs = require('fs');
const path = require('path');

const STAGES = ['requisitos', 'diseno', 'tareas', 'ejecutando', 'terminado'];
const FILES = {requisitos: 'requisitos.md', diseno: 'diseno.md', tareas: 'tareas.md'};
const TITLES = {requisitos: 'Requisitos', diseno: 'Diseño', tareas: 'Tareas', ejecutando: 'Haciendo las tareas', terminado: 'Terminada'};

function slug(text) {
  const s = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (s.split('-').slice(0, 6).join('-') || 'especificacion').slice(0, 48);
}

function dir(project, id) { return path.join(project, '.arkon', 'specs', id); }

function create(project, request) {
  let id = slug(request), n = 2;
  while (fs.existsSync(dir(project, id))) id = slug(request) + '-' + n++;
  fs.mkdirSync(dir(project, id), {recursive: true});
  const st = {id, title: String(request).split('\n')[0].slice(0, 90), request: String(request).slice(0, 8000), stage: 'requisitos', created: Date.now()};
  saveState(project, id, st);
  return st;
}

function state(project, id) { try { return JSON.parse(fs.readFileSync(path.join(dir(project, id), 'estado.json'), 'utf8')); } catch { return null; } }
function saveState(project, id, st) { fs.writeFileSync(path.join(dir(project, id), 'estado.json'), JSON.stringify(st, null, 1)); }
function read(project, id, stage) { try { return fs.readFileSync(path.join(dir(project, id), FILES[stage]), 'utf8'); } catch { return ''; } }
function write(project, id, stage, text) { fs.writeFileSync(path.join(dir(project, id), FILES[stage]), String(text).trim() + '\n'); }

/** Especificaciones del proyecto (la más reciente primero). */
function list(project) {
  let names = [];
  try { names = fs.readdirSync(path.join(project, '.arkon', 'specs')); } catch { return []; }
  return names.map(n => state(project, n)).filter(Boolean).sort((a, b) => (b.updated || b.created) - (a.updated || a.created));
}

/**
 * Tareas de tareas.md:  "- [ ] 2. Texto (requisitos: 1.1, 2.3)"  con sub-viñetas como detalle.
 * Devuelve [{n, text, done, reqs:[...], detail, line}]
 */
function parseTasks(md) {
  const out = [];
  const lines = String(md || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*[-*]\s+\[( |x|X)\]\s+(?:(\d+(?:\.\d+)*)[.)]?\s+)?(.+)$/.exec(lines[i]);
    if (!m || /^\s{2,}/.test(lines[i]) && out.length && !m[2]) {
      if (out.length && /^\s{2,}\S/.test(lines[i])) out[out.length - 1].detail += (out[out.length - 1].detail ? '\n' : '') + lines[i].trim();
      continue;
    }
    const text = m[3].trim();
    const req = /\(?_?(?:requisitos?|req)\s*:?\s*([\d.,\s]+)_?\)?\s*$/i.exec(text);
    out.push({n: m[2] || String(out.length + 1), text: (req ? text.slice(0, req.index) : text).replace(/\*\*/g, '').trim(), done: m[1].toLowerCase() === 'x',
      reqs: req ? req[1].split(/[,\s]+/).filter(Boolean) : [], detail: '', line: i});
  }
  return out;
}

/** Marca (o desmarca) una tarea en tareas.md sin tocar lo demás. */
function markTask(md, n, done = true) {
  const lines = String(md || '').split('\n');
  const t = parseTasks(md).find(x => x.n === String(n));
  if (!t) return md;
  lines[t.line] = lines[t.line].replace(/\[( |x|X)\]/, done ? '[x]' : '[ ]');
  return lines.join('\n');
}

function nextTask(md) { return parseTasks(md).find(t => !t.done) || null; }

// ---------- lo que se le pide a Claude ----------
const SYSTEM = 'Eres el analista de Arkon. Escribes especificaciones claras y verificables en español, en Markdown, sin relleno. ' +
  'No escribes código de la solución. Solo el documento pedido, sin explicaciones antes ni después.';

function requirementsPrompt(request, project) {
  return 'SOLICITUD DEL USUARIO:\n' + request + '\n\n' + (project ? 'PROYECTO (resumen):\n' + project + '\n\n' : '') +
    'Escribe requisitos.md con este formato:\n# Requisitos: <título corto>\n\n## Introducción\n<2-4 líneas: qué se quiere y para quién>\n\n' +
    '## Requisito 1: <nombre>\n**Historia:** Como <rol>, quiero <qué>, para <para qué>.\n\n**Criterios de aceptación**\n1. CUANDO <situación> ENTONCES el sistema DEBE <resultado verificable>\n2. SI <condición> ENTONCES el sistema DEBE <resultado>\n\n' +
    '(Repite para cada requisito. Numera los criterios como 1.1, 1.2… al referirte a ellos. Incluye casos de error y bordes. Máximo 8 requisitos. Si algo no está claro, escribe una sección final "## Preguntas" con lo que habría que decidir.)';
}

function designPrompt(request, requirements, project, code) {
  return 'SOLICITUD:\n' + request + '\n\nREQUISITOS APROBADOS:\n' + requirements + '\n\n' + (project ? 'PROYECTO (resumen):\n' + project + '\n\n' : '') + (code ? 'CÓDIGO RELEVANTE:\n' + code + '\n\n' : '') +
    'Escribe diseno.md con: # Diseño, ## Resumen, ## Arquitectura (componentes y cómo se conectan; puedes usar un diagrama ```mermaid flowchart), ' +
    '## Datos (modelos, campos, validaciones), ## Archivos (lista `ruta` — crear/modificar: para qué), ## Manejo de errores, ## Pruebas (qué se va a probar). ' +
    'Usa lo que ya existe en el proyecto (mismo framework, estilos y convenciones). Sé concreto y breve.';
}

function tasksPrompt(requirements, design) {
  return 'REQUISITOS:\n' + requirements + '\n\nDISEÑO:\n' + design + '\n\n' +
    'Escribe tareas.md: # Tareas y una lista de casillas en orden de ejecución, de 3 a 12 tareas. Formato EXACTO de cada una:\n' +
    '- [ ] 1. <qué hacer, concreto y pequeño (un archivo o una pieza)> (requisitos: 1.1, 1.2)\n  - <detalle opcional en sub-viñetas>\n' +
    'Cada tarea se debe poder hacer y comprobar sola, construyendo sobre la anterior. Incluye las pruebas dentro de las tareas (no al final todas juntas).';
}

function revisePrompt(stage, current, feedback) {
  return 'DOCUMENTO ACTUAL (' + FILES[stage] + '):\n' + current + '\n\nCAMBIOS QUE PIDE EL USUARIO:\n' + feedback + '\n\nReescribe el documento completo con esos cambios, con el mismo formato.';
}

/** Lo que recibe Codex para una tarea: requisitos, diseño y la tarea con su detalle. */
function taskContext(project, id, task) {
  const req = read(project, id, 'requisitos'), des = read(project, id, 'diseno');
  return 'ESPECIFICACIÓN (.arkon/specs/' + id + '/). Respeta los requisitos y el diseño; haz SOLO esta tarea.\n\n' +
    '### Tarea ' + task.n + '\n' + task.text + (task.detail ? '\n' + task.detail : '') + (task.reqs.length ? '\nCubre los requisitos: ' + task.reqs.join(', ') : '') +
    '\n\n### Requisitos\n' + req.slice(0, 9000) + '\n\n### Diseño\n' + des.slice(0, 9000);
}

module.exports = {STAGES, FILES, TITLES, SYSTEM, slug, dir, create, state, saveState, read, write, list, parseTasks, markTask, nextTask,
  requirementsPrompt, designPrompt, tasksPrompt, revisePrompt, taskContext};
