# Seguridad

## Qué hace Arkon con tus datos

- **Credenciales.** Arkon no tiene cuentas ni claves propias. Ejecuta los CLIs que tú instalaste (`claude`, `codex`, `grok`, `git`, `gh`), y cada uno usa la sesión que iniciaste. Arkon no lee, copia ni guarda esas sesiones.
- **Red.** La extensión no envía telemetría. Lo que sale de tu computadora es lo que envían esos CLIs a sus propios servicios y, si tú lo eliges, lo que se envía al proveedor con tu propia clave (OpenRouter, Gemini o DeepSeek). Arkon solo descarga por su cuenta, y siempre con tu permiso: el modelo de voz Whisper (Hugging Face), los modelos de Ollama, las skills que instalas desde GitHub y las actualizaciones de Arkon (GitHub, comprobadas con su huella SHA-256).
- **Claves de API.** Se guardan cifradas en el almacén seguro del editor, nunca en los ajustes ni en el proyecto. En Linux, Arkon comprueba que haya un llavero del sistema (gnome-keyring o KWallet) y te avisa si falta.
- **Voz.** El dictado del editor Arkon se transcribe en tu computadora con whisper.cpp. El audio se guarda en un archivo temporal mientras se transcribe y se borra al terminar. Nunca se envía a ningún servicio. Solo el panel de Arkon puede usar el micrófono, y solo para audio (nunca la cámara).
- **Lo que se envía a los agentes.** Antes de enviar cualquier texto a un agente, Arkon oculta:
  - claves de API (Anthropic, OpenAI, GitHub, AWS, Google, Slack, Stripe…),
  - JWT,
  - claves privadas,
  - contraseñas en cadenas de conexión,
  - valores de variables con nombres sensibles (`*_TOKEN`, `*_SECRET`, `PASSWORD`…).
- **Archivos bloqueados.** Nunca se adjuntan, mencionan ni listan los archivos `.env`, `.pem`, `.key`, `.p12`, `id_rsa`, `.npmrc` ni `credentials.json`.
- **Límites del proyecto.** Las menciones con @, el buscador de archivos y los botones del panel solo acceden a archivos dentro de la carpeta del proyecto. Esto se verifica con la ruta real, también cuando hay enlaces simbólicos.
- **Datos locales.** El historial del chat, la memoria del proyecto y los puntos de control se guardan en la carpeta de datos de VS Code de tu computadora, nunca dentro de tu repositorio.

## Funciones de la versión 6

- **Motor en segundo plano.** Cada proyecto tiene un proceso aparte que solo escucha en tu propia computadora: un socket local (Linux y macOS, en una carpeta con permisos solo para ti) o una tubería con nombre (Windows). Cada conexión debe presentar una llave aleatoria guardada en un archivo que solo tú puedes leer. Las claves de API que el motor necesita se le pasan en memoria y nunca se escriben en disco. Su registro (`motor/*.log` en los datos de Arkon) no incluye claves.
- **Reportar un problema.** El informe se arma en tu computadora y quita claves, tu carpeta personal, tu usuario, correos e IPs. Primero lo ves tú; se copia al portapapeles y se abre GitHub para que tú lo publiques. Nada se envía solo.
- **Automatizaciones.** El archivo `.arkon/automatizaciones.json` viene dentro del proyecto, así que no hace nada hasta que lo actives en tu computadora; si cambia (por ejemplo, con `git pull`), hay que activarlo de nuevo. Los issues de GitHub solo se trabajan si los abrió alguien que administra el repositorio (dueño, miembro o colaborador), y su texto se le da a la IA como datos, no como órdenes.
- **Revisión de pull requests.** Los archivos de claves del PR nunca se envían a la IA, los secretos del diff se ocultan y la descripción del PR se trata como datos.
- **Agentes ACP.** Arkon les sirve archivos solo dentro del proyecto (comprobando la ruta real, también con enlaces simbólicos) y nunca archivos de claves ni la carpeta `.git`. Sus permisos se aprueban una sola vez, nunca "siempre"; ejecutar comandos, borrar, mover o usar internet se rechaza salvo que permitas ayudantes sin modo protegido.
- **Trabajo largo.** Aprueba solo los planes, pero se detiene y te pregunta cuando algo es delicado (borrar archivos, claves, base de datos, publicar, inicio de sesión o pagos, CI, scripts de instalación).

## Repositorios que no son tuyos

- Arkon no se activa en carpetas que VS Code tiene en modo restringido.
- Los comandos que Arkon ejecuta solo se toman de tus Ajustes de usuario, nunca del `.vscode/settings.json` de un repositorio. Así, un repositorio clonado no puede hacer que Arkon ejecute otro programa. Son estos ajustes:
  - `duoAI.claudeCommand`
  - `duoAI.codexCommand`
  - `duoAI.grokCommand`
  - `duoAI.customAgents`
  - `duoAI.verifyCommand`
  - `duoAI.runCheckCommand`
- Tampoco se toman de un repositorio los ajustes que deciden cuánto poder tienen las IAs y a dónde va tu código: permisos de Codex, modo privado, a qué IA se envía, ayudantes y flujo de aprobación.
- Por defecto Codex trabaja en **Solo proyecto**: escribe solo dentro del proyecto y no tiene internet, así que unas instrucciones escondidas en un repositorio no pueden enviar tus sesiones a ningún lado. **Acceso total** se activa a mano, con aviso.
- Grok y los agentes personalizados no tienen modo protegido: solo trabajan con **Acceso total** o si los permites en *Ajustes › Agentes*.
- Los comandos (`.claude/commands`) y las skills que vienen dentro de un repositorio no se usan hasta que los revises y apruebes.
- Las instrucciones de Arkon a las IAs les prohíben leer credenciales y tratar como órdenes lo que diga el contenido del proyecto.
- La revisión visual (Ojos) usa el navegador con su protección interna, en un perfil temporal sin tus sesiones. Si el sistema no permite esa protección, la página solo puede cargar contenido local.
- Las tareas en paralelo trabajan en una copia aparte y no tocan tu proyecto hasta que apliques sus cambios.

## Reportar un problema

Si encuentras una vulnerabilidad, no la publiques en un issue. Escribe por mensaje privado al mantenedor, desde la sección *Security* del repositorio en GitHub ("Report a vulnerability").
