'use strict';
// Asistente de primera vez: comprueba que todo lo necesario esté instalado y configurado
// en la computadora de quien usa Arkon. No guarda ni envía datos de nadie.
const os = require('os');
const {runProcess, stripAnsi, buildEnv} = require('./util');

async function run(cmd, args, cwd, timeout, env) {
  try {
    const r = await runProcess(cmd, args, {cwd: cwd || os.homedir(), timeout: timeout || 15000, env});
    return {found: true, code: r.code, out: stripAnsi(r.stdout + '\n' + r.stderr).trim(), timedOut: r.timedOut};
  } catch (e) { return {found: false, code: -1, out: e.message}; }
}
const firstLine = s => String(s || '').split('\n').find(l => l.trim()) || '';

/**
 * Devuelve [{id, label, status: 'ok'|'warn'|'error'|'skip', detail, action?:{id,label}}]
 */
async function check(opts) {
  const {claudeCmd, codexCmd, project} = opts;
  const out = [];
  const [claude, codex, git, node] = await Promise.all([
    run(claudeCmd, ['--version']), run(codexCmd, ['--version']), run('git', ['--version']), run('node', ['--version'])
  ]);

  out.push(claude.found && claude.code === 0
    ? {id: 'claude', label: 'Claude Code', status: 'ok', detail: firstLine(claude.out)}
    : {id: 'claude', label: 'Claude Code', status: 'error', detail: 'No está instalado o no se encuentra.', action: {id: 'installClaude', label: 'Cómo instalarlo'}});

  if (codex.found && codex.code === 0) {
    const st = await run(codexCmd, ['login', 'status']);
    const logged = st.code === 0 && !/not logged in/i.test(st.out);
    const unknown = st.code !== 0 && /unrecognized|unexpected|unknown/i.test(st.out);
    out.push(logged
      ? {id: 'codex', label: 'Codex', status: 'ok', detail: firstLine(codex.out) + ' · ' + firstLine(st.out)}
      : unknown
        ? {id: 'codex', label: 'Codex', status: 'ok', detail: firstLine(codex.out)}
        : {id: 'codex', label: 'Codex', status: 'warn', detail: 'Instalado, pero sin sesión iniciada.', action: {id: 'loginCodex', label: 'Iniciar sesión'}});
  } else {
    out.push({id: 'codex', label: 'Codex', status: 'error', detail: 'No está instalado o no se encuentra.', action: {id: 'installCodex', label: 'Cómo instalarlo'}});
  }

  if (git.found && git.code === 0) {
    const [name, email] = await Promise.all([run('git', ['config', '--get', 'user.name'], project), run('git', ['config', '--get', 'user.email'], project)]);
    const n = name.code === 0 ? name.out.trim() : '', e = email.code === 0 ? email.out.trim() : '';
    out.push(n && e
      ? {id: 'identity', label: 'Identidad de Git', status: 'ok', detail: n + ' · ' + e}
      : {id: 'identity', label: 'Identidad de Git', status: 'error', detail: 'Falta tu nombre o correo para firmar los commits.', action: {id: 'gitIdentity', label: 'Configurar'}});
  } else {
    out.push({id: 'git', label: 'Git', status: 'error', detail: 'No está instalado.', action: {id: 'installGit', label: 'Cómo instalarlo'}});
  }

  out.push(node.found && node.code === 0
    ? {id: 'node', label: 'Node.js', status: 'ok', detail: firstLine(node.out)}
    : {id: 'node', label: 'Node.js', status: 'warn', detail: 'No se encontró. Hace falta para correr y verificar proyectos JavaScript.', action: {id: 'installNode', label: 'Cómo instalarlo'}});

  if (project && git.found) {
    const remote = await run('git', ['remote', 'get-url', 'origin'], project);
    if (remote.code === 0 && remote.out) {
      const ls = await run('git', ['ls-remote', '--heads', 'origin'], project, 20000, buildEnv({GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', SSH_ASKPASS: ''}));
      out.push(ls.code === 0
        ? {id: 'github', label: 'Acceso a GitHub', status: 'ok', detail: firstLine(remote.out).replace(/^https?:\/\/|^git@/, '').replace(/\.git$/, '')}
        : {id: 'github', label: 'Acceso a GitHub', status: 'warn', detail: 'No se pudo comprobar desde la terminal. Si al subir falla, inicia sesión en GitHub desde VS Code.', action: {id: 'githubLogin', label: 'Iniciar sesión en GitHub'}});
    } else {
      out.push({id: 'github', label: 'Acceso a GitHub', status: 'skip', detail: 'Este proyecto no está conectado a un repositorio remoto.'});
    }
  }
  if (process.platform === 'linux') {
    const k = await keyring();
    out.push(k.ok
      ? {id: 'keyring', label: 'Llavero del sistema', status: 'ok', detail: 'Tus claves de API se guardan cifradas por el sistema.'}
      : {id: 'keyring', label: 'Llavero del sistema', status: 'warn', detail: 'No hay llavero activo: el editor guardaría tus claves con una protección débil. ' + keyringHelp(), action: {id: 'installKeyring', label: 'Activar llavero'}});
  }
  return out;
}

/** Linux: ¿hay un servicio de llavero (Secret Service) en la sesión? Sin él, las claves quedan poco protegidas. */
async function keyring() {
  const names = [];
  for (const m of ['ListNames', 'ListActivatableNames']) {
    const r = await run('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.' + m], undefined, 4000);
    if (r.code === 0) names.push(r.out);
  }
  if (!names.length) {
    const b = await run('busctl', ['--user', 'list', '--no-pager'], undefined, 4000);
    if (b.code === 0) names.push(b.out);
  }
  if (!names.length) return {ok: false, unknown: true};
  return {ok: names.some(n => n.includes('org.freedesktop.secrets'))};
}

function keyringHelp() {
  const fs = require('fs');
  if (fs.existsSync('/etc/arch-release')) return 'En Arch u Omarchy: sudo pacman -S --needed gnome-keyring libsecret, y vuelve a iniciar sesión.';
  if (fs.existsSync('/etc/debian_version')) return 'En Ubuntu o Debian: sudo apt install gnome-keyring libsecret-1-0, y vuelve a iniciar sesión.';
  if (fs.existsSync('/etc/fedora-release')) return 'En Fedora: sudo dnf install gnome-keyring libsecret, y vuelve a iniciar sesión.';
  return 'Instala gnome-keyring (o KWallet) y libsecret, y vuelve a iniciar sesión.';
}

const KEYRING_CMD = () => {
  const fs = require('fs');
  if (fs.existsSync('/etc/arch-release')) return 'sudo pacman -S --needed gnome-keyring libsecret';
  if (fs.existsSync('/etc/debian_version')) return 'sudo apt install -y gnome-keyring libsecret-1-0';
  if (fs.existsSync('/etc/fedora-release')) return 'sudo dnf install -y gnome-keyring libsecret';
  return '';
};

const INSTALL = {
  installClaude: 'https://docs.claude.com/en/docs/claude-code/setup',
  installCodex: 'https://developers.openai.com/codex/cli',
  installGit: 'https://git-scm.com/downloads',
  installNode: 'https://nodejs.org/',
  installGrok: 'https://x.ai/cli'
};

module.exports = {check, INSTALL, keyring, keyringHelp, KEYRING_CMD};
