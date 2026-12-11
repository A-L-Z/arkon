'use strict';
// Diseño Arkon: que lo que construyen las IAs no se vea "hecho con IA".
// 1) Dirección de diseño del proyecto (.arkon/diseno.md) que todas las IAs respetan.
// 2) Reglas contra los vicios típicos (Inter en todo, degradados morados, tres tarjetas iguales…).
// 3) Auditoría de la página ya dibujada en el navegador: fuentes, colores, contraste, botones
//    pequeños en móvil, bloques repetidos, emojis como íconos. Da una calificación y qué corregir.
const fs = require('fs');
const path = require('path');

const FILE = root => path.join(root, '.arkon', 'diseno.md');

const ANTI_SLOP = [
  'Nada de Inter, Roboto, Arial, Poppins ni Space Grotesk como tipografía principal de títulos: elige una con carácter que encaje con el proyecto.',
  'Nada de degradados morado-azul, fondos con brillos o "glow", ni modo oscuro con neones por defecto.',
  'No repitas el patrón "hero centrado + tres tarjetas iguales con ícono + testimonios + llamada a la acción". Varía la composición: asimetría, columnas de distinto peso, espacio en blanco intencional.',
  'Sin emojis como íconos ni en los títulos; usa un set de íconos coherente (SVG) o ninguno.',
  'Nada de datos inventados (métricas, testimonios, logos de clientes, "10k usuarios"): usa los reales o deja un hueco claro para llenarlo.',
  'Sombras suaves y pocas; bordes redondeados consistentes (un solo radio base); no todo dentro de tarjetas.',
  'Textos concretos del negocio, no frases genéricas ("Lleva tu negocio al siguiente nivel", "Soluciones innovadoras").',
  'Contraste de texto mínimo 4.5:1, texto de al menos 16 px en móvil y botones de al menos 44 × 44 px.',
  'Jerarquía clara: un solo h1, títulos en orden, y que lo más importante se vea primero.'
];

// Direcciones de partida: cada una con tipografías, paleta y criterio concretos.
const DIRECTIONS = {
  editorial: {label: 'Editorial sobrio', detail: 'Como una revista: tipografía con serifa, mucho aire, pocos colores',
    fonts: ['Fraunces (títulos)', 'Source Serif 4 o IBM Plex Sans (texto)'], palette: {fondo: '#F7F5F0', texto: '#1B1A17', secundario: '#6B675E', acento: '#B4472C', linea: '#E3DED3'}, radius: '4px',
    notes: 'Columnas de lectura de 60–70 caracteres, títulos grandes con interlineado apretado, imágenes a sangre, detalles con filetes finos en lugar de tarjetas.'},
  calido: {label: 'Cálido y cercano', detail: 'Negocio local o de personas: tonos tierra, formas suaves',
    fonts: ['Bricolage Grotesque (títulos)', 'Nunito Sans (texto)'], palette: {fondo: '#FFF8F1', texto: '#2A211B', secundario: '#7A6A5D', acento: '#D9622B', apoyo: '#2F6B4F', linea: '#F0E2D3'}, radius: '14px',
    notes: 'Fotos reales del negocio y de las personas, textos en segunda persona, botones redondeados, ilustraciones solo si son propias.'},
  tecnico: {label: 'Técnico y preciso', detail: 'Herramientas, datos, desarrolladores: retícula clara, monoespaciada en detalles',
    fonts: ['Geist o IBM Plex Sans (títulos y texto)', 'JetBrains Mono o IBM Plex Mono (datos y código)'], palette: {fondo: '#FAFAF9', texto: '#111113', secundario: '#5C5F66', acento: '#0F62FE', linea: '#E4E4E7'}, radius: '6px',
    notes: 'Retícula visible, números alineados (tabular-nums), tablas limpias, densidad media, nada decorativo que no informe.'},
  lujo: {label: 'Lujo minimalista', detail: 'Marca premium: contraste alto, espacio generoso, muy pocos elementos',
    fonts: ['Cormorant Garamond o Playfair Display (títulos)', 'Manrope (texto)'], palette: {fondo: '#0E0E0C', texto: '#F2EFE8', secundario: '#A39E93', acento: '#C8A96A', linea: '#2A2925'}, radius: '0px',
    notes: 'Mayúsculas espaciadas en etiquetas pequeñas, fotografía protagonista, animaciones lentas y discretas, un solo color de acento.'},
  vivo: {label: 'Juvenil y con energía', detail: 'Productos de consumo, eventos: colores planos fuertes, formas grandes',
    fonts: ['Clash Display o Unbounded (títulos)', 'DM Sans (texto)'], palette: {fondo: '#FFFDF7', texto: '#141414', secundario: '#555555', acento: '#FF4F1F', apoyo: '#2B59FF', destaque: '#FFD23F', linea: '#141414'}, radius: '18px',
    notes: 'Bloques de color plano (sin degradados), bordes negros gruesos opcionales, tipografía enorme en los titulares, microinteracciones con rebote suave.'},
  confiable: {label: 'Institucional y confiable', detail: 'Finanzas, salud, gobierno: claridad, orden, accesibilidad primero',
    fonts: ['Public Sans (títulos y texto)', 'Source Serif 4 para citas (opcional)'], palette: {fondo: '#FFFFFF', texto: '#1B2733', secundario: '#4F5D6B', acento: '#1D5FA8', apoyo: '#2E7D4F', linea: '#DCE3EA'}, radius: '8px',
    notes: 'Formularios muy claros con etiquetas visibles, mensajes de error útiles, contraste AA o mejor, nada que parezca publicidad.'}
};

