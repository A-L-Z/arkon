// IA local ligera: el agente de Arkon trabaja paso a paso con un modelo pequeño (Ollama falso).
const Module=require('module');const path=require('path');const fs=require('fs');const http=require('http');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const seen=[];let editTry=0;let verifyFixed=false;let visionSeen=false;const localHits=[];
const srv=http.createServer((req,res)=>{let b='';req.on('data',d=>b+=d);req.on('end',()=>{
  seen.push({url:req.url,body:b});
  if(req.url==='/api/tags'){res.end(JSON.stringify({models:[{name:'qwen2.5-coder:3b',size:1.9e9}]}));return}
  if(req.url==='/api/chat'){const j=JSON.parse(b);const u=j.messages[j.messages.length-1].content;let text;
    if(j.messages.some(m=>m.images&&m.images.length)){visionSeen=true;res.end(JSON.stringify({message:{content:'- El botón Pagar se sale de la pantalla en móvil'},eval_count:10,eval_duration:1e9}));return}
    if(/TAREA SIN INTERNET|SIMULA LIMITE|TAREA SENCILLA/.test(u)&&!j.format){localHits.push(u.match(/TAREA SIN INTERNET|SIMULA LIMITE|TAREA SENCILLA/)[0]);text='<<<<<<< BUSCAR\n// fin\n=======\n// '+localHits.length+'\n// fin\n>>>>>>> REEMPLAZAR';}
    else if(j.format){text=/CORREGIR ESTE ERROR/.test(u)?JSON.stringify({pasos:[{archivo:'src/app.js',accion:'modificar',que:'definir C'}]}):/constante C/.test(u)?JSON.stringify({pasos:[{archivo:'src/app.js',accion:'modificar',que:'comentario total'}]}):JSON.stringify({pasos:[{archivo:'src/app.js',accion:'modificar',que:'cambiar B a 20'}]});}
    else if(/comentario total/.test(u)){text='<<<<<<< BUSCAR\n// fin\n=======\n// total usa C\n// fin\n>>>>>>> REEMPLAZAR';}
    else if(/definir C/.test(u)){verifyFixed=true;text='<<<<<<< BUSCAR\n// fin\n=======\nconst C = 3;\n// fin\n>>>>>>> REEMPLAZAR';}
    else{editTry++;text=editTry===1?'<<<<<<< BUSCAR\nconst B = 99;\n=======\nconst B = 20;\n>>>>>>> REEMPLAZAR':'<<<<<<< BUSCAR\nconst B = 10;\n=======\nconst B = 20;\n>>>>>>> REEMPLAZAR';}
    res.end(JSON.stringify({message:{content:text},prompt_eval_count:300,eval_count:40}));return}
  if(req.url==='/v1/chat/completions'){res.end(JSON.stringify({choices:[{message:{content:'respuesta'}}]}));return}
  res.statusCode=404;res.end('{}');});});
