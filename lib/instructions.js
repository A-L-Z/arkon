'use strict';
// Instrucciones del proyecto compartidas: Codex (y otras IAs) leen AGENTS.md; Claude Code lee CLAUDE.md.
// Unificar = AGENTS.md tiene el contenido y CLAUDE.md lo importa con "@AGENTS.md", así ambos ven lo mismo.
const fs = require('fs');
const path = require('path');

const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };

function status(root) {
  if (!root) return null;
  const agents = read(path.join(root, 'AGENTS.md')), claude = read(path.join(root, 'CLAUDE.md'));
  const imports = claude !== null && /^\s*@AGENTS\.md\s*$/m.test(claude);
  return {agents: agents !== null, claude: claude !== null, unified: agents !== null && imports, imports};
}

/** Deja ambos archivos apuntando al mismo contenido sin perder nada. Devuelve qué hizo. */
function unify(root) {
  const fa = path.join(root, 'AGENTS.md'), fc = path.join(root, 'CLAUDE.md');
  const agents = read(fa), claude = read(fc);
  if (agents === null && claude === null) {
    fs.writeFileSync(fa, '# Instrucciones del proyecto\n\nReglas y convenciones que deben seguir todas las IAs (Claude, Codex, Grok).\n\n- \n');
    fs.writeFileSync(fc, '@AGENTS.md\n');
    return 'created';
  }
  if (agents === null) {
    fs.writeFileSync(fa, claude);
    fs.writeFileSync(fc, '@AGENTS.md\n');
    return 'moved';
  }
  if (claude === null) { fs.writeFileSync(fc, '@AGENTS.md\n'); return 'linked'; }
  if (/^\s*@AGENTS\.md\s*$/m.test(claude)) return 'already';
  fs.writeFileSync(fc, '@AGENTS.md\n\n' + claude);
  return 'imported';
}

module.exports = {status, unify};