function read(root) { try { return fs.readFileSync(FILE(root), 'utf8'); } catch { return ''; } }

/** Crea el diseno.md a partir de una dirección y lo que contó el usuario. */
function build(root, {direction, audience, references, name}) {
  const d = DIRECTIONS[direction] || DIRECTIONS.editorial;
  const lines = [
    '# Dirección de diseño — ' + (name || path.basename(root)),
    '',
    '> Archivo de Arkon. Todas las IAs lo siguen en las tareas visuales. Edítalo cuando quieras.',
    '',
    '## Carácter',
    '- Dirección: **' + d.label + '** — ' + d.detail + '.',
    audience ? '- Para quién: ' + audience : '',
    references ? '- Referencias: ' + references : '',
    '',
    '## Tipografía',
    ...d.fonts.map(f => '- ' + f),
    '- Escala: 14 · 16 · 18 · 22 · 28 · 36 · 48 · 64 px. Texto base 16–18 px, interlineado 1.5; títulos 1.1–1.2.',
    '',
    '## Color',
    ...Object.entries(d.palette).map(([k, v]) => '- ' + k + ': `' + v + '`'),
    '- Un solo color de acento para las acciones principales. Nada de degradados salvo que la marca los tenga.',
    '',
    '## Forma y espacio',
    '- Radio base: ' + d.radius + ' (el mismo en botones, campos e imágenes).',
    '- Espaciado en múltiplos de 4 px (8, 12, 16, 24, 32, 48, 64, 96). Secciones con aire: 64–128 px en escritorio.',
    '- ' + d.notes,
    '',
    '## Evitar (se nota "hecho con IA")',
    ...ANTI_SLOP.map(r => '- ' + r),
    ''
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '');
  fs.mkdirSync(path.dirname(FILE(root)), {recursive: true});
  fs.writeFileSync(FILE(root), lines.join('\n'));
  return FILE(root);
}

/** Para los prompts de tareas visuales. */
function designPrompt(root) {
  const own = read(root).slice(0, 4000);
  return own
    ? 'DIRECCIÓN DE DISEÑO DEL PROYECTO (obligatoria en todo lo visual; está en .arkon/diseno.md):\n' + own
    : 'DISEÑO (que no se note hecho con IA):\n- ' + ANTI_SLOP.join('\n- ') + '\n- Si el proyecto ya tiene estilos, respétalos y sé coherente con ellos.';
}

