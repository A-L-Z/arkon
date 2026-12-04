'use strict';
const {vscode, fs, path, cfg, lang, t} = require('../shared');
const {ProjectGraph} = require('../../lib/graph');

// Mapa del proyecto: lo consultan las IAs (resumen y vecindario de la tarea) y tú lo ves como un mapa visual.
class MapFeature {
  get projectGraph() {
    if (!this.project) return null;
    if (!this.graphObj || this.graphObj.root !== this.project) this.graphObj = new ProjectGraph(this.project, path.join(this.store, this.key + '.graph.json'));
    return this.graphObj;
  }

  /** Texto del mapa para las IAs: estructura general + la parte que toca la tarea. */
  mapForPrompt(seedFiles, maxChars = 2600) {
    if (cfg().get('projectMap', true) === false) return '';
    try {
      const g = this.projectGraph;
      if (!g) return '';
      g.update();
      const ov = g.overview(Math.floor(maxChars * 0.45));
      const nb = seedFiles && seedFiles.length ? g.neighborhood(seedFiles, maxChars - ov.length) : '';
      return [ov, nb ? 'CONEXIONES DE LOS ARCHIVOS DE ESTA TAREA:\n' + nb : ''].filter(Boolean).join('\n');
    } catch { return ''; }
  }

  /** Después de cada cambio aceptado o aplicado, el mapa recuerda qué tocó cada tarea. */
  mapRecord(task, files, base) {
    try { const g = this.projectGraph; if (g) { g.update(); g.recordChange(task, (files || []).map(f => f.path || f), base); } } catch {}
    if (this.mapPanel) this.mapRefresh();
  }

  async openMap() {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    if (this.mapPanel) { this.mapPanel.reveal(); this.mapRefresh(); return; }
    const panel = vscode.window.createWebviewPanel('arkon.map', t('Mapa del proyecto') + ' · ' + path.basename(this.project), vscode.ViewColumn.Active,
      {enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'media')]});
    this.mapPanel = panel;
    const w = panel.webview;
    const nonce = require('crypto').randomBytes(16).toString('hex');
    const js = w.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'map.js'));
    const css = w.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'map.css'));
    w.html = `<!DOCTYPE html><html lang="${lang()}"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${w.cspSource}; script-src 'nonce-${nonce}';"><meta name="viewport" content="width=device-width, initial-scale=1.0"><link rel="stylesheet" href="${css}"></head>
<body><div id="bar"><input id="q" type="search" placeholder="${t('Buscar archivo o función…')}"><label class="chk"><input type="checkbox" id="recent"> ${t('Solo lo que cambió')}</label><span id="stats"></span><button id="fit">${t('Ajustar')}</button></div>
<div id="main"><canvas id="cv"></canvas><aside id="side"><div id="info" class="muted">${t('Toca un archivo para ver qué define, qué usa y quién lo usa. Doble clic lo abre.')}</div><h3>${t('Historial')}</h3><div id="hist"></div></aside></div>
<script nonce="${nonce}">window.ARKON_T = ${JSON.stringify(lang() === 'en' ? {usa: 'uses', loUsan: 'used by', define: 'defines', llama: 'calls', paquetes: 'packages', lineas: 'lines', abrir: 'Open', archivos: 'files', conexiones: 'connections', cambio: 'changed', nadie: 'nobody', impacto: 'If you change it, it may affect'} : {usa: 'usa', loUsan: 'lo usan', define: 'define', llama: 'llama a', paquetes: 'paquetes', lineas: 'líneas', abrir: 'Abrir', archivos: 'archivos', conexiones: 'conexiones', cambio: 'cambió', nadie: 'nadie', impacto: 'Si lo cambias puede afectar a'})};</script>
<script nonce="${nonce}" src="${js}"></script></body></html>`;
    w.onDidReceiveMessage(async m => {
      if (m.type === 'ready') this.mapRefresh();
      else if (m.type === 'open' && typeof m.file === 'string') await this.openAt(m.file, m.line || 1);
    });
    panel.onDidDispose(() => { this.mapPanel = null; });
  }

  mapRefresh() {
    if (!this.mapPanel || !this.project) return;
    const g = this.projectGraph;
    try { g.update(); this.mapPanel.webview.postMessage({type: 'graph', graph: g.view()}); } catch {}
  }
}

module.exports = MapFeature;
