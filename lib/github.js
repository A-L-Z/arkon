'use strict';
// Cliente mínimo de la API REST de GitHub para "Proyectos de GitHub".
// El token solo se envía a la API de GitHub (o a la dirección de pruebas en 127.0.0.1).
const API = 'https://api.github.com';

function validBase(base) {
  base = String(base || API).replace(/\/+$/, '');
  if (base === API) return base;
  if (/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) return base; // solo pruebas
  if (/^https:\/\/[a-z0-9.-]+\/api\/v3$/i.test(base)) return base; // GitHub Enterprise
  throw new Error('Dirección de la API de GitHub no permitida: ' + base);
}

class GitHubError extends Error {
  constructor(status, message, body) { super(message); this.status = status; this.body = body; }
}

const enc = s => String(s).split('/').map(encodeURIComponent).join('/');

class GitHub {
  constructor(token, {base, fetchImpl} = {}) {
    if (!token) throw new Error('Falta la sesión de GitHub.');
    this.token = token;
    this.base = validBase(base);
    this.fetch = fetchImpl || globalThis.fetch;
  }

  async req(method, url, body, {raw} = {}) {
    const res = await this.fetch(this.base + url, {
      method,
      headers: {
        authorization: 'Bearer ' + this.token,
        accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'Arkon',
        ...(body ? {'content-type': 'application/json'} : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error'
    });
    if (res.status === 204) return null;
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch {}
    if (!res.ok) {
      const msg = (json && json.message) || text.slice(0, 200) || ('HTTP ' + res.status);
      if (res.status === 401) throw new GitHubError(401, 'La sesión de GitHub venció o el token no es válido. Vuelve a iniciar sesión.', json);
      if (res.status === 403 && /rate limit/i.test(msg)) throw new GitHubError(403, 'Llegaste al límite de consultas de GitHub. Espera unos minutos.', json);
      throw new GitHubError(res.status, msg, json);
    }
    return json;
  }

  user() { return this.req('GET', '/user'); }

  /** Repositorios propios, de colaboración y de tus organizaciones, los más recientes primero. */
  async repos({maxPages = 10} = {}) {
    const out = [];
    for (let page = 1; page <= maxPages; page++) {
      const list = await this.req('GET', '/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member&page=' + page);
      if (!Array.isArray(list)) break;
      for (const r of list) {
        out.push({
          full: r.full_name, owner: r.owner && r.owner.login, ownerType: r.owner && r.owner.type, name: r.name,
          private: !!r.private, description: r.description || '', language: r.language || '', pushedAt: r.pushed_at,
          defaultBranch: r.default_branch || 'main', canPush: !!(r.permissions && (r.permissions.push || r.permissions.admin)),
          fork: !!r.fork, archived: !!r.archived, url: r.html_url
        });
      }
      if (list.length < 100) break;
    }
    return out;
  }

  async orgs() { const l = await this.req('GET', '/user/orgs?per_page=100'); return Array.isArray(l) ? l.map(o => o.login) : []; }
  /** Crea un repositorio (en tu cuenta o en una organización). autoInit: GitHub crea la rama principal con un README. */
  async createRepo({name, org, private: priv = true, description = '', autoInit = true}) {
    const body = {name, private: !!priv, description, auto_init: !!autoInit};
    const r = await this.req('POST', org ? '/orgs/' + enc(org) + '/repos' : '/user/repos', body);
    return {full: r.full_name, owner: r.owner && r.owner.login, ownerType: r.owner && r.owner.type, name: r.name, private: !!r.private, description: r.description || '',
      language: '', pushedAt: r.pushed_at || new Date().toISOString(), defaultBranch: r.default_branch || 'main', canPush: true, fork: false, archived: false, url: r.html_url};
  }
  repo(owner, name) { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name)); }
  async branches(owner, name) {
    const out = [];
    for (let page = 1; page <= 5; page++) {
      const list = await this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/branches?per_page=100&page=' + page);
      if (!Array.isArray(list)) break;
      out.push(...list.map(b => b.name));
      if (list.length < 100) break;
    }
    return out;
  }
  /** {commit, tree} de la punta de una rama */
  async head(owner, name, branch) {
    const r = await this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/git/ref/heads/' + enc(branch));
    const commit = r.object.sha;
    const c = await this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/git/commits/' + commit);
    return {commit, tree: c.tree.sha};
  }
  tree(owner, name, sha) { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/git/trees/' + sha + '?recursive=1'); }
  async blob(owner, name, sha) {
    const b = await this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/git/blobs/' + sha);
    return Buffer.from(b.content || '', b.encoding === 'base64' ? 'base64' : 'utf8');
  }
  createBlob(owner, name, buf) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/git/blobs', {content: Buffer.from(buf).toString('base64'), encoding: 'base64'}); }
  createTree(owner, name, baseTree, entries) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/git/trees', {base_tree: baseTree, tree: entries}); }
  createCommit(owner, name, message, tree, parents) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/git/commits', {message, tree, parents}); }
  updateRef(owner, name, branch, sha) { return this.req('PATCH', '/repos/' + enc(owner) + '/' + enc(name) + '/git/refs/heads/' + enc(branch), {sha, force: false}); }
  createRef(owner, name, branch, sha) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/git/refs', {ref: 'refs/heads/' + branch, sha}); }
  compare(owner, name, base, head) { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/compare/' + base + '...' + head); }
  createPull(owner, name, {title, head, base, body}) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls', {title, head, base, body}); }
  issues(owner, name, label) { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/issues?state=open&per_page=30&labels=' + encodeURIComponent(label)); }
  comment(owner, name, number, body) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/issues/' + Number(number) + '/comments', {body}); }
  async runs(owner, name, branch) { const r = await this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/actions/runs?per_page=10&branch=' + encodeURIComponent(branch)); return (r && r.workflow_runs) || []; }
  pulls(owner, name, state = 'open') { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls?per_page=30&state=' + state); }
  pull(owner, name, number) { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls/' + Number(number)); }
  pullFiles(owner, name, number) { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls/' + Number(number) + '/files?per_page=100'); }
  pullComments(owner, name, number) { return this.req('GET', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls/' + Number(number) + '/comments?per_page=100'); }
  reviewComment(owner, name, number, {body, commit_id, path, line, side = 'RIGHT'}) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls/' + Number(number) + '/comments', {body, commit_id, path, line, side}); }
  replyComment(owner, name, number, commentId, body) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls/' + Number(number) + '/comments/' + Number(commentId) + '/replies', {body}); }
  createReview(owner, name, number, {event, body, comments}) { return this.req('POST', '/repos/' + enc(owner) + '/' + enc(name) + '/pulls/' + Number(number) + '/reviews', {event, body, comments}); }
}

const validBranch = b => /^(?!\/|.*\/\/|.*\.\.|.*@\{|.*\.lock$|.*\/$)[A-Za-z0-9._\/-]{1,200}$/.test(String(b || ''));
const validRepoName = n => /^[A-Za-z0-9._-]{1,100}$/.test(String(n || '')) && !/^\.+$/.test(String(n));
const validFull = f => /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(String(f || ''));

module.exports = {GitHub, GitHubError, validBase, validBranch, validFull, validRepoName, API};