// ---------- auditoría en el navegador ----------
// Se ejecuta dentro de la página (Runtime.evaluate). Devuelve medidas, no juicios.
const AUDIT_JS = `(() => {
  const vw = innerWidth, out = {fonts: {}, headFonts: {}, colors: {}, gradients: 0, purple: 0, glow: 0, lowContrast: [], smallText: 0, smallTargets: [], cards: [], emoji: [], noAlt: 0, h1: 0, skips: 0, radii: {}, sections: 0};
  const parse = c => { const m = /rgba?\\(([^)]+)\\)/.exec(c || ''); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return {r: p[0], g: p[1], b: p[2], a: p[3] === undefined ? 1 : p[3]}; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.5) return c; if (getComputedStyle(e).backgroundImage !== 'none') return null; } return {r: 255, g: 255, b: 255, a: 1}; };
  const name = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '');
  const emojiRe = /[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/u;
  let n = 0, prevH = 0;
  for (const el of document.querySelectorAll('body *')) {
    if (++n > 5000) break;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const bi = cs.backgroundImage;
    if (bi && bi.includes('gradient')) { out.gradients++; if (/(rgb\\((1[2-9]\\d|2[0-5]\\d), ?\\d{1,2}, ?2[0-5]\\d\\)|#[6-9a][0-9a-f]{2}[0-9a-f]{2}f[0-9a-f])/i.test(bi) || /(139, ?92, ?246|124, ?58, ?237|168, ?85, ?247|99, ?102, ?241|147, ?51, ?234)/.test(bi)) out.purple++; }
    if (/0px 0px \\d{2,}px/.test(cs.boxShadow) || (cs.textShadow !== 'none' && /0px 0px \\d{2,}px/.test(cs.textShadow))) out.glow++;
    const rad = cs.borderTopLeftRadius; if (rad && rad !== '0px' && (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.borderTopWidth !== '0px')) out.radii[rad] = (out.radii[rad] || 0) + 1;
    if (/^H[1-6]$/.test(el.tagName)) {
      const lv = Number(el.tagName[1]); if (lv === 1) out.h1++; if (prevH && lv > prevH + 1) out.skips++; prevH = lv;
      const f = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(); out.headFonts[f] = (out.headFonts[f] || 0) + 1;
      if (emojiRe.test(el.textContent || '')) out.emoji.push(name(el));
    }
    if (el.tagName === 'SECTION') out.sections++;
    if (el.tagName === 'IMG' && !el.hasAttribute('alt')) out.noAlt++;
    const own = [...el.childNodes].some(c => c.nodeType === 3 && c.textContent.trim().length > 1);
    if (own) {
      const f = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(); out.fonts[f] = (out.fonts[f] || 0) + 1;
      const size = parseFloat(cs.fontSize); if (size < 12) out.smallText++;
      const fg = parse(cs.color), bg = bgOf(el);
      if (fg) { const k = cs.color; out.colors[k] = (out.colors[k] || 0) + 1; }
      if (fg && bg && out.lowContrast.length < 12) {
        const a = lum(fg), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
        if (ratio < (large ? 3 : 4.5)) out.lowContrast.push({el: name(el), ratio: Math.round(ratio * 10) / 10, text: el.textContent.trim().slice(0, 40)});
      }
      if ((el.tagName === 'BUTTON' || el.tagName === 'A') && emojiRe.test(el.textContent || '') && out.emoji.length < 8) out.emoji.push(name(el));
    }
    if (vw < 600 && (el.tagName === 'BUTTON' || (el.tagName === 'A' && el.getAttribute('href')) || el.getAttribute('role') === 'button') && (r.width < 40 || r.height < 40) && out.smallTargets.length < 10) out.smallTargets.push({el: name(el), w: Math.round(r.width), h: Math.round(r.height)});
  }
  // Grupos de 3–4 bloques hermanos casi idénticos (el clásico "tres tarjetas con ícono")
  for (const p of document.querySelectorAll('body *')) {
    const kids = [...p.children].filter(k => k.getBoundingClientRect().height > 80);
    if (kids.length < 3 || kids.length > 4) continue;
    const cls = kids.map(k => (typeof k.className === 'string' ? k.className : '') + k.tagName);
    const sizes = kids.map(k => Math.round(k.getBoundingClientRect().width / 10));
    if (cls.every(c => c === cls[0]) && sizes.every(s => Math.abs(s - sizes[0]) <= 1) && kids.every(k => k.querySelector('svg,img,i,[class*=icon]'))) out.cards.push(name(p));
    if (out.cards.length >= 5) break;
  }
  return out;
})()`;

const GENERIC_FONTS = /^(inter|roboto|arial|helvetica|poppins|space grotesk|open sans|montserrat|system-ui|-apple-system|segoe ui|sans-serif)$/i;

