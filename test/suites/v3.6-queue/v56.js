// 5.6: «Preparar IA local» en un clic: abre o instala Ollama, descarga el modelo ideal y prueba que responda.
const Module=require('module');const path=require('path');const fs=require('fs');const http=require('http');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const models=[];const pulls=[];const chats=[];
const srv=http.createServer((req,res)=>{
  if(!fs.existsSync('/tmp/t7_ollama_running')){req.socket.destroy();return}
  let b='';req.on('data',d=>b+=d);req.on('end',()=>{
  if(req.url==='/api/tags'){res.end(JSON.stringify({models:models.map(name=>({name,size:1e9}))}));return}
  if(req.url==='/api/pull'){const j=JSON.parse(b);pulls.push(j.name);res.write(JSON.stringify({status:'downloading',total:100,completed:60})+'\n');models.push(j.name);res.end(JSON.stringify({status:'success'})+'\n');return}
  if(req.url==='/api/chat'){const j=JSON.parse(b);chats.push(j);res.end(JSON.stringify({message:{content:'function suma(a,b){return a+b}'},prompt_eval_count:20,eval_count:24,eval_duration:2e9}));return}
  res.statusCode=404;res.end('{}');});});
srv.listen(0,'127.0.0.1',async()=>{
 const vscode=require('vscode');Object.assign(vscode._conf,{verifyCommand:'off',ollamaUrl:'http://127.0.0.1:'+srv.address().port,localSetupPollMs:100,localSetupWaitSec:4});
 const terms=[];vscode.window.createTerminal=o=>{const t={name:o.name,sent:[],show(){},sendText(x){t.sent.push(x);fs.writeFileSync('/tmp/t7_ollama_installed','');},dispose(){}};terms.push(t);return t};
 let modal=null;const oi=vscode.window.showInformationMessage;vscode.window.showInformationMessage=async(msg,...btns)=>{if(typeof btns[0]==='object'){btns.shift();modal=String(msg);}return btns.includes('Preparar todo')?'Preparar todo':btns.includes('Activar')?'Activar':btns[0]};
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};
 const ctx={subscriptions:[],secrets:{get:async()=>undefined,store:async()=>{},delete:async()=>{}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v56-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const snap=()=>sent.filter(m=>m.type==='snapshot').pop();const msgs=()=>snap().messages;
 try{
  await p.handle({type:'ready'});
  // 1) Ollama no está instalado: Arkon abre la terminal con el comando y sigue solo cuando queda listo
  const rec=require(process.env.ARKON_ROOT+'/lib/hardware').recommend(await require(process.env.ARKON_ROOT+'/lib/hardware').detect());
  const run=p.handle({type:'localSetup'});
  // el "usuario" termina la instalación y el servicio arranca un momento después
  setTimeout(()=>fs.writeFileSync('/tmp/t7_ollama_running',''),900);
  await run;
  ok(modal&&/Instalar Ollama/.test(modal)&&modal.includes(rec.agent),'el aviso explica todo lo que va a hacer, con el modelo ideal para tu equipo');
  ok(terms.length===1&&/ollama/i.test(terms[0].sent[0]),'abre la terminal con el comando para instalar Ollama');
  ok(pulls.includes(rec.agent)&&pulls.includes(rec.complete),'cuando Ollama queda listo, descarga solo el modelo para programar y el de autocompletar: '+pulls.join(', '));
  ok(vscode._conf.localModel===rec.agent&&vscode._conf.autocompleteModel===rec.complete&&vscode._conf.localProvider==='ollama','deja todo configurado');
  ok(chats.length===1&&chats[0].model===rec.agent&&chats[0].keep_alive,'prueba que el modelo responda (y lo deja cargado)');
  ok(msgs().some(m=>/IA local lista/.test(m.text||'')&&/12 palabras por segundo/.test(m.text)),'avisa que está lista y qué tan rápido responde');
  ok(snap().privateMode!==true&&msgs().some(m=>/la IA local entra sola cuando no hay internet/.test(m.text||'')),'no activa el modo privado: queda en Automático (la IA local entra sin internet)');
  ok(!snap().models||!snap().models.machine||!snap().models.machine.setup,'el panel ya no muestra el progreso al terminar');
  // 2) Instalado pero cerrado: lo abre sin pedir nada más
  fs.unlinkSync('/tmp/t7_ollama_running');models.length=0;pulls.length=0;terms.length=0;
  await p.handle({type:'localSetup'});
  ok(terms.length===0&&fs.existsSync('/tmp/t7_ollama_running'),'si Ollama ya está instalado pero cerrado, Arkon lo abre (ollama serve)');
  ok(pulls.length===2,'y vuelve a descargar lo que falte');
  // 3) Ya está todo: no descarga nada
  pulls.length=0;
  await p.handle({type:'localSetup'});
  ok(pulls.length===0,'si ya tienes los modelos, no descarga nada de nuevo');
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 srv.close();process.exit();
});
