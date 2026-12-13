'use strict';
// Plantillas de proyecto: archivos mínimos y limpios, sin descargar nada (las dependencias se instalan después).
const fs = require('fs');
const path = require('path');

const PY = process.platform === 'win32' ? 'python' : 'python3';
const VENV = process.platform === 'win32'
  ? 'python -m venv .venv && .venv\\Scripts\\pip install -r requirements.txt && '
  : 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && ';

const LIST = [
  {id: 'landing', label: 'Página web sencilla (HTML, CSS y JavaScript)', detail: 'Landing lista para editar y publicar en GitHub Pages. No necesita instalar nada.', run: null},
  {id: 'vite-react', label: 'Web con React y Vite', detail: 'Aplicación web moderna con recarga instantánea.', run: 'npm install && npm run dev'},
  {id: 'next', label: 'Next.js', detail: 'Webs con varias páginas, SEO y API, lista para Vercel.', run: 'npm install && npm run dev'},
  {id: 'express', label: 'API con Node y Express', detail: 'Servidor con rutas JSON, listo para Railway.', run: 'npm install && npm run dev'},
  {id: 'fastapi', label: 'API con Python y FastAPI', detail: 'API con documentación automática en /docs.', run: VENV + '.venv/bin/uvicorn main:app --reload', runWin: VENV + '.venv\\Scripts\\uvicorn main:app --reload'},
  {id: 'python', label: 'Programa de Python', detail: 'Script de terminal con estructura y pruebas.', run: PY + ' main.py'}
];

const GITIGNORE = 'node_modules/\ndist/\nbuild/\n.next/\n.venv/\n__pycache__/\n.env\n.env.*\n!.env.example\n.DS_Store\n';