/** Calificación 0–100 y lista de qué corregir, a partir de las medidas de escritorio y móvil. */
function score(desk, mobile) {
  const issues = [];
  const add = (pts, sev, title, fix) => issues.push({pts, sev, title, fix});
  if (!desk) return {score: 0, issues: []};
  const top = o => Object.entries(o || {}).sort((a, b) => b[1] - a[1]);
  const head = top(desk.headFonts)[0];
  const body = top(desk.fonts)[0];
  if (head && GENERIC_FONTS.test(head[0])) add(12, 'media', 'Títulos con una fuente genérica (' + head[0] + ')', 'Elige una tipografía con carácter para los títulos (ver .arkon/diseno.md o /diseño).');
  else if (!head && body && GENERIC_FONTS.test(body[0])) add(8, 'baja', 'Toda la página usa ' + body[0], 'Dale personalidad a los títulos con otra tipografía.');
  const families = top(desk.fonts).filter(([, c]) => c > 1).length;
  if (families > 3) add(6, 'baja', families + ' tipografías distintas', 'Usa como máximo dos (títulos y texto) y, si acaso, una monoespaciada.');
  if (desk.purple) add(14, 'media', 'Degradados morados/azules', 'Es el sello más reconocible de lo "hecho con IA". Usa colores planos de la paleta del proyecto.');
  else if (desk.gradients > 4) add(6, 'baja', desk.gradients + ' degradados', 'Reduce los degradados; con colores planos se ve más intencional.');
  if (desk.glow > 2) add(8, 'baja', 'Brillos (glow) en sombras o textos', 'Sombras suaves y cortas, o ninguna.');
  if (desk.cards.length) add(10, 'media', 'Bloques de tarjetas iguales con ícono (' + desk.cards.slice(0, 2).join(', ') + ')', 'Cambia la composición: una idea principal más grande, lista con números o columnas de distinto peso.');
  if (desk.emoji.length) add(8, 'media', 'Emojis como íconos (' + desk.emoji.slice(0, 3).join(', ') + ')', 'Usa íconos SVG coherentes o quítalos.');
  const lc = (desk.lowContrast || []).concat((mobile && mobile.lowContrast) || []);
  if (lc.length) add(Math.min(15, 4 + lc.length * 2), 'alta', lc.length + ' textos con poco contraste (p. ej. ' + lc[0].el + ', ' + lc[0].ratio + ':1)', 'Sube el contraste a 4.5:1 como mínimo (3:1 en textos grandes).');
  if (mobile && mobile.smallTargets.length) add(Math.min(12, 4 + mobile.smallTargets.length * 2), 'alta', mobile.smallTargets.length + ' botones o enlaces pequeños en móvil (p. ej. ' + mobile.smallTargets[0].el + ' de ' + mobile.smallTargets[0].w + '×' + mobile.smallTargets[0].h + ' px)', 'Que midan al menos 44 × 44 px para tocarlos con el dedo.');
  const small = desk.smallText + ((mobile && mobile.smallText) || 0);
  if (small > 3) add(6, 'media', small + ' textos de menos de 12 px', 'Texto de al menos 14 px (16 px en móvil).');
  if (desk.h1 !== 1) add(5, 'baja', desk.h1 === 0 ? 'La página no tiene h1' : desk.h1 + ' títulos h1', 'Un solo h1 por página, con el mensaje principal.');
  if (desk.skips) add(3, 'baja', 'Títulos que se saltan niveles', 'Usa h1 → h2 → h3 en orden.');
  if (desk.noAlt) add(5, 'media', desk.noAlt + ' imágenes sin texto alternativo', 'Agrega alt descriptivo (o alt="" si es decorativa).');
  const radii = Object.keys(desk.radii || {}).length;
  if (radii > 4) add(4, 'baja', radii + ' radios de borde distintos', 'Usa un radio base y uno grande como mucho.');
  const total = Math.max(0, 100 - issues.reduce((a, i) => a + i.pts, 0));
  return {score: total, issues: issues.sort((a, b) => b.pts - a.pts).map(({pts, ...rest}) => rest)};
}

function fixPrompt(audit, url) {
  return 'Mejora el diseño de ' + (url || 'la página') + ' corrigiendo estos problemas detectados en el navegador (calificación actual ' + audit.score + '/100). ' +
    'Respeta la dirección de diseño del proyecto y no cambies textos ni funcionalidad:\n' + audit.issues.map(i => '- [' + i.sev + '] ' + i.title + ' → ' + i.fix).join('\n');
}

module.exports = {ANTI_SLOP, DIRECTIONS, FILE, read, build, designPrompt, AUDIT_JS, score, fixPrompt};
