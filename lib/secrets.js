'use strict';
// Oculta secretos antes de enviar texto a Claude o Codex.
// Se reemplaza solo el valor y se conserva el nombre, para que el contexto siga siendo útil.

const RULES = [
  // Bloques de clave privada
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, () => '[CLAVE PRIVADA OCULTA]'],
  // Tokens con prefijo conocido
  [/\b(sk-(?:ant-|proj-|live-|test-)?[A-Za-z0-9_\-]{16,})/g, () => '[SECRETO]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, () => '[SECRETO]'],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, () => '[SECRETO]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, () => '[SECRETO]'],
  [/\bAIza[0-9A-Za-z_\-]{30,}/g, () => '[SECRETO]'],
  [/\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g, () => '[SECRETO]'],
  [/\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}/g, () => '[JWT OCULTO]'],
  // Cadenas de conexión con usuario:contraseña
  [/\b([a-z][a-z0-9+.\-]*:\/\/[^\s:@\/'"]+:)([^\s@'"]{3,})(@)/gi, (m, a, b, c) => a + '[OCULTO]' + c],
  // nombre = "valor" para nombres sensibles (JS, JSON, YAML, .env, Python…)
  [/\b([A-Za-z0-9_]*(?:secret|token|api[_-]?key|apikey|passw(?:or)?d|pwd|private[_-]?key|client[_-]?secret|access[_-]?key|auth[_-]?key|credential)[A-Za-z0-9_]*["']?\s*[:=]\s*)(["'`])([^"'`\n]{4,})\2/gi,
    (m, k, q, v) => /^(process\.env|os\.environ|\$\{|<|\*{3}|x{3}|\[(SECRETO|OCULTO|JWT))/i.test(v) ? m : k + q + '[OCULTO]' + q],
  [/^(\s*(?:export\s+)?[A-Z0-9_]*(?:SECRET|TOKEN|API_?KEY|PASSWORD|PASSWD|PWD|PRIVATE_KEY|ACCESS_KEY|CREDENTIAL)[A-Z0-9_]*\s*=\s*)([^\s#'"][^\s#]{3,})/gm, (m, k) => k + '[OCULTO]']
];

function redact(text) {
  let count = 0;
  let out = String(text || '');
  for (const [re, fn] of RULES) {
    out = out.replace(re, (...args) => {
      const r = fn(...args);
      if (r !== args[0]) count++;
      return r;
    });
  }
  return {text: out, count};
}

module.exports = {redact};
