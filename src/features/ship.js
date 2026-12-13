'use strict';
const {vscode, fs, os, path, crypto, cfg, t, runProcess, stripAnsi, buildEnv, gitLib, redact} = require('../shared');
const deploy = require('../../lib/deploy');
const templates = require('../../lib/templates');

// Publicar en internet, crear proyectos desde plantillas, /pruebas, línea de tiempo y modo aprender.
class ShipFeature {
  // ---------- /publicar ----------
  async publish(arg) {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    const info = deploy.analyze(this.project);
    let provider = ['vercel', 'netlify', 'pages', 'railway'].includes(String(arg || '').toLowerCase()) ? String(arg).toLowerCase() : '';
    if (!provider) {
      const pick = await vscode.window.showQuickPick(Object.entries(deploy.PROVIDERS).map(([id, p]) => ({label: p.label + (id === info.recommended ? ' ' + t('(recomendado)') : ''), detail: p.detail, id})),
        {placeHolder: t('¿Dónde publicar? Se usa tu propia cuenta del servicio.')});
      if (!pick) return;
      provider = pick.id;
    }
    const P = deploy.PROVIDERS[provider];
    const ok = await vscode.window.showWarningMessage('Se publicará «' + path.basename(this.project) + '» en ' + P.label + ' y quedará visible en internet para cualquiera con el enlace.', {modal: true}, 'Publicar');
    if (ok !== 'Publicar') return;
    if (!(await this.shieldBeforePublish())) return;
    this.state = 'running'; this.startedAt = Date.now(); this.currentTask = 'Publicar en ' + P.label;
    const card = this.add('publicado', '', {provider, label: P.label, status: 'running', step: 'Revisando archivos…'});
    const set = (o) => { Object.assign(card, o); this.save(); };
    try {
      // 1. Compilar si hace falta (en tu computadora)
      let dir = '.';
      if (P.built) {
        if (info.build) {
          set({step: 'Compilando (' + info.build + ')…'});
          const b = await runProcess(process.platform === 'win32' ? 'cmd' : 'sh', process.platform === 'win32' ? ['/d', '/s', '/c', info.build] : ['-c', info.build], {cwd: this.project, timeout: 600000, env: buildEnv({CI: '1'})});
          if (b.code !== 0) throw Object.assign(new Error('La compilación falló.'), {output: stripAnsi(b.stderr || b.stdout).slice(-2000)});
        }
        dir = info.outDir || '.';
        if (!fs.existsSync(path.join(this.project, dir))) throw new Error('No encontré la carpeta «' + dir + '» para publicar.');
      }
      // 2. Nada de archivos con claves
      const secrets = deploy.secretFilesIn(path.join(this.project, dir));
      if (secrets.length) {
        if (P.built || !P.ignore) throw new Error('No se publicó: la carpeta incluye archivos con claves (' + secrets.slice(0, 5).join(', ') + '). Quítalos de ahí primero.');
        if (deploy.protectSecrets(this.project, provider)) this.add('system', 'Agregué ' + P.ignore + ' para que ' + secrets.slice(0, 4).join(', ') + ' nunca se suban.', {kind: 'route'});
      }
      // 3. Publicar con la herramienta del servicio
      set({step: 'Subiendo a ' + P.label + '…'});
      const [cmd, args] = P.cmd(dir);
      const r = await runProcess(cmd, args, {cwd: this.project, timeout: 900000, input: '', env: buildEnv({CI: '1', FORCE_COLOR: '0'})});
      const out = stripAnsi(r.stdout + '\n' + r.stderr);
      if (r.code !== 0) {
        if (deploy.isAuthError(out)) { set({status: 'login', step: '', login: P.login}); return; }
        throw Object.assign(new Error(P.label + ' no pudo publicar.'), {output: out.slice(-2000)});
      }
      let url = deploy.findUrl(provider, out);
      if (provider === 'pages') {
        const g = await runProcess('git', ['remote', 'get-url', 'origin'], {cwd: this.project, timeout: 10000});
        url = deploy.pagesUrl(g.stdout);
      }
      set({status: 'done', step: '', url, output: redact(out.slice(-1500)).text});
      this.logUsage(P.label, {});
    } catch (e) {
      set({status: 'error', step: '', error: String(e.message || e).slice(0, 400), output: e.output ? redact(e.output).text : ''});
    } finally {
      this.state = 'idle'; this.progress = ''; this.push();
    }
  }

