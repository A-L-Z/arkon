// IAs locales y claves propias: Ollama falso, modo privado, descargas y almacén seguro de claves.
const Module=require('module');const path=require('path');const fs=require('fs');const http=require('http');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const seen=[];
const srv=http.createServer((req,res)=>{let b='';req.on('data',d=>b+=d);req.on('end',()=>{
  seen.push({url:req.url,body:b});
  if(req.url==='/api/tags'){res.end(JSON.stringify({models:[{name:'qwen-test:7b',size:4.7e9,details:{family:'qwen2'}}]}));return}
  if(req.url==='/api/pull'){res.write(JSON.stringify({status:'pulling manifest'})+'\n');res.write(JSON.stringify({status:'downloading',total:100,completed:50})+'\n');res.end(JSON.stringify({status:'success'})+'\n');return}
  if(req.url==='/v1/chat/completions'){const j=JSON.parse(b);const q=j.messages[j.messages.length-1].content;
    const sys=(j.messages[0]||{}).content||'';const text=/asistente de Arkon/.test(sys)?'Respuesta local: el proyecto usa Node.':'## Resumen\nPlan local.\n\n## Archivos\n- `src/app.js` — editar\n\n## Pasos\n1. Cambiar el color.';
    res.end(JSON.stringify({choices:[{message:{content:'<think>pensando</think>'+text}}],usage:{prompt_tokens:100,completion_tokens:20}}));return}
  if(req.url==='/api/chat'){const j=JSON.parse(b);const sys=(j.messages[0]||{}).content||'';const text=/asistente de Arkon/.test(sys)?'Respuesta local: el proyecto usa Node.':'## Resumen\nPlan local.\n\n## Archivos\n- `src/app.js` — editar\n\n## Pasos\n1. Cambiar el color.';
    res.end(JSON.stringify({message:{content:'<think>pensando</think>'+text},prompt_eval_count:100,eval_count:20}));return}
  if(req.url==='/api/generate'){const j=JSON.parse(b);res.end(JSON.stringify({response:j.suffix!==undefined&&j.prompt.endsWith('return ')?'a + b;':''}));return}
  res.statusCode=404;res.end('{}');});});
