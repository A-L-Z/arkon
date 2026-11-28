'use strict';
// Mensaje de commit generado en local a partir de la tarea y de los archivos cambiados.
// Formato "Conventional Commits": tipo(alcance): resumen — sin gastar tokens.

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const TYPES = [
  ['fix', /\b(arregla|arreglar|corrige|corregir|soluciona|error|bug|falla|fallo|no funciona|fix)\b/],
  ['test', /\b(prueba|pruebas|test|tests)\b/],
  ['docs', /\b(documenta|documentacion|readme|comentarios)\b/],
  ['style', /\b(estilo|estilos|color|colores|diseno|css|margen|padding|fuente|alinea)\b/],
  ['refactor', /\b(refactor|refactoriza|reorganiza|limpia|simplifica|reestructura|renombra)\b/],
  ['perf', /\b(optimiza|rendimiento|rapido|lento|performance)\b/],
  ['chore', /\b(dependencia|dependencias|instala|actualiza la version|configuracion|config)\b/],
  ['feat', /./]
];

function scopeOf(files) {
  const dirs = files.map(f => f.path.split('/')).filter(p => p.length > 1);
  if (!dirs.length) return '';
  // Carpeta más común en el primer nivel útil (ignora src/)
  const counts = {};
  for (const parts of dirs) {
    const key = parts[0] === 'src' && parts.length > 2 ? parts[1] : parts[0];
    counts[key] = (counts[key] || 0) + 1;
  }
  const [best, n] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return n >= Math.ceil(files.length / 2) ? best.replace(/[^a-z0-9_-]/gi, '').toLowerCase() : '';
}

function summary(task) {
  let s = String(task || '').replace(/@\S+/g, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(por favor|oye|quiero que|necesito que|puedes|podrias|haz que|hazme)\s+/i, '');
  s = s.charAt(0).toLowerCase() + s.slice(1);
  s = s.replace(/[.\s]+$/, '');
  return s.length > 64 ? s.slice(0, 61).replace(/\s+\S*$/, '') + '…' : s;
}

/** {subject, body} */
function generate(task, files) {
  files = files || [];
  const t = norm(task);
  const type = TYPES.find(([, re]) => re.test(t))[0];
  const scope = scopeOf(files);
  const subject = type + (scope ? '(' + scope + ')' : '') + ': ' + (summary(task) || 'cambios');
  const lines = files.slice(0, 15).map(f => '- ' + f.path + (f.status === 'A' ? ' (nuevo)' : f.status === 'D' ? ' (eliminado)' : ''));
  if (files.length > 15) lines.push('- … y ' + (files.length - 15) + ' más');
  return {subject, body: lines.join('\n')};
}

module.exports = {generate};
