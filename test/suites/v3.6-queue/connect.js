// Compatibilidad con Claude Code y Codex: conectores MCP, plugins, comandos, skills compartidas y AGENTS.md.
const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const HOME=process.env.HOME, PROJ=process.env.PROJ, R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const W=(f,t)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,t)};
// Plugin de Claude Code falso: skill, comando, conector, hooks y subagente
const PL=path.join(HOME,'.claude/plugins/cache/mercado/diseno/1.0.0');
W(path.join(PL,'.claude-plugin/plugin.json'),JSON.stringify({name:'diseno',version:'1.0.0',description:'Plugin de diseño'}));
W(path.join(PL,'skills/paleta/SKILL.md'),'---\nname: paleta\ndescription: Elige paletas de color accesibles\n---\nUsa contraste AA.');
W(path.join(PL,'commands/auditar.md'),'---\ndescription: Audita la accesibilidad\n---\nAudita la accesibilidad de $ARGUMENTS y corrige lo que falle.');
W(path.join(PL,'.mcp.json'),JSON.stringify({mcpServers:{refs:{type:'http',url:'https://ejemplo.dev/mcp'}}}));
W(path.join(PL,'hooks/hooks.json'),'{}');W(path.join(PL,'agents/revisor.md'),'x');
// Comando propio de Claude Code y prompt de Codex
W(path.join(HOME,'.claude/commands/revisar.md'),'Revisa el archivo $1 buscando errores de $2.');
W(path.join(HOME,'.codex/prompts/podar.md'),'---\ndescription: Limpia código muerto\n---\nElimina el código muerto del proyecto.');
W(path.join(HOME,'.claude/commands/fix.md'),'esto no debe reemplazar /fix');
// Codex ya tiene un conector propio y otra configuración
W(path.join(HOME,'.codex/config.toml'),'model = "gpt-5"\n\n[mcp_servers.mio]\ncommand = "node"\nargs = ["mio.js"]\n');
// Skill instalada en Arkon (para compartir)
W(path.join(HOME,'.arkon/skills/estilo-api/SKILL.md'),'---\nname: estilo-api\ndescription: Convenciones de la API\n---\nx');

