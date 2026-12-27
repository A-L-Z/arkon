'use strict';
// Ojos: el navegador que ya existe en la computadora toma las capturas, también con espacios y acentos en la ruta.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const eyes = require('../../lib/eyes');

test('ojos: captura una página del proyecto y anota sus errores', async t => {
  const browser = eyes.findBrowser();
  if (!browser) return t.skip('sin navegador');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon ojos ñ #'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><h1>Hola</h1><script>console.error("fallo de prueba")</script>');
  const t0 = Date.now();
  const r = await eyes.capture({url: eyes.pickTarget(dir, []).url, outDir: path.join(dir, 'capturas'), views: ['escritorio', 'movil']});
  t.diagnostic(path.basename(browser) + ': ' + (Date.now() - t0) + ' ms');
  assert.equal(r.shots.length, 2);
  assert.ok(r.shots.every(s => fs.statSync(s.file).size > 1000));
  assert.ok(r.issues.some(i => /fallo de prueba/.test(i.text)));
});
