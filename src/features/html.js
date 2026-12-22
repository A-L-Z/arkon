'use strict';
const {vscode, fs, os, path, crypto, ctx, Checkpoints, VERSION, BASE_SCHEME, COMMAND_HELP, cfg, deco,
  stripAnsi, buildEnv, killTree, runProcess, isUnknownOption, compactNumber, slug,
  skillsLib, gitLib, router, redact, mentionsLib, serversLib, verifyLib, errorsLib, setupLib, commitMsg, agentsLib, docsLib, voiceLib, isArkonEditor} = require('../shared');

// HTML del panel (webview) con CSP estricta.
class HtmlFeature {
  html(webview, media) {
    const nonce = crypto.randomBytes(16).toString('base64');
    const css = webview.asWebviewUri(vscode.Uri.joinPath(media, 'main.css'));
    const js = webview.asWebviewUri(vscode.Uri.joinPath(media, 'main.js'));
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<link rel="stylesheet" href="${css}"></head>
<body><div class="app">
<div class="topbar">
  <button class="iconbtn homebtn" id="homebtn" title="Inicio: todos tus proyectos"><span class="ico" data-icon="home"></span></button>
  <button class="project" id="project" title="Cambiar proyecto"><span class="ico" data-icon="folder"></span><span class="project-name" id="projectname">Sin proyecto</span><span class="ico chev" data-icon="chevron"></span></button>
  <span class="branch" id="branch"></span>
  <button class="convchip hidden" id="convchip" title="Conversaciones de este proyecto"><span class="ico" data-icon="chat"></span><span id="convname"></span><span class="ico chev" data-icon="chevron"></span></button>
  <button class="iconbtn findbtn" id="findbtn" title="Buscar en la conversación (Ctrl+F)"><span class="ico" data-icon="search"></span></button>
  <nav class="seg" aria-label="Vista"><button data-view="chat" class="active">Chat</button><button data-view="skills">Ajustes</button></nav>
</div>
<div class="syncbar hidden" id="syncbar"></div>
<div class="findbar hidden" id="findbar" role="search"><input id="findq" type="search" placeholder="Buscar en la conversación" aria-label="Buscar en la conversación"><span class="findn" id="findn"></span><button class="tool" id="findprev" title="Anterior (Enter)">↑</button><button class="tool" id="findnext" title="Siguiente (Shift+Enter)">↓</button><button class="tool" id="findclose" title="Cerrar (Esc)">×</button></div>
<main class="thread" id="thread" aria-live="polite"></main>
<main class="panel hidden" id="panel"></main>
<div class="activity hidden" id="activity"><span class="spinner"></span><span class="activity-label" id="activitylabel"></span><span class="activity-time" id="activitytime"></span><div class="activity-detail" id="activitydetail"></div><ol class="activity-steps" id="activitysteps"></ol><button class="steer hidden" id="steer" title="Codex se detiene en el paso actual y sigue con lo que escribiste, sin perder lo que ya hizo">Corregir ahora</button></div>
<div class="servers hidden" id="servers"></div>
<div class="queue hidden" id="queue"></div>
<div class="composer" id="composer"><div class="mentions hidden" id="mentions" role="listbox"></div><div class="composebox" id="composebox"><div class="thumbs hidden" id="thumbs"></div><textarea id="input" rows="1" aria-label="Mensaje" placeholder="Describe lo que quieres construir… (@ para mencionar)"></textarea>
<div class="composefoot">
  <div class="pickers">
    <label class="picker" title="Cómo se ejecuta la tarea"><select id="flow"><option value="team">Equipo</option><option value="smart">Ahorro</option><option value="auto">Automático</option><option value="approve">Con aprobación</option><option value="direct">Solo Codex</option><option value="long">Trabajo largo</option><option value="spec">Especificación</option></select><span class="ico" data-icon="chevron"></span></label>
    <label class="picker" title="Permisos de Codex"><select id="access"><option value="full">Acceso total</option><option value="network">Proyecto + internet</option><option value="workspace">Solo proyecto</option></select><span class="ico" data-icon="chevron"></span></label>
  </div>
  <div class="composeright"><button class="privchip hidden" id="privchip" title="Modo privado: todo se hace en tu computadora. Pulsa para ver los ajustes.">Privado</button><button class="tool attach" id="pickfiles" title="Mencionar archivos o carpetas del proyecto" aria-label="Mencionar archivos"><span class="ico" data-icon="at"></span></button><button class="tool attach" id="mic" title="Dictar por voz" aria-label="Dictar por voz"><span class="ico" data-icon="mic"></span></button><button class="tool attach" id="attach" title="Adjuntar imágenes o documentos (también puedes pegarlos o arrastrarlos)" aria-label="Adjuntar archivos"><span class="ico" data-icon="clip"></span></button><input type="file" id="file" multiple hidden>
  <button class="send" id="send" aria-label="Enviar" title="Enviar (Enter)"><span class="ico" data-icon="arrowUp"></span></button></div>
</div></div></div>
</div><script nonce="${nonce}" src="${webview.asWebviewUri(vscode.Uri.joinPath(media, 'diagram.js'))}"></script><script nonce="${nonce}" src="${js}"></script></body></html>`;
  }
}

module.exports = HtmlFeature;