function files(id, name) {
  const title = name.replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const pkg = (deps, dev, scripts, extra = {}) => JSON.stringify({name: name.toLowerCase(), version: '0.1.0', private: true, ...extra, scripts, dependencies: deps, devDependencies: dev}, null, 2) + '\n';
  switch (id) {
    case 'landing': return {
      'index.html': `<!doctype html>\n<html lang="es">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${title}</title>\n  <link rel="stylesheet" href="styles.css">\n</head>\n<body>\n  <header class="top">\n    <span class="logo">${title}</span>\n    <nav><a href="#que">Qué es</a><a href="#contacto">Contacto</a></nav>\n  </header>\n  <main>\n    <section class="hero">\n      <h1>${title}</h1>\n      <p>Una frase clara sobre lo que ofreces y para quién.</p>\n      <a class="btn" href="#contacto">Empezar</a>\n    </section>\n    <section id="que" class="grid">\n      <article><h2>Rápido</h2><p>Explica el primer beneficio.</p></article>\n      <article><h2>Simple</h2><p>Explica el segundo beneficio.</p></article>\n      <article><h2>Confiable</h2><p>Explica el tercer beneficio.</p></article>\n    </section>\n    <section id="contacto" class="contact">\n      <h2>Contacto</h2>\n      <form id="form"><input name="email" type="email" placeholder="tu@correo.com" required><button class="btn">Enviar</button></form>\n      <p id="ok" hidden>¡Gracias! Te escribiremos pronto.</p>\n    </section>\n  </main>\n  <footer>© ${new Date().getFullYear()} ${title}</footer>\n  <script src="script.js"></script>\n</body>\n</html>\n`,
      'styles.css': `*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#18181b;background:#fafafa;line-height:1.6}\n.top{display:flex;justify-content:space-between;align-items:center;max-width:1040px;margin:0 auto;padding:20px}\n.logo{font-weight:700}nav a{margin-left:20px;color:inherit;text-decoration:none}\nmain{max-width:1040px;margin:0 auto;padding:0 20px}\n.hero{padding:96px 0 72px}.hero h1{font-size:clamp(2.2rem,6vw,3.6rem);line-height:1.1;margin:0 0 16px}.hero p{font-size:1.2rem;color:#52525b;max-width:560px}\n.btn{display:inline-block;margin-top:16px;padding:12px 20px;border:0;border-radius:8px;background:#18181b;color:#fff;text-decoration:none;font:inherit;cursor:pointer}\n.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:20px;padding:40px 0}\n.grid article{padding:24px;border:1px solid #e4e4e7;border-radius:12px;background:#fff}\n.contact{padding:56px 0}.contact form{display:flex;gap:8px;flex-wrap:wrap}.contact input{flex:1;min-width:220px;padding:12px;border:1px solid #d4d4d8;border-radius:8px;font:inherit}\nfooter{text-align:center;padding:40px 20px;color:#71717a}\n`,
      'script.js': `document.getElementById('form').addEventListener('submit', e => {\n  e.preventDefault();\n  e.target.hidden = true;\n  document.getElementById('ok').hidden = false;\n});\n`};
    case 'vite-react': return {
      'package.json': pkg({react: 'latest', 'react-dom': 'latest'}, {vite: 'latest', '@vitejs/plugin-react': 'latest'}, {dev: 'vite', build: 'vite build', preview: 'vite preview'}, {type: 'module'}),
      'vite.config.js': `import {defineConfig} from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({plugins: [react()]});\n`,
      'index.html': `<!doctype html>\n<html lang="es">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>\n<body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body>\n</html>\n`,
      'src/main.jsx': `import {StrictMode} from 'react';\nimport {createRoot} from 'react-dom/client';\nimport App from './App.jsx';\nimport './index.css';\n\ncreateRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);\n`,
      'src/App.jsx': `import {useState} from 'react';\n\nexport default function App() {\n  const [count, setCount] = useState(0);\n  return (\n    <main>\n      <h1>${title}</h1>\n      <p>Edita <code>src/App.jsx</code> o pídele cambios a Arkon.</p>\n      <button onClick={() => setCount(c => c + 1)}>Clics: {count}</button>\n    </main>\n  );\n}\n`,
      'src/index.css': `body{margin:0;font-family:system-ui,sans-serif;background:#fafafa;color:#18181b}main{max-width:720px;margin:0 auto;padding:80px 20px}button{padding:10px 16px;border:0;border-radius:8px;background:#18181b;color:#fff;font:inherit;cursor:pointer}\n`};
    case 'next': return {
      'package.json': pkg({next: 'latest', react: 'latest', 'react-dom': 'latest'}, {}, {dev: 'next dev', build: 'next build', start: 'next start'}),
      'app/layout.js': `import './globals.css';\n\nexport const metadata = {title: '${title}', description: 'Creado con Arkon'};\n\nexport default function RootLayout({children}) {\n  return <html lang="es"><body>{children}</body></html>;\n}\n`,
      'app/page.js': `export default function Home() {\n  return (\n    <main>\n      <h1>${title}</h1>\n      <p>Edita <code>app/page.js</code> o pídele cambios a Arkon.</p>\n    </main>\n  );\n}\n`,
      'app/api/hola/route.js': `export function GET() {\n  return Response.json({mensaje: 'Hola desde la API'});\n}\n`,
      'app/globals.css': `body{margin:0;font-family:system-ui,sans-serif;background:#fafafa;color:#18181b}main{max-width:720px;margin:0 auto;padding:80px 20px}\n`};
    case 'express': return {
      'package.json': pkg({express: 'latest'}, {}, {dev: 'node --watch server.js', start: 'node server.js', test: 'node --test'}, {type: 'module'}),
      'server.js': `import express from 'express';\n\nconst app = express();\napp.use(express.json());\n\nconst tareas = [];\n\napp.get('/api/tareas', (req, res) => res.json(tareas));\napp.post('/api/tareas', (req, res) => {\n  const texto = String(req.body?.texto || '').trim();\n  if (!texto) return res.status(400).json({error: 'Falta el texto'});\n  const tarea = {id: tareas.length + 1, texto};\n  tareas.push(tarea);\n  res.status(201).json(tarea);\n});\n\nconst port = process.env.PORT || 3000;\napp.listen(port, () => console.log('API en http://localhost:' + port));\n`,
      '.env.example': 'PORT=3000\n'};
    case 'fastapi': return {
      'requirements.txt': 'fastapi\nuvicorn[standard]\npytest\nhttpx\n',
      'main.py': `from fastapi import FastAPI, HTTPException\nfrom pydantic import BaseModel\n\napp = FastAPI(title="${title}")\n\nclass Tarea(BaseModel):\n    texto: str\n\ntareas: list[dict] = []\n\n@app.get("/api/tareas")\ndef listar():\n    return tareas\n\n@app.post("/api/tareas", status_code=201)\ndef crear(t: Tarea):\n    if not t.texto.strip():\n        raise HTTPException(400, "Falta el texto")\n    tarea = {"id": len(tareas) + 1, "texto": t.texto}\n    tareas.append(tarea)\n    return tarea\n`,
      'test_main.py': `from fastapi.testclient import TestClient\nfrom main import app\n\nclient = TestClient(app)\n\ndef test_crear_y_listar():\n    r = client.post("/api/tareas", json={"texto": "hola"})\n    assert r.status_code == 201\n    assert client.get("/api/tareas").json()[-1]["texto"] == "hola"\n`};
    case 'python': return {
      'main.py': `"""${title}: punto de entrada."""\n\n\ndef saludar(nombre: str) -> str:\n    return f"Hola, {nombre}"\n\n\ndef main() -> None:\n    print(saludar("mundo"))\n\n\nif __name__ == "__main__":\n    main()\n`,
      'test_main.py': `from main import saludar\n\n\ndef test_saludar():\n    assert saludar("Ana") == "Hola, Ana"\n`,
      'requirements.txt': 'pytest\n'};
  }
  throw new Error('Plantilla desconocida: ' + id);
}

/** Todos los archivos del proyecto nuevo (plantilla + .gitignore + README). id vacío = solo README y .gitignore. */
function allFiles(id, name) {
  const f = id ? files(id, name) : {};
  f['.gitignore'] = GITIGNORE;
  f['README.md'] = '# ' + name + '\n\n' + (id ? 'Creado con Arkon (' + (LIST.find(x => x.id === id) || {}).label + ').' : 'Creado con Arkon.') + '\n';
  return f;
}

function create(id, dir, name) {
  if (fs.existsSync(dir)) throw new Error('La carpeta ya existe.');
  const f = allFiles(id, name);
  for (const [rel, content] of Object.entries(f)) {
    const full = path.join(dir, rel);
    fs.mkdirSync(path.dirname(full), {recursive: true});
    fs.writeFileSync(full, content);
  }
  return Object.keys(f);
}

module.exports = {LIST, create, files, allFiles};
