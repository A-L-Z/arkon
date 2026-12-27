'use strict';
// Documentos adjuntos en el chat: PDF, Word, Excel, código y texto.
// El texto se extrae en la máquina del usuario (sin gastar tokens) para dárselo a Claude y a Codex.
const fs = require('fs');
const path = require('path');
const {runProcess} = require('./util');
const zip = require('./zip');

const IMAGE_MIME = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif'};
const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.json', '.html', '.htm', '.css', '.scss',
  '.less', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.php', '.cs', '.c', '.h', '.cpp', '.hpp', '.swift', '.sql', '.prisma', '.graphql',
  '.yml', '.yaml', '.toml', '.ini', '.xml', '.csv', '.tsv', '.sh', '.vue', '.svelte', '.astro', '.dart', '.log', '.env.example', '.conf']);
const BINARY_DOC = new Set(['.pdf', '.docx', '.xlsx', '.pptx', '.odt', '.rtf']);
const BLOCKED = /(^|\/)\.env($|\.(?!example))|\.(pem|key|p12|pfx)$|id_rsa|id_ed25519/i;

function kindOf(name, mime) {
  const ext = path.extname(String(name || '')).toLowerCase();
  if (IMAGE_MIME[mime]) return {kind: 'image', ext: IMAGE_MIME[mime]};
  if (BLOCKED.test(String(name || ''))) return {kind: 'blocked', ext};
  if (BINARY_DOC.has(ext) || TEXT_EXT.has(ext) || /^text\//.test(mime || '') || mime === 'application/json') return {kind: 'doc', ext: ext || '.txt'};
  return {kind: 'unknown', ext};
}

function looksText(buf) {
  const n = Math.min(buf.length, 4000);
  let bad = 0;
  for (let i = 0; i < n; i++) { const c = buf[i]; if (c === 0) return false; if (c < 9 || (c > 13 && c < 32)) bad++; }
  return bad / Math.max(1, n) < 0.02;
}

function stripXml(xml) {
  return xml.replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<a:t>/g, '').replace(/<\/a:p>/g, '\n')
    .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}

/** Une el texto de los archivos de un .zip que cumplen `want` (diapositiva 2 antes que la 10). */
function zipText(file, want) {
  const z = zip.open(file);
  return z.entries.filter(e => !e.dir && want(e.name)).sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true})).map(e => z.read(e).toString('utf8')).join('\n');
}

/** Extrae el texto de un archivo. Devuelve {text, note} (text vacío si no se pudo). */
async function extract(file, limit = 60000) {
  const ext = path.extname(file).toLowerCase();
  try {
    if (ext === '.pdf') {
      // pdftotext respeta mejor las columnas; si no está instalado, se usa el lector incluido
      let t = '';
      try {
        const r = await runProcess('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], {timeout: 30000, maxBuffer: 4000000});
        if (r.code === 0) t = r.stdout;
      } catch {}
      if (!t.trim()) t = await require('./pdf').text(file, limit);
      if (t.trim()) return {text: t.slice(0, limit), note: t.length > limit ? 'recortado' : ''};
      return {text: '', note: 'El PDF no tiene texto que se pueda leer (puede ser escaneado).'};
    }
    if (ext === '.docx' || ext === '.odt') {
      const inner = ext === '.docx' ? 'word/document.xml' : 'content.xml';
      const xml = zipText(file, n => n === inner);
      if (xml) { const t = stripXml(xml); return {text: t.slice(0, limit), note: t.length > limit ? 'recortado' : ''}; }
      return {text: '', note: 'No se pudo leer el documento de Word.'};
    }
    if (ext === '.pptx') {
      const xml = zipText(file, n => /^ppt\/slides\/[^/]+\.xml$/.test(n));
      if (xml) { const t = stripXml(xml); return {text: t.slice(0, limit), note: ''}; }
      return {text: '', note: 'No se pudo leer la presentación.'};
    }
    if (ext === '.xlsx') {
      const strings = [...zipText(file, n => n === 'xl/sharedStrings.xml').matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(m => m[1]);
      const sheet = zipText(file, n => n === 'xl/worksheets/sheet1.xml');
      if (!sheet) return {text: '', note: 'No se pudo leer la hoja de cálculo.'};
      const rows = [];
      for (const row of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [...row[1].matchAll(/<c([^>]*)>(?:[\s\S]*?<v>([^<]*)<\/v>)?[\s\S]*?<\/c>/g)].map(c => /t="s"/.test(c[1]) ? (strings[Number(c[2])] || '') : (c[2] || ''));
        rows.push(cells.join('\t'));
        if (rows.length > 400) break;
      }
      const t = rows.join('\n');
      return {text: t.slice(0, limit), note: 'Primera hoja' + (t.length > limit ? ', recortada' : '')};
    }
    const buf = fs.readFileSync(file);
    if (!looksText(buf)) return {text: '', note: 'Archivo binario: Codex puede abrirlo desde su ruta.'};
    const t = buf.toString('utf8');
    return {text: t.slice(0, limit), note: t.length > limit ? 'recortado' : ''};
  } catch (e) {
    return {text: '', note: 'No se pudo leer: ' + e.message};
  }
}

/** Bloque de contexto para los prompts, dentro de un presupuesto de caracteres. */
function contextBlock(docs, budget) {
  if (!docs || !docs.length) return '';
  const per = Math.max(1500, Math.floor(budget / docs.length));
  return docs.map(d => {
    const head = '### Documento adjunto: ' + d.name + ' (ruta: ' + d.path + ')';
    if (!d.text) return head + '\n(' + (d.note || 'Sin texto extraído') + ' — ábrelo desde la ruta si lo necesitas.)';
    const body = d.text.length > per ? d.text.slice(0, per) + '\n… (recortado; el archivo completo está en la ruta indicada)' : d.text;
    return head + '\n' + body;
  }).join('\n\n');
}

function human(bytes) {
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
  return bytes + ' B';
}

module.exports = {kindOf, extract, contextBlock, human, IMAGE_MIME};
