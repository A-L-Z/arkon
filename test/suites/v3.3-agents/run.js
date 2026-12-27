const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.verifyCommand='off';
vscode.authentication={getSession:async()=>({accessToken:'x'})};
vscode._conf.flowMode='smart';vscode._conf.smallTaskAgent='codex';const ext=require(process.env.ARKON_ROOT+'/extension.js');
const gs={'arkon.setupShown':true};const ws={};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t5-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};
ext.activate(ctx);
const sent=[];let roots;
p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'vscode-webview://'+u.fsPath}),get options(){return {}},set options(o){roots=o.localResourceRoots},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const last=()=>sent.filter(m=>m.type==='snapshot').pop();
const msgs=()=>last().messages;const lastOf=r=>msgs().filter(m=>m.role===r).pop();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const lastBlock=(f,sep)=>R(f).split(sep).filter(x=>x.trim()).pop()||'';
const IMG=fs.readFileSync(__dirname+'/img.b64','utf8');
(async()=>{
 await p.handle({type:'ready'});
 ok(roots && roots.some(r=>/[\\/]attachments$/.test(r.fsPath)),'el panel puede mostrar imágenes adjuntas');
 // 1. Detección de agentes
 await p.handle({type:'detectAgents'});
 const ag=last().agents;
 ok(ag.find(a=>a.id==='grok').installed && ag.find(a=>a.id==='codex').main,'Grok detectado como instalado; Codex principal');
 // 2. Grok para tareas pequeñas
 await p.handle({type:'setSmallAgent',value:'grok'});
 await p.handle({type:'task',text:'cambia el color del botón a gris'});
 ok(/--prompt-file .* --output-format json --always-approve --cwd /.test(lastBlock('/tmp/t5_grok_args','---')),'Grok ejecutado sin intervención: '+lastBlock('/tmp/t5_grok_args','---').trim().slice(0,90));
 const r1=lastOf('result');ok(r1.agent==='Grok' && r1.text.includes('Grok'),'resultado firmado por Grok');
 ok(msgs().some(m=>m.kind==='route'&&m.text==='Tarea pequeña → Grok directo'),'ruta: Tarea pequeña → Grok directo');
 ok(!R('/tmp/t5_codex_args'),'Codex no se usó');
 ok(lastOf('changes') && lastOf('changes').files.some(f=>f.path==='src/app.js'),'cambios de Grok con punto de control y +/−');
 await p.handle({type:'acceptAll',msgId:lastOf('changes').id});
 // 3. Respaldo: Grok sin cuota → Codex
 fs.writeFileSync('/tmp/t5_grok_limit','1');
 await p.handle({type:'task',text:'corrige el typo del título'});
 ok(msgs().some(m=>m.kind==='route'&&/Grok llegó a su límite.*Codex se encarga/.test(m.text)),'Grok sin cuota → aviso y Codex se encarga');
 ok(lastOf('result').agent==='Codex' && R('/tmp/t5_codex_args').length>0,'Codex terminó la tarea');
 fs.unlinkSync('/tmp/t5_grok_limit');
 await p.handle({type:'acceptAll',msgId:lastOf('changes').id});
 // 4. Imagen: adjuntar, tarea pequeña → Codex con -i
 await p.handle({type:'attachImage',name:'error.png',mime:'image/png',data:IMG});
 let s=last();ok(s.attachments.length===1 && s.attachments[0].uri.startsWith('vscode-webview://'),'imagen adjunta con miniatura');
 await p.handle({type:'attachImage',name:'x.bmp',mime:'image/bmp',data:IMG});
 ok(last().attachments.length===1,'formato no compatible rechazado');
 await p.handle({type:'task',text:'arregla el botón que se ve mal en esta captura'});
 const ca=lastBlock('/tmp/t5_codex_args','---');
 ok(/ -i \S*\/tmp\/t5-store\/attachments\/[0-9a-f]{12}-error\.png /.test(ca.replace(/\\/g,'/')),'Codex recibe la imagen con -i');
 ok(lastBlock('/tmp/t5_codex_in','=====').includes('IMÁGENES ADJUNTAS'),'el prompt de Codex menciona la imagen');
 const um=msgs().filter(m=>m.role==='user').pop();
 ok(um.images && um.images[0].uri.replace(/\\/g,'/').includes('/attachments/'),'la imagen queda en el mensaje del chat');
 ok(last().attachments.length===0,'el compositor se limpia tras enviar');
 ok(!msgs().slice(-6).some(m=>m.kind==='route'&&/Grok/.test(m.text)),'con imagen no se usa Grok (Codex la ve directamente)');
 // 5. Imagen + tarea grande → Claude con Read
 await p.handle({type:'acceptAll',msgId:lastOf('changes').id});
 await p.handle({type:'attachImage',name:'diseño.png',mime:'image/png',data:IMG});
 await p.handle({type:'task',text:'crea el sistema completo de autenticación con roles y permisos siguiendo este diseño de la pantalla de login'});
 const cl=lastBlock('/tmp/t5_claude_args','---');
 ok(/--allowedTools Read,Grep,Glob/.test(cl) && /--max-turns 6/.test(cl),'Claude puede abrir la imagen (Read, 6 pasos): '+cl.trim().slice(0,100));
 ok(lastBlock('/tmp/t5_claude_in','=====').includes('ARCHIVOS ADJUNTOS'),'el plan pide abrir la imagen');
 ok(/ -i /.test(lastBlock('/tmp/t5_codex_args','---')),'el ejecutor del plan también recibe la imagen');
 // 6. Agente personalizado
 vscode._conf.customAgents=[{name:'eco',command:process.env.ARKON_TEST_SH||'/bin/sh',args:['-c','echo "// eco" >> src/app.js; echo "**Hecho** por eco: $0" ','{prompt}']}];
 p.agentStatus={'custom:eco':true,grok:true};
 await p.handle({type:'acceptAll',msgId:lastOf('changes').id});
 await p.handle({type:'setSmallAgent',value:'custom:eco'});
 await p.handle({type:'task',text:'pon el padding del header en 16px'});
 ok(lastOf('result').agent==='eco' && lastOf('result').text.startsWith('**Hecho** por eco'),'agente personalizado ejecutado: '+lastOf('result').text.slice(0,40));
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
