#!/usr/bin/env node
'use strict';
// Abre la app Arkon ya instalada y la usa como lo haría una persona: inicia sesión con GitHub,
// pide un cambio en el chat (con un Codex falso) y arranca y detiene el servidor del proyecto.
// Termina con código 1 si algo falla.
// Uso: node test/plataforma/app.js <ejecutable> <carpeta de resultados>    (requiere playwright-core)
const {spawn} = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {chromium} = require('playwright-core');

const [exe, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, {recursive: true});
const PORT = 9333;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-app-'));
const PUERTO = 5197;
const proj = path.join(home, 'mi proyecto'); fs.mkdirSync(proj); fs.writeFileSync(path.join(proj, 'index.html'), '<h1>Hola</h1>\n');
fs.writeFileSync(path.join(proj, 'server.js'), 'require("http").createServer((q, r) => r.end("hola")).listen(' + PUERTO + ', () => console.log("listo"));\n');
fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({name: 'proyecto', scripts: {dev: 'node server.js'}}));
for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=T', '-c', 'user.email=t@t', 'commit', '-qm', 'inicio']]) require('child_process').execFileSync('git', a, {cwd: proj});
// Codex falso, instalado como lo deja npm: un .cmd en Windows y un script con #! en Mac y Linux
const bin = path.join(home, 'mis programas'); fs.mkdirSync(bin);
const codexJs = `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2);
if (a[0] === '--version') { console.log('codex-cli 0.60'); process.exit(); }
if (a[0] === 'login') { console.log('Logged in using ChatGPT'); process.exit(); }
const pedido = fs.readFileSync(0, 'utf8');
fs.writeFileSync('index.html', '<h1>Cambiado por Codex</h1>\\n' + (pedido.includes('título') ? '<!-- pedido completo -->\\n' : ''));
const i = a.indexOf('--output-last-message'); const texto = '**Hecho**: título cambiado en index.html.';
if (i >= 0) fs.writeFileSync(a[i + 1], texto); else console.log(texto);
`;
const codex = path.join(bin, process.platform === 'win32' ? 'codex.cmd' : 'codex');
if (process.platform === 'win32') { fs.writeFileSync(path.join(bin, 'codex.js'), codexJs); fs.writeFileSync(codex, '@node "%~dp0codex.js" %*\r\n'); }
else fs.writeFileSync(codex, codexJs, {mode: 0o755});
const data = path.join(home, 'datos');
// Los diálogos del sistema no se pueden leer desde aquí: se piden los del propio editor
fs.mkdirSync(path.join(data, 'User'), {recursive: true});
fs.writeFileSync(path.join(data, 'User', 'settings.json'), JSON.stringify({'window.dialogStyle': 'custom', 'duoAI.codexCommand': codex, 'duoAI.flowMode': 'direct', 'duoAI.smallTaskAgent': 'codex', 'duoAI.visualCheck': 'off', 'duoAI.verifyCommand': 'off', 'duoAI.openProjectInEditor': 'never'}));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fallas = 0;
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); if (s.startsWith('FALLA')) fallas++; console.log(s); fs.appendFileSync(path.join(outDir, 'registro.txt'), s + '\n'); };
let shotN = 0, page;
const shot = async name => { try { await page.screenshot({path: path.join(outDir, String(++shotN).padStart(2, '0') + '-' + name + '.png'), timeout: 15000}); } catch (e) { log('sin captura', name, e.message.slice(0, 100)); } };
const allText = async () => { const out = []; for (const f of page.frames()) { try { const t = await f.evaluate(() => document.body ? document.body.innerText : ''); if (t.trim()) out.push(t.trim()); } catch {} } return out.join('\n----\n'); };
const findButton = async re => { for (const f of page.frames()) { try { const b = f.locator('button, a.monaco-button, .monaco-button, [role=button]').filter({hasText: re}).first(); if (await b.count() && await b.isVisible()) return b; } catch {} } return null; };
const waitButton = async (re, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const b = await findButton(re); if (b) return b; await sleep(500); } return null; };
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('.notification-toast, .monaco-dialog-box')].map(e => e.innerText.replace(/\s+/g, ' ').replace(/[A-Z0-9]{4}-[A-Z0-9]{4}/g, 'XXXX-XXXX')));
const command = async title => { await page.keyboard.press('F1'); await sleep(800); await page.keyboard.type(title, {delay: 10}); await sleep(1200); await page.keyboard.press('Enter'); await sleep(2500); };

