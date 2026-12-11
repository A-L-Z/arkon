'use strict';
// 5.3: Escudo de seguridad, versiones actuales, diseño y proyectos de GitHub en línea.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const lib = n => require(path.join(__dirname, '..', '..', 'lib', n));
const sec = lib('secscan');
const versions = lib('versions');
const design = lib('design');
const {GitHub, validBase, validBranch, validFull} = lib('github');
const {RepoModel} = lib('ghfs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'arkon53-'));

test('escudo: detecta XSS, SQL armado, comandos, claves y criptografía débil', () => {
  const js = [
    'el.innerHTML = datos.nombre;',
    'el.innerHTML = "<b>fijo</b>";',
    'db.query(`SELECT * FROM users WHERE id = ${req.params.id}`);',
    'db.query("SELECT * FROM users WHERE id = $1", [id]);',
    'exec(`convert ${archivo} salida.png`);',
    'const apiKey = "sk-live-abcdefghijklmnop1234";',
    'const token = Math.random().toString(36);',
    'crypto.createHash("md5").update(pass);',
    'app.use(cors({origin: "*"}));',
    'localStorage.setItem("token", jwt);',
    'el.innerHTML = DOMPurify.sanitize(html);'
  ].join('\n');
  const f = sec.scanText('src/app.js', js);
  const rules = f.map(x => x.rule + ':' + x.line);
  assert.ok(rules.includes('xss-innerhtml:1'));
  assert.ok(!rules.includes('xss-innerhtml:2'), 'texto fijo no es XSS');
  assert.ok(rules.includes('sql-concat:3'));
  assert.ok(!rules.some(r => r.endsWith(':4')), 'consulta con parámetros está bien');
  assert.ok(rules.includes('cmd-inject:5'));
  assert.ok(rules.includes('secret:6'));
  assert.ok(rules.includes('weak-random:7'));
  assert.ok(rules.includes('weak-hash:8'));
  assert.ok(rules.includes('cors-any:9'));
  assert.ok(rules.includes('token-storage:10'));
  assert.ok(!rules.some(r => r.endsWith(':11')), 'DOMPurify es la forma correcta');
  assert.ok(!f.find(x => x.rule === 'secret').snippet.includes('abcdefghijklmnop'), 'el fragmento oculta la clave');
  // solo las líneas cambiadas
  assert.equal(sec.scanText('src/app.js', js, [[3, 3]]).length, 1);
});

test('escudo: Python y PHP; .env sin ignorar; reglas según el proyecto', () => {
  const py = sec.scanText('app.py', 'cur.execute(f"SELECT * FROM t WHERE id={uid}")\nsubprocess.run(cmd, shell=True)\nyaml.load(data)\napp.run(debug=True)\nrequests.get(u, verify=False)');
  assert.deepEqual(py.map(x => x.rule), ['py-sql', 'py-shell', 'py-deserialize', 'py-debug', 'py-tls']);
  assert.equal(sec.scanText('i.php', 'echo $_GET["q"];')[0].rule, 'php-xss');
  const root = tmp();
  fs.writeFileSync(path.join(root, '.env'), 'X=1');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({dependencies: {express: '4.0.0', pg: '8.0.0'}}));
  assert.equal(sec.projectChecks(root)[0].rule, 'env-not-ignored');
  fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules\n.env\n');
  assert.equal(sec.projectChecks(root).length, 0);
  const rules = sec.rulesFor(root);
  assert.match(rules, /parámetros/);
  assert.match(rules, /bcrypt/);
  assert.equal(sec.scanText('.env', 'TOKEN=abc123456789abc').length, 0, 'el .env no se revisa (ni se muestra)');
});

