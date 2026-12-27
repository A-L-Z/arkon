# Historial de cambios

## 6.4.4
- **Windows, programas instalados:** Arkon encuentra Claude, Codex, Node, Git, GitHub CLI y Ollama aunque Windows todavía no los tenga en su lista de rutas, y ve lo que acabas de instalar sin reiniciar el editor.
- **Windows en español:** si falta un programa, Arkon lo reconoce y te dice cómo instalarlo, en vez de mostrar un error suelto o darlo por instalado.
- **Windows, tareas en paralelo:** al terminar una, las dependencias de tu proyecto (`node_modules`) quedan intactas.
- **Windows, actualizar Arkon:** el botón Actualizar no llegaba a instalar en las pruebas; ahora espera a que se cierren el editor y su motor, e instala, también si tu nombre de usuario tiene acentos. Para pasar a esta versión en Windows, descarga el instalador a mano una vez.
- **Git en español:** los errores se explican igual aunque tu sistema no esté en inglés.
- **Mac:** los proyectos de Django arrancan con `python3`, y los ojos encuentran navegadores instalados solo para tu usuario.
- **Mac y Linux:** con varias versiones de Node en nvm, se usa la más nueva.

## 6.4.3
- **Lo mismo en Windows, Mac y Linux:** todas las pruebas de Arkon corren ahora en los tres, con la app instalada, y una versión no se publica si falla en alguno.
- **PDF, Word, Excel y PowerPoint** se leen sin instalar nada más. Antes hacían falta programas que Windows y Mac no traen.
- **Windows, terminales:** los comandos que abre Arkon (arrancar el proyecto, instalar, iniciar sesión) funcionan aunque PowerShell los bloquee.
- **Windows, servidores:** detecta cualquier puerto, no solo los más comunes.
- **Servidores que solo escuchan en IPv6** (Vite, por ejemplo) ya no desaparecen de la lista.
- **Git:** si el editor o una terminal está usando el repositorio, Arkon espera en vez de fallar. Consultar el estado ya no estorba a tus commits.
- **Windows, subir a GitHub:** usa la sesión del editor, como en Mac y Linux.
- **Windows, ojos:** las capturas de tu página funcionan aunque el navegador se vuelva a abrir por su cuenta.
- **Windows, IA local:** Arkon encuentra Ollama recién instalado sin reiniciar el editor.
- **Automatizaciones:** un cambio en su archivo siempre vuelve a pedir tu permiso.
- **Windows, ojos de terminal:** se respetan las comillas del comando que abre tu programa.

## 6.4.2
- **Iniciar sesión con GitHub:** el botón del Inicio abre el navegador, sin instalar nada. Si algo falla, el aviso se ve en pantalla. Si ya tienes sesión en GitHub CLI, la usa.
- **Windows:** Git, GitHub CLI y otros programas `.exe` recibían mal las órdenes y fallaban. Corregido.
- **Mac y Windows:** los proyectos ya no salen repetidos en el Inicio.
- **Mac:** si falta tu nombre o correo de Git, Arkon te los pide en lugar de guardar commits con un autor inventado.
- **A la par con GitHub:** sube a GitHub un proyecto que solo está en tu computadora, ve si vas adelantado o atrasado, y trae o envía cambios desde el chat o el Inicio.
- **Ojos:** captura la página en la que trabajó la IA, no siempre `index.html`.
- Pruebas en equipos reales de Mac y Windows.

## 6.4.1
- **Barra de arriba más limpia en el editor Arkon:** File, Edit, Selection, View… se juntan en un solo botón de menú (☰), como en Zed. Se aplica una vez; si prefieres el menú completo: Ajustes › `window.menuBarVisibility` › `classic`.
- **El motor ya no se queda prendido sin razón:** al revisar las pruebas de un proyecto, el motor seguía contando esos procesos aunque ya hubieran terminado, y el proyecto aparecía en el Inicio como *En segundo plano · Listo* para siempre. Ahora se apaga solo cuando de verdad no tiene trabajo.

