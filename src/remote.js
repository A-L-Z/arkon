'use strict';
// Trabajar en otra máquina: un servidor por SSH o WSL en Windows, con extensiones libres de Open VSX.
// Arkon se instala también del lado remoto y su motor corre allá (las tareas siguen aunque cierres).
const {vscode, t} = require('./shared');

const SSH = ['jeanp413.open-remote-ssh', 'ms-vscode-remote.remote-ssh'];
const WSL = ['jeanp413.open-remote-wsl', 'ms-vscode-remote.remote-wsl'];
const has = ids => ids.find(id => vscode.extensions && vscode.extensions.getExtension && vscode.extensions.getExtension(id));

async function ensure(ids, label) {
  if (has(ids)) return true;
  const go = t('Instalar');
  const pick = await vscode.window.showInformationMessage(t('Para trabajar en ' + label + ' se usa la extensión libre «' + ids[0] + '» (de Open VSX). ¿La instalo?'), go);
  if (pick !== go) return false;
  try {
    await vscode.commands.executeCommand('workbench.extensions.installExtension', ids[0]);
    vscode.window.showInformationMessage(t('Listo. Ahora elige el servidor (puede pedirte recargar la ventana).'));
    return true;
  } catch (e) { vscode.window.showErrorMessage('Arkon: no se pudo instalar ' + ids[0] + ': ' + String(e.message || e).slice(0, 160)); return false; }
}

async function openRemote() {
  const items = [{label: t('Servidor por SSH'), detail: t('Tu VPS o una computadora de tu red. Arkon y sus IAs trabajan allá.'), id: 'ssh'}];
  if (process.platform === 'win32') items.push({label: 'WSL', detail: t('Linux dentro de Windows.'), id: 'wsl'});
  const pick = items.length === 1 ? items[0] : await vscode.window.showQuickPick(items, {placeHolder: t('¿Dónde quieres trabajar?')});
  if (!pick) return;
  const ok = await ensure(pick.id === 'ssh' ? SSH : WSL, pick.id === 'ssh' ? t('un servidor por SSH') : 'WSL');
  if (!ok) return;
  // El menú remoto del editor: "Conectar a un host…", "Nueva ventana WSL"…
  try { await vscode.commands.executeCommand('workbench.action.remote.showMenu'); }
  catch { vscode.window.showInformationMessage(t('Usa el botón verde de la esquina inferior izquierda para conectarte.')); }
}

module.exports = {openRemote, SSH, WSL};
