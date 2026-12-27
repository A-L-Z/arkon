const Module=require('module');const path=require('path');const fs=require('fs');const cp=require('child_process');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.verifyCommand='off';
vscode.authentication={getSession:async()=>({accessToken:'x'})};
vscode._conf.flowMode='smart';vscode._conf.smallTaskAgent='codex';const ext=require(process.env.ARKON_ROOT+'/extension.js');
const gs={'arkon.welcomeDone':true};const ws={};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t4-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};
ext.activate(ctx);
const sent=[];
p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>u.fsPath,options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const last=()=>sent.filter(m=>m.type==='snapshot').pop();
const msgs=()=>last().messages;const lastOf=r=>msgs().filter(m=>m.role===r).pop();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const PROJ=process.env.PROJ;
(async()=>{
 await p.handle({type:'ready'});for(let i=0;i<100&&!lastOf('setup');i++)await wait(100);
 // 1. Asistente de primera vez
 const su=lastOf('setup');const checks=last().setup&&last().setup.checks||[];
 ok(su && su.status==='open','asistente aparece la primera vez: '+(su&&su.text));
 const idc=checks.find(c=>c.id==='identity');
 ok(idc && idc.status==='error' && idc.action.id==='gitIdentity','detecta identidad de Git faltante');
 ok(checks.find(c=>c.id==='codex').status==='ok' && checks.find(c=>c.id==='claude').status==='ok','Claude y Codex detectados');
 console.log('   checks:',checks.map(c=>c.id+'='+c.status).join(' '));
 // 2. Tarea y error de identidad al subir, con acción y reintento automático
 await p.handle({type:'task',text:'cambia el color del botón a gris'});
 ok(R('/tmp/t4_codex_args').split('---').length>=2,'Codex ejecutado');
 await p.handle({type:'task',text:'súbelo a github'});
 let g=lastOf('git');
 ok(g.message.startsWith('style') && g.body.includes('src/app.js'),'mensaje de commit automático: "'+g.message+'"');
 await p.handle({type:'gitSubmit',msgId:g.id,message:g.message,newBranch:true,branch:'arkon/boton-gris',push:true});
 g=lastOf('git');
 ok(g.status==='error' && g.explain && g.explain.title==='Git no sabe quién eres','error explicado: '+(g.explain&&g.explain.title));
 await p.handle({type:'action',id:'gitIdentity',msgId:g.id});
 const idm=lastOf('identity');ok(idm&&idm.status==='open','formulario de identidad');
 await p.handle({type:'setIdentity',name:'Alex Dev',email:'alex@ejemplo.com',msgId:idm.id});
 g=msgs().find(m=>m.id===g.id);
 ok(g.status==='done' && g.result.pushed,'identidad guardada y envío reintentado solo: '+g.text);
 ok(cp.execSync('git config --global user.email',{env:process.env}).toString().trim()==='alex@ejemplo.com','git config --global actualizado');
 const remoteLog=cp.execSync('git --git-dir=remote.git log --format=%s%n%b -1 arkon/boton-gris').toString();
 ok(remoteLog.includes('style') && remoteLog.includes('- src/app.js'),'commit con título y descripción en el remoto');
 // 3. Pull Request
 await p.handle({type:'createPR',msgId:g.id});
 g=msgs().find(m=>m.id===g.id);
 ok(g.pr && g.pr.created && g.pr.url.endsWith('/pull/7') && /--base main --head arkon\/boton-gris/.test(R('/tmp/t4_gh')),'Pull Request con gh: '+(g.pr&&g.pr.url));
 // PR sin gh → enlace de GitHub
 const ghBak=__dirname+'/bin/gh';fs.renameSync(ghBak,ghBak+'.off');
 const pr2=await require(process.env.ARKON_ROOT+'/lib/git.js').createPullRequest(PROJ,{branch:'arkon/boton-gris',title:'style: botón gris',body:'- src/app.js'});
 fs.renameSync(ghBak+'.off',ghBak);
 ok(!pr2.created && pr2.url.startsWith('https://github.com/alz/proj/compare/main...arkon%2Fboton-gris?expand=1&title=style'),'sin gh: enlace de comparación');
 // 4. Continuación con la sesión de Codex
 const nArgs=R('/tmp/t4_codex_args').split('---').length;
 await p.handle({type:'task',text:'ahora ponle también un borde gris'});
 const lastArgs=R('/tmp/t4_codex_args').split('---').filter(x=>x.trim()).pop();
 ok(/resume 11111111-2222-3333-4444-\d{12}/.test(lastArgs),'continuación: codex exec … resume <id>');
 ok(lastOf('system').text.startsWith('Continuación') || msgs().some(m=>m.kind==='route'&&m.text.startsWith('Continuación')),'mensaje de ruta de continuación');
 const lastIn=R('/tmp/t4_codex_in').split('=====').filter(x=>x.trim()).pop();
 ok(lastIn.length<500 && !lastIn.includes('MEMORIA'),'prompt de continuación corto ('+lastIn.trim().length+' caracteres)');
 // 5. Límite diario
 await p.handle({type:'setBudget',value:1000});
 gs['arkon.usage']={date:new Date().toISOString().slice(0,10),tokens:2000,cost:0,plans:1};
 await p.handle({type:'task',text:'agrega un endpoint para listar pagos filtrando por fecha'});
 ok(msgs().some(m=>m.kind==='route'&&/límite diario/.test(m.text)) && !R('/tmp/t4_claude_args'),'límite diario: va directo a Codex sin gastar Claude');
 await p.handle({type:'setBudget',value:0});
 // 6. Error de Claude sin sesión → explicación
 fs.writeFileSync('/tmp/t4_claude_nologin','1');
 await p.handle({type:'task',text:'haz un dashboard de reportes con gráficas y exportación a excel'});
 const er=msgs().filter(m=>m.kind==='error').pop();
 ok(er && er.explain && er.explain.title==='Claude no tiene una sesión válida' && er.explain.actions[0].id==='loginClaude','error de Claude explicado con botón: '+(er&&er.explain&&er.explain.title));
 fs.unlinkSync('/tmp/t4_claude_nologin');
 // 7. Rama por tarea
 cp.execSync('git stash -u -q && git checkout -q main',{cwd:PROJ});
 await p.handle({type:'setBranchPerTask',value:true});
 p.codexSession=null;
 await p.handle({type:'task',text:'corrige el typo del título'});
 const br=cp.execSync('git rev-parse --abbrev-ref HEAD',{cwd:PROJ}).toString().trim();
 ok(br.startsWith('arkon/corrige-el-typo'),'rama por tarea creada: '+br);
 // 8. Servidores sin duplicar
 await p.handle({type:'task',text:'corre el proyecto'});
 ok(last().servers.some(s=>s.port===5198),'servidor arrancado en 5198');
 const terms1=(vscode._terms||[]).length;
 await p.handle({type:'task',text:'corre el proyecto'});
 ok((vscode._terms||[]).length===terms1 && msgs().some(m=>/^Ya estaba corriendo/.test(m.text)),'segunda vez: no abre otra copia');
 p.stopServers();await wait(300);
 // 9. Unitarias
 const E=require(process.env.ARKON_ROOT+'/lib/errors.js');
 const cases={'! [rejected] main -> main (fetch first)':'GitHub tiene cambios que tú no tienes','fatal: Authentication failed for https://github.com':'GitHub no aceptó tus credenciales','Error: listen EADDRINUSE: address already in use :::5001':'El puerto ya está ocupado','npm ERR! ERESOLVE unable to resolve dependency tree':'Conflicto de versiones en las dependencias'};
 ok(Object.entries(cases).every(([t,v])=>(E.explain(t)||{}).title===v),'traducción de errores comunes');
 const C=require(process.env.ARKON_ROOT+'/lib/commitmsg.js');
 console.log('   commits:',[['arregla el login que no deja entrar',[{path:'src/auth/login.js'}]],['agrega exportación a excel en reportes',[{path:'client/src/Reportes.jsx',status:'A'},{path:'client/src/api.js'}]]].map(([t,f])=>C.generate(t,f).subject).join(' | '));
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
