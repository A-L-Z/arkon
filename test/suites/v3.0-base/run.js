const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');const ext=require(process.env.ARKON_ROOT+'/extension.js');
const gs={};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t2-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};
vscode._conf.flowMode='auto';vscode._conf.verifyCommand='off';ext.activate(ctx);
const sent=[];let onMsg;
p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>u.fsPath,options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:f=>{onMsg=f;return{dispose(){}}}},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const last=()=>sent.filter(m=>m.type==='snapshot').pop();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{
 await p.handle({type:'ready'});
 // 1) plan + auto + codex
 await p.handle({type:'task',text:'Agrega login con rutas express en app.js'});
 let s=last();
 const roles=s.messages.map(m=>m.role).join(',');console.log('roles:',roles);
 const plan=s.messages.find(m=>m.role==='plan');
 ok(plan && plan.usage.tokens===2120,'plan con uso de tokens: '+(plan&&plan.usage.label));
 const cargs=fs.readFileSync('/tmp/t2_claude_args','utf8').trim().split('\n');
 ok(cargs.length===1 && cargs[0].includes('--system-prompt') && !cargs[0].includes('--tools'),'fallback sin --tools y con --system-prompt: '+cargs[0].slice(0,140));
 ok(gs['arkon.claudeVariant.eco']===1,'variante recordada');
 const cin=fs.readFileSync('/tmp/t2_claude_in','utf8');
 ok(cin.includes('### src/app.js'),'fragmento relevante src/app.js incluido; prompt '+cin.length+' chars');
 ok(cin.includes('estilo-api: Convenciones'),'índice de skills en prompt');
 const xargs=fs.readFileSync('/tmp/t2_codex_args','utf8');
 ok(xargs.includes('workspace-write') && !xargs.includes('danger-full-access') && !xargs.includes('network_access') && xargs.includes('--output-last-message'),'por defecto Codex trabaja protegido (solo proyecto, sin internet): '+xargs.trim());
 const xin=fs.readFileSync('/tmp/t2_codex_in','utf8');
 ok(xin.replace(/\\/g,'/').includes('/.arkon/skills/estilo-api/SKILL.md'),'codex recibe ruta de la skill elegida');
 const res=s.messages.find(m=>m.role==='result');ok(res&&res.text.startsWith('**Hecho**'),'resultado desde last-message');
 const ch=s.messages.find(m=>m.role==='changes');
 ok(ch && ch.files.length===3,'cambios: '+JSON.stringify(ch&&ch.files));
 ok(p.fileMarks.size===2,'marcas en editor para 2 archivos');
 const lenses=vscode._lens.provideCodeLenses({uri:{fsPath:path.join(process.env.PROJ,'src/app.js')}});
 ok(lenses.length===4 && lenses[0].command.title.startsWith('Arkon: 1 bloque'),'CodeLens: '+lenses.map(l=>l.command.title).join(' | '));
 // diff content provider
 await p.handle({type:'openDiff',msgId:ch.id,path:'src/app.js'});
 const dcall=vscode._calls.find(c=>c[0]==='vscode.diff');
 const baseTxt=await vscode._content.provideTextDocumentContent(dcall[1]);
 ok(baseTxt.includes('app.listen') && !baseTxt.includes('routes/auth'),'contenido base del diff correcto');
 // memoria
 ok(fs.readFileSync(p.memoryFile,'utf8').includes('Agrega login'),'memoria actualizada');
 // 2) deshacer un archivo
 await p.handle({type:'revertFile',msgId:ch.id,path:'old.txt'});
 ok(fs.existsSync(path.join(process.env.PROJ,'old.txt')),'old.txt restaurado');
 // 3) aceptar todo
 await p.handle({type:'acceptAll',msgId:ch.id});
 ok(p.msg(ch.id).status==='accepted' && p.fileMarks.size===0,'aceptado y marcas limpias');
 // 4) git por intención local
 const before=fs.existsSync('/tmp/t2_claude_args')?fs.readFileSync('/tmp/t2_claude_args','utf8'):'';
 await p.handle({type:'task',text:'súbelo a GitHub en una rama nueva'});
 s=last();const g=s.messages.filter(m=>m.role==='git').pop();
 ok(g && g.status==='form' && g.suggestedBranch.startsWith('arkon/'),'formulario git: rama sugerida '+(g&&g.suggestedBranch));
 ok(fs.readFileSync('/tmp/t2_claude_args','utf8')===before,'no se gastaron tokens de Claude para git');
 await p.handle({type:'gitSubmit',msgId:g.id,message:'feat: login',newBranch:true,branch:g.suggestedBranch,push:true});
 const g2=p.msg(g.id);console.log('git:',g2.status,g2.text);
 const remoteLog=require('child_process').execSync('git --git-dir='+__dirname+'/remote.git log --oneline --all').toString();
 ok(g2.status==='done' && remoteLog.includes('feat: login'),'push al remoto: '+remoteLog.split('\n')[0]);
 // 5) direct + workspace access + undo
 await p.handle({type:'setFlow',value:'direct'});await p.handle({type:'setAccess',value:'network'});
 fs.writeFileSync(path.join(process.env.PROJ,'src/app.js'),'cambiado manualmente\n');
 fs.rmSync('/tmp/t2_codex_args',{force:true});fs.rmSync('/tmp/t2_codex_env',{force:true});
 await p.handle({type:'task',text:'otra tarea directa'});
 // En máquinas lentas la tarea puede quedar en cola tras la anterior: esperar a que Codex se ejecute
 for(let i=0;i<100 && !(fs.existsSync('/tmp/t2_codex_args') && fs.existsSync('/tmp/t2_codex_env'));i++) await new Promise(r=>setTimeout(r,100));
 const x2=fs.readFileSync('/tmp/t2_codex_args','utf8');
 ok(x2.includes('network_access=true') && fs.readFileSync('/tmp/t2_codex_env','utf8').includes('arkon-npm-cache'),'modo red + caché npm en /tmp');
 await p.handle({type:'task',text:'deshaz'});
 ok(fs.readFileSync(path.join(process.env.PROJ,'src/app.js'),'utf8')==='cambiado manualmente\n','deshacer restaura el estado previo a Codex');
 // skills panel
 await p.handle({type:'view',view:'skills'});s=last();
 ok(s.skills.some(k=>k.name==='estilo-api'&&k.source==='Arkon'),'skills en panel');
 await p.handle({type:'skillToggle',id:s.skills[0].id});ok(last().skills[0].enabled===false,'skill desactivada');
 ok(last().usage.tokens===2120,'consumo del día '+last().usage.label);
 console.log('roles finales:',last().messages.map(m=>m.role+(m.status?':'+m.status:'')).join(' '));
})().catch(e=>{console.error('ERROR',e);process.exitCode=1});
