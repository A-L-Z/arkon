'use strict';
const {vscode, fs, path, cfg, t, slug, errorsLib} = require('../shared');
const syncLib = require('../../lib/gitsync');
const {validRepoName} = require('../../lib/github');

// "A la par con GitHub": ver si el proyecto está subido, adelantado o atrasado, y arreglarlo con un botón.
// Funciona con el proyecto abierto (chat) y con cualquier proyecto de la lista del Inicio.
class SyncFeature {
  autoSyncMap() { return this.context.globalState.get('arkon.autoSync', {}); }
  isAutoSync(dir) { return !!this.autoSyncMap()[dir]; }
  async setAutoSync(dir, on) {
    const map = {...this.autoSyncMap()};
    if (on) map[dir] = true; else delete map[dir];
    await this.context.globalState.update('arkon.autoSync', map);
  }

  async syncEnv() { return this.gitAuthEnv(await this.ghToken().catch(() => null)); }

  /** Estado del proyecto abierto. fetch: preguntar a GitHub primero. */
  async syncRefresh(fetch = false) {
    const dir = this.project;
    if (!dir || this.online) { this.syncInfo = null; return null; }
    let s;
    try { s = await syncLib.status(dir, {fetch, env: fetch ? await this.syncEnv() : undefined}); } catch { return this.syncInfo; }
    if (dir !== this.project) return null;
    if (!fetch && this.syncInfo && this.syncInfo.fetchedAt) s.fetchedAt = this.syncInfo.fetchedAt;
    if (s.fetched) s.fetchedAt = Date.now();
    this.syncInfo = {...s, ...syncLib.summary(s), auto: this.isAutoSync(dir), hidden: !!this.context.globalState.get('arkon.syncHidden', {})[dir], working: this.syncWorking || ''};
    this.homeSyncCache().set(dir, {at: Date.now(), s: this.syncInfo});
    this.push();
    if (fetch && this.syncInfo.auto && !this.busy) await this.syncAuto(dir, this.syncInfo);
    return this.syncInfo;
  }

  /** Cada pocos minutos pregunta a GitHub si hay algo nuevo (solo si el proyecto tiene GitHub). */
  syncWatch() {
    if (this._syncTimer) return;
    const every = Math.max(1, Number(cfg().get('syncCheckMinutes', 5))) * 60000;
    this._syncTimer = setInterval(() => {
      if (this.closed || this.busy || !this.project || this.syncWorking) return;
      if (this.syncInfo && this.syncInfo.remote) this.syncRefresh(true).catch(() => {});
    }, every);
    if (this._syncTimer.unref) this._syncTimer.unref();
  }

  /** "Siempre a la par": trae lo nuevo y envía lo tuyo solo cuando no hay riesgo. */
  async syncAuto(dir, s) {
    if (!s || !s.remote || !s.branch) return;
    if (s.behind && s.ahead) { if (!this._divergedShown) { this._divergedShown = true; this.notice('Tú y GitHub tienen cambios distintos. Pulsa «Sincronizar» para juntarlos.'); } return; }
    if (s.behind && !s.dirty) await this.syncDo('pull', dir, {quiet: true});
    else if (s.ahead && !s.behind) await this.syncDo('push', dir, {quiet: true});
  }

