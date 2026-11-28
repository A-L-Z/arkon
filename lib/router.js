'use strict';
// Decide en local (sin gastar tokens) qué tan grande es una tarea:
//   small  → Codex directo, sin plan de Claude
//   medium → plan con el modelo económico (Haiku)
//   large  → plan con el modelo principal (Sonnet u otro configurado)

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const SMALL = ['color', 'colores', 'texto', 'typo', 'errata', 'ortografia', 'renombra', 'renombrar', 'margen', 'margin', 'padding',
  'espaciado', 'tamano', 'fuente', 'titulo', 'label', 'etiqueta', 'placeholder', 'icono', 'comentario', 'console.log',
  'indentacion', 'alinea', 'centra', 'borde', 'sombra', 'ancho', 'boton', 'enlace', 'elimina la linea',
  'arregla este error', 'corrige este error', 'warning', 'advertencia'];
const LARGE = ['sistema', 'modulo', 'arquitectura', 'refactor', 'refactoriza', 'reestructura', 'migracion', 'migra', 'base de datos',
  'esquema', 'autenticacion', 'login', 'registro de usuarios', 'roles', 'permisos', 'pagos', 'integracion', 'integra', 'api completa',
  'crud', 'dashboard', 'panel', 'reportes', 'todas las', 'todos los', 'toda la', 'varias pantallas', 'nueva pantalla', 'nueva pagina',
  'desde cero', 'websocket', 'tiempo real', 'notificaciones', 'despliegue', 'docker', 'pruebas para todo', 'seguridad', 'optimiza todo',
  'multiples', 'flujo completo', 'microservicio'];

function classify(text, mentions) {
  const t = norm(text);
  const words = t.split(/\s+/).filter(Boolean).length;
  let score = 0;
  const reasons = [];
  if (words <= 8) score -= 2; else if (words <= 15) score -= 1; else if (words <= 30) score += 0; else if (words <= 70) score += 1; else score += 3;
  const small = SMALL.filter(k => t.includes(k));
  const large = LARGE.filter(k => t.includes(k));
  score -= Math.min(2, small.length);
  score += Math.min(4, large.length) * 1.6;
  if (small.length) reasons.push(small[0]);
  if (large.length) reasons.push(large[0]);
  // Crear algo nuevo suele necesitar plan
  if (/\b(agrega|agregar|crea|crear|implementa|implementar|anade|construye|desarrolla|integra)\b/.test(t)) score += 0.7;
  const files = (mentions || []).filter(m => m.kind === 'file').length;
  const hasError = (mentions || []).some(m => m.kind === 'errors' || m.kind === 'selection');
  if (hasError) score -= 1.5;
  if (files === 1) score -= 0.5;
  if (files >= 3) score += 1.5;
  // Varias peticiones en un solo mensaje ("y además…", listas)
  const asks = (t.match(/\b(ademas|tambien|luego|despues)\b|^\s*[-*\d]+[.)]?\s/gm) || []).length;
  if (asks >= 2) score += 1.5;
  const size = score <= -1.8 ? 'small' : score >= 2 ? 'large' : 'medium';
  return {size, score: Math.round(score * 10) / 10, reason: reasons.join(', ')};
}

const LABEL = {small: 'Tarea pequeña → Codex directo', medium: 'Tarea mediana → plan con Haiku', large: 'Tarea grande → plan con Sonnet'};

module.exports = {classify, LABEL};
