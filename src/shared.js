'use strict';
// Dependencias y utilidades compartidas por todos los módulos de Arkon.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const util = require('../lib/util');
const ctx = require('../lib/context');
const {Checkpoints} = require('../lib/checkpoint');

const VERSION = require('../package.json').version;
const BASE_SCHEME = 'arkon-base';
const COMMAND_HELP = 'Comandos rápidos:\n/fix [detalle] — arregla los errores del panel de Problemas\n/test — ejecuta las pruebas o la compilación ahora\n/explica [tema] — explica algo del proyecto en el chat\n/commit — commit y subir a GitHub\n/run — arranca el proyecto\n/skill [dirección] — instala una skill desde GitHub (sin dirección abre las skills)\n/conector — agrega un conector MCP para Claude Code y Codex\n/pr [número] — revisión de código de la rama actual o de un pull request\n/ver [url] — capturas de cómo se ve (escritorio y móvil) y errores del navegador\n/deshacer — deshace los últimos cambios\n/nuevo — nueva conversación\n/ask [pregunta] — pregunta sin modificar archivos';
const cfg = () => vscode.workspace.getConfiguration('duoAI');

// Decoraciones en el editor (se crean una sola vez)
const deco = {
  added: vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('diffEditor.insertedLineBackground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.addedForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Left
  }),
  removed: vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    borderStyle: 'solid', borderWidth: '1px 0 0 0',
    borderColor: new vscode.ThemeColor('editorOverviewRuler.deletedForeground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.deletedForeground'),
    overviewRulerLane: vscode.OverviewRulerLane.Left
  })
};

module.exports = {
  vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  ...util,
  skillsLib: require('../lib/skills'), gitLib: require('../lib/git'), router: require('../lib/router'),
  redact: require('../lib/secrets').redact, mentionsLib: require('../lib/mentions'), serversLib: require('../lib/servers'),
  verifyLib: require('../lib/verify'), errorsLib: require('../lib/errors'), setupLib: require('../lib/setup'),
  commitMsg: require('../lib/commitmsg'), agentsLib: require('../lib/agents'), docsLib: require('../lib/docs'),
  voiceLib: require('../lib/voice'),
  // true cuando la extensión corre dentro del editor Arkon (no en VS Code, Cursor, etc.)
  isArkonEditor: () => /^Arkon\b/.test(String(vscode.env.appName || ''))
};
