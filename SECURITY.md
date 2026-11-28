# Seguridad

## Qué hace Arkon con tus datos

- **Credenciales.** Arkon no tiene cuentas ni claves propias. Ejecuta los CLIs que tú instalaste (`claude`, `codex`, `grok`, `git`, `gh`), y cada uno usa la sesión que iniciaste. Arkon no lee, copia ni guarda esas sesiones.
- **Red.** La extensión no envía telemetría. Lo único que sale de tu computadora es lo que envían esos CLIs a sus propios servicios. La única descarga propia de Arkon es el modelo de voz Whisper: se descarga una sola vez desde el repositorio oficial de whisper.cpp en Hugging Face, solo después de que lo apruebes, y se valida antes de usarlo.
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

## Repositorios que no son tuyos

- Arkon no se activa en carpetas que VS Code tiene en modo restringido.
- Los comandos que Arkon ejecuta solo se toman de tus Ajustes de usuario, nunca del `.vscode/settings.json` de un repositorio. Así, un repositorio clonado no puede hacer que Arkon ejecute otro programa. Son estos ajustes:
  - `duoAI.claudeCommand`
  - `duoAI.codexCommand`
  - `duoAI.grokCommand`
  - `duoAI.customAgents`
  - `duoAI.verifyCommand`
- Ten en cuenta que, con permisos de **Acceso total**, Codex puede ejecutar cualquier comando. Usa **Solo proyecto** con código en el que no confíes.

## Reportar un problema

Si encuentras una vulnerabilidad, no la publiques en un issue. Escribe por mensaje privado al mantenedor, desde la sección *Security* del repositorio en GitHub ("Report a vulnerability").
