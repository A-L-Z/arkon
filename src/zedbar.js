'use strict';
// Barra inferior al estilo de Zed (solo dentro del editor Arkon, que no tiene barra de actividad):
// a la izquierda los paneles del proyecto y a la derecha la terminal, el chat de Arkon y los ajustes.
const vscode = require('vscode');
const {t} = require('./shared');

const ITEMS = [
  {id: 'home', icon: 'home', tip: 'Inicio: todos tus proyectos', cmd: 'arkon.home', side: 'left'},
  {id: 'files', icon: 'files', tip: 'Archivos del proyecto (Ctrl+Shift+E)', cmd: 'workbench.view.explorer', side: 'left'},
  {id: 'search', icon: 'search', tip: 'Buscar en el proyecto (Ctrl+Shift+F)', cmd: 'workbench.view.search', side: 'left'},
  {id: 'git', icon: 'source-control', tip: 'Git (Ctrl+Shift+G)', cmd: 'workbench.view.scm', side: 'left'},
  {id: 'debug', icon: 'debug-alt', tip: 'Ejecutar y depurar', cmd: 'workbench.view.debug', side: 'left'},
  {id: 'extensions', icon: 'extensions', tip: 'Extensiones (Ctrl+Shift+X)', cmd: 'workbench.view.extensions', side: 'left'},
  {id: 'terminal', icon: 'terminal', tip: 'Terminal (Ctrl+`)', cmd: 'workbench.action.terminal.toggleTerminal', side: 'right'},
  {id: 'arkon', icon: 'comment-discussion', tip: 'Chat de Arkon', cmd: 'workbench.action.toggleAuxiliaryBar', side: 'right'},
  {id: 'settings', icon: 'settings-gear', tip: 'Ajustes', cmd: 'workbench.action.openSettings', side: 'right'}
];

/** Crea los botones; devuelve los elementos para poder probarlos y liberarlos. */
function createZedBar(context) {
  const left = ITEMS.filter(i => i.side === 'left');
  const right = ITEMS.filter(i => i.side === 'right');
  const made = [];
  // Prioridad alta = más a la izquierda en el lado izquierdo; en el derecho, más alta = más a la izquierda.
  left.forEach((it, i) => made.push(make(it, vscode.StatusBarAlignment.Left, 10000 - i)));
  right.forEach((it, i) => made.push(make(it, vscode.StatusBarAlignment.Right, -10000 - i)));
  made.forEach(m => context.subscriptions.push(m.item));
  return made;
}

function make(it, alignment, priority) {
  const item = vscode.window.createStatusBarItem('arkon.bar.' + it.id, alignment, priority);
  item.name = 'Arkon: ' + t(it.tip).replace(/ \(.*\)$/, '');
  item.text = '$(' + it.icon + ')';
  item.tooltip = t(it.tip);
  item.command = it.cmd;
  item.accessibilityInformation = {label: t(it.tip), role: 'button'};
  item.show();
  return {id: it.id, item};
}

module.exports = {createZedBar, ITEMS};
