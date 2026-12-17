'use strict';
// Varias ventanas de Arkon al mismo tiempo: cada ventana anota qué proyecto tiene abierto y qué está
// haciendo, para que el Inicio muestre "Trabajando en…" / "Listo" de todos tus proyectos.
// Solo se guarda en tu computadora (carpeta de Arkon), con permisos solo para ti.
const fs = require('fs');
const path = require('path');

const STALE_MS = 45000;

class WindowRegistry {
  constructor(dir, id = process.pid + '-' + Math.random().toString(36).slice(2, 8)) {
    this.dir = dir;
    this.id = id;
    this.file = path.join(dir, id + '.json');
    this.last = '';
  }

  /** info: {project, name, online, state, task, startedAt, outcome} */
  write(info) {
    const data = JSON.stringify({...info, pid: process.pid, id: this.id, updated: Date.now()});
    // Solo escribe si algo cambió (o cada 15 s como señal de vida)
    const key = JSON.stringify({...info});
    if (key === this.last && Date.now() - (this.lastAt || 0) < 15000) return;
    this.last = key; this.lastAt = Date.now();
    try { fs.mkdirSync(this.dir, {recursive: true, mode: 0o700}); fs.writeFileSync(this.file, data, {mode: 0o600}); } catch {}
  }

  remove() { try { fs.rmSync(this.file, {force: true}); } catch {} }

  /** Ventanas vivas (incluida esta). Borra las de ventanas que ya se cerraron. */
  list() {
    const out = [];
    let names = [];
    try { names = fs.readdirSync(this.dir).filter(n => n.endsWith('.json')); } catch { return out; }
    for (const n of names) {
      const f = path.join(this.dir, n);
      let w;
      try { w = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
      let alive = Date.now() - (w.updated || 0) < STALE_MS;
      if (alive && w.pid && w.pid !== process.pid) { try { process.kill(w.pid, 0); } catch (e) { if (e.code === 'ESRCH') alive = false; } }
      if (!alive) { try { fs.rmSync(f, {force: true}); } catch {} continue; }
      out.push({...w, self: w.id === this.id});
    }
    return out;
  }
}

module.exports = {WindowRegistry, STALE_MS};
