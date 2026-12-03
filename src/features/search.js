'use strict';
const {vscode, fs, path, cfg, ctx} = require('../shared');
const {ProjectIndex, semanticRerank} = require('../../lib/search');
const llm = require('../../lib/llm');

// Índice del proyecto: /buscar y mejores fragmentos para planear (sin gastar tokens).
class SearchFeature {
  get projectIndex() {
    if (!this.project) return null;
    if (!this.indexObj || this.indexObj.root !== this.project) this.indexObj = new ProjectIndex(this.project, path.join(this.store, this.key + '.index.json'));
    return this.indexObj;
  }

  /** Fragmentos relevantes para la tarea: índice si está disponible, búsqueda simple si no. */
  indexSnippets(query, budget) {
    try {
      const ix = this.projectIndex;
      if (ix) { ix.update(); const r = ix.snippetsFor(query, budget); if (r.text) return r; }
    } catch {}
    return ctx.relevantSnippets(this.project, query, budget);
  }

  async embedModel() {
    const set = String(cfg().get('embeddingModel', '') || '').trim();
    if (set === 'off') return '';
    if (set) return set;
    try { const s = await llm.localStatus({ollamaUrl: cfg().get('ollamaUrl', '')}); const m = s.ollama.models.find(x => llm.isEmbedModel(x.name)); return m ? m.name : ''; } catch { return ''; }
  }

  /** /buscar consulta */
  async searchProject(query) {
    query = String(query || '').trim();
    if (!query) { this.notice('Escribe qué buscar: /buscar dónde se valida el login'); return; }
    const ix = this.projectIndex;
    if (!ix) { this.notice('Selecciona un proyecto primero.'); return; }
    this.progress = 'Buscando en el proyecto…'; this.push();
    let results = [], semantic = false;
    try {
      ix.update();
      results = ix.search(query, 24);
      const model = results.length > 1 ? await this.embedModel() : '';
      if (model) {
        try {
          results = await semanticRerank(results, query, {embed: inputs => llm.embed(model, inputs, {cfg: {ollamaUrl: cfg().get('ollamaUrl', '')}}), readText: r => ix.snippet(r, 40)});
          semantic = true;
        } catch {}
      }
    } catch (e) { this.progress = ''; this.notice('No se pudo buscar: ' + String(e.message || e).slice(0, 200)); return; }
    this.progress = '';
    const top = results.slice(0, 10).map(r => ({file: r.file, start: r.start, end: r.end, symbol: r.symbol || '', preview: ix.snippet({...r, end: Math.min(r.end, r.start + 7)}, 8)}));
    this.add('busqueda', '', {query, results: top, semantic, stats: ix.stats()});
  }

  async openAt(rel, line) {
    const full = this.projectPath(rel);
    if (!full) return;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(full));
    const ln = Math.max(0, Math.min(doc.lineCount - 1, (Number(line) || 1) - 1));
    await vscode.window.showTextDocument(doc, {preview: true, selection: new vscode.Range(ln, 0, ln, 0)});
  }
}

module.exports = SearchFeature;
