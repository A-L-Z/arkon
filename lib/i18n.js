'use strict';
// Idioma de la interfaz. Arkon está escrito en español; en inglés cada texto visible se traduce con el
// diccionario i18n/en.json (frase completa o, en textos compuestos, por fragmentos conocidos).
// El contenido que escriben el usuario y las IAs nunca se traduce.
const fs = require('fs');
const path = require('path');

let DICT = null;
function dict() {
  if (!DICT) { try { DICT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'i18n', 'en.json'), 'utf8')); } catch { DICT = {}; } }
  return DICT;
}

/** 'es' o 'en' según el ajuste (auto = idioma del editor o, si no, del sistema). */
function resolveLang(setting, editorLang) {
  if (setting === 'es' || setting === 'en') return setting;
  const sys = String(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '').toLowerCase();
  let intl = '';
  try { intl = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase(); } catch {}
  const ed = String(editorLang || '').toLowerCase();
  if (ed.startsWith('es')) return 'es';
  if (ed && ed !== 'en' && !ed.startsWith('en-')) return 'en';
  return sys.startsWith('es') || intl.startsWith('es') ? 'es' : 'en';
}

const SPANISH = /[áéíóúñ¿¡ÁÉÍÓÚÑ]|\b(el|la|los|las|de|del|que|con|para|una?|sin|se|no|en|tu|tus|al|está|hay|ya|es|y)\b/i;

const NUM = {modelo: 'model', modelos: 'models', resultado: 'result', resultados: 'results', archivo: 'file', archivos: 'files', problema: 'issue', problemas: 'issues', errores: 'errors', comando: 'command', comandos: 'commands', usos: 'uses', subtarea: 'subtask', subtareas: 'subtasks', tarea: 'task', tareas: 'tasks', minutos: 'minutes', segundos: 'seconds', líneas: 'lines', línea: 'line', cambios: 'changes', intentos: 'attempts', skills: 'skills', conectores: 'connectors', plugins: 'plugins'};
const NUM_RE = new RegExp('\\b(\\d+) (' + Object.keys(NUM).join('|') + ')(?![\\p{L}])', 'giu');

/** Crea la función de traducción para un diccionario. */
function makeTranslator(d) {
  const frags = Object.keys(d).filter(k => k.length >= 6 || /\s/.test(k)).sort((a, b) => b.length - a.length);
  const isLetter = ch => !!ch && /[\p{L}\p{N}]/u.test(ch);
  return function t(text) {
    if (text === null || text === undefined) return text;
    const s = String(text);
    const core = s.trim();
    if (!core) return s;
    if (Object.prototype.hasOwnProperty.call(d, core)) return s.replace(core, d[core]);
    let out = s.replace(NUM_RE, (m, n, w) => n + ' ' + NUM[w.toLowerCase()]);
    if (!SPANISH.test(core)) return out;
    for (const k of frags) {
      let i = out.indexOf(k);
      if (i < 0) continue;
      let res = '', last = 0;
      while (i >= 0) {
        const before = out[i - 1], after = out[i + k.length];
        const okB = !isLetter(k[0]) || !isLetter(before), okA = !isLetter(k[k.length - 1]) || !isLetter(after);
        if (okB && okA) { res += out.slice(last, i) + d[k]; last = i + k.length; }
        i = out.indexOf(k, i + k.length);
      }
      if (last) out = res + out.slice(last);
    }
    return out;
  };
}

/**
 * Traduce los diálogos, menús y notificaciones del editor. Las respuestas se devuelven en el idioma
 * original para que el código que compara botones siga funcionando.
 */
function patchWindow(win, t, src = win) {
  if (!win || win.__arkonI18n) return;
  const wrapMsg = name => {
    const orig = (...a) => src[name](...a);
    win[name] = (message, ...rest) => {
      let opts = null;
      if (rest[0] && typeof rest[0] === 'object' && !('title' in rest[0]) && !Array.isArray(rest[0])) opts = rest.shift();
      const map = new Map();
      const items = rest.map(it => {
        if (typeof it === 'string') { const tr = t(it); map.set(tr, it); return tr; }
        if (it && typeof it === 'object' && typeof it.title === 'string') { const c = {...it, title: t(it.title)}; map.set(c, it); return c; }
        return it;
      });
      const o = opts ? {...opts, detail: opts.detail ? t(opts.detail) : opts.detail} : null;
      return Promise.resolve(o ? orig(t(message), o, ...items) : orig(t(message), ...items)).then(r => map.has(r) ? map.get(r) : r);
    };
  };
  ['showInformationMessage', 'showWarningMessage', 'showErrorMessage'].forEach(n => { if (win[n]) wrapMsg(n); });
  if (win.showQuickPick) {
    const orig = (...a) => src.showQuickPick(...a);
    win.showQuickPick = (items, options, token) => {
      const map = new Map();
      const conv = list => list.map(it => {
        if (typeof it === 'string') { const tr = t(it); map.set(tr, it); return tr; }
        if (!it || typeof it !== 'object') return it;
        const c = {...it, label: t(it.label), description: it.description ? t(it.description) : it.description, detail: it.detail ? t(it.detail) : it.detail};
        map.set(c, it); return c;
      });
      const conved = Array.isArray(items) ? conv(items) : Promise.resolve(items).then(conv);
      const o = options ? {...options, placeHolder: options.placeHolder ? t(options.placeHolder) : options.placeHolder, title: options.title ? t(options.title) : options.title} : options;
      return Promise.resolve(orig(conved, o, token)).then(r => Array.isArray(r) ? r.map(x => map.has(x) ? map.get(x) : x) : (map.has(r) ? map.get(r) : r));
    };
  }
  if (win.showInputBox) {
    const orig = (...a) => src.showInputBox(...a);
    win.showInputBox = (options, token) => {
      const o = options ? {...options, prompt: options.prompt ? t(options.prompt) : options.prompt, placeHolder: options.placeHolder ? t(options.placeHolder) : options.placeHolder, title: options.title ? t(options.title) : options.title} : options;
      if (o && options.validateInput) { const v = options.validateInput; o.validateInput = async x => { const r = await v(x); return typeof r === 'string' ? t(r) : r; }; }
      return orig(o, token);
    };
  }
  if (win.withProgress) {
    const orig = (...a) => src.withProgress(...a);
    win.withProgress = (options, task) => orig({...options, title: options && options.title ? t(options.title) : options && options.title},
      (progress, token) => task({report: v => progress.report(v && v.message ? {...v, message: t(v.message)} : v)}, token));
  }
  if (win.showOpenDialog) {
    const orig = (...a) => src.showOpenDialog(...a);
    win.showOpenDialog = o => orig(o ? {...o, openLabel: o.openLabel ? t(o.openLabel) : o.openLabel, title: o.title ? t(o.title) : o.title} : o);
  }
  win.__arkonI18n = true;
}

/** Instrucción para que las IAs respondan en el idioma de la interfaz. */
function replyInstruction(lang) {
  return lang === 'en' ? '\n\nLANGUAGE: the user reads English. Write all your replies in English, even if other instructions here say Spanish. Keep any required section headings exactly as given (for example "## Resumen", "## Archivos").' : '';
}

module.exports = {dict, resolveLang, makeTranslator, patchWindow, replyInstruction};
