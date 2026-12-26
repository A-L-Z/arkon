// Inicio de Arkon: saludo, proyectos locales y de GitHub, acciones rápidas.
(function () {
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');
  let data = null, query = '', filter = 'all';

  const T = {
    es: {ask: '¿En qué proyecto vamos a trabajar hoy?', search: 'Buscar proyecto…', local: 'En tu computadora', gh: 'En GitHub', open: 'Abrir', online: 'Abrir en línea', clone: 'Clonar',
      openFolder: 'Abrir carpeta', newProject: 'Nuevo proyecto', newRepo: 'Nuevo repositorio', remote: 'Servidor (SSH)', all: 'Todos', mine: 'Míos', priv: 'Privado', ro: 'Solo lectura', archived: 'Archivado',
      onDisk: 'En tu computadora', none: 'Todavía no hay proyectos aquí.', noMatch: 'Nada coincide con la búsqueda.', connect: 'Conecta GitHub para ver aquí todos tus repositorios y los de tus organizaciones.',
      withGh: 'Iniciar sesión con GitHub', withPat: 'Con un token', loading: 'Cargando tus repositorios…', today: 'hoy', yesterday: 'ayer', days: d => 'hace ' + d + ' días', months: m => 'hace ' + m + (m === 1 ? ' mes' : ' meses'), years: y => 'hace ' + y + (y === 1 ? ' año' : ' años'),
      hint: 'Escribe para buscar · Enter abre el primero', more: n => 'y ' + n + ' más: usa la búsqueda',
      openNow: 'Activos ahora', go: 'Ir', thisWin: 'Esta ventana', working: 'Trabajando', planReady: 'Plan listo para aprobar', needsHelp: 'Necesita tu ayuda', ready: 'Listo', newWin: 'Se abre en otra ventana: este proyecto sigue trabajando',
      background: 'En segundo plano', otherWin: 'En otra ventana', needsAnswer: 'Necesita tu respuesta', finished: 'Terminó', finishedErr: 'Terminó con problemas',
      sync: {local0: () => 'Sin subir a GitHub', ahead0: () => 'Sin subir a GitHub', synced: () => 'Al día con GitHub', behind: s => s.behind + (s.behind === 1 ? ' cambio nuevo en GitHub' : ' cambios nuevos en GitHub'), ahead: s => s.ahead ? s.ahead + (s.ahead === 1 ? ' commit por enviar' : ' commits por enviar') : 'Rama sin subir', diverged: s => s.ahead + ' por enviar · ' + s.behind + ' por traer'},
      syncing: 'Sincronizando…', autoOn: 'siempre a la par', publish: 'Subir a GitHub', publishTip: 'Crea el repositorio en tu cuenta y sube este proyecto', pull: 'Traer cambios', pullTip: 'Trae lo nuevo de GitHub sin perder lo tuyo', push: 'Enviar', pushTip: 'Sube tus commits a GitHub', syncBoth: 'Sincronizar', syncTip: 'Trae lo nuevo de GitHub y después envía lo tuyo'},
    en: {ask: 'Which project are we working on today?', search: 'Search projects…', local: 'On your computer', gh: 'On GitHub', open: 'Open', online: 'Open online', clone: 'Clone',
      openFolder: 'Open folder', newProject: 'New project', newRepo: 'New repository', remote: 'Server (SSH)', all: 'All', mine: 'Mine', priv: 'Private', ro: 'Read-only', archived: 'Archived',
      onDisk: 'On your computer', none: 'No projects here yet.', noMatch: 'Nothing matches the search.', connect: 'Connect GitHub to see all your repositories and your organizations\' here.',
      withGh: 'Sign in with GitHub', withPat: 'With a token', loading: 'Loading your repositories…', today: 'today', yesterday: 'yesterday', days: d => d + ' days ago', months: m => m + (m === 1 ? ' month ago' : ' months ago'), years: y => y + (y === 1 ? ' year ago' : ' years ago'),
      hint: 'Type to search · Enter opens the first one', more: n => n + ' more: use search',
      openNow: 'Active now', go: 'Go', thisWin: 'This window', working: 'Working', planReady: 'Plan ready to approve', needsHelp: 'Needs your help', ready: 'Ready', newWin: 'Opens in another window: this project keeps working',
      background: 'In the background', otherWin: 'In another window', needsAnswer: 'Needs your answer', finished: 'Finished', finishedErr: 'Finished with problems',
      sync: {local0: () => 'Not on GitHub yet', ahead0: () => 'Not on GitHub yet', synced: () => 'Up to date with GitHub', behind: s => s.behind + (s.behind === 1 ? ' new change on GitHub' : ' new changes on GitHub'), ahead: s => s.ahead ? s.ahead + (s.ahead === 1 ? ' commit to send' : ' commits to send') : 'Branch not pushed', diverged: s => s.ahead + ' to send · ' + s.behind + ' to bring'},
      syncing: 'Syncing…', autoOn: 'always in sync', publish: 'Upload to GitHub', publishTip: 'Creates the repository in your account and uploads this project', pull: 'Get changes', pullTip: 'Brings what is new on GitHub without losing yours', push: 'Send', pushTip: 'Uploads your commits to GitHub', syncBoth: 'Sync', syncTip: 'Brings what is new on GitHub, then sends yours'}
  };
  const L = () => T[(data && data.lang) || 'es'];

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function btn(text, cls, fn, title) { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', fn); return b; }
  function ago(ms) {
    if (!ms) return '';
    const d = Math.floor((Date.now() - ms) / 86400000);
    if (d < 1) return L().today; if (d === 1) return L().yesterday; if (d < 30) return L().days(d);
    const m = Math.floor(d / 30); if (m < 12) return L().months(m);
    return L().years(Math.floor(m / 12));
  }


  function statusOf(o) {
    const l = L();
    if (!o) return null;
    if (o.needs) return {cls: 'attention', text: l.needsAnswer + ': «' + o.needs + '»'};
    if (o.state === 'running' || o.state === 'planning') return {cls: 'working', text: l.working + (o.task ? ': «' + o.task + '»' : '')};
    if (o.finished) return {cls: o.outcome === 'error' ? 'attention' : 'ready', text: (o.outcome === 'error' ? l.finishedErr : o.outcome === 'plan' ? l.planReady : l.finished) + (o.task ? ': «' + o.task + '»' : '')};
    if (o.state === 'awaiting' || o.outcome === 'plan') return {cls: 'attention', text: l.planReady};
    if (o.outcome === 'error') return {cls: 'attention', text: l.needsHelp};
    return {cls: 'ready', text: l.ready};
  }
  function statusEl(o) {
    const s = statusOf(o);
    if (!s) return null;
    const e = el('span', 'status ' + s.cls);
    e.append(el('span', 'dot'), el('span', null, s.text));
    return e;
  }

  function syncText(sy) { const f = L().sync[sy.state + (sy.remote ? '' : '0')] || L().sync[sy.state]; return typeof f === 'function' ? f(sy) : sy.text; }
  function matches(text) { const q = query.trim().toLowerCase(); return !q || text.toLowerCase().includes(q); }

  function render() {
    if (!data) return;
    const l = L();
    const focused = document.activeElement && document.activeElement.id === 'q';
    app.replaceChildren();
    const head = el('header', 'head');
    const hi = el('h1', 'hello');
    hi.append(document.createTextNode(data.greeting + (data.name ? ', ' : '')));
    if (data.name) hi.append(el('span', 'name', data.name));
    head.append(hi);
    if (data.user) head.append(el('div', 'user', '@' + data.user));
    head.append(el('p', 'ask', l.ask));
    app.append(head);

    const bar = el('div', 'bar');
    const q = el('input', 'search'); q.id = 'q'; q.type = 'search'; q.placeholder = l.search; q.value = query; q.autocomplete = 'off';
    q.addEventListener('input', () => { query = q.value; renderLists(); });
    q.addEventListener('keydown', e => { if (e.key === 'Enter') { const first = app.querySelector('.row .primary'); if (first) first.click(); } });
    bar.append(q);
    const acts = el('div', 'acts');
    acts.append(btn(l.openFolder, 'act', () => vscode.postMessage({type: 'openFolder'})), btn(l.newProject, 'act', () => vscode.postMessage({type: 'newProject'})));
    if (data.signedIn) acts.append(btn(l.newRepo, 'act', () => vscode.postMessage({type: 'newRepo'})));
    acts.append(btn(l.remote, 'act', () => vscode.postMessage({type: 'remote'})));
    bar.append(acts);
    app.append(bar);

    const lists = el('div', 'lists'); lists.id = 'lists';
    app.append(lists);
    app.append(el('footer', 'foot', 'Arkon ' + (data.version || '') + ' · ' + l.hint));
    renderLists();
    if (focused || !query) setTimeout(() => q.focus(), 0);
  }

  function section(title, count) {
    const s = el('section', 'sec');
    const h = el('h2', null, title);
    if (count) h.append(el('span', 'count', String(count)));
    s.append(h);
    return s;
  }

  function renderLists() {
    const l = L();
    const box = document.getElementById('lists');
    if (!box) return;
    box.replaceChildren();
    // Abiertos ahora (en esta y otras ventanas)
    const open = (data.open || []).filter(w => matches(w.name + ' ' + (w.home || '')));
    if (open.length) {
      const s0 = section(l.openNow, open.length);
      for (const w of open) {
        const r = el('div', 'row');
        const info = el('div', 'info');
        const name = el('div', 'rname', w.name);
        const tag = w.self ? l.thisWin : w.inWindow ? l.otherWin : w.background ? l.background : '';
        if (tag) name.append(el('span', 'tags'), el('span', 'tag', tag));
        info.append(name);
        const st = statusEl(w); if (st) info.append(st);
        info.append(el('div', 'meta', w.home || ''));
        r.append(info, btn(w.self || w.inWindow ? l.go : l.open, 'primary', () => vscode.postMessage({type: 'focus', id: w.id})));
        s0.append(r);
      }
      box.append(s0);
    }
    // Locales
    const local = data.local.filter(p => matches(p.name + ' ' + p.path + ' ' + (p.github || '')));
    const s1 = section(l.local, local.length);
    if (!local.length) s1.append(el('div', 'empty', data.local.length ? l.noMatch : l.none));
    for (const p of local.slice(0, 30)) {
      const r = el('div', 'row');
      const info = el('div', 'info');
      const name = el('div', 'rname', p.name);
      info.append(name);
      const st = statusEl(p.open); if (st) info.append(st);
      const sy = p.sync;
      if (sy) { const se = el('span', 'sync ' + sy.state); se.append(el('span', 'dot'), el('span', null, sy.working ? l.syncing : syncText(sy) + (sy.auto ? ' · ' + l.autoOn : ''))); info.append(se); }
      info.append(el('div', 'meta', [p.home, p.github ? 'github.com/' + p.github : '', ago(p.at)].filter(Boolean).join(' · ')));
      const go = btn(p.open && (p.open.self || p.open.inWindow) ? l.go : l.open, 'primary', () => vscode.postMessage({type: 'openLocal', path: p.path}));
      const ra = el('div', 'ra');
      const sact = (text, what, title) => ra.append(btn(text, 'ghost', e => { e.stopPropagation(); vscode.postMessage({type: 'sync', path: p.path, what}); }, title));
      if (sy && !sy.working) {
        if (!sy.remote) sact(l.publish, 'publish', l.publishTip);
        else if (sy.state === 'behind') sact(l.pull, 'pull', l.pullTip);
        else if (sy.state === 'ahead') sact(l.push, 'push', l.pushTip);
        else if (sy.state === 'diverged') sact(l.syncBoth, 'sync', l.syncTip);
      }
      ra.append(go);
      r.append(info, ra);
      r.addEventListener('dblclick', () => go.click());
      s1.append(r);
    }
    if (local.length > 30) s1.append(el('div', 'empty', l.more(local.length - 30)));
    box.append(s1);
    // GitHub
    const s2 = section(l.gh, data.repos.length);
    if (!data.signedIn) {
      const c = el('div', 'connect');
      c.append(el('p', null, l.connect));
      const b = el('div', 'acts');
      b.append(btn(l.withGh, 'act strong', () => vscode.postMessage({type: 'signIn', method: 'auto'})), btn(l.withPat, 'act', () => vscode.postMessage({type: 'signIn', method: 'token'})));
      c.append(b);
      s2.append(c);
    } else {
      if (data.error) s2.append(el('div', 'empty', data.error));
      const owners = [...new Set(data.repos.filter(r => r.owner !== data.user).map(r => r.owner))];
      if (owners.length) {
        const seg = el('div', 'seg');
        for (const [id, label] of [['all', l.all], ['mine', l.mine], ...owners.slice(0, 6).map(o => ['o:' + o, o])]) seg.append(btn(label, 'chip' + (filter === id ? ' on' : ''), () => { filter = id; renderLists(); }));
        s2.append(seg);
      }
      const repos = data.repos.filter(r => (filter === 'all' || (filter === 'mine' ? r.owner === data.user : r.owner === filter.slice(2))) && matches(r.full + ' ' + (r.description || '')));
      if (data.loading && !data.repos.length) s2.append(el('div', 'empty', l.loading));
      else if (!repos.length) s2.append(el('div', 'empty', data.repos.length ? l.noMatch : l.none));
      for (const r of repos.slice(0, 40)) {
        const row = el('div', 'row');
        const info = el('div', 'info');
        const name = el('div', 'rname');
        name.append(el('span', 'owner', r.owner + ' / '), document.createTextNode(r.name));
        const tags = [];
        if (r.private) tags.push(l.priv);
        if (!r.canPush) tags.push(l.ro);
        if (r.archived) tags.push(l.archived);
        if (r.local) tags.push(l.onDisk);
        const tg = el('span', 'tags');
        for (const x of tags) tg.append(el('span', 'tag', x));
        name.append(tg);
        info.append(name);
        const rst = statusEl(r.open); if (rst) info.append(rst);
        if (r.description) info.append(el('div', 'desc', r.description));
        info.append(el('div', 'meta', [r.language, ago(Date.parse(r.pushedAt))].filter(Boolean).join(' · ')));
        const actions = el('div', 'ra');
        if (r.local) actions.append(btn(r.open && (r.open.self || r.open.inWindow) ? l.go : l.open, 'primary', () => vscode.postMessage({type: 'openLocal', path: r.local}), r.local));
        else actions.append(btn(l.online, 'primary', () => vscode.postMessage({type: 'openRepo', full: r.full, mode: 'online'})), btn(l.clone, 'ghost', () => vscode.postMessage({type: 'openRepo', full: r.full, mode: 'clone'})));
        row.append(info, actions);
        s2.append(row);
      }
      if (repos.length > 40) s2.append(el('div', 'empty', l.more(repos.length - 40)));
    }
    box.append(s2);
  }

  let lastKey = '';
  window.addEventListener('message', e => {
    if (!(e.data && e.data.type === 'home')) return;
    const key = JSON.stringify(e.data);
    if (key === lastKey) return;
    const first = !data;
    lastKey = key; data = e.data;
    // Las actualizaciones periódicas solo repintan las listas (no te quitan el buscador ni el scroll)
    if (first || !document.getElementById('lists')) render(); else { const y = window.scrollY; renderLists(); window.scrollTo(0, y); }
  });
  document.addEventListener('keydown', e => {
    const q = document.getElementById('q');
    if (q && document.activeElement !== q && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) q.focus();
  });
  vscode.postMessage({type: 'ready'});
})();
