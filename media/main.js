// Arkon — lógica de la interfaz del chat (webview).
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const $ = id => document.getElementById(id);
  const post = (type, extra) => vscode.postMessage(Object.assign({type}, extra || {}));
  let voiceStatus = ''; // texto del cuadro mientras se graba o transcribe
  const BT = String.fromCharCode(96);

  // ---------- íconos lineales (monocromos, heredan el color del texto) ----------
  const ICONS = {
    chat: '<svg viewBox="0 0 16 16"><path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>',
    search: '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/></svg>',
    terminal: '<svg viewBox="0 0 16 16"><path d="M2.5 3.5h11v9h-11z"/><path d="m5 6.5 2 1.5-2 1.5M8.5 10h2.5"/></svg>',
    heart: '<svg viewBox="0 0 16 16"><path d="M8 13.5S2 10 2 6.2A3 3 0 0 1 8 4.6a3 3 0 0 1 6 1.6C14 10 8 13.5 8 13.5Z"/></svg>',
    shield: '<svg viewBox="0 0 16 16"><path d="M8 1.75 2.75 3.5v4c0 3.1 2.2 5.6 5.25 6.75 3.05-1.15 5.25-3.65 5.25-6.75v-4L8 1.75Z"/><path d="m5.75 8 1.6 1.6 2.9-3.1"/></svg>',
    github: '<svg viewBox="0 0 16 16"><path d="M6 13.5c-3 .9-3-1.5-4.25-1.9M10 15v-2.4a2.1 2.1 0 0 0-.6-1.6c2-.2 4.1-1 4.1-4.5a3.5 3.5 0 0 0-1-2.4 3.2 3.2 0 0 0-.06-2.4s-.8-.25-2.5.9a8.6 8.6 0 0 0-4.5 0C3.8 1.5 3 1.75 3 1.75a3.2 3.2 0 0 0-.06 2.4 3.5 3.5 0 0 0-1 2.4c0 3.5 2.1 4.3 4.1 4.5a2.1 2.1 0 0 0-.6 1.6V15"/></svg>',
    refresh: '<svg viewBox="0 0 16 16"><path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71M13.25 2.75v2.5h-2.5"/></svg>',
    back: '<svg viewBox="0 0 16 16"><path d="M10 3 5 8l5 5"/></svg>',
    download: '<svg viewBox="0 0 16 16"><path d="M8 2v8.5M4.5 7 8 10.5 11.5 7M2.75 13.25h10.5"/></svg>',
    home: '<svg viewBox="0 0 16 16"><path d="M2.5 7.25 8 2.75l5.5 4.5M4 6.25v7h3V10h2v3.25h3v-7"/></svg>',
    chip: '<svg viewBox="0 0 16 16"><rect x="4" y="4" width="8" height="8" rx="1"/><path d="M6.5 1.5v2.5M9.5 1.5v2.5M6.5 12v2.5M9.5 12v2.5M1.5 6.5H4M1.5 9.5H4M12 6.5h2.5M12 9.5h2.5"/></svg>',
    eye: '<svg viewBox="0 0 16 16"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8Z"/><circle cx="8" cy="8" r="2"/></svg>',
    arrowUp: '<svg viewBox="0 0 16 16"><path d="M8 13V3.5M3.75 7.5 8 3.25l4.25 4.25"/></svg>',
    stop: '<svg viewBox="0 0 16 16"><rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1" fill="currentColor" stroke="none"/></svg>',
    folder: '<svg viewBox="0 0 16 16"><path d="M1.75 4.25v8.5h12.5v-7H7.6L6.1 4.25z"/></svg>',
    chevron: '<svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg>',
    copy: '<svg viewBox="0 0 16 16"><rect x="5.25" y="5.25" width="8" height="8" rx="1.25"/><path d="M10.75 5.25V3.5a.75.75 0 0 0-.75-.75H3.5a.75.75 0 0 0-.75.75V10a.75.75 0 0 0 .75.75h1.75"/></svg>',
    check: '<svg viewBox="0 0 16 16"><path d="m3.5 8.5 3 3 6-7"/></svg>',
    expand: '<svg viewBox="0 0 16 16"><path d="m4 6 4 4 4-4"/></svg>',
    collapse: '<svg viewBox="0 0 16 16"><path d="m4 10 4-4 4 4"/></svg>',
    branch: '<svg viewBox="0 0 16 16"><circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="5.5" r="1.5"/><path d="M4.5 5v6M11.5 7c0 2.5-2 3-5.5 4"/></svg>',
    undo: '<svg viewBox="0 0 16 16"><path d="M5.5 4 2.75 6.75 5.5 9.5"/><path d="M3 6.75h6.25a3.75 3.75 0 0 1 0 7.5H7"/></svg>',
    diff: '<svg viewBox="0 0 16 16"><path d="M5 2.5v6M2 5.5h6M8 12.5h6"/></svg>',
    play: '<svg viewBox="0 0 16 16"><path d="M5 3.5v9l7-4.5z"/></svg>',
    globe: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.75"/><path d="M2.25 8h11.5M8 2.25c1.6 1.6 2.4 3.5 2.4 5.75S9.6 12.15 8 13.75M8 2.25C6.4 3.85 5.6 5.75 5.6 8s.8 4.15 2.4 5.75"/></svg>',
    panel: '<svg viewBox="0 0 16 16"><rect x="2" y="2.75" width="12" height="10.5" rx="1.25"/><path d="M2 5.75h12"/></svg>',
    warn: '<svg viewBox="0 0 16 16"><path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11.25v.01"/></svg>',
    x: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="5.75"/><path d="m6 6 4 4M10 6l-4 4"/></svg>',
    dot: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2" fill="currentColor"/></svg>',
    image: '<svg viewBox="0 0 16 16"><rect x="2" y="2.75" width="12" height="10.5" rx="1.5"/><circle cx="5.75" cy="6.25" r="1.1"/><path d="m2.5 12 3.75-3.75 2.5 2.5 2-2L14 12"/></svg>',
    clip: '<svg viewBox="0 0 16 16"><path d="M13 7.5 8 12.5a3.2 3.2 0 0 1-4.5-4.5l5.25-5.25a2.1 2.1 0 0 1 3 3L6.5 11a1 1 0 0 1-1.5-1.5L10 4.5"/></svg>',
    file: '<svg viewBox="0 0 16 16"><path d="M4 1.75h5L12.25 5v9.25H4z"/><path d="M9 1.75V5h3.25"/></svg>',
    mic: '<svg viewBox="0 0 16 16"><rect x="5.75" y="1.75" width="4.5" height="8" rx="2.25"/><path d="M3.5 7.75a4.5 4.5 0 0 0 9 0M8 12.25v2"/></svg>',
    queue: '<svg viewBox="0 0 16 16"><path d="M2.5 4h8M2.5 8h8M2.5 12h5M12.5 9.5v5M10 12h5"/></svg>',
    up: '<svg viewBox="0 0 16 16"><path d="M8 12.5v-9M4.5 7 8 3.5 11.5 7"/></svg>',
    at: '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="2.6"/><path d="M10.6 8v1.1a1.9 1.9 0 0 0 3.8 0V8A6.4 6.4 0 1 0 11 13.3"/></svg>',
    external: '<svg viewBox="0 0 16 16"><path d="M9 2.75h4.25V7M13 3 7.5 8.5M11.5 9.5v3.25a.75.75 0 0 1-.75.75h-7.5a.75.75 0 0 1-.75-.75v-7.5a.75.75 0 0 1 .75-.75H6.5"/></svg>'
  };
  function icon(name, cls) {
    const s = document.createElement('span');
    s.className = 'ico' + (cls ? ' ' + cls : '');
    s.innerHTML = ICONS[name] || '';
    return s;
  }
  function hydrateIcons(root) {
    root.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = ICONS[el.dataset.icon] || ''; });
  }
  hydrateIcons(document);

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function button(label, cls, onClick, title) {
    const b = el('button', cls, label);
    if (title) b.title = title;
    b.addEventListener('click', onClick);
    return b;
  }

  // ---------- Markdown mínimo y seguro (solo textContent, sin innerHTML) ----------
  const INLINE = new RegExp('(' + BT + '[^' + BT + ']+' + BT + '|\\*\\*[^*]+\\*\\*)');
  const URL_RE = /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?[^\s)`'"<>]*)/;
  function linkChip(url) {
    const clean = url.replace('0.0.0.0', 'localhost').replace(/[.,;:]+$/, '');
    const chip = el('span', 'urlchip');
    const a = el('button', 'urltext', clean.replace(/^https?:\/\//, ''));
    a.title = 'Abrir dentro de VS Code';
    a.addEventListener('click', () => post('serverOpen', {url: clean, where: 'inside'}));
    chip.append(a,
      toolBtn('copy', '', () => post('copy', {text: clean}), 'Copiar dirección'),
      toolBtn('external', '', () => post('serverOpen', {url: clean, where: 'external'}), 'Abrir en el navegador'));
    return chip;
  }
  // ---------- idioma ----------
  // La interfaz está escrita en español; en inglés se traduce lo visible con el diccionario que envía la
  // extensión. Nunca se traduce lo que escriben el usuario o las IAs (bloques .md, burbujas, código, salidas).
  let T = null;
  const RAW_SEL = '.md, .bubble, pre, code, script, style, .term-out, .par-task, .par-result, .vista-fix, .sres-pre, .mention-path, [data-raw]';
  const SPANISH = /[áéíóúñ¿¡ÁÉÍÓÚÑ]|\b(el|la|los|las|de|del|que|con|para|una?|sin|se|no|en|tu|tus|al|está|hay|ya|es|y)\b/i;
  const NUM = {modelo: 'model', modelos: 'models', resultado: 'result', resultados: 'results', archivo: 'file', archivos: 'files', problema: 'issue', problemas: 'issues', errores: 'errors', comando: 'command', comandos: 'commands', usos: 'uses', subtarea: 'subtask', subtareas: 'subtasks', tarea: 'task', tareas: 'tasks', minutos: 'minutes', segundos: 'seconds', líneas: 'lines', línea: 'line', cambios: 'changes', intentos: 'attempts', skills: 'skills', conectores: 'connectors', plugins: 'plugins'};
  const NUM_RE = new RegExp('\\b(\\d+) (' + Object.keys(NUM).join('|') + ')(?![\\p{L}])', 'giu');
  function makeT(d) {
    const frags = Object.keys(d).filter(k => k.length >= 6 || /\s/.test(k)).sort((a, b) => b.length - a.length);
    const isL = ch => !!ch && /[\p{L}\p{N}]/u.test(ch);
    const cache = new Map();
    return s => {
      const core = s.trim();
      if (!core) return s;
      if (cache.has(s)) return cache.get(s);
      let out = s;
      if (Object.prototype.hasOwnProperty.call(d, core)) out = s.replace(core, d[core]);
      else if (SPANISH.test(core) || NUM_RE.test(core)) {
        NUM_RE.lastIndex = 0;
        out = out.replace(NUM_RE, (m, n, w) => n + ' ' + NUM[w.toLowerCase()]);
        for (const k of frags) {
          let i = out.indexOf(k); if (i < 0) continue;
          let res = '', last = 0;
          while (i >= 0) {
            const okB = !isL(k[0]) || !isL(out[i - 1]), okA = !isL(k[k.length - 1]) || !isL(out[i + k.length]);
            if (okB && okA) { res += out.slice(last, i) + d[k]; last = i + k.length; }
            i = out.indexOf(k, i + k.length);
          }
          if (last) out = res + out.slice(last);
        }
      }
      if (cache.size > 4000) cache.clear();
      cache.set(s, out);
      return out;
    };
  }
  function translateTree(root) {
    if (!T || !root) return;
    if (root.nodeType === 3) { const p = root.parentElement; if (p && !p.closest(RAW_SEL)) { const v = T(root.data); if (v !== root.data) root.data = v; } return; }
    if (root.nodeType !== 1 || root.closest(RAW_SEL)) return;
    for (const a of ['title', 'placeholder', 'aria-label']) { const v = root.getAttribute(a); if (v) { const tv = T(v); if (tv !== v) root.setAttribute(a, tv); } }
    if (root.tagName === 'OPTION') { const tv = T(root.textContent); if (tv !== root.textContent) root.textContent = tv; return; }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {acceptNode: n => n.nodeType === 1 && n.matches(RAW_SEL) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
    let n;
    while ((n = walker.nextNode())) {
      if (n.nodeType === 3) { const v = T(n.data); if (v !== n.data) n.data = v; }
      else for (const a of ['title', 'placeholder', 'aria-label']) { const v = n.getAttribute(a); if (v) { const tv = T(v); if (tv !== v) n.setAttribute(a, tv); } }
    }
  }
  const i18nObserver = new MutationObserver(list => {
    if (!T) return;
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(translateTree);
      else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v && !m.target.closest(RAW_SEL)) { const tv = T(v); if (tv !== v) m.target.setAttribute(m.attributeName, tv); } }
      else if (m.type === 'characterData') translateTree(m.target);
    }
  });
  function setLanguage(lang, dict) {
    T = lang === 'en' && dict ? makeT(dict) : null;
    document.documentElement.lang = lang === 'en' ? 'en' : 'es';
    i18nObserver.disconnect();
    if (T) { translateTree(document.body); i18nObserver.observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['title', 'placeholder', 'aria-label'], characterData: true}); }
  }

  function inline(parent, text) {
    String(text).split(INLINE).forEach(part => {
      if (!part) return;
      const inner = part.length > 2 && part[0] === BT && part[part.length - 1] === BT ? part.slice(1, -1) : null;
      if (inner && URL_RE.test(inner) && inner.match(URL_RE)[0] === inner) { parent.append(linkChip(inner)); return; }
      if (inner === null && !part.startsWith('**') && URL_RE.test(part)) {
        part.split(URL_RE).forEach((p2, i) => { if (!p2) return; if (i % 2) parent.append(linkChip(p2)); else parent.append(document.createTextNode(p2)); });
        return;
      }
      if (part.length > 2 && part[0] === BT && part[part.length - 1] === BT) parent.append(el('code', null, part.slice(1, -1)));
      else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) parent.append(el('strong', null, part.slice(2, -2)));
      else parent.append(document.createTextNode(part));
    });
  }
  const FILE_RE = new RegExp('^(' + BT + '[^' + BT + ']+' + BT + '|\\S+)\\s*[—–:-]+\\s*(crear|nuevo|modificar|editar|actualizar|eliminar|borrar)\\b\\s*:?\\s*(.*)$', 'i');
  const OPS = {crear: 'Crear', nuevo: 'Crear', modificar: 'Modificar', editar: 'Modificar', actualizar: 'Modificar', eliminar: 'Eliminar', borrar: 'Eliminar'};

  /** Diagrama de Mermaid dibujado en el chat, con opción de ver el código. */
  function diagram(src) {
    let svg = null;
    try { svg = window.ArkonDiagram && window.ArkonDiagram.render(src, document); } catch (e) { svg = null; }
    if (!svg) return null;
    const fig = el('figure', 'mmfig');
    const pre = el('pre', 'hidden'); pre.append(el('code', null, src));
    const tog = el('button', 'tool mmcode', 'Ver código');
    tog.addEventListener('click', () => { const show = pre.classList.toggle('hidden'); tog.textContent = show ? 'Ver código' : 'Ver diagrama'; svg.classList.toggle('hidden', !show); });
    fig.append(svg, pre, tog);
    return fig;
  }
  function markdown(text) {
    const root = el('div', 'md');
    const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const info = {files: 0};
    let section = '', list = null, listType = '', para = null, i = 0;
    const closeBlocks = () => { list = null; listType = ''; para = null; };
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.trim().startsWith(BT + BT + BT);
      if (fence) {
        closeBlocks();
        const lang = line.trim().slice(3).trim().toLowerCase();
        const code = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(BT + BT + BT)) code.push(lines[i++]);
        i++;
        const fig = lang === 'mermaid' ? diagram(code.join('\n')) : null;
        if (fig) { root.append(fig); continue; }
        const pre = el('pre'); pre.append(el('code', null, code.join('\n'))); root.append(pre);
        continue;
      }
      // Tablas: | a | b |  seguidas de |---|---|
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
        closeBlocks();
        const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
        const aligns = cells(lines[i + 1]).map(c => /^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : '');
        const wrapT = el('div', 'mdtable'), table = el('table'), thead = el('thead'), tbody = el('tbody');
        const hr = el('tr');
        cells(line).forEach((c, k) => { const th = el('th'); if (aligns[k]) th.style.textAlign = aligns[k]; inline(th, c); hr.append(th); });
        thead.append(hr);
        i += 2;
        while (i < lines.length && /^\s*\|/.test(lines[i])) {
          const tr = el('tr');
          cells(lines[i]).forEach((c, k) => { const td = el('td'); if (aligns[k]) td.style.textAlign = aligns[k]; inline(td, c); tr.append(td); });
          tbody.append(tr); i++;
        }
        table.append(thead, tbody); wrapT.append(table); root.append(wrapT);
        continue;
      }
      if (!line.trim()) { closeBlocks(); i++; continue; }
      let m = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
      if (m) {
        closeBlocks();
        section = m[2].replace(/[*#]/g, '').trim().toLowerCase();
        const h = el('h' + Math.min(4, Math.max(2, m[1].length))); inline(h, m[2].replace(/\*\*/g, '')); root.append(h);
        i++; continue;
      }
      const indent = (/^(\s*)/.exec(line)[1] || '').length;
      const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
      const ordered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
      if (bullet || ordered) {
        para = null;
        const content = bullet ? bullet[1] : ordered[2];
        // Sub-elemento indentado dentro de la lista actual
        if (indent >= 2 && list && list.lastElementChild) {
          const parentLi = list.lastElementChild;
          let sub = parentLi.querySelector(':scope > ul');
          if (!sub) { sub = el('ul'); parentLi.append(sub); }
          const li = el('li'); inline(li, content); sub.append(li);
          i++; continue;
        }
        const type = bullet ? 'ul' : 'ol';
        if (!list || listType !== type) {
          list = el(type); listType = type;
          if (ordered && ordered[1] !== '1') list.setAttribute('start', ordered[1]);
          if (bullet && /archivo/.test(section)) list.classList.add('files');
          root.append(list);
        }
        const li = el('li');
        const fm = bullet && list.classList.contains('files') ? FILE_RE.exec(content) : null;
        if (fm) {
          info.files++;
          li.append(el('span', 'op', OPS[fm[2].toLowerCase()] || fm[2]));
          const rest = el('span', 'rest'); inline(rest, fm[1] + (fm[3] ? ' — ' + fm[3] : '')); li.append(rest);
        } else {
          if (list.classList.contains('files')) info.files++;
          inline(li, content);
        }
        list.append(li);
        i++; continue;
      }
      // Texto de continuación dentro de un elemento de lista
      if (list && indent >= 2 && list.lastElementChild) {
        list.lastElementChild.append(document.createTextNode(' '));
        inline(list.lastElementChild, line.trim());
        i++; continue;
      }
      list = null; listType = '';
      if (!para) { para = el('p'); root.append(para); } else para.append(document.createTextNode('\n'));
      inline(para, line);
      i++;
    }
    return {node: root, info};
  }

  // ---------- estado de la vista ----------
  const saved = vscode.getState() || {};
  let snap = {messages: [], state: 'idle', pending: null, project: '', contextSize: 0, paused: false, skills: [], git: {}, usage: {}};
  let revision = {open: false, text: '', planId: null};
  const expanded = new Set(saved.expanded || []);
  const gitDraft = {};
  let renderedKey = '';
  let view = 'chat';

  function persistState() {
    vscode.setState({draft: $('input').value, expanded: Array.from(expanded).slice(-50)});
  }

  // ---------- compositor ----------
  const input = $('input');
  input.value = saved.draft || '';
  function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 200) + 'px'; }
  input.addEventListener('input', () => { autosize(); persistState(); updateComposer(); });
  // ---------- imágenes ----------
  function sendFile(f) {
    if (!f) return;
    const isImg = /^image\/(png|jpeg|webp|gif)$/.test(f.type);
    const r = new FileReader();
    r.onload = () => { const data = String(r.result).split(',')[1] || ''; post(isImg ? 'attachImage' : 'attachFile', {name: f.name || (isImg ? 'captura.png' : 'archivo'), mime: f.type || '', data}); };
    r.readAsDataURL(f);
  }
  $('attach').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', e => { Array.from(e.target.files || []).forEach(sendFile); e.target.value = ''; });
  input.addEventListener('paste', e => {
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []).filter(i => i.kind === 'file');
    if (items.length) { e.preventDefault(); items.forEach(i => sendFile(i.getAsFile())); }
  });
  const box = $('composebox');
  box.addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
  box.addEventListener('dragleave', () => box.classList.remove('drop'));
  box.addEventListener('drop', e => { box.classList.remove('drop'); const fs2 = Array.from((e.dataTransfer && e.dataTransfer.files) || []); if (fs2.length) { e.preventDefault(); fs2.forEach(sendFile); } });
  function renderThumbs() {
    const t = $('thumbs'), list = snap.attachments || [];
    t.replaceChildren();
    t.classList.toggle('hidden', !list.length);
    for (const a of list) {
      const rm = el('button', 'thumb-x'); rm.title = 'Quitar'; rm.setAttribute('aria-label', 'Quitar ' + a.name); rm.append(icon('x'));
      rm.addEventListener('click', () => post('removeAttachment', {id: a.id}));
      if (a.kind === 'doc') {
        const ch = el('div', 'filechip' + (a.reading ? ' reading' : ''));
        ch.title = a.note || a.name;
        const meta = el('span', 'fc-meta', a.reading ? 'Leyendo…' : a.size + (a.note && /No se pudo|binario/.test(a.note) ? ' · se abrirá desde su ruta' : ''));
        const txt = el('span', 'fc-text'); txt.append(el('span', 'fc-name', a.name), meta);
        ch.append(icon('file'), txt, rm);
        t.append(ch);
        continue;
      }
      const th = el('div', 'thumb');
      const img = el('img'); img.src = a.uri; img.alt = a.name;
      th.append(img, rm);
      t.append(th);
    }
  }

  // ---------- autocompletado de @menciones ----------
  const mbox = $('mentions');
  let mItems = [], mIndex = 0, mSeq = 0, mStart = -1, mTimer = null;
  function mentionToken() {
    const pos = input.selectionStart, before = input.value.slice(0, pos);
    const m = /(^|\s)@([^\s@]*)$/.exec(before);
    return m ? {start: pos - m[2].length - 1, q: m[2]} : null;
  }
  function closeMentions() { mbox.classList.add('hidden'); mItems = []; mStart = -1; }
  function paintMentions() {
    mbox.replaceChildren();
    if (!mItems.length) { closeMentions(); return; }
    mItems.forEach((it, i) => {
      const row = el('div', 'mitem' + (i === mIndex ? ' active' : ''));
      row.setAttribute('role', 'option');
      row.append(icon(it.folder ? 'folder' : (it.label.startsWith('@') || it.label.startsWith('/') ? 'dot' : 'file'), 'micon'), el('span', 'mlabel', it.label), el('span', 'mdetail', it.detail || ''));
      if (it.folder) row.title = 'Enter: entrar a la carpeta · escribe un espacio para mencionarla completa';
      row.addEventListener('mousedown', e => { e.preventDefault(); pickMention(i); });
      mbox.append(row);
    });
    mbox.classList.remove('hidden');
    const act = mbox.querySelector('.mitem.active'); if (act && act.scrollIntoView) act.scrollIntoView({block: 'nearest'});
  }
  function pickMention(i) {
    const it = mItems[i]; if (!it || mStart < 0) return;
    const pos = input.selectionStart;
    const ins = cmdMode ? it.value : '@' + it.value + (it.folder ? '' : ' ');
    input.value = input.value.slice(0, mStart) + ins + input.value.slice(pos);
    const caret = mStart + ins.length;
    input.setSelectionRange(caret, caret);
    closeMentions(); autosize(); persistState(); updateComposer(); input.focus();
    if (it.folder && !cmdMode) queryMentions(); // entra a la carpeta y muestra su contenido
  }
  const COMMANDS = [
    {value: '/fix ', label: '/fix', detail: 'Arregla los errores del panel de Problemas'},
    {value: '/test', label: '/test', detail: 'Ejecuta las pruebas o la compilación ahora'},
    {value: '/explica ', label: '/explica', detail: 'Explica algo del proyecto en el chat'},
    {value: '/ask ', label: '/ask', detail: 'Pregunta sin modificar archivos'},
    {value: '/commit', label: '/commit', detail: 'Commit y subir a GitHub'},
    {value: '/run', label: '/run', detail: 'Arranca el proyecto'},
    {value: '/ver', label: '/ver', detail: 'Capturas de cómo se ve y errores del navegador'},
    {value: '/publicar', label: '/publicar', detail: 'Publica el proyecto en internet (Vercel, Netlify, GitHub Pages, Railway)'},
    {value: '/pruebas ', label: '/pruebas', detail: 'Escribe pruebas automáticas y las deja pasando'},
    {value: '/linea', label: '/linea', detail: 'Línea de tiempo: volver a cualquier punto'},
    {value: '/nuevo-proyecto', label: '/nuevo-proyecto', detail: 'Crea un proyecto desde una plantilla'},
    {value: '/ver ventana', label: '/ver ventana', detail: 'Captura la ventana de una app de escritorio'},
    {value: '/mapa', label: '/mapa', detail: 'Mapa visual del proyecto'},
    {value: '/buscar ', label: '/buscar', detail: 'Busca en el código por significado'},
    {value: '/paralelo ', label: '/paralelo', detail: 'Tarea en paralelo en una copia aparte'},
    {value: '/pr', label: '/pr', detail: 'Revisión de código de la rama o de un PR'},
    {value: '/skill ', label: '/skill', detail: 'Instala una skill desde GitHub'},
    {value: '/conector', label: '/conector', detail: 'Conector MCP para Claude Code y Codex'},
    {value: '/deshacer', label: '/deshacer', detail: 'Deshace los últimos cambios'},
    {value: '/nuevo', label: '/nuevo', detail: 'Nueva conversación'},
    {value: '/ayuda', label: '/ayuda', detail: 'Lista de comandos'}
  ];
  let cmdMode = false;
  function queryMentions() {
    const before = input.value.slice(0, input.selectionStart);
    const cm = /^\/([a-záéíóúñ]*)$/i.exec(before);
    if (cm) {
      cmdMode = true; mStart = 0;
      const custom = (snap.commands || []).map(c => ({value: '/' + c.name + ' ', label: '/' + c.name, detail: (c.description || '') + ' · ' + c.source}));
      mItems = [...COMMANDS, ...custom].filter(c => c.label.slice(1).startsWith(cm[1].toLowerCase())).slice(0, 40); mIndex = 0; paintMentions();
      return;
    }
    cmdMode = false;
    const tok = mentionToken();
    if (!tok) { closeMentions(); return; }
    mStart = tok.start;
    clearTimeout(mTimer);
    mTimer = setTimeout(() => post('mentionQuery', {q: tok.q, seq: ++mSeq}), 90);
  }
  input.addEventListener('input', queryMentions);
  input.addEventListener('blur', () => setTimeout(closeMentions, 120));
  input.addEventListener('keydown', e => {
    if (!mbox.classList.contains('hidden') && mItems.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); mIndex = (mIndex + 1) % mItems.length; paintMentions(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); mIndex = (mIndex - 1 + mItems.length) % mItems.length; paintMentions(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(mIndex); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeMentions(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    // Flecha arriba con el cuadro vacío: trae la última tarea de la cola para editarla
    if (e.key === 'ArrowUp' && !input.value && (snap.queue || []).length) { e.preventDefault(); post('queueEdit', {id: snap.queue[snap.queue.length - 1].id}); }
  });
  $('send').addEventListener('click', () => { if (isBusy() && !input.value.trim()) post('stop'); else submit(); });
  $('mic').addEventListener('click', () => micClick());
  $('privchip').addEventListener('click', () => post('view', {view: 'skills'}));
  $('convchip').addEventListener('click', () => post('convPick'));
  $('pickfiles').addEventListener('click', () => post('pickFiles'));
  // Dictado en vivo: lo que dices aparece en el cuadro de texto
  let dictBase = null;
  function setDictating(on) {
    const mic = $('mic');
    mic.classList.toggle('recording', on);
    mic.title = on ? 'Terminar dictado (el texto queda en el chat)' : 'Dictar por voz';
    mic.setAttribute('aria-label', mic.title);
    mic.setAttribute('aria-pressed', String(on));
  }
  function dictJoin(text) { const b = dictBase || ''; return b + (b && text && !/\s$/.test(b) ? ' ' : '') + (text || ''); }

  // Voz en el editor Arkon: el panel graba con el micrófono y Arkon transcribe en esta computadora (Whisper).
  // En VS Code normal el panel no tiene micrófono, así que se usa el dictado del editor.
  const rec = {stream: null, ctx: null, src: null, node: null, chunks: [], rate: 48000, started: 0, timer: null, busy: false};
  const MAX_SECONDS = 300;
  function setVoiceStatus(text) { voiceStatus = text; updateComposer(); }
  function setVoiceBusy(on) {
    rec.busy = on;
    const mic = $('mic');
    mic.classList.toggle('transcribing', on);
    if (on) { mic.title = 'Transcribiendo…'; mic.setAttribute('aria-label', mic.title); }
  }
  async function micClick() {
    if (rec.busy) return;
    if (!snap.nativeVoice) { post('dictate'); return; }
    if (rec.stream) { stopRecording(true); return; }
    try {
      rec.stream = await navigator.mediaDevices.getUserMedia({audio: {channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true}});
    } catch (e) {
      rec.stream = null;
      post('voiceError', {name: (e && e.name) || ''});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    rec.ctx = new AC();
    rec.rate = rec.ctx.sampleRate;
    rec.chunks = [];
    rec.src = rec.ctx.createMediaStreamSource(rec.stream);
    rec.node = rec.ctx.createScriptProcessor(4096, 1, 1);
    rec.node.onaudioprocess = ev => { rec.chunks.push(new Float32Array(ev.inputBuffer.getChannelData(0))); };
    rec.src.connect(rec.node);
    rec.node.connect(rec.ctx.destination);
    dictBase = input.value;
    setDictating(true);
    rec.started = Date.now();
    const tick = () => {
      const sec = Math.floor((Date.now() - rec.started) / 1000);
      setVoiceStatus('Escuchando… ' + Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0') + '  ·  micrófono para terminar, Esc para cancelar');
      if (sec >= MAX_SECONDS) stopRecording(true);
    };
    tick();
    rec.timer = setInterval(tick, 500);
  }
  function stopRecording(send) {
    clearInterval(rec.timer);
    try { if (rec.node) rec.node.disconnect(); if (rec.src) rec.src.disconnect(); } catch (e) {}
    try { rec.stream.getTracks().forEach(t => t.stop()); } catch (e) {}
    try { if (rec.ctx) rec.ctx.close(); } catch (e) {}
    const chunks = rec.chunks, rate = rec.rate;
    rec.stream = rec.ctx = rec.src = rec.node = null;
    rec.chunks = [];
    const samples = chunks.reduce((n, c) => n + c.length, 0);
    if (!send || samples < rate * 0.3) {
      setDictating(false);
      setVoiceStatus('');
      input.value = dictBase === null ? input.value : dictBase;
      dictBase = null;
      autosize(); updateComposer();
      return;
    }
    setVoiceBusy(true);
    setVoiceStatus('Transcribiendo en tu computadora…');
    post('voiceAudio', {data: toBase64(encodeWav(chunks, rate, 16000))});
  }
  /** Une los fragmentos, baja a 16 kHz (lo que usa Whisper) y crea un WAV PCM de 16 bits mono. */
  function encodeWav(chunks, fromRate, toRate) {
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let off = 0;
    for (const c of chunks) { all.set(c, off); off += c.length; }
    const ratio = fromRate / toRate;
    const outLen = Math.floor(total / ratio);
    const pcm = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio, i0 = Math.floor(pos), i1 = Math.min(i0 + 1, total - 1), f = pos - i0;
      const v = Math.max(-1, Math.min(1, all[i0] * (1 - f) + all[i1] * f));
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    const buf = new ArrayBuffer(44 + pcm.length * 2);
    const dv = new DataView(buf);
    const str = (o, t) => { for (let i = 0; i < t.length; i++) dv.setUint8(o + i, t.charCodeAt(i)); };
    str(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE');
    str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, toRate, true); dv.setUint32(28, toRate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
    str(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    return new Uint8Array(buf);
  }
  function toBase64(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && rec.stream) { e.preventDefault(); e.stopPropagation(); stopRecording(false); }
  }, true);
  $('project').addEventListener('click', () => post('selectProject'));
  $('homebtn').addEventListener('click', () => post('openHome'));
  (function () {
    const run = toolBtn('play', '', () => post('runServers'), 'Ejecutar proyecto (npm run dev…)');
    run.classList.add('runbtn'); run.id = 'runbtn';
    document.querySelector('.seg').before(run);
  })();
  $('flow').addEventListener('change', e => post('setFlow', {value: e.target.value}));
  $('access').addEventListener('change', e => post('setAccess', {value: e.target.value}));
  document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => post('view', {view: b.dataset.view})));

  function isBusy() { return snap.state === 'planning' || snap.state === 'running'; }
  function submit() {
    let text = input.value.trim();
    const hasImg = (snap.attachments || []).length > 0;
    if (!text && hasImg) text = (snap.attachments || []).every(a => a.kind !== 'doc') ? 'Analiza la imagen adjunta y dime qué ves.' : 'Analiza el contenido adjunto y dime de qué trata.';
    if (!text || !snap.project) return;
    post('task', {text});
    input.value = ''; autosize(); persistState(); updateComposer();
  }
  function updateComposer() {
    const send = $('send'), busy = isBusy();
    const hasText = !!input.value.trim();
    const willQueue = hasText && (busy || snap.state === 'awaiting' || ((snap.queue || []).length && !snap.queuePaused));
    const stopMode = busy && !hasText;
    send.replaceChildren(icon(stopMode ? 'stop' : willQueue ? 'queue' : 'arrowUp'));
    send.classList.toggle('stop', stopMode);
    send.title = stopMode ? 'Detener' : willQueue ? 'Agregar a la cola (Enter)' : 'Enviar (Enter)';
    send.setAttribute('aria-label', send.title);
    send.disabled = !stopMode && (!snap.project || (!hasText && !(snap.attachments || []).length));
    $('attach').disabled = !snap.project;
    $('mic').disabled = !snap.project;
    if ((snap.attachments || []).some(a => a.reading)) send.disabled = true;
    input.placeholder = !snap.project ? 'Selecciona una carpeta para empezar'
      : snap.state === 'awaiting' ? 'Aprueba el plan, o escribe otra tarea para la cola'
      : busy ? 'Escribe otra tarea para la cola…' : 'Describe lo que quieres construir… (@ archivos, / comandos)';
    if (voiceStatus) input.placeholder = voiceStatus;
    if (snap.flowMode && $('flow').value !== snap.flowMode) $('flow').value = snap.flowMode;
    if (snap.accessMode && $('access').value !== snap.accessMode) $('access').value = snap.accessMode;
    $('flow').disabled = busy; $('access').disabled = busy;
  }

  // ---------- actividad ----------
  let tick = null;
  function fmtElapsed(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }
  const STEP_LABEL = {read: 'Lee', edit: 'Edita', cmd: 'Ejecuta', think: 'Piensa', tool: 'Herramienta', search: 'Busca', error: 'Error'};
  function stepRow(s) {
    const li = el('li', 'step step-' + s.k + (s.ok === false ? ' bad' : ''));
    li.append(el('span', 'step-k', STEP_LABEL[s.k] || s.k), el('span', 'step-t', s.t));
    if (s.ok === false) li.title = 'Terminó con error';
    return li;
  }
  function paintSteps() {
    const list = $('activitysteps');
    const steps = isBusy() ? (snap.live || []) : [];
    list.replaceChildren(...steps.slice(-6).map(stepRow));
    list.classList.toggle('hidden', !steps.length);
    updateSteer();
  }
  function updateSteer() {
    const b = $('steer');
    b.classList.toggle('hidden', !(isBusy() && snap.canSteer && input.value.trim()));
  }
  $('steer').addEventListener('click', () => {
    const text = input.value.trim();
    if (!text) return;
    post('steer', {text});
    input.value = ''; autosize(); persistState(); updateComposer(); updateSteer();
  });
  input.addEventListener('input', () => updateSteer());
  function updateActivity() {
    const busy = isBusy();
    $('activity').classList.toggle('hidden', !busy);
    paintSteps();
    if (!busy) { if (tick) { clearInterval(tick); tick = null; } return; }
    $('activitylabel').textContent = snap.state === 'planning' ? 'Claude está preparando el plan' : 'Codex está trabajando';
    $('activitydetail').textContent = snap.progress || '';
    const paint = () => { $('activitytime').textContent = snap.startedAt ? fmtElapsed(Date.now() - snap.startedAt) : ''; };
    paint();
    if (!tick) tick = setInterval(paint, 1000);
  }

  // ---------- piezas comunes ----------
  const AUTHORS = {answer: 'Codex', user: 'Tú', plan: 'Claude', result: 'Codex', system: 'Arkon', changes: 'Cambios', git: 'Git', verify: 'Verificación', setup: 'Configuración', identity: 'Git', spec: 'Claude', auto: 'Arkon', prs: 'GitHub', pr: 'GitHub'};
  function timeOf(m) {
    try { return m.at ? new Date(m.at).toLocaleTimeString('es', {hour: '2-digit', minute: '2-digit'}) : ''; } catch (e) { return ''; }
  }
  function head(m, extra) {
    const h = el('div', 'msg-head');
    h.append(el('span', 'msg-author', AUTHORS[m.role] || m.role));
    if (extra) h.append(el('span', null, extra));
    h.append(el('span', 'msg-time', timeOf(m)));
    return h;
  }
  function toolBtn(iconName, label, onClick, title) {
    const b = el('button', 'tool');
    if (title || label) b.title = title || label;
    if (iconName) b.append(icon(iconName));
    if (label) b.append(document.createTextNode(label));
    b.addEventListener('click', e => { e.stopPropagation(); onClick(e); });
    return b;
  }
  function copyTool(text) {
    const b = toolBtn('copy', '', () => {
      const done = () => { b.replaceChildren(icon('check')); setTimeout(() => b.replaceChildren(icon('copy')), 1200); };
      try { navigator.clipboard.writeText(text).then(done, () => {}); } catch (e) {}
    }, 'Copiar');
    b.setAttribute('aria-label', 'Copiar');
    return b;
  }
  /** Lo que hizo la IA, paso por paso (plegado). */
  function stepsDetails(m) {
    const d = el('details', 'steps-done');
    const sm = m.summary || {};
    const parts = [];
    if (sm.read) parts.push(sm.read + (sm.read === 1 ? ' archivo leído' : ' archivos leídos'));
    if (sm.edit) parts.push(sm.edit + (sm.edit === 1 ? ' archivo editado' : ' archivos editados'));
    if (sm.cmd) parts.push(sm.cmd + (sm.cmd === 1 ? ' comando' : ' comandos'));
    d.append(el('summary', null, 'Lo que hizo' + (parts.length ? ' · ' + parts.join(' · ') : ' · ' + m.steps.length + ' pasos')));
    const ol = el('ol', 'activity-steps');
    ol.append(...m.steps.map(stepRow));
    d.append(ol);
    return d;
  }
  function card(m, title, isPending, meta) {
    const parsed = markdown(m.text);
    const c = el('div', 'card');
    const h = el('div', 'card-head');
    h.append(el('span', 'card-title', title));
    const metaParts = [];
    if (m.role === 'plan' && parsed.info.files) metaParts.push(parsed.info.files + (parsed.info.files === 1 ? ' archivo' : ' archivos'));
    if (meta) metaParts.push(meta);
    if (metaParts.length) h.append(el('span', 'card-meta', metaParts.join(' · ')));
    const tools = el('div', 'card-tools');
    tools.append(copyTool(m.text));
    const body = el('div', 'card-body');
    body.append(parsed.node);
    const long = m.text.length > 900 || m.text.split('\n').length > 18;
    const open = isPending || expanded.has(m.id) || !long;
    if (!open) body.classList.add('collapsed');
    if (long && !isPending) {
      tools.prepend(toolBtn(open ? 'collapse' : 'expand', open ? 'Contraer' : 'Expandir', () => {
        if (expanded.has(m.id)) expanded.delete(m.id); else expanded.add(m.id);
        persistState(); render(true);
      }));
    }
    h.append(tools);
    c.append(h, body);
    return c;
  }

  function pendingFooter(c) {
    const d = snap, pid = d.pending.id;
    const foot = el('div', 'card-foot');
    const approve = button('Aprobar y ejecutar', 'btn primary', () => { approve.disabled = true; post('approve', {id: pid}); }, 'Codex implementará este plan');
    approve.disabled = !!d.paused;
    const modify = button('Modificar', 'btn', () => {
      revision.open = !revision.open;
      rv.classList.toggle('open', revision.open);
      if (revision.open) area.focus();
    });
    const reject = button('Rechazar', 'btn ghost', () => post('reject', {id: pid}));
    c.querySelector('.card-tools').prepend(toolBtn(null, d.paused ? 'Reanudar' : 'Pausar', () => post('pause'), d.paused ? 'Permitir aprobar de nuevo' : 'Bloquear temporalmente la aprobación'));
    foot.append(approve, modify, reject);
    if (d.paused) foot.append(el('span', 'spacer'), el('span', 'card-state', 'Aprobación en pausa'));
    const rv = el('div', 'revision' + (revision.open ? ' open' : ''));
    const area = el('textarea');
    area.placeholder = 'Qué debe cambiar Claude en el plan';
    area.value = revision.text;
    area.addEventListener('input', () => { revision.text = area.value; });
    const sendRev = () => {
      const t = area.value.trim();
      if (!t) return;
      revision = {open: false, text: '', planId: null};
      post('revise', {text: t});
    };
    area.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); sendRev(); } });
    const rf = el('div', 'revision-foot');
    rf.append(button('Cancelar', 'btn ghost', () => { revision.open = false; rv.classList.remove('open'); }), button('Solicitar nuevo plan', 'btn primary', sendRev));
    rv.append(area, rf);
    c.append(foot, rv);
  }

  // ---------- pull requests ----------
  function prsCard(m) {
    const c = el('div', 'card prs');
    const h = el('div', 'card-head'); h.append(el('span', 'card-title', 'Pull requests abiertos'), el('span', 'card-meta', m.repo || '')); c.append(h);
    const list = el('div', 'filelist');
    if (!(m.prs || []).length) list.append(el('div', 'empty', 'No hay pull requests abiertos.'));
    for (const p of m.prs || []) {
      const row = el('div', 'frow');
      const info = el('span', 'fpath', '#' + p.number + ' ' + p.title);
      row.append(info, el('span', 'card-meta', (p.user || '') + ' · ' + (p.head || '') + ' → ' + (p.base || '') + (p.draft ? ' · borrador' : '')), toolBtn(null, 'Revisar', () => post('prOpen', {number: p.number})));
      list.append(row);
    }
    c.append(list);
    const foot = el('div', 'card-foot'); foot.append(button('Revisar mi rama (sin PR)', 'btn ghost', () => post('prLocal'))); c.append(foot);
    return c;
  }
  const prOpenFiles = new Set();
  function prCard(m) {
    const c = el('div', 'card pr');
    const h = el('div', 'card-head');
    h.append(el('span', 'card-title', '#' + m.number + ' ' + m.title), el('span', 'card-meta', (m.user || '') + ' · ' + m.head + ' → ' + m.base));
    h.append(toolBtn('external', '', () => post('openUrl', {url: m.url}), 'Abrir en GitHub'));
    c.append(h);
    const byLine = {};
    const addC = (x, draft) => { const k = x.path + ':' + x.line; (byLine[k] = byLine[k] || []).push({...x, draft}); };
    for (const x of m.comments || []) addC(x, false);
    if (m.draft) for (const x of m.draft.comments) addC(x, true);
    const files = el('div', 'prfiles');
    for (const f of m.files || []) {
      const key = m.id + ':' + f.path;
      const n = (m.comments || []).filter(x => x.path === f.path).length + (m.draft ? m.draft.comments.filter(x => x.path === f.path).length : 0);
      const det = el('details', 'prfile');
      if (prOpenFiles.has(key) || n) det.open = true;
      det.addEventListener('toggle', () => { if (det.open) prOpenFiles.add(key); else prOpenFiles.delete(key); });
      const sum = el('summary');
      sum.append(el('span', 'fpath', f.path), el('span', 'stats', '+' + (f.add || 0) + ' −' + (f.del || 0) + (n ? ' · ' + n + (n === 1 ? ' comentario' : ' comentarios') : '')));
      det.append(sum);
      const tbl = el('div', 'prdiff');
      if (f.binary) tbl.append(el('div', 'empty', 'Archivo binario o demasiado grande.'));
      for (const r of f.rows || []) {
        const line = el('div', 'pl ' + r.t);
        line.append(el('span', 'pn', r.n ? String(r.n) : ''), el('span', 'ps', (r.t === 'add' ? '+' : r.t === 'del' ? '−' : r.t === 'hunk' ? '' : ' ') + r.s));
        tbl.append(line);
        for (const x of (r.n ? byLine[f.path + ':' + r.n] || [] : [])) tbl.append(prComment(m, x));
      }
      if (f.cut) tbl.append(el('div', 'empty', 'El diff es muy largo; el resto está en GitHub.'));
      det.append(tbl);
      files.append(det);
    }
    c.append(files);
    if (m.draft) {
      const d = el('div', 'card-body');
      d.append(el('p', null, 'Revisión de la IA: ' + (m.draft.summary || '')));
      if (m.draft.general && m.draft.general.length) { const ul = el('ul'); for (const g of m.draft.general) ul.append(el('li', null, (g.path ? g.path + (g.line ? ':' + g.line : '') + ' — ' : '') + g.body.split('\n')[0])); d.append(ul); }
      c.append(d);
    }
    const foot = el('div', 'card-foot');
    if (m.published) foot.append(el('span', 'card-state', 'Revisión publicada' + (m.published.comments ? ' · ' + m.published.comments + ' comentarios' : '')));
    if (!m.draft) { const b = button('Revisar con IA', 'btn primary', () => { b.disabled = true; post('prAi', {msgId: m.id}); }); b.disabled = isBusy(); foot.append(b); }
    else {
      const k = m.draft.comments.filter(x => x.keep).length;
      foot.append(button('Publicar ' + k + (k === 1 ? ' comentario' : ' comentarios'), 'btn primary', () => post('prPublish', {msgId: m.id, event: 'comment'})),
        button('Aprobar', 'btn', () => post('prPublish', {msgId: m.id, event: 'approve'})),
        button('Pedir cambios', 'btn', () => post('prPublish', {msgId: m.id, event: 'changes'})));
    }
    c.append(foot);
    return c;
  }
  function prComment(m, x) {
    const box = el('div', 'prc' + (x.draft ? ' draft' + (x.keep ? '' : ' off') : '') + (x.reply ? ' reply' : ''));
    const top = el('div', 'prc-top');
    top.append(el('span', 'prc-who', x.draft ? 'IA · ' + (x.sev || '') : (x.user || '')));
    const tools = el('span', 'prc-tools');
    if (x.draft) tools.append(toolBtn(null, x.keep ? 'Quitar' : 'Incluir', () => post('prToggle', {msgId: m.id, id: x.id})));
    else tools.append(toolBtn(null, 'Responder', () => post('prReply', {msgId: m.id, id: x.id})));
    tools.append(toolBtn(null, 'Arreglar', () => post('prFix', {msgId: m.id, id: x.id}), m.mine ? 'Codex hace el cambio en tu rama' : 'Cambia a la rama del PR para arreglarlo'));
    top.append(tools);
    box.append(top, markdown(x.body).node);
    return box;
  }

  // ---------- automatizaciones ----------
  function autoCard(m) {
    const c = el('div', 'card auto' + (m.ok ? ' ok' : ''));
    const body = el('div', 'card-body');
    body.append(el('p', null, m.text));
    if (m.items && m.items.length) { const ul = el('ul'); for (const it of m.items) ul.append(el('li', null, it)); body.append(ul); }
    c.append(body);
    if (m.output) { const pre = el('pre', 'vout hidden'); pre.textContent = m.output; c.append(pre); }
    const foot = el('div', 'card-foot');
    if (m.fixTask) foot.append(button('Arreglar con la IA', 'btn primary', () => post('task', {text: m.fixTask})));
    for (const a of m.actions || []) foot.append(button(a.label, 'btn', () => post(a.id)));
    if (m.url) foot.append(button('Abrir en GitHub', 'btn ghost', () => post('openUrl', {url: m.url})));
    if (m.output) foot.append(el('span', 'spacer'), toolBtn(null, 'Ver salida', () => c.querySelector('pre').classList.toggle('hidden')));
    if (foot.childNodes.length) c.append(foot);
    return c;
  }

  // ---------- especificación ----------
  const SPEC_TITLES = {requisitos: 'Requisitos', diseno: 'Diseño', tareas: 'Tareas', ejecutando: 'Haciendo las tareas', terminado: 'Terminada'};
  const SPEC_NEXT = {requisitos: 'Aprobar → diseño', diseno: 'Aprobar → tareas', tareas: 'Empezar las tareas'};
  const specRev = {};
  function specCard(m) {
    const c = m.text ? card(m, 'Especificación · ' + (SPEC_TITLES[m.stage] || m.stage), false, m.title) : el('div', 'card');
    if (!m.text) { const h = el('div', 'card-head'); h.append(el('span', 'card-title', 'Especificación · ' + (SPEC_TITLES[m.stage] || m.stage)), el('span', 'card-meta', m.title || '')); c.append(h); }
    c.classList.add('spec');
    if (m.file) c.querySelector('.card-head').append(toolBtn('file', '', () => post('specOpen', {spec: m.spec, which: m.stage}), 'Abrir ' + m.file));
    if (m.tasks && m.tasks.length && m.stage !== 'tareas') {
      const ol = el('ol', 'spec-tasks');
      for (const t of m.tasks) {
        const li = el('li', t.done ? 'done' : (String(t.n) === String(m.current) ? (m.stopped ? 'stopped' : 'current') : ''));
        li.append(el('span', 'spec-check', t.done ? '✓' : String(t.n) === String(m.current) ? '›' : '·'), el('span', null, t.n + '. ' + t.text));
        ol.append(li);
      }
      c.append(ol);
    }
    if (!m.active) return c;
    const foot = el('div', 'card-foot');
    const busy = isBusy();
    if (SPEC_NEXT[m.stage]) {
      const ok = button(SPEC_NEXT[m.stage], 'btn primary', () => { ok.disabled = true; post('specApprove', {spec: m.spec}); });
      ok.disabled = busy;
      const st = specRev[m.id] = specRev[m.id] || {open: false, text: ''};
      const rv = el('div', 'revision' + (st.open ? ' open' : ''));
      const area = el('textarea'); area.placeholder = 'Qué debe cambiar'; area.value = st.text;
      area.addEventListener('input', () => { st.text = area.value; });
      const sendRev = () => { const t = area.value.trim(); if (!t) return; specRev[m.id] = {open: false, text: ''}; post('specRevise', {spec: m.spec, text: t}); };
      area.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); sendRev(); } });
      const rf = el('div', 'revision-foot');
      rf.append(button('Cancelar', 'btn ghost', () => { st.open = false; rv.classList.remove('open'); }), button('Pedir cambios', 'btn primary', sendRev));
      rv.append(area, rf);
      const change = button('Pedir cambios', 'btn', () => { st.open = !st.open; rv.classList.toggle('open', st.open); if (st.open) area.focus(); });
      change.disabled = busy;
      foot.append(ok, change, button('Cerrar', 'btn ghost', () => post('specCancel', {spec: m.spec})));
      c.append(foot, rv);
    } else if (m.stage === 'ejecutando' && (m.paused || !busy)) {
      foot.append(button('Continuar', 'btn primary', () => post('specRun', {spec: m.spec})), button('Cerrar', 'btn ghost', () => post('specCancel', {spec: m.spec})));
      c.append(foot);
    }
    return c;
  }

  // ---------- tarjeta de cambios ----------
  const STATUS = {A: 'Nuevo', M: 'Editado', D: 'Eliminado'};
  function changesCard(m) {
    const c = el('div', 'card changes');
    const h = el('div', 'card-head');
    const files = m.files || [];
    const rev = new Set(m.reverted || []), acc = new Set(m.accepted || []);
    h.append(el('span', 'card-title', files.length + (files.length === 1 ? ' archivo' : ' archivos')));
    const warn = m.risks && m.risks.length ? el('div', 'card-warn', 'Revisión automática — revisa: ' + m.risks.map(r => r.why).join(' · ')) : null;
    const stats = el('span', 'stats');
    stats.append(el('span', 'plus', '+' + (m.add || 0)), el('span', 'minus', '−' + (m.del || 0)));
    h.append(stats);
    const label = {pending: 'Por revisar', accepted: 'Aceptado', reverted: 'Deshecho'}[m.status] || '';
    h.append(el('span', 'card-state push', label));
    c.append(h);
    if (warn) c.append(warn);
    const list = el('div', 'filelist');
    for (const f of files) {
      const row = el('div', 'filerow' + (rev.has(f.path) ? ' reverted' : '') + (acc.has(f.path) ? ' accepted' : ''));
      const name = el('button', 'filename');
      const slash = f.path.lastIndexOf('/');
      name.append(el('span', 'fname', slash >= 0 ? f.path.slice(slash + 1) : f.path));
      if (slash >= 0) name.append(el('span', 'fdir', f.path.slice(0, slash)));
      name.title = f.path + ' — ver cambios';
      name.addEventListener('click', () => post('openDiff', {msgId: m.id, path: f.path}));
      const st = el('span', 'fstatus', rev.has(f.path) ? 'Deshecho' : STATUS[f.status] || f.status);
      const nums = el('span', 'stats');
      if (f.binary) nums.append(el('span', null, 'binario'));
      else { if (f.add || !f.del) nums.append(el('span', 'plus', '+' + f.add)); if (f.del) nums.append(el('span', 'minus', '−' + f.del)); }
      const acts = el('span', 'rowacts');
      if (m.status === 'pending' && !rev.has(f.path)) {
        acts.append(toolBtn('diff', '', () => post('openDiff', {msgId: m.id, path: f.path}), 'Ver cambios'));
        if (f.status !== 'D') acts.append(toolBtn('external', '', () => post('openFile', {path: f.path}), 'Abrir archivo'));
        acts.append(toolBtn('undo', '', () => post('revertFile', {msgId: m.id, path: f.path}), 'Deshacer este archivo'));
      }
      row.append(name, st, nums, acts);
      list.append(row);
    }
    c.append(list);
    const foot = el('div', 'card-foot');
    if (m.status === 'pending') {
      foot.append(button('Aceptar todo', 'btn primary', () => post('acceptAll', {msgId: m.id})),
        button('Deshacer todo', 'btn', () => post('revertAll', {msgId: m.id})));
    } else if (m.status === 'accepted') {
      foot.append(button('Subir a GitHub', 'btn', () => post('gitOpen'), 'Commit y push de los cambios'));
      foot.append(el('span', 'spacer'), toolBtn('undo', 'Deshacer', () => post('revertAll', {msgId: m.id}), 'Restaurar el estado anterior a estos cambios'));
    }
    if (snap.state === 'idle' && m.files && m.files.length && m.status !== 'reverted') foot.append(button('Explícame los cambios', 'btn ghost', () => post('explainChanges', {msgId: m.id}), 'Qué cambió y por qué, para aprender'));
    if (foot.childNodes.length) c.append(foot);
    return c;
  }

  // ---------- tarjeta de Git ----------
  // ---------- ojos para programas de terminal ----------
  function terminalCard(m) {
    const bad = !m.ok;
    const c = el('div', 'card vista salida' + (bad ? ' fail' : ' ok'));
    const h = el('div', 'card-head');
    const st = m.timedOut ? 'Sigue corriendo (se detuvo a los ' + Math.round(m.ms / 1000) + ' s)' : bad ? (m.issues.length ? m.issues.length + (m.issues.length === 1 ? ' error' : ' errores') : 'Falló') : 'Terminó bien';
    h.append(icon('terminal'), el('span', 'card-title', m.command), el('span', 'vista-status', st));
    c.append(h);
    const pre = el('pre', 'term-out', String(m.output || '(sin salida)').split('\n').slice(-40).join('\n'));
    c.append(pre);
    if (m.issues && m.issues.length) {
      const list = el('div', 'filelist');
      for (const i of m.issues) { const row = el('div', 'vrow vista-issue'); row.append(el('span', 'vkind', 'Error'), el('span', 'vlabel', i.text)); list.append(row); }
      c.append(list);
    }
    const foot = el('div', 'card-foot'); const row = el('div', 'actions-row');
    if (bad && snap.state === 'idle') row.append(button('Que la IA lo corrija', 'btn primary', () => post('terminalFix', {msgId: m.id})));
    row.append(button('Volver a ejecutar', 'btn', () => post('terminalRerun', {})));
    foot.append(row); c.append(foot);
    return c;
  }

  // ---------- búsqueda en el proyecto ----------
  function searchCard(m) {
    const c = el('div', 'card busqueda');
    const h = el('div', 'card-head');
    h.append(icon('search'), el('span', 'card-title', 'Búsqueda: ' + m.query), el('span', 'vista-status', (m.results || []).length + ((m.results || []).length === 1 ? ' resultado' : ' resultados') + (m.semantic ? ' · semántica' : '')));
    c.append(h);
    const list = el('div', 'searchlist');
    if (!(m.results || []).length) list.append(el('div', 'muted pad', 'Sin resultados. Prueba con otras palabras o con el nombre de una función.'));
    for (const r of m.results || []) {
      const item = el('button', 'sres');
      item.title = 'Abrir ' + r.file + ':' + r.start;
      const top = el('div', 'sres-head');
      top.append(el('span', 'sres-file', r.file + ':' + r.start), r.symbol ? el('span', 'sres-sym', r.symbol) : el('span'));
      const pre = el('pre', 'sres-pre', (r.preview || '').split('\n').map(l => l.replace(/^\d+\| /, '')).join('\n'));
      item.append(top, pre);
      item.addEventListener('click', () => post('openAt', {path: r.file, line: r.start}));
      list.append(item);
    }
    c.append(list);
    if (m.stats) c.append(el('div', 'muted small pad', 'Índice local: ' + m.stats.files + ' archivos, ' + m.stats.symbols + ' funciones y clases. ' + (m.semantic ? '' : 'Para búsqueda semántica, descarga un modelo de embeddings en Ollama (p. ej. nomic-embed-text).')));
    return c;
  }

  // ---------- tareas en paralelo ----------
  const PAR_STATUS = {running: 'Trabajando…', done: 'Lista para revisar', error: 'Falló', applied: 'Aplicada al proyecto', discarded: 'Descartada', stopped: 'Detenida'};
  function parallelCard(m) {
    const c = el('div', 'card paralela ' + m.status);
    const h = el('div', 'card-head');
    h.append(icon(m.status === 'running' ? 'dot' : m.status === 'done' || m.status === 'applied' ? 'check' : 'dot'), el('span', 'card-title', 'En paralelo'), el('span', 'vista-status', PAR_STATUS[m.status] || m.status));
    c.append(h);
    c.append(el('div', 'par-task', m.task));
    if (m.status === 'running') {
      const secs = Math.max(0, Math.round((Date.now() - (m.started || Date.now())) / 1000));
      c.append(el('div', 'muted small par-note', 'Codex trabaja en una copia aparte (rama ' + m.branch + '). Puedes seguir usando el chat.' + (m.dirty ? ' Parte del último commit: tus cambios sin guardar en Git no están en esa copia.' : '') + ' · ' + (secs >= 60 ? Math.floor(secs / 60) + ' min' : secs + ' s')));
    }
    if (m.files && m.files.length && ['done', 'applied'].includes(m.status)) {
      const list = el('div', 'filelist');
      for (const f of m.files.slice(0, 20)) { const r = el('div', 'vrow'); r.append(el('span', 'vkind', {A: 'nuevo', M: 'cambio', D: 'borrado', R: 'movido'}[f.status] || f.status), el('span', 'vlabel', f.path)); list.append(r); }
      if (m.files.length > 20) list.append(el('div', 'muted small pad', '… y ' + (m.files.length - 20) + ' más'));
      c.append(list);
    }
    if (m.status === 'done' && m.files && !m.files.length) c.append(el('div', 'muted small par-note', 'No cambió archivos.'));
    if (m.result && m.status !== 'running') { const res = el('div', 'par-result'); inline(res, m.result.slice(0, 1200)); c.append(res); }
    if (m.error) c.append(el('div', 'par-error', m.error));
    const row = el('div', 'actions-row');
    if (m.status === 'running') row.append(button('Detener', 'btn ghost', () => post('parallelStop', {msgId: m.id})));
    if (m.status === 'done' && m.files && m.files.length) row.append(button('Aplicar al proyecto', 'btn primary', () => post('parallelApply', {msgId: m.id})), button('Ver cambios', 'btn', () => post('parallelDiff', {msgId: m.id})));
    if (['done', 'error', 'stopped'].includes(m.status)) row.append(button('Descartar', 'btn ghost', () => post('parallelDiscard', {msgId: m.id})));
    if (row.childNodes.length) { const foot = el('div', 'card-foot'); foot.append(row); c.append(foot); }
    return c;
  }

  function gitCard(m) {
    const c = el('div', 'card git');
    const h = el('div', 'card-head');
    h.append(icon('branch'), el('span', 'card-title', 'Subir a GitHub'));
    if (m.remote) h.append(el('span', 'card-meta ellipsis', m.remote.replace(/^https?:\/\/|^git@/, '').replace(/\.git$/, '')));
    c.append(h);
    const body = el('div', 'card-body form');
    if (m.status === 'form' || m.status === 'working') {
      const dr = gitDraft[m.id] || (gitDraft[m.id] = {message: m.message, newBranch: false, branch: m.suggestedBranch});
      const msgLabel = el('label', 'field');
      msgLabel.append(el('span', 'field-label', 'Mensaje del commit'));
      const msgIn = el('input'); msgIn.type = 'text'; msgIn.value = dr.message;
      msgIn.addEventListener('input', () => { dr.message = msgIn.value; });
      msgLabel.append(msgIn);
      const chk = el('label', 'check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = dr.newBranch;
      chk.append(cb, el('span', null, 'Crear rama nueva'), el('span', 'muted', dr.newBranch ? '' : 'actual: ' + (m.branch || '—')));
      const brLabel = el('label', 'field' + (dr.newBranch ? '' : ' hidden'));
      const brIn = el('input'); brIn.type = 'text'; brIn.value = dr.branch;
      brIn.addEventListener('input', () => { dr.branch = brIn.value; });
      brLabel.append(el('span', 'field-label', 'Nombre de la rama'), brIn);
      cb.addEventListener('change', () => { dr.newBranch = cb.checked; brLabel.classList.toggle('hidden', !cb.checked); chk.lastChild.textContent = cb.checked ? '' : 'actual: ' + (m.branch || '—'); });
      body.append(msgLabel);
      if (m.body) {
        const det = el('details', 'commitbody');
        det.append(el('summary', null, 'Descripción del commit'), el('pre', 'vout', m.body));
        body.append(det);
      }
      body.append(chk, brLabel);
      c.append(body);
      const foot = el('div', 'card-foot');
      const working = m.status === 'working';
      const go = button(working ? 'Subiendo…' : 'Commit y subir', 'btn primary', () => post('gitSubmit', {msgId: m.id, message: dr.message, newBranch: dr.newBranch, branch: dr.branch, push: true}));
      const only = button('Solo commit', 'btn', () => post('gitSubmit', {msgId: m.id, message: dr.message, newBranch: dr.newBranch, branch: dr.branch, push: false}));
      const cancel = button('Cancelar', 'btn ghost', () => post('gitCancel', {msgId: m.id}));
      [go, only, cancel].forEach(b => { b.disabled = working; });
      foot.append(go, only, cancel);
      c.append(foot);
    } else {
      if (m.status === 'error' && m.explain) {
        body.append(el('div', 'errtitle', m.explain.title), el('p', 'errdetail', m.explain.detail));
        c.append(body);
        const foot = el('div', 'card-foot');
        if (m.explain.actions && m.explain.actions.length) foot.append(actionButtons(m.explain.actions, m.id, true));
        const pre = el('pre', 'vout hidden'); pre.textContent = m.text || '';
        foot.append(el('span', 'spacer'), toolBtn(null, 'Detalle técnico', () => pre.classList.toggle('hidden')));
        c.append(foot, pre);
        return c;
      }
      body.append(el('div', m.status === 'error' ? 'error-text' : null, m.status === 'cancelled' ? 'Cancelado.' : (m.text || '')));
      c.append(body);
      if (m.status === 'done' && m.result) {
        const foot = el('div', 'card-foot');
        const canPR = m.result.pushed && m.result.branch && m.result.defaultBranch && m.result.branch !== m.result.defaultBranch;
        if (canPR) {
          if (m.pr && m.pr.url) {
            const a = el('a', 'btn primary', m.pr.created ? 'Ver Pull Request' : m.pr.existing ? 'Ver Pull Request existente' : 'Abrir Pull Request en GitHub'); a.href = m.pr.url;
            foot.append(a);
          } else {
            const pr = button(m.prStatus === 'working' ? 'Creando…' : 'Crear Pull Request', 'btn primary', () => post('createPR', {msgId: m.id}), 'Propone fusionar ' + m.result.branch + ' en ' + m.result.defaultBranch);
            pr.disabled = m.prStatus === 'working';
            foot.append(pr);
          }
        }
        if (m.result.url) { const a = el('a', 'btn ghost', 'Ver en GitHub'); a.href = m.result.url; foot.append(a); }
        if (m.prStatus === 'error') foot.append(el('span', 'error-text small', m.prError || ''));
        if (foot.childNodes.length) c.append(foot);
      }
    }
    return c;
  }

  function verifyCard(m) {
    const c = el('div', 'card verify' + (m.ok ? ' ok' : ' fail'));
    const h = el('div', 'card-head');
    h.append(icon(m.ok ? 'check' : 'stop'), el('span', 'card-title', m.text));
    c.append(h);
    const list = el('div', 'filelist');
    for (const r of (m.results || [])) {
      const row = el('div', 'vrow');
      row.append(el('span', 'vlabel', r.label), el('span', 'fstatus', r.skipped ? 'Omitido' : r.ok ? 'Correcto' : 'Falló'));
      list.append(row);
      if (!r.ok && r.output) {
        const pre = el('pre', 'vout'); pre.textContent = r.output.split('\n').slice(-25).join('\n');
        list.append(pre);
      }
    }
    c.append(list);
    if (m.actions && m.actions.length) { const f = el('div', 'card-foot'); f.append(actionButtons(m.actions, m.id, true)); c.append(f); }
    return c;
  }

  // ---------- ojos: capturas del proyecto ----------
  const VIEW_NAMES = {escritorio: 'Escritorio', tableta: 'Tableta', movil: 'Móvil', ventana: 'Ventana'};
  function vistaCard(m) {
    const problems = (m.issues || []).length;
    const c = el('div', 'card vista' + (problems ? ' fail' : ' ok'));
    const h = el('div', 'card-head');
    const title = m.manual ? 'Vista actual' : m.label === 'después' ? 'Cómo quedó' : /^corrección/.test(m.label || '') ? 'Después de corregir' : 'Vista';
    h.append(icon('eye'), el('span', 'card-title', title));
    const status = m.verdict === 'ok' ? 'Revisado: se ve bien' : m.verdict === 'fixed' ? 'Corregido tras revisar' : problems ? problems + (problems === 1 ? ' problema' : ' problemas') : 'Sin errores';
    h.append(el('span', 'vista-status', status));
    c.append(h);
    // Antes / después
    let showing = 'after';
    const hasBefore = m.before && m.before.shots && m.before.shots.length;
    const grid = el('div', 'vista-grid');
    const paint = () => {
      grid.textContent = '';
      const list = showing === 'before' ? m.before.shots : (m.shots || []);
      for (const s of list) {
        const f = el('figure', 'vista-shot ' + s.view);
        const img = el('img'); img.src = s.uri; img.alt = VIEW_NAMES[s.view] || s.view; img.loading = 'lazy';
        img.title = 'Abrir en grande';
        img.addEventListener('click', () => post('eyesOpen', {path: s.path}));
        f.append(img, el('figcaption', '', (VIEW_NAMES[s.view] || s.view) + (s.width ? ' · ' + s.width + ' px' : '')));
        grid.append(f);
      }
    };
    if (hasBefore) {
      const seg = el('div', 'vista-seg');
      const bA = button('Antes', 'segbtn', () => { showing = 'before'; bA.classList.add('on'); bD.classList.remove('on'); paint(); });
      const bD = button('Después', 'segbtn on', () => { showing = 'after'; bD.classList.add('on'); bA.classList.remove('on'); paint(); });
      seg.append(bA, bD);
      c.append(seg);
    }
    paint();
    c.append(grid);
    if (problems) {
      const list = el('div', 'filelist');
      for (const i of m.issues) {
        const row = el('div', 'vrow vista-issue');
        row.append(el('span', 'vkind', i.kind), el('span', 'vlabel', i.text));
        list.append(row);
      }
      c.append(list);
    }
    if (m.fix) { const p = el('div', 'vista-fix', m.fix); c.append(p); }
    if (m.design) {
      const dz = el('div', 'design-box');
      const dh = el('div', 'design-head');
      const sc = m.design.score;
      dh.append(el('span', 'design-label', 'Diseño'), el('span', 'design-score ' + (sc >= 85 ? 'good' : sc >= 65 ? 'mid' : 'bad'), sc + '/100'));
      dz.append(dh);
      for (const i of m.design.issues.slice(0, 6)) { const r = el('div', 'design-issue ' + i.sev); r.append(el('span', 'design-title', i.title), el('span', 'muted small', i.fix)); dz.append(r); }
      if (!m.design.issues.length) dz.append(el('div', 'muted small', 'No se ve nada de lo típico de los diseños hechos con IA.'));
      c.append(dz);
    }
    const foot = el('div', 'card-foot');
    const row = el('div', 'actions-row');
    if (snap.state === 'idle') row.append(button('Que la IA lo corrija', 'btn' + (problems ? ' primary' : ''), () => post('eyesFix', {msgId: m.id})));
    if (snap.state === 'idle' && m.design && m.design.issues.length) row.append(button('Mejorar diseño', 'btn' + (!problems ? ' primary' : ''), () => post('designFix', {msgId: m.id}), 'La IA corrige lo que se detectó en el diseño'));
    row.append(button('Volver a mirar', 'btn', () => post('eyesLook', {})));
    foot.append(row); c.append(foot);
    return c;
  }

  // ---------- errores explicados ----------
  function actionButtons(actions, msgId, primaryFirst) {
    const wrap = el('div', 'actions-row');
    (actions || []).forEach((a, i) => wrap.append(button(a.label, 'btn' + (primaryFirst && i === 0 ? ' primary' : ''), () => post('action', {id: a.id, msgId}))));
    return wrap;
  }
  function errorCard(m) {
    const c = el('div', 'card errcard');
    const h = el('div', 'card-head');
    h.append(icon('warn'), el('span', 'card-title', m.explain.title));
    c.append(h);
    const body = el('div', 'card-body');
    if (m.prefix) body.append(el('div', 'muted small', m.prefix));
    body.append(el('p', 'errdetail', m.explain.detail));
    c.append(body);
    const foot = el('div', 'card-foot');
    if (m.explain.actions && m.explain.actions.length) foot.append(actionButtons(m.explain.actions, m.id, true));
    if (m.raw) {
      const tech = toolBtn(null, 'Detalle técnico', () => { pre.classList.toggle('hidden'); }, 'Ver el mensaje original');
      const rep = toolBtn(null, 'Reportar', () => post('reportIssue', {msgId: m.id}), 'Abrir un informe para GitHub (sin tus datos)');
      foot.append(el('span', 'spacer'), rep, tech);
    }
    c.append(foot);
    const pre = el('pre', 'vout hidden');
    pre.textContent = m.raw || '';
    c.append(pre);
    return c;
  }

  // ---------- asistente de configuración ----------
  const STATUS_ICON = {ok: 'check', warn: 'warn', error: 'x', skip: 'dot'};
  function setupList(checks, msgId) {
    const list = el('div', 'setuplist');
    for (const ck of (checks || [])) {
      const row = el('div', 'setuprow ' + ck.status);
      const ic = icon(STATUS_ICON[ck.status] || 'dot', 'st');
      const txt = el('div', 'setuptext');
      txt.append(el('div', 'setuplabel', ck.label), el('div', 'setupdetail', ck.detail || ''));
      row.append(ic, txt);
      if (ck.action) row.append(button(ck.action.label, 'btn' + (ck.status === 'error' ? ' primary' : ''), () => post('action', {id: ck.action.id, msgId})));
      list.append(row);
    }
    return list;
  }
  // ---------- seguridad ----------
  const SEV_NAME = {alta: 'Grave', media: 'Media', baja: 'Baja'};
  function securityCard(m) {
    const running = m.status === 'running';
    const n = m.counts || {alta: 0, media: 0, baja: 0};
    const deps = m.deps || [];
    const total = (m.total || 0) + deps.length;
    const c = el('div', 'card vista seguridad ' + (running ? '' : n.alta || deps.some(d => d.vulns.some(v => v.sev === 'alta')) ? 'fail' : total ? 'warnc' : 'ok'));
    const h = el('div', 'card-head');
    const title = m.scope === 'project' ? 'Revisión de seguridad' : m.scope === 'publish' ? 'Antes de publicar' : 'Seguridad de los cambios';
    const st = running ? 'Revisando…' : !total ? 'Sin problemas' : [n.alta ? n.alta + (n.alta === 1 ? ' grave' : ' graves') : '', n.media ? n.media + (n.media === 1 ? ' medio' : ' medios') : '', n.baja ? n.baja + (n.baja === 1 ? ' leve' : ' leves') : '', deps.length ? deps.length + (deps.length === 1 ? ' dependencia' : ' dependencias') : ''].filter(Boolean).join(' · ');
    h.append(icon('shield'), el('span', 'card-title', title), el('span', 'vista-status', st));
    c.append(h);
    if (m.status === 'error') { c.append(el('div', 'par-error', m.error || '')); return c; }
    if (running) return c;
    const body = el('div', 'card-body');
    if (!total) body.append(el('div', 'muted small', m.scope === 'project' ? 'No se encontraron problemas conocidos en el código' + (m.depsChecked ? ' ni en ' + m.depsChecked + ' dependencias' : '') + '. Ninguna revisión automática encuentra todo: revisa a mano lo que maneje dinero o datos personales.' : 'No se encontraron problemas.'));
    const list = el('div', 'seclist');
    for (const f of (m.findings || []).slice(0, 25)) {
      const row = el('div', 'secrow ' + f.sev);
      const top = el('div', 'sectop');
      top.append(el('span', 'secsev', SEV_NAME[f.sev] || f.sev), el('span', 'sectitle', f.title));
      if (f.source && f.source !== 'Arkon') { const so = el('span', 'secsrc', f.source); if (f.source !== 'IA') so.dataset.raw = '1'; top.append(so); }
      if (f.file && f.file !== '.gitignore' || f.line) {
        const loc = el('button', 'seclink', f.file + (f.line ? ':' + f.line : ''));
        loc.dataset.raw = '1';
        loc.addEventListener('click', () => post('openAt', {path: f.file, line: Math.max(1, f.line || 1)}));
        top.append(loc);
      }
      row.append(top);
      if (f.snippet) { const code = el('code', 'secsnip', f.snippet); code.dataset.raw = '1'; row.append(code); }
      if (f.detail) row.append(el('div', 'secfix', f.detail));
      row.append(el('div', 'secfix', f.fix));
      list.append(row);
    }
    for (const d of deps.slice(0, 15)) {
      const worst = d.vulns.some(v => v.sev === 'alta') ? 'alta' : d.vulns.some(v => v.sev === 'media') ? 'media' : 'baja';
      const row = el('div', 'secrow ' + worst);
      const top = el('div', 'sectop');
      const nm = el('code', 'sectitle', d.name + '@' + d.version); nm.dataset.raw = '1';
      top.append(el('span', 'secsev', SEV_NAME[worst]), nm, el('span', 'muted small', d.vulns.length + (d.vulns.length === 1 ? ' falla conocida' : ' fallas conocidas')));
      row.append(top);
      const fixed = d.vulns.map(v => v.fixed).filter(Boolean).sort().pop();
      row.append(el('div', 'secfix', (d.vulns[0].summary ? d.vulns[0].summary + ' — ' : '') + (fixed ? 'Actualiza al menos a ' + fixed + '.' : 'Actualiza a la última versión.')));
      list.append(row);
    }
    if (m.tools && m.tools.length) {
      const tr = el('div', 'sectools');
      for (const tt of m.tools) {
        const chip = el('span', 'sectool ' + tt.status);
        const nm = el('span', null, tt.label); nm.dataset.raw = '1';
        chip.append(nm, el('span', 'muted', tt.status === 'ok' ? '· ' + tt.count : tt.status === 'missing' ? '· no instalada' : tt.status === 'private' ? '· no en modo privado' : '· error'));
        chip.title = tt.what + (tt.error ? ' — ' + tt.error : '');
        if (tt.status === 'missing' && snap.state === 'idle') { const ib = button('Instalar', 'linkbtn', () => post('securityInstall', {tool: tt.id}), 'Abre una terminal con el comando para instalar ' + tt.label); chip.append(ib); }
        tr.append(chip);
      }
      body.append(tr);
    }
    if (m.aiStatus === 'running') body.append(el('div', 'muted small', 'La IA está leyendo las partes delicadas del proyecto…'));
    else if (m.aiStatus === 'done') body.append(el('div', 'muted small', 'Auditoría con IA: ' + (m.aiCount || 0) + ' ' + ((m.aiCount || 0) === 1 ? 'hallazgo' : 'hallazgos') + ' en ' + (m.aiFiles || []).length + ' archivos delicados.'));
    else if (m.aiNote) body.append(el('div', 'muted small', m.aiNote));
    if (list.childNodes.length) body.append(list);
    if ((m.total || 0) > (m.findings || []).length) body.append(el('div', 'muted small', 'Y ' + ((m.total || 0) - (m.findings || []).length) + ' más.'));
    if (m.depsError) body.append(el('div', 'muted small', m.depsError));
    c.append(body);
    const row = el('div', 'actions-row');
    if (total && snap.state === 'idle' && !m.fixing) row.append(button('Que la IA lo corrija', 'btn primary', () => post('securityFix', {msgId: m.id})));
    if (m.scope === 'project' && snap.state === 'idle' && m.status === 'done' && !m.aiStatus) row.append(button('Auditoría con IA', 'btn', () => post('securityAi', {msgId: m.id}), 'La IA lee las partes delicadas (sesión, permisos, pagos, datos personales) y busca errores de lógica que las reglas no ven'));
    if (m.scope === 'project' && m.status === 'done' && snap.state === 'idle') row.append(button('Exportar informe', 'btn ghost', () => post('securityReport', {msgId: m.id}), 'Guarda un informe en Markdown para compartir (sin los valores de las claves)'));
    if (m.scope === 'project' && snap.state === 'idle') row.append(button('Pruebas de ataque', 'btn', () => post('attackTests'), 'La IA escribe pruebas que intentan romper la app (XSS, inyección, entrar sin sesión) y corrige lo que encuentre'));
    if (m.scope !== 'project' && snap.state === 'idle') row.append(button('Revisar todo el proyecto', 'btn ghost', () => post('securityAudit')));
    if (row.childNodes.length) { const foot = el('div', 'card-foot'); foot.append(row); c.append(foot); }
    return c;
  }

  // ---------- proyectos de GitHub ----------
  let ghFilter = '', ghGroup = 'all';
  function ago(iso) {
    const ms = Date.now() - new Date(iso).getTime();
    if (!iso || isNaN(ms)) return '';
    const d = Math.floor(ms / 86400000);
    if (d < 1) return 'hoy'; if (d === 1) return 'ayer'; if (d < 30) return 'hace ' + d + ' días';
    const mo = Math.floor(d / 30); if (mo < 12) return 'hace ' + mo + (mo === 1 ? ' mes' : ' meses');
    const y = Math.floor(mo / 12); return 'hace ' + y + (y === 1 ? ' año' : ' años');
  }
  function renderGithub() {
    const p = $('panel');
    const gh = snap.github || {};
    p.replaceChildren();
    const top = el('div', 'gh-top');
    top.append(toolBtn('back', 'Volver', () => post('view', {view: 'chat'}), 'Volver al chat'), el('span', 'gh-title', 'Proyectos de GitHub'));
    if (gh.signedIn) { const u = el('span', 'gh-user', '@' + gh.user); u.dataset.raw = '1'; top.append(el('span', 'spacer'), u, toolBtn('refresh', '', () => post('githubRefresh'), 'Actualizar la lista'), toolBtn(null, 'Cerrar sesión', () => post('githubSignOut'))); }
    p.append(top);
    if (!gh.signedIn) {
      const box = el('div', 'gh-login');
      box.append(icon('github'), el('div', 'ptitle', 'Conecta tu cuenta de GitHub'), el('div', 'muted', 'Para ver tus repositorios y los de las organizaciones donde tienes acceso, abrirlos en línea sin descargarlos, o clonarlos. El acceso se guarda cifrado en tu computadora y solo se usa para hablar con GitHub.'));
      const opts = el('div', 'gh-methods');
      const choice = (title, desc, method, primary) => { const b = el('button', 'wchoice' + (primary ? ' primary' : '')); b.append(el('div', 'wtitle', title), el('div', 'muted small', desc)); b.addEventListener('click', () => post('githubSignIn', {method})); return b; };
      opts.append(choice('Con GitHub CLI', 'Usa la sesión de gh (gh auth login). Recomendado en Linux.', 'gh', true),
        choice('Con el editor', 'Inicio de sesión de GitHub del editor, en el navegador.', 'vscode'),
        choice('Con un token personal', 'Pega un token de github.com/settings/tokens.', 'token'));
      box.append(opts);
      p.append(box);
      return;
    }
    if (gh.error) p.append(el('div', 'par-error', gh.error));
    const bar = el('div', 'gh-bar');
    const search = el('input', 'gh-search'); search.type = 'search'; search.placeholder = 'Buscar repositorio…'; search.value = ghFilter;
    search.addEventListener('input', () => { ghFilter = search.value; paintList(); });
    const srow = el('div', 'gh-srow');
    srow.append(search, button('Nuevo repositorio', 'btn primary', () => post('githubNewRepo'), 'Crea un repositorio en GitHub con una plantilla y lo abre en línea'));
    bar.append(srow);
    const repos = gh.repos || [];
    const owners = [...new Set(repos.filter(r => r.owner !== gh.user).map(r => r.owner))];
    const seg = el('div', 'gh-seg');
    const groups = [['all', 'Todos'], ['mine', 'Míos'], ...owners.slice(0, 6).map(o => ['o:' + o, o])];
    for (const [id, label] of groups) { const b = button(label, 'segbtn' + (ghGroup === id ? ' on' : ''), () => { ghGroup = id; renderGithub(); }); if (id.startsWith('o:')) b.dataset.raw = '1'; seg.append(b); }
    bar.append(seg);
    p.append(bar);
    const list = el('div', 'gh-list');
    p.append(list);
    function paintList() {
      list.replaceChildren();
      if (gh.loading && !repos.length) { list.append(el('div', 'muted pad', 'Cargando tus repositorios…')); return; }
      const q = ghFilter.trim().toLowerCase();
      const shown = repos.filter(r => (ghGroup === 'all' || (ghGroup === 'mine' ? r.owner === gh.user : r.owner === ghGroup.slice(2))) && (!q || (r.full + ' ' + r.description).toLowerCase().includes(q)));
      if (!shown.length) { list.append(el('div', 'muted pad', repos.length ? 'Nada coincide con la búsqueda.' : 'No hay repositorios en esta cuenta.')); return; }
      for (const r of shown.slice(0, 200)) {
        const row = el('div', 'gh-row');
        const info = el('div', 'gh-info');
        const name = el('div', 'gh-name'); name.dataset.raw = '1';
        name.append(el('span', 'gh-owner', r.owner + ' / '), el('span', null, r.name));
        const tags = el('div', 'gh-tags');
        if (r.private) tags.append(el('span', 'gh-tag', 'Privado'));
        if (!r.canPush) tags.append(el('span', 'gh-tag', 'Solo lectura'));
        if (r.fork) tags.append(el('span', 'gh-tag', 'Fork'));
        if (r.archived) tags.append(el('span', 'gh-tag', 'Archivado'));
        info.append(name);
        if (r.description) { const de = el('div', 'muted small gh-desc', r.description); de.dataset.raw = '1'; info.append(de); }
        const meta = el('div', 'gh-meta');
        if (r.language) { const lg = el('span', null, r.language); lg.dataset.raw = '1'; meta.append(lg); }
        meta.append(el('span', null, 'Actualizado ' + ago(r.pushedAt)));
        info.append(tags, meta);
        const acts = el('div', 'gh-acts');
        acts.append(button('Abrir en línea', 'btn primary', () => post('githubOpenOnline', {full: r.full}), 'Se abre aquí con los archivos directo de GitHub; no se descarga nada'),
          button('Clonar', 'btn', () => post('githubClone', {full: r.full}), 'Descarga el proyecto completo a una carpeta de tu computadora (git clone)'),
          toolBtn('external', '', () => post('githubOpenWeb', {full: r.full}), 'Ver en github.com'));
        row.append(info, acts);
        list.append(row);
      }
      if (shown.length > 200) list.append(el('div', 'muted small pad', 'Mostrando 200 de ' + shown.length + '. Usa la búsqueda.'));
    }
    paintList();
  }
  function renderOnlineBar() {
    const on = snap.github && snap.github.online;
    let ob = $('onlinebar');
    if (!on) { if (ob) ob.remove(); return; }
    if (!ob) { ob = el('div', 'onlinebar'); ob.id = 'onlinebar'; const th = $('thread'); th.parentNode.insertBefore(ob, th); }
    ob.replaceChildren();
    const name = el('span', 'ob-name'); name.dataset.raw = '1'; name.textContent = on.full;
    const br = el('button', 'ob-branch'); br.dataset.raw = '1'; br.append(icon('branch'), el('span', null, on.branch)); br.title = 'Cambiar de rama o crear una nueva'; br.addEventListener('click', () => post('githubBranch'));
    ob.append(icon('github'), el('span', 'ob-label', 'En línea'), name, br);
    if (on.readOnly) ob.append(el('span', 'gh-tag', 'Solo lectura'));
    ob.append(el('span', 'spacer'));
    if (on.changes) {
      ob.append(el('span', 'ob-count', on.changes + (on.changes === 1 ? ' cambio' : ' cambios')));
      ob.append(button('Subir a GitHub', 'btn primary small', () => post('githubPush')), toolBtn('x', '', () => post('githubDiscard'), 'Descartar los cambios sin subir'));
    } else ob.append(el('span', 'muted small', 'Sin cambios'));
    ob.append(toolBtn('download', '', () => post('githubClone', {full: on.full}), 'Clonar a tu computadora'));
  }

  // ---------- publicar ----------
  function publishCard(m) {
    const c = el('div', 'card vista ' + (m.status === 'error' ? 'fail' : 'ok'));
    const h = el('div', 'card-head');
    const st = {running: m.step || 'Publicando…', done: 'Publicado', error: 'No se publicó', login: 'Falta iniciar sesión'}[m.status] || '';
    h.append(icon(m.status === 'done' ? 'check' : 'dot'), el('span', 'card-title', 'Publicar en ' + m.label), el('span', 'vista-status', st));
    c.append(h);
    const body = el('div', 'card-body');
    if (m.status === 'done') {
      if (m.url) { const a = el('div', 'pub-url'); a.dataset.raw = '1'; a.textContent = m.url; body.append(a); }
      else body.append(el('div', 'muted small', 'Listo. Revisa la dirección en tu panel de ' + m.label + '.'));
    } else if (m.status === 'login') {
      body.append(el('div', 'muted small', 'Inicia sesión en ' + m.label + ' una sola vez (se abre una terminal) y vuelve a publicar.'));
    } else if (m.status === 'error') {
      body.append(el('div', 'par-error', m.error || ''));
      if (m.output) body.append(el('pre', 'term-out', m.output.split('\n').slice(-25).join('\n')));
    }
    if (body.childNodes.length) c.append(body);
    const row = el('div', 'actions-row');
    if (m.status === 'done' && m.url) row.append(button('Abrir', 'btn primary', () => post('publishOpen', {msgId: m.id})), button('Copiar enlace', 'btn', () => { navigator.clipboard && navigator.clipboard.writeText(m.url); }));
    if (m.status === 'login') row.append(button('Iniciar sesión', 'btn primary', () => post('publishLogin', {msgId: m.id})), button('Publicar de nuevo', 'btn', () => post('task', {text: '/publicar ' + m.provider})));
    if (m.status === 'error' && snap.state === 'idle') row.append(button('Que la IA lo corrija', 'btn primary', () => post('task', {text: 'Al publicar en ' + m.label + ' falló: ' + (m.error || '') + '\n' + (m.output || '').slice(-1500) + '\nCorrige lo necesario para que se pueda publicar.'})), button('Reintentar', 'btn', () => post('task', {text: '/publicar ' + m.provider})));
    if (row.childNodes.length) { const foot = el('div', 'card-foot'); foot.append(row); c.append(foot); }
    return c;
  }

  // ---------- asistente de primer uso ----------
  function welcomeCard(m) {
    const c = el('div', 'card welcome');
    const h = el('div', 'card-head');
    const steps = ['lang', 'tools', 'mode', 'try'];
    const idx = Math.max(0, steps.indexOf(m.step));
    h.append(el('span', 'card-title', 'Bienvenido a Arkon'), el('span', 'vista-status', m.status === 'open' ? (idx + 1) + ' / 4' : 'Listo'));
    if (m.status === 'open') { const tl = el('div', 'card-tools'); tl.append(toolBtn(null, 'Omitir', () => post('welcome', {step: 'skip'}))); h.append(tl); }
    c.append(h);
    if (m.status !== 'open') return c;
    const body = el('div', 'card-body');
    const choice = (title, desc, onClick, primary) => { const b = el('button', 'wchoice' + (primary ? ' primary' : '')); b.append(el('div', 'wtitle', title), el('div', 'muted small', desc)); b.addEventListener('click', onClick); return b; };
    if (m.step === 'lang') {
      body.append(el('div', 'wq', 'Idioma · Language'));
      const row = el('div', 'wrow'); row.dataset.raw = '1';
      row.append(choice('Español', 'Interfaz y respuestas en español', () => post('welcome', {step: 'lang', value: 'es'}), true), choice('English', 'Interface and replies in English', () => post('welcome', {step: 'lang', value: 'en'})));
      body.append(row);
    } else if (m.step === 'tools') {
      body.append(el('div', 'wq', 'Tus herramientas'), el('div', 'muted small', 'Arkon usa tus propias cuentas. Nada se comparte ni se guarda fuera de tu computadora.'));
      if (m.checking) body.append(el('div', 'muted pad', 'Revisando…'));
      else { const l = setupList(m.checks || [], m.id); body.append(l); }
      const row = el('div', 'actions-row');
      row.append(button('Continuar', 'btn primary', () => post('welcome', {step: 'tools'})), button('Revisar de nuevo', 'btn ghost', () => post('welcome', {step: 'recheck'})));
      body.append(row);
    } else if (m.step === 'mode') {
      body.append(el('div', 'wq', '¿Cómo quieres trabajar?'));
      const col = el('div', 'wcol');
      col.append(
        choice('Con mis cuentas de Claude y Codex', 'Recomendado. Claude planea y Codex programa, con tus suscripciones.', () => post('welcome', {step: 'mode', value: 'accounts'}), true),
        choice('Privado, en mi computadora', 'Con Ollama: nada sale a internet. Necesita un modelo descargado.', () => post('welcome', {step: 'mode', value: 'private'})),
        choice('Con mi propia clave de API', 'OpenRouter, Gemini o DeepSeek. La clave se guarda cifrada.', () => post('welcome', {step: 'mode', value: 'apikey'})));
      body.append(col);
    } else if (m.step === 'try') {
      body.append(el('div', 'wq', 'Listo. Prueba algo'), el('div', 'muted small', 'Escribe lo que quieres construir o usa / para ver los comandos. Siempre revisas los cambios antes de aceptarlos.'));
      const col = el('div', 'wcol');
      col.append(
        choice('Explícame este proyecto', 'La IA lo lee y te cuenta de qué trata, sin cambiar nada.', () => post('welcome', {step: 'try', value: 'explain'}), true),
        choice('Ver el mapa del proyecto', 'Qué archivo usa a cuál, en un mapa interactivo.', () => post('welcome', {step: 'try', value: 'map'})),
        choice('Ver cómo se ve', 'Capturas en escritorio, tableta y móvil.', () => post('welcome', {step: 'try', value: 'look'})),
        choice('Empezar a escribir', '', () => post('welcome', {step: 'done'})));
      body.append(col);
    }
    c.append(body);
    return c;
  }

  function setupCard(m) {
    const c = el('div', 'card');
    const h = el('div', 'card-head');
    const checks = (snap.setup && snap.setup.checks) || [];
    const problems = checks.filter(x => x.status === 'error' || x.status === 'warn').length;
    h.append(el('span', 'card-title', problems ? 'Antes de empezar' : 'Todo listo'));
    h.append(el('span', 'card-meta', problems ? problems + (problems === 1 ? ' pendiente' : ' pendientes') : 'Claude, Codex y Git configurados'));
    const tools = el('div', 'card-tools');
    tools.append(toolBtn(null, 'Revisar de nuevo', () => post('runSetup')));
    if (m.status === 'open') tools.append(toolBtn(null, 'Cerrar', () => post('action', {id: 'dismiss', msgId: m.id})));
    h.append(tools);
    c.append(h);
    if (m.status === 'open') {
      const body = el('div', 'card-body flush');
      body.append(setupList(checks, m.id));
      c.append(body);
    }
    return c;
  }
  function identityForm(m) {
    const c = el('div', 'card');
    const h = el('div', 'card-head');
    h.append(el('span', 'card-title', 'Firma de tus commits'));
    c.append(h);
    if (m.status !== 'open') { const b = el('div', 'card-body'); b.append(el('div', 'muted small', m.status === 'done' ? 'Guardado.' : 'Cerrado.')); c.append(b); return c; }
    const body = el('div', 'card-body form');
    body.append(el('div', 'muted small', 'Se guarda solo en esta computadora (git config --global). Usa el correo de tu cuenta de GitHub para que los commits aparezcan en tu perfil.'));
    const f1 = el('label', 'field'), f2 = el('label', 'field');
    const n = el('input'); n.type = 'text'; n.value = m.name || ''; n.autocomplete = 'name';
    const e = el('input'); e.type = 'email'; e.value = m.email || ''; e.autocomplete = 'email';
    f1.append(el('span', 'field-label', 'Nombre'), n);
    f2.append(el('span', 'field-label', 'Correo'), e);
    body.append(f1, f2);
    c.append(body);
    const foot = el('div', 'card-foot');
    foot.append(button('Guardar', 'btn primary', () => post('setIdentity', {name: n.value, email: e.value, msgId: m.id})),
      button('Cancelar', 'btn ghost', () => post('action', {id: 'dismiss', msgId: m.id})));
    c.append(foot);
    return c;
  }

  const SUB_STATUS = {pending: 'Pendiente', running: 'Trabajando', done: 'Listo', failed: 'Falló'};
  function subtaskList(subs) {
    const box = el('div', 'subtasks');
    box.append(el('div', 'sub-title', 'Reparto del trabajo'));
    for (const s of subs) {
      const row = el('div', 'subrow ' + s.status);
      const st = el('span', 'sub-st');
      if (s.status === 'running') st.append(el('span', 'spinner'));
      else st.append(icon(s.status === 'done' ? 'check' : s.status === 'failed' ? 'x' : 'dot'));
      const main = el('div', 'sub-main');
      const top = el('div', 'sub-top');
      top.append(el('span', 'sub-id', s.id), el('span', 'sub-desc', s.desc));
      main.append(top);
      if (s.files && s.files.length) main.append(el('div', 'sub-files', s.files.join(' · ')));
      if (s.children && s.children.length) {
        const kids = el('ul', 'sub-kids');
        for (const k of s.children) { const li = el('li', k.status); li.append(el('span', 'sub-id', k.id), el('span', null, k.desc), el('span', 'sub-state', SUB_STATUS[k.status] || k.status)); kids.append(li); }
        main.append(kids);
      }
      const who = el('div', 'sub-who');
      who.append(el('span', 'tag', s.agentName || s.agent), el('span', 'sub-state', s.fallbackFrom && s.status !== 'failed' ? (s.status === 'done' ? 'Listo · pasó de ' + s.fallbackFrom : 'Pasó de ' + s.fallbackFrom) : (SUB_STATUS[s.status] || s.status)));
      row.append(st, main, who);
      box.append(row);
    }
    return box;
  }

  function isError(text) { return /^(Error|Claude no pudo|Codex terminó con error|No se pudo|No se detectó|No detecté)/.test(text); }

  function renderEmpty(box) {
    const e = el('div', 'empty');
    if (!snap.project) {
      e.append(el('div', 'empty-title', 'Ninguna carpeta seleccionada'),
        el('div', null, 'Abre una carpeta en VS Code o elige una para que Arkon trabaje sobre ella.'),
        button('Seleccionar carpeta', 'btn primary', () => post('selectProject')));
    } else {
      const steps = el('ol', 'empty-steps');
      ['Escribe o dicta el cambio. Adjunta capturas o documentos; usa @ para archivos y / para comandos.', 'Claude lo analiza y Arkon reparte el trabajo entre Codex y Grok.', 'Se verifica solo y tú revisas los cambios, incluso bloque por bloque.', 'Escribe "corre el proyecto" o "súbelo a GitHub".'].forEach(t => steps.append(el('li', null, t)));
      e.append(el('div', 'empty-title', snap.project), steps);
    }
    box.append(e);
  }

  // ---------- panel de ajustes ----------
  function section(title, hint) {
    const s = el('section', 'psection');
    const h = el('div', 'psection-head');
    h.append(el('h3', null, title));
    if (hint) h.append(el('span', 'muted', hint));
    s.append(h);
    return s;
  }
  function toggle(checked, onChange, label) {
    const t = el('button', 'switch' + (checked ? ' on' : ''));
    t.setAttribute('role', 'switch'); t.setAttribute('aria-checked', String(!!checked));
    if (label) t.setAttribute('aria-label', label);
    t.addEventListener('click', onChange);
    return t;
  }
  function renderPanel() {
    const p = $('panel'), d = snap;
    p.replaceChildren();

    // Configuración (asistente)
    const st = section('Configuración', d.setup ? '' : 'Sin revisar');
    st.querySelector('.psection-head').append(button('Revisar', 'btn ghost', () => post('runSetup')));
    if (d.setup) st.append(setupList(d.setup.checks, null));
    else st.append(el('div', 'muted small', 'Comprueba que Claude, Codex, Git y Node estén instalados y configurados en esta computadora.'));
    p.append(st);

    // Idioma
    const lg = el('div', 'prow langrow'); const lgt = el('div', 'ptext');
    lgt.append(el('div', 'ptitle', 'Idioma · Language'), el('div', 'muted', 'Interfaz y respuestas de las IAs · Interface and AI replies'));
    const lgl = el('label', 'picker boxed'); const lgs = el('select');
    [['auto', 'Automático · Auto'], ['es', 'Español'], ['en', 'English']].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; lgs.append(o); });
    lgs.value = d.langSetting || 'auto';
    lgs.dataset.raw = '1';
    lgs.addEventListener('change', () => post('setLanguage', {value: lgs.value}));
    lgl.append(lgs, icon('chevron')); lg.append(lgt, lgl); lg.dataset.raw = '1';
    p.append(lg);

    // Consumo
    const use = section('Consumo');
    const grid = el('div', 'kv');
    const kv = (k, v) => { grid.append(el('span', 'k', k), el('span', 'v', v)); };
    const usedTok = d.usage && d.usage.tokens || 0;
    kv('Tokens de Claude', (d.usage && d.usage.label ? d.usage.label : '0') + (d.budget ? ' de ' + (d.budget >= 1000 ? (d.budget / 1000) + 'k' : d.budget) : ''));
    kv('Planes', String(d.usage && d.usage.plans || 0));
    if (d.usage && d.usage.cost) kv('Costo estimado', '$' + d.usage.cost.toFixed(3));
    use.append(grid);
    // Por IA: hoy y 7 días, con barras de actividad diaria
    const ul = d.usageLog;
    if (ul && ul.agents.length) {
      const tbl = el('div', 'usetable');
      const hdr = el('div', 'userow head');
      hdr.append(el('span', 'uname', 'IA'), el('span', 'unum', 'Hoy'), el('span', 'unum', '7 días'), el('span', 'unum', 'Tokens'), el('span', 'uspark', 'Actividad'));
      tbl.append(hdr);
      const fmtTok = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n || '—');
      for (const a of ul.agents) {
        const row = el('div', 'userow');
        const spark = el('span', 'uspark');
        const max = Math.max(1, ...ul.days.map(x => a.daily[x] || 0));
        for (const day of ul.days) { const b = el('i'); b.style.height = Math.max(2, Math.round((a.daily[day] || 0) / max * 16)) + 'px'; b.title = day + ': ' + (a.daily[day] || 0); if (!a.daily[day]) b.className = 'zero'; spark.append(b); }
        const mins = Math.round(a.week.ms / 60000);
        row.append(el('span', 'uname', a.name), el('span', 'unum', String(a.today.runs)), el('span', 'unum', String(a.week.runs)), el('span', 'unum', fmtTok(a.week.tokens)), spark);
        row.title = a.name + ': ' + a.week.runs + ' usos en 7 días' + (mins ? ' · ' + mins + ' min trabajando' : '') + (a.week.cost ? ' · $' + a.week.cost.toFixed(2) + ' estimado' : '');
        tbl.append(row);
      }
      use.append(tbl, el('div', 'muted small', 'Usos = veces que cada IA trabajó. Los tokens solo aparecen cuando la herramienta los informa. Todo se cuenta en tu computadora.'));
    }
    if (d.budget) {
      const bar = el('div', 'meter'); const fill = el('div', 'meter-fill');
      const pct = Math.min(100, Math.round(usedTok / d.budget * 100));
      fill.style.width = pct + '%'; if (pct >= 80) fill.classList.add('high');
      bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', pct + ' % del límite diario');
      bar.append(fill); use.append(bar);
    }
    const rowB = el('div', 'prow');
    const tB = el('div', 'ptext');
    tB.append(el('div', 'ptitle', 'Límite diario'), el('div', 'muted', 'Al llegar al límite, las tareas van directo a Codex. Te avisa al 80 %.'));
    const selB = el('label', 'picker boxed'); const sB = el('select');
    [[0, 'Sin límite'], [20000, '20k tokens'], [50000, '50k tokens'], [100000, '100k tokens'], [200000, '200k tokens'], [500000, '500k tokens']].forEach(([v, l]) => { const o = el('option', null, l); o.value = String(v); sB.append(o); });
    sB.value = String(d.budget || 0);
    sB.addEventListener('change', () => post('setBudget', {value: Number(sB.value)}));
    selB.append(sB, icon('chevron'));
    rowB.append(tB, selB);
    use.append(rowB);
    p.append(use);

    // Modelos: local, claves propias y modo privado
    const md = d.models;
    if (md) {
      const ms = section('Modelos', 'Quién planea y responde');
      const rp = el('div', 'prow'); const tp = el('div', 'ptext');
      tp.append(el('div', 'ptitle', 'Modo privado'), el('div', 'muted', 'Todo con un modelo en tu computadora: planear, responder y programar. Nada del proyecto sale a internet.'));
      rp.append(tp, toggle(md.privateMode, () => post('setPrivate', {value: !md.privateMode}), 'Modo privado'));
      ms.append(rp);
      // Tu equipo: qué modelo cabe sin trabarlo
      const mc = md.machine;
      if (mc) {
        const box = el('div', 'machine');
        const head = el('div', 'machine-head');
        head.append(icon('chip'), el('span', 'ptitle', 'Tu equipo'), el('span', 'machine-tier', mc.tier));
        box.append(head, el('div', 'muted', mc.reason));
        const recs = el('div', 'machine-recs');
        for (const [label, model, size] of [['Programar', mc.agent, mc.sizes.agent], ['Autocompletar', mc.complete, mc.sizes.complete]]) {
          const r = el('div', 'machine-rec');
          r.append(el('span', 'muted', label), el('code', null, model + (size ? ' · ' + size : '')));
          recs.append(r);
        }
        box.append(recs);
        if (mc.heavy) box.append(el('div', 'machine-warn', 'El modelo elegido es más grande de lo que conviene para este equipo; puede ponerse lento.'));
        if (mc.setup) {
          const su = el('div', 'machine-setup');
          su.append(el('span', 'spinner'), el('span', null, mc.setup.text));
          if (mc.setup.cancel) su.append(button('Cancelar', 'linkbtn', () => post('localSetupStop')));
          box.append(su);
        } else {
          const bt = el('div', 'rowbtns');
          bt.append(button('Preparar IA local', 'btn primary', () => post('localSetup'), 'Instala Ollama si falta, descarga el modelo ideal para tu equipo y lo deja listo'));
          if (mc.ready && snap.state === 'idle') bt.append(button('Probar qué tan lista es', 'btn', () => post('localBench'), 'Le da 6 tareas pequeñas en una carpeta temporal y cuenta cuántas resuelve'));
          box.append(bt);
          if (mc.bench) box.append(el('div', 'muted small', 'Última prueba: ' + mc.bench.passed + ' de ' + mc.bench.total + ' tareas (' + mc.bench.mins + ' min).'));
        }
        ms.append(box);
        // Cuándo trabaja la IA local
        const ruse = el('div', 'prow'); const tuse = el('div', 'ptext');
        tuse.append(el('div', 'ptitle', 'Cuándo trabaja la IA local'), el('div', 'muted', mc.localUse === 'small' ? 'Sin internet, si Claude o Codex no están disponibles, y en tareas sencillas (ahorra tokens).' : mc.localUse === 'off' ? 'Nunca, salvo en modo privado.' : 'Solo sin internet o si Claude o Codex no están disponibles. El resto lo hacen ellos.'));
        const lu = el('label', 'picker boxed'); const su2 = el('select');
        [['auto', 'Solo sin internet'], ['small', 'También tareas sencillas'], ['off', 'Nunca']].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; su2.append(o); });
        su2.value = mc.localUse || 'auto';
        su2.addEventListener('change', () => post('setLocalUse', {value: su2.value}));
        lu.append(su2, icon('chevron')); ruse.append(tuse, lu); ms.append(ruse);
        // Ojos para la IA local: modelo de visión opcional
        const visionModels = ((md.local && md.local.ollama && md.local.ollama.models) || []).map(x => x.name).filter(n => /moondream|llava|qwen2\.5vl|qwen2\.5-vl|gemma3|minicpm-v|llama3\.2-vision/i.test(n));
        const rv = el('div', 'prow'); const tv = el('div', 'ptext');
        tv.append(el('div', 'ptitle', 'Ojos para la IA local'), el('div', 'muted', visionModels.length ? 'Un modelo de visión describe la captura de la página para que la IA local sepa qué se ve mal.' : 'Descarga moondream (1.7 GB) en Modelos para que la IA local también "vea" las páginas. Sin él, Arkon le describe en texto los errores que detectan los Ojos.'));
        if (visionModels.length) {
          const lv = el('label', 'picker boxed'); const sv = el('select');
          [['', 'Sin visión']].concat(visionModels.map(v => [v, v])).forEach(([v, l]) => { const o = el('option', null, l); o.value = v; sv.append(o); });
          sv.value = mc.vision || '';
          sv.addEventListener('change', () => post('setLocalVision', {value: sv.value}));
          lv.append(sv, icon('chevron')); rv.append(tv, lv);
        } else rv.append(tv);
        ms.append(rv);
        const rlg = el('div', 'prow'); const tlg = el('div', 'ptext');
        tlg.append(el('div', 'ptitle', 'Modo ligero'), el('div', 'muted', 'Deja núcleos libres, usa menos memoria y descarga el modelo a los pocos minutos sin uso. El autocompletado espera mientras la IA local trabaja.'));
        rlg.append(tlg, toggle(mc.light, () => post('setLocalLight', {value: !mc.light}), 'Modo ligero'));
        ms.append(rlg);
        const rag = el('div', 'prow'); const tag = el('div', 'ptext');
        tag.append(el('div', 'ptitle', 'Quién programa en modo privado'), el('div', 'muted', 'El agente de Arkon divide la tarea en pasos cortos y revisa cada cambio: rinde mucho mejor con modelos pequeños. Codex local conviene con modelos grandes como gpt-oss.'));
        const la = el('label', 'picker boxed'); const sa = el('select');
        [['auto', 'Automático'], ['arkon', 'Agente de Arkon'], ['codex', 'Codex local']].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; sa.append(o); });
        sa.value = mc.agentMode;
        sa.addEventListener('change', () => post('setLocalAgent', {value: sa.value}));
        la.append(sa, icon('chevron')); rag.append(tag, la); ms.append(rag);
      }
      // Cerebro
      const rb = el('div', 'prow'); const tb = el('div', 'ptext');
      tb.append(el('div', 'ptitle', 'Planear y responder con'), el('div', 'muted', md.privateMode ? 'En modo privado se usa el modelo local.' : 'Claude usa tu suscripción. Los demás usan tu modelo local o tu propia clave de API.'));
      const lb = el('label', 'picker boxed'); const sbr = el('select');
      [['claude', 'Claude'], ...md.providers.map(p => [p.id, p.label + (p.local ? ' (local)' : '')])].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; sbr.append(o); });
      sbr.value = md.brain; sbr.disabled = md.privateMode;
      sbr.addEventListener('change', () => post('setBrain', {value: sbr.value}));
      lb.append(sbr, icon('chevron')); rb.append(tb, lb); ms.append(rb);
      const prov = md.providers.find(p => p.id === md.brain);
      if (prov && prov.key && !md.privateMode) {
        const rk = el('div', 'prow'); const tk = el('div', 'ptext');
        tk.append(el('div', 'ptitle', 'Clave de ' + prov.label), el('div', 'muted', md.keys[prov.id] ? 'Guardada y cifrada en tu computadora. Arkon solo la envía a ' + prov.label + '.' : 'Sin clave. Se guarda cifrada en el almacén seguro del editor.'));
        const kb = el('div', 'rowbtns');
        kb.append(button(md.keys[prov.id] ? 'Cambiar' : 'Guardar clave', 'btn' + (md.keys[prov.id] ? ' ghost' : ' primary'), () => post('saveKey', {provider: prov.id})));
        if (md.keys[prov.id]) kb.append(button('Borrar', 'btn ghost', () => post('deleteKey', {provider: prov.id})));
        rk.append(tk, kb); ms.append(rk);
        const rm = el('div', 'prow'); const tm = el('div', 'ptext');
        tm.append(el('div', 'ptitle', 'Modelo'), el('div', 'muted', 'Vacío = ' + prov.defaultModel));
        const inp = el('input', 'textin'); inp.value = md.brainModel || ''; inp.placeholder = prov.defaultModel; inp.spellcheck = false;
        inp.addEventListener('change', () => post('setBrainModel', {value: inp.value}));
        rm.append(tm, inp); ms.append(rm);
      }
      // Local
      const L = md.local || {};
      const lp = L[md.localProvider] || {running: false, models: []};
      const otherName = md.localProvider === 'ollama' ? 'lmstudio' : 'ollama';
      const st = el('div', 'setuplist');
      for (const [id, label] of [['ollama', 'Ollama'], ['lmstudio', 'LM Studio']]) {
        const info = L[id] || {running: false, models: []};
        const row = el('div', 'setuprow ' + (info.running ? 'ok' : 'skip'));
        const txt = el('div', 'setuptext');
        txt.append(el('div', 'setuplabel', label), el('div', 'setupdetail', info.running ? info.models.length + (info.models.length === 1 ? ' modelo' : ' modelos') + (info.models.length ? ': ' + info.models.slice(0, 4).map(m => m.name).join(', ') + (info.models.length > 4 ? '…' : '') : '') : (L.ollama || L.lmstudio ? 'No está abierto' : 'Buscando…')));
        row.append(icon(info.running ? 'check' : 'dot', 'st'), txt);
        const acts = el('div', 'rowbtns');
        if (id === 'ollama' && !info.running && L.ollama) acts.append(button('Instalar', 'btn ghost', () => post('installOllama')));
        row.append(acts);
        st.append(row);
      }
      ms.append(st);
      const models = [...(L.ollama && L.ollama.running ? L.ollama.models.map(m => ({...m, prov: 'ollama'})) : []), ...(L.lmstudio && L.lmstudio.running ? L.lmstudio.models.map(m => ({...m, prov: 'lmstudio'})) : [])];
      if (models.length) {
        const rl = el('div', 'prow'); const tl2 = el('div', 'ptext');
        tl2.append(el('div', 'ptitle', 'Modelo local'), el('div', 'muted', 'Para el modo privado, para planear con IA local y para el autocompletado.'));
        const ll = el('label', 'picker boxed'); const sl = el('select');
        if (!md.localModel) { const o = el('option', null, 'Elegir…'); o.value = ''; sl.append(o); }
        models.forEach(m => { const o = el('option', null, m.name + (m.size ? ' · ' + (m.size / 1e9).toFixed(1) + ' GB' : '') + (m.prov === 'lmstudio' ? ' (LM Studio)' : '')); o.value = m.name; o.dataset.prov = m.prov; sl.append(o); });
        sl.value = md.localModel || '';
        sl.addEventListener('change', () => { const o = sl.selectedOptions[0]; if (o && o.dataset.prov && o.dataset.prov !== md.localProvider) post('setBrain', {value: md.brain === 'claude' || !md.providers.find(p => p.id === md.brain && p.local) ? md.brain : o.dataset.prov}); post('setLocalModel', {value: sl.value}); });
        ll.append(sl, icon('chevron')); rl.append(tl2, ll); ms.append(rl);
      }
      if (md.pull) {
        const pw = el('div', 'pullbox');
        pw.append(el('div', 'ptitle', 'Descargando ' + md.pull.name + (md.pull.pct ? ' · ' + md.pull.pct + ' %' : '')), el('div', 'muted', md.pull.status || ''));
        const bar = el('div', 'meter'); const fill = el('div', 'meter-fill'); fill.style.width = (md.pull.pct || 0) + '%'; bar.append(fill);
        pw.append(bar, button('Cancelar', 'btn ghost', () => post('modelPullCancel')));
        ms.append(pw);
      }
      const mt = el('div', 'ptools');
      const dl = button('Descargar modelo…', 'btn', () => post('modelPull'), 'Modelos recomendados para programar, con su tamaño');
      dl.disabled = !(L.ollama && L.ollama.running) || !!md.pull;
      mt.append(dl, button('Detectar de nuevo', 'btn ghost', () => post('modelsRefresh')));
      ms.append(mt);
      ms.append(el('div', 'muted small', 'Con un proveedor de clave propia, el código del proyecto que Arkon elige como contexto se envía a ese proveedor. Con modelos locales no sale de tu computadora.'));
      p.append(ms);
    }

    // Claude
    const cl = section('Claude', 'Planificación');
    const row1 = el('div', 'prow');
    const t1 = el('div', 'ptext');
    t1.append(el('div', 'ptitle', 'Modo ahorro'), el('div', 'muted', 'Arkon elige el código relevante en tu máquina y Claude responde en un solo paso, sin leer archivos. Gasta muchos menos tokens.'));
    row1.append(t1, toggle(!d.claudeReadFiles, () => post('setReadFiles', {value: !d.claudeReadFiles}), 'Modo ahorro'));
    const row2 = el('div', 'prow');
    const t2 = el('div', 'ptext');
    t2.append(el('div', 'ptitle', 'Modelo'), el('div', 'muted', 'Sonnet equilibra calidad y consumo. Haiku es el más económico.'));
    const sel = el('label', 'picker boxed');
    const s = el('select');
    [['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['opus', 'Opus'], ['', 'Predeterminado']].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; s.append(o); });
    s.value = d.claudeModel || '';
    s.addEventListener('change', () => post('setModel', {value: s.value}));
    sel.append(s, icon('chevron'));
    row2.append(t2, sel);
    cl.append(row1, row2);
    p.append(cl);

    const cx = section('Codex', 'Implementación');
    const row3 = el('div', 'prow');
    const t3 = el('div', 'ptext');
    t3.append(el('div', 'ptitle', 'Verificación automática'), el('div', 'muted', 'Al terminar, Arkon ejecuta las pruebas o la compilación del proyecto. Si fallan, Codex lo corrige (hasta ' + (d.verifyRetries || 2) + ' intentos).'));
    row3.append(t3, toggle(d.verify !== 'off', () => post('setVerify', {value: d.verify === 'off'}), 'Verificación automática'));
    const row4 = el('div', 'prow');
    const t4 = el('div', 'ptext');
    t4.append(el('div', 'ptitle', 'Claude dirige (modo Equipo)'), el('div', 'muted', 'Claude analiza todas las tareas, también las imágenes, y reparte el trabajo entre Codex y el ayudante. Apagado = modo Ahorro: las tareas pequeñas van directo a Codex sin gastar tokens de Claude.'));
    row4.append(t4, toggle(d.flowMode === 'team', () => post('setFlow', {value: d.flowMode === 'team' ? 'smart' : 'team'}), 'Claude dirige'));
    const row5 = el('div', 'prow');
    const t5 = el('div', 'ptext');
    t5.append(el('div', 'ptitle', 'Una rama por tarea'), el('div', 'muted', 'Si estás en la rama principal, cada tarea se hace en una rama nueva (arkon/…), lista para un Pull Request.'));
    row5.append(t5, toggle(!!d.branchPerTask, () => post('setBranchPerTask', {value: !d.branchPerTask}), 'Una rama por tarea'));
    cx.append(row4, row3, row5);
    p.append(cx);

    const ag = section('Agentes', 'Claude decide, ellos ejecutan');
    const agents = d.agents || [];
    const agentSelect = (value, msgType) => {
      const lab = el('label', 'picker boxed'); const sel = el('select');
      if (msgType === 'setSmallAgent') { const o = el('option', null, 'Automático'); o.value = 'auto'; o.title = 'Grok si está instalado; si no, Codex'; sel.append(o); }
      agents.forEach(a => { const o = el('option', null, a.name + (a.installed ? '' : ' (no instalado)')); o.value = a.id; o.disabled = !a.installed; sel.append(o); });
      sel.value = value || (msgType === 'setSmallAgent' ? 'auto' : 'codex');
      sel.addEventListener('change', () => post(msgType, {value: sel.value}));
      lab.append(sel, icon('chevron'));
      return lab;
    };
    const r6 = el('div', 'prow'); const t6 = el('div', 'ptext');
    t6.append(el('div', 'ptitle', 'Tareas pequeñas'), el('div', 'muted', 'Cambios simples y errores puntuales. Si el agente falla o llega a su límite, Codex se encarga.'));
    r6.append(t6, agentSelect(d.smallAgent, 'setSmallAgent'));
    const r7 = el('div', 'prow'); const t7 = el('div', 'ptext');
    t7.append(el('div', 'ptitle', 'Ejecutar planes de Claude'), el('div', 'muted', 'Quién implementa los planes de tareas medianas y grandes.'));
    r7.append(t7, agentSelect(d.planAgent, 'setPlanAgent'));
    const HEALTH = {ok: ['ok', 'Sesión verificada'], auth: ['error', 'Sin sesión iniciada'], limit: ['warn', 'Sin cuota por ahora'], error: ['warn', 'No respondió bien'], missing: ['error', 'No instalado'], testing: ['skip', 'Probando…']};
    const list2 = el('div', 'setuplist');
    (d.agentRows || []).forEach(a => {
      const h = a.health;
      const [cls, label] = !a.installed ? ['skip', 'No instalado'] : h ? (HEALTH[h.state] || ['skip', h.state]) : ['skip', 'Instalado · sin probar'];
      const row = el('div', 'setuprow ' + cls);
      const txt = el('div', 'setuptext');
      const detail = [label, h && h.state === 'error' && h.detail ? h.detail : '', a.roles.length ? a.roles.join(' · ') : 'Sin uso asignado'].filter(Boolean).join(' · ');
      txt.append(el('div', 'setuplabel', a.name), el('div', 'setupdetail', detail));
      const ic = h && h.state === 'testing' ? el('span', 'spinner st') : icon(cls === 'ok' ? 'check' : cls === 'error' ? 'x' : cls === 'warn' ? 'warn' : 'dot', 'st');
      row.append(ic, txt);
      const acts = el('div', 'rowbtns');
      if (a.installed) {
        const pb = button('Probar', 'btn ghost', () => post('testAgent', {id: a.id}), 'Envía una instrucción mínima para comprobar sesión y cuota');
        pb.disabled = h && h.state === 'testing';
        acts.append(pb);
        if (a.canLogin && (!h || h.state !== 'ok')) acts.append(button('Iniciar sesión', 'btn' + (h && h.state === 'auth' ? ' primary' : ''), () => post('loginAgent', {id: a.id})));
      } else if (a.installUrl) acts.append(button('Cómo instalarlo', 'btn', () => post('action', {id: a.installUrl})));
      row.append(acts);
      list2.append(row);
    });
    const r9 = el('div', 'prow'); const t9 = el('div', 'ptext');
    const helperOn = (d.smallResolved || 'codex') !== 'codex';
    t9.append(el('div', 'ptitle', 'Trabajo en equipo'), el('div', 'muted', helperOn
      ? 'En tareas medianas y grandes, Claude divide el trabajo en subtareas: las pequeñas van a ' + ((agents.find(a => a.id === d.smallAgent) || {}).name || 'el ayudante') + ', las grandes a Codex, y trabajan a la vez cuando no tocan los mismos archivos. Al final Codex conecta todo y verifica.'
      : 'Elige un agente para "Tareas pequeñas" (por ejemplo Grok) para que Claude reparta subtareas entre él y Codex.'));
    const tg = toggle(d.orchestrate !== false && helperOn, () => post('setSplitTasks', {value: d.orchestrate === false}), 'Trabajo en equipo');
    tg.disabled = !helperOn;
    r9.append(t9, tg);
    const at = el('div', 'ptools');
    at.append(button('Agregar agente…', 'btn ghost', () => post('openAgentSettings'), 'Cualquier herramienta de terminal que acepte una instrucción'), button('Detectar de nuevo', 'btn ghost', () => post('detectAgents')));
    const r8 = el('div', 'prow'); const t8 = el('div', 'ptext');
    t8.append(el('div', 'ptitle', 'Responder preguntas'), el('div', 'muted', 'Las preguntas ("¿cómo despliego?", "¿de qué trata?") se responden en el chat, sin tocar archivos. Codex no gasta tokens de Claude; Claude Haiku es más rápido.'));
    const lq = el('label', 'picker boxed'); const sq = el('select');
    [['codex', 'Codex'], ['claude', 'Claude Haiku']].forEach(([v, l]) => { const o = el('option', null, l); o.value = v; sq.append(o); });
    sq.value = d.questionAgent || 'codex';
    sq.addEventListener('change', () => post('setQuestionAgent', {value: sq.value}));
    lq.append(sq, icon('chevron')); r8.append(t8, lq);
    const rh = el('div', 'prow'); const th = el('div', 'ptext');
    th.append(el('div', 'ptitle', 'Permitir ayudantes sin protección'), el('div', 'muted', d.accessMode === 'full'
      ? 'Con acceso total, Grok y los agentes personalizados ya pueden trabajar.'
      : 'Grok y los agentes personalizados no tienen modo protegido (pueden ejecutar cualquier comando). Mientras esté apagado, Codex hace su parte de forma protegida.'));
    const th2 = toggle(!!d.helpersAllowed, () => post('setUnprotectedHelpers', {value: !d.helpersAllowed}), 'Permitir ayudantes sin protección');
    th2.disabled = d.accessMode === 'full';
    rh.append(th, th2);
    ag.append(r6, r7, rh, r8, r9, list2, at, el('div', 'muted small', 'Cada persona usa sus propias cuentas de Claude, Codex y Grok. Arkon no guarda ni comparte credenciales. Las imágenes siempre las analiza Codex.'));
    p.append(ag);

    // Skills
    const sk = section('Skills', 'Para Claude, Codex y Grok');
    const tools = el('div', 'ptools');
    tools.append(button('Desde GitHub…', 'btn', () => post('skillFromGit')), button('Instalar…', 'btn ghost', () => post('skillImport')), button('Nueva', 'btn ghost', () => post('skillCreate')), button('Actualizar', 'btn ghost', () => post('connectRefresh')));
    sk.append(tools);
    const rs = el('div', 'prow'); const ts = el('div', 'ptext');
    ts.append(el('div', 'ptitle', 'Usarlas también fuera de Arkon'), el('div', 'muted', 'Enlaza tus skills de Arkon en las carpetas de Claude Code y Codex, para que las usen aunque los abras en la terminal.'));
    rs.append(ts, toggle(d.shareSkills !== false, () => post('setShareSkills', {value: d.shareSkills === false}), 'Compartir skills'));
    sk.append(rs);
    const list = el('div', 'skilllist');
    if (!d.skills || !d.skills.length) list.append(el('div', 'muted pad', 'No hay skills instaladas. Instala una carpeta con SKILL.md o un archivo .zip/.skill.'));
    for (const s2 of (d.skills || [])) {
      const row = el('div', 'skill' + (s2.enabled ? '' : ' off'));
      const info = el('button', 'skill-info');
      info.title = 'Abrir SKILL.md';
      const top = el('div', 'skill-top');
      top.append(el('span', 'skill-name', s2.name), el('span', 'tag', s2.source));
      info.append(top, el('div', 'skill-desc', s2.description || 'Sin descripción'));
      if (s2.fromProject && !s2.enabled) info.append(el('div', 'skill-desc muted', 'Viene dentro del proyecto: revísala y actívala si confías en ella.'));
      info.addEventListener('click', () => post('skillOpen', {id: s2.id}));
      const acts = el('div', 'skill-acts');
      if (s2.removable) acts.append(toolBtn(null, 'Eliminar', () => post('skillDelete', {id: s2.id})));
      acts.append(toggle(s2.enabled, () => post('skillToggle', {id: s2.id}), 'Activar ' + s2.name));
      row.append(info, acts);
      list.append(row);
    }
    sk.append(list);
    sk.append(el('div', 'muted small', 'A Claude solo se le envían el nombre y la descripción de las skills activas. Codex y Grok leen el SKILL.md completo únicamente de las que necesiten.'));
    p.append(sk);

    // Conectores (MCP)
    const cn = section('Conectores', 'Se configuran una vez para Claude Code y Codex');
    const ct = el('div', 'ptools');
    ct.append(button('Agregar conector…', 'btn', () => post('connectorAdd')));
    cn.append(ct);
    const clist = el('div', 'setuplist');
    const conns = d.connectors || [];
    if (!conns.length) clist.append(el('div', 'muted pad', 'Sin conectores. Agrega Playwright, Context7, GitHub u otro servidor MCP y quedará listo en ambas IAs.'));
    for (const c of conns) {
      const both = c.claude && c.codex;
      const row = el('div', 'setuprow ' + (both ? 'ok' : 'warn'));
      const txt = el('div', 'setuptext');
      const where = [c.claude ? 'Claude Code' + (c.claudeScope === 'project' ? ' (proyecto)' : '') : '', c.codex ? 'Codex' : ''].filter(Boolean).join(' · ') || 'Sin configurar';
      txt.append(el('div', 'setuplabel', c.name), el('div', 'setupdetail', where + ' — ' + c.summary));
      row.append(icon(both ? 'check' : 'dot', 'st'), txt);
      const acts = el('div', 'rowbtns');
      if (!both) acts.append(button(c.claude ? 'Llevar a Codex' : 'Llevar a Claude', 'btn', () => post('connectorShare', {name: c.name})));
      if (c.arkon) acts.append(button('Quitar', 'btn ghost', () => post('connectorRemove', {name: c.name})));
      row.append(acts);
      clist.append(row);
    }
    cn.append(clist);
    cn.append(el('div', 'muted small', 'Los tokens de los conectores se guardan solo en tu computadora, en la configuración de cada herramienta. Arkon nunca los envía a las IAs.'));
    p.append(cn);

    // Plugins de Claude Code
    const plugs = d.plugins || [];
    if (plugs.length) {
      const pg = section('Plugins de Claude Code', 'Lo que se puede usar con Codex y Grok');
      const plist = el('div', 'setuplist');
      for (const pl of plugs) {
        const row = el('div', 'setuprow ok');
        const txt = el('div', 'setuptext');
        const parts = [];
        if (pl.skills) parts.push(pl.skills + (pl.skills === 1 ? ' skill' : ' skills'));
        if (pl.commands) parts.push(pl.commands + (pl.commands === 1 ? ' comando' : ' comandos'));
        if (pl.mcp.length) parts.push('conector ' + pl.mcp.join(', '));
        const extra = pl.unsupported.length ? ' · Solo en Claude Code: ' + pl.unsupported.join(', ') : '';
        txt.append(el('div', 'setuplabel', pl.name + (pl.version ? ' ' + pl.version : '')), el('div', 'setupdetail', (parts.join(' · ') || 'Sin partes compatibles') + extra));
        row.append(icon(pl.unsupported.length ? 'dot' : 'check', 'st'), txt);
        const acts = el('div', 'rowbtns');
        for (const name of pl.mcp) if (!(d.connectors || []).some(c => c.name === name && c.codex)) acts.append(button('Conector a Codex', 'btn ghost', () => post('connectorShare', {name})));
        row.append(acts);
        plist.append(row);
      }
      pg.append(plist, el('div', 'muted small', 'Las skills y los comandos de tus plugins ya aparecen en Arkon para las tres IAs. Los hooks y subagentes son propios de Claude Code y no se pueden traducir.'));
      p.append(pg);
    }

    // Proyecto
    const pr = section('Proyecto', d.project || '');
    const kv2 = el('div', 'kv');
    kv2.append(el('span', 'k', 'Contexto local'), el('span', 'v', d.contextSize ? (d.contextSize / 1000).toFixed(1) + 'k caracteres' : '—'));
    kv2.append(el('span', 'k', 'Memoria'), el('span', 'v', d.memorySize ? (d.memorySize / 1000).toFixed(1) + 'k caracteres' : 'vacía'));
    kv2.append(el('span', 'k', 'Git'), el('span', 'v', d.git && d.git.isRepo ? (d.git.branch || '') + (d.git.dirty ? ' · ' + d.git.dirty + ' cambios' : ' · limpio') : 'no es repositorio'));
    pr.append(kv2);
    for (const [key, title, desc] of [['projectMap', 'Mapa para las IAs', 'Las IAs reciben la estructura del proyecto (qué archivo usa a cuál) y lo que cambió, para no explorar todo cada vez. Ahorra tokens.'], ['learnMode', 'Modo aprender', 'Al terminar cada tarea, la IA explica qué conceptos usó y por qué.']]) {
      const r = el('div', 'prow'); const tx = el('div', 'ptext');
      tx.append(el('div', 'ptitle', title), el('div', 'muted', desc));
      const on = (d.toggles || {})[key];
      r.append(tx, toggle(!!on, () => post('setToggle', {key, value: !on}), title));
      pr.append(r);
    }
    const ins = d.instructions;
    if (ins) {
      const ri = el('div', 'prow'); const ti = el('div', 'ptext');
      const state = ins.unified ? 'Unificadas: Claude, Codex y Grok leen AGENTS.md.' : ins.agents && !ins.claude ? 'Hay AGENTS.md, pero Claude Code no lo lee.' : ins.claude && !ins.agents ? 'Hay CLAUDE.md, pero Codex y Grok no lo leen.' : ins.agents ? 'AGENTS.md y CLAUDE.md son distintos.' : 'Sin instrucciones del proyecto.';
      ti.append(el('div', 'ptitle', 'Instrucciones para las IAs'), el('div', 'muted', state));
      ri.append(ti);
      if (!ins.unified) ri.append(button(ins.agents || ins.claude ? 'Unificar' : 'Crear', 'btn', () => post('instructionsUnify')));
      pr.append(ri);
    }
    const pt = el('div', 'ptools');
    pt.append(button('Ver mapa', 'btn', () => post('openMap'), 'Mapa visual del proyecto'), button('Editar memoria', 'btn', () => post('openMemory'), 'Notas que Claude y Codex reciben siempre'),
      button('Regenerar contexto', 'btn ghost', () => post('refresh')),
      button('Cambiar proyecto', 'btn ghost', () => post('selectProject')));
    pr.append(pt);
    p.append(pr);

    // Herramientas
    const tl = section('Herramientas');
    const tt = el('div', 'ptools');
    tt.append(button('Probar Claude y Codex', 'btn', () => post('testConnection')),
      button('Diagnóstico', 'btn ghost', () => post('diagnose')),
      button('Proyectos de GitHub', 'btn', () => post('view', {view: 'github'})),
      button('Revisión de seguridad', 'btn', () => post('securityAudit')),
      button('Dirección de diseño', 'btn ghost', () => post('designSetup')),
      button('Nuevo proyecto…', 'btn ghost', () => post('task', {text: '/nuevo-proyecto'})),
      button('Línea de tiempo', 'btn ghost', () => post('task', {text: '/linea'})),
      button('Buscar actualizaciones', 'btn ghost', () => post('checkUpdates')),
      button('Reportar un problema', 'btn ghost', () => post('reportIssue')),
      button('Automatizaciones', 'btn ghost', () => post('autoSetup')),
      button('Agregar agente (ACP)', 'btn ghost', () => post('acpAdd')),
      button('Todos los ajustes', 'btn ghost', () => post('openSettings')));
    tl.append(tt);
    tl.append(el('div', 'muted small', 'Arkon ' + (d.version || '')));
    p.append(tl);

    // Avisos al teléfono
    const nt = d.notify;
    if (nt) {
      const ns = section('Avisos al teléfono', 'Cuando termina una tarea larga');
      const rn = el('div', 'prow'); const tn = el('div', 'ptext');
      tn.append(el('div', 'ptitle', 'Avisarme en el teléfono'), el('div', 'muted', 'Con la app gratuita ntfy (Android y iPhone). Solo llega si no estás mirando el editor y la tarea tardó más de ' + nt.min + ' s.'));
      rn.append(tn, toggle(nt.on, () => post('notify', {action: nt.on ? 'off' : 'on'}), 'Avisos al teléfono'));
      ns.append(rn);
      if (nt.on && nt.topic) {
        const box = el('div', 'notifybox');
        box.append(el('div', 'muted small', '1. Instala ntfy en tu teléfono.  2. Toca «+» y suscríbete a este tema:'));
        const tp = el('div', 'notifytopic'); tp.dataset.raw = '1'; tp.textContent = nt.topic;
        box.append(tp, el('div', 'muted small', 'El tema funciona como contraseña: no lo compartas.'));
        const row = el('div', 'actions-row');
        row.append(button('Copiar tema', 'btn', () => post('notify', {action: 'copy'})), button('Enviar prueba', 'btn', () => post('notify', {action: 'test'})), button('Cambiar tema', 'btn ghost', () => post('notify', {action: 'newTopic'})));
        box.append(row);
        ns.append(box);
        const rd = el('div', 'prow'); const td = el('div', 'ptext');
        td.append(el('div', 'ptitle', 'Incluir el texto de la tarea'), el('div', 'muted', 'Apagado: el aviso solo dice el proyecto y si terminó. El texto pasa por el servidor de ntfy.'));
        rd.append(td, toggle(nt.detail, () => post('notify', {action: 'detail'}), 'Incluir el texto de la tarea'));
        ns.append(rd);
      }
      p.append(ns);
    }

    // Apoyar el proyecto
    const dn = el('div', 'donate');
    const dt = el('div', 'ptext');
    dt.append(el('div', 'ptitle', 'Arkon es gratis y de código abierto'), el('div', 'muted', 'Si te ahorra tiempo, puedes apoyar su desarrollo con una donación en GitHub Sponsors.'));
    const db = button('Apoyar', 'btn', () => post('donate'));
    db.prepend(icon('heart'));
    dn.append(dt, db);
    p.append(dn);
  }

  // ---------- servidores ----------
  function renderServers() {
    const bar = $('servers'), d = snap;
    const list = d.servers || [];
    bar.replaceChildren();
    const show = view === 'chat' && (list.length || d.serversRunning);
    bar.classList.toggle('hidden', !show);
    if (!show) return;
    const lbl = el('span', 'servers-label');
    lbl.append(el('span', 'live'), document.createTextNode(list.length ? 'En ejecución' : 'Arrancando…'));
    bar.append(lbl);
    for (const sv of list) {
      const chip = linkChip(sv.url);
      if (d.lan) chip.append(toolBtn('globe', '', () => post('copy', {text: sv.url.replace('localhost', d.lan).replace('127.0.0.1', d.lan)}), 'Copiar dirección de red (' + d.lan + ') para abrir desde otro equipo, p. ej. el Mac. El servidor debe escuchar en 0.0.0.0.'));
      bar.append(chip);
    }
    if (d.serversRunning) bar.append(toolBtn('stop', 'Detener', () => post('stopServers'), 'Detener servidores arrancados por Arkon'));
  }

  // ---------- buscar en la conversación ----------
  const find = {open: false, hits: [], at: -1};
  function findClear() {
    for (const m of document.querySelectorAll('#thread mark.hit')) { const t = document.createTextNode(m.textContent); m.replaceWith(t); t.parentNode && t.parentNode.normalize(); }
    find.hits = []; find.at = -1;
  }
  function findApply(jump) {
    findClear();
    const q = $('findq').value.trim().toLowerCase();
    if (q) {
      const walker = document.createTreeWalker($('thread'), NodeFilter.SHOW_TEXT, {acceptNode: n => n.nodeValue.toLowerCase().includes(q) && !(n.parentElement && n.parentElement.closest('svg')) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT});
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      for (const node of nodes) {
        let text = node.nodeValue, low = text.toLowerCase(), pos, frag = document.createDocumentFragment(), last = 0;
        while ((pos = low.indexOf(q, last)) >= 0) {
          frag.append(document.createTextNode(text.slice(last, pos)));
          const mk = el('mark', 'hit', text.slice(pos, pos + q.length));
          frag.append(mk); find.hits.push(mk);
          last = pos + q.length;
        }
        frag.append(document.createTextNode(text.slice(last)));
        node.replaceWith(frag);
      }
    }
    if (find.hits.length) { find.at = jump === false ? Math.min(Math.max(find.at, 0), find.hits.length - 1) : find.hits.length - 1; findShow(); }
    $('findn').textContent = q ? (find.hits.length ? (find.at + 1) + ' de ' + find.hits.length : 'Sin resultados') : '';
  }
  function findShow() {
    find.hits.forEach((h, k) => h.classList.toggle('cur', k === find.at));
    const h = find.hits[find.at];
    if (h) h.scrollIntoView({block: 'center'});
    $('findn').textContent = (find.at + 1) + ' de ' + find.hits.length;
  }
  function findStep(d) { if (!find.hits.length) return; find.at = (find.at + d + find.hits.length) % find.hits.length; findShow(); }
  function findToggle(on) {
    find.open = on;
    $('findbar').classList.toggle('hidden', !on);
    if (on) { $('findq').focus(); $('findq').select(); if ($('findq').value) findApply(); }
    else { findClear(); $('findn').textContent = ''; }
  }
  $('findq').addEventListener('input', () => findApply());
  $('findq').addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? 1 : -1); }
    if (e.key === 'Escape') { e.preventDefault(); findToggle(false); input.focus(); }
  });
  $('findprev').addEventListener('click', () => findStep(-1));
  $('findnext').addEventListener('click', () => findStep(1));
  $('findclose').addEventListener('click', () => findToggle(false));
  $('findbtn').addEventListener('click', () => findToggle(!find.open));
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && view === 'chat') { e.preventDefault(); findToggle(true); }
  });

  // ---------- cola ----------
  function renderQueue() {
    const q = $('queue'), list = snap.queue || [];
    q.replaceChildren();
    q.classList.toggle('hidden', view !== 'chat' || !list.length);
    if (!list.length) return;
    const head = el('div', 'queue-head');
    head.append(icon('queue'), el('span', null, (snap.queuePaused ? 'Cola en pausa · ' : 'En cola · ') + list.length));
    const tools = el('span', 'queue-tools');
    if (snap.queuePaused) tools.append(toolBtn(null, 'Reanudar', () => post('queueResume')));
    tools.append(toolBtn(null, 'Vaciar', () => post('queueClear')));
    head.append(tools);
    q.append(head);
    list.forEach((it, i) => {
      const row = el('div', 'queue-row');
      row.append(el('span', 'queue-n', String(i + 1)), el('span', 'queue-text', it.text + (it.files ? '  · ' + it.files + (it.files === 1 ? ' adjunto' : ' adjuntos') : '')));
      row.append(toolBtn(null, 'Editar', () => post('queueEdit', {id: it.id}), 'Sacar de la cola para editarla'));
      if (i > 0) row.append(toolBtn('up', '', () => post('queueRunNow', {id: it.id}), 'Hacer a continuación'));
      row.append(toolBtn('x', '', () => post('queueRemove', {id: it.id}), 'Quitar de la cola'));
      q.append(row);
    });
  }

  // ---------- a la par con GitHub ----------
  function renderSyncBar() {
    const bar = $('syncbar');
    if (!bar) return;
    const sy = snap.sync;
    const show = !!sy && !!snap.projectPath && !(snap.github && snap.github.online) && (sy.working || (sy.state !== 'synced' && !(sy.hidden && !sy.remote)));
    bar.classList.toggle('hidden', !show);
    if (!show) { bar.replaceChildren(); return; }
    const key = JSON.stringify(sy);
    if (bar.dataset.key === key) return;
    bar.dataset.key = key;
    bar.replaceChildren();
    bar.className = 'syncbar ' + sy.state;
    const label = sy.working ? ({publish: 'Subiendo a GitHub…', pull: 'Trayendo los cambios…', push: 'Enviando tus commits…', sync: 'Sincronizando…'}[sy.working] || 'Consultando GitHub…') : sy.text;
    bar.append(el('span', 'sync-dot'), el('span', 'sync-text', label));
    if (sy.working) return;
    const act = (text, what, cls, title) => { const b = el('button', 'sync-btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', () => post('sync', {what})); bar.append(b); };
    if (!sy.remote) act('Subir a GitHub', 'publish', 'primary', 'Crea el repositorio en tu cuenta y sube este proyecto');
    else if (sy.state === 'behind') act('Traer cambios', 'pull', 'primary', 'Trae lo nuevo de GitHub sin perder lo tuyo');
    else if (sy.state === 'ahead') act('Enviar', 'push', 'primary', 'Sube tus commits a GitHub');
    else if (sy.state === 'diverged') act('Sincronizar', 'sync', 'primary', 'Trae lo nuevo de GitHub y después envía lo tuyo');
    if (!sy.remote) { const x = el('button', 'sync-btn ghost close', '×'); x.type = 'button'; x.title = 'No mostrar esto en este proyecto'; x.setAttribute('aria-label', x.title); x.addEventListener('click', () => post('sync', {what: 'hide'})); bar.append(x); }
    if (sy.remote) act(sy.auto ? 'Siempre a la par ✓' : 'Siempre a la par', sy.auto ? 'auto-off' : 'auto-on', 'ghost', sy.auto ? 'Arkon trae y envía los cambios solo. Pulsa para desactivarlo.' : 'Arkon revisa GitHub cada 5 minutos, trae lo nuevo y envía tus commits solo');
  }

  // ---------- render ----------
  function render(force) {
    const d = snap, box = $('thread');
    $('projectname').textContent = d.project || 'Sin proyecto';
    const outside = !!d.projectPath && d.projectInWindow === false;
    $('project').classList.toggle('outside', outside);
    $('project').title = !d.projectPath ? 'Seleccionar proyecto'
      : outside ? d.projectPath + ' — no está abierto en el editor. Pulsa para abrirlo o cambiar de proyecto.'
      : d.projectPath + ' — cambiar proyecto';
    const br = $('branch');
    br.replaceChildren();
    if (d.git && d.git.isRepo && d.git.branch) {
      br.append(icon('branch'), el('span', null, d.git.branch)); br.title = 'Rama actual';
      const sy = d.sync;
      if (sy && sy.remote && (sy.ahead || sy.behind)) { br.append(el('span', 'sync-n', (sy.ahead ? '↑' + sy.ahead : '') + (sy.behind ? (sy.ahead ? ' ' : '') + '↓' + sy.behind : ''))); br.title = 'Rama actual · ' + sy.text; }
    }
    renderSyncBar();
    view = d.view === 'skills' ? 'skills' : d.view === 'github' ? 'github' : 'chat';
    document.querySelectorAll('.seg button').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    $('thread').classList.toggle('hidden', view !== 'chat');
    $('panel').classList.toggle('hidden', view === 'chat');
    renderOnlineBar();
    const obar = $('onlinebar'); if (obar) obar.classList.toggle('hidden', view !== 'chat');
    $('composer').classList.toggle('hidden', view !== 'chat');
    const cc = $('convchip');
    if (cc) { cc.classList.toggle('hidden', !d.conv || (d.conv.count < 2 && !d.messages.length)); if (d.conv) { $('convname').textContent = d.conv.title || (d.messages.length ? 'Conversación' : 'Nueva conversación'); cc.title = (d.conv.title || 'Conversación') + ' — cambiar de conversación'; } }
    const pc = $('privchip');
    if (pc) { pc.classList.toggle('hidden', !d.privateMode); }
    updateComposer();
    updateActivity();
    renderServers();
    renderThumbs();
    renderQueue();
    if (view === 'skills') { renderPanel(); renderedKey = ''; return; }
    if (view === 'github') { renderGithub(); renderedKey = ''; return; }

    if (!d.pending || revision.planId !== d.pending.id) revision = {open: false, text: '', planId: d.pending ? d.pending.id : null};
    const msgs = d.messages || [];
    const sig = msgs.map(m => m.id + (m.status || '') + (m.prStatus || '') + (m.subtasks ? m.subtasks.map(x => x.status + (x.agent || '')).join('') : '') + ((m.reverted || []).length) + ((m.accepted || []).length)).join(',') + '|' + (d.setup ? d.setup.at : '');
    const key = [sig, d.state, d.paused, d.pending ? d.pending.id : '', d.project].join('|');
    if (!force && key === renderedKey) return;
    renderedKey = key;

    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const prevScroll = box.scrollTop;
    box.replaceChildren();
    if (!msgs.length) { renderEmpty(box); return; }

    for (const m of msgs) {
      const wrap = el('div', 'msg ' + m.role);
      if (m.role === 'user') {
        const bub = el('div', 'bubble', m.text);
        if (m.files && m.files.length) {
          const fl = el('div', 'msgfiles');
          m.files.forEach(f => { const ch = el('span', 'filechip small'); ch.title = f.note || f.name; const tx = el('span', 'fc-text'); tx.append(el('span', 'fc-name', f.name), el('span', 'fc-meta', f.size || '')); ch.append(icon('file'), tx); fl.append(ch); });
          bub.prepend(fl);
        }
        if (m.images && m.images.length) {
          const g = el('div', 'msgimgs');
          m.images.forEach(i => { const img = el('img'); img.src = i.uri; img.alt = i.name; img.title = i.name; g.append(img); });
          bub.prepend(g);
        }
        wrap.append(head(m), bub);
      } else if (m.role === 'plan') {
        const isPending = d.state === 'awaiting' && d.pending && (m.planId ? m.planId === d.pending.id : d.pending.plan === m.text);
        wrap.append(head(m, 'Plan'));
        const c = card(m, 'Plan de implementación', isPending, m.usage && m.usage.label);
        if (m.subtasks && m.subtasks.length) c.querySelector('.card-body').after(subtaskList(m.subtasks));
        if (isPending) pendingFooter(c);
        wrap.append(c);
      } else if (m.role === 'answer') {
        const hh = head(m, m.usage && m.usage.label ? m.usage.label : 'Respuesta'); hh.firstChild.textContent = m.agent || 'Codex';
        hh.append(copyTool(m.text));
        const body = markdown(m.text).node; body.classList.add('answer');
        wrap.append(hh, body);
      } else if (m.role === 'result') {
        const who = m.agent || 'Codex';
        const hh = head(m, 'Resultado'); hh.firstChild.textContent = who;
        wrap.append(hh, card(m, 'Resumen de ' + who, false));
        if (m.steps && m.steps.length) wrap.append(stepsDetails(m));
      } else if (m.role === 'prs') {
        wrap.append(head(m, 'Pull requests'), prsCard(m));
      } else if (m.role === 'pr') {
        wrap.append(head(m, 'Pull request'), prCard(m));
      } else if (m.role === 'auto') {
        wrap.append(head(m, m.title || 'Automatización'), autoCard(m));
      } else if (m.role === 'spec') {
        wrap.append(head(m, ''), specCard(m));
      } else if (m.role === 'changes') {
        wrap.append(head(m, 'Revisión'), changesCard(m));
      } else if (m.role === 'setup') {
        wrap.append(setupCard(m));
      } else if (m.role === 'publicado') {
        wrap.append(publishCard(m));
      } else if (m.role === 'bienvenida') {
        wrap.append(welcomeCard(m));
      } else if (m.role === 'identity') {
        wrap.append(identityForm(m));
      } else if (m.role === 'system' && m.kind === 'error' && m.explain) {
        wrap.className = 'msg errwrap';
        wrap.append(errorCard(m));
      } else if (m.role === 'verify') {
        wrap.append(verifyCard(m));
      } else if (m.role === 'system' && m.kind === 'interrupted') {
        inline(wrap, m.text);
        wrap.classList.add('route');
        if (m.retry && snap.state === 'idle') { const r = el('div', 'actions-row'); r.append(button('Reintentar la tarea', 'btn primary', () => post('retryInterrupted', {msgId: m.id})), button('Ver la tarea', 'btn ghost', () => { $('input').value = m.retry; $('input').focus(); })); wrap.append(r); }
      } else if (m.role === 'salida') {
        wrap.append(terminalCard(m));
      } else if (m.role === 'busqueda') {
        wrap.append(searchCard(m));
      } else if (m.role === 'paralela') {
        wrap.append(parallelCard(m));
      } else if (m.role === 'vista') {
        wrap.append(vistaCard(m));
      } else if (m.role === 'seguridad') {
        wrap.append(securityCard(m));
      } else if (m.role === 'git') {
        wrap.append(gitCard(m));
      } else {
        if (m.kind === 'route') wrap.classList.add('route');
        inline(wrap, m.text);
        if (isError(m.text)) wrap.classList.add('error');
      }
      box.append(wrap);
    }
    if (atBottom || !force) box.scrollTop = box.scrollHeight; else box.scrollTop = prevScroll;
    if (find.open) findApply(false);
  }

  window.addEventListener('message', e => {
    if (e.data && e.data.type === 'i18n') { const was = !!T; setLanguage(e.data.lang, e.data.dict); if (was && !T) location.reload(); return; }
    const d = e.data || {};
    if (d.type === 'snapshot') { snap = d; render(false); }
    else if (d.type === 'progress') { snap.progress = d.text; $('activitydetail').textContent = d.text || ''; }
    else if (d.type === 'live') { snap.live = d.steps || []; paintSteps(); }
    else if (d.type === 'mentionResults') { if (d.seq === mSeq && mStart >= 0) { mItems = d.items || []; mIndex = 0; paintMentions(); } }
    else if (d.type === 'dictation') {
      if (d.on) { dictBase = input.value; setDictating(true); }
      else {
        setDictating(false);
        if (rec.busy) setVoiceBusy(false);
        voiceStatus = '';
        if (d.final === null) input.value = dictBase || '';
        else if (typeof d.final === 'string') input.value = dictJoin(d.final.trim());
        dictBase = null;
        autosize(); persistState(); updateComposer(); input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }
    else if (d.type === 'dictationLive') {
      if (dictBase === null) dictBase = input.value;
      input.value = dictJoin(String(d.text || '').replace(/\s+/g, ' ').trim());
      autosize(); updateComposer();
    }
    else if (d.type === 'setInput') {
      input.value = d.text || '';
      autosize(); persistState(); updateComposer(); input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    else if (d.type === 'insert') {
      const v = input.value;
      input.value = (v && !/\s$/.test(v) ? v + ' ' : v) + d.text;
      autosize(); persistState(); updateComposer(); input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });

  autosize();
  render(true);
  post('ready');
})();
