// 6.0: ver a la IA trabajar en vivo y corregir el rumbo a media tarea.
const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=15000)=>{const t=Date.now();while(Date.now()-t<ms){try{if(await f())return true}catch{}await sleep(100)}return false};
(async()=>{
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'direct',smallTaskAgent:'codex'});
 const PROJ=process.env.PROJ;
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};
 const ctx={subscriptions:[],secrets:{get:async()=>undefined,store:async()=>{},delete:async()=>{}},workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v61-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const snap=()=>sent.filter(m=>m.type==='snapshot').pop();
 try{
  await p.handle({type:'ready'});
  const run=p.handle({type:'task',text:'VIVO LENTA: revisa la app'});
  ok(await until(()=>sent.some(m=>m.type==='live'&&m.steps.some(s=>s.k==='read'&&s.t==='src/app.js'))),'en vivo: «Lee src/app.js» mientras Codex trabaja');
  ok(await until(()=>sent.some(m=>m.type==='live'&&m.steps.some(s=>s.k==='cmd'&&s.t==='npm test'))),'y «Ejecuta npm test»');
  const lv=sent.filter(m=>m.type==='live').pop();
  ok(lv.steps.some(s=>s.k==='think'&&/Revisando la estructura/.test(s.t)&&!/\*\*/.test(s.t)),'y lo que está pensando, en corto y sin formato');
  ok(fs.readFileSync('/tmp/t7_vivo','utf8').includes('json=1'),'Codex se ejecuta con --json para poder verlo');
  ok(await until(()=>snap()&&snap().canSteer),'se puede corregir el rumbo mientras Codex trabaja');
  ok(await until(()=>{p.push();return snap()&&snap().live.length>0}),'el estado del chat también lleva los pasos (al reconectar se ven)');
  await p.handle({type:'steer',text:'mejor usa TypeScript'});
  ok(p.messages.some(m=>m.role==='user'&&m.kind==='steer'&&/TypeScript/.test(m.text)),'tu corrección aparece en el chat');
  await run;
  ok(await until(()=>fs.existsSync(PROJ+'/steer.txt')),'Codex sigue con tu corrección');
  const args=fs.readFileSync('/tmp/t7_steer','utf8');
  ok(/resume 0199aaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/.test(args),'retomando la misma sesión (no empieza de cero)');
  ok(/mejor usa TypeScript/.test(args),'con tu indicación');
  const res=p.messages.filter(m=>m.role==='result').pop();
  ok(res&&/con tu corrección/.test(res.text),'el resultado es el de la tarea corregida');
  ok(res.steps&&res.steps.some(s=>s.k==='read')&&res.steps.some(s=>s.k==='edit'&&s.t==='steer.txt'),'el resultado guarda lo que hizo, paso por paso');
  ok(res.summary&&res.summary.read===1&&res.summary.edit===1,'con un resumen (archivos leídos y editados)');
  ok(!snap().canSteer&&snap().live.length===0,'al terminar ya no hay pasos en vivo');
  // Sin Codex corriendo, la indicación va a la cola
  p.state='running';await p.steer('otra cosa');p.state='idle';
  ok(p.queue.some(q=>q.text==='otra cosa'),'si no se puede corregir en ese paso, la indicación queda en la cola');
  p.queue=[];
  ext.deactivate();
 }catch(e){ok(false,'excepción '+(e.stack||e))}
 setTimeout(()=>process.exit(),200);
})();
