'use strict';
// Puntos de control con un repositorio Git "sombra" guardado fuera del proyecto.
// No toca el .git del usuario ni su índice: usa --git-dir propio y el proyecto como work-tree.
const fs = require('fs');
const path = require('path');
const {exec} = require('./util');

const DEFAULT_EXCLUDE = ['node_modules/', '.git/', 'dist/', 'build/', '.next/', '.nuxt/', '.venv/', 'venv/', '__pycache__/',
  'coverage/', '.cache/', '.turbo/', 'target/', '*.log', '.DS_Store', '*.sqlite-journal'].join('\n') + '\n';

class Checkpoints {
  constructor(storeDir, key, root) {
    this.gitDir = path.join(storeDir, 'shadow', key + '.git');
    this.root = root;
  }
  args(rest) {
    return ['--git-dir=' + this.gitDir, '--work-tree=' + this.root, '-c', 'core.autocrlf=false', '-c', 'core.quotepath=false',
      '-c', 'user.name=Arkon', '-c', 'user.email=arkon@local', '-c', 'commit.gpgsign=false', ...rest];
  }
  git(rest, opts) { return exec('git', this.args(rest), this.root, opts); }

  async init() {
    if (!fs.existsSync(path.join(this.gitDir, 'HEAD'))) {
      fs.mkdirSync(this.gitDir, {recursive: true});
      await exec('git', ['init', '--bare', '-q', this.gitDir], this.root);
      await exec('git', ['--git-dir=' + this.gitDir, 'config', 'core.bare', 'false'], this.root);
    }
    const ex = path.join(this.gitDir, 'info', 'exclude');
    fs.mkdirSync(path.dirname(ex), {recursive: true});
    let extra = '';
    // Respeta el .gitignore del proyecto aunque esté en subcarpetas (git lo hace solo) y añade los predeterminados.
    fs.writeFileSync(ex, DEFAULT_EXCLUDE + extra);
  }

  /** Guarda el estado actual del proyecto y devuelve el id del punto de control. */
  async snapshot(label) {
    await this.init();
    await this.git(['add', '-A', '--ignore-errors', '.'], {timeout: 180000, allowFail: true});
    await this.git(['commit', '-q', '--allow-empty', '--no-verify', '-m', label || 'arkon'], {timeout: 120000});
    return (await this.git(['rev-parse', 'HEAD'])).stdout.trim();
  }

  /** Lista de archivos que cambiaron respecto al punto de control: [{path, status, add, del}] */
  async changes(base) {
    await this.git(['add', '-A', '--ignore-errors', '.'], {timeout: 180000, allowFail: true});
    const ns = (await this.git(['diff', '--cached', '--no-renames', '--numstat', base])).stdout;
    const st = (await this.git(['diff', '--cached', '--no-renames', '--name-status', base])).stdout;
    const status = {};
    st.split('\n').filter(Boolean).forEach(l => { const [s, ...p] = l.split('\t'); status[p.join('\t')] = s[0]; });
    return ns.split('\n').filter(Boolean).map(l => {
      const [a, d, ...p] = l.split('\t');
      const file = p.join('\t');
      return {path: file, status: status[file] || 'M', add: a === '-' ? 0 : Number(a), del: d === '-' ? 0 : Number(d), binary: a === '-'};
    });
  }

  /** Rangos de líneas añadidas/modificadas en el archivo actual: [[inicio, fin]] (base 0). */
  async lineRanges(base, rel) {
    const out = (await this.git(['diff', '--cached', '--no-renames', '-U0', base, '--', rel], {allowFail: true})).stdout;
    const ranges = [];
    const deletions = [];
    for (const m of out.matchAll(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
      const start = Number(m[2]), count = m[3] === undefined ? 1 : Number(m[3]);
      if (count > 0) ranges.push([start - 1, start - 2 + count]);
      else deletions.push(Math.max(0, start - 1));
    }
    return {ranges, deletions};
  }

  /**
   * Bloques (hunks) de cambios de un archivo respecto al punto de control.
   * [{sig, start, end, deletion, header, text}] — start/end en base 0 sobre el archivo actual.
   */
  async hunks(base, rel) {
    await this.git(['add', '-A', '--', rel], {allowFail: true});
    const out = (await this.git(['diff', '--cached', '--no-renames', '-U0', base, '--', rel], {allowFail: true})).stdout;
    const first = out.indexOf('\n@@');
    if (first < 0) return [];
    const header = out.slice(0, first + 1);
    const parts = out.slice(first + 1).split(/\n(?=@@ )/);
    const list = [];
    for (const part of parts) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(part);
      if (!m) continue;
      const start = Number(m[3]), count = m[4] === undefined ? 1 : Number(m[4]);
      const body = part.split('\n').slice(1).filter(l => l.startsWith('+') || l.startsWith('-')).join('\n');
      const sig = require('crypto').createHash('sha1').update(body).digest('hex').slice(0, 12);
      list.push({sig, start: count > 0 ? start - 1 : Math.max(0, start - 1), end: count > 0 ? start - 2 + count : Math.max(0, start - 1), deletion: count === 0,
        header, text: part.endsWith('\n') ? part : part + '\n'});
    }
    return list;
  }

  /** Deshace un solo bloque en el archivo (aplica el parche al revés). */
  async revertHunk(base, rel, sig) {
    const h = (await this.hunks(base, rel)).find(x => x.sig === sig);
    if (!h) return false;
    const patch = h.header + h.text;
    await this.git(['apply', '-R', '--unidiff-zero', '--whitespace=nowarn', '--recount', '-'], {input: patch});
    await this.git(['add', '-A', '--', rel], {allowFail: true});
    return true;
  }

  async baseContent(base, rel) {
    const r = await this.git(['show', base + ':' + rel], {allowFail: true, maxBuffer: 20000000});
    return r.code === 0 ? r.stdout : '';
  }

  async revertFile(base, file) {
    const full = path.join(this.root, file.path);
    if (file.status === 'A') { try { fs.rmSync(full, {force: true}); } catch {} }
    else await this.git(['checkout', base, '--', file.path]);
  }

  async revertAll(base, files) {
    for (const f of files) await this.revertFile(base, f);
  }
}

module.exports = {Checkpoints};
