'use strict';
// Dictado por voz local con whisper.cpp.
// - El audio se graba en el panel de Arkon (solo en el editor Arkon, que permite el micrófono al panel).
// - La transcripción se hace en esta computadora: el audio nunca sale de ella.
// - El modelo se descarga una sola vez desde el repositorio oficial de whisper.cpp en Hugging Face.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const {runProcess, buildEnv} = require('./util');

const MODELS = {
  tiny: {file: 'ggml-tiny-q5_1.bin', mb: 31, label: 'rápido, menos preciso'},
  base: {file: 'ggml-base-q5_1.bin', mb: 57, label: 'equilibrado'},
  small: {file: 'ggml-small-q5_1.bin', mb: 181, label: 'más preciso, más lento'}
};
const MODEL_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/';
const BIN_NAMES = process.platform === 'win32' ? ['whisper-cli.exe'] : ['whisper-cli', 'whisper-cpp'];
const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // ~13 minutos a 16 kHz

/** whisper-cli incluido en el editor Arkon, o el que el usuario tenga instalado. */
function findWhisper(extensionDir) {
  for (const name of BIN_NAMES) {
    const bundled = path.join(extensionDir, 'bin', name);
    if (fs.existsSync(bundled)) return bundled;
  }
  const dirs = String(buildEnv().PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of BIN_NAMES) {
      const full = path.join(dir, name);
      try { if (fs.statSync(full).isFile()) return full; } catch {}
    }
  }
  return null;
}

/**
 * Si el empaquetado quitó el permiso de ejecución (o la app está en una carpeta de solo lectura),
 * usa una copia ejecutable en la carpeta de datos de Arkon.
 */
function ensureExecutable(bin, storageDir) {
  if (process.platform === 'win32') return bin;
  try { fs.accessSync(bin, fs.constants.X_OK); return bin; } catch {}
  const copy = path.join(storageDir, 'bin', path.basename(bin));
  fs.mkdirSync(path.dirname(copy), {recursive: true});
  fs.copyFileSync(bin, copy);
  fs.chmodSync(copy, 0o755);
  return copy;
}

function modelInfo(name) {
  return MODELS[name] || MODELS.base;
}

function modelPath(storageDir, name) {
  return path.join(storageDir, 'voice-models', modelInfo(name).file);
}

/** Un modelo de whisper.cpp empieza con la marca "ggml" (0x67676d6c en little-endian: "lmgg"). */
function isValidModel(file) {
  try {
    const st = fs.statSync(file);
    if (st.size < 10 * 1024 * 1024) return false;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(4);
    fs.readSync(fd, buf, 0, 4, 0);
    fs.closeSync(fd);
    return buf.readUInt32LE(0) === 0x67676d6c;
  } catch { return false; }
}

/** Descarga el modelo (siguiendo redirecciones) a un archivo temporal y lo valida antes de usarlo. */
function downloadModel(name, storageDir, onProgress, token) {
  const info = modelInfo(name);
  const dest = modelPath(storageDir, name);
  const part = dest + '.part';
  fs.mkdirSync(path.dirname(dest), {recursive: true});
  return new Promise((resolve, reject) => {
    let redirects = 0;
    const get = url => {
      const req = https.get(url, {headers: {'User-Agent': 'Arkon'}}, res => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects++ < 6) {
          res.resume();
          const next = new URL(res.headers.location, url);
          if (next.protocol !== 'https:') return reject(new Error('Redirección insegura al descargar el modelo de voz.'));
          return get(next.toString());
        }
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('No se pudo descargar el modelo de voz (HTTP ' + res.statusCode + ').')); }
        const total = Number(res.headers['content-length']) || info.mb * 1024 * 1024;
        let got = 0;
        const out = fs.createWriteStream(part);
        res.on('data', chunk => { got += chunk.length; if (onProgress) onProgress(Math.min(1, got / total)); });
        res.pipe(out);
        out.on('finish', () => out.close(() => {
          if (!isValidModel(part)) { fs.rmSync(part, {force: true}); return reject(new Error('El modelo de voz descargado no es válido.')); }
          fs.renameSync(part, dest);
          resolve(dest);
        }));
        out.on('error', e => { fs.rmSync(part, {force: true}); reject(e); });
      });
      req.on('error', e => { fs.rmSync(part, {force: true}); reject(e); });
      req.setTimeout(60000, () => req.destroy(new Error('La descarga del modelo de voz tardó demasiado.')));
      if (token) token.onCancellationRequested(() => req.destroy(new Error('Descarga cancelada.')));
    };
    get(MODEL_BASE_URL + info.file);
  });
}

/** Quita marcas que whisper añade cuando no hay voz: [BLANK_AUDIO], (música), [Música]… */
function cleanTranscript(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(l => l.replace(/^\s*\[[^\]]*-->[^\]]*\]\s*/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/[\[(]\s*(blank_audio|m[uú]sica|music|silencio|silence|aplausos|applause|risas|laughter|ruido|noise|inaudible)\s*[\])]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Comprueba que los datos recibidos del panel sean un WAV PCM y los guarda en un archivo temporal. */
function saveWav(base64) {
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (buf.length < 44 || buf.length > MAX_AUDIO_BYTES) throw new Error('La grabación está vacía o es demasiado larga.');
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Formato de audio no válido.');
  const file = path.join(os.tmpdir(), `arkon-voz-${process.pid}-${Date.now()}.wav`);
  fs.writeFileSync(file, buf, {mode: 0o600});
  return file;
}

async function transcribe({bin, model, wavFile, language = 'es', threads}) {
  const t = threads || Math.max(2, Math.min(8, (os.cpus() || []).length - 1));
  const args = ['-m', model, '-f', wavFile, '-l', language || 'auto', '-nt', '-np', '-t', String(t)];
  const r = await runProcess(bin, args, {timeout: 180000});
  if (r.timedOut) throw new Error('La transcripción tardó demasiado.');
  if (r.code !== 0) throw new Error('whisper falló: ' + (r.stderr || r.stdout || 'código ' + r.code).trim().split('\n').slice(-3).join(' '));
  return cleanTranscript(r.stdout);
}

module.exports = {MODELS, findWhisper, ensureExecutable, modelInfo, modelPath, isValidModel, downloadModel, cleanTranscript, saveWav, transcribe};
