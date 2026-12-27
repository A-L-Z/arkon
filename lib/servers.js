'use strict';
// Servidores de desarrollo: detectar scripts, arrancarlos en terminales de VS Code
// y descubrir en qué puerto quedaron escuchando.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const {runProcess} = require('./util');

const RUN_SCRIPTS = ['dev', 'start', 'serve', 'start:dev', 'develop'];
const SUBDIRS = ['', 'client', 'frontend', 'web', 'server', 'backend', 'api', 'app'];
const COMMON_PORTS = [3000, 3001, 3333, 4000, 4200, 4321, 5000, 5001, 5173, 5174, 8000, 8080, 8081, 8888, 9000];

function packageManager(dir, root) {
  for (const d of [dir, root]) {
    if (fs.existsSync(path.join(d, 'pnpm-lock.yaml'))) return 'pnpm';
    if (fs.existsSync(path.join(d, 'yarn.lock'))) return 'yarn';
    if (fs.existsSync(path.join(d, 'bun.lockb')) || fs.existsSync(path.join(d, 'bun.lock'))) return 'bun';
  }
  return 'npm';
}

/** Scripts que arrancan un servidor: [{id, label, cwd, command}] */
function detectRunScripts(root) {
  const out = [];
  for (const sub of SUBDIRS) {
    const dir = path.join(root, sub);
    const file = path.join(dir, 'package.json');
    if (!fs.existsSync(file)) continue;
    let pkg;
    try { pkg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { continue; }
    const scripts = pkg.scripts || {};
    const name = RUN_SCRIPTS.find(s => scripts[s]);
    if (!name) continue;
    const pm = packageManager(dir, root);
    const command = pm === 'npm' ? 'npm run ' + name : pm + ' ' + name;
    out.push({id: (sub || '.') + ':' + name, label: (sub || path.basename(root)) + ' · ' + name, cwd: dir, command, hint: String(scripts[name]).slice(0, 80)});
  }
  // Python / otros
  if (!out.length) {
    if (fs.existsSync(path.join(root, 'manage.py'))) out.push({id: 'django', label: 'Django', cwd: root, command: (process.platform === 'win32' ? 'python' : 'python3') + ' manage.py runserver'});
  }
  return out;
}

function parseProcNet(file) {
  const ports = new Set();
  try {
    const lines = fs.readFileSync(file, 'utf8').split('\n').slice(1);
    for (const l of lines) {
      const cols = l.trim().split(/\s+/);
      if (cols.length < 4 || cols[3] !== '0A') continue; // 0A = LISTEN
      const port = parseInt(cols[1].split(':')[1], 16);
      if (port) ports.add(port);
    }
  } catch {}
  return ports;
}

function parseNetstat(out) {
  const s = new Set();
  for (const m of String(out).matchAll(/^\s*TCP\s+\S+:(\d+)\s+\S+:0\s/gm)) s.add(Number(m[1]));
  return s;
}

/** Puertos TCP en escucha en esta máquina. */
async function listeningPorts() {
  if (process.platform === 'linux' && fs.existsSync('/proc/net/tcp')) {
    const s = parseProcNet('/proc/net/tcp');
    parseProcNet('/proc/net/tcp6').forEach(p => s.add(p));
    return s;
  }
  if (process.platform === 'win32') {
    // netstat viene con Windows. El estado sale traducido (LISTENING, ESCUCHANDO…): lo que escucha tiene puerto remoto 0.
    try {
      const r = await runProcess('netstat', ['-ano', '-p', 'TCP'], {timeout: 8000});
      const v6 = await runProcess('netstat', ['-ano', '-p', 'TCPv6'], {timeout: 8000});
      const s = parseNetstat(r.stdout + '\n' + v6.stdout);
      if (s.size) return s;
    } catch {}
  } else try {
    const r = await runProcess('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fn'], {timeout: 8000});
    const s = new Set();
    for (const m of r.stdout.matchAll(/^n.*:(\d+)$/gm)) s.add(Number(m[1]));
    if (s.size) return s;
  } catch {}
  const s = new Set();
  await Promise.all(COMMON_PORTS.map(async p => { if (await isOpen(p)) s.add(p); }));
  return s;
}

/** Sin host, prueba IPv4 e IPv6: Vite y otros servidores escuchan solo en ::1 cuando «localhost» es IPv6 (Mac y Windows). */
async function isOpen(port, host) {
  if (host) return connects(port, host);
  return (await connects(port, '127.0.0.1')) || connects(port, '::1');
}

function connects(port, host) {
  return new Promise(res => {
    const sock = net.connect({port, host});
    const done = v => { sock.destroy(); res(v); };
    sock.setTimeout(700, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}

/** IP de la máquina en la red local (útil para abrir desde el Mac cuando VS Code corre en Parallels). */
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return '';
}

module.exports = {parseNetstat, detectRunScripts, listeningPorts, isOpen, lanAddress, COMMON_PORTS};
