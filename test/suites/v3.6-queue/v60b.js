// 6.0: una pregunta del motor sin ventana espera a que vuelvas; el Inicio lo muestra.
const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
delete process.env.ARKON_NO_MOTOR;
process.env.ARKON_MOTOR_IDLE_MS='1500';
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=15000)=>{const t=Date.now();while(Date.now()-t<ms){try{if(await f())return true}catch{}await sleep(100)}return false};
(async()=>{
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'direct',smallTaskAgent:'codex',windowsPollMs:150});
 vscode.env.appName='Arkon';vscode.StatusBarAlignment={Left:1,Right:2};vscode.ViewColumn={One:1};
 vscode.window.createStatusBarItem=()=>({show(){},hide(){},dispose(){}});vscode.window.state={focused:true};
 vscode.window.createWebviewPanel=()=>({reveal(){},dispose(){},onDidDispose(){return{dispose(){}}},webview:{postMessage:async()=>true,onDidReceiveMessage:()=>({dispose(){}}),asWebviewUri:u=>u}});
 const infos=[];vscode.window.showInformationMessage=async(msg,...b)=>{infos.push({msg:String(msg),b});return undefined};
 let answer=null;const asked=[];
 vscode.window.showWarningMessage=(msg,...b)=>{asked.push(String(msg));return answer?Promise.resolve(answer(msg,b)):new Promise(()=>{})};
 const PROJ=process.env.PROJ;
 const STORE='/tmp/t7-v60b-store';
 // Un conector para poder quitarlo (la confirmación es la pregunta)
 fs.mkdirSync(PROJ+'/.codex',{recursive:true});
 const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};
 const mkctx=()=>({subscriptions:[],secrets:{get:async()=>undefined,store:async()=>{},delete:async()=>{}},workspaceState:{get:(k,d)=>d,update:async()=>{},keys:()=>[]},
  globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v},keys:()=>Object.keys(gs)},globalStorageUri:{fsPath:STORE},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)});
 const P=require(process.env.ARKON_ROOT+'/src/motor/protocol.js');
 const {MotorClient}=require(process.env.ARKON_ROOT+'/src/motor/client.js');
 const {Arkon}=require(process.env.ARKON_ROOT+'/src/arkon.js');
 const hash=P.projectHash(PROJ);
 const mkview=()=>{const posted=[];let h;return{visible:true,posted,webview:{cspSource:'x',options:{},html:'',asWebviewUri:u=>({toString:()=>'r:'+u.fsPath}),postMessage:m=>{posted.push(m);return Promise.resolve(true)},onDidReceiveMessage:f=>{h=f;return{dispose(){}}}},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}}),send:m=>h(m)}};
 vscode.workspace.workspaceFolders=[{name:'proj',uri:vscode.Uri.file(PROJ)}];
 const open=async()=>{const ctx=mkctx();const pv=new Arkon(ctx,{passive:true});const c=new MotorClient(ctx,pv,PROJ);const v=mkview();c.resolveWebviewView(v);const okc=await c.start();return {c,v,pv,okc}};
 let w1;
 try{
  w1=await open();
  ok(w1.okc,'la ventana se conecta al motor');
  // Imágenes del chat: el motor manda rutas y la ventana las convierte
  w1.c.toView({type:'x',img:'arkon-local:/tmp/foto.png',list:['arkon-local:/a/b.png','nada']});
  const conv=w1.v.posted.find(m=>m.type==='x');
  ok(conv.img==='r:/tmp/foto.png'&&conv.list[0]==='r:/a/b.png'&&conv.list[1]==='nada','las imágenes del chat se convierten a direcciones del panel');
  // Una pregunta que nadie contesta y la ventana se cierra
  w1.v.send({type:'connectorRemove',name:'mi-conector'});
  ok(await until(()=>asked.some(a=>/mi-conector/.test(a))),'el motor hace la pregunta en la ventana');
  w1.c.dispose();w1.pv.closed=true;w1.pv.windows.remove();
  ok(await until(()=>{const w=P.readJson(path.join(STORE,'ventanas','motor-'+hash+'.json'));return w&&!w.attached&&/mi-conector/.test(w.needs)}),'sin ventana, la pregunta queda esperando y el Inicio lo sabe');
  const info=P.readJson(P.infoFile(STORE,hash));
  await sleep(2500);
  ok(P.alive(info.pid),'el motor no se apaga mientras espera tu respuesta');
  // El Inicio de otra ventana
  vscode.workspace.workspaceFolders=[];
  const home=new Arkon(mkctx());
  const hd=await home.homeData();
  const e=hd.open.find(x=>x.path===PROJ);
  ok(e&&/mi-conector/.test(e.needs)&&e.background,'el Inicio muestra «Necesita tu respuesta» con la pregunta');
  // Aviso en la ventana que estás viendo
  home.windowsWatch();
  await sleep(400);
  // (el primer vistazo no avisa; una pregunta nueva sí)
  ok(!infos.some(i=>/necesita tu respuesta/.test(i.msg)),'no avisa de lo que ya estaba al abrir el Inicio');
  clearInterval(home._winTimer);
  // Volver al proyecto: la pregunta aparece otra vez y se contesta
  vscode.workspace.workspaceFolders=[{name:'proj',uri:vscode.Uri.file(PROJ)}];
  asked.length=0;answer=(m,b)=>b.find(x=>x==='Quitar');
  const w2=await open();
  ok(await until(()=>asked.some(a=>/mi-conector/.test(a))),'al volver, la pregunta pendiente aparece de nuevo');
  ok(await until(()=>{const w=P.readJson(path.join(STORE,'ventanas','motor-'+hash+'.json'));return w&&!w.needs}),'al contestarla, deja de estar pendiente');
  // Abrir el mismo proyecto en otra ventana: esa toma el control; al enfocar la primera, lo recupera
  const w3=await open();
  ok(await until(()=>w2.c.kicked),'la segunda ventana toma el control del proyecto');
  vscode._fire('ws',{focused:true});
  ok(await until(()=>w2.c.connected&&w3.c.kicked),'al volver a la primera ventana, la recupera');
  w2.c.dispose();w3.c.dispose();
  ok(await until(()=>!P.alive(info.pid),12000),'sin ventanas y sin nada pendiente, el motor se apaga');
 }catch(e){ok(false,'excepción '+(e.stack||e))}
 try{const i=P.readJson(P.infoFile(STORE,hash));if(i&&i.pid)process.kill(i.pid,'SIGTERM')}catch{}
 setTimeout(()=>process.exit(),300);
})();