  publishLogin(msgId) {
    const m = this.msg(msgId);
    if (!m || !m.login) return;
    const term = vscode.window.createTerminal({name: 'Arkon · ' + m.label, cwd: this.project || undefined, env: buildEnv()});
    term.show(); term.sendText(m.login);
  }

  // ---------- nuevo proyecto desde plantilla ----------
  async newProject() {
    const pick = await vscode.window.showQuickPick(templates.LIST.map(x => ({label: x.label, detail: x.detail, id: x.id})), {placeHolder: t('Plantilla para el nuevo proyecto')});
    if (!pick) return;
    const parent = await vscode.window.showOpenDialog({canSelectFolders: true, canSelectFiles: false, openLabel: t('Crear aquí'), defaultUri: vscode.Uri.file(this.project ? path.dirname(this.project) : os.homedir())});
    if (!parent || !parent.length) return;
    const name = await vscode.window.showInputBox({prompt: t('Nombre del proyecto'), placeHolder: 'mi-proyecto', validateInput: v => /^[\w.-]{1,60}$/.test(v) && !fs.existsSync(path.join(parent[0].fsPath, v)) ? null : t('Usa letras, números, - o _ (y que la carpeta no exista)')});
    if (!name) return;
    const dir = path.join(parent[0].fsPath, name);
    try {
      templates.create(pick.id, dir, name);
      await runProcess('git', ['init', '-q', '-b', 'main'], {cwd: dir, timeout: 20000});
      await runProcess('git', ['add', '-A'], {cwd: dir, timeout: 20000});
      await runProcess('git', ['-c', 'user.name=Arkon', '-c', 'user.email=arkon@localhost', 'commit', '-q', '-m', 'Proyecto creado con Arkon'], {cwd: dir, timeout: 20000});
    } catch (e) { this.notice('No se pudo crear el proyecto: ' + String(e.message || e).slice(0, 200)); return; }
    const tpl = templates.LIST.find(x => x.id === pick.id);
    if (await this.ghToken()) {
      const up = await vscode.window.showInformationMessage(t('¿Crear también el repositorio en GitHub y subir el proyecto?'), 'Subir a GitHub', 'Solo en mi computadora');
      if (up === 'Subir a GitHub') await this.githubPublishLocal(dir, name);
    }
    const go = await vscode.window.showInformationMessage('Proyecto «' + name + '» creado.' + (tpl.run ? ' ¿Instalar dependencias y arrancarlo?' : ''), ...(tpl.run ? ['Instalar y arrancar', 'Solo abrir'] : ['Abrir']));
    if (!go) return;
    if (tpl.run && go === 'Instalar y arrancar') this.context.globalState.update('arkon.runOnOpen', {dir, cmd: process.platform === 'win32' && tpl.runWin ? tpl.runWin : tpl.run});
    await this.openInEditor(dir, 'here');
  }

  /** Si el proyecto recién creado pidió arrancar, se hace al abrirlo. */
  runPendingStart() {
    const r = this.context.globalState.get('arkon.runOnOpen');
    if (!r || !this.project || path.resolve(r.dir) !== path.resolve(this.project)) return;
    this.context.globalState.update('arkon.runOnOpen', undefined);
    const term = vscode.window.createTerminal({name: 'Arkon · ' + path.basename(r.dir), cwd: r.dir, env: buildEnv()});
    term.show(); term.sendText(r.cmd);
  }