test('escudo: dependencias con fallas conocidas (OSV simulado)', async () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({dependencies: {lodash: '^4.17.15', react: '19.0.0'}}));
  fs.writeFileSync(path.join(root, 'requirements.txt'), 'Django==3.2.0\nrequests>=2\n');
  const deps = sec.dependencies(root);
  assert.deepEqual(deps.map(d => d.name + '@' + d.version), ['lodash@4.17.15', 'react@19.0.0', 'django@3.2.0']);
  const sent = [];
  const fetchJson = async (url, opts) => {
    sent.push({url, body: opts.body});
    if (url.endsWith('/v1/querybatch')) return {results: [{vulns: [{id: 'GHSA-xxxx'}]}, {}, {vulns: [{id: 'PYSEC-1'}]}]};
    if (url.includes('GHSA-xxxx')) return {summary: 'Prototype pollution', database_specific: {severity: 'HIGH'}, affected: [{ranges: [{events: [{introduced: '0'}, {fixed: '4.17.21'}]}]}]};
    return {summary: 'SQL injection', database_specific: {severity: 'MODERATE'}};
  };
  const out = await sec.checkDependencies(deps, {fetchJson});
  assert.equal(out.length, 2);
  assert.equal(out[0].vulns[0].fixed, '4.17.21');
  assert.equal(out[0].vulns[0].sev, 'alta');
  assert.ok(!sent[0].body.includes('require') && sent[0].body.includes('lodash'), 'solo nombres y versiones');
  assert.match(sec.fixPrompt([], out), /lodash@4\.17\.15[\s\S]*4\.17\.21/);
});

test('versiones: el prompt lleva las versiones exactas y marca lo obsoleto', () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({dependencies: {react: '^19.1.0', 'react-dom': '^19.1.0', moment: '2.29.0'}, devDependencies: {vite: '7.0.0', 'react-scripts': '5.0.0', tailwindcss: '4.1.0'}}));
  const p = versions.versionsPrompt(root);
  assert.match(p, /react 19\.1\.0/);
  assert.match(p, /vite 7\.0\.0/);
  assert.match(p, /moment → /);
  assert.match(p, /react-scripts → /);
  const v = versions.projectVersions(root);
  const f = versions.scanObsolete('src/main.jsx', 'import x from "y";\nReactDOM.render(<App />, root);\n', v);
  assert.equal(f.length, 1);
  assert.match(f[0].fix, /createRoot/);
  assert.equal(versions.scanObsolete('src/index.css', '@tailwind base;', v).length, 1);
  assert.equal(versions.scanObsolete('src/index.css', '@tailwind base;', [{name: 'tailwindcss', version: '3.4.0'}]).length, 0, 'en Tailwind 3 está bien');
});

