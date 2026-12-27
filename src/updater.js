'use strict';
// Auto-actualización: avisa cuando hay versión nueva y la instala con un clic.
// - Editor Arkon: descarga el instalador de tu sistema, comprueba su huella y lo instala al cerrar.
// - Extensión en VS Code: descarga el .vsix y lo instala.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawn} = require('child_process');
const up = require('../lib/update');
const {vscode, VERSION, isArkonEditor} = require('./shared');

const cfg = () => vscode.workspace.getConfiguration('duoAI');
const EXT_REPO = 'A-L-Z/arkon';
const DONATE_URL = 'https://github.com/sponsors/A-L-Z';

/** Versión y repositorio del editor (product.json), o null si es una compilación de desarrollo. */
function editorInfo() {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(vscode.env.appRoot, 'product.json'), 'utf8'));
    const v = String(p.arkonVersion || '');
    return {version: /^\d+\.\d+\.\d+/.test(v) ? v : '', repo: p.arkonUpdateRepo || 'A-L-Z/arkon-editor'};
  } catch { return {version: '', repo: 'A-L-Z/arkon-editor'}; }
}

function target() {
  if (isArkonEditor()) { const e = editorInfo(); return {kind: 'editor', current: e.version, repo: e.repo, name: 'el editor Arkon'}; }
  return {kind: 'extension', current: VERSION, repo: EXT_REPO, name: 'la extensión Arkon'};
}

/** Cómo se puede instalar automáticamente en esta computadora (o null = abrir la página). */
function editorInstallPlan() {
  const appRoot = vscode.env.appRoot;
  const home = os.homedir();
  if (process.platform === 'linux') {
    const dest = path.join(home, '.local', 'share', 'arkon-editor');
    if (!appRoot.startsWith(dest + path.sep)) return null; // instalado con .deb/.rpm: se actualiza con el paquete
    return {platform: 'linux', dest, launch: fs.existsSync(path.join(home, '.local', 'bin', 'arkon')) ? path.join(home, '.local', 'bin', 'arkon') : path.join(dest, 'bin', 'arkon')};
  }
  if (process.platform === 'darwin') {
    const bundle = path.resolve(appRoot, '..', '..', '..');
    if (!bundle.endsWith('.app')) return null;
    try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); } catch { return null; }
    return {platform: 'darwin', bundle};
  }
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || '';
    if (!local || !appRoot.toLowerCase().startsWith(path.join(local, 'Programs').toLowerCase())) return null; // instalación desde .zip
    return {platform: 'win32'};
  }
  return null;
}

/** Linux con el editor instalado por paquete (.deb o .rpm): 'deb' | 'rpm' | null. */
function linuxPackageKind() {
  if (process.platform !== 'linux') return null;
  const appRoot = vscode.env.appRoot || '';
  if (appRoot.startsWith(path.join(os.homedir(), '.local') + path.sep)) return null;
  const {execFileSync} = require('child_process');
  const owns = (cmd, args) => { try { execFileSync(cmd, args, {stdio: 'ignore', timeout: 4000}); return true; } catch { return false; } };
  if (fs.existsSync('/usr/bin/dpkg') && owns('dpkg', ['-S', appRoot])) return 'deb';
  if (fs.existsSync('/usr/bin/rpm') && owns('rpm', ['-qf', appRoot])) return 'rpm';
  return null;
}