srv.listen(0,'127.0.0.1',async()=>{
 const port=srv.address().port;
 const vscode=require('vscode');Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'approve',smallTaskAgent:'codex',ollamaUrl:'http://127.0.0.1:'+port,questionAgent:'claude'});
 vscode.env.appName='Visual Studio Code';
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true};const secrets={};
 const ctx={subscriptions:[],secrets:{get:async k=>secrets[k],store:async(k,v)=>{secrets[k]=v},delete:async k=>{delete secrets[k]}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-models-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const snap=()=>sent.filter(m=>m.type==='snapshot').pop();
 try{
  await p.handle({type:'ready'});
  await p.handle({type:'view',view:'skills'});
  await p.handle({type:'modelsRefresh'});
  const md=snap().models;
  ok(md.local.ollama.running && md.local.ollama.models[0].name==='qwen-test:7b','detecta Ollama y sus modelos');
  ok(!md.local.lmstudio.running,'LM Studio cerrado se muestra como no abierto');
  // Planear con el modelo local
  await p.handle({type:'setBrain',value:'ollama'});
  await p.handle({type:'setLocalModel',value:'qwen-test:7b'});
  await p.handle({type:'view',view:'chat'});
  fs.writeFileSync(path.join(process.env.PROJ,'.env.local.txt'),'');
  await p.handle({type:'task',text:'cambia el color del encabezado a gris oscuro y agrega una sombra suave; usa la clave sk-live-abcdef1234567890XYZ para probar'});
  const call=seen.filter(s=>s.url==='/api/chat').pop();
  const body=call&&JSON.parse(call.body);
  ok(body && body.model==='qwen-test:7b' && body.keep_alive && body.options.num_ctx>0,'el plan se pide al modelo local (con modo ligero)');
  ok(call && !call.body.includes('sk-live-abcdef1234567890XYZ'),'los secretos se ocultan también para el modelo local');
  const plan=snap().messages.filter(m=>m.role==='plan').pop();
  ok(plan && /Plan local/.test(plan.text) && !/pensando/.test(plan.text),'el plan local aparece (sin el razonamiento interno)');
  ok(claudeUsed()===0,'no se llamó a Claude');
  await p.handle({type:'reject',id:snap().pending&&snap().pending.id});
  // Pregunta respondida por el modelo local
  await p.handle({type:'task',text:'¿qué tecnología usa este proyecto?'});
  const ans=snap().messages.filter(m=>m.role==='answer').pop();
  ok(ans && /Respuesta local/.test(ans.text) && /qwen-test/.test(ans.agent),'la pregunta la responde el modelo local');
  // Modo privado: Codex con --oss en todas sus llamadas
  vscode._conf.localAgent='codex';
  await p.handle({type:'setPrivate',value:true});
  ok(snap().privateMode===true,'modo privado activado');
  vscode._conf.flowMode='direct';
  fs.writeFileSync('/tmp/t7_codex_args','');
  await p.handle({type:'task',text:'agrega un comentario al inicio'});
  const args=R('/tmp/t7_codex_args').split('---').map(s=>s.trim()).filter(Boolean);
  ok(args.length>0 && args.every(a=>/--oss/.test(a) && /-m qwen-test:7b/.test(a)),'Codex corre con --oss y el modelo local');
  ok(!snap().messages.some(m=>m.kind==='route'&&/→ Grok|Grok (hace|se encarga)/.test(m.text)) && R('/tmp/t7_grok_in')==='','los ayudantes en la nube quedan en pausa');
  await p.handle({type:'setPrivate',value:false});
  vscode._conf.localAgent='auto';
  // Descargar un modelo
  await p.handle({type:'view',view:'skills'});
  await p.handle({type:'modelPull',name:'nuevo:1b'});
  const pull=seen.find(s=>s.url==='/api/pull');
  ok(pull && JSON.parse(pull.body).name==='nuevo:1b','descarga con Ollama');
  ok(!snap().models.pull,'la descarga termina y se quita la barra');
  // Clave propia: cifrada y nunca en el panel
  vscode.window.showInputBox=async()=> 'sk-or-SECRETA-999';
  await p.handle({type:'saveKey',provider:'openrouter'});
  ok(secrets['arkon.key.openrouter']==='sk-or-SECRETA-999','la clave va al almacén seguro');
  ok(snap().models.keys.openrouter===true && !JSON.stringify(sent).includes('sk-or-SECRETA-999'),'el panel solo sabe que hay clave, nunca la ve');
  ok(!JSON.stringify(vscode._conf).includes('sk-or-SECRETA'),'la clave no se guarda en los ajustes');
  await p.handle({type:'deleteKey',provider:'openrouter'});
  ok(!secrets['arkon.key.openrouter'],'borrar la clave');
  const llm=require(process.env.ARKON_ROOT+'/lib/llm.js');
  // Autocompletado (FIM de Ollama)
  const comp=await llm.complete({provider:'ollama',model:'qwen2.5-coder:1.5b',prefix:'function suma(a, b) {\n  return ',suffix:'\n}',cfg:{ollamaUrl:'http://127.0.0.1:'+port}});
  ok(comp==='a + b;','autocompletado con el prefijo y el sufijo del cursor');
  const gen=seen.filter(s=>s.url==='/api/generate').pop();
  ok(gen && JSON.parse(gen.body).suffix==='\n}','se envía el código después del cursor (relleno en medio)');
  vscode.languages=vscode.languages||{};
  const edfx=require(process.env.ARKON_ROOT+'/src/editor.js');
  vscode._conf.autocompleteModel='';
  ok(edfx.pickCompletionModel([{name:'llama3:8b',size:5e9},{name:'qwen2.5-coder:7b',size:4.7e9},{name:'qwen2.5-coder:1.5b',size:1e9}])==='qwen2.5-coder:1.5b','elige el modelo coder más ligero para autocompletar');
  ok(edfx.cleanSuggestion('```js\nreturn x;\n}\n```','}')==='return x;','limpia bloques de código y no repite lo que sigue al cursor');
  ok(!llm.validModel('a b') && !llm.validModel('x;rm') && llm.validModel('qwen2.5-coder:7b'),'nombres de modelo validados');
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 srv.close();process.exit();
});
function claudeUsed(){return R('/tmp/t7_claude_args').split('---').filter(x=>x.trim()).length}
