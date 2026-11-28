'use strict';
// Al publicar, el identificador de la extensión cambia (publisher.nombre) y VS Code le asigna
// una carpeta de datos nueva. Esto copia el historial, la memoria y las skills de la versión anterior
// para que el usuario no pierda nada. Solo copia: nunca borra la carpeta antigua.
const fs = require('fs');
const path = require('path');

const OLD_NAMES = /\.(duo-ai-local|arkon)$/i;

function isEmpty(dir) {
  try { return !fs.readdirSync(dir).length; } catch { return true; }
}

function migrateStorage(currentDir) {
  if (!currentDir || !isEmpty(currentDir)) return null;
  const parent = path.dirname(currentDir);
  let candidates = [];
  try {
    candidates = fs.readdirSync(parent, {withFileTypes: true})
      .filter(d => d.isDirectory() && OLD_NAMES.test(d.name) && path.join(parent, d.name) !== currentDir && !isEmpty(path.join(parent, d.name)))
      .map(d => ({dir: path.join(parent, d.name), at: fs.statSync(path.join(parent, d.name)).mtimeMs}))
      .sort((a, b) => b.at - a.at);
  } catch { return null; }
  if (!candidates.length) return null;
  fs.mkdirSync(currentDir, {recursive: true});
  fs.cpSync(candidates[0].dir, currentDir, {recursive: true, errorOnExist: false, force: false});
  return candidates[0].dir;
}

module.exports = {migrateStorage};
