'use strict';
// 6.1: reportar un problema sin datos personales, paquetes .deb/.rpm y diagramas en el chat.
const test = require('node:test');
const assert = require('node:assert');
const report = require('../../lib/report');
const up = require('../../lib/update');
const D = require('../../media/diagram.js');

test('el informe no lleva claves, usuario, correo, rutas personales ni IPs', () => {
  const who = {home: '/home/alejandro', user: 'alejandro'};
  const body = report.build({
    what: 'Se trabó al publicar. Mi correo es yo@ejemplo.com',
    version: '6.1.0', editor: 'Arkon', platform: 'linux', arch: 'arm64', motor: true,
    agents: {claude: true, codex: false}, settings: {flujo: 'team'},
    errors: ['Error en /home/alejandro/Proyectos/web/app.js con token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 desde 192.168.1.20 (usuario alejandro)'],
    log: 'conectado a http://user:superclave@servidor.com'
  }, who);
  assert.ok(!/alejandro/i.test(body), 'sin nombre de usuario');
  assert.ok(!/ghp_/.test(body), 'sin tokens');
  assert.ok(!/yo@ejemplo\.com/.test(body), 'sin correos');
  assert.ok(!/192\.168\.1\.20/.test(body), 'sin IPs');
  assert.ok(!/superclave/.test(body), 'sin contraseñas en direcciones');
  assert.ok(/~\/Proyectos\/web\/app\.js/.test(body), 'las rutas quedan relativas a tu carpeta (~)');
  assert.ok(/Motor en segundo plano: sí/.test(body) && /claude ✓/.test(body) && /codex ✗/.test(body));
  const url = report.issueUrl('Se trabó al publicar <script>');
  assert.ok(url.startsWith('https://github.com/A-L-Z/arkon/issues/new?'));
  assert.ok(!/%3Cscript/i.test(url), 'el título va limpio');
  assert.ok(url.length < 600, 'el informe completo va por el portapapeles, no en la dirección');
});

test('editor instalado con .deb/.rpm: paquete correcto y comando a confirmar', () => {
  const A = [{name: 'Arkon-Linux-x64.deb'}, {name: 'arkon_6.1.0_amd64.deb'}, {name: 'Arkon-Linux-arm64.deb'}, {name: 'Arkon-Linux-x64.rpm'}, {name: 'Arkon-Linux-x64.tar.gz'}];
  assert.strictEqual(up.packageAssetFor(A, 'deb', 'x64').name, 'Arkon-Linux-x64.deb');
  assert.strictEqual(up.packageAssetFor(A, 'deb', 'arm64').name, 'Arkon-Linux-arm64.deb');
  assert.strictEqual(up.packageAssetFor(A, 'rpm', 'x64').name, 'Arkon-Linux-x64.rpm');
  assert.strictEqual(up.packageAssetFor(A, 'rpm', 'arm64'), null);
  assert.strictEqual(up.editorAssetFor(A, 'linux', 'x64').name, 'Arkon-Linux-x64.tar.gz', 'también reconoce los nombres estables');
  assert.strictEqual(up.packageCommand('deb', "/tmp/a'b.deb"), "sudo apt install '/tmp/a'\\''b.deb'");
  assert.strictEqual(up.packageCommand('rpm', '/tmp/x.rpm', {dnf: true}), "sudo dnf install '/tmp/x.rpm'");
  assert.strictEqual(up.packageCommand('rpm', '/tmp/x.rpm', {zypper: true}), "sudo zypper install '/tmp/x.rpm'");
});

test('diagramas de flujo de Mermaid: nodos, formas, flechas con texto y cadenas', () => {
  const g = D.parse('flowchart LR\n  A[Usuario] -->|pide| B{¿Hay sesión?}\n  B -- sí --> C(Panel)\n  B -->|no| D[Login] --> C\n  C -.-> E((Fin))\n  classDef x fill:#f00\n');
  assert.strictEqual(g.dir, 'LR');
  assert.deepStrictEqual(g.nodes.map(n => n.id + ':' + n.shape), ['A:rect', 'B:diamond', 'C:round', 'D:rect', 'E:circle']);
  assert.deepStrictEqual(g.edges.map(e => e.from + '>' + e.to + (e.label ? '(' + e.label + ')' : '') + (e.dashed ? '~' : '')), ['A>B(pide)', 'B>C(sí)', 'B>D(no)', 'D>C', 'C>E~']);
  const L = D.layout(g);
  assert.ok(L.pos.get('A').x < L.pos.get('B').x && L.pos.get('B').x < L.pos.get('C').x, 'de izquierda a derecha por capas');
  assert.strictEqual(D.parse('sequenceDiagram\nA->>B: hola'), null, 'lo que no es de flujo se queda como código');
  const cyc = D.parse('graph TD;A-->B;B-->C;C-->A');
  assert.strictEqual(cyc.edges.length, 3);
  assert.ok(D.layout(cyc).height > 0, 'los ciclos no traban el dibujo');
  assert.strictEqual(D.parse('graph TD\nA["Hola [mundo]"] --> B').nodes[0].label, 'Hola [mundo]');
});
