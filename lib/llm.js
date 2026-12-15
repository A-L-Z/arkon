'use strict';
// Modelos de IA fuera de las CLIs: locales (Ollama, LM Studio) o con tu propia clave (OpenRouter, Gemini, DeepSeek).
// Todos hablan el formato de OpenAI (/chat/completions). Las claves viven en el almacén seguro del editor,
// nunca en los ajustes ni en archivos del proyecto.

const PROVIDERS = {
  ollama: {label: 'Ollama', base: 'http://127.0.0.1:11434/v1', local: true},
  lmstudio: {label: 'LM Studio', base: 'http://127.0.0.1:1234/v1', local: true},
  openrouter: {label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: true, defaultModel: 'qwen/qwen3-coder', keyUrl: 'https://openrouter.ai/keys'},
  gemini: {label: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', key: true, defaultModel: 'gemini-2.5-flash', keyUrl: 'https://aistudio.google.com/apikey'},
  deepseek: {label: 'DeepSeek', base: 'https://api.deepseek.com/v1', key: true, defaultModel: 'deepseek-chat', keyUrl: 'https://platform.deepseek.com/api_keys'}
};

/** Modelos recomendados para descargar con Ollama (tamaños aproximados). */
const RECOMMENDED = [
  {name: 'qwen2.5-coder:3b', size: '1.9 GB', use: 'Programar en equipos de 8 GB de RAM sin que se pongan lentos'},
  {name: 'qwen2.5-coder:7b', size: '4.7 GB', use: 'Programar en equipos normales (16 GB de RAM)'},
  {name: 'qwen2.5-coder:1.5b', size: '1 GB', use: 'Autocompletado rápido con Tab'},
  {name: 'qwen2.5-coder:0.5b', size: '0.4 GB', use: 'Autocompletado en equipos muy modestos'},
  {name: 'moondream', size: '1.7 GB', use: 'Ojos para la IA local: describe capturas de páginas'},
  {name: 'qwen2.5-coder:14b', size: '9 GB', use: 'Mejor calidad (32 GB de RAM)'},
  {name: 'gpt-oss:20b', size: '13 GB', use: 'El modelo abierto que Codex usa en modo local'},
  {name: 'qwen3-coder:30b', size: '19 GB', use: 'El más capaz (48 GB de RAM o más)'},
  {name: 'llama3.2:3b', size: '2 GB', use: 'Muy ligero, para equipos modestos'}
];

const validModel = m => /^[A-Za-z0-9._:/@-]{1,120}$/.test(String(m || ''));

function baseFor(provider, cfg) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error('Proveedor desconocido: ' + provider);
  if (provider === 'ollama') {
    const custom = String((cfg && cfg.ollamaUrl) || process.env.OLLAMA_HOST || '').trim();
    if (custom) return (/^https?:\/\//.test(custom) ? custom : 'http://' + custom).replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1';
  }
  return p.base;
}

async function fetchJson(url, opts = {}, timeoutMs = 4000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, {...opts, signal: opts.signal || ac.signal});
    const text = await r.text();
    let body = null;
    try { body = JSON.parse(text); } catch {}
    if (!r.ok) {
      const msg = body && (body.error && (body.error.message || body.error) || body.message) || text.slice(0, 300);
      const e = new Error('HTTP ' + r.status + ': ' + String(msg).slice(0, 300)); e.status = r.status; throw e;
    }
    return body;
  } finally { clearTimeout(t); }
}

/** Estado de los servidores locales: {ollama:{running, models:[{name,size}]}, lmstudio:{running, models}} */
async function localStatus(cfg) {
  const out = {ollama: {running: false, models: []}, lmstudio: {running: false, models: []}};
  const ob = baseFor('ollama', cfg).replace(/\/v1$/, '');
  try {
    const tags = await fetchJson(ob + '/api/tags', {}, 2500);
    out.ollama = {running: true, models: (tags.models || []).map(m => ({name: m.name, size: m.size || 0, family: (m.details && m.details.family) || ''}))};
  } catch {}
  try {
    const list = await fetchJson(PROVIDERS.lmstudio.base + '/models', {}, 2500);
    out.lmstudio = {running: true, models: (list.data || []).map(m => ({name: m.id, size: 0}))};
  } catch {}
  return out;
}

/**
 * Descarga un modelo con Ollama. onProgress({status, pct}). Devuelve cuando termina.
 */
async function ollamaPull(model, {cfg, onProgress, signal} = {}) {
  if (!validModel(model)) throw new Error('Nombre de modelo no válido.');
  const ob = baseFor('ollama', cfg).replace(/\/v1$/, '');
  const r = await fetch(ob + '/api/pull', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({name: model, stream: true}), signal});
  if (!r.ok || !r.body) throw new Error('Ollama no pudo descargar ' + model + ' (HTTP ' + r.status + ').');
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '', last = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    buf += dec.decode(value, {stream: true});
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      if (o.error) throw new Error(o.error);
      last = o.status || last;
      const pct = o.total ? Math.floor((o.completed || 0) / o.total * 100) : null;
      if (onProgress) onProgress({status: last, pct});
    }
  }
  if (!/success/i.test(last)) throw new Error('La descarga no terminó (' + last + ').');
}

/**
 * Una llamada de chat. images: [{path}] (solo si el modelo las admite).
 * Devuelve {text, tokens}.
 */
