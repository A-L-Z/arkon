'use strict';
// Qué tan potente es la computadora y qué IA local le conviene, para que programar con un modelo
// en tu equipo no lo deje lento. Todo se calcula en local; nada se envía a internet.
const os = require('os');
const {execFile} = require('child_process');

const GB = 1024 ** 3;

/** Memoria de video de NVIDIA en GB (0 si no hay). */
function nvidiaVram() {
  return new Promise(resolve => {
    try {
      execFile('nvidia-smi', ['--query-gpu=memory.total', '--format=csv,noheader,nounits'], {timeout: 2500, windowsHide: true}, (err, out) => {
        if (err) return resolve(0);
        const mb = String(out || '').split('\n').map(s => Number(s.trim())).filter(n => n > 0);
        resolve(mb.length ? Math.max(...mb) / 1024 : 0);
      });
    } catch { resolve(0); }
  });
}

/** Datos del equipo: {ramGB, freeGB, cores, platform, arch, cpu, appleSilicon, vramGB, gpu} */
async function detect(opts = {}) {
  const cpus = os.cpus() || [];
  const cpu = String((cpus[0] && cpus[0].model) || '').replace(/\s+/g, ' ').trim();
  const platform = opts.platform || process.platform, arch = opts.arch || process.arch;
  const appleSilicon = platform === 'darwin' && (arch === 'arm64' || /Apple M\d/i.test(cpu));
  const vramGB = appleSilicon ? 0 : (opts.vramGB !== undefined ? opts.vramGB : await nvidiaVram());
  return {
    ramGB: Math.round((opts.ramGB || os.totalmem() / GB) * 10) / 10,
    freeGB: Math.round((opts.freeGB !== undefined ? opts.freeGB : os.freemem() / GB) * 10) / 10,
    cores: opts.cores || cpus.length || 4,
    platform, arch, cpu, appleSilicon,
    vramGB: Math.round(vramGB * 10) / 10,
    gpu: appleSilicon ? 'apple' : vramGB >= 4 ? 'nvidia' : 'cpu'
  };
}

// Niveles: cuánto modelo cabe sin que el equipo se ponga lento.
const TIERS = [
  {id: 'minimo', max: 2.5, agent: 'qwen2.5-coder:1.5b', complete: 'qwen2.5-coder:0.5b', ctx: 4096, label: 'Mínimo'},
  {id: 'ligero', max: 5.5, agent: 'qwen2.5-coder:3b', complete: 'qwen2.5-coder:0.5b', ctx: 6144, label: 'Ligero'},
  {id: 'normal', max: 11, agent: 'qwen2.5-coder:7b', complete: 'qwen2.5-coder:1.5b', ctx: 8192, label: 'Normal'},
  {id: 'fuerte', max: 20, agent: 'qwen2.5-coder:14b', complete: 'qwen2.5-coder:1.5b', ctx: 12288, label: 'Fuerte'},
  {id: 'potente', max: Infinity, agent: 'qwen3-coder:30b', complete: 'qwen2.5-coder:1.5b', ctx: 16384, label: 'Potente'}
];
const SIZES = {'qwen2.5-coder:0.5b': '0.4 GB', 'qwen2.5-coder:1.5b': '1 GB', 'qwen2.5-coder:3b': '1.9 GB', 'qwen2.5-coder:7b': '4.7 GB', 'qwen2.5-coder:14b': '9 GB', 'qwen3-coder:30b': '19 GB'};

/**
 * Memoria que la IA puede usar sin quitarle espacio a lo demás (editor, navegador, sistema).
 * Mac con chip M: memoria unificada, ~55 %. Tarjeta NVIDIA: su memoria de video. Solo procesador: ~45 % de la RAM.
 */
function usableGB(hw) {
  if (hw.appleSilicon) return hw.ramGB * 0.55;
  if (hw.vramGB >= 4) return hw.vramGB * 0.9;
  return hw.ramGB * 0.45;
}

/** Recomendación: {tier, label, agent, complete, ctx, threads, usable, reason, sizes} */
function recommend(hw) {
  const usable = usableGB(hw);
  let i = TIERS.findIndex(t => usable < t.max);
  if (i < 0) i = TIERS.length - 1;
  // Sin tarjeta de video ni chip M todo corre en el procesador: un nivel menos para que no se sienta lento
  const cpuOnly = !hw.appleSilicon && !(hw.vramGB >= 4);
  if (cpuOnly && i > 0) i--;
  if (cpuOnly && i > 2) i = 2;
  const t = TIERS[i];
  const where = hw.appleSilicon ? 'chip ' + (/(M\d\w*)/.exec(hw.cpu) || ['', 'M'])[1] + ' con memoria unificada'
    : hw.vramGB >= 4 ? 'tarjeta de video con ' + Math.round(hw.vramGB) + ' GB' : 'solo procesador (sin tarjeta de video compatible)';
  return {
    tier: t.id, label: t.label, agent: t.agent, complete: t.complete, ctx: t.ctx,
    threads: threadsFor(hw), usable: Math.round(usable * 10) / 10,
    reason: Math.round(hw.ramGB) + ' GB de RAM · ' + hw.cores + ' núcleos · ' + where,
    sizes: {agent: SIZES[t.agent] || '', complete: SIZES[t.complete] || ''}
  };
}

/** Núcleos para la IA: deja libres los suficientes para que el editor y el sistema sigan fluidos. */
function threadsFor(hw) {
  const c = hw.cores || 4;
  return c >= 6 ? c - 2 : Math.max(1, c - 1);
}

/** Tamaño del modelo en miles de millones de parámetros a partir del nombre (qwen2.5-coder:7b → 7). 0 si no se sabe. */
function modelParams(name) {
  const m = /(?:^|[:\-_/])(\d+(?:\.\d+)?)b\b/i.exec(String(name || ''));
  return m ? Number(m[1]) : 0;
}

/**
 * Opciones de Ollama para no saturar el equipo: contexto acotado, núcleos libres y el modelo
 * se descarga de la memoria a los pocos minutos sin uso.
 */
function ollamaOptions(hw, {light = true, ctx, freeGB} = {}) {
  const rec = hw ? recommend(hw) : {ctx: 8192, threads: 4};
  let numCtx = ctx || rec.ctx;
  const free = freeGB !== undefined ? freeGB : hw ? hw.freeGB : 99;
  // Poca memoria libre (no en Mac: ahí la memoria "libre" siempre se ve baja por la caché)
  if (light && hw && !hw.appleSilicon && free < 1.5) numCtx = Math.min(numCtx, 4096);
  const options = {num_ctx: numCtx};
  if (light) { options.num_thread = rec.threads; options.num_batch = 256; }
  return {options, keep_alive: light ? '3m' : '15m'};
}

// Estado compartido: mientras el agente local trabaja, el autocompletado espera para no competir por la memoria.
const busy = {local: false};
let cache = null;
/** detect() una sola vez por sesión (la RAM y los núcleos no cambian). */
function cached() { if (!cache) cache = detect().catch(() => null); return cache; }

module.exports = {busy, cached, detect, recommend, usableGB, threadsFor, modelParams, ollamaOptions, TIERS};
