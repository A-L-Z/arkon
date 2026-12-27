'use strict';
// Lector de .zip (también .docx, .xlsx, .pptx, .odt y .skill) sin programas externos: Windows no trae unzip.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAX_FILE = 100 * 1024 * 1024;   // por archivo, ya descomprimido
const MAX_TOTAL = 500 * 1024 * 1024;  // en total al extraer
const MAX_ENTRIES = 20000;

/** Abre un zip: {entries: [{name, dir, symlink, size}], read(entrada) → Buffer}. */
function open(file) {
  const buf = fs.readFileSync(file);
  let end = -1;
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 65557; i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('El archivo no es un .zip válido.');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  if (count === 0xffff || p === 0xffffffff || count > MAX_ENTRIES) throw new Error('El archivo .zip es demasiado grande.');
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('El archivo .zip está dañado.');
    const n = buf.readUInt16LE(p + 28), x = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32);
    const name = buf.toString('utf8', p + 46, p + 46 + n).replace(/\\/g, '/');
    const unixMode = buf.readUInt32LE(p + 38) >>> 16;
    entries.push({name, dir: name.endsWith('/'), symlink: (unixMode & 0xf000) === 0xa000, encrypted: !!(buf.readUInt16LE(p + 8) & 1), method: buf.readUInt16LE(p + 10),
      packed: buf.readUInt32LE(p + 20), size: buf.readUInt32LE(p + 24), offset: buf.readUInt32LE(p + 42)});
    p += 46 + n + x + c;
  }
  const read = e => {
    if (e.encrypted) throw new Error('El archivo tiene contraseña.');
    if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) throw new Error('El archivo .zip está dañado.');
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const data = buf.subarray(start, start + e.packed);
    if (e.method === 0) return Buffer.from(data);
    if (e.method === 8) return zlib.inflateRawSync(data, {maxOutputLength: MAX_FILE});
    throw new Error('Compresión no compatible en el .zip.');
  };
  return {entries, read};
}

/** Extrae todo en dest. Nunca escribe fuera de dest y omite los enlaces. */
function extractAll(file, dest) {
  const z = open(file);
  const root = path.resolve(dest);
  let total = 0;
  for (const e of z.entries) {
    if (e.symlink) continue;
    const out = path.resolve(root, e.name);
    if (out !== root && !out.startsWith(root + path.sep)) throw new Error('El .zip intenta escribir fuera de su carpeta: ' + e.name);
    if (e.dir) { fs.mkdirSync(out, {recursive: true}); continue; }
    const data = z.read(e);
    total += data.length;
    if (total > MAX_TOTAL) throw new Error('El contenido del .zip es demasiado grande.');
    fs.mkdirSync(path.dirname(out), {recursive: true});
    fs.writeFileSync(out, data);
  }
}

module.exports = {open, extractAll};