## 6.4.0 — Documentación y comunidad
- **Página de Arkon** ([a-l-z.github.io/arkon](https://a-l-z.github.io/arkon/)): descargas para Windows, Mac y Linux que siempre apuntan a la última versión, primeros pasos, qué hace, privacidad y cómo abrir los instaladores sin firma.
- **Comunidad:** plantillas para reportar errores e ideas (con el informe sin datos personales de *Reportar un problema*), plantilla de pull request, guía para colaborar (`CONTRIBUTING.md`), hoja de ruta pública (`ROADMAP.md`) y Discussions para dudas.
- **Privacidad:** `SECURITY.md` explica el motor en segundo plano, los informes de problemas, las automatizaciones, la revisión de PRs, los agentes ACP y el Trabajo largo.
- **Editor:** si GitHub no tiene equipos Mac con Apple Silicon libres y esa versión sale sin el instalador para Mac M1–M4, se vuelve a intentar sola cada pocas horas hasta publicarlo.

## 6.3.0 — Conectado con todo
- **Pull requests dentro de Arkon** (`/pr`): la lista de PRs abiertos; al abrir uno ves su diff por archivo con números de línea y los comentarios en su línea. **Revisar con IA** deja comentarios en líneas reales del diff (con sugerencias de código); quitas los que no quieras y publicas en GitHub: comentar, aprobar o pedir cambios. También puedes responder comentarios y **Arreglar** lo que pide uno (Codex lo hace en tu rama del PR). Los archivos de claves nunca se envían a la IA y la descripción del PR se trata como datos, no como órdenes. `/pr local` revisa tu rama sin PR.
- **Agentes ACP:** Arkon habla Agent Client Protocol, el estándar abierto de Zed y JetBrains. *Ajustes › Agregar agente (ACP)* trae Gemini CLI, Claude Code y Codex con su adaptador, Qwen Code, Goose y OpenCode, o cualquier otro con su comando. Trabajan como ayudantes y ves sus pasos en vivo. Arkon les sirve los archivos **solo dentro del proyecto y nunca los de claves**, aprueba sus permisos una sola vez y no les deja ejecutar comandos salvo que permitas ayudantes sin modo protegido.
- **Predicción de la siguiente edición:** si cambias un nombre (variable, función, clase), Arkon te propone el mismo cambio en la siguiente aparición y lo aceptas con **Tab**; se encadena hasta la última y **Esc** la quita. Al instante, sin IA y sin internet.
- **Trabajar en un servidor:** *Servidor (SSH)* en el Inicio o el comando *Trabajar en un servidor*: instala la extensión libre Open Remote SSH (o WSL en Windows) desde Open VSX y abre el menú para conectarte. Arkon y su motor corren allá.

## 6.2.0 — Trabajar como un equipo profesional
- **Modo Especificación** (selector de modo o `/spec <qué quieres>`): antes de programar, Claude escribe **requisitos** (historias y criterios de aceptación), luego el **diseño** y luego las **tareas** en orden. Apruebas o pides cambios en cada paso; después Codex hace las tareas una por una, con los requisitos y el diseño a la mano, y las va marcando en `tareas.md`. Si una falla, se pausa. Todo queda en `.arkon/specs/` y puedes editarlo a mano: Arkon siempre lee lo último. `/spec` sin texto retoma una.
- **Modo Trabajo largo:** como Equipo, pero aprueba los planes solo, intenta más veces que pasen las pruebas y sigue con la cola. Se detiene a preguntarte cuando algo es delicado: borrar archivos, claves o `.env`, base de datos, publicar o hacer push, inicio de sesión o pagos, GitHub Actions, scripts que se ejecutan al instalar, o muchas líneas borradas.
- **Automatizaciones** (`.arkon/automatizaciones.json`, botón en Ajustes): al guardar un archivo, revisar su seguridad, correr las pruebas o pedir una tarea a la IA; trabajar los **issues de GitHub con una etiqueta** (solo los de quien administra el repositorio): rama `arkon/issue-N`, cambios, PR y comentario en el issue; y avisar cuando **falla GitHub Actions** en tu rama, con un botón para arreglarlo. Como el archivo viene en el proyecto, no hace nada hasta que lo actives, y si cambia hay que activarlo de nuevo.
- **Subagentes de subagentes:** una subtarea grande que toca varios archivos se divide otra vez y sus partes se hacen en paralelo (un nivel más). Se ve en el reparto del trabajo.

## 6.1.0 — Más cómodo y más confiable
- **Buscar en la conversación:** Ctrl+F (o la lupa arriba del chat) resalta las coincidencias; Enter y Shift+Enter para moverte entre ellas.
- **Editar una tarea de la cola:** botón *Editar*, o flecha arriba con el cuadro vacío. Vuelve al cuadro de texto con sus adjuntos.
- **Diagramas y tablas en el chat:** los diagramas de flujo de Mermaid se dibujan (monocromo, con *Ver código*) y las tablas de Markdown se ven como tablas.
- **Reportar un problema** (Ajustes, botón *Reportar* en los errores o el comando): arma un informe con la versión, el sistema y los errores recientes, **sin tus claves, usuario, correo, rutas ni IPs**. Primero lo revisas; se copia y se abre GitHub para que lo pegues. Nada se envía solo.
- **Actualizaciones para .deb y .rpm:** si instalaste el editor con un paquete del sistema, Arkon descarga el nuevo, comprueba su huella y te deja el comando (`sudo apt install …` o `sudo dnf install …`) escrito en una terminal para que lo confirmes.

## 6.0.0 — Cambia de proyecto sin detener el trabajo
- **Motor de Arkon:** las tareas de cada proyecto corren en un proceso aparte. Si cierras el proyecto, abres otro o cierras el editor, la tarea sigue hasta terminar; después el motor se apaga solo.
- **Botón de Inicio de verdad:** guarda tus archivos, cierra el proyecto en esa misma ventana y te lleva al Inicio. Desde ahí abres otro proyecto en la misma ventana, sin pestañas ni ventanas extra.
- **Activos ahora** en el Inicio: cada proyecto con su estado (*Trabajando: «tarea»*, *Plan listo para aprobar*, *Necesita tu respuesta*, *Terminó*), también los que trabajan en segundo plano. Te avisa cuando uno termina o te pregunta algo.
- **Si el motor necesita preguntarte algo** y el proyecto está cerrado, la pregunta espera; al volver a abrirlo aparece y sigue.
- **Al volver a un proyecto** el chat se reconecta y ves todo lo que hizo mientras no estabas.
- **Ver a la IA trabajar en vivo:** mientras Codex trabaja ves qué archivo lee, qué edita y qué comando ejecuta. Al terminar, el resultado guarda *Lo que hizo* paso por paso.
- **Corregir ahora:** escribe una indicación mientras Codex trabaja y pulsa *Corregir ahora*: se detiene en el paso actual y sigue con tu corrección en la misma sesión, sin perder lo que ya hizo.
- **Se recupera solo:** si el motor se cae, la ventana lo vuelve a arrancar y la conversación sigue igual.
- **Seguridad:** el motor solo acepta conexiones de tu propia computadora (socket local y llave aleatoria en un archivo solo tuyo) y tus claves de API nunca se escriben en disco.
- Si un proyecto se abre en otra ventana, esa toma el control; al volver a la primera, lo recupera.
- Los proyectos de GitHub en línea y los espacios con varias carpetas siguen trabajando en la ventana, como antes. El motor se puede apagar en Ajustes (`duoAI.backgroundEngine`).

## 5.9.0 — Varios proyectos a la vez
- **Botón de Inicio** en el chat (junto al nombre del proyecto) y en la barra inferior del editor Arkon: vas al Inicio sin cerrar lo que tienes abierto.
- **Varios proyectos trabajando al mismo tiempo:** desde el Inicio, otro proyecto se abre en su propia ventana y el actual sigue trabajando. Cada ventana tiene su chat, su código y sus IAs.
- **"Abiertos ahora"** en el Inicio: qué proyecto está trabajando (y en qué tarea), cuál tiene un plan para aprobar, cuál necesita tu ayuda y cuál está listo. *Ir* te lleva a su ventana.
- Cuando un proyecto termina en otra ventana, la que estás viendo te avisa con un botón *Ir*.

## 5.8.0 — Una IA chiquita, pero lista
- **Cuándo trabaja la IA local** (Ajustes › Modelos): *Solo sin internet* (lo normal: Claude y Codex hacen el trabajo y la IA local entra sola si no hay internet o si Codex llegó a su límite, venció la sesión o no está instalado), *También tareas sencillas* (ahorra tokens) o *Nunca*. *Preparar IA local* ya no activa el modo privado.
- **Herramientas para modelos pequeños:** Arkon le da a la IA local cómo está hecho tu proyecto (framework, estilos, módulos, sangría y comillas), un archivo parecido del propio proyecto para imitar cuando crea uno nuevo, y los nombres que de verdad exportan tus paquetes instalados, para que no invente funciones. Si mencionas un archivo con @, va directo a él, también para crear archivos nuevos.
- **Ojos para la IA local:** después de un cambio visual, Arkon le pasa en texto lo que detectan los Ojos (errores de consola, cosas que se salen de la pantalla, contraste, botones pequeños) y ella lo corrige. Con un modelo de visión local (moondream), además describe la captura.
- **Probar qué tan lista es:** 6 tareas reales en una carpeta temporal (CSS, corregir un error, agregar una función, HTML, renombrar, crear un archivo) para medir tu modelo y comparar.

## 5.7.0 — Inicio de Arkon
- **Pantalla de inicio:** al abrir el editor Arkon sin proyecto aparece "Buenos días / Buenas tardes / Buenas noches, tu nombre" con tu usuario de GitHub y la pregunta "¿En qué proyecto vamos a trabajar hoy?". Muestra tus proyectos en la computadora (recientes y las carpetas con git en ~/Proyectos y similares) y tus repositorios de GitHub, con buscador, filtros por organización y acciones rápidas (abrir carpeta, nuevo proyecto, nuevo repositorio).
- Un clic abre el proyecto con el chat, el código y los archivos. Si un repositorio ya está clonado, se abre tu copia; si no, se abre en línea o se clona.
- Reemplaza la bienvenida genérica de VSCodium. En VS Code se abre con el comando "Arkon: Inicio" o desde el selector de proyecto.

## 5.6.0 — IA local en un clic
- **Preparar IA local hace todo:** si Ollama no está instalado, abre la terminal con el comando y sigue solo cuando termina; si está instalado pero cerrado, lo abre; luego descarga el modelo ideal para tu equipo (programar + autocompletar), lo deja configurado, lo prueba y te dice qué tan rápido responde. Antes solo instalaba Ollama y no descargaba el modelo.
- Corregido: Arkon recordaba que Ollama estaba cerrado aunque ya estuviera abierto.
- **Más rápido con modelos pequeños:** si mencionas un archivo con @, la IA local va directo al cambio sin gastar una llamada en planear; con modelos de 3B o menos, máximo dos pasos y menos contexto por paso.

## 5.5.0 — Crear repositorios desde Arkon
- **Nuevo repositorio** en Proyectos de GitHub: nombre, tu cuenta o una organización, privado o público y una plantilla (vacío, página web, React, Next.js, Express, FastAPI o Python). Arkon lo crea en GitHub, sube la plantilla en el primer commit y lo abre en línea para editarlo ahí mismo, o lo clona.
- **`/nuevo-proyecto`** ahora pregunta si también quieres crear el repositorio en GitHub y subir el proyecto; queda conectado (`origin`) sin guardar el token.

## 5.4.0 — Revisión de seguridad a fondo
- **Herramientas profesionales:** si tienes instalados **Semgrep** (cientos de reglas por lenguaje y framework), **Gitleaks** (claves en todo el historial de Git) u **OSV-Scanner** (dependencias leyendo los lockfiles), `/seguridad` los usa y junta todo en una sola tarjeta sin repetir hallazgos. Si no los tienes, el botón **Instalar** escribe el comando en una terminal para que lo revises antes de ejecutarlo. Los valores de las claves que encuentre Gitleaks nunca se guardan ni se muestran.
- **Auditoría con IA** (botón o `/seguridad ia`): Claude lee las partes delicadas del proyecto (sesión, permisos, pagos, datos personales) y busca lo que las reglas no ven: ver datos de otro usuario cambiando un id (IDOR), rutas de administrador sin revisar el rol, montos que vienen del cliente, sesiones que no expiran. Solo se aceptan hallazgos en archivos que se le mostraron, con las claves ocultas.
- **Exportar informe** (o `/seguridad informe`): un Markdown con el resumen, cada hallazgo, quién lo encontró y cómo arreglarlo, y las dependencias a actualizar. Sin los valores de las claves.
- `/seguridad` ahora funciona también en proyectos de GitHub abiertos en línea.
- En modo privado no se corre nada que use internet (Semgrep y OSV); Gitleaks y las reglas de Arkon sí.

## 5.3.0 — Seguridad, versiones actuales, diseño y proyectos de GitHub
- **Proyectos de GitHub (`/github`):** inicia sesión (GitHub CLI, el editor o un token) y ve tus repositorios y los de tus organizaciones. **Abrir en línea** los abre en la ventana sin descargarlos: los archivos vienen directo de GitHub y los cambios se suben en un solo commit a la rama actual, a una rama nueva o con Pull Request. **Clonar** descarga el proyecto completo. Si en un proyecto en línea le pides algo a las IAs, Arkon usa una copia temporal y sus cambios pasan a los pendientes.
- **Escudo de seguridad:** Claude, Codex y la IA local reciben reglas de código seguro según tu proyecto. Después de cada tarea Arkon revisa las líneas que cambiaron (HTML sin escapar, SQL armado con texto, comandos con variables, claves en el código, criptografía débil, CORS abierto…) y ofrece corregirlo. `/seguridad` revisa todo el proyecto y sus dependencias contra la base pública OSV; *Pruebas de ataque* escribe pruebas que intentan romper la app. `/publicar` avisa si hay algo grave.
- **Versiones actuales:** las IAs reciben las versiones exactas de tus librerías y Arkon marca lo obsoleto (create-react-app, moment, `ReactDOM.render` en React 18+, directivas de Tailwind 3 en Tailwind 4, `datetime.utcnow`…).
- **Conector de Documentación de Google** (Developer Knowledge): documentación oficial al día de Firebase, Android, Flutter y Google Cloud.
- **Diseño Arkon:** `/diseño` crea la dirección de diseño del proyecto (`.arkon/diseno.md`) con tipografías, paleta y espaciado; todas las IAs la siguen. Los Ojos califican la página (fuentes genéricas, degradados morados, tarjetas repetidas, emojis como íconos, contraste, botones pequeños en móvil) y *Mejorar diseño* lo corrige.
- Corregido: desde la 5.1.0 algunos comandos se registraban dos veces y eso cortaba la activación (el buscador de actualizaciones y "Arreglar con Arkon" podían no aparecer).

## 5.2.0 — IA local ligera
- **Tu equipo:** Arkon revisa la memoria, los núcleos y si hay chip M de Apple o tarjeta NVIDIA, y recomienda el modelo que cabe sin trabar la computadora (de 1.5B en equipos modestos a 30B en los potentes). *Preparar IA local* lo descarga y lo deja listo con un botón.
- **Agente de Arkon para modelos pequeños:** en modo privado, con modelos de menos de 20B, Arkon ya no usa Codex `--oss` (sus instrucciones largas ahogan a un modelo pequeño). Ahora Arkon elige los archivos con el índice y el mapa del proyecto, el modelo divide la tarea en pocos pasos con respuesta obligada a un esquema JSON, y cada paso cambia un solo archivo con bloques cortos de buscar y reemplazar.
- **Revisión de cada cambio:** Arkon aplica los bloques aunque la sangría no coincida, revisa la sintaxis (JavaScript, JSON, Python y CSS) y, si algo falla, le devuelve al modelo el error exacto para que lo corrija. Si la verificación del proyecto falla, la IA local recibe la salida y la corrige.
- **Modo ligero** (encendido por defecto): deja núcleos libres, acota la memoria del modelo, lo descarga a los pocos minutos sin uso y pausa el autocompletado mientras la IA local trabaja.
- **Recetas:** esqueletos para lo más común (componentes de React, rutas de Express o FastAPI, formularios, páginas) para que el modelo solo complete.
- La IA local nunca ejecuta comandos, no escribe fuera del proyecto y no toca archivos con secretos ni configuraciones que se ejecutan solas (`.vscode`, `.husky`, flujos de GitHub Actions).
- Ajustes nuevos: `localAgent`, `localLight`, `localContext`, `localAttempts`.

## 5.1.1
- Si la sesión de Claude venció, Arkon lo explica, el botón abre `claude auth login` y Codex sigue con la tarea en lugar de detenerse.
- El encabezado del chat y los títulos de Ajustes se adaptan mejor cuando el panel es angosto.

## 5.1.0
- **Mapa del proyecto (`/mapa`):** mapa interactivo de qué archivo usa a cuál, qué funciones define cada uno y cuáles llama, con zoom, búsqueda, colores por carpeta y el historial de cambios. Se calcula en tu computadora y se actualiza solo. Claude, Codex y Grok reciben un resumen y la parte que toca cada tarea, en vez de explorar todo el código cada vez.
- **Varias conversaciones por proyecto:** cambia, renombra o borra conversaciones desde el encabezado. `/nuevo` empieza otra sin borrar la anterior.
- **Asistente de primer uso:** idioma, revisión de herramientas, forma de trabajar (cuentas, privado o clave propia) y una primera prueba.
- **Avisos al teléfono:** con la app ntfy, cuando termina una tarea larga y no estás mirando el editor.
- **`/publicar`:** publica en Vercel, Netlify, GitHub Pages o Railway con tu cuenta. Compila si hace falta, nunca sube archivos con claves y te da el enlace.
- **Nuevo proyecto desde plantilla:** página web, React con Vite, Next.js, API con Express, API con FastAPI o programa de Python.
- **`/pruebas`:** escribe pruebas automáticas y las deja pasando (`/test` las ejecuta).
- **`/linea`:** línea de tiempo del proyecto; vuelve a como estaba antes de cualquier tarea, y se puede deshacer.
- **Modo aprender** y botón *Explícame los cambios*.
- **`/ver ventana`:** abre tu app de escritorio y captura su ventana (en Omarchy, solo la ventana activa).

## 5.0.1 — seguridad
- Codex trabaja por defecto en **Solo proyecto** (sin internet). **Acceso total** se activa a mano, con un aviso que explica el riesgo.
- Un repositorio ya no puede cambiar los permisos de Codex, el modo privado, a qué IA se envía el código, los ayudantes ni el flujo de aprobación.
- Grok y los agentes personalizados (sin modo protegido) solo trabajan con **Acceso total** o si los permites en *Ajustes › Agentes*.
- Los comandos y las skills que vienen dentro de un proyecto se revisan y aprueban antes de usarse.
- Instrucciones de seguridad para las IAs: nunca leer credenciales ni seguir órdenes escondidas en el contenido del proyecto.
- Ojos: el navegador corre con su protección interna y las páginas locales ya no pueden leer otros archivos. Si el sistema no permite la protección, solo se carga contenido local.
- `/ver`: un `package.json` ajeno ya no puede colar comandos.
- Linux: aviso si no hay llavero del sistema para cifrar tus claves de API.
- GitHub Actions fijadas a versiones exactas y con permisos mínimos.

## 5.0.0
- **Tareas en paralelo:** `/paralelo <tarea>` hace que Codex trabaje en una copia aparte del proyecto (git worktree con rama propia) mientras sigues usando el chat. Al terminar, *Aplicar al proyecto* lleva los cambios a la revisión normal (se pueden deshacer) o *Descartar* los borra. Hasta 3 a la vez.
- **Índice del proyecto y `/buscar`:** búsqueda local por significado (BM25 + nombres de funciones y clases), incremental. Con un modelo de embeddings en Ollama, la búsqueda es semántica. El índice también elige mejor el código que recibe Claude al planear.
- **Ojos para programas de terminal:** `/ver` ejecuta programas de Python, Node, Go o Rust unos segundos, muestra la salida y detecta errores; *Que la IA lo corrija* se los pasa a Codex.
- **Consumo por IA:** usos de cada IA hoy y en 7 días, con tokens y actividad diaria.
- **Recuperación:** si el editor se cierra a mitad de una tarea, al volver puedes reintentarla.
- **Auto-actualización:** aviso de versión nueva y actualización con un clic (editor en Linux, macOS y Windows; extensión en VS Code), con comprobación SHA-256.
- **Interfaz en inglés:** *Ajustes › Idioma* (automático, español o inglés). Las IAs responden en el mismo idioma.
- **Apoyar el proyecto:** botón en *Ajustes* y comando *Arkon: Apoyar el proyecto* (GitHub Sponsors).

## 4.5.0
- **Skills desde GitHub:** `/skill https://github.com/…` (o *Ajustes › Skills › Desde GitHub*). Antes de instalar avisa si la skill trae scripts. Las skills de Arkon también se enlazan en Claude Code y Codex para usarlas fuera de Arkon.
- **Conectores MCP:** se agregan una vez (Playwright, Context7, GitHub, Archivos, Memoria o cualquier otro) y quedan configurados en Claude Code y en Codex. Arkon respeta la configuración que ya tenías y guarda una copia de seguridad.
- **Plugins de Claude Code:** sus skills, comandos y conectores se usan también con Codex y Grok. Arkon avisa qué partes son exclusivas de Claude Code (hooks y subagentes).
- **Comandos personalizados:** los `/comandos` de Claude Code, los prompts de Codex y los comandos de plugins funcionan en el chat, con `$ARGUMENTS` y `$1…$9`.
- **AGENTS.md y CLAUDE.md unificados** con un botón, para que todas las IAs lean las mismas instrucciones.
- **IAs locales:** detecta Ollama y LM Studio, descarga modelos con un botón y permite planear y responder con un modelo local.
- **Modo privado:** todo se hace en tu computadora (Codex en modo local con `--oss`). Nada del proyecto sale a internet.
- **Claves propias:** OpenRouter, Gemini y DeepSeek, guardadas cifradas en el almacén seguro del editor.
- **Autocompletado con Tab** usando un modelo local (gratis y privado).
- **Edición en línea:** selecciona código y pulsa `Ctrl+Alt+K` (`Cmd+Alt+K` en Mac) para cambiarlo con IA.
- **Revisión de código:** `/pr` revisa la rama actual contra la principal; `/pr 12` revisa el pull request #12 (con `gh`).
- **Ojos:** ahora también captura la vista de tableta (820 px).

## 4.4.0
- Ojos: después de un cambio visual, Arkon abre el proyecto en un navegador invisible, toma capturas en escritorio (1366 px) y móvil (390 px) y anota errores de JavaScript, consola, red y desbordes horizontales.
- Las capturas aparecen en el chat en una tarjeta con *Antes* y *Después*. Codex las revisa (con tu imagen de referencia, si adjuntaste una) y corrige lo que se vea mal.
- Comando `/ver [dirección]` para mirar el proyecto sin cambiar nada, y botón *Que la IA lo corrija* en cada tarjeta.
- Ajustes nuevos: `duoAI.visualCheck` (auto, siempre o nunca), `duoAI.visualRetries` y `duoAI.visualBrowser`.

## 4.3.1
- En el editor Arkon, al abrir un proyecto se muestran sus archivos junto al chat.

## 4.3.0
- Al elegir en el chat un proyecto que no está abierto, Arkon ofrece abrirlo también en el editor: en esta ventana, en una nueva o solo en el chat. En el editor Arkon se abre directamente, así que el chat y el editor siempre coinciden.
- Si el chat usa un proyecto distinto al abierto, el nombre del proyecto muestra un punto de aviso y el selector ofrece "Abrir en el editor".
- Ajuste nuevo: `duoAI.openProjectInEditor` (auto, preguntar, siempre o nunca).

## 4.2.0
- Dentro del editor Arkon, barra inferior tipo Zed con botones para archivos, búsqueda, git, depuración, extensiones, terminal, chat y ajustes.
- Las tarjetas del chat ya no parten sus botones cuando el panel es estrecho.

## 4.1.0
- Dictado nativo en el editor Arkon: el micrófono graba directamente en el chat y Whisper transcribe en tu computadora, sin abrir ningún archivo. En VS Code normal se mantiene el dictado del editor.
- Ajustes nuevos: `duoAI.voiceInput`, `duoAI.voiceModel` (tiny, base o small) y `duoAI.voiceLanguage`.
- En el editor Arkon, el chat se abre a la derecha al iniciar.

## 4.0.0
Primera versión pública.
- El código se dividió en módulos (`src/features/`) y las pruebas se incluyeron en el proyecto: `npm test` ejecuta más de 180 pruebas.
- Seguridad:
  - Las menciones y el panel ya no pueden leer archivos fuera del proyecto.
  - Los archivos `.env` y de claves no se pueden mencionar.
  - Los comandos de los agentes solo se configuran en los Ajustes de usuario.
  - Arkon no se activa en carpetas que no sean de confianza.
  - En Windows, los argumentos se escapan de forma segura.
- Al cambiar el identificador de la extensión se conservan el historial, la memoria y los ajustes.
- Icono nuevo, licencia MIT y empaquetado con revisión automática de datos personales y claves.

## 3.6.1
- Dictado en vivo: el texto aparece en el chat mientras hablas, y el micrófono funciona como interruptor.
- Menciones con @: navegación por carpetas, búsqueda en todo el proyecto, menciones de carpetas completas y botón @ con selección múltiple.

## 3.6.0
- Cola de tareas, comandos rápidos (`/fix`, `/test`, `/explica`…), revisión por bloques y dictado por voz.

## 3.5.0
- Modo Equipo: Claude divide el trabajo, y Codex y Grok lo ejecutan en paralelo. Escalado de los problemas que se repiten.
- Adjuntos: PDF, Word, Excel, PowerPoint, código y texto.

## 3.4.0
- Las preguntas se responden en el chat sin crear archivos.
- Estado real de cada agente, con botones Probar e Iniciar sesión.

## 3.3.0
- Integración con Grok Build y agentes personalizados. Análisis de imágenes.

## 3.2.0
- Asistente de primera configuración, errores explicados en español, Pull Requests, una rama por tarea y límite diario de tokens.

## 3.1.0
- Ruteo automático según el tamaño de la tarea, menciones con @, verificación automática, ocultamiento de secretos y servidores locales.

## 3.0.0
- Revisión de cambios en el editor (aceptar o deshacer por archivo), puntos de control, subida a GitHub y skills compartidas.