const until = async (f, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await sleep(500); } return false; };
const isOpen = port => new Promise(res => { const c = require('net').connect(port, '127.0.0.1'); c.once('connect', () => { c.destroy(); res(true); }); c.once('error', () => res(false)); });
/** Escribe en el chat de Arkon y pulsa Enter. */
async function chat(text) {
  for (const f of page.frames()) { try { const v = f.locator('button[data-view=chat]:visible, [title="Volver al chat"]:visible, [title="Back to chat"]:visible').first(); if (await v.count()) await v.click({timeout: 1000}); } catch {} }
  for (const f of page.frames()) { try { const t = f.locator('#composer textarea').first(); if (await t.count() && await t.isVisible()) { await t.fill(text); await t.press('Enter'); return true; } } catch {} }
  return false;
}

/** Permitir → código de un solo uso → abrir el navegador (y se cancela, porque aquí nadie lo autoriza). */
async function browserStep(name) {
  const allow = await waitButton(/^\s*(Allow|Permitir)\s*$/, 5000);
  if (allow) { log(name + ': pide permiso para usar GitHub'); await allow.click(); }
  const cont = await waitButton(/Continue to Browser|Continuar/i, 15000);
  log('avisos:', await toasts());
  if (!cont) { await shot(name + '-sin-codigo'); return false; }
  await cont.click(); await sleep(5000); await shot(name + '-navegador');
  log(name + ' después de continuar:', await toasts());
  const open = await waitButton(/^\s*(Open|Abrir)\s*$/, 2000);
  if (open) { log(name + ': pide confirmar que se abra github.com'); await open.click(); await sleep(7000); }
  const ps = require('child_process').spawnSync(process.platform === 'win32' ? 'tasklist' : 'ps', process.platform === 'win32' ? [] : ['-axo', 'comm'], {encoding: 'utf8'}).stdout || '';
  log(name + ' navegadores abiertos:', [...new Set(ps.split('\n').map(l => (l.match(/(chrome|msedge|firefox|Safari)(\.exe)?/i) || [])[0]).filter(Boolean))]);
  for (let i = 0; i < 3; i++) { const cancel = await waitButton(/^\s*(Cancel|Cancelar)\s*$/, 2500); if (!cancel) break; await cancel.click(); await sleep(1000); }
  await sleep(1500);
  const no = await waitButton(/^\s*No\s*$/, 1500); if (no) await no.click();
  return true;
}

