'use strict';
// "Ojos" de Arkon: abre el proyecto en el navegador del usuario (Chrome, Chromium, Edge o Brave) en modo
// invisible, toma capturas en escritorio y móvil y anota los errores de la consola y de red, para que la
// IA vea lo que construyó. No instala nada: usa el navegador que ya existe en la computadora.
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawn} = require('child_process');
const {pathToFileURL} = require('url');
const {buildEnv, killTree} = require('./util');

const VIEWPORTS = {
  escritorio: {width: 1366, height: 860, mobile: false, scale: 1},
  tableta: {width: 820, height: 1180, mobile: true, scale: 1},
  movil: {width: 390, height: 844, mobile: true, scale: 2}
};
const MAX_PAGE_HEIGHT = 3200; // capturas de página completa, hasta este alto

/** Rutas habituales de navegadores Chromium por sistema. */
function browserCandidates() {
  if (process.env.ARKON_BROWSER) return [process.env.ARKON_BROWSER];
  if (process.platform === 'darwin') {
    return ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser', 'Arc'].flatMap(n => ['/Applications', path.join(os.homedir(), 'Applications')].map(d => `${d}/${n}.app/Contents/MacOS/${n}`));
  }
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', local = process.env.LOCALAPPDATA || '';
    return [
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      local && path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')
    ].filter(Boolean);
  }
  const names = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable', 'microsoft-edge', 'microsoft-edge-stable', 'brave', 'brave-browser'];
  const dirs = String(buildEnv().PATH || '').split(path.delimiter).filter(Boolean);
  return [...names.flatMap(n => dirs.map(d => path.join(d, n))), '/snap/bin/chromium', '/var/lib/flatpak/exports/bin/org.chromium.Chromium'];
}

function findBrowser() {
  for (const p of browserCandidates()) {
    try { if (fs.statSync(p).isFile()) return p; } catch {}
  }
  return null;
}

/**
 * Elige qué abrir: el servidor que esté corriendo o, si es una web estática, la página en la que se
 * trabajó. `prefer` son rutas (relativas al proyecto) en orden de preferencia: los .html cambiados,
 * los que se mencionaron en la tarea y el que está abierto en el editor. Si ninguno existe, index.html.
 */
function pickTarget(root, servers, prefer) {
  if (servers && servers.length) return {url: servers[0].url, kind: 'server'};
  const toUrl = f => pathToFileURL(f).href;
  const rootAbs = path.resolve(root);
  for (const p of (prefer || [])) {
    if (!p || !/\.html?$/i.test(p)) continue;
    const f = path.resolve(rootAbs, p);
    if (f !== rootAbs && !f.startsWith(rootAbs + path.sep)) continue;
    try { if (fs.statSync(f).isFile()) return {url: toUrl(f), kind: 'static', file: path.relative(rootAbs, f).split(path.sep).join('/')}; } catch {}
  }
  for (const rel of ['index.html', 'public/index.html', 'src/index.html', 'dist/index.html', 'docs/index.html']) {
    const f = path.join(root, rel);
    if (fs.existsSync(f)) return {url: toUrl(f), kind: 'static', file: rel};
  }
  return null;
}

/** Páginas .html mencionadas en un texto (p. ej. "@arkon.html" o "docs/guia.html"). */
function htmlMentions(text) {
  return [...new Set((String(text || '').match(/[\w./-]+\.html?\b/gi) || []).map(m => m.replace(/^@/, '').replace(/^\.\//, '')))];
}

/** ¿Los archivos cambiados afectan a lo que se ve? */
function isVisualChange(paths) {
  return (paths || []).some(p => /\.(html?|css|scss|sass|less|jsx|tsx|vue|svelte|astro|js|ts|mjs|png|jpe?g|svg|webp|gif)$/i.test(p) && !/(^|\/)(test|tests|__tests__|server|api|backend)\//i.test(p) && !/\.(test|spec)\./i.test(p));
}

/** Cliente mínimo del protocolo de DevTools (CDP) sobre el WebSocket del navegador. */
function cdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map(), listeners = [];
    ws.onopen = () => resolve({
      send(method, params = {}, sessionId) {
        return new Promise((res, rej) => {
          const msgId = ++id;
          pending.set(msgId, {res, rej});
          ws.send(JSON.stringify({id: msgId, method, params, ...(sessionId ? {sessionId} : {})}));
        });
      },
      on(fn) { listeners.push(fn); },
      close() { try { ws.close(); } catch {} }
    });
    ws.onerror = e => reject(new Error('No se pudo conectar con el navegador: ' + (e.message || 'error')));
    ws.onmessage = ev => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString()); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id); pending.delete(msg.id);
        if (msg.error) p.rej(new Error(msg.error.message)); else p.res(msg.result || {});
      } else if (msg.method) listeners.forEach(fn => fn(msg));
    };
  });
}

