'use strict';
// Revisión de Pull Requests dentro de Arkon: leer el diff de GitHub por archivo, ubicar los comentarios
// en su línea, pedir a la IA una revisión con comentarios por línea y publicarla en GitHub.
const {redact} = require('./secrets');

/** Parche de un archivo (formato unificado) → filas [{t:'hunk'|'add'|'del'|'ctx', text, oldLine, newLine}] */
function parsePatch(patch) {
  const rows = [];
  let o = 0, n = 0;
  for (const raw of String(patch || '').split('\n')) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
    if (h) { o = +h[1]; n = +h[2]; rows.push({t: 'hunk', text: raw}); continue; }
    if (raw.startsWith('\\')) continue; // "\ No newline at end of file"
    const c = raw[0];
    if (c === '+') rows.push({t: 'add', text: raw.slice(1), newLine: n++});
    else if (c === '-') rows.push({t: 'del', text: raw.slice(1), oldLine: o++});
    else if (rows.length) rows.push({t: 'ctx', text: raw.slice(1), oldLine: o++, newLine: n++});
  }
  return rows;
}

/** Líneas del archivo nuevo que GitHub acepta para comentar (las que aparecen en el diff). */
function commentableLines(patch) {
  return new Set(parsePatch(patch).filter(r => r.newLine).map(r => r.newLine));
}

/** Diff para la IA: archivos con número de línea nuevo, sin archivos de claves y con secretos ocultos. */
function diffForAi(files, max = 60000, isSecretFile = () => false) {
  let out = '';
  for (const f of files) {
    if (!f.patch || isSecretFile(f.filename || f.path)) continue;
    const rows = parsePatch(f.patch);
    let block = '### ' + (f.filename || f.path) + '\n';
    for (const r of rows) block += r.t === 'hunk' ? r.text + '\n' : (r.t === 'add' ? '+' : r.t === 'del' ? '-' : ' ') + (r.newLine ? String(r.newLine).padStart(5) : '     ') + ' | ' + r.text + '\n';
    if (out.length + block.length > max) { out += '\n(El diff se recortó por tamaño.)\n'; break; }
    out += block + '\n';
  }
  return redact(out).text;
}

const PROMPT = 'Revisa este Pull Request como un revisor senior. Busca errores reales, seguridad, casos que se rompen, rendimiento y código difícil de mantener. ' +
  'No comentes estilo menor ni cosas que ya están bien. Cada comentario va en una línea NUEVA del diff (el número después de + o espacio). ' +
  'Responde SOLO con JSON: {"resumen":"1-3 frases","veredicto":"aprobar|cambios|comentar","comentarios":[{"archivo":"ruta","linea":12,"gravedad":"alta|media|baja","comentario":"qué está mal y por qué","sugerencia":"código o cambio concreto (opcional)"}]}';

/** Respuesta de la IA → {summary, verdict, comments:[{path, line, sev, body}], general:[…fuera del diff]} */
function parseReview(text, files) {
  const m = /\{[\s\S]*\}/.exec(String(text || ''));
  let obj = {};
  try { obj = m ? JSON.parse(m[0]) : {}; } catch { obj = {}; }
  const valid = new Map(files.map(f => [f.filename || f.path, commentableLines(f.patch)]));
  const comments = [], general = [];
  for (const c of Array.isArray(obj.comentarios) ? obj.comentarios.slice(0, 30) : []) {
    if (!c || !c.comentario) continue;
    const p = String(c.archivo || '').replace(/^\.?\//, '');
    const line = Number(c.linea);
    const sev = ['alta', 'media', 'baja'].includes(c.gravedad) ? c.gravedad : 'media';
    const body = String(c.comentario).trim().slice(0, 2000) + (c.sugerencia ? '\n\n```suggestion\n' + String(c.sugerencia).trim().slice(0, 2000) + '\n```' : '');
    if (valid.has(p) && valid.get(p).has(line)) comments.push({path: p, line, sev, body});
    else general.push({path: p, line: line || 0, sev, body});
  }
  const verdict = ['aprobar', 'cambios', 'comentar'].includes(obj.veredicto) ? obj.veredicto : (comments.some(c => c.sev === 'alta') ? 'cambios' : 'comentar');
  return {summary: String(obj.resumen || (text && !m ? String(text).slice(0, 600) : '')).slice(0, 1200), verdict, comments, general};
}

/** Cuerpo de la revisión que se publica (lo general va aquí; lo de cada línea, en su línea). */
function reviewBody(summary, general) {
  let s = String(summary || '').trim();
  if (general && general.length) s += '\n\n' + general.map(g => '- ' + (g.path ? '`' + g.path + (g.line ? ':' + g.line : '') + '` ' : '') + g.body.split('\n')[0]).join('\n');
  return (s + '\n\n_Revisión hecha con Arkon._').trim();
}

module.exports = {parsePatch, commentableLines, diffForAi, parseReview, reviewBody, PROMPT};