test('diseño: dirección del proyecto y calificación de la página', () => {
  const root = tmp();
  const file = design.build(root, {direction: 'calido', audience: 'mujeres emprendedoras', references: 'aesop.com', name: 'credi'});
  const md = fs.readFileSync(file, 'utf8');
  assert.match(md, /Cálido y cercano/);
  assert.match(md, /mujeres emprendedoras/);
  assert.match(md, /#D9622B/);
  assert.match(design.designPrompt(root), /DIRECCIÓN DE DISEÑO DEL PROYECTO/);
  assert.match(design.designPrompt(tmp()), /Inter/);
  const sloppy = {fonts: {Inter: 30}, headFonts: {Inter: 5}, colors: {}, gradients: 3, purple: 2, glow: 3, lowContrast: [{el: 'p.muted', ratio: 2.8, text: 'x'}], smallText: 0, smallTargets: [], cards: ['div.features'], emoji: ['h3'], noAlt: 2, h1: 2, skips: 0, radii: {}};
  const mobile = {...sloppy, smallTargets: [{el: 'a.nav', w: 30, h: 20}], lowContrast: []};
  const bad = design.score(sloppy, mobile);
  assert.ok(bad.score < 40, 'calificación baja: ' + bad.score);
  assert.ok(bad.issues.some(i => /morados/.test(i.title)));
  assert.ok(bad.issues.some(i => /tarjetas iguales/.test(i.title)));
  assert.ok(bad.issues.some(i => /pequeños en móvil/.test(i.title)));
  const good = design.score({fonts: {'Source Serif 4': 20}, headFonts: {Fraunces: 4}, colors: {}, gradients: 0, purple: 0, glow: 0, lowContrast: [], smallText: 0, smallTargets: [], cards: [], emoji: [], noAlt: 0, h1: 1, skips: 0, radii: {'4px': 3}}, {smallTargets: [], lowContrast: [], smallText: 0});
  assert.equal(good.score, 100);
});

// ---------- GitHub simulado ----------
function fakeGitHub() {
  const sha = b => crypto.createHash('sha1').update(b).digest('hex');
  const blobs = {}, trees = {}, commits = {};
  const files = {'README.md': 'Hola\n', 'src/app.js': 'const a = 1;\n', 'src/util/x.js': 'x\n'};
  const mkTree = (map) => { const entries = Object.entries(map).map(([p, c]) => { const s = sha(c); blobs[s] = c; return {path: p, type: 'blob', sha: s, size: c.length, mode: '100644'}; }); const t = sha(JSON.stringify(entries)); trees[t] = map; return t; };
  const c0 = 'c'.repeat(40); commits[c0] = {tree: mkTree(files)};
  const refs = {main: c0};
  const log = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', d => b += d); req.on('end', () => {
      log.push(req.method + ' ' + req.url + ' ' + (req.headers.authorization || ''));
      const j = b ? JSON.parse(b) : null;
      const send = (code, o) => { res.statusCode = code; res.end(JSON.stringify(o)); };
      if (req.headers.authorization !== 'Bearer tok_123456789012345678901') return send(401, {message: 'Bad credentials'});
      let m;
      if (req.url === '/user') return send(200, {login: 'A-L-Z'});
      if (req.url.startsWith('/user/repos')) return send(200, [{full_name: 'A-L-Z/web', name: 'web', owner: {login: 'A-L-Z', type: 'User'}, private: true, default_branch: 'main', permissions: {push: true}, pushed_at: '2026-12-01T00:00:00Z'}, {full_name: 'empresa/api', name: 'api', owner: {login: 'empresa', type: 'Organization'}, private: true, default_branch: 'main', permissions: {push: false}}]);
      if ((m = /\/git\/ref\/heads\/(.+)$/.exec(req.url))) return refs[m[1]] ? send(200, {object: {sha: refs[m[1]]}}) : send(404, {message: 'Not Found'});
      if ((m = /\/git\/commits\/(\w+)$/.exec(req.url))) return send(200, {tree: {sha: commits[m[1]].tree}});
      if ((m = /\/git\/trees\/(\w+)\?recursive=1$/.exec(req.url))) {
        const map = trees[m[1]]; const dirs = new Set();
        for (const p of Object.keys(map)) { const parts = p.split('/'); for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/')); }
        return send(200, {tree: [...[...dirs].map(d => ({path: d, type: 'tree', sha: sha(d)})), ...Object.entries(map).map(([p, c]) => ({path: p, type: 'blob', sha: sha(c), size: c.length, mode: '100644'}))]});
      }
      if ((m = /\/git\/blobs\/(\w+)$/.exec(req.url)) && req.method === 'GET') return send(200, {content: Buffer.from(blobs[m[1]]).toString('base64'), encoding: 'base64'});
      if (req.url.endsWith('/git/blobs') && req.method === 'POST') { const c = Buffer.from(j.content, 'base64').toString(); const s = sha(c); blobs[s] = c; return send(201, {sha: s}); }
      if (req.url.endsWith('/git/trees') && req.method === 'POST') {
        const base = Object.entries(commits).find(([, v]) => v.tree === j.base_tree); const map = {...trees[j.base_tree]};
        for (const e of j.tree) { if (e.sha === null) delete map[e.path]; else map[e.path] = blobs[e.sha]; }
        return send(201, {sha: mkTree(map), base: !!base});
      }
      if (req.url.endsWith('/git/commits') && req.method === 'POST') { const s = sha(JSON.stringify(j) + Math.random()); commits[s] = {tree: j.tree, parents: j.parents, message: j.message}; return send(201, {sha: s}); }
      if ((m = /\/git\/refs\/heads\/(.+)$/.exec(req.url)) && req.method === 'PATCH') {
        if (commits[j.sha].parents[0] !== refs[m[1]]) return send(422, {message: 'Update is not a fast forward'});
        refs[m[1]] = j.sha; return send(200, {});
      }
      if (req.url.endsWith('/git/refs') && req.method === 'POST') { refs[j.ref.replace('refs/heads/', '')] = j.sha; return send(201, {}); }
      if ((m = /\/compare\/(\w+)\.\.\.(\w+)$/.exec(req.url))) {
        const a = trees[commits[m[1]].tree], z = trees[commits[m[2]].tree];
        return send(200, {files: [...new Set([...Object.keys(a), ...Object.keys(z)])].filter(p => a[p] !== z[p]).map(filename => ({filename}))});
      }
      if (req.url.endsWith('/pulls')) return send(201, {html_url: 'https://github.com/x/pull/1'});
      send(404, {message: 'Not Found ' + req.url});
    });
  });
  return {srv, refs, commits, trees, log, files: () => trees[commits[refs.main].tree], push: (p, c) => { const map = {...trees[commits[refs.main].tree], [p]: c}; const s = 'd'.repeat(40); commits[s] = {tree: mkTree(map), parents: [refs.main]}; refs.main = s; }};
}

