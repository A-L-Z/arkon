'use strict';
// Texto de un PDF con PDF.js (incluido en Arkon): Mac y Windows no traen pdftotext.
const fs = require('fs');
const path = require('path');
const {pathToFileURL} = require('url');

/** Texto del PDF, hasta `limit` caracteres. Vacío si es un escaneo. */
async function text(file, limit = 60000) {
  const pdfjs = await import(pathToFileURL(path.join(__dirname, 'vendor', 'pdfjs.mjs')).href);
  const task = pdfjs.getDocument({data: new Uint8Array(fs.readFileSync(file)), isEvalSupported: false, useSystemFonts: true, verbosity: 0});
  try {
    const doc = await task.promise;
    let out = '';
    for (let n = 1; n <= doc.numPages && out.length <= limit; n++) {
      const page = await doc.getPage(n);
      const c = await page.getTextContent();
      let y = null, line = '';
      for (const i of c.items) {
        if (typeof i.str !== 'string') continue;
        if (y !== null && i.transform && Math.abs(i.transform[5] - y) > 2 && line) { out += line + '\n'; line = ''; }
        line += i.str;
        if (i.transform) y = i.transform[5];
        if (i.hasEOL) { out += line + '\n'; line = ''; y = null; }
      }
      out += line + '\n\n';
      page.cleanup();
    }
    return out.trim();
  } finally { await task.destroy().catch(() => {}); }
}

module.exports = {text};