(async () => {
  const env = {...process.env}; delete env.GH_TOKEN; delete env.GITHUB_TOKEN; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(exe, ['--remote-debugging-port=' + PORT, '--user-data-dir=' + data, '--extensions-dir=' + path.join(home, 'ext'), '--disable-workspace-trust', '--skip-release-notes', proj], {env, stdio: ['ignore', 'pipe', 'pipe']});
  let appLog = ''; child.stdout.on('data', b => appLog += b); child.stderr.on('data', b => appLog += b);
  child.on('exit', c => log('la app terminó, código', c));
  let code = 0;
  try {
    let browser;
    for (let i = 0; i < 60 && !browser; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:' + PORT); } catch { await sleep(1000); } }
    if (!browser) throw new Error('la app no abrió en 60 s');
    for (let i = 0; i < 40 && !page; i++) { page = browser.contexts().flatMap(c => c.pages()).find(p => /workbench/.test(p.url())); if (!page) await sleep(500); }
    if (!page) throw new Error('no apareció la ventana principal');
    await page.waitForSelector('.monaco-workbench', {timeout: 30000});
    await sleep(8000);
    log('OK la app abre'); await shot('al-abrir');
    log('avisos al abrir:', await toasts());

    const SOLO_TAREA = !!process.env.ARKON_APP_SOLO_TAREA; // para repetir solo la parte 3 y 4
    if (!SOLO_TAREA) {
    // 1) Inicio → botón de GitHub
    await command('Arkon: Home'); await shot('inicio');
    let b = await waitButton(/GitHub CLI|Sign in with GitHub|Iniciar sesión con GitHub/, 8000);
    log(b ? 'OK botón de GitHub a la vista en Inicio' : 'FALLA no se ve el botón de GitHub en Inicio');
    if (b) { const before = await allText(); await b.click(); await sleep(6000); await shot('inicio-despues-de-gh');
      const after = await allText(); log('avisos tras pulsar GitHub en Inicio:', await toasts()); log('texto nuevo:', after.split('\n').filter(l => l.trim() && !before.includes(l)).slice(0, 12));
      const ok1 = await browserStep('Inicio'); log(ok1 ? 'OK desde Inicio aparece el código de GitHub' : 'FALLA desde Inicio no aparece el código ni se abre el navegador'); }

    // 2) Panel del chat → proyectos de GitHub → "Con el editor"
    await command('Arkon: GitHub projects'); await sleep(2000); await shot('panel-github');
    b = await waitButton(/Con el editor|With the editor|En el navegador|In the browser/i, 10000);
    log(b ? 'OK botón del navegador a la vista' : 'FALLA no se ve el botón del navegador');
    if (b) {
      const before = await allText();
      await b.click(); await sleep(4000); await shot('con-el-editor'); log('avisos:', await toasts());
      log('texto nuevo:', (await allText()).split('\n').filter(l => l.trim() && !before.includes(l)).slice(0, 12));
      const ok2 = await browserStep('panel'); log(ok2 ? 'OK desde el panel aparece el código de GitHub' : 'FALLA desde el panel no aparece el código ni se abre el navegador');
    }
    }

    // Desde el Inicio (que cierra el proyecto) se vuelve a abrir el proyecto con un clic
    const sinProyecto = !(await page.title()).includes('mi proyecto') && await waitButton(/^\s*(Open|Abrir)\s*$/, 3000);
    if (sinProyecto) {
      await command('Arkon: Home');
      const abrir = await waitButton(/^\s*(Open|Abrir)\s*$/, 8000);
      if (abrir) await abrir.click();
      await sleep(6000);
      for (let i = 0; i < 40; i++) { page = browser.contexts().flatMap(c => c.pages()).find(p => /workbench/.test(p.url())) || page; if (await page.locator('.monaco-workbench').count().catch(() => 0)) break; await sleep(500); }
      await sleep(5000); await shot('proyecto-abierto');
      log(await until(async () => /mi proyecto/.test(await page.title()), 15000) ? 'OK el proyecto se abre desde el Inicio' : 'FALLA el proyecto no se abre desde el Inicio');
    }

    // 3) Pedir un cambio en el chat: Codex lo hace y el resultado aparece
    await command('Open chat');
    const escrito = await until(() => chat('cambia el título de la página'), 15000);
    log(escrito ? 'OK el chat acepta la tarea' : 'FALLA no se puede escribir en el chat');
    if (escrito) {
      const index = () => fs.readFileSync(path.join(proj, 'index.html'), 'utf8');
      log(await until(() => index().includes('Cambiado por Codex'), 60000) ? 'OK Codex hizo el cambio en el proyecto' : 'FALLA Codex no hizo el cambio');
      log(index().includes('pedido completo') ? 'OK Codex recibió el pedido con acentos' : 'FALLA el pedido llegó incompleto a Codex');
      log(await until(async () => /título cambiado en index\.html/.test(await allText()), 20000) ? 'OK el resultado aparece en el chat' : 'FALLA el resultado no aparece en el chat');
      await shot('tarea');

      // 4) Servidor del proyecto en la terminal del editor
      await sleep(2000);
      await chat('ejecuta el proyecto');
      const abierto = await until(() => isOpen(PUERTO), 60000);
      log(abierto ? 'OK el servidor del proyecto arranca' : 'FALLA el servidor del proyecto no arranca');
      log(await until(async () => (await allText()).includes(':' + PUERTO), 20000) ? 'OK Arkon detecta su dirección' : 'FALLA Arkon no detecta la dirección del servidor');
      await shot('servidor');
      await chat('detén los servidores');
      log(await until(async () => !(await isOpen(PUERTO)), 20000) ? 'OK el servidor se detiene' : 'FALLA el servidor sigue abierto después de detenerlo');
      if (fallas) log('texto del panel:', (await allText()).slice(-3000));
    }
  } catch (e) { log('FALLA', e.message); code = 1; if (page) await shot('error'); }
  fs.writeFileSync(path.join(outDir, 'app.log'), appLog);
  try { fs.cpSync(path.join(data, 'logs'), path.join(outDir, 'logs'), {recursive: true}); } catch {}
  // Los registros se imprimen para poder leerlos sin descargar nada
  const walk = d => { try { return fs.readdirSync(d, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]); } catch { return []; } };
  for (const f of walk(data).filter(f => /GitHub Auth|[\\/]motor[\\/].*\.log$|exthost\.log$|renderer\.log$|vscode\.github-authentication/i.test(f))) {
    console.log('::group::' + path.relative(data, f)); console.log(fs.readFileSync(f, 'utf8').split('\n').slice(-12).map(l => l.slice(0, 400)).join('\n')); console.log('::endgroup::');
  }
  child.kill(); await sleep(1500); process.exit(code || (fallas ? 1 : 0));
})();