  // ---------- /pruebas ----------
  async writeTests(arg) {
    const target = String(arg || '').trim();
    const recent = [...this.messages].reverse().find(m => m.role === 'changes' && m.files && m.files.length);
    const what = target || (recent ? 'los archivos que cambiaron en la última tarea (' + recent.files.slice(0, 8).map(f => f.path).join(', ') + ')' : 'la lógica principal del proyecto');
    await this.task('Escribe pruebas automáticas para ' + what + '. Usa el framework de pruebas que ya tenga el proyecto; si no hay, el estándar del lenguaje (Vitest o el test runner de Node para JavaScript, pytest para Python) y agrega el script "test". ' +
      'Cubre los casos normales, los límites y los errores. Ejecútalas y déjalas pasando. No cambies el comportamiento del código, salvo que una prueba revele un error real: en ese caso corrígelo y explícalo al final.');
  }

  // ---------- línea de tiempo ----------
  async timeline() {
    if (!this.project) { this.notice('Selecciona un proyecto primero.'); return; }
    const g = this.projectGraph;
    const hist = g ? g.load().history.filter(h => h.base).slice().reverse() : [];
    if (!hist.length) { this.notice('Todavía no hay cambios en la línea de tiempo de este proyecto.'); return; }
    const pick = await vscode.window.showQuickPick(hist.map(h => ({label: h.task || t('(sin descripción)'), description: new Date(h.at).toLocaleString(), detail: h.files.slice(0, 6).join(', ') + (h.files.length > 6 ? ' …' : ''), h})),
      {placeHolder: t('Elige un punto: el proyecto volverá a como estaba ANTES de esa tarea'), matchOnDetail: true});
    if (!pick) return;
    if (this.state !== 'idle') { this.notice('Espera a que termine la tarea en curso.'); return; }
    const ok = await vscode.window.showWarningMessage('El proyecto volverá a como estaba antes de «' + pick.h.task.slice(0, 80) + '». También se deshacen los cambios posteriores, incluidos los tuyos. Podrás regresar con «Deshacer todo».', {modal: true}, 'Volver a ese punto');
    if (ok !== 'Volver a ese punto') return;
    const cp = this.checkpoints;
    try {
      const now = await cp.snapshot('antes de volver en la línea de tiempo');
      const files = await cp.changes(pick.h.base);
      if (!files.length) { this.notice('El proyecto ya está como en ese punto.'); return; }
      await cp.revertAll(pick.h.base, files);
      const after = await cp.changes(now);
      const add = after.reduce((a, f) => a + f.add, 0), del = after.reduce((a, f) => a + f.del, 0);
      this.add('changes', '', {base: now, files: after, status: 'pending', task: 'Volver a antes de: ' + pick.h.task, add, del});
      await this.refreshMarks(); this.refreshGit();
    } catch (e) { this.notice('No se pudo volver a ese punto: ' + String(e.message || e).slice(0, 200)); }
    this.push();
  }

  // ---------- modo aprender ----------
  /** Explica los cambios de una tarea como a alguien que está aprendiendo (sin modificar nada). */
  async explainChanges(msgId) {
    const m = this.msg(msgId);
    if (!m || m.role !== 'changes' || this.state !== 'idle') return;
    const parts = [];
    for (const f of (m.files || []).slice(0, 12)) {
      try {
        const before = await this.checkpoints.baseContent(m.base, f.path);
        const after = fs.existsSync(path.join(this.project, f.path)) ? fs.readFileSync(path.join(this.project, f.path), 'utf8') : '';
        parts.push('### ' + f.path + '\nANTES:\n' + before.slice(0, 2500) + '\nDESPUÉS:\n' + after.slice(0, 2500));
      } catch {}
    }
    this.add('user', t('Explícame estos cambios'));
    await this.answer({task: 'Explica estos cambios a alguien que está aprendiendo a programar: qué hacía antes el código, qué cambió y por qué, y un concepto clave que conviene entender (con un ejemplo corto). Sé claro y concreto; no repitas todo el código.',
      mentionsText: redact('TAREA: ' + (m.task || '') + '\n\n' + parts.join('\n\n')).text.slice(0, 24000), images: []});
  }
}

module.exports = ShipFeature;