const isRoot = () => process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0;
// Sin la protección interna del navegador, solo se permite contenido local: nada de internet.
const LOCAL_ONLY = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE ::1';

function launch(browser, userDir, {unprotected = false} = {}) {
  const args = ['--headless=new', '--remote-debugging-port=0', '--user-data-dir=' + userDir, '--no-first-run', '--no-default-browser-check',
    '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--disable-extensions', '--disable-background-networking', '--disable-sync',
    'about:blank'];
  // El navegador corre con su protección interna. Si el sistema no la permite (o como root), se quita
  // pero entonces la página solo puede cargar contenido de tu propia computadora.
  if (unprotected || isRoot()) args.unshift('--no-sandbox', LOCAL_ONLY);
  const child = spawn(browser, args, {stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32', windowsHide: true});
  return new Promise((resolve, reject) => {
    let buf = '', done = false, exited = null;
    const finish = (err, ws) => {
      if (done) return;
      done = true; clearTimeout(timer); clearInterval(poll);
      if (err) { killTree(child); reject(err); } else resolve({child, ws});
    };
    const closed = () => new Error('El navegador se cerró al iniciar (código ' + exited + ').' + (buf.trim() ? ' ' + buf.trim().slice(-300) : ''));
    const timer = setTimeout(() => finish(exited === null ? new Error('El navegador no respondió a tiempo.') : closed()), 20000);
    // En Windows el navegador puede volver a abrirse por su cuenta y no escribir nada aquí,
    // pero siempre deja su dirección en este archivo de su carpeta.
    const poll = setInterval(() => {
      try {
        const [port, route] = fs.readFileSync(path.join(userDir, 'DevToolsActivePort'), 'utf8').split('\n');
        if (Number(port) && route) finish(null, 'ws://127.0.0.1:' + Number(port) + route.trim());
      } catch {}
    }, 200);
    child.stderr.on('data', d => {
      buf = (buf + d.toString()).slice(-8000);
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) finish(null, m[1]);
    });
    child.on('error', e => finish(e));
    child.on('exit', code => { exited = code; if (process.platform !== 'win32' || code !== 0) finish(closed()); });
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Toma capturas de `url` en cada vista y devuelve {shots: [{view, file, width, height}], issues: [...], browser}.
 * issues: errores de JavaScript, errores de consola y recursos que no cargaron (404, 500, red).
 */
async function capture({url, outDir, views = ['escritorio', 'tableta', 'movil'], browser = findBrowser(), settleMs = 900, timeoutMs = 25000, audit = false} = {}) {
  if (!browser) throw new Error('No encontré Chrome, Chromium, Edge ni Brave. Instala uno (en Omarchy ya viene Chromium) o indica la ruta en el ajuste duoAI.visualBrowser.');
  fs.mkdirSync(outDir, {recursive: true});
  if (typeof WebSocket !== 'function') return captureSimple({url, outDir, views, browser});
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-ojos-'));
  let proc = null, cdp = null;
  const issues = [], seen = new Set();
  const addIssue = (kind, text) => {
    const t = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 400);
    const k = kind + t;
    if (t && !seen.has(k) && issues.length < 40) { seen.add(k); issues.push({kind, text: t}); }
  };
  try {
    try { proc = await launch(browser, userDir); }
    catch (e) {
      if (process.platform !== 'linux' || isRoot()) throw e;
      // Algunas distribuciones no permiten la protección del navegador a programas instalados por el usuario
      proc = await launch(browser, userDir, {unprotected: true});
      addIssue('Aviso', 'El navegador no pudo usar su protección interna en este sistema; por seguridad solo se cargó contenido local (sin internet).');
    }
    cdp = await cdpClient(proc.ws);
    const {targetId} = await cdp.send('Target.createTarget', {url: 'about:blank'});
    const {sessionId} = await cdp.send('Target.attachToTarget', {targetId, flatten: true});
    const s = (m, p) => cdp.send(m, p, sessionId);
    let inflight = 0, lastNet = Date.now(), loaded = false;
    cdp.on(msg => {
      if (msg.sessionId !== sessionId) return;
      const p = msg.params || {};
      switch (msg.method) {
        case 'Runtime.exceptionThrown': addIssue('JavaScript', (p.exceptionDetails && (p.exceptionDetails.exception && p.exceptionDetails.exception.description || p.exceptionDetails.text)) || 'Error de JavaScript'); break;
        case 'Runtime.consoleAPICalled':
          if (p.type === 'error' || p.type === 'assert') addIssue('Consola', (p.args || []).map(a => a.value !== undefined ? a.value : (a.description || '')).join(' '));
          break;
        case 'Log.entryAdded': if (p.entry && p.entry.level === 'error') addIssue(p.entry.source === 'network' ? 'Red' : 'Consola', p.entry.text + (p.entry.url ? ' — ' + p.entry.url : '')); break;
        case 'Network.requestWillBeSent': inflight++; lastNet = Date.now(); break;
        case 'Network.loadingFinished': inflight = Math.max(0, inflight - 1); lastNet = Date.now(); break;
        case 'Network.loadingFailed':
          inflight = Math.max(0, inflight - 1); lastNet = Date.now();
          if (!p.canceled && p.errorText !== 'net::ERR_ABORTED') addIssue('Red', p.errorText + (p.type ? ' (' + p.type + ')' : ''));
          break;
        case 'Network.responseReceived':
          if (p.response && p.response.status >= 400) addIssue('Red', p.response.status + ' ' + (p.response.statusText || '') + ' — ' + p.response.url);
          break;
        case 'Page.loadEventFired': loaded = true; break;
      }
    });
    await Promise.all(['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable'].map(m => s(m)));
    const shots = [];
    const design = {};
    const deadline = Date.now() + timeoutMs;
    for (const name of views) {
      const v = VIEWPORTS[name] || VIEWPORTS.escritorio;
      await s('Emulation.setDeviceMetricsOverride', {width: v.width, height: v.height, deviceScaleFactor: v.scale, mobile: v.mobile});
      await s('Emulation.setTouchEmulationEnabled', {enabled: v.mobile});
      loaded = false; inflight = 0; lastNet = Date.now();
      const nav = await s('Page.navigate', {url});
      if (nav.errorText) { addIssue('Red', 'No se pudo abrir ' + url + ': ' + nav.errorText); break; }
      // Espera a que cargue y a que la red quede en calma (o al límite de tiempo)
      while (Date.now() < deadline && !(loaded && inflight === 0 && Date.now() - lastNet > 500)) await sleep(120);
      await sleep(settleMs);
      // Como un teléfono real al 100 %: sin el alejamiento automático que aplica el navegador cuando algo se desborda.
      if (v.mobile) { try { await s('Emulation.setPageScaleFactor', {pageScaleFactor: 1}); } catch {} }
      // Desborde horizontal: el contenido es más ancho que la pantalla (scroll lateral en móvil).
      try {
        const r = await s('Runtime.evaluate', {returnByValue: true, expression: `(() => {
          const vw = ${v.width}, de = document.documentElement, sw = Math.max(de.scrollWidth, document.body ? document.body.scrollWidth : 0);
          if (sw <= vw + 1) return null;
          const culprits = [];
          for (const el of document.querySelectorAll('body *')) {
            const b = el.getBoundingClientRect();
            if (b.right > vw + 1 && b.width > 0 && culprits.length < 3) culprits.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' (' + Math.round(b.width) + 'px)');
          }
          return {sw, culprits};
        })()`});
        const o = r.result && r.result.value;
        if (o) addIssue('Diseño', 'Desborde horizontal en ' + ({movil: 'móvil', tableta: 'tableta'}[name] || 'escritorio') + ': el contenido mide ' + o.sw + ' px y la pantalla ' + v.width + ' px' + (o.culprits.length ? '. Elementos: ' + o.culprits.join(', ') : ''));
      } catch {}
      // Diseño: medidas de la página ya dibujada (fuentes, contraste, botones pequeños…)
      if (audit && (name === 'escritorio' || name === 'movil')) {
        try { const a = await s('Runtime.evaluate', {returnByValue: true, expression: require('./design').AUDIT_JS}); design[name] = a.result && a.result.value; } catch {}
      }
      const hv = await s('Runtime.evaluate', {returnByValue: true, expression: `(() => { let b = 0, n = 0; for (const el of document.querySelectorAll('body, body *')) { if (++n > 4000) break; const r = el.getBoundingClientRect(); if (r.height && r.bottom > b) b = r.bottom; } return Math.ceil(b + scrollY); })()`});
      const cs = {height: Number(hv.result && hv.result.value) || v.height};
      const h = Math.min(MAX_PAGE_HEIGHT, Math.max(v.height, Math.ceil(cs.height)));
      // Página completa: se agranda la "pantalla" al alto del contenido (sin cambiar el ancho) y se captura tal cual.
      await s('Emulation.setDeviceMetricsOverride', {width: v.width, height: h, deviceScaleFactor: v.scale, mobile: v.mobile});
      if (v.mobile) { try { await s('Emulation.setPageScaleFactor', {pageScaleFactor: 1}); } catch {} }
      await sleep(200);
      const shot = await s('Page.captureScreenshot', {format: 'png'});
      await s('Emulation.setDeviceMetricsOverride', {width: v.width, height: v.height, deviceScaleFactor: v.scale, mobile: v.mobile});
      const file = path.join(outDir, name + '.png');
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      shots.push({view: name, file, width: v.width, height: h, truncated: cs.height > MAX_PAGE_HEIGHT});
    }
    return {shots, issues, browser: path.basename(browser), url, design: audit ? design : null};
  } finally {
    if (cdp) { try { await cdp.send('Browser.close'); } catch {} cdp.close(); }
    if (proc) { await sleep(150); killTree(proc.child); }
    try { fs.rmSync(userDir, {recursive: true, force: true}); } catch {}
  }
}

/** Plan B sin WebSocket (VS Code antiguo): solo capturas, sin errores de consola. */
async function captureSimple({url, outDir, views, browser}) {
  const shots = [];
  for (const name of views) {
    const v = VIEWPORTS[name] || VIEWPORTS.escritorio;
    const file = path.join(outDir, name + '.png');
    const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-ojos-'));
    await new Promise(resolve => {
      const args = ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--user-data-dir=' + userDir, '--window-size=' + v.width + ',' + v.height, '--screenshot=' + file, url];
      if (isRoot()) args.unshift('--no-sandbox', LOCAL_ONLY);
      const c = spawn(browser, args, {stdio: 'ignore', windowsHide: true});
      const t = setTimeout(() => killTree(c), 25000);
      c.on('exit', () => { clearTimeout(t); resolve(); });
      c.on('error', () => { clearTimeout(t); resolve(); });
    });
    try { fs.rmSync(userDir, {recursive: true, force: true}); } catch {}
    if (fs.existsSync(file)) shots.push({view: name, file, width: v.width, height: v.height});
  }
  return {shots, issues: [], browser: path.basename(browser), url, simple: true};
}

/** Texto para la IA: qué se ve y qué falló. */
function reviewPrompt({task, result, url, issues, reference}) {
  return [
    'REVISIÓN VISUAL de lo que acabas de construir.',
    'Tarea original: ' + task,
    'Se abrió ' + url + ' en un navegador y se tomaron capturas en escritorio (1366 px), tableta (820 px) y móvil (390 px); van adjuntas.',
    reference ? 'También va adjunta la IMAGEN DE REFERENCIA del usuario: el resultado debe parecerse a ella (distribución, espaciado, colores, tipografía).' : '',
    issues.length ? 'ERRORES detectados en el navegador:\n' + issues.map(i => '- [' + i.kind + '] ' + i.text).join('\n') : 'El navegador no reportó errores.',
    'Revisa con ojo de diseñador: elementos encimados o cortados, desbordes horizontales en móvil, textos ilegibles o sin contraste, alineaciones, espaciados irregulares, imágenes rotas, partes que no coinciden con lo pedido.',
    'Si todo está bien, responde exactamente "VISUAL OK" y no cambies nada. Si algo falla, corrígelo en el código y al final resume en una línea qué arreglaste.'
  ].filter(Boolean).join('\n\n');
}

module.exports = {VIEWPORTS, findBrowser, pickTarget, htmlMentions, isVisualChange, capture, reviewPrompt, browserCandidates};
