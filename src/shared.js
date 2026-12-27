'use strict';
// Dependencias y utilidades compartidas por todos los módulos de Arkon.
const vscodeRaw = require('vscode');
const i18n = require('../lib/i18n');
// Idioma: la API del editor que usan los módulos de Arkon traduce sus diálogos cuando la interfaz está en inglés.
const lang = () => i18n.resolveLang(vscodeRaw.workspace.getConfiguration('duoAI').get('language', 'auto'), vscodeRaw.env.language);
const translate = i18n.makeTranslator(i18n.dict());
const t = s => lang() === 'en' ? translate(s) : s;
const win = Object.create(vscodeRaw.window);
i18n.patchWindow(win, t, vscodeRaw.window);
// En Windows la terminal del editor es PowerShell: la versión 5 no entiende «a && b» y suele bloquear los scripts
// .ps1 de npm (claude, codex…). Las terminales que abre Arkon usan cmd.exe, donde esos comandos sí funcionan.
if (process.platform === 'win32') {
  win.createTerminal = o => vscodeRaw.window.createTerminal({shellPath: process.env.ComSpec || 'cmd.exe', ...(typeof o === 'string' ? {name: o} : o)});
}
const vscode = Object.create(vscodeRaw, {window: {value: win, enumerable: true}});
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const util = require('../lib/util');
const ctx = require('../lib/context');
const {Checkpoints} = require('../lib/checkpoint');

const VERSION = require('../package.json').version;
const BASE_SCHEME = 'arkon-base';
const COMMAND_HELP_EN = 'Quick commands:\n/fix [details] — fix the errors in the Problems panel\n/test — run the tests or the build now\n/explica [topic] — explain something about the project in the chat\n/commit — commit and push to GitHub (also /github subir)\n/run — start the project\n/skill [address] — install a skill from GitHub (without an address, opens the skills)\n/conector — add an MCP connector for Claude Code and Codex\n/mapa — visual map of the project: which file uses which and what changed\n/seguridad — security review of code, history and dependencies (/seguridad ia adds the AI audit · /seguridad ataques writes attack tests · /seguridad informe exports it)\n/diseño — design direction for the project so it does not look AI-made\n/github — your GitHub projects: open online, clone or switch\n/publicar [vercel|netlify|pages|railway] — publish the project online with your account\n/pruebas [what] — write automated tests and get them passing\n/linea — timeline: take the project back to before any task\n/nuevo-proyecto — create a project from a template\n/ver ventana — open your desktop app and capture its window\n/buscar <what> — search the code by meaning (functions, classes and snippets)\n/paralelo <task> — Codex does it in a separate copy while you keep working\n/pr [number] — code review of the current branch or a pull request\n/ver [url] — screenshots (desktop, tablet and mobile) and browser errors; for terminal programs, their output\n/deshacer — undo the latest changes\n/nuevo — new conversation\n/ask [question] — ask without changing files';
const COMMAND_HELP = 'Comandos rápidos:\n/fix [detalle] — arregla los errores del panel de Problemas\n/test — ejecuta las pruebas o la compilación ahora\n/explica [tema] — explica algo del proyecto en el chat\n/commit — commit y subir a GitHub (también /github subir)\n/run — arranca el proyecto\n/skill [dirección] — instala una skill desde GitHub (sin dirección abre las skills)\n/conector — agrega un conector MCP para Claude Code y Codex\n/mapa — mapa visual del proyecto: qué archivo usa a cuál y qué cambió\n/seguridad — revisión de seguridad del código, el historial y las dependencias (/seguridad ia agrega la auditoría con IA · /seguridad ataques escribe pruebas de ataque · /seguridad informe lo exporta)\n/diseño — dirección de diseño del proyecto para que no se note hecho con IA\n/github — tus proyectos de GitHub: abrir en línea, clonar o cambiar\n/publicar [vercel|netlify|pages|railway] — publica el proyecto en internet con tu cuenta\n/pruebas [qué] — escribe pruebas automáticas y las deja pasando\n/linea — línea de tiempo: vuelve el proyecto a como estaba antes de cualquier tarea\n/nuevo-proyecto — crea un proyecto desde una plantilla\n/ver ventana — abre tu app de escritorio y captura su ventana\n/buscar <qué> — busca en el código por significado (funciones, clases y fragmentos)\n/paralelo <tarea> — Codex la hace en una copia aparte mientras sigues trabajando\n/pr [número] — revisión de código de la rama actual o de un pull request\n/ver [url] — capturas (escritorio, tableta y móvil) y errores del navegador; en programas de terminal, su salida\n/deshacer — deshace los últimos cambios\n/nuevo — nueva conversación\n/ask [pregunta] — pregunta sin modificar archivos';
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
  vscode, vscodeRaw, lang, t, i18n, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, COMMAND_HELP_EN, cfg, deco,
  ...util,
  skillsLib: require('../lib/skills'), gitLib: require('../lib/git'), router: require('../lib/router'),
  redact: require('../lib/secrets').redact, mentionsLib: require('../lib/mentions'), serversLib: require('../lib/servers'),
  verifyLib: require('../lib/verify'), errorsLib: require('../lib/errors'), setupLib: require('../lib/setup'),
  commitMsg: require('../lib/commitmsg'), agentsLib: require('../lib/agents'), docsLib: require('../lib/docs'),
  voiceLib: require('../lib/voice'),
  // true cuando la extensión corre dentro del editor Arkon (no en VS Code, Cursor, etc.)
  isArkonEditor: () => /^Arkon\b/.test(String(vscode.env.appName || ''))
};
