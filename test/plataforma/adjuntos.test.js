'use strict';
// Los adjuntos se leen sin programas externos (pdftotext y unzip no vienen en Windows ni, el primero, en Mac).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const DIR = path.join(__dirname, 'adjuntos');
// Sin PATH: ningún programa externo puede ayudar
for (const k of Object.keys(process.env)) if (k.toUpperCase() === 'PATH') process.env[k] = path.join(DIR, 'nada');
const {buildEnv} = require('../../lib/util');
for (const k of Object.keys(buildEnv())) if (k.toUpperCase() === 'PATH') buildEnv()[k] = path.join(DIR, 'nada');
const docs = require('../../lib/docs');
const zip = require('../../lib/zip');
const read = async n => { const r = await docs.extract(path.join(DIR, n)); assert.ok(r.text, n + ': ' + r.note); return r.text; };

test('PDF', async () => assert.match(await read('requisitos.pdf'), /enviar recibos por correo/));
test('Word', async () => assert.match(await read('manual.docx'), /se pagan semanalmente/));
test('Excel', async () => assert.equal(await read('hoja.xlsx'), 'Producto\t10\nAzúcar\t25'));
test('PowerPoint, con las diapositivas en orden', async () => assert.match(await read('presentacion.pptx'), /^Diapositiva dos\s+Diapositiva diez$/));
test('un archivo dañado no rompe el chat', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-adj-')), 'roto.docx');
  fs.writeFileSync(f, 'esto no es un zip');
  const r = await docs.extract(f);
  assert.equal(r.text, ''); assert.ok(r.note);
});
test('skills en .zip: se extraen, y nunca fuera de su carpeta', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-zip-')), d = path.join(base, 'dentro');
  zip.extractAll(path.join(DIR, 'skill.zip'), d);
  assert.match(fs.readFileSync(path.join(d, 'mi-skill', 'SKILL.md'), 'utf8'), /prueba-zip/);
  assert.throws(() => zip.extractAll(path.join(DIR, 'malo.zip'), d), /fuera de su carpeta/);
  assert.equal(fs.existsSync(path.join(base, 'fuera.txt')), false);
});
