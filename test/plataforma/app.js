#!/usr/bin/env node
'use strict';
// Abre la app Arkon ya instalada y prueba el inicio de sesión con GitHub como lo haría una persona.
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
const proj = path.join(home, 'proyecto'); fs.mkdirSync(proj); fs.writeFileSync(path.join(proj, 'index.html'), '<h1>Hola</h1>');
const data = path.join(home, 'datos');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); fs.appendFileSync(path.join(outDir, 'registro.txt'), s + '\n'); };
let shotN = 0, page;
const shot = async name => { try { await page.screenshot({path: path.join(outDir, String(++shotN).padStart(2, '0') + '-' + name + '.png'), timeout: 15000}); } catch (e) { log('sin captura', name, e.message.slice(0, 100)); } };
const allText = async () => { const out = []; for (const f of page.frames()) { try { const t = await f.evaluate(() => document.body ? document.body.innerText : ''); if (t.trim()) out.push(t.trim()); } catch {} } return out.join('\n----\n'); };
const findButton = async re => { for (const f of page.frames()) { try { const b = f.locator('button, a.monaco-button, .monaco-button, [role=button]').filter({hasText: re}).first(); if (await b.count() && await b.isVisible()) return b; } catch {} } return null; };
const waitButton = async (re, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const b = await findButton(re); if (b) return b; await sleep(500); } return null; };
const toasts = async () => page.evaluate(() => [...document.querySelectorAll('.notification-toast, .monaco-dialog-box')].map(e => e.innerText.replace(/\s+/g, ' ')));
const command = async title => { await page.keyboard.press('F1'); await sleep(800); await page.keyboard.type(title, {delay: 10}); await sleep(1200); await page.keyboard.press('Enter'); await sleep(2500); };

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

    // 1) Inicio → botón de GitHub
    await command('Arkon: Home'); await shot('inicio');
    let b = await waitButton(/GitHub CLI|Sign in with GitHub|Iniciar sesión con GitHub/, 8000);
    log(b ? 'OK botón de GitHub a la vista en Inicio' : 'FALLA no se ve el botón de GitHub en Inicio');
    if (b) { const before = await allText(); await b.click(); await sleep(6000); await shot('inicio-despues-de-gh');
      const after = await allText(); log('avisos tras pulsar GitHub en Inicio:', await toasts()); log('texto nuevo:', after.split('\n').filter(l => l.trim() && !before.includes(l)).slice(0, 12)); }

    // 2) Panel del chat → proyectos de GitHub → "Con el editor"
    await command('Arkon: GitHub projects'); await sleep(2000); await shot('panel-github');
    b = await waitButton(/Con el editor|With the editor|En el navegador|In the browser/i, 10000);
    log(b ? 'OK botón del navegador a la vista' : 'FALLA no se ve el botón del navegador');
    if (b) {
      const before = await allText();
      await b.click(); await sleep(12000); await shot('con-el-editor'); log('avisos:', await toasts());
      log('texto nuevo:', (await allText()).split('\n').filter(l => l.trim() && !before.includes(l)).slice(0, 12));
      const allow = await waitButton(/^(Allow|Permitir)$/, 6000);
      if (allow) { await allow.click(); log('pulsado Permitir'); await sleep(5000); await shot('despues-de-permitir'); log('avisos:', await toasts()); }
      const cont = await waitButton(/Continue to Browser|Continuar/i, 8000);
      log(cont ? 'OK aparece el código de GitHub para el navegador' : 'FALLA nunca aparece el código ni se abre el navegador');
      if (cont) { await cont.click(); await sleep(5000); await shot('navegador'); log('avisos:', await toasts()); }
    }
  } catch (e) { log('FALLA', e.message); code = 1; if (page) await shot('error'); }
  fs.writeFileSync(path.join(outDir, 'app.log'), appLog);
  try { fs.cpSync(path.join(data, 'logs'), path.join(outDir, 'logs'), {recursive: true}); } catch {}
  // Los registros se imprimen para poder leerlos sin descargar nada
  const walk = d => { try { return fs.readdirSync(d, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]); } catch { return []; } };
  for (const f of walk(data).filter(f => /GitHub Auth|[\\/]motor[\\/].*\.log$|exthost\.log$|renderer\.log$|vscode\.github-authentication/i.test(f))) {
    console.log('::group::' + path.relative(data, f)); console.log(fs.readFileSync(f, 'utf8').split('\n').slice(-40).map(l => l.slice(0, 400)).join('\n')); console.log('::endgroup::');
  }
  child.kill(); await sleep(1500); process.exit(code);
})();
