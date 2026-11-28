# Cómo publicar Arkon

Esta guía es para el mantenedor. Las personas que instalen Arkon no necesitan nada de esto.

## Privacidad antes de empezar

- **Marketplace:** el *ID* y el *Nombre* del publicador se muestran públicamente. Usa tu alias. El correo de tu cuenta de Microsoft no se muestra.
- **Open VSX:** se muestra tu usuario de GitHub.
- Nunca guardes tokens en el repositorio ni en archivos del proyecto. Pégalos solo cuando la terminal los pida, o guárdalos como *secrets* de GitHub.
- Antes de empaquetar, ejecuta la revisión de datos personales. En `ARKON_PRIVATE` pon, separados por comas, los textos que nunca deben aparecer en el paquete (tu nombre, tu correo…). Si alguno aparece, el empaquetado se detiene.

  ```bash
  ARKON_PRIVATE="tu nombre,tu-correo@ejemplo.com" npm run package
  ```

## 1. Prepara la identidad (una sola vez)

1. Elige tu **alias**: minúsculas, números y guiones, sin espacios. Será el `publisher` y no se puede cambiar después.
2. En `package.json`:
   - `"publisher": "<tu-alias>"`
   - `"name": "arkon"`
   - Si el repositorio es público, agrega:
     ```json
     "repository": {"type": "git", "url": "https://github.com/<usuario>/arkon"}
     ```
3. En `LICENSE`, cambia `Arkon contributors` por tu alias si quieres.

Al cambiar `publisher` o `name`, VS Code ve una extensión nueva. Arkon copia automáticamente el historial, la memoria y los ajustes de la versión anterior.

## 2. Comprueba y empaqueta

```bash
npm test                          # todas las pruebas deben pasar
npx @vscode/vsce package          # crea arkon-<versión>.vsix con la herramienta oficial
```

Para probar en tu VS Code antes de publicar:

```bash
code --install-extension arkon-<versión>.vsix
```

## 3. Visual Studio Marketplace (VS Code)

1. Entra a https://marketplace.visualstudio.com/manage con tu cuenta de Microsoft.
2. Pulsa **Create publisher** y escribe tu alias como *ID* y como *Name*.
3. **Recomendado (sin tokens):** pulsa **New extension › Visual Studio Code** y sube el `.vsix`. Para nuevas versiones, usa **Update** en la misma página.

Microsoft retira los tokens globales de Azure DevOps (PAT) el 1 de diciembre de 2026. Por eso la subida manual o el publicado de confianza (paso 5) son las opciones seguras.

## 4. Open VSX (VSCodium, Cursor, Windsurf, Antigravity, Kiro…)

1. Entra a https://open-vsx.org con tu cuenta de GitHub.
2. Crea una cuenta en https://accounts.eclipse.org/user/register. En *GitHub Username* pon exactamente el mismo usuario.
3. En tu perfil de Open VSX:
   - pulsa **Log in with Eclipse**,
   - luego **Show Publisher Agreement**,
   - y por último **Agree**.
4. En **Settings › Access Tokens**, crea un token y cópialo. Solo se muestra una vez.
5. En la terminal, sin guardar el token en ningún archivo:

   ```bash
   export OVSX_PAT=<token>
   npx ovsx create-namespace <tu-alias>
   npx ovsx publish arkon-<versión>.vsix
   unset OVSX_PAT
   ```

6. Para que solo tú puedas publicar con tu alias, reclama el *namespace*: abre un issue en https://github.com/EclipseFdn/open-vsx.org con la plantilla "Claim namespace ownership".

## 5. Publicación automática (opcional, más adelante)

Con el repositorio en GitHub:

- `.github/workflows/publish.yml` publica en el Marketplace usando **Trusted Publishing**, sin guardar ningún token.
- La misma acción publica en Open VSX con el secret `OVSX_PAT`.

Para activarlo:

1. En https://marketplace.visualstudio.com/manage, abre tu publicador, entra en **Trusted Publishing › Create** y llena estos campos:
   - Repository owner: tu usuario de GitHub
   - Repository: `arkon`
   - Workflow: `publish.yml`
2. En GitHub, ve a **Settings › Secrets and variables › Actions** y agrega `OVSX_PAT`.
3. Sube la versión en `package.json` y en `CHANGELOG.md`, y crea una etiqueta:

   ```bash
   git tag v4.0.1 && git push origin v4.0.1
   ```

## Lista antes de cada versión

- [ ] `npm test` sin fallos.
- [ ] Versión nueva en `package.json` y entrada en `CHANGELOG.md`.
- [ ] `ARKON_PRIVATE="…" npm run package` termina sin avisos.
- [ ] Probado en VS Code con el `.vsix`: abrir el panel, mandar una tarea, aceptar y deshacer cambios.
