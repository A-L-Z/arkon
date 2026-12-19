// 5.9: botón de Inicio y varios proyectos a la vez (cada uno en su ventana, trabajando en paralelo).
const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',windowsPollMs:150});
 vscode.env.appName='Arkon';vscode.StatusBarAlignment={Left:1,Right:2};
 const bar=[];vscode.window.createStatusBarItem=(id)=>{const it={id,show(){},hide(){},dispose(){}};bar.push(it);return it};
 vscode.ViewColumn={One:1};vscode.window.state={focused:true};
 const panels=[];vscode.window.createWebviewPanel=(id)=>{const posted=[];let h;const p={id,posted,visible:true,reveal(){},dispose(){p.disposed=true},onDidDispose(){return{dispose(){}}},webview:{cspSource:'x',html:'',asWebviewUri:u=>u,postMessage:m=>{posted.push(m);return Promise.resolve(true)},onDidReceiveMessage:f=>{h=f;return{dispose(){}}}},send:m=>h(m)};panels.push(p);return p};
 const infos=[];vscode.window.showInformationMessage=async(msg,...b)=>{infos.push(String(msg));return undefined};
 const PROJ=process.env.PROJ;
 vscode.workspace.workspaceFolders=[{name:'proj',uri:vscode.Uri.file(PROJ)}];
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};
 const STORE='/tmp/t7-v59-store';
 const ctx={subscriptions:[],secrets:{get:async()=>undefined,store:async()=>{},delete:async()=>{}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:STORE},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const html=sent.length?'' : '';
 try{
  await p.handle({type:'ready'});
  ok(bar.some(b=>b.id==='arkon.bar.home'),'botón de Inicio en la barra inferior del editor Arkon');
  const H=require(process.env.ARKON_ROOT+'/src/features/html.js');
  const page=H.prototype.html.call({},{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'})},vscode.Uri.file('/x'));
  ok(/id="homebtn"/.test(page),'y en el chat, junto al nombre del proyecto');
  await p.handle({type:'openHome'});
  ok(vscode._calls.some(c=>c[0]==='workbench.action.closeFolder'),'el botón de Inicio cierra el proyecto (sin tarea en curso)');
  await p.openHome(false);
  const home=panels.find(x=>x.id==='arkon.home');
  ok(home,'el Inicio también se puede abrir como pestaña');
  // Otra ventana trabajando en otro proyecto
  const dir=STORE+'/ventanas';fs.mkdirSync(dir,{recursive:true});
  const other={id:'otra',pid:process.ppid,project:'/tmp/credi',path:'/tmp/credi',name:'credi-mujer',state:'running',task:'agrega el formulario de pagos',updated:Date.now()};
  fs.writeFileSync(dir+'/otra.json',JSON.stringify(other));
  fs.writeFileSync(dir+'/vieja.json',JSON.stringify({...other,id:'vieja',updated:Date.now()-120000}));
  await home.send({type:'ready'});
  const d=home.posted.filter(m=>m.type==='home').pop();
  const o=d.open.find(w=>w.id==='otra');
  ok(o&&o.state==='running'&&/formulario de pagos/.test(o.task),'el Inicio muestra los proyectos abiertos en otras ventanas y qué están haciendo');
  ok(d.open.some(w=>w.self&&w.name==='proj'),'y el de esta ventana');
  ok(!fs.existsSync(dir+'/vieja.json')&&!d.open.some(w=>w.id==='vieja'),'las ventanas que ya se cerraron se limpian solas');
  // Abrir otro proyecto desde el Inicio: en otra ventana, para que este siga trabajando
  fs.mkdirSync('/tmp/t7-v59-otro',{recursive:true});
  await home.send({type:'openLocal',path:'/tmp/t7-v59-otro'});
  const call=vscode._calls.filter(c=>c[0]==='vscode.openFolder').pop();
  ok(call&&call[2]&&call[2].forceNewWindow===false,'abrir otro proyecto sin tarea en curso lo hace en la misma ventana');
  p.state='running';
  await home.send({type:'openLocal',path:'/tmp/t7-v59-otro'});
  const callBusy=vscode._calls.filter(c=>c[0]==='vscode.openFolder').pop();
  ok(callBusy[2].forceNewWindow===true,'sin motor y con una tarea en curso, se abre en otra ventana para no detenerla');
  p.state='idle';
  await home.send({type:'openRepo',full:'A-L-Z/web',mode:'online'});
  const call2=vscode._calls.filter(c=>c[0]==='vscode.openFolder').pop();
  ok(call2[1].scheme==='arkon-gh'&&call2[2].forceNewWindow===false,'también los proyectos en línea');
  // "Ir" a la otra ventana
  await home.send({type:'focus',id:'otra'});
  const call3=vscode._calls.filter(c=>c[0]==='vscode.openFolder').pop();
  ok(call3[1].fsPath==='/tmp/credi'&&call3[2].forceNewWindow===true,'«Ir» lleva a la ventana de ese proyecto');
  // La otra ventana termina → esta avisa (la que estás viendo)
  await new Promise(r=>setTimeout(r,400));
  fs.writeFileSync(dir+'/otra.json',JSON.stringify({...other,state:'idle',task:'',updated:Date.now(),outcome:{outcome:'done',task:'agrega el formulario de pagos',at:Date.now()}}));
  await new Promise(r=>setTimeout(r,500));
  ok(infos.some(i=>/credi-mujer terminó/.test(i)&&/formulario de pagos/.test(i)),'cuando otro proyecto termina, la ventana que estás viendo te avisa');
  const before=infos.length;await new Promise(r=>setTimeout(r,400));
  ok(infos.length===before,'y avisa una sola vez');
  // Esta ventana anota su estado
  const mine=fs.readdirSync(dir).map(f=>JSON.parse(fs.readFileSync(dir+'/'+f,'utf8'))).find(w=>w.pid===process.pid);
  ok(mine&&mine.path===PROJ&&mine.state==='idle','esta ventana anota su proyecto y su estado');
  ext.deactivate();
  ok(!fs.readdirSync(dir).some(f=>JSON.parse(fs.readFileSync(dir+'/'+f,'utf8')).pid===process.pid),'al cerrar la ventana se borra su registro');
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 process.exit();
})();
