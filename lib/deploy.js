'use strict';
// Publicar en internet con un clic: Vercel, Netlify, GitHub Pages o Railway, con sus propias herramientas
// y con tu cuenta. Antes de subir nada, Arkon comprueba que no vayan archivos con claves.
const fs = require('fs');
const path = require('path');
const {isSecretFile} = require('./mentions');

const PROVIDERS = {
  vercel: {label: 'Vercel', detail: 'Webs y apps de Next.js, React, Vite o estáticas. Plan gratuito.', login: 'npx --yes vercel@latest login',
    cmd: () => ['npx', ['--yes', 'vercel@latest', 'deploy', '--prod', '--yes']], ignore: '.vercelignore', url: /https:\/\/[\w.-]+\.vercel\.app\b/g},
  netlify: {label: 'Netlify', detail: 'Webs estáticas y apps que se compilan. Plan gratuito.', login: 'npx --yes netlify-cli@latest login',
    cmd: dir => ['npx', ['--yes', 'netlify-cli@latest', 'deploy', '--prod', '--dir', dir]], built: true, url: /https:\/\/[\w.-]+\.netlify\.app\b/g},
  pages: {label: 'GitHub Pages', detail: 'Webs estáticas en tu cuenta de GitHub. Gratis.', login: 'gh auth login',
    cmd: dir => ['npx', ['--yes', 'gh-pages@latest', '-d', dir, '-m', 'Publicado con Arkon']], built: true, url: null},
  railway: {label: 'Railway', detail: 'Servidores y APIs (Node, Python) con base de datos. Plan de prueba.', login: 'npx --yes @railway/cli@latest login',
    cmd: () => ['npx', ['--yes', '@railway/cli@latest', 'up', '--detach']], ignore: '.railwayignore', url: /https:\/\/[\w.-]+\.up\.railway\.app\b/g}
};

/** Qué tipo de proyecto es y qué conviene usar. */
function analyze(root) {
  const has = f => fs.existsSync(path.join(root, f));
  let pkg = null;
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch {}
  const deps = pkg ? {...(pkg.dependencies || {}), ...(pkg.devDependencies || {})} : {};
  const scripts = (pkg && pkg.scripts) || {};
  const out = {kind: 'unknown', build: null, outDir: null, recommended: 'vercel'};
  if (deps.next) Object.assign(out, {kind: 'next', build: scripts.build ? 'npm run build' : null, outDir: null, recommended: 'vercel'});
  else if (deps.vite || deps['react-scripts'] || deps.astro || deps['@sveltejs/kit'] || deps.vue || deps.react) {
    Object.assign(out, {kind: 'spa', build: scripts.build ? 'npm run build' : null, outDir: deps['react-scripts'] ? 'build' : 'dist', recommended: 'vercel'});
  } else if (pkg && (deps.express || deps.fastify || deps.koa || deps['@nestjs/core'] || /node\s/.test(scripts.start || ''))) Object.assign(out, {kind: 'node-server', recommended: 'railway'});
  else if (has('requirements.txt') || has('pyproject.toml')) Object.assign(out, {kind: has('main.py') || has('app.py') ? 'python-server' : 'python', recommended: 'railway'});
  else if (has('index.html')) Object.assign(out, {kind: 'static', outDir: '.', recommended: 'pages'});
  else if (has('public/index.html')) Object.assign(out, {kind: 'static', outDir: 'public', recommended: 'netlify'});
  return out;
}

/** Archivos con claves dentro de lo que se va a subir (no se sigue node_modules ni .git). */
function secretFilesIn(dir, max = 30) {
  const out = [];
  const walk = (d, rel, depth) => {
    if (depth > 6 || out.length >= max) return;
    let items = [];
    try { items = fs.readdirSync(d, {withFileTypes: true}); } catch { return; }
    for (const it of items) {
      if (it.name === 'node_modules' || it.name === '.git' || it.name === '.venv' || it.name === 'venv') continue;
      const r = rel ? rel + '/' + it.name : it.name;
      if (it.isDirectory()) walk(path.join(d, it.name), r, depth + 1);
      else if (isSecretFile(it.name)) out.push(r);
    }
  };
  walk(dir, '', 0);
  return out;
}

/** Agrega los archivos de claves al archivo de exclusión del proveedor (sin borrar lo que ya tenga). */
function protectSecrets(root, provider) {
  const p = PROVIDERS[provider];
  if (!p.ignore) return false;
  const file = path.join(root, p.ignore);
  let cur = '';
  try { cur = fs.readFileSync(file, 'utf8'); } catch {}
  const want = ['.env', '.env.*', '!.env.example', '*.pem', '*.key', 'id_rsa*', '.npmrc', 'credentials*.json'];
  const missing = want.filter(w => !cur.split(/\r?\n/).includes(w));
  if (!missing.length) return false;
  fs.writeFileSync(file, (cur && !cur.endsWith('\n') ? cur + '\n' : cur) + '# Arkon: archivos con claves que nunca se suben\n' + missing.join('\n') + '\n');
  return true;
}

function findUrl(provider, text) {
  const re = PROVIDERS[provider].url;
  if (!re) return '';
  const all = String(text).match(re) || [];
  return all[all.length - 1] || '';
}

/** Dirección de GitHub Pages a partir del remoto (usuario.github.io/repo). */
function pagesUrl(remote) {
  const m = /github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(String(remote || '').trim());
  if (!m) return '';
  return m[2].toLowerCase() === (m[1] + '.github.io').toLowerCase() ? 'https://' + m[1] + '.github.io/' : 'https://' + m[1] + '.github.io/' + m[2] + '/';
}

const isAuthError = text => /not logged in|log ?in|unauthori[sz]ed|authenticat|no existing credentials|login required|token/i.test(text) && !/success/i.test(text);

module.exports = {PROVIDERS, analyze, secretFilesIn, protectSecrets, findUrl, pagesUrl, isAuthError};
