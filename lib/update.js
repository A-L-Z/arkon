'use strict';
// Actualizaciones: consulta la última versión publicada en GitHub, descarga el archivo de tu sistema,
// comprueba su huella SHA-256 (SHA256SUMS de la misma versión) y lo instala.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const https = require('https');

const ALLOWED_HOSTS = /^(github\.com|api\.github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|github-releases\.githubusercontent\.com)$/;

/** Compara versiones x.y.z (ignora sufijos). >0 si a es mayor. */
function compare(a, b) {
  const pa = String(a || '').replace(/^v/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').replace(/^v/, '').split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

function get(url, {json, dest, onProgress, redirects = 0} = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !ALLOWED_HOSTS.test(u.hostname)) { reject(new Error('Descarga bloqueada: ' + u.hostname + ' no es de GitHub.')); return; }
    const req = https.get(u, {headers: {'User-Agent': 'Arkon-updater', Accept: json ? 'application/vnd.github+json' : 'application/octet-stream'}, timeout: 30000}, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects > 5) { reject(new Error('Demasiadas redirecciones.')); return; }
        resolve(get(new URL(res.headers.location, u).toString(), {json, dest, onProgress, redirects: redirects + 1}));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('GitHub respondió ' + res.statusCode)); return; }
      if (dest) {
        const total = Number(res.headers['content-length']) || 0;
        let got = 0;
        const out = fs.createWriteStream(dest, {mode: 0o600});
        res.on('data', ch => { got += ch.length; if (onProgress && total) onProgress(got / total); });
        res.pipe(out);
        out.on('finish', () => out.close(() => resolve(dest)));
        out.on('error', reject);
      } else {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', d => { body += d; if (body.length > 5e6) req.destroy(); });
        res.on('end', () => { try { resolve(json ? JSON.parse(body) : body); } catch (e) { reject(e); } });
      }
    });
    req.on('timeout', () => req.destroy(new Error('Tiempo agotado al conectar con GitHub.')));
    req.on('error', reject);
  });
}

/** Última versión publicada: {version, notes, url, assets:[{name, url, size}]} */
async function latest(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Repositorio no válido.');
  const j = await get('https://api.github.com/repos/' + repo + '/releases/latest', {json: true});
  return {version: String(j.tag_name || '').replace(/^v/, ''), notes: String(j.body || '').slice(0, 4000), url: j.html_url,
    assets: (j.assets || []).map(a => ({name: a.name, url: a.browser_download_url, size: a.size}))};
}

/** Nombre del instalador que corresponde a este sistema. */
function editorAssetFor(assets, platform = process.platform, arch = process.arch) {
  const a = arch === 'arm64' ? 'arm64' : 'x64';
  const re = platform === 'linux' ? new RegExp('^Arkon-linux-' + a + '(-.*)?\\.tar\\.gz$', 'i')
    : platform === 'darwin' ? new RegExp('^Arkon-darwin-' + a + '-.*\\.zip$')
    : platform === 'win32' ? new RegExp('^ArkonUserSetup-' + a + '-.*\\.exe$') : null;
  return re ? assets.find(x => re.test(x.name)) : null;
}

/** Paquete .deb o .rpm del editor para esta arquitectura (instalaciones con el gestor de paquetes). */
function packageAssetFor(assets, kind, arch = process.arch) {
  const want = arch === 'arm64' ? /(arm64|aarch64)/i : /(x64|amd64|x86_64)/i;
  const ext = kind === 'rpm' ? /\.rpm$/i : /\.deb$/i;
  const list = assets.filter(x => ext.test(x.name) && want.test(x.name));
  // Primero el nombre estable (Arkon-Linux-x64.deb), después el de la compilación
  return list.find(x => /^Arkon-Linux-/i.test(x.name)) || list[0] || null;
}

/** Comando para instalar el paquete descargado (necesita tu contraseña de administrador). */
function packageCommand(kind, file, tools = {}) {
  const q = "'" + String(file).replace(/'/g, "'\\''") + "'";
  if (kind === 'deb') return 'sudo apt install ' + q;
  if (tools.zypper && !tools.dnf) return 'sudo zypper install ' + q;
  return 'sudo dnf install ' + q;
}

async function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

/** Descarga un archivo de la versión y comprueba su huella contra SHA256SUMS. */
async function download(release, asset, onProgress) {
  const sums = release.assets.find(a => a.name === 'SHA256SUMS');
  if (!sums) throw new Error('Esta versión no publica huellas SHA-256; descárgala manualmente desde GitHub.');
  const list = await get(sums.url);
  const line = list.split('\n').find(l => l.trim().endsWith(' ' + asset.name) || l.trim().endsWith('*' + asset.name));
  if (!line) throw new Error('No hay huella para ' + asset.name + '.');
  const want = line.trim().split(/\s+/)[0].toLowerCase();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-update-'));
  const dest = path.join(dir, asset.name);
  await get(asset.url, {dest, onProgress});
  const have = await sha256(dest);
  if (have !== want) { fs.rmSync(dir, {recursive: true, force: true}); throw new Error('La huella del archivo descargado no coincide. Se canceló la actualización por seguridad.'); }
  return dest;
}

module.exports = {packageAssetFor, packageCommand, compare, latest, editorAssetFor, download, sha256, get};
