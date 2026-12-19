'use strict';
const {vscode, cfg, t} = require('../shared');
const acpLib = require('../../lib/acp');

// Agregar agentes con el protocolo estándar ACP (Gemini CLI, Claude Code o Codex con adaptador, Goose, OpenCode…).
class AcpUiFeature {
  async acpAdd() {
    const items = acpLib.PRESETS.map(p => ({label: p.name, description: [p.command, ...p.args].join(' '), detail: p.url, p}));
    items.push({label: t('Otro agente ACP…'), description: t('Escribe su comando'), other: true});
    const pick = await vscode.window.showQuickPick(items, {placeHolder: t('Agente que habla ACP (lo instalas tú; Arkon solo lo usa)')});
    if (!pick) return;
    let name, command, args;
    if (pick.other) {
      name = await vscode.window.showInputBox({prompt: t('Nombre del agente'), placeHolder: 'Mi agente'});
      if (!name) return;
      const line = await vscode.window.showInputBox({prompt: t('Comando que inicia el agente en modo ACP'), placeHolder: 'mi-agente --acp'});
      if (!line) return;
      const parts = (String(line).match(/"[^"]*"|'[^']*'|\S+/g) || []).map(x => x.replace(/^["']|["']$/g, ''));
      command = parts.shift(); args = parts;
    } else { name = pick.p.name; command = pick.p.command; args = pick.p.args; }
    name = String(name).replace(/[^\w .()-]/g, '').trim().slice(0, 40);
    if (!name || !command) return;
    const list = (cfg().get('customAgents', []) || []).filter(a => a && a.name !== name);
    list.push({name, command, args, protocol: 'acp'});
    await cfg().update('customAgents', list, vscode.ConfigurationTarget.Global);
    this.notice('Agregué ' + name + ' (ACP). Elígelo en Ajustes › Agentes como ayudante y pruébalo. Trabaja con los archivos del proyecto a través de Arkon (nunca fuera de él ni con archivos de claves)' +
      (this.helpersAllowed ? '.' : '; para que también ejecute comandos, permite los ayudantes sin modo protegido.'));
    try { await this.detectAgents(); } catch {}
    this.push();
  }
}

module.exports = AcpUiFeature;
