'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const {spawn} = require('child_process');

function stripAnsi(s) {
  return String(s || '').replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\u001b\][^\u0007]*\u0007/g, '');
}

// VS Code abierto desde el escritorio no siempre hereda el PATH de la terminal.
// Se añaden las rutas habituales (Homebrew, nvm, mise, asdf, volta, ~/.local/bin…).
// Se recalcula cada medio minuto: así encuentra lo que acabas de instalar sin reiniciar el editor.
let cachedEnv = null, cachedAt = 0;
function buildEnv(extra) {
  if (!cachedEnv || Date.now() - cachedAt > 30000) {
    const env = {...process.env};
    cachedAt = Date.now();
    if (process.platform === 'win32') {
      // Windows la llama «Path»: aquí siempre es PATH
      const keys = Object.keys(env).filter(k => k.toUpperCase() === 'PATH');
      const current = keys.map(k => env[k]).join(';').split(';').filter(Boolean);
      keys.forEach(k => delete env[k]);
      const {USERPROFILE, APPDATA, LOCALAPPDATA, ProgramFiles} = process.env;
      const dirs = [
        USERPROFILE && path.join(USERPROFILE, '.local', 'bin'), // instalador de Claude Code
        APPDATA && path.join(APPDATA, 'npm'),
        LOCALAPPDATA && path.join(LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
        LOCALAPPDATA && path.join(LOCALAPPDATA, 'Volta', 'bin'),
        LOCALAPPDATA && path.join(LOCALAPPDATA, 'pnpm'),
        USERPROFILE && path.join(USERPROFILE, '.bun', 'bin'),
        USERPROFILE && path.join(USERPROFILE, '.cargo', 'bin'),
        USERPROFILE && path.join(USERPROFILE, 'scoop', 'shims'),
        LOCALAPPDATA && path.join(LOCALAPPDATA, 'Programs', 'Ollama'),
        LOCALAPPDATA && path.join(LOCALAPPDATA, 'Programs', 'Git', 'cmd'),
        ProgramFiles && path.join(ProgramFiles, 'nodejs'),
        ProgramFiles && path.join(ProgramFiles, 'Git', 'cmd'),
        ProgramFiles && path.join(ProgramFiles, 'GitHub CLI')
      ].filter(Boolean);
      const seen = new Set(current.map(d => d.toLowerCase().replace(/\\+$/, '')));
      env.PATH = [...current, ...dirs.filter(d => !seen.has(d.toLowerCase()) && fs.existsSync(d))].join(';');
    } else {
      const home = os.homedir();
      const dirs = [
        path.join(home, '.local', 'share', 'mise', 'shims'),
        path.join(home, '.asdf', 'shims'),
        path.join(home, '.local', 'bin'),
        path.join(home, '.claude', 'local'),
        path.join(home, '.npm-global', 'bin'),
        path.join(home, '.volta', 'bin'),
        path.join(home, '.bun', 'bin'),
        path.join(home, '.cargo', 'bin'),
        path.join(home, '.local', 'share', 'fnm', 'aliases', 'default', 'bin'),
        '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/bin', '/bin', '/snap/bin'
      ];
      try {
        const nvm = path.join(home, '.nvm', 'versions', 'node');
        fs.readdirSync(nvm).sort((a, b) => b.localeCompare(a, 'en', {numeric: true})).forEach(v => dirs.push(path.join(nvm, v, 'bin')));
      } catch {}
      const current = (env.PATH || '').split(path.delimiter).filter(Boolean);
      env.PATH = [...current, ...dirs.filter(p => !current.includes(p) && fs.existsSync(p))].join(path.delimiter);
    }
    cachedEnv = env;
  }
  return extra ? {...cachedEnv, ...extra} : cachedEnv;
}

function killTree(child, signal) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {windowsHide: true});
    else process.kill(-child.pid, signal);
  } catch { try { child.kill(signal); } catch {} }
}

/**
 * Ejecuta un proceso y devuelve {code, signal, stdout, stderr, timedOut}.
 * Nunca rechaza por código de salida; solo si el programa no existe.
 */
function runProcess(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    let stdout = '', stderr = '', timedOut = false, done = false, child, timer, killTimer;
    const finish = (err, res) => {
      if (done) return;
      done = true;
      clearTimeout(timer); clearTimeout(killTimer);
      if (opts.onExit) opts.onExit(child);
      err ? reject(err) : resolve(res);
    };
    try {
      // Las consultas de fondo (git status) no bloquean el repositorio mientras tú o Arkon hacen un commit.
      // Sus mensajes van en inglés para reconocer cada error aunque tu sistema esté en español.
      const env = command === 'git' ? {...(opts.env || buildEnv()), GIT_OPTIONAL_LOCKS: '0', LANGUAGE: 'en'} : opts.env || buildEnv();
      const common = {cwd: opts.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true};
      child = process.platform === 'win32'
        ? winSpawn(command, args || [], common)
        : spawn(command, args, {...common, shell: false, detached: true});
    } catch (e) { finish(e); return; }
    if (opts.onSpawn) opts.onSpawn(child);
    if (opts.timeout) {
      timer = setTimeout(() => {
        timedOut = true; killTree(child, 'SIGTERM');
        killTimer = setTimeout(() => killTree(child, 'SIGKILL'), 2000);
      }, opts.timeout);
    }
    const max = opts.maxBuffer || 400000;
    child.stdout.on('data', b => { const s = b.toString(); stdout = (stdout + s).slice(-max); if (opts.onStdout) opts.onStdout(s); });
    child.stderr.on('data', b => { const s = b.toString(); stderr = (stderr + s).slice(-60000); if (opts.onStderr) opts.onStderr(s); });
    child.on('error', e => finish(e));
    child.on('close', (code, signal) => finish(null, {code, signal, stdout, stderr, timedOut}));
    child.stdin.on('error', () => {});
    if (opts.input !== undefined) child.stdin.end(opts.input); else child.stdin.end();
  });
}

