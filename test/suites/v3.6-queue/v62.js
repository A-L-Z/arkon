// 6.1: editar una tarea de la cola, reportar un problema y piezas nuevas del chat.
const Module=require('module');const path=require('path');const fs=require('fs');const os=require('os');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'direct',smallTaskAgent:'codex'});
 const PROJ=process.env.PROJ;
  if(!vscode.Uri.parse)vscode.Uri.parse=s=>({toString:()=>String(s)});
 let input='Codex se quedó trabajando en /home/'+os.userInfo().username+'/algo';
 vscode.window.showInputBox=async()=>input;
 let infoAnswer='Abrir en GitHub';const infos=[];
 vscode.window.showInformationMessage=async(m,...b)=>{infos.push(String(m));return b.includes(infoAnswer)?infoAnswer:undefined};
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};
 const ctx={subscriptions:[],secrets:{get:async()=>undefined,store:async()=>{},delete:async()=>{}},workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v62-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];const view={visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'res:'+u.fsPath}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})};
 p.resolveWebviewView(view);
 try{
  await p.handle({type:'ready'});
  ok(/diagram\.js/.test(view.webview.html)&&/id="findbar"/.test(view.webview.html)&&/id="findbtn"/.test(view.webview.html),'el chat trae los diagramas y el buscador');
  ok(/id="steer"/.test(view.webview.html),'y el botón «Corregir ahora»');
  // Editar una tarea de la cola
  p.state='running';
  p.attachments=[{id:'a1',name:'foto.png',path:'/tmp/foto.png',kind:'image',size:10}];
  await p.handle({type:'task',text:'agrega el pie de página con el año'});
  ok(p.queue.length===1&&p.attachments.length===0,'con una tarea en curso, la nueva va a la cola (con su adjunto)');
  const snap=sent.filter(m=>m.type==='snapshot').pop();
  ok(snap.queue[0].text==='agrega el pie de página con el año','la cola se ve en el chat');
  await p.handle({type:'queueEdit',id:p.queue[0].id});
  ok(p.queue.length===0,'«Editar» la saca de la cola');
  const si=sent.filter(m=>m.type==='setInput').pop();
  ok(si&&si.text==='agrega el pie de página con el año','y la regresa al cuadro de texto para editarla');
  ok(p.attachments.length===1&&p.attachments[0].name==='foto.png','con sus adjuntos');
  p.state='idle';p.attachments=[];
  // Reportar un problema
  p.messages.push({id:'e1',role:'system',kind:'error',text:'Codex terminó con error',prefix:'Codex',raw:'falló leyendo '+os.homedir()+'/.codex/config con token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',at:new Date().toISOString()});
  await p.handle({type:'reportIssue',msgId:'e1'});
  const doc=String(global.lastDoc||'');
  ok(/## Qué pasó/.test(doc)&&/## Entorno/.test(doc),'se abre el informe para que lo revises antes de enviarlo');
  ok(/Codex terminó con error/.test(doc),'incluye el error');
  ok(!doc.includes(os.homedir())&&!doc.includes(os.userInfo().username)&&!/ghp_/.test(doc),'sin tu carpeta, tu usuario ni tus claves');
  ok(vscode._clip===doc,'el informe queda copiado para pegarlo en GitHub');
  ok(/^https:\/\/github\.com\/A-L-Z\/arkon\/issues\/new\?/.test(String(vscode._ext)),'y se abre la página para crear el reporte');
  ok(infos.some(i=>/Nada se envía/.test(i)),'Arkon avisa que nada se envía hasta que tú lo publiques');
  vscode._ext=null;input=undefined;
  await p.handle({type:'reportIssue'});
  ok(!vscode._ext,'si cancelas, no pasa nada');
  ext.deactivate();
 }catch(e){ok(false,'excepción '+(e.stack||e))}
 setTimeout(()=>process.exit(),100);
})();
