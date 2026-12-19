# Cómo colaborar con Arkon

Gracias por querer ayudar. Arkon está escrito en JavaScript (Node), sin dependencias de npm en tiempo de ejecución.

## Preparar

```bash
git clone https://github.com/A-L-Z/arkon
cd arkon
npm test          # todas las pruebas (Linux, macOS o WSL)
npm test -- v60   # solo las que contengan "v60"
npm run package   # crea dist/*.vsix (y revisa que no lleve datos personales)
```

Las pruebas no usan cuentas reales: cada carpeta de `test/suites/` es un escenario con CLIs falsos (`claude`, `codex`, `grok`, `ollama`, un agente ACP) y un `vscode` simulado.

## Dónde está cada cosa

- `extension.js` — arranque: registra el panel, los comandos y, con un proyecto abierto, conecta la ventana con el motor.
- `src/arkon.js` — núcleo del chat (estado, mensajes, cola). Las capacidades viven en `src/features/*.js` y se suman a la clase.
- `src/motor/` — el motor en segundo plano: `worker.js` (el proceso), `shim.js` (el "vscode" sin ventana), `client.js` (lado de la ventana) y `protocol.js`.
- `lib/` — lógica sin editor (se prueba con `node --test`).
- `media/` — los paneles (HTML/CSS/JS sin librerías).

## Reglas

- **Interfaz:** sobria y monocromática, sin emojis ni degradados. Textos en español claro; las traducciones al inglés van en `i18n/en.json`.
- **Seguridad primero:** nada fuera del proyecto, nunca archivos de claves, secretos ocultos antes de enviar texto a una IA, y lo que venga de un repositorio ajeno (skills, automatizaciones, comandos) no se usa hasta que la persona lo active.
- **Sin telemetría.** Arkon no envía datos por su cuenta.
- Cada cambio con su prueba. Si cambias el comportamiento, actualiza `CHANGELOG.md`.
- Commits pequeños y con un mensaje que diga qué cambia.