/** Instalado con .deb/.rpm: descarga el paquete (comprobando su huella) y te da el comando para instalarlo. */
async function installPackage(kind, rel) {
  const asset = up.packageAssetFor(rel.assets, kind);
  if (!asset) { vscode.env.openExternal(vscode.Uri.parse(rel.url)); return; }
  let file;
  try {
    file = await vscode.window.withProgress({location: vscode.ProgressLocation.Notification, title: 'Arkon: descargando ' + rel.version, cancellable: false}, async p => {
      let last = 0;
      return up.download(rel, asset, f => { const pct = Math.floor(f * 100); if (pct > last) { p.report({increment: pct - last, message: pct + ' %'}); last = pct; } });
    });
  } catch (e) { vscode.window.showErrorMessage('Arkon: ' + String(e.message || e).slice(0, 200)); return; }
  const cmd = up.packageCommand(kind, file, {dnf: fs.existsSync('/usr/bin/dnf'), zypper: fs.existsSync('/usr/bin/zypper')});
  const term = 'Abrir terminal con el comando', copy = 'Copiar comando';
  const pick = await vscode.window.showInformationMessage('Arkon ' + rel.version + ' se descargó y su huella es correcta. Como lo instalaste con un paquete del sistema, instalarlo pide tu contraseña: ' + cmd + ' — después cierra y abre el editor.', term, copy);
  if (pick === copy) { await vscode.env.clipboard.writeText(cmd); vscode.window.setStatusBarMessage('Arkon: comando copiado', 3000); }
  else if (pick === term) { const t = vscode.window.createTerminal({name: 'Actualizar Arkon'}); t.show(); t.sendText(cmd, false); } // se escribe, no se ejecuta: tú lo confirmas
}

