const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.verifyCommand='off';
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const gs={'arkon.setupShown':true};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t6-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const last=()=>sent.filter(m=>m.type==='snapshot').pop();const msgs=()=>last().messages;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const nClaude=()=>R('/tmp/t6_claude_args').split('---').filter(x=>x.trim()).length;
const lastClaude=()=>R('/tmp/t6_claude_args').split('---').filter(x=>x.trim()).pop()||'';
const routes=()=>msgs().filter(m=>m.kind==='route').map(m=>m.text);
const IMG=fs.readFileSync(__dirname+'/img.b64','utf8');
(async()=>{
 await p.handle({type:'ready'});await new Promise(r=>setTimeout(r,1500));
 ok(p.flowMode==='team','modo Equipo por defecto');
 ok(p.agentFor('smallTaskAgent')==='grok','Automático: Grok instalado → ayuda en tareas pequeñas');
 // 1) tarea "pequeña" con imagen → Claude la ve y planifica
 await p.handle({type:'attachImage',name:'error.png',mime:'image/png',data:IMG});
 const c0=nClaude();
 await p.handle({type:'task',text:'arregla este error del pdf'});
 ok(nClaude()===c0+1 && /--allowedTools Read/.test(lastClaude()) && /--model haiku/.test(lastClaude()),'con imagen, Claude (Haiku) analiza y ve la imagen');
 ok(routes().some(t=>/^Claude analiza \(ve la imagen\) con Haiku → reparte entre Codex y Grok/.test(t)),'ruta visible: Claude analiza → reparte entre Codex y Grok');
 // 2) el mismo problema otra vez → Sonnet con historial
 await p.handle({type:'acceptAll',msgId:msgs().filter(m=>m.role==='changes').pop()?.id||''}).catch(()=>{});
 const c1=nClaude();
 await p.handle({type:'task',text:'sigue saliendo el error del pdf, ya van varias veces'});
 ok(nClaude()===c1+1 && /--model sonnet/.test(lastClaude()),'problema repetido → lo analiza Sonnet');
 ok(R('/tmp/t6_claude_in').split('=====').filter(x=>x.trim()).pop().includes('INTENTOS ANTERIORES'),'Claude recibe los intentos anteriores');
 ok(routes().some(t=>/problema que se repite/.test(t)),'la ruta indica "problema que se repite"');
 // 3) Grok sin sesión → aviso visible
 p.agentHealth.grok={state:'auth',at:new Date().toISOString()};
 await p.handle({type:'task',text:'agrega validación de correo en el formulario de registro'});
 ok(routes().some(t=>/^Grok no participa: no tiene sesión iniciada/.test(t)),'aviso: Grok no participa (sin sesión)');
 delete p.agentHealth.grok;
 // 4) Grok asignado a subtareas en una tarea con plan
 fs.writeFileSync('/tmp/t6_timeline','');
 await p.handle({type:'task',text:'crea el sistema completo de autenticación con roles y permisos, migración de base de datos y panel de administración'});
 const plan=msgs().filter(m=>m.role==='plan').pop();
 ok(plan.subtasks && plan.subtasks.filter(s=>s.agentName==='Grok'&&s.status==='done').length===2,'Grok hizo sus subtareas: '+plan.subtasks.map(s=>s.id+':'+s.agentName+':'+s.status).join(' '));
 // 5) modo Ahorro sigue disponible
 await p.handle({type:'setFlow',value:'smart'});
 const c5=nClaude();
 await p.handle({type:'task',text:'cambia el color del botón a gris'});
 ok(nClaude()===c5,'modo Ahorro: tarea pequeña sin Claude');
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