test('github: solo habla con la API de GitHub y valida nombres', () => {
  assert.throws(() => validBase('https://evil.com'));
  assert.equal(validBase(), 'https://api.github.com');
  assert.ok(validBranch('arkon/2026-12-10-x1'));
  assert.ok(!validBranch('../main') && !validBranch('a..b') && !validBranch('-x y'));
  assert.ok(validFull('A-L-Z/arkon') && !validFull('a/b/c') && !validFull('../x'));
});

test('github en línea: leer, editar, subir con un commit, rama nueva y montarse sobre cambios ajenos', async () => {
  const gh = fakeGitHub();
  await new Promise(r => gh.srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + gh.srv.address().port;
  try {
    const api = new GitHub('tok_123456789012345678901', {base});
    const repos = await api.repos();
    assert.deepEqual(repos.map(r => r.full + ':' + r.canPush), ['A-L-Z/web:true', 'empresa/api:false']);
    const store = path.join(tmp(), 'pend.json');
    const m = new RepoModel(api, 'A-L-Z', 'web', 'main', {store});
    await m.load();
    assert.deepEqual(m.list(''), [['src', 'dir'], ['README.md', 'file']]);
    assert.equal((await m.read('src/app.js')).toString(), 'const a = 1;\n');
    m.write('src/app.js', 'const a = 2;\n');
    m.write('src/nuevo.js', 'nuevo\n');
    m.remove('src/util');
    assert.deepEqual(m.changes().map(c => c.status + ' ' + c.path), ['M src/app.js', 'A src/nuevo.js', 'D src/util/x.js']);
    assert.deepEqual(m.list('src'), [['app.js', 'file'], ['nuevo.js', 'file']]);
    // los cambios sobreviven a recargar la ventana
    const again = new RepoModel(api, 'A-L-Z', 'web', 'main', {store});
    await again.load();
    assert.equal(again.changes().length, 3);
    // volver a dejarlo igual deja de ser cambio
    m.write('src/app.js', 'const a = 1;\n');
    assert.equal(m.changes().length, 2);
    m.write('src/app.js', 'const a = 2;\n');
    // alguien más sube otro archivo mientras tanto → Arkon se monta encima
    gh.push('OTRO.md', 'de otra persona\n');
    const res = await m.commit({message: 'Cambios'});
    assert.equal(res.files, 3);
    const now = gh.files();
    assert.equal(now['src/app.js'], 'const a = 2;\n');
    assert.equal(now['OTRO.md'], 'de otra persona\n', 'no se pierden los cambios ajenos');
    assert.ok(!('src/util/x.js' in now));
    assert.equal(m.changes().length, 0);
    assert.ok(!fs.existsSync(store), 'sin cambios pendientes no queda nada guardado');
    // conflicto: alguien tocó el mismo archivo
    m.write('README.md', 'mío\n');
    gh.push('README.md', 'suyo\n');
    await assert.rejects(m.commit({message: 'x'}), /mismos archivos: README\.md/);
    assert.equal(m.changes().length, 1, 'tus cambios siguen guardados');
    // a una rama nueva
    const r2 = await m.commit({message: 'en rama', newBranch: 'arkon/prueba'});
    assert.equal(r2.branch, 'arkon/prueba');
    assert.ok(gh.refs['arkon/prueba']);
    assert.ok(gh.log.every(l => !/Bearer/.test(l) || l.endsWith('Bearer tok_123456789012345678901')));
    // rutas peligrosas
    assert.throws(() => m.write('../fuera.js', 'x'));
    assert.throws(() => m.write('.git/hooks/pre-commit', 'x'));
  } finally { gh.srv.close(); }
});
