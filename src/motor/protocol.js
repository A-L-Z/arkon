'use strict';
// Motor de Arkon: las tareas de cada proyecto corren en un proceso aparte que sigue trabajando
// aunque cierres el proyecto o el editor. Las ventanas se conectan a él para ver y controlar el chat.
//
// Seguridad:
//  - Solo escucha en un socket local (Unix) o una tubería con nombre (Windows): nada por la red.
//  - La carpeta del socket es solo tuya (0700) y cada conexión debe presentar una llave aleatoria
//    guardada en un archivo que solo tú puedes leer (0600).
//  - Las claves de API nunca se escriben en disco: el motor las pide a la ventana y las guarda en memoria.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MAX_LINE = 64 * 1024 * 1024; // adjuntos de hasta 20 MB en base64 caben de sobra

/** Identificador corto y estable de un proyecto (por su ruta). */
function projectHash(project) {
  return crypto.createHash('sha256').update(String(project)).digest('hex').slice(0, 16);
}

/** Carpeta del motor dentro del almacenamiento de Arkon. */
function motorDir(storage) { return path.join(storage, 'motor'); }

/** Archivo con los datos de conexión de un proyecto (pid, socket y llave). Solo para ti. */
function infoFile(storage, hash) { return path.join(motorDir(storage), hash + '.json'); }

/** Dirección del socket. En Unix va en una carpeta corta y privada (las rutas de socket tienen límite de largo). */
function socketPath(hash) {
  if (process.platform === 'win32') {
    let user = 'u';
    try { user = os.userInfo().username.replace(/[^\w-]/g, '').slice(0, 24) || 'u'; } catch {}
    return '\\\\.\\pipe\\arkon-motor-' + user + '-' + hash;
  }
  let uid = 'u';
  try { uid = String(os.userInfo().uid); } catch {}
  const base = process.env.XDG_RUNTIME_DIR && fs.existsSync(process.env.XDG_RUNTIME_DIR) ? process.env.XDG_RUNTIME_DIR : os.tmpdir();
  const dir = path.join(base, 'arkon-' + uid);
  return path.join(dir, hash + '.sock');
}

/** Crea la carpeta del socket solo para ti y revisa que nadie más la controle. */
function prepareSocketDir(sock) {
  if (process.platform === 'win32') return;
  const dir = path.dirname(sock);
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  const st = fs.lstatSync(dir);
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error('La carpeta del motor no es segura: ' + dir);
  if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw new Error('La carpeta del motor pertenece a otro usuario: ' + dir);
  try { fs.chmodSync(dir, 0o700); } catch {}
}

function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, data, {mode: 0o600});
  fs.renameSync(tmp, file);
}

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

function sameToken(a, b) {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

/** ¿Sigue vivo ese proceso? */
function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** Mensajes JSON por línea sobre un socket. onMessage(obj); devuelve send(obj). */
function frame(socket, onMessage, onBad) {
  let buf = '';
  socket.setEncoding('utf8');
  socket.on('data', chunk => {
    buf += chunk;
    if (buf.length > MAX_LINE) { buf = ''; if (onBad) onBad(new Error('mensaje demasiado grande')); socket.destroy(); return; }
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      if (!line) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { if (onBad) onBad(new Error('mensaje inválido')); continue; }
      try { onMessage(obj); } catch (e) { if (onBad) onBad(e); }
    }
  });
  return obj => {
    if (socket.destroyed) return false;
    try { socket.write(JSON.stringify(obj, replacer) + '\n'); return true; } catch { return false; }
  };
}

// Las rutas del editor (Uri) viajan como {$uri: {...}} y se reconstruyen del otro lado.
function replacer(key, value) {
  if (!value || typeof value !== 'object' || value.$uri || typeof value.scheme !== 'string' || typeof value.path !== 'string') return value;
  // Uri del editor: al serializarse se convierte en {$mid: 1, scheme, path…}; la del simulador conserva su clase.
  if (value.$mid === 1 || (value.constructor && value.constructor.name === 'Uri')) {
    return {$uri: {scheme: value.scheme, path: value.path, fsPath: typeof value.fsPath === 'string' ? value.fsPath : value.path, query: value.query || '', fragment: value.fragment || '', authority: value.authority || ''}};
  }
  return value;
}

/** Recorre un valor recibido y convierte {$uri} con la función dada. */
function revive(value, toUri) {
  if (Array.isArray(value)) return value.map(v => revive(v, toUri));
  if (value && typeof value === 'object') {
    if (value.$uri) return toUri(value.$uri);
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = revive(v, toUri);
    return out;
  }
  return value;
}

module.exports = {projectHash, motorDir, infoFile, socketPath, prepareSocketDir, writePrivate, readJson, sameToken, alive, frame, revive, replacer, MAX_LINE};