/** Programa la sustitución cuando se cierre el editor y lo vuelve a abrir. */
function scheduleInstall(plan, file) {
  const pid = String(process.env.VSCODE_PID || process.ppid);
  const tmp = path.dirname(file);
  if (plan.platform === 'win32') {
    const script = path.join(tmp, 'instalar.cmd');
    // El script solo lleva ASCII: la ruta del instalador, que incluye tu nombre de usuario y puede tener acentos,
    // va en una variable. Los programas llevan su ruta completa porque Git también instala un «find».
    fs.writeFileSync(script, ['@echo off', 'set "SYS=%SystemRoot%\\System32"', ':esperar',
      '"%SYS%\\tasklist.exe" /NH /FI "PID eq ' + pid + '" | "%SYS%\\find.exe" "' + pid + '" >nul', 'if errorlevel 1 goto instalar',
      '"%SYS%\\ping.exe" -n 2 127.0.0.1 >nul', 'goto esperar', ':instalar', '"%ARKON_INSTALADOR%" /SILENT /MERGETASKS=runcode', ''].join('\r\n'));
    spawn('cmd.exe', ['/d', '/c', script], {detached: true, stdio: 'ignore', windowsHide: true, env: {...process.env, ARKON_INSTALADOR: file}}).unref();
    return;
  }
  const q = s => "'" + String(s).replace(/'/g, "'\\''") + "'";
  let body = '#!/bin/sh\nwhile kill -0 ' + pid + ' 2>/dev/null; do sleep 0.5; done\nset -e\n';
  if (plan.platform === 'linux') {
    body += 'NEW=' + q(plan.dest + '.nuevo') + '; DEST=' + q(plan.dest) + '\nrm -rf "$NEW"; mkdir -p "$NEW"; tar -xzf ' + q(file) + ' -C "$NEW"\nrm -rf "$DEST.viejo"; mv "$DEST" "$DEST.viejo"; mv "$NEW" "$DEST"; rm -rf "$DEST.viejo"\n' +
      'rm -rf ' + q(tmp) + '\nnohup ' + q(plan.launch) + ' >/dev/null 2>&1 &\n';
  } else {
    body += 'X=' + q(path.join(tmp, 'app')) + '; B=' + q(plan.bundle) + '\nmkdir -p "$X"; ditto -x -k ' + q(file) + ' "$X"\nAPP=$(ls -d "$X"/*.app | head -1)\nrm -rf "$B.viejo"; mv "$B" "$B.viejo"; mv "$APP" "$B"; rm -rf "$B.viejo"\n' +
      'xattr -dr com.apple.quarantine "$B" 2>/dev/null || true\nrm -rf ' + q(tmp) + '\nopen "$B"\n';
  }
  const script = path.join(tmp, 'instalar.sh');
  fs.writeFileSync(script, body, {mode: 0o700});
  spawn('/bin/sh', [script], {detached: true, stdio: 'ignore'}).unref();
}

async function check(context, {manual = false} = {}) {
  const t = target();
  if (t.kind === 'editor' && !t.current) {
    if (manual) vscode.window.showInformationMessage('Arkon: esta es una compilación de desarrollo. En Linux actualízala con scripts/actualizar.sh.');
    return;
  }
  let rel;
  try { rel = await up.latest(t.repo); }
  catch (e) { if (manual) vscode.window.showWarningMessage('Arkon: no se pudo consultar GitHub (' + String(e.message || e).slice(0, 120) + ').'); return; }
  context.globalState.update('arkon.updateCheckedAt', Date.now());
  if (!rel.version || up.compare(rel.version, t.current) <= 0) {
    if (manual) vscode.window.showInformationMessage('Arkon: ya tienes la versión más reciente (' + t.current + ').');
    return;
  }
  if (!manual && context.globalState.get('arkon.updateSkip') === rel.version) return;
  const pick = await vscode.window.showInformationMessage('Arkon ' + rel.version + ' está disponible (tienes ' + t.current + ').', 'Actualizar', 'Novedades', 'Omitir esta versión');
  if (pick === 'Novedades') { vscode.env.openExternal(vscode.Uri.parse(rel.url)); return; }
  if (pick === 'Omitir esta versión') { context.globalState.update('arkon.updateSkip', rel.version); return; }
  if (pick !== 'Actualizar') return;
  await install(t, rel);
}

async function install(t, rel) {
  const asset = t.kind === 'extension' ? rel.assets.find(a => /^arkon-.*\.vsix$/.test(a.name)) : up.editorAssetFor(rel.assets);
  const plan = t.kind === 'editor' ? editorInstallPlan() : {platform: 'vsix'};
  if (t.kind === 'editor' && !plan) { const kind = linuxPackageKind(); if (kind) return installPackage(kind, rel); }
  if (!asset || !plan) { vscode.env.openExternal(vscode.Uri.parse(rel.url)); return; }
  let file;
  try {
    file = await vscode.window.withProgress({location: vscode.ProgressLocation.Notification, title: 'Arkon: descargando ' + rel.version, cancellable: false}, async p => {
      let last = 0;
      return up.download(rel, asset, f => { const pct = Math.floor(f * 100); if (pct > last) { p.report({increment: pct - last, message: pct + ' %'}); last = pct; } });
    });
  } catch (e) { vscode.window.showErrorMessage('Arkon: ' + String(e.message || e).slice(0, 200)); return; }
  if (t.kind === 'extension') {
    await vscode.commands.executeCommand('workbench.extensions.installExtension', vscode.Uri.file(file));
    const r = await vscode.window.showInformationMessage('Arkon ' + rel.version + ' instalado. Recarga la ventana para usarlo.', 'Recargar');
    if (r) vscode.commands.executeCommand('workbench.action.reloadWindow');
    return;
  }
  const go = await vscode.window.showInformationMessage('Arkon ' + rel.version + ' está listo. El editor se cerrará, se actualizará y se volverá a abrir. Tus proyectos y ajustes se conservan.', {modal: true}, 'Reiniciar y actualizar');
  if (go !== 'Reiniciar y actualizar') return;
  try { scheduleInstall(plan, file); } catch (e) { vscode.window.showErrorMessage('Arkon: no se pudo preparar la instalación: ' + e.message); return; }
  vscode.commands.executeCommand('workbench.action.quit');
}

function activateUpdater(context) {
  context.subscriptions.push(vscode.commands.registerCommand('arkon.checkUpdates', () => check(context, {manual: true})));
  context.subscriptions.push(vscode.commands.registerCommand('arkon.donate', () => vscode.env.openExternal(vscode.Uri.parse(DONATE_URL))));
  if (cfg().get('autoUpdate', 'notify') === 'off') return;
  const lastAt = context.globalState.get('arkon.updateCheckedAt', 0);
  if (Date.now() - lastAt < 20 * 3600e3) return;
  const timer = setTimeout(() => check(context).catch(() => {}), 25000);
  context.subscriptions.push({dispose: () => clearTimeout(timer)});
}

module.exports = {scheduleInstall, activateUpdater, check, editorInfo, editorInstallPlan, linuxPackageKind, installPackage, DONATE_URL};
