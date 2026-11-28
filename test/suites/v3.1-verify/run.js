const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.flowMode='smart';vscode._conf.smallTaskAgent='codex';const ext=require(process.env.ARKON_ROOT+'/extension.js');
const gs={};const ws={};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t3-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};
ext.activate(ctx);
const sent=[];
p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>u.fsPath,options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const last=()=>sent.filter(m=>m.type==='snapshot').pop();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const claudeCalls=()=>R('/tmp/t3_claude_args').split('---').filter(x=>x.trim()).length;
const codexCalls=()=>Number(R('/tmp/t3_codex_n')||0);
const PROJ=process.env.PROJ;
(async()=>{
 await p.handle({type:'ready'});
 ok(p.flowMode==='smart','modo inteligente por defecto');
 // --- 1. Ruta pequeña: directo a Codex, sin Claude
 await p.handle({type:'setVerify',value:false});
 await p.handle({type:'task',text:'cambia el color del botón a gris'});
 ok(claudeCalls()===0 && codexCalls()===1,'tarea pequeña: 0 llamadas a Claude, 1 a Codex');
 ok(last().messages.some(m=>m.kind==='route'&&m.text.startsWith('Tarea pequeña')),'mensaje de ruta pequeño');
 await p.handle({type:'acceptAll',msgId:last().messages.filter(m=>m.role==='changes').pop().id});
 // --- 2. Ruta mediana con @mención + secretos
 await p.handle({type:'task',text:'agrega validación de correo en el formulario usando @src/app.js y muestra mensajes claros al usuario cuando el formato no sea válido'});
 let args=R('/tmp/t3_claude_args');
 ok(claudeCalls()===1 && /--model haiku/.test(args),'tarea mediana: plan con Haiku');
 const cin=R('/tmp/t3_claude_in');
 ok(cin.includes('CONTEXTO INDICADO POR EL USUARIO') && cin.includes('### @src/app.js'),'mención @src/app.js incluida');
 ok(!cin.includes('CÓDIGO RELEVANTE'),'con mención no se buscan fragmentos extra');
 ok(!cin.includes('sk-live-abcdef') && !cin.includes('SuperSecreta99') && cin.includes('[OCULTO]'),'secretos ocultos antes de enviar a Claude');
 const plan=last().messages.filter(m=>m.role==='plan').pop();
 ok(/haiku/.test(plan.usage.label) && /secreto/.test(plan.usage.label),'etiqueta del plan: '+plan.usage.label);
 ok(!R('/tmp/t3_codex_in').includes('sk-live-abcdef'),'secretos ocultos también para Codex');
 await p.handle({type:'acceptAll',msgId:last().messages.filter(m=>m.role==='changes').pop().id});
 // --- 3. Ruta grande → sonnet; verificación con reintento
 await p.handle({type:'setVerify',value:true});
 const n0=codexCalls();
 await p.handle({type:'task',text:'crea el sistema completo de autenticación con roles y permisos, migración de base de datos y panel de administración'});
 ok(/--model sonnet/.test(R('/tmp/t3_claude_args').split('---').filter(x=>x.trim()).pop()),'tarea grande: plan con Sonnet');
 ok(codexCalls()-n0===2,'Codex se ejecutó 2 veces (corrigió tras fallar la verificación)');
 const v=last().messages.filter(m=>m.role==='verify').pop();
 ok(v && v.ok && v.attempts===2,'verificación: '+(v&&v.text));
 ok(R('/tmp/t3_codex_in').includes('FAIL: falta ok.txt'),'Codex recibió la salida del error');
 const ch=last().messages.filter(m=>m.role==='changes').pop();
 ok(ch.files.some(f=>f.path==='src/ok.txt'),'cambios acumulados de ambos intentos');
 // --- 4. URL detectada en el resultado
 ok(last().servers.some(s=>s.port===5199),'localhost:5199 detectado en la respuesta de Codex');
 // --- 5. Ejecutar servidores
 p.servers=[];
 await p.handle({type:'task',text:'corre el proyecto'});
 const s5=last();
 ok(s5.servers.some(s=>s.port===5199) && s5.serversRunning,'servidor arrancado y puerto detectado: '+JSON.stringify(s5.servers));
 await p.handle({type:'serverOpen',url:'http://localhost:5199',where:'inside'});
 ok(vscode._calls.some(c=>c[0]==='simpleBrowser.show'&&c[1]==='http://localhost:5199'),'abre en el mini navegador de VS Code');
 await p.handle({type:'copy',text:'http://localhost:5199'});ok(vscode._clip==='http://localhost:5199','copiar dirección');
 await p.handle({type:'task',text:'detén los servidores'});
 await new Promise(r=>setTimeout(r,600));
 ok(!last().serversRunning && !(await require(process.env.ARKON_ROOT+'/lib/servers.js').isOpen(5199)),'servidores detenidos');
 // --- 6. Arreglar con Arkon (diagnóstico)
 const ca=vscode._actions.provideCodeActions({uri:vscode.Uri.file(path.join(PROJ,'src/app.js'))},null,{diagnostics:[{severity:0,message:"'expres' is not defined",range:{start:{line:3},end:{line:3}},source:'eslint'}]});
 ok(ca.length===1 && ca[0].title==='Arreglar con Arkon','acción rápida "Arreglar con Arkon"');
 const cc=claudeCalls();await p.handle({type:'setVerify',value:false});
 await p.fixDiagnostic(...ca[0].command.arguments);
 ok(claudeCalls()===cc && R('/tmp/t3_codex_in').split('=====').filter(x=>x.trim()).pop().includes("'expres' is not defined"),'arreglo directo a Codex con el error y sus líneas');
 // --- 7. @errores y autocompletado
 vscode._diags.push([vscode.Uri.file(path.join(PROJ,'src/app.js')),[{severity:0,message:'Unexpected token',range:{start:{line:1},end:{line:1}},source:'ts'}]]);
 const mres=require(process.env.ARKON_ROOT+'/lib/mentions.js');
 const r7=mres.resolve(mres.parse('arregla @errores',PROJ),PROJ,4000);
 ok(r7.text.includes('Unexpected token') && r7.labels[0]==='1 error','@errores resuelve el panel de Problemas');
 await p.handle({type:'mentionQuery',q:'app',seq:1});
 const mr=sent.filter(m=>m.type==='mentionResults').pop();
 ok(mr.items.some(i=>i.value==='src/app.js'),'autocompletado @app → '+mr.items.map(i=>i.label).join(', '));
 await p.handle({type:'mentionQuery',q:'sel',seq:2});
 ok(sent.filter(m=>m.type==='mentionResults').pop().items[0].label==='@selección','autocompletado @sel');
 // --- 8. Router y secretos unitarios
 const rt=require(process.env.ARKON_ROOT+'/lib/router.js');
 console.log('ruta ejemplos:',['corrige el typo del título','agrega un endpoint para listar pagos filtrando por fecha','haz un dashboard de reportes con gráficas y exportación a excel'].map(t=>rt.classify(t,[]).size).join(' / '));
 const sec=require(process.env.ARKON_ROOT+'/lib/secrets.js');
 const t8=sec.redact('const password = process.env.DB_PASS;\nGITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz123456\nconst nombre = "Ana";');
 ok(t8.text.includes('process.env.DB_PASS') && !t8.text.includes('ghp_abc') && t8.text.includes('"Ana"'),'secretos: oculta tokens, respeta process.env y texto normal');
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
