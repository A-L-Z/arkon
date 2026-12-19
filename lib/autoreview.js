'use strict';
// Revisión automática: deja trabajar a la IA sin pedirte permiso a cada rato, pero se detiene
// cuando algo es delicado (borrar archivos, claves, base de datos, publicar, pagos, CI…).

const PLAN_RULES = [
  {id: 'borrar', why: 'borra archivos o carpetas', re: /\b(rm\s+-r?f|rmdir|elimin[ae]r?|borr[ae]r?|delete|remove)\b[^\n]{0,60}\b(archivos?|carpetas?|directorios?|files?|folders?|directory|todo|all)\b/i},
  {id: 'datos', why: 'cambia la base de datos (migraciones, borrar tablas o datos)', re: /\b(drop\s+(table|database|column)|truncate\s+table|migraci[oó]n|migration|delete\s+from|alter\s+table)\b/i},
  {id: 'claves', why: 'toca claves, contraseñas o archivos .env', re: /(\.env\b|credenciales|credentials|secret|api[_ -]?key|clave privada|private key|id_rsa|\.pem\b)/i},
  {id: 'publicar', why: 'publica, despliega o sube a GitHub', re: /\b(git\s+push|npm\s+publish|deploy|despleg|publica(r|rlo)?\s+(en|a)\b|vercel\s+--prod|force[- ]push)\b/i},
  {id: 'seguridad', why: 'cambia el inicio de sesión, permisos o pagos', re: /\b(autenticaci[oó]n|authentication|login|contraseñas?|passwords?|permisos|roles?|stripe|pagos?|payments?|tarjetas?)\b/i},
  {id: 'ci', why: 'cambia la integración continua (GitHub Actions)', re: /\.github\/workflows|github actions/i}
];

/** Riesgos de un plan: [{id, why}] (vacío = se puede aprobar solo). */
function reviewPlan(text) {
  const t = String(text || '');
  return PLAN_RULES.filter(r => r.re.test(t)).map(({id, why}) => ({id, why}));
}

/**
 * Riesgos de los cambios ya hechos: files = [{path, status, add, del}], diffs = {ruta: texto del diff} (opcional).
 */
function reviewChanges(files, diffs = {}) {
  const out = [];
  const list = files || [];
  const deleted = list.filter(f => f.status === 'D' && !/(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\./.test(f.path));
  if (deleted.length) out.push({id: 'borrar', why: 'borró ' + deleted.length + (deleted.length === 1 ? ' archivo' : ' archivos') + ': ' + deleted.slice(0, 4).map(f => f.path).join(', ')});
  const secrets = list.filter(f => /(^|\/)\.env(\.|$)|credentials|secrets?\.(json|ya?ml)|\.pem$|\.key$|id_rsa/.test(f.path));
  if (secrets.length) out.push({id: 'claves', why: 'cambió archivos de claves: ' + secrets.map(f => f.path).join(', ')});
  const ci = list.filter(f => /^\.github\/workflows\//.test(f.path));
  if (ci.length) out.push({id: 'ci', why: 'cambió GitHub Actions: ' + ci.map(f => f.path).join(', ')});
  const pkg = list.find(f => /(^|\/)package\.json$/.test(f.path));
  if (pkg && /^\+\s*"(pre|post)?install"\s*:|^\+\s*"prepare"\s*:/m.test(diffs[pkg.path] || '')) out.push({id: 'scripts', why: 'agregó un script que se ejecuta al instalar (package.json)'});
  const big = list.reduce((a, f) => a + (f.del || 0), 0);
  if (big >= 400) out.push({id: 'grande', why: 'quitó ' + big + ' líneas'});
  return out;
}

module.exports = {reviewPlan, reviewChanges, PLAN_RULES};
