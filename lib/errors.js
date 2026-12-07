'use strict';
// Traduce errores técnicos (Git, npm, Claude, Codex…) a una explicación en español
// con una acción para resolverlos cuando es posible.
//
// explain(texto) → {title, detail, actions:[{id, label}]} | null

const RULES = [
  {
    test: /Please tell me who you are|unable to auto-detect email address|Identidad del autor desconocido|Author identity unknown/i,
    title: 'Git no sabe quién eres',
    detail: 'Cada commit lleva el nombre y el correo de su autor, y en esta computadora no están configurados.',
    actions: [{id: 'gitIdentity', label: 'Configurar nombre y correo'}]
  },
  {
    test: /Authentication failed|could not read Username|Permission denied \(publickey\)|terminal prompts disabled|invalid username or password|Support for password authentication was removed/i,
    title: 'GitHub no aceptó tus credenciales',
    detail: 'GitHub ya no acepta la contraseña normal. Inicia sesión en GitHub desde VS Code (ícono de cuenta, abajo a la izquierda) o configura una llave SSH.',
    actions: [{id: 'githubLogin', label: 'Iniciar sesión en GitHub'}]
  },
  {
    test: /\[rejected\].*\(fetch first\)|non-fast-forward|Updates were rejected because the (remote|tip)/i,
    title: 'GitHub tiene cambios que tú no tienes',
    detail: 'Alguien (o tú desde otra computadora) subió cambios a esta rama. Hay que traerlos primero y luego volver a subir.',
    actions: [{id: 'gitPullRetry', label: 'Traer cambios y reintentar'}]
  },
  {
    test: /has no upstream branch|no upstream configured/i,
    title: 'La rama todavía no existe en GitHub',
    detail: 'Arkon la publicará como rama nueva.',
    actions: [{id: 'gitPushUpstream', label: 'Publicar la rama'}]
  },
  {
    test: /does not appear to be a git repository|No such remote|'origin' does not appear/i,
    title: 'El proyecto no está conectado a GitHub',
    detail: 'Crea un repositorio vacío en GitHub y conéctalo con: git remote add origin <url-del-repositorio>',
    actions: []
  },
  {
    test: /not a git repository/i,
    title: 'Esta carpeta no usa Git',
    detail: 'Para guardar versiones y subir a GitHub, inicializa Git en el proyecto.',
    actions: [{id: 'gitInit', label: 'Inicializar Git'}]
  },
  {
    test: /merge conflict|CONFLICT \(content\)|needs merge|you need to resolve your current index/i,
    title: 'Hay conflictos entre tus cambios y los de GitHub',
    detail: 'Abre el panel de Control de código fuente de VS Code, resuelve los archivos marcados y vuelve a intentarlo.',
    actions: [{id: 'openScm', label: 'Abrir Control de código fuente'}]
  },
  {
    test: /(claude|codex)["']?: (command )?not found|No se pudo iniciar "(claude|codex)"|spawn (claude|codex) ENOENT/i,
    title: 'No se encontró Claude o Codex',
    detail: 'Instálalos y abre una terminal nueva. Si ya están instalados, indica la ruta completa en Ajustes › duoAI (obtenla con "which claude" o "which codex").',
    actions: [{id: 'openSetup', label: 'Abrir el asistente'}]
  },
  {
    test: /Invalid API key|Please run \/login|not logged in|authentication_error|OAuth token has expired|Credit balance is too low|Failed to authenticate|login reached its time limit|claude auth login|CLAUDE_CODE_OAUTH_TOKEN/i,
    title: 'Claude no tiene una sesión válida',
    detail: 'Tu sesión de Claude venció. Pulsa «Iniciar sesión en Claude»: se abre una terminal con «claude auth login» y el navegador para autorizar. Mientras tanto, Codex sigue con tus tareas.',
    actions: [{id: 'loginClaude', label: 'Iniciar sesión en Claude'}]
  },
  {
    test: /codex login|Not logged in to Codex|401 Unauthorized|Missing (OpenAI )?API key/i,
    title: 'Codex no tiene una sesión válida',
    detail: 'Abre una terminal, ejecuta "codex login" e inicia sesión con tu cuenta.',
    actions: [{id: 'loginCodex', label: 'Iniciar sesión en Codex'}]
  },
  {
    test: /rate.?limit|usage limit|429|quota exceeded|You've hit your usage limit/i,
    title: 'Llegaste al límite de uso',
    detail: 'Tu plan alcanzó su límite por ahora. Puedes esperar a que se renueve o cambiar a "Solo Codex" (si el límite es de Claude) para seguir trabajando.',
    actions: [{id: 'flowDirect', label: 'Cambiar a Solo Codex'}]
  },
  {
    test: /EADDRINUSE|address already in use|Port \d+ is in use/i,
    title: 'El puerto ya está ocupado',
    detail: 'Ya hay un servidor usando ese puerto, probablemente una copia anterior del proyecto. Detenla o usa la que ya está corriendo.',
    actions: [{id: 'stopServers', label: 'Detener servidores'}]
  },
  {
    test: /ERESOLVE|peer dep|Could not resolve dependency/i,
    title: 'Conflicto de versiones en las dependencias',
    detail: 'Dos paquetes piden versiones incompatibles de otro. Codex puede ajustarlas.',
    actions: [{id: 'askFix', label: 'Pedir a Codex que lo arregle'}]
  },
  {
    test: /ENOSPC|No space left on device/i,
    title: 'El disco está lleno',
    detail: 'Libera espacio (por ejemplo, borra node_modules de proyectos que no uses) y vuelve a intentarlo.',
    actions: []
  },
  {
    test: /error_max_turns/i,
    title: 'Claude se quedó sin pasos',
    detail: 'Usó todos los pasos permitidos revisando archivos antes de terminar el plan. Vuelve a intentarlo indicando el archivo con @, o cambia a "Solo Codex" para esta tarea.',
    actions: [{id: 'flowDirect', label: 'Cambiar a Solo Codex'}]
  },
  {
    test: /Tiempo agotado/i,
    title: 'La tarea tardó demasiado',
    detail: 'Se detuvo al llegar al tiempo máximo. Divide la tarea en partes más pequeñas o aumenta el límite en Ajustes › duoAI.',
    actions: []
  }
];

function explain(text) {
  const t = String(text || '');
  for (const r of RULES) if (r.test.test(t)) return {title: r.title, detail: r.detail, actions: r.actions.slice()};
  return null;
}

module.exports = {explain};
