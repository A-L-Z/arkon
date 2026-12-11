'use strict';
// Un repositorio de GitHub como carpeta "en línea": los archivos se leen de GitHub cuando se abren
// y los cambios quedan pendientes hasta que se suben en un solo commit. No se clona nada.
const fs = require('fs');
const path = require('path');

const norm = p => String(p || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');

class NotFound extends Error { constructor(p) { super('No existe: ' + p); this.code = 'ENOENT'; } }

class RepoModel {
  /** api: instancia de GitHub. store: archivo donde se guardan los cambios pendientes (o null). */
  constructor(api, owner, repo, branch, {store} = {}) {
    Object.assign(this, {api, owner, repo, branch, store: store || null});
    this.entries = new Map();   // ruta → {type: 'blob'|'tree', sha, size, mode}
    this.blobs = new Map();     // sha → Buffer
    this.pending = new Map();   // ruta → {content: Buffer, mode} | {deleted: true}
    this.emptyDirs = new Set();
    this.loaded = null;
    this.base = null;           // {commit, tree}
    this.truncated = false;
  }

  load() {
    if (!this.loaded) this.loaded = (async () => {
      this.base = await this.api.head(this.owner, this.repo, this.branch);
      const t = await this.api.tree(this.owner, this.repo, this.base.tree);
      this.entries.clear();
      for (const e of t.tree || []) this.entries.set(e.path, {type: e.type, sha: e.sha, size: e.size || 0, mode: e.mode});
      this.truncated = !!t.truncated;
      this.restore();
    })().catch(e => { this.loaded = null; throw e; });
    return this.loaded;
  }

  // ---------- persistencia de los cambios pendientes (para no perderlos al recargar) ----------
  save() {
    if (!this.store) return;
    try {
      if (!this.pending.size) { fs.rmSync(this.store, {force: true}); return; }
      const data = {owner: this.owner, repo: this.repo, branch: this.branch, base: this.base && this.base.commit,
        pending: [...this.pending].map(([p, v]) => [p, v.deleted ? {deleted: true} : {content: v.content.toString('base64'), mode: v.mode}])};
      fs.mkdirSync(path.dirname(this.store), {recursive: true});
      fs.writeFileSync(this.store, JSON.stringify(data), {mode: 0o600});
    } catch {}
  }
  restore() {
    if (!this.store) return;
    try {
      const d = JSON.parse(fs.readFileSync(this.store, 'utf8'));
      if (d.branch !== this.branch) return;
      for (const [p, v] of d.pending || []) this.pending.set(p, v.deleted ? {deleted: true} : {content: Buffer.from(v.content, 'base64'), mode: v.mode});
      this.staleBase = d.base && this.base && d.base !== this.base.commit ? d.base : null;
    } catch {}
  }

  // ---------- consultas ----------
  isDeleted(p) {
    for (let cur = p; cur; cur = cur.includes('/') ? cur.slice(0, cur.lastIndexOf('/')) : '') {
      const v = this.pending.get(cur);
      if (v && v.deleted) return true;
    }
    return false;
  }
  fileExists(p) {
    const v = this.pending.get(p);
    if (v) return !v.deleted;
    const e = this.entries.get(p);
    return !!e && e.type === 'blob' && !this.isDeleted(p);
  }
  dirExists(p) {
    if (!p) return true;
    if (this.emptyDirs.has(p)) return true;
    const pre = p + '/';
    if (this.isDeleted(p)) return false;
    for (const [k, e] of this.entries) if (e.type === 'blob' && k.startsWith(pre) && !(this.pending.get(k) || {}).deleted && !this.isDeleted(k)) return true;
    for (const [k, v] of this.pending) if (k.startsWith(pre) && !v.deleted) return true;
    for (const d of this.emptyDirs) if (d.startsWith(pre)) return true;
    return false;
  }

  stat(p) {
    p = norm(p);
    if (this.fileExists(p)) {
      const v = this.pending.get(p);
      return {type: 'file', size: v ? v.content.length : this.entries.get(p).size, changed: !!v};
    }
    if (this.dirExists(p)) return {type: 'dir', size: 0};
    throw new NotFound(p);
  }

  list(dir) {
    dir = norm(dir);
    if (!this.dirExists(dir)) throw new NotFound(dir);
    const pre = dir ? dir + '/' : '';
    const out = new Map();
    const take = (full, type) => {
      if (!full.startsWith(pre)) return;
      const rest = full.slice(pre.length);
      if (!rest) return;
      const i = rest.indexOf('/');
      if (i >= 0) out.set(rest.slice(0, i), 'dir');
      else if (!out.has(rest)) out.set(rest, type);
    };
    for (const [k, e] of this.entries) if (e.type === 'blob' && !this.isDeleted(k) && !(this.pending.get(k) || {}).deleted) take(k, 'file');
    for (const [k, v] of this.pending) if (!v.deleted) take(k, 'file');
    for (const d of this.emptyDirs) take(d, 'dir');
    return [...out].sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] === 'dir' ? -1 : 1));
  }

  async read(p) {
    p = norm(p);
    const v = this.pending.get(p);
    if (v) { if (v.deleted) throw new NotFound(p); return v.content; }
    const e = this.entries.get(p);
    if (!e || e.type !== 'blob' || this.isDeleted(p)) throw new NotFound(p);
    if (!this.blobs.has(e.sha)) this.blobs.set(e.sha, await this.api.blob(this.owner, this.repo, e.sha));
    return this.blobs.get(e.sha);
  }

  // ---------- cambios ----------
  write(p, content) {
    p = norm(p);
    if (!p || p.split('/').some(s => s === '..' || s === '.git')) throw new Error('Ruta no permitida: ' + p);
    const buf = Buffer.from(content);
    const e = this.entries.get(p);
    // Si queda igual que en GitHub, deja de ser un cambio
    if (e && e.type === 'blob' && this.blobs.has(e.sha) && this.blobs.get(e.sha).equals(buf) && !this.isParentDeleted(p)) this.pending.delete(p);
    else this.pending.set(p, {content: buf, mode: e && e.mode});
    for (let d = path.posix.dirname(p); d && d !== '.'; d = path.posix.dirname(d)) {
      this.emptyDirs.delete(d);
      const dv = this.pending.get(d);
      if (dv && dv.deleted) this.pending.delete(d);
    }
    this.save();
  }
  isParentDeleted(p) { const d = path.posix.dirname(p); return d && d !== '.' ? this.isDeleted(d) : false; }
  mkdir(p) { p = norm(p); if (p) this.emptyDirs.add(p); }
  remove(p) {
    p = norm(p);
    if (!this.fileExists(p) && !this.dirExists(p)) throw new NotFound(p);
    const pre = p + '/';
    for (const k of [...this.pending.keys()]) if (k === p || k.startsWith(pre)) this.pending.delete(k);
    for (const d of [...this.emptyDirs]) if (d === p || d.startsWith(pre)) this.emptyDirs.delete(d);
    // Lo que existe en GitHub se marca como borrado
    for (const [k, e] of this.entries) if (e.type === 'blob' && (k === p || k.startsWith(pre))) this.pending.set(k, {deleted: true});
    this.save();
  }
  async rename(a, b) {
    a = norm(a); b = norm(b);
    if (this.fileExists(a)) { this.write(b, await this.read(a)); this.remove(a); return; }
    const files = [];
    const pre = a + '/';
    for (const [k, e] of this.entries) if (e.type === 'blob' && k.startsWith(pre) && this.fileExists(k)) files.push(k);
    for (const [k, v] of this.pending) if (!v.deleted && k.startsWith(pre) && !files.includes(k)) files.push(k);
    for (const f of files) this.write(b + f.slice(a.length), await this.read(f));
    this.remove(a);
  }
  discard(p) {
    if (p === undefined) { this.pending.clear(); this.emptyDirs.clear(); }
    else this.pending.delete(norm(p));
    this.save();
  }

  /** [{path, status: 'A'|'M'|'D'}] */
  changes() {
    return [...this.pending].map(([p, v]) => ({path: p, status: v.deleted ? 'D' : this.entries.has(p) ? 'M' : 'A'})).sort((a, b) => a.path.localeCompare(b.path));
  }

  /**
   * Sube los cambios en un solo commit. Si alguien subió a la rama mientras tanto y no tocó los
   * mismos archivos, se monta encima; si tocó los mismos, se avisa sin perder nada.
   * opts: {message, newBranch} → {commit, branch, url}
   */
  async commit({message, newBranch}) {
    await this.load();
    const list = this.changes();
    if (!list.length) throw new Error('No hay cambios para subir.');
    const entries = [];
    for (const c of list) {
      if (c.status === 'D') { entries.push({path: c.path, mode: (this.entries.get(c.path) || {}).mode || '100644', type: 'blob', sha: null}); continue; }
      const v = this.pending.get(c.path);
      const blob = await this.api.createBlob(this.owner, this.repo, v.content);
      entries.push({path: c.path, mode: v.mode || '100644', type: 'blob', sha: blob.sha});
    }
    const target = newBranch || this.branch;
    let parent = this.base.commit, baseTree = this.base.tree;
    for (let attempt = 0; attempt < 2; attempt++) {
      const tree = await this.api.createTree(this.owner, this.repo, baseTree, entries);
      const commit = await this.api.createCommit(this.owner, this.repo, message, tree.sha, [parent]);
      try {
        if (newBranch) await this.api.createRef(this.owner, this.repo, newBranch, commit.sha);
        else await this.api.updateRef(this.owner, this.repo, this.branch, commit.sha);
        // Listo: el nuevo estado de GitHub es el de este commit
        for (const c of list) {
          if (c.status === 'D') this.entries.delete(c.path);
          else { const v = this.pending.get(c.path); const sha = entries.find(e => e.path === c.path).sha; this.entries.set(c.path, {type: 'blob', sha, size: v.content.length, mode: v.mode || '100644'}); this.blobs.set(sha, v.content); }
        }
        this.base = {commit: commit.sha, tree: tree.sha};
        this.branch = target;
        this.pending.clear(); this.emptyDirs.clear(); this.save();
        if (attempt > 0) { this.loaded = null; await this.load(); } // trae también lo que subieron los demás
        return {commit: commit.sha, branch: target, files: list.length};
      } catch (e) {
        if (newBranch || attempt > 0 || !(e.status === 422 || e.status === 409)) throw e;
        // La rama avanzó en GitHub: ¿tocaron los mismos archivos?
        const now = await this.api.head(this.owner, this.repo, this.branch);
        const cmp = await this.api.compare(this.owner, this.repo, parent, now.commit);
        const theirs = new Set(((cmp && cmp.files) || []).map(f => f.filename));
        const clash = list.filter(c => theirs.has(c.path)).map(c => c.path);
        if (clash.length) {
          const err = new Error('Alguien subió cambios a ' + this.branch + ' en los mismos archivos: ' + clash.slice(0, 5).join(', ') + '. Tus cambios siguen guardados; súbelos a una rama nueva o clona el proyecto para unirlos.');
          err.conflict = clash; throw err;
        }
        parent = now.commit; baseTree = now.tree;
      }
    }
    throw new Error('No se pudo subir.');
  }
}

module.exports = {RepoModel, NotFound, norm};
