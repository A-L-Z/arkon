'use strict';
// En Windows las pruebas usan Git Bash para los CLIs falsos y los setup.sh.
// - Como módulo (run.js): prepara PATH, carpetas temporales y un .cmd por cada CLI falso (así se instalan de verdad con npm).
// - Con --require (cada suite): los comandos de shell de las propias pruebas van a bash y la carpeta personal es HOME.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const BASH = [process.env.ProgramFiles, process.env.ProgramW6432, 'C:\\Program Files'].filter(Boolean).map(d => path.join(d, 'Git', 'bin', 'bash.exe')).find(f => fs.existsSync(f)) || 'bash';
// "/tmp" para Node es <unidad>:\tmp. Git Bash fija su /tmp con el primer bash abierto en la sesión,
// así que <unidad>:\tmp se enlaza a esa carpeta para que los dos lean y escriban en el mismo sitio.
const TMP = path.resolve('/tmp');

function env() {
  if (!fs.existsSync(TMP)) fs.symlinkSync(cp.execFileSync(BASH, ['-c', 'cygpath -w /tmp'], {encoding: 'utf8'}).trim(), TMP, 'junction');
  return {TEMP: TMP, TMP, TMPDIR: TMP};
}

function shim(dir, name) {
  fs.writeFileSync(path.join(dir, name + '.cmd'), '@if not exist "%~dp0' + name + '" exit /b 9009\r\n@"' + BASH + '" "%~dp0' + name + '" %*\r\n');
}
/** Un .cmd por cada CLI falso de la carpeta. Devuelve los creados para borrarlos después. */
function shims(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n => !path.extname(n)).map(n => { shim(dir, n); return path.join(dir, n + '.cmd'); });
}

if (module.parent == null || process.env.ARKON_TEST_PRELOAD) {
  const orig = cp.execSync;
  cp.execSync = (cmd, o = {}) => orig(cmd, {shell: BASH, ...o});
  os.homedir = () => path.resolve(process.env.HOME || process.env.USERPROFILE);
}
module.exports = {BASH, env, shims, shim};
