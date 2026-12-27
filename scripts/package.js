#!/usr/bin/env node
'use strict';
// Crea dist/<nombre>-<versión>.vsix sin depender de internet.
// Antes de empaquetar revisa que ningún archivo incluya datos personales o claves.
// Para publicar en el Marketplace u Open VSX usa vsce/ovsx (ver PUBLICAR.md); este script es para
// instalar y probar localmente con: code --install-extension dist/<archivo>.vsix
const fs = require('fs');
const os = require('os');
const path = require('path');
const {execFileSync} = require('child_process');
const {redact} = require('../lib/secrets');

const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const INCLUDE = ['package.json', 'package.nls.json', 'package.nls.es.json', 'i18n', 'README.md', 'README.en.md', 'CHANGELOG.md', 'LICENSE', 'SECURITY.md', 'extension.js', 'src', 'lib', 'media', 'images/icon.png'];

// Datos que nunca deben salir en el paquete. Puedes añadir los tuyos en la variable ARKON_PRIVATE
// separados por comas (por ejemplo tu nombre o correo) para que el empaquetado falle si aparecen.
const PRIVATE = (process.env.ARKON_PRIVATE || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

function walk(rel, out) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return out;
  if (fs.statSync(full).isDirectory()) for (const n of fs.readdirSync(full).sort()) walk(path.join(rel, n), out);
  else out.push(rel.replace(/\\/g, '/'));
  return out;
}

const files = INCLUDE.flatMap(r => walk(r, []));
for (const req of ['README.md', 'CHANGELOG.md', 'LICENSE', 'images/icon.png']) if (!files.includes(req)) { console.error('Falta ' + req); process.exit(1); }
const problems = [];
for (const f of files) {
  if (/\.(png|jpg|gif|webp)$/i.test(f)) continue;
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const low = text.toLowerCase();
  for (const p of PRIVATE) if (low.includes(p)) problems.push(`${f}: contiene "${p}"`);
  // El filtro de secretos tiene ejemplos y patrones legítimos en su propio código: se omite.
  if (f !== 'lib/secrets.js' && redact(text).count) problems.push(`${f}: parece contener una clave o contraseña`);
}
if (problems.length) { console.error('No se empaquetó. Revisa:\n- ' + problems.join('\n- ')); process.exit(1); }

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const vsMin = (pkg.engines.vscode || '^1.90.0').replace(/^[\^~>=]+/, '');
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="es-ES" Id="${esc(pkg.name)}" Version="${esc(pkg.version)}" Publisher="${esc(pkg.publisher)}"/>
    <DisplayName>${esc(pkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${esc(pkg.description)}</Description>
    <Tags>${esc((pkg.keywords || []).join(','))}</Tags>
    <Categories>${esc((pkg.categories || []).join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${esc(pkg.engines.vscode)}"/>
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="${esc((pkg.extensionKind || ['workspace']).join(','))}"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value="${esc(pkg.galleryBanner ? pkg.galleryBanner.color : '#141414')}"/>
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value="${esc(pkg.galleryBanner ? pkg.galleryBanner.theme : 'dark')}"/>
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/images/icon.png</Icon>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" Version="[${esc(vsMin)},)"/></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/images/icon.png" Addressable="true"/>
  </Assets>
</PackageManifest>
`;
const types = `<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".mjs" ContentType="application/javascript"/><Default Extension=".svg" ContentType="image/svg+xml"/><Default Extension=".png" ContentType="image/png"/><Default Extension=".css" ContentType="text/css"/><Default Extension=".md" ContentType="text/markdown"/><Default Extension=".txt" ContentType="text/plain"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>`;

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'arkon-pack-'));
try {
  fs.writeFileSync(path.join(stage, 'extension.vsixmanifest'), manifest);
  fs.writeFileSync(path.join(stage, '[Content_Types].xml'), types);
  for (const f of files) {
    const dest = path.join(stage, 'extension', f === 'LICENSE' ? 'LICENSE.txt' : f);
    fs.mkdirSync(path.dirname(dest), {recursive: true});
    fs.copyFileSync(path.join(ROOT, f), dest);
  }
  const outDir = path.join(ROOT, 'dist');
  fs.mkdirSync(outDir, {recursive: true});
  const out = path.join(outDir, `${pkg.name}-${pkg.version}.vsix`);
  fs.rmSync(out, {force: true});
  execFileSync('zip', ['-X', '-D', '-q', '-r', out, '[Content_Types].xml', 'extension.vsixmanifest', 'extension'], {cwd: stage});
  console.log(`Listo: ${path.relative(ROOT, out)} (${files.length} archivos, ${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
} finally { fs.rmSync(stage, {recursive: true, force: true}); }
