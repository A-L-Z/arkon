# Arkon

Agente de desarrollo para VS Code, en español e inglés. Describes lo que quieres y **Claude** analiza y planifica. **Codex** implementa, con la ayuda de **Grok** en las tareas pequeñas. Tú revisas cada cambio en el editor y lo subes a GitHub sin salir del chat.

Arkon no trae cuentas ni claves propias. Cada persona usa sus propias cuentas de Claude Code y Codex, y todo se procesa en su computadora.

## Instalación

1. Descarga el archivo `arkon-<versión>.vsix` de la última versión en [Releases](https://github.com/A-L-Z/arkon/releases/latest).
2. En VS Code ve a **Extensiones** › **⋯** › **Install from VSIX…** y elige el archivo, o ejecuta:

   ```bash
   code --install-extension arkon-<versión>.vsix
   ```

Funciona en VS Code, Cursor, VSCodium y Windsurf. Si prefieres un editor con Arkon ya integrado, mira [Arkon Editor](https://github.com/A-L-Z/arkon-editor).

## Requisitos

- VS Code 1.90 o superior.
- [Claude Code](https://docs.anthropic.com/claude-code) y [Codex CLI](https://github.com/openai/codex), instalados y con tu sesión iniciada.
- `git`.
- Opcional: Grok Build, para repartir tareas pequeñas, y GitHub CLI (`gh`), para crear Pull Requests.

Al abrir Arkon por primera vez, un asistente revisa todo lo anterior y te ayuda a resolver lo que falte.

## Cómo se usa

1. Escribe la tarea y pulsa Enter.
2. Arkon decide el camino según el modo (selector inferior):
   - **Equipo** (predeterminado). Claude analiza, Arkon reparte las subtareas entre Codex y Grok, y Codex integra y verifica.
   - **Ahorro**. Las tareas pequeñas van directo a Codex sin gastar tokens de Claude. Las medianas se planean con Haiku y las grandes con Sonnet.
   - **Automático**, **Con aprobación** (revisas el plan antes de ejecutarlo) o **Solo Codex**.
3. Al terminar aparece la tarjeta **Cambios**, con cada archivo y sus líneas `+`/`−`. Puedes revisar la comparación, y aceptar o deshacer por archivo, por bloque o todo.
4. Escribe "súbelo a GitHub" o `/commit`. Arkon genera el mensaje, hace el commit y el push, y te ofrece crear el Pull Request.

## Funciones

**Varios proyectos sin detener el trabajo.** Las tareas de cada proyecto corren en el *motor* de Arkon, un proceso aparte. Con el botón de Inicio cierras el proyecto (se guarda todo) y abres otro en la misma ventana: lo que dejaste trabajando sigue hasta terminar. El Inicio muestra qué hace cada uno (*Trabajando*, *Necesita tu respuesta*, *Terminó*) y te avisa.

**La IA en vivo.** Mientras Codex trabaja ves qué archivo lee, qué edita y qué comando ejecuta. Si escribes algo, *Corregir ahora* lo detiene en ese paso y sigue con tu indicación, sin perder lo que ya hizo.

**Modo Especificación.** Para cosas grandes: Claude escribe requisitos, diseño y tareas (`.arkon/specs/`), tú apruebas cada paso y Codex hace las tareas una por una. **Trabajo largo** deja trabajar sin pedir permiso a cada rato, pero se detiene en lo delicado (borrar, claves, base de datos, publicar, pagos, CI).

**Automatizaciones.** Al guardar: revisar seguridad, correr pruebas o pedir una tarea. En GitHub: trabajar los issues con una etiqueta (rama, PR y comentario) y avisar cuando falla Actions. Se activan por proyecto y por computadora.

**Pull requests.** `/pr` muestra los PRs abiertos; cada uno con su diff, los comentarios en su línea y una revisión con IA que tú eliges qué publicar (comentar, aprobar o pedir cambios).

**Agentes ACP.** Agrega Gemini CLI, Goose, OpenCode, Qwen Code o Claude Code y Codex con su adaptador, o cualquier agente que hable Agent Client Protocol. Arkon les da los archivos del proyecto y nada fuera de él.

**Siguiente edición con Tab.** Si cambias un nombre, Arkon te propone el mismo cambio en la siguiente aparición; Tab lo aplica y se encadena.

**En el chat.** Buscar en la conversación (Ctrl+F), editar tareas de la cola, diagramas de Mermaid y tablas, y *Reportar un problema* sin tus datos personales.

**Contexto preciso con @.** Escribe `@` para recorrer las carpetas del proyecto, o `@nombre` para buscar en todo el proyecto. Puedes mencionar varios archivos y carpetas en un mismo mensaje. También hay menciones especiales: `@selección`, `@errores` y `@archivo`. El botón **@** abre un buscador con selección múltiple.

**Adjuntos.** Admite imágenes, PDF, Word, Excel, PowerPoint, código y texto: con el clip, pegando o arrastrando. El texto se extrae en tu computadora.

**Dictado por voz.** En el editor Arkon pulsas el micrófono, hablas y vuelves a pulsar: el texto aparece en el chat. Se transcribe en tu computadora con Whisper (la primera vez descarga el modelo, 57 MB, con tu permiso). En VS Code normal se usa el dictado del propio editor.

**Ojos: revisión visual.** Cuando un cambio afecta a lo que se ve, Arkon abre el proyecto en un navegador invisible (tu Chrome, Chromium, Edge o Brave), toma capturas en escritorio, tableta y móvil, y anota los errores de JavaScript, de consola y de red, además de los desbordes horizontales. Las capturas aparecen en el chat, con *Antes* y *Después*, y Codex las revisa para corregir lo que se vea mal. Si adjuntas una imagen de referencia, Codex compara el resultado con ella. Usa `/ver` para mirar el proyecto en cualquier momento, o `/ver http://localhost:3000` para una dirección concreta. Necesita que el proyecto esté corriendo (`/run`) o que tenga un `index.html`. En programas de terminal (Python, Node, Go, Rust), `/ver` los ejecuta unos segundos, muestra su salida y detecta errores para que la IA los corrija.

**Compatible con Claude Code y Codex.** Instala skills desde GitHub con `/skill <dirección>` y úsalas con Claude, Codex y Grok. Agrega conectores MCP una sola vez (`/conector`) y quedan configurados en Claude Code y en Codex. Las skills, comandos y conectores de tus plugins de Claude Code también funcionan con las otras IAs. Tus `/comandos` de Claude Code y prompts de Codex aparecen en el chat.

**IAs locales y modo privado.** Arkon detecta Ollama y LM Studio, descarga modelos con un botón y puede planear y responder con ellos. En modo privado todo se hace en tu computadora. También admite tus propias claves de OpenRouter, Gemini y DeepSeek, guardadas cifradas.

**Inicio.** Al abrir el editor Arkon te saluda por tu nombre y te pregunta en qué proyecto vas a trabajar, con tus proyectos locales y de GitHub a un clic.

**Proyectos de GitHub.** Con `/github` inicias sesión y ves tus repositorios y los de tus organizaciones. Crea repositorios nuevos con plantilla, ábrelos en línea sin descargar nada (subes los cambios con un commit, a una rama nueva o con Pull Request) o clónalos.

**Escudo de seguridad, versiones actuales y diseño.** Las IAs reciben reglas de código seguro, las versiones exactas de tus librerías y la dirección de diseño del proyecto. Arkon revisa la seguridad de cada cambio, `/seguridad` revisa todo el proyecto, su historial y sus dependencias (con Semgrep, Gitleaks y OSV-Scanner si los tienes), puede hacer una auditoría con IA de permisos, pagos y datos personales, y exporta un informe; y los Ojos califican el diseño para que no se note hecho con IA.

**IA local ligera.** Arkon revisa tu equipo y te recomienda el modelo que cabe sin ponerlo lento: en una Mac de 8 GB, `qwen2.5-coder:3b`; en una de 16 GB, el de 7B. Con modelos pequeños programa el agente de Arkon: elige los archivos, divide la tarea en pasos cortos, cambia un archivo a la vez, revisa la sintaxis y le devuelve al modelo cualquier error para que lo corrija. El modo ligero deja núcleos libres y descarga el modelo cuando no lo usas. *Ajustes › Modelos › Preparar IA local* lo instala todo.

**Funciones de editor.** Autocompletado con Tab usando un modelo local, edición en línea con `Ctrl+Alt+K` y revisión de código con `/pr`.

**Mapa del proyecto.** `/mapa` muestra qué archivo usa a cuál, qué funciones define cada uno y qué cambió en cada tarea. Las IAs lo consultan antes de trabajar: saben qué se conecta con qué sin releer todo el código.

**Conversaciones, publicar y más.** Varias conversaciones por proyecto. `/publicar` sube el proyecto a Vercel, Netlify, GitHub Pages o Railway con tu cuenta. *Nuevo proyecto* crea uno desde una plantilla. `/pruebas` escribe pruebas automáticas, `/linea` regresa el proyecto a cualquier punto anterior y el modo aprender explica cada cambio. Arkon también puede avisarte al teléfono cuando termina una tarea larga.

**Tareas en paralelo.** `/paralelo <tarea>` pone a Codex a trabajar en una copia aparte del proyecto (su propia rama de Git) mientras sigues usando el chat. Al terminar ves qué archivos cambió y decides: *Aplicar al proyecto* (los cambios entran a la revisión normal y se pueden deshacer) o *Descartar*. Hasta 3 a la vez.

**Búsqueda en el código.** `/buscar <qué>` encuentra funciones, clases y fragmentos por significado con un índice local que se actualiza solo. Si Ollama tiene un modelo de embeddings (por ejemplo `nomic-embed-text`), la búsqueda es semántica. El mismo índice elige el código que recibe Claude al planear.

**Consumo por IA.** En *Ajustes › Consumo* ves cuántas veces trabajó cada IA hoy y en los últimos 7 días, con los tokens cuando la herramienta los informa.

**Recuperación.** Si el editor se cierra a mitad de una tarea, al volver Arkon te avisa y te deja reintentarla.

**Actualizaciones.** Arkon avisa cuando hay una versión nueva y se actualiza con un clic. Cada descarga se comprueba con su huella SHA-256.

**Idioma.** La interfaz y las respuestas de las IAs pueden estar en español o en inglés (*Ajustes › Idioma*).

**Cola de tareas.** Mientras Arkon trabaja puedes seguir escribiendo. Cada mensaje nuevo espera su turno, y puedes reordenar, quitar o pausar la cola.

**Comandos rápidos.**

| Comando | Qué hace |
| --- | --- |
| `/fix` | Arregla los errores del panel de Problemas |
| `/test` | Ejecuta las pruebas o la compilación |
| `/explica`, `/ask` | Responde en el chat sin modificar archivos |
| `/commit` | Hace commit y push a GitHub |
| `/run` | Arranca el proyecto |
| `/ver [dirección]` | Capturas y errores del navegador; salida de programas de terminal |
| `/buscar <qué>` | Busca en el código por significado |
| `/mapa` | Mapa visual del proyecto |
| `/publicar` | Publica el proyecto en internet |
| `/pruebas [qué]` | Escribe pruebas automáticas |
| `/linea` | Vuelve el proyecto a un punto anterior |
| `/nuevo-proyecto` | Crea un proyecto desde una plantilla |
| `/paralelo <tarea>` | Hace la tarea en una copia aparte mientras sigues trabajando |
| `/pr [número]` | Revisión de código de la rama o de un pull request |
| `/skill <dirección>` | Instala una skill desde GitHub |
| `/conector` | Agrega un conector MCP para Claude Code y Codex |
| `/deshacer` | Deshace los últimos cambios |
| `/nuevo` | Empieza una conversación nueva |
| `/ayuda` | Muestra la lista de comandos |

**Verificación automática.** Después de cada cambio, Arkon ejecuta `test`, `typecheck`, `build` o `lint`. Si algo falla, Codex lo corrige (hasta 2 intentos).

**Arreglar con Arkon.** Abre la bombilla (Ctrl+.) sobre cualquier error subrayado en el editor.

**Servidores locales.** Arranca el proyecto, detecta los puertos y abre `localhost` dentro de VS Code o en el navegador.

**Preguntas.** Se responden en el chat sin crear ni modificar archivos.

**Problemas que se repiten.** Arkon los escala a Claude Sonnet junto con el historial de intentos, para encontrar la causa real.

**Memoria del proyecto y skills.** Las notas fijas del proyecto y tus skills (`~/.claude/skills`, `~/.codex/skills`, `~/.arkon/skills`) se comparten con todos los agentes.

## Ahorro de tokens

- Arkon busca en tu computadora el código relacionado con la tarea y le envía a Claude solo lo necesario.
- Git, aceptar, deshacer y los mensajes de commit se resuelven en local, sin IA.
- Las continuaciones retoman la sesión anterior de Codex en lugar de repetir todo el contexto.
- Puedes fijar un límite diario de tokens de Claude en *Ajustes*.

## Privacidad y seguridad

- **Tus cuentas, tus claves.** Arkon no incluye ni guarda credenciales. Solo ejecuta los CLIs que tú instalaste. Su única descarga propia es el modelo de voz, y solo si la apruebas.
- **Secretos ocultos.** Antes de enviar texto a cualquier agente, Arkon oculta claves de API, tokens, contraseñas, JWT y claves privadas. Los archivos `.env` y de claves nunca se envían ni se adjuntan.
- **Nada fuera del proyecto.** Las menciones y el panel no pueden leer archivos fuera de la carpeta del proyecto.
- **Solo carpetas de confianza.** Arkon no se activa en modo restringido, y los comandos de los agentes solo se configuran en tus Ajustes de usuario. Un repositorio clonado no puede cambiarlos.
- **Capturas en tu computadora.** Las capturas de la revisión visual se toman con un navegador local y temporal, sin tu perfil ni tus sesiones, y se borran a los 14 días.
- **Claves cifradas.** Las claves de OpenRouter, Gemini y DeepSeek se guardan en el almacén seguro del editor, nunca en los ajustes ni en el proyecto. Los tokens de los conectores se quedan en la configuración local de Claude Code y Codex.
- **Deshacer siempre.** Antes de cada ejecución, Arkon guarda un punto de control en un Git interno, fuera de tu proyecto y sin tocar tu repositorio.

Más detalles en [SECURITY.md](SECURITY.md).

## Permisos de Codex

| Modo | Qué permite |
| --- | --- |
| Acceso total | Puede instalar programas, usar internet y escribir fuera del proyecto |
| Proyecto + internet | Puede instalar dependencias, pero solo escribe dentro del proyecto |
| Solo proyecto | Sin internet |

## Configuración

Todos los ajustes están en *Configuración › Extensiones › Arkon* (`duoAI.*`). Los más usados se cambian desde el propio panel, en *Ajustes*.

## Documentación y comunidad

- Página: [a-l-z.github.io/arkon](https://a-l-z.github.io/arkon/)
- Ideas, dudas y ayuda: [Discussions](https://github.com/A-L-Z/arkon/discussions)
- Reportar un error: [Issues](https://github.com/A-L-Z/arkon/issues/new/choose) (o *Ajustes › Reportar un problema*, que arma el informe sin tus datos)
- Qué viene: [ROADMAP.md](ROADMAP.md) · Cómo colaborar: [CONTRIBUTING.md](CONTRIBUTING.md)

## Apoyar el proyecto

Arkon es gratis y de código abierto. Si te ahorra tiempo, puedes apoyarlo en [GitHub Sponsors](https://github.com/sponsors/A-L-Z) o con el botón *Apoyar* en *Ajustes*.

## Licencia

MIT