  /**
   * Acción de sincronización. what: 'publish' | 'pull' | 'push' | 'sync' | 'check' | 'auto-on' | 'auto-off'.
   * dir: carpeta (por defecto, el proyecto abierto).
   */
  async syncDo(what, dir, {quiet} = {}) {
    dir = dir || this.project;
    if (!dir || !fs.existsSync(dir)) { this.notice('Esa carpeta ya no existe.'); return; }
    const here = dir === this.project;
    if (what === 'auto-on' || what === 'auto-off') {
      await this.setAutoSync(dir, what === 'auto-on');
      if (here) await this.syncRefresh(what === 'auto-on');
      await this.homePush();
      return;
    }
    if (what === 'hide') {
      await this.context.globalState.update('arkon.syncHidden', {...this.context.globalState.get('arkon.syncHidden', {}), [dir]: true});
      if (here) await this.syncRefresh(false);
      return;
    }
    if (what === 'publish') return this.syncPublish(dir);
    if (this.syncWorking) return;
    const name = path.basename(dir);
    this.syncWorking = what; this._syncDir = dir;
    if (here) this.push();
    const env = await this.syncEnv();
    try {
      let s = await syncLib.status(dir, {fetch: true, env});
      if (!s.git || !s.remote) { this.syncWorking = ''; return this.syncPublish(dir); }
      if (s.fetchError && !quiet) throw new Error(s.fetchError);
      if (what === 'check') { /* solo consulta */ }
      if ((what === 'pull' || what === 'sync') && s.behind) {
        this.progress = 'Trayendo los cambios de GitHub…'; if (here) this.push();
        await syncLib.pull(s.top, s.branch, env);
      }
      if (what === 'push' || what === 'sync') {
        s = await syncLib.status(dir);
        if (s.behind && what === 'push') { this.notice('GitHub tiene cambios que no tienes. Pulsa «Sincronizar» para traerlos y enviar los tuyos.'); }
        else if (s.ahead || !s.upstream) {
          this.progress = 'Enviando tus commits a GitHub…'; if (here) this.push();
          await syncLib.pushBranch(s.top, s.branch, env);
        }
      }
      s = await syncLib.status(dir);
      if (!quiet && what !== 'check') this.add('system', name + ': ' + syncLib.summary(s).text + (s.dirty ? ' · ' + s.dirty + ' cambios sin commit' : '') + '.', {kind: 'route'});
    } catch (e) {
      const msg = String(e.message || e);
      if (e.conflict) this.notice('No se pudieron juntar tus cambios con los de GitHub porque tocan las mismas líneas. Tu proyecto quedó como estaba. Abre el control de código fuente para resolverlo.');
      else if (!quiet) { const ex = errorsLib.explain(msg); this.notice((ex ? ex.title + ': ' : 'No se pudo sincronizar: ') + msg.slice(0, 200)); }
    } finally {
      this.syncWorking = '';
      this.progress = '';
      if (here) { await this.syncRefresh(false); this.refreshGit(); }
      this.homeSyncCache().delete(dir);
      await this.homePush();
    }
  }

