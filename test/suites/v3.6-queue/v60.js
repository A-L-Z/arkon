// 6.0: motor en segundo plano. Las tareas siguen aunque cierres el proyecto; el Inicio muestra qué hace cada uno.
const Module=require('module');const path=require('path');const fs=require('fs');const net=require('net');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
delete process.env.ARKON_NO_MOTOR;
process.env.ARKON_MOTOR_IDLE_MS='1500';
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=15000)=>{const t=Date.now();while(Date.now()-t<ms){try{if(await f())return true}catch{}await sleep(100)}return false};
(async()=>{
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'direct',smallTaskAgent:'codex',windowsPollMs:200});
 vscode.env.appName='Arkon';vscode.env.language='es';vscode.StatusBarAlignment={Left:1,Right:2};vscode.ViewColumn={One:1,Active:-1};
 vscode.window.createStatusBarItem=()=>({show(){},hide(){},dispose(){}});vscode.window.state={focused:true};
 const panels=[];vscode.window.createWebviewPanel=(id)=>{const posted=[];let h;const p={id,posted,visible:true,reveal(){},dispose(){p.disposed=true},onDidDispose(){return{dispose(){}}},webview:{cspSource:'x',html:'',asWebviewUri:u=>u,postMessage:m=>{posted.push(m);return Promise.resolve(true)},onDidReceiveMessage:f=>{h=f;return{dispose(){}}}},send:m=>h(m)};panels.push(p);return p};
 const infos=[];vscode.window.showInformationMessage=async(msg,...b)=>{infos.push(String(msg));return undefined};
 const warns=[];vscode.window.showWarningMessage=async(msg,...b)=>{warns.push({msg:String(msg),b});return global.warnAnswer?global.warnAnswer(msg,b):undefined};
 const PROJ=process.env.PROJ;
 vscode.workspace.workspaceFolders=[{name:'proj',uri:vscode.Uri.file(PROJ)}];
 const STORE='/tmp/t7-v60-store';
 const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};
 const mkctx=()=>({subscriptions:[],secrets:{get:async k=>k==='arkon.key.gemini'?'clave-secreta-123':undefined,store:async()=>{},delete:async()=>{}},
  workspaceState:{get:(k,d)=>d,update:async()=>{},keys:()=>[]},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v},keys:()=>Object.keys(gs)},
  globalStorageUri:{fsPath:STORE},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)});
 let chat;vscode.window.registerWebviewViewProvider=(id,x)=>{chat=x;return{dispose(){}}};
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const P=require(process.env.ARKON_ROOT+'/src/motor/protocol.js');
 const hash=P.projectHash(PROJ);
 const mkview=()=>{const posted=[];let h;const v={visible:true,posted,webview:{cspSource:'x',options:{},html:'',asWebviewUri:u=>({toString:()=>'vscode-resource:'+u.fsPath}),postMessage:m=>{posted.push(m);return Promise.resolve(true)},onDidReceiveMessage:f=>{h=f;return{dispose(){}}}},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}}),send:m=>h(m)};return v};
 const snap=v=>v.posted.filter(m=>m.type==='snapshot').pop();
 let ctx=mkctx();
 const close=()=>{ext.deactivate();for(const d of ctx.subscriptions){try{d.dispose()}catch{}}};
 try{
  ext.activate(ctx);
  const view=mkview();chat.resolveWebviewView(view);
  ok(/<html/i.test(view.webview.html),'el panel del chat se dibuja en la ventana');
  const info=()=>P.readJson(P.infoFile(STORE,hash));
  ok(await until(()=>info()&&P.alive(info().pid)),'al abrir el proyecto arranca su motor (un proceso aparte)');
  const pid=info().pid;
  ok(pid!==process.pid,'el motor no es el proceso de la ventana');
  ok(await until(()=>snap(view)&&snap(view).motor===true),'el chat se conecta al motor y recibe su estado');
  // Seguridad: permisos y llave
  if(process.platform!=='win32'){
   const st=fs.statSync(info().socket);ok((st.mode&0o077)===0,'el socket del motor es solo para ti');
   ok((fs.statSync(path.dirname(info().socket)).mode&0o077)===0,'y su carpeta también (0700)');
   ok((fs.statSync(P.infoFile(STORE,hash)).mode&0o077)===0,'la llave de conexión está en un archivo solo para ti (0600)');
  }
  const rejected=await new Promise(res=>{const s=net.connect(info().socket);let got='';s.on('data',d=>got+=d);s.on('connect',()=>s.write(JSON.stringify({t:'hello',token:'llave-falsa'})+'\n'));s.on('close',()=>res(!/welcome/.test(got)));setTimeout(()=>{s.destroy();res(false)},3000)});
  ok(rejected,'una conexión con una llave incorrecta se rechaza');
  const logTxt=()=>{try{return fs.readFileSync(path.join(STORE,'motor',hash+'.log'),'utf8')}catch{return ''}};
  ok(!/clave-secreta-123/.test(logTxt())&&!fs.readdirSync(path.join(STORE,'motor')).some(f=>/clave-secreta-123/.test(fs.readFileSync(path.join(STORE,'motor',f),'utf8'))),'las claves de API no se escriben en disco');
  // Una tarea larga
  view.send({type:'task',text:'MOTOR LENTA: crea motor.txt'});
  ok(await until(()=>snap(view).state==='running'),'la tarea empieza en el motor');
  ok(await until(()=>{const w=P.readJson(path.join(STORE,'ventanas','motor-'+hash+'.json'));return w&&w.state==='running'&&w.engine}),'el motor publica que está trabajando (para el Inicio)');
  // Cerrar el proyecto (la ventana se va): el motor sigue
  close();
  await sleep(300);
  ok(P.alive(pid),'al cerrar el proyecto, el motor sigue vivo');
  ok(await until(()=>{const w=P.readJson(path.join(STORE,'ventanas','motor-'+hash+'.json'));return w&&w.attached===false&&w.state==='running'}),'y sigue trabajando sin ventana');
  // El Inicio (ventana vacía) muestra el proyecto en segundo plano
  vscode.workspace.workspaceFolders=[];
  ctx=mkctx();ext.activate(ctx);
  const homeCalls=()=>vscode._calls.length;
  const Home=require(process.env.ARKON_ROOT+'/src/arkon.js').Arkon;
  const h=new Home(mkctx());
  const hd=await h.homeData();
  const bg=hd.open.find(w=>w.path===PROJ);
  if(!(bg&&bg.background&&bg.state==='running'))console.log('DEBUG',JSON.stringify(hd.open));
  ok(bg&&bg.background&&bg.state==='running'&&/MOTOR LENTA/.test(bg.task),'el Inicio muestra «Trabajando» en el proyecto cerrado, en segundo plano');
  ok(await until(()=>fs.existsSync(path.join(PROJ,'motor.txt')),15000),'la tarea termina aunque el proyecto esté cerrado');
  ok(await until(()=>{const d=P.readJson(path.join(STORE,'motor',hash+'.terminado.json'));return d&&d.outcome&&!d.seen}),'queda anotado que terminó (aunque no la estés viendo)');
  ok(await until(()=>!P.alive(pid),12000),'sin trabajo y sin ventana, el motor se apaga solo');
  ok(!fs.existsSync(P.infoFile(STORE,hash)),'y borra su llave de conexión');
  const hd2=await h.homeData();
  const fin=hd2.open.find(w=>w.path===PROJ);
  ok(fin&&fin.finished&&/MOTOR LENTA/.test(fin.task),'el Inicio muestra «Terminó» con la tarea');
  // Abrir el proyecto desde el Inicio: en la misma ventana
  vscode._calls.length=0;
  await h.homeHandle({type:'openLocal',path:PROJ});
  const oc=vscode._calls.find(c=>c[0]==='vscode.openFolder');
  ok(oc&&oc[2]&&oc[2].forceNewWindow===false,'abrir un proyecto desde el Inicio lo hace en la misma ventana');
  close();
  // Volver a abrir el proyecto: se ve lo que pasó
  vscode.workspace.workspaceFolders=[{name:'proj',uri:vscode.Uri.file(PROJ)}];
  ctx=mkctx();ext.activate(ctx);
  const view2=mkview();chat.resolveWebviewView(view2);
  ok(await until(()=>snap(view2)&&snap(view2).messages.some(m=>m.role==='result'&&/tarea del motor/.test(m.text))),'al volver al proyecto, el chat muestra el resultado de lo que hizo mientras no estabas');
  ok(await until(()=>{const d=P.readJson(path.join(STORE,'motor',hash+'.terminado.json'));return d&&d.seen}),'y ya no aparece como pendiente de ver en el Inicio');
  // El motor se cae: la ventana lo arranca otra vez y sigue conectada
  const pid2=info().pid;process.kill(pid2,'SIGKILL');
  ok(await until(()=>info()&&info().pid!==pid2&&P.alive(info().pid),15000),'si el motor se cae, la ventana lo vuelve a arrancar');
  const n=view2.posted.length;view2.send({type:'ready'});
  ok(await until(()=>view2.posted.slice(n).some(m=>m.type==='snapshot'&&m.messages.some(x=>/tarea del motor/.test(x.text)))),'y el chat sigue igual');
  // Botón de Inicio: guarda todo y cierra el proyecto en esta ventana
  vscode._calls.length=0;
  await vscode.commands.executeCommand; // (el comando real se registra en el editor)
  const prov=require(process.env.ARKON_ROOT+'/src/arkon.js');
  view2.send({type:'openHome'});
  ok(await until(()=>vscode._calls.some(c=>c[0]==='workbench.action.closeFolder')),'el botón de Inicio cierra el proyecto en esta ventana');
  const iSave=vscode._calls.findIndex(c=>c[0]==='workbench.action.files.saveAll'),iClose=vscode._calls.findIndex(c=>c[0]==='workbench.action.closeFolder');
  ok(iSave>=0&&iSave<iClose,'antes guarda todos los archivos');
  ok(gs['arkon.homeNext']>0,'y al abrirse la ventana vacía muestra el Inicio');
  // Otra ventana abre el mismo proyecto: toma el control
  const ctxB=mkctx();const C=require(process.env.ARKON_ROOT+'/src/motor/client.js').MotorClient;
  const passive=new Home(ctxB,{passive:true});
  const cB=new C(ctxB,passive,PROJ);
  ok(await cB.start(),'una segunda ventana puede conectarse al mismo proyecto');
  ok(await until(()=>view2.posted.some(m=>m.type==='progress'&&/otra ventana/.test(m.text))),'la primera avisa que el proyecto se abrió en otra ventana');
  cB.dispose();
  close();
 }catch(e){ok(false,'excepción '+(e.stack||e))}
 // Limpieza: que no quede ningún motor vivo
 try{const i=P.readJson(P.infoFile(STORE,hash));if(i&&i.pid)process.kill(i.pid,'SIGTERM')}catch{}
 setTimeout(()=>process.exit(),300);
})();
