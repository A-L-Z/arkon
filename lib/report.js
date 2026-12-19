'use strict';
// "Reportar un problema": arma un informe para GitHub SIN datos personales.
// Nada se envía solo: Arkon te lo muestra, tú lo revisas y decides si lo abres en GitHub.
const os = require('os');
const {redact} = require('./secrets');

const REPO = 'A-L-Z/arkon';

/** Quita lo que te identifica: claves, tu carpeta personal, tu usuario, correos e IPs. */
function sanitize(text, who = {}) {
  let out = redact(String(text || '')).text;
  const home = who.home || os.homedir();
  let user = who.user;
  if (user === undefined) { try { user = os.userInfo().username; } catch { user = ''; } }
  if (home && home.length > 1) out = out.split(home).join('~');
  if (user && user.length > 2) out = out.replace(new RegExp('\\b' + user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi'), '<usuario>');
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<correo>');
  out = out.replace(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, m => /^(127\.|0\.0\.0\.0)/.test(m) ? m : '<ip>');
  out = out.replace(/\b(token|key|clave)=([A-Za-z0-9_\-]{12,})/gi, '$1=<oculto>');
  return out;
}

/** info: {what, version, editor, vscodeVersion, platform, arch, release, node, motor, agents, settings, errors[], log} */
function build(info, who) {
  const L = [];
  L.push('## Qué pasó', '', String(info.what || '(sin descripción)').trim(), '');
  L.push('## Entorno', '');
  L.push('- Arkon: ' + info.version + (info.editor ? ' · ' + info.editor : '') + (info.vscodeVersion ? ' (base ' + info.vscodeVersion + ')' : ''));
  L.push('- Sistema: ' + [info.platform, info.arch, info.release].filter(Boolean).join(' ') + (info.node ? ' · Node ' + info.node : ''));
  L.push('- Motor en segundo plano: ' + (info.motor ? 'sí' : 'no'));
  if (info.agents && Object.keys(info.agents).length) L.push('- IAs: ' + Object.entries(info.agents).map(([k, v]) => k + (v ? ' ✓' : ' ✗')).join(', '));
  if (info.settings) L.push('- Ajustes: ' + Object.entries(info.settings).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => k + '=' + v).join(', '));
  L.push('');
  if (info.errors && info.errors.length) {
    L.push('## Errores recientes', '');
    for (const e of info.errors.slice(-3)) L.push('```', String(e).slice(-1200), '```', '');
  }
  if (info.log) L.push('<details><summary>Registro del motor (últimas líneas)</summary>', '', '```', String(info.log).split('\n').slice(-40).join('\n'), '```', '', '</details>', '');
  return sanitize(L.join('\n'), who);
}

/**
 * Dirección para abrir un issue nuevo con el título. El informe va en el portapapeles (se pega con Ctrl+V):
 * así no se pierde nada aunque sea largo ni se rompe con caracteres especiales en la dirección.
 */
function issueUrl(title, repo = REPO) {
  const clean = String(title || 'Problema').replace(/[^\p{L}\p{N} .,:;¿?¡!()'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Problema';
  return 'https://github.com/' + repo + '/issues/new?labels=bug&title=' + encodeURIComponent(clean) + '&body=' + encodeURIComponent('Pega aquí el informe de Arkon (ya está copiado): Ctrl+V');
}

module.exports = {sanitize, build, issueUrl, REPO};