async function chat({provider, model, key, system, prompt, cfg, timeoutMs = 600000, signal, maxTokens}) {
  const p = PROVIDERS[provider];
  if (!p) throw new Error('Proveedor desconocido: ' + provider);
  if (p.key && !key) throw new Error('Falta tu clave de ' + p.label + '. Guárdala en Ajustes › Modelos.');
  if (!model) throw new Error('Elige un modelo de ' + p.label + ' en Ajustes › Modelos.');
  const headers = {'content-type': 'application/json'};
  if (key) headers.authorization = 'Bearer ' + key;
  if (provider === 'openrouter') { headers['HTTP-Referer'] = 'https://github.com/A-L-Z/arkon'; headers['X-Title'] = 'Arkon'; }
  const messages = [];
  if (system) messages.push({role: 'system', content: system});
  messages.push({role: 'user', content: prompt});
  const body = {model, messages, stream: false, temperature: 0.2};
  if (maxTokens) body.max_tokens = maxTokens;
  const j = await fetchJson(baseFor(provider, cfg) + '/chat/completions', {method: 'POST', headers, body: JSON.stringify(body), signal}, timeoutMs);
  const choice = j && j.choices && j.choices[0];
  let text = choice && choice.message ? String(choice.message.content || '') : '';
  text = text.replace(/^<think>[\s\S]*?<\/think>\s*/, ''); // modelos de razonamiento
  const u = (j && j.usage) || {};
  return {text: text.trim(), tokens: (u.prompt_tokens || 0) + (u.completion_tokens || 0)};
}

/**
 * Chat con un modelo local cuidando el equipo: opciones de Ollama (contexto, núcleos, cuánto tiempo
 * queda cargado) y, si se pide, respuesta obligada a seguir un esquema JSON.
 * messages: [{role, content}]. Devuelve {text, tokens}.
 */
async function chatLocal({provider, model, messages, schema, maxTokens, ollama, cfg, signal, timeoutMs = 600000, temperature = 0.15}) {
  if (!model) throw new Error('Elige un modelo local en Ajustes › Modelos.');
  if (provider === 'ollama') {
    const ob = baseFor('ollama', cfg).replace(/\/v1$/, '');
    const options = {temperature, ...((ollama && ollama.options) || {})};
    if (maxTokens) options.num_predict = maxTokens;
    const body = {model, messages, stream: false, options};
    if (ollama && ollama.keep_alive) body.keep_alive = ollama.keep_alive;
    if (schema) body.format = schema;
    const j = await fetchJson(ob + '/api/chat', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body), signal}, timeoutMs);
    let text = String((j && j.message && j.message.content) || '');
    text = text.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, '');
    const speed = j && j.eval_count && j.eval_duration ? Math.round(j.eval_count / (j.eval_duration / 1e9) * 10) / 10 : 0;
    return {text: text.trim(), tokens: ((j && j.prompt_eval_count) || 0) + ((j && j.eval_count) || 0), speed};
  }
  const body = {model, messages, stream: false, temperature};
  if (maxTokens) body.max_tokens = maxTokens;
  if (schema) body.response_format = {type: 'json_schema', json_schema: {name: 'respuesta', strict: true, schema}};
  const j = await fetchJson(baseFor(provider, cfg) + '/chat/completions', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body), signal}, timeoutMs);
  const choice = j && j.choices && j.choices[0];
  const text = String((choice && choice.message && choice.message.content) || '').replace(/^\s*<think>[\s\S]*?<\/think>\s*/, '');
  const u = (j && j.usage) || {};
  return {text: text.trim(), tokens: (u.prompt_tokens || 0) + (u.completion_tokens || 0)};
}

/** Completa código entre prefijo y sufijo (autocompletado). Usa FIM de Ollama si está disponible. */
async function complete({provider, model, key, prefix, suffix, cfg, signal, maxTokens = 96, ollama}) {
  if (provider === 'ollama') {
    const ob = baseFor('ollama', cfg).replace(/\/v1$/, '');
    const extra = (ollama && ollama.options) || {};
    const j = await fetchJson(ob + '/api/generate', {method: 'POST', headers: {'content-type': 'application/json'}, signal,
      body: JSON.stringify({model, prompt: prefix, suffix, stream: false, raw: false, ...(ollama && ollama.keep_alive ? {keep_alive: ollama.keep_alive} : {}), options: {...extra, temperature: 0.1, num_predict: maxTokens, stop: ['\n\n\n']}})}, 8000);
    return String((j && j.response) || '');
  }
  const r = await chat({provider, model, key, cfg, signal, maxTokens, timeoutMs: 8000,
    system: 'Eres un motor de autocompletado de código. Devuelve SOLO el texto que va en <CURSOR>, sin explicaciones ni bloques de código.',
    prompt: prefix.slice(-3000) + '<CURSOR>' + suffix.slice(0, 1000)});
  return r.text.replace(/^```\w*\n?|```$/g, '');
}

/** Embeddings con Ollama (para el índice semántico). Devuelve una lista de vectores. */
async function embed(model, inputs, {cfg, signal} = {}) {
  const ob = baseFor('ollama', cfg).replace(/\/v1$/, '');
  const j = await fetchJson(ob + '/api/embed', {method: 'POST', headers: {'content-type': 'application/json'}, signal, body: JSON.stringify({model, input: inputs})}, 60000);
  return (j && j.embeddings) || null;
}
const isEmbedModel = n => /embed|minilm|bge-|\be5\b|gte-|arctic-embed/i.test(String(n || ''));

module.exports = {embed, isEmbedModel, PROVIDERS, RECOMMENDED, localStatus, ollamaPull, chat, chatLocal, complete, baseFor, validModel};
