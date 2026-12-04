'use strict';
// Captura de apps de escritorio con ventana (tkinter, PyQt, Electron, juegos…): se abre el programa,
// se espera a que aparezca y se captura la ventana activa (o la pantalla si el sistema no permite elegir).
const fs = require('fs');
const path = require('path');
const {runProcess, buildEnv} = require('./util');

async function has(cmd) {
  const r = await runProcess(process.platform === 'win32' ? 'where' : 'sh', process.platform === 'win32' ? [cmd] : ['-c', 'command -v ' + cmd], {timeout: 5000});
  return r.code === 0;
}

/** Captura y devuelve {file, scope: 'ventana'|'pantalla'} o lanza un error con instrucciones. */
async function captureWindow(file) {
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const p = process.platform;
  if (p === 'darwin') {
    // Requiere permiso de "Grabación de pantalla" para el editor (Ajustes del sistema › Privacidad).
    const r = await runProcess('screencapture', ['-x', '-o', file], {timeout: 15000});
    if (r.code !== 0 || !fs.existsSync(file)) throw new Error('macOS no permitió la captura. Da permiso de «Grabación de pantalla» al editor en Ajustes del sistema › Privacidad y seguridad.');
    return {file, scope: 'pantalla'};
  }
  if (p === 'win32') {
    const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $bmp.Save('${file.replace(/'/g, "''")}',[System.Drawing.Imaging.ImageFormat]::Png)`;
    const r = await runProcess('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {timeout: 20000});
    if (r.code !== 0 || !fs.existsSync(file)) throw new Error('Windows no permitió la captura: ' + (r.stderr || '').slice(0, 200));
    return {file, scope: 'pantalla'};
  }
  // Linux: Hyprland (Omarchy) captura solo la ventana activa; otros Wayland y X11, la pantalla.
  const env = buildEnv();
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE && await has('hyprctl') && await has('grim')) {
    const w = await runProcess('hyprctl', ['activewindow', '-j'], {timeout: 5000, env});
    try {
      const j = JSON.parse(w.stdout);
      if (j && j.at && j.size) {
        const r = await runProcess('grim', ['-g', j.at[0] + ',' + j.at[1] + ' ' + j.size[0] + 'x' + j.size[1], file], {timeout: 15000, env});
        if (r.code === 0 && fs.existsSync(file)) return {file, scope: 'ventana', title: String(j.title || '').slice(0, 80)};
      }
    } catch {}
  }
  if (process.env.WAYLAND_DISPLAY && await has('grim')) {
    const r = await runProcess('grim', [file], {timeout: 15000, env});
    if (r.code === 0 && fs.existsSync(file)) return {file, scope: 'pantalla'};
  }
  if (process.env.DISPLAY) {
    if (await has('import')) { const r = await runProcess('import', ['-window', 'root', file], {timeout: 15000, env}); if (r.code === 0 && fs.existsSync(file)) return {file, scope: 'pantalla'}; }
    if (await has('scrot')) { const r = await runProcess('scrot', ['-o', file], {timeout: 15000, env}); if (r.code === 0 && fs.existsSync(file)) return {file, scope: 'pantalla'}; }
  }
  if (await has('gnome-screenshot')) { const r = await runProcess('gnome-screenshot', ['-w', '-f', file], {timeout: 15000, env}); if (r.code === 0 && fs.existsSync(file)) return {file, scope: 'ventana'}; }
  throw new Error('No encontré una herramienta de captura. En Wayland instala grim (Arch/Omarchy: sudo pacman -S grim); en X11, scrot o ImageMagick.');
}

module.exports = {captureWindow};
