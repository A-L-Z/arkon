'use strict';
// Predicción de la siguiente edición: después de que cambias algo, Arkon adivina el próximo cambio
// que vas a hacer en el mismo archivo y te lo ofrece con Tab.
//  1. Al instante y sin IA: si cambiaste un nombre (variable, función, clase, texto), propone el mismo
//     cambio en la siguiente aparición del nombre viejo.
//  2. Con la IA local (opcional): si no hay un patrón claro, le pregunta al modelo pequeño.

/** Una edición: {line, before, after} (texto completo de la línea antes y después). → {from, to} si fue un cambio de palabra. */
function wordChange(before, after) {
  if (before === after) return null;
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a++;
  let b = 0;
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++;
  // Se extiende al identificador completo
  const isW = c => /[\p{L}\p{N}_$]/u.test(c || '');
  let s = a; while (s > 0 && isW(before[s - 1]) && isW(after[s - 1])) s--;
  let eB = before.length - b, eA = after.length - b;
  while (eB < before.length && isW(before[eB]) && isW(after[eA])) { eB++; eA++; }
  const from = before.slice(s, eB), to = after.slice(s, eA);
  if (!from || !to || from === to) return null;
  if (!/^[\p{L}\p{N}_$]+$/u.test(from) || !/^[\p{L}\p{N}_$]+$/u.test(to)) return null;
  if (from.length < 2) return null;
  return {from, to};
}

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * Siguiente aparición del nombre viejo (después de la línea editada, y si no, antes), como palabra completa.
 * lines: el texto actual por líneas. Devuelve {line, col, from, to, preview} o null.
 */
function nextRename(lines, editedLine, change) {
  if (!change) return null;
  const re = new RegExp('(^|[^\\p{L}\\p{N}_$])(' + escapeRe(change.from) + ')(?![\\p{L}\\p{N}_$])', 'u');
  const order = [];
  for (let i = editedLine + 1; i < lines.length; i++) order.push(i);
  for (let i = 0; i <= editedLine; i++) order.push(i);
  for (const i of order) {
    const m = re.exec(lines[i]);
    if (!m) continue;
    const col = m.index + m[1].length;
    const preview = lines[i].slice(0, col) + change.to + lines[i].slice(col + change.from.length);
    return {line: i, col, from: change.from, to: change.to, preview};
  }
  return null;
}

/** Prompt corto para la IA local. */
function prompt(fileName, lines, recent, cursorLine) {
  const a = Math.max(0, cursorLine - 30), b = Math.min(lines.length, cursorLine + 30);
  const excerpt = lines.slice(a, b).map((l, i) => String(a + i + 1).padStart(4) + '| ' + l).join('\n');
  return 'Archivo: ' + fileName + '\nCambios recientes del usuario:\n' + recent.map(r => '- línea ' + (r.line + 1) + ': «' + r.before.trim() + '» → «' + r.after.trim() + '»').join('\n') +
    '\n\nCódigo:\n' + excerpt + '\n\n¿Cuál es la SIGUIENTE edición más probable para mantener el código coherente con esos cambios? ' +
    'Responde SOLO JSON: {"linea": N, "antes": "texto exacto de esa línea", "despues": "cómo debe quedar"} o {"linea": 0} si no hay ninguna clara.';
}

/** Respuesta de la IA → {line, before, after} validada contra el archivo actual (±3 líneas), o null. */
function parse(text, lines) {
  const m = /\{[\s\S]*\}/.exec(String(text || ''));
  if (!m) return null;
  let o; try { o = JSON.parse(m[0]); } catch { return null; }
  const n = Number(o.linea) - 1;
  if (!(n >= 0) || typeof o.antes !== 'string' || typeof o.despues !== 'string' || o.antes === o.despues) return null;
  for (const d of [0, -1, 1, -2, 2, -3, 3]) {
    const i = n + d;
    if (i >= 0 && i < lines.length && lines[i].trim() === o.antes.trim()) {
      const indent = /^\s*/.exec(lines[i])[0];
      const after = /^\s/.test(o.despues) ? o.despues : indent + o.despues.trim();
      if (after === lines[i]) return null;
      return {line: i, before: lines[i], after};
    }
  }
  return null;
}

module.exports = {wordChange, nextRename, prompt, parse};
