'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tl = require('../../lib/sectools');

test('herramientas: lee Semgrep, Gitleaks (sin guardar la clave) y OSV-Scanner', () => {
  const sg = tl.parseSemgrep(JSON.stringify({results: [{check_id: 'a.b.sqli', path: '/p/src/db.js', start: {line: 9}, extra: {message: 'SQL injection', severity: 'WARNING', lines: 'const k = "sk-live-abcdefghijklmnop1234"', metadata: {impact: 'MEDIUM', cwe: ['CWE-89']}}}]}), '/p');
  assert.deepEqual([sg[0].file, sg[0].line, sg[0].sev, sg[0].source], ['src/db.js', 9, 'media', 'Semgrep']);
  assert.ok(!sg[0].snippet.includes('abcdefghijklmnop'));
  const secret = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  const gl = tl.parseGitleaks(JSON.stringify([{RuleID: 'aws', File: 'a.js', StartLine: 2, Commit: 'abc1234', Secret: secret, Match: secret}, {RuleID: 'aws', File: 'a.js', StartLine: 2, Commit: 'def', Secret: secret}]), '/p');
  assert.equal(gl.length, 1);
  assert.ok(!JSON.stringify(gl).includes(secret));
  const osv = tl.parseOsvScanner(JSON.stringify({results: [{source: {path: '/p/package-lock.json'}, packages: [{package: {name: 'x', version: '1.0.0', ecosystem: 'npm'}, vulnerabilities: [{id: 'GHSA-1', database_specific: {severity: 'HIGH'}, affected: [{ranges: [{events: [{fixed: '1.2.0'}]}]}]}]}]}]}), '/p');
  assert.deepEqual([osv[0].name, osv[0].vulns[0].fixed, osv[0].vulns[0].sev, osv[0].file], ['x', '1.2.0', 'alta', 'package-lock.json']);
});

test('auditoría con IA: elige lo delicado, oculta claves y descarta lo inventado', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon54-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/auth.js'), 'const secret = "sk-live-abcdefghijklmnop1234";\napp.post("/login", (req, res) => { if (req.body.password) {} });\n');
  fs.writeFileSync(path.join(root, 'src/colores.js'), 'export const azul = "#00f";\n');
  const files = tl.sensitiveFiles(root, ['src/auth.js', 'src/colores.js']);
  assert.deepEqual(files.map(f => f.file), ['src/auth.js']);
  const prompt = tl.aiPrompt(files, {});
  assert.match(prompt, /1: const secret/);
  assert.ok(!prompt.includes('abcdefghijklmnop'));
  const out = tl.parseAi('```json\n{"hallazgos":[{"archivo":"src/auth.js","linea":2,"gravedad":"alta","titulo":"Sin límite de intentos","arreglo":"Agrega rate limit"},{"archivo":"otro.js","linea":1,"titulo":"x"}]}\n```', files);
  assert.equal(out.length, 1);
  assert.equal(out[0].source, 'IA');
  const md = tl.report({project: 'p', date: '2026-12-12', findings: out, deps: [], tools: [{label: 'Semgrep', status: 'missing'}], ai: 1});
  assert.match(md, /Grave \| 1/);
  assert.match(md, /Sin límite de intentos/);
  assert.match(md, /no instalada/);
  assert.equal(tl.merge([[{file: 'a', line: 1, title: 'Clave', rule: 'secret'}], [{file: 'a', line: 1, title: 'otra cosa', rule: 'gitleaks:x'}]]).length, 1);
});