srv.listen(0,'127.0.0.1',async()=>{
 const port=srv.address().port;
 const vscode=require('vscode');Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'auto',smallTaskAgent:'codex',ollamaUrl:'http://127.0.0.1:'+port,questionAgent:'claude'});
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};const secrets={};
 const ctx={subscriptions:[],secrets:{get:async k=>secrets[k],store:async(k,v)=>{secrets[k]=v},delete:async k=>{delete secrets[k]}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-local-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const snap=()=>sent.filter(m=>m.type==='snapshot').pop();const msgs=()=>snap().messages;
 const PROJ=process.env.PROJ;
 try{
  await p.handle({type:'ready'});
  await p.handle({type:'view',view:'skills'});
  await p.handle({type:'modelsRefresh'});
  const mc=snap().models.machine;
  ok(mc && /GB de RAM/.test(mc.reason) && /qwen2\.5-coder/.test(mc.agent),'el panel muestra tu equipo y el modelo recomendado: '+(mc&&mc.agent));
  await p.handle({type:'setLocalModel',value:'qwen2.5-coder:3b'});
  await p.handle({type:'setPrivate',value:true});
  ok(snap().models.machine.usingAgent===true,'con un modelo de 3B programa el agente de Arkon');
  await p.handle({type:'view',view:'chat'});
  fs.writeFileSync('/tmp/t7_codex_args','');
  await p.handle({type:'task',text:'cambia la constante B a 20 en @src/app.js'});
  const route=msgs().find(m=>m.kind==='route'&&/IA local/.test(m.text));
  ok(route && /pasos/.test(route.text),'la ruta avisa que Arkon divide la tarea en pasos');
  ok(R('/tmp/t7_codex_args').trim()==='','no se llamó a Codex');
  ok(/const B = 20;/.test(R(PROJ+'/src/app.js')),'el cambio quedó aplicado');
  ok(editTry===2,'cuando el bloque no coincide, el modelo corrige con el aviso exacto');
  const chats=seen.filter(s=>s.url==='/api/chat').map(s=>JSON.parse(s.body));
  ok(!chats.some(c=>c.format),'si mencionas un solo archivo con @, Arkon va directo al cambio (sin gastar una llamada en planear)');
  ok(chats.every(c=>c.keep_alive==='3m' && c.options && c.options.num_ctx>0 && c.options.num_thread>0),'modo ligero: contexto acotado, núcleos libres y el modelo se descarga pronto');
  const ch=msgs().filter(m=>m.role==='changes').pop();
  ok(ch && ch.files.some(f=>f.path==='src/app.js'),'aparece la tarjeta de cambios para revisar o deshacer');
  ok(!msgs().some(m=>/Codex/.test(m.agent||'')||/Codex no modificó/.test(m.text||'')),'los mensajes nombran a la IA local, no a Codex');
  const res=msgs().filter(m=>m.role==='result').pop();
  ok(res && /\*\*Hecho\*\*/.test(res.text) && /qwen2\.5-coder:3b/.test(res.text),'resumen de lo hecho con el modelo usado');
  // La verificación falla → el agente local recibe el error y lo corrige
  for (const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id)) await p.handle({type:'acceptAll',msgId:id});
  vscode._conf.verifyCommand='node -e "const s=require(\'fs\').readFileSync(\'src/app.js\',\'utf8\');if(!/const C/.test(s)){console.error(\'ReferenceError: C is not defined en src/app.js\');process.exit(1)}"';
  await p.handle({type:'task',text:'usa la constante C en el total'});
  ok(verifyFixed && /const C = 3;/.test(R(PROJ+'/src/app.js')),'con la verificación fallando, la IA local corrige usando el error');
  const plans=seen.filter(x=>x.url==='/api/chat').map(x=>JSON.parse(x.body)).filter(c=>c.format);
  ok(plans.length&&plans[0].format.properties.pasos,'sin archivo mencionado, el plan se pide con respuesta obligada a un esquema JSON');
  const v=msgs().filter(m=>m.role==='verify').pop();
  ok(v && v.ok,'la verificación termina correcta');
  vscode._conf.verifyCommand='off';
  // Archivos protegidos: el agente nunca escribe fuera del proyecto
  ok(!fs.existsSync(path.join(PROJ,'..','fuera.js')),'nada fuera del proyecto');
  // Con un modelo grande de Codex se usa Codex local
  vscode._conf.localModel='gpt-oss:20b';
  await p.handle({type:'view',view:'skills'});
  ok(snap().models.machine.usingAgent===false,'con gpt-oss se usa Codex local');
  vscode._conf.localAgent='arkon';
  await p.handle({type:'modelsRefresh'});
  ok(snap().models.machine.usingAgent===true,'el ajuste permite forzar el agente de Arkon');
  vscode._conf.localModel='qwen2.5-coder:3b';vscode._conf.localAgent='auto';
  // Preguntas en modo privado: el modelo local con modo ligero
  await p.handle({type:'view',view:'chat'});
  await p.handle({type:'task',text:'¿qué hace este proyecto?'});
  const q=seen.filter(s=>s.url==='/api/chat').pop();
  ok(q && JSON.parse(q.body).keep_alive==='3m' && !JSON.parse(q.body).format,'las preguntas también usan el modo ligero');
  await p.handle({type:'setPrivate',value:false});
  ok(!snap().privateMode,'modo privado desactivado');
  for (const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id)) await p.handle({type:'acceptAll',msgId:id});
  // Sin modo privado: sin internet entra la IA local sola
  vscode._conf.localForceOffline=true;p._online=null;fs.writeFileSync('/tmp/t7_codex_args','');
  await p.handle({type:'task',text:'TAREA SIN INTERNET: agrega un comentario en @src/app.js'});
  ok(msgs().some(m=>m.kind==='route'&&/^Sin internet → IA local/.test(m.text))&&localHits.includes('TAREA SIN INTERNET'),'sin internet, la IA local hace la tarea (sin activar el modo privado)');
  ok(R('/tmp/t7_codex_args').trim()==='','y no se intenta Codex');
  vscode._conf.localForceOffline=false;p._online=null;
  for (const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id)) await p.handle({type:'acceptAll',msgId:id});
  // Con internet y modo Automático: lo hace Codex, pero si Codex no está disponible, sigue la IA local
  await p.handle({type:'task',text:'SIMULA LIMITE: agrega un comentario en src/app.js'});
  ok(/SIMULA LIMITE/.test(R('/tmp/t7_codex_in')),'con internet primero trabaja Codex');
  ok(msgs().some(m=>/Codex no está disponible ahora → la IA local/.test(m.text||''))&&localHits.includes('SIMULA LIMITE'),'si Codex llegó a su límite, la IA local termina la tarea');
  for (const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id)) await p.handle({type:'acceptAll',msgId:id});
  // También tareas sencillas, si así lo eliges
  await p.handle({type:'setLocalUse',value:'small'});
  await p.handle({type:'task',text:'TAREA SENCILLA renombra la etiqueta del encabezado en @src/app.js'});
  ok(msgs().some(m=>m.kind==='route'&&/^Tarea sencilla → IA local/.test(m.text)),'con «También tareas sencillas», las tareas pequeñas van a la IA local');
  await p.handle({type:'setLocalUse',value:'auto'});
  // Ojos para la IA local: el modelo de visión describe la captura y Arkon le pasa el texto
  vscode._conf.localVisionModel='moondream';
  fs.writeFileSync('/tmp/t7-shot.png','x');
  const rep=await p.localEyesReport({url:'http://localhost:5173',issues:[{view:'movil',kind:'Desborde',text:'La página es más ancha que la pantalla (420 px)'}],design:{issues:[{sev:'alta',title:'Poco contraste',fix:'Sube el contraste'}]},shots:[{view:'escritorio',path:'/tmp/t7-shot.png'}]});
  ok(visionSeen&&/Desborde/.test(rep)&&/Poco contraste/.test(rep)&&/El botón Pagar se sale/.test(rep),'los Ojos le pasan a la IA local lo que se ve mal, en texto (y lo que describe el modelo de visión)');
  ok(await p.localEyesReport({issues:[],design:{issues:[]},shots:[]})==='','si todo se ve bien, no hay nada que corregir');
  vscode._conf.localVisionModel='';
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 srv.close();process.exit();
});