/** Ruta completa de un programa en Windows (busca en PATH con las extensiones de PATHEXT). null si no está. */
function winResolve(command, env, cwd) {
  const get = k => { const key = Object.keys(env).find(x => x.toUpperCase() === k); return key ? env[key] : ''; };
  const exts = (get('PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  const names = /\.(com|exe|bat|cmd)$/i.test(command) ? [command] : exts.map(e => command + e);
  const dirs = /[\\/]/.test(command) ? [''] : get('PATH').split(';').map(d => d.replace(/^"|"$/g, '')).filter(Boolean);
  for (const d of dirs) for (const n of names) {
    const f = d ? path.win32.join(d, n) : path.win32.resolve(cwd || '.', n);
    // Los programas de la Microsoft Store existen, pero Windows no deja leer sus datos
    try { if (fs.statSync(f).isFile()) return f; } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return f; }
  }
  return null;
}

// En Windows hay dos clases de programas:
// - Los .exe (git, gh, node, claude nativo…) se ejecutan directo: Node les pasa los argumentos tal cual.
//   Si pasaran por cmd.exe con el doble escape de abajo, git recibiría «^status^» en lugar de «status».
// - Los .cmd (claude o codex instalados con npm) necesitan cmd.exe: se escapa cada argumento dos veces
//   para que ningún texto pueda ejecutar comandos extra.
function winSpawn(command, args, opts) {
  const file = winResolve(command, opts.env || process.env, opts.cwd);
  // Igual que en Mac y Linux. Si se dejara a cmd.exe, el aviso saldría en el idioma de Windows y no se reconocería
  if (!file) throw Object.assign(new Error('spawn ' + command + ' ENOENT'), {code: 'ENOENT', path: command});
  if (file && /[\\/]cmd\.exe$/i.test(file)) {
    // cmd /c "línea": la línea completa va entre comillas, sin que Node cambie las de adentro
    const i = args.findIndex(a => /^\/c$/i.test(a));
    if (i >= 0) return spawn(file, ['/d', '/s', '/c', '"' + args.slice(i + 1).join(' ') + '"'], {...opts, shell: false, windowsVerbatimArguments: true});
  }
  if (file && /\.(exe|com)$/i.test(file)) return spawn(file, args, {...opts, shell: false});
  return spawn(winCommandLine(command, args), [], {...opts, shell: true});
}

// Escapa un argumento para cmd.exe + CommandLineToArgvW (mismo método que cross-spawn).
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;
function winQuoteArg(arg, doubleEscape = true) {
  let a = String(arg).replace(/\r?\n/g, ' ');
  a = a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  a = '"' + a + '"';
  a = a.replace(CMD_META, '^$1');
  if (doubleEscape) a = a.replace(CMD_META, '^$1');
  return a;
}
function winCommandLine(command, args) {
  const cmd = /[\s"&|<>^()%!]/.test(command) ? winQuoteArg(command, false) : command;
  return [cmd, ...(args || []).map(a => winQuoteArg(a))].join(' ');
}

// Comando corto (git, etc.). Lanza error si el código no es 0.
async function exec(command, args, cwd, opts = {}) {
  const run = () => runProcess(command, args, {cwd, timeout: opts.timeout || 120000, env: opts.env, input: opts.input, maxBuffer: opts.maxBuffer || 5000000});
  let r = await run();
  // Otro programa (el editor, una terminal) está usando el repositorio: se espera un momento, como hace VS Code
  for (let i = 1; command === 'git' && r.code !== 0 && i <= 6 && /index\.lock['’]?: File exists/.test(r.stderr); i++) {
    await new Promise(res => setTimeout(res, 150 * i));
    r = await run();
  }
  if (r.code !== 0 && !opts.allowFail) {
    const e = new Error((r.stderr || r.stdout || ('código ' + r.code)).trim().slice(-1500));
    e.result = r;
    throw e;
  }
  return r;
}

function isUnknownOption(text) {
  return /unknown (option|argument)|unexpected argument|unrecognized (option|argument)|error: option|invalid option|found argument .* which wasn't expected/i.test(text || '');
}

function compactNumber(n) {
  if (!n) return '0';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return String(n);
}

function slug(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'cambios';
}

/** Abre una línea de comandos en el shell del sistema (cmd.exe o sh) y deja las comillas como están. */
function shellSpawn(line, opts) {
  return process.platform === 'win32' ? winSpawn('cmd.exe', ['/c', line], opts) : spawn('sh', ['-c', line], opts);
}

/** ¿Es la misma carpeta? Git escribe D:/x en Windows y el editor d:\\x; ahí y en Mac no importan las mayúsculas. */
function samePath(a, b) {
  const n = p => { const r = path.resolve(String(p || '')); return process.platform === 'linux' ? r : r.toLowerCase(); };
  return !!a && !!b && n(a) === n(b);
}

module.exports = {shellSpawn, winSpawn, samePath, winQuoteArg, winCommandLine, winResolve, stripAnsi, buildEnv, killTree, runProcess, exec, isUnknownOption, compactNumber, slug};
