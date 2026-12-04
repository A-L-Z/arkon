'use strict';
// Avisos al teléfono con ntfy (app gratuita para Android e iPhone). El "tema" es un nombre aleatorio y largo
// que funciona como contraseña: solo quien lo conoce recibe los avisos. Por defecto no se envía el texto de la tarea.
const crypto = require('crypto');

const newTopic = () => 'arkon-' + crypto.randomBytes(12).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 18).toLowerCase();
const validTopic = t => /^[A-Za-z0-9_-]{12,64}$/.test(String(t || ''));

async function send({server = 'https://ntfy.sh', topic, title, message, tags = [], priority = 3, click} = {}) {
  if (!validTopic(topic)) throw new Error('Tema de avisos no válido.');
  const u = new URL(server);
  if (u.protocol !== 'https:') throw new Error('El servidor de avisos debe usar https.');
  const body = {topic, title: String(title || 'Arkon').slice(0, 120), message: String(message || '').slice(0, 1000), tags, priority};
  if (click && /^https:\/\//.test(click)) body.click = click;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 10000);
  try {
    const r = await fetch(u.origin + '/', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body), signal: ac.signal});
    if (!r.ok) throw new Error('El servidor de avisos respondió ' + r.status);
  } finally { clearTimeout(timer); }
}

module.exports = {newTopic, validTopic, send};