  /** Sube a GitHub un proyecto que solo está en la computadora: crea el repositorio y lo deja conectado. */
  async syncPublish(dir) {
    const token = await this.ghToken().catch(() => null);
    if (!token) {
      const go = await vscode.window.showInformationMessage(t('Para subir el proyecto, conecta tu cuenta de GitHub.'), t('Conectar GitHub'));
      if (go) await this.githubSignIn('auto');
      if (!(await this.ghToken().catch(() => null))) return;
      return this.syncPublish(dir);
    }
    const s0 = await syncLib.status(dir);
    if (s0.remote && !s0.github) { this.notice('Este proyecto ya está conectado a ' + s0.remote + '. Usa «Enviar» para subir tus cambios.'); return; }
    if (s0.remote && s0.github) return this.syncDo('push', dir);
    const api = this.ghApi(token);
    let user;
    try { user = (this.ghState && this.ghState.user) || (await api.user()).login; } catch (e) { this.notice('No se pudo leer tu cuenta de GitHub: ' + String(e.message || e).slice(0, 160)); return; }
    const guess = slug(path.basename(dir)).slice(0, 100) || 'mi-proyecto';
    const name = await vscode.window.showInputBox({prompt: t('Nombre del repositorio en GitHub'), value: guess, validateInput: v => validRepoName(v.trim()) ? null : t('Usa letras, números, punto, - o _ (sin espacios)')});
    if (!name) return;
    const place = await this.askRepoPlace(api, user);
    if (!place) return;
    const here = dir === this.project;
    this.syncWorking = 'publish'; this._syncDir = dir;
    this.progress = 'Subiendo ' + path.basename(dir) + ' a GitHub…'; if (here) this.push();
    let repo;
    try {
      let prep;
      try { prep = await syncLib.prepareLocal(dir); }
      catch (e) {
        if (e.code === 'NO_IDENTITY') { this.notice('Antes de subirlo, escribe tu nombre y correo de Git (se ven en cada commit).'); await this.doAction('gitIdentity', {}); return; }
        throw e;
      }
      repo = await api.createRepo({name: name.trim(), org: place.org, private: place.priv, autoInit: false});
      await syncLib.connectAndPush(prep.top, this.cloneUrl(repo.full), prep.branch, this.gitAuthEnv(token));
      if (this.ghState && this.ghState.repos) this.ghState.repos.unshift(repo);
      this.add('system', path.basename(dir) + ' ya está en GitHub: ' + repo.full + (repo.private ? ' (privado)' : '') + '.', {kind: 'route'});
      const keep = await vscode.window.showInformationMessage(t('Proyecto subido a') + ' ' + repo.full + '. ' + t('¿Lo mantengo siempre a la par con GitHub? Arkon traerá lo nuevo y enviará tus commits solo.'), t('Sí, siempre a la par'), t('Ahora no'));
      if (keep === t('Sí, siempre a la par')) await this.setAutoSync(dir, true);
    } catch (e) {
      if (e.status === 422) this.notice('Ya existe un repositorio llamado ' + name.trim() + ' en ' + (place.org || user) + '. Elige otro nombre.');
      else if (repo) this.notice('El repositorio ' + repo.full + ' se creó, pero no se pudo subir el proyecto: ' + String(e.message || e).slice(0, 200));
      else this.notice('No se pudo subir a GitHub: ' + String(e.message || e).slice(0, 200));
    } finally {
      this.syncWorking = ''; this.progress = '';
      if (here) { await this.syncRefresh(false); this.refreshGit(); }
      this.homeSyncCache().delete(dir);
      await this.homePush();
    }
  }

  // ---------- Inicio: estado de cada proyecto de la lista ----------
  homeSyncCache() { if (!this._homeSync) this._homeSync = new Map(); return this._homeSync; }

  /** Estado guardado (o null) y, si está viejo, se recalcula en segundo plano sin preguntar a GitHub. */
  homeSyncOf(dir) {
    const c = this.homeSyncCache().get(dir);
    if (!c || Date.now() - c.at > 60000) this.homeSyncQueue(dir);
    return c ? c.s : null;
  }

  homeSyncQueue(dir) {
    this._homeSyncQ = this._homeSyncQ || new Set();
    if (this._homeSyncQ.has(dir)) return;
    this._homeSyncQ.add(dir);
    if (this._homeSyncRunning) return;
    this._homeSyncRunning = true;
    (async () => {
      let changed = false;
      while (this._homeSyncQ.size) {
        const d = this._homeSyncQ.values().next().value;
        this._homeSyncQ.delete(d);
        try {
          const prev = this.homeSyncCache().get(d);
          let s = await syncLib.status(d);
          // A GitHub se le pregunta como mucho cada 15 minutos por proyecto
          const last = (prev && prev.s && prev.s.fetchedAt) || 0;
          if (s.remote && Date.now() - last > 15 * 60000) {
            s = await syncLib.status(d, {fetch: true, env: await this.syncEnv(), timeoutMs: 20000});
            s.fetchedAt = s.fetched ? Date.now() : last;
          } else s.fetchedAt = last;
          this.homeSyncCache().set(d, {at: Date.now(), s: {...s, ...syncLib.summary(s), auto: this.isAutoSync(d)}});
          changed = true;
        } catch {}
      }
      this._homeSyncRunning = false;
      if (changed) await this.homePush();
    })();
  }
}

module.exports = SyncFeature;
