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
  const node = /^#!.*\bnode\b/.test(fs.readFileSync(path.join(dir, name), 'utf8'));
  fs.writeFileSync(path.join(dir, name + '.cmd'), '@if not exist "%~dp0' + name + '" exit /b 9009\r\n@"' + (node ? process.execPath : BASH) + '" "%~dp0' + name + '" %*\r\n');
}
/** Un .cmd por cada CLI falso de la carpeta. Devuelve los creados para borrarlos después. */
function shims(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n => !path.extname(n)).map(n => { shim(dir, n); return path.join(dir, n + '.cmd'); });
}

/**
 * Cierra lo que una suite dejó corriendo (Windows no deja borrar una carpeta en uso) y dice qué era.
 * Solo en CI: en una computadora personal podría cerrar programas que no son de la prueba.
 */
function killLeftovers(since) {
  if (!process.env.CI) return;
  const ps = `$s=[DateTimeOffset]::FromUnixTimeMilliseconds(${since}).LocalDateTime; Get-CimInstance Win32_Process | Where-Object { $_.CreationDate -ge $s -and $_.ProcessId -ne $PID -and $_.Name -match '^(node|bash|sh|cmd|git|chrome|msedge)\\.exe$' } | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)"; Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  const r = cp.spawnSync('powershell', ['-NoProfile', '-Command', ps], {encoding: 'utf8', timeout: 60000});
  const list = (r.stdout || '').split(/\r?\n/).filter(l => l.trim());
  if (list.length) console.log('  procesos que seguían abiertos:\n' + list.map(l => '    ' + l.slice(0, 200)).join('\n'));
}

if (module.parent == null || process.env.ARKON_TEST_PRELOAD) {
  const orig = cp.execSync;
  cp.execSync = (cmd, o = {}) => orig(cmd, {shell: BASH, ...o});
  process.env.ARKON_TEST_SH = BASH;
  os.homedir = () => path.resolve(process.env.HOME || process.env.USERPROFILE);
}
module.exports = {killLeftovers, BASH, env, shims, shim};