const vscode=require('vscode');Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'direct',smallTaskAgent:'codex',claudeCommand:path.join(__dirname,'bin/claude')});
vscode.env.appName='Visual Studio Code';
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const ws={};const gs={'arkon.setupShown':true};
const ctx={subscriptions:[],workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-connect-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const snap=()=>sent.filter(m=>m.type==='snapshot').pop();
(async()=>{
 await p.handle({type:'ready'});
 // Librerías
 const cmds=require(process.env.ARKON_ROOT+'/lib/commands.js');
 ok(cmds.expand({body:'Revisa $1 por $2'},'a.js seguridad')==='Revisa a.js por seguridad','argumentos $1 y $2');
 ok(cmds.expand({body:'Haz pruebas'},'del login')==='Haz pruebas\n\ndel login','sin marcadores, los argumentos se agregan al final');
 // Panel de ajustes
 await p.handle({type:'view',view:'skills'});
 const s=snap();
 ok(s.plugins.some(x=>x.name==='diseno' && x.skills===1 && x.commands===1 && x.mcp.includes('refs')),'detecta el plugin de Claude Code y sus partes');
 ok(s.plugins[0].unsupported.some(u=>/hooks/.test(u)) && s.plugins[0].unsupported.some(u=>/subagente/.test(u)),'avisa lo que no se puede traducir (hooks y subagentes)');
 ok(s.skills.some(x=>x.name==='paleta' && /Plugin diseno/.test(x.source)),'la skill del plugin está disponible para todas las IAs');
 const names=s.commands.map(c=>c.name);
 ok(names.includes('auditar') && names.includes('revisar') && names.includes('podar'),'comandos de Claude, Codex y plugins: '+names.join(','));
 ok(!names.includes('fix'),'un comando externo no reemplaza los comandos de Arkon');
 ok(s.connectors.some(c=>c.name==='mio' && c.codex && !c.claude),'lee los conectores que ya tenía Codex');
 ok(s.instructions && !s.instructions.agents && !s.instructions.claude,'estado de AGENTS.md/CLAUDE.md');
 // Comando personalizado en el chat
 await p.handle({type:'view',view:'chat'});
 await p.handle({type:'task',text:'/revisar src/app.js seguridad'});
 const cin=R('/tmp/t7_codex_in');
 ok(/Revisa el archivo src\/app\.js buscando errores de seguridad/.test(cin),'/revisar llega expandido a Codex');
 ok(snap().messages.some(m=>m.kind==='route' && /Comando \/revisar \(Claude\)/.test(m.text)),'el chat indica de dónde viene el comando');
 // Llevar el conector del plugin a Codex (y a Claude)
 await p.handle({type:'connectorShare',name:'refs'});
 const toml=R(path.join(HOME,'.codex/config.toml'));
 ok(/\[mcp_servers\.refs\]\nurl = "https:\/\/ejemplo\.dev\/mcp"/.test(toml),'el conector del plugin queda en Codex');
 ok(/\[mcp_servers\.mio\]\ncommand = "node"\nargs = \["mio\.js"\]/.test(toml) && toml.startsWith('model = "gpt-5"'),'no toca la configuración propia de Codex');
 ok(/mcp add-json refs .*"url":"https:\/\/ejemplo\.dev\/mcp".* -s user/.test(R('/tmp/t7_claude_mcp')),'y se registra en Claude Code con su CLI');
 ok(fs.existsSync(path.join(HOME,'.codex/config.toml.arkon-respaldo')),'guarda una copia de la configuración original de Codex');
 // Windows no usa permisos de Unix: la carpeta personal ya es solo del usuario
 ok(process.platform==='win32'?fs.existsSync(path.join(HOME,'.arkon/mcp.json')):(fs.statSync(path.join(HOME,'.arkon/mcp.json')).mode & 0o077)===0,'mcp.json de Arkon solo lo lee el usuario');
 // Agregar uno del catálogo con token: el token no aparece en el panel
 vscode.window.showInputBox=async()=> 'ghp_SECRETO123';
 await p.handle({type:'connectorAdd',id:'github'});
 await p.handle({type:'view',view:'skills'});
 ok(snap().connectors.some(c=>c.name==='github' && c.codex),'GitHub agregado a Codex');
 ok(!JSON.stringify(snap()).includes('ghp_SECRETO123'),'el token no se envía al panel');
 // Quitar
 await p.handle({type:'connectorRemove',name:'github'});
 ok(!/mcp_servers\.github/.test(R(path.join(HOME,'.codex/config.toml'))) && /mcp remove github -s user/.test(R('/tmp/t7_claude_mcp')),'quitar lo borra de Codex y de Claude');
 // Compartir skills fuera de Arkon
 await p.handle({type:'setShareSkills',value:true});
 const link=path.join(HOME,'.claude/skills/estilo-api'), link2=path.join(HOME,'.codex/skills/estilo-api');
 ok(fs.lstatSync(link).isSymbolicLink() && fs.lstatSync(link2).isSymbolicLink(),'skills de Arkon enlazadas en Claude Code y Codex');
 await p.handle({type:'setShareSkills',value:false});
 ok(!fs.existsSync(link) && !fs.existsSync(link2),'al apagarlo se quitan solo esos enlaces');
 // AGENTS.md
 W(path.join(PROJ,'CLAUDE.md'),'# Reglas\n- Usa TypeScript');
 await p.handle({type:'instructionsUnify'});
 ok(R(path.join(PROJ,'AGENTS.md'))==='# Reglas\n- Usa TypeScript' && R(path.join(PROJ,'CLAUDE.md')).trim()==='@AGENTS.md','CLAUDE.md pasa a AGENTS.md y lo importa');
 await p.handle({type:'view',view:'skills'});
 ok(snap().instructions.unified,'instrucciones unificadas');
 // Revisión de código de la rama
 const {execSync}=require('child_process');const G=c=>execSync(c,{cwd:PROJ,stdio:'pipe'}).toString();
 G('git add -A && git commit -qm base');G('git checkout -qb mejora');
 W(path.join(PROJ,'src/app.js'),'// app\nconst total = precio * cantidad;\n');W(path.join(PROJ,'.env'),'TOKEN=superSecreto123\n');
 G('git add -A -f && git commit -qm cambio');
 fs.writeFileSync('/tmp/t7_codex_in','');
 await p.handle({type:'task',text:'/pr'});
 const pin=R('/tmp/t7_codex_in');
 ok(/DIFF DE LA RAMA MEJORA CONTRA MAIN/.test(pin) && /const total = precio \* cantidad/.test(pin),'/pr envía el diff de la rama contra main');
 ok(!pin.includes('superSecreto123'),'el diff nunca incluye archivos .env');
 ok(/sandbox read-only/.test(R('/tmp/t7_codex_args').split('---').filter(x=>x.trim()).pop()),'la revisión se hace sin modificar archivos');
 ok(snap().messages.some(m=>m.role==='answer'),'la revisión aparece en el chat');
 // URLs de skills
 const sk=require(process.env.ARKON_ROOT+'/lib/skills.js');
 ok(sk.parseGitUrl('https://github.com/a/b/tree/main/skills/x').sub==='skills/x' && !sk.parseGitUrl('http://github.com/a/b') && !sk.parseGitUrl('https://github.com/a/b/tree/main/../x'),'solo direcciones https seguras');
 process.exit();
})().catch(e=>{console.log('FAIL excepción '+e.stack);process.exit(1)});
