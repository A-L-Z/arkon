// A la par con GitHub: barra en el chat, Inicio y acciones Traer / Enviar con un remoto de prueba.
const Module=require('module');const path=require('path');const fs=require('fs');const {execFileSync}=require('child_process');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const vscode=require('vscode');Object.assign(vscode._conf,{verifyCommand:'off'});
vscode.env.appName='Visual Studio Code';
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const ws={};const gs={'arkon.setupShown':true};
const ctx={subscriptions:[],workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-sync-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'vw:'+u.fsPath}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const snap=()=>sent.filter(m=>m.type==='snapshot').pop();
const P=process.env.PROJ, g=(cwd,...a)=>execFileSync('git',a,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const wait=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await p.handle({type:'ready'});
 await p.syncRefresh(false);
 ok(snap().sync && snap().sync.state==='local' && !snap().sync.remote,'proyecto sin GitHub: la barra ofrece subirlo');
 await p.handle({type:'sync',what:'hide'});
 ok(snap().sync.hidden,'se puede ocultar el aviso en este proyecto');
 // Remoto de prueba (como si ya estuviera en GitHub)
 const bare='/tmp/t7-sync-bare.git';fs.rmSync(bare,{recursive:true,force:true});
 g('/tmp','init','-q','--bare','-b','main',bare);g(P,'remote','add','origin','file://'+bare);g(P,'push','-q','-u','origin','main');
 await p.syncRefresh(true);
 ok(snap().sync.state==='synced','con el remoto: al día con GitHub');
 const other='/tmp/t7-sync-other';fs.rmSync(other,{recursive:true,force:true});g('/tmp','clone','-q','file://'+bare,other);
 g(other,'config','user.email','o@o');g(other,'config','user.name','O');
 fs.writeFileSync(other+'/nuevo.txt','x');g(other,'add','-A');g(other,'commit','-qm','remoto');g(other,'push','-q');
 await p.syncRefresh(true);
 ok(snap().sync.state==='behind' && snap().sync.behind===1,'detecta que GitHub tiene un cambio nuevo');
 await p.handle({type:'sync',what:'pull'});
 ok(fs.existsSync(P+'/nuevo.txt') && snap().sync.state==='synced','Traer cambios: queda al día');
 fs.writeFileSync(P+'/local.txt','y');g(P,'add','-A');g(P,'commit','-qm','local');
 await p.syncRefresh(false);
 ok(snap().sync.state==='ahead' && snap().sync.ahead===1,'detecta un commit por enviar');
 await p.handle({type:'sync',what:'push'});
 ok(g(bare,'log','-1','--format=%s','main')==='local' && snap().sync.state==='synced','Enviar: el commit llega al remoto');
 await p.handle({type:'sync',what:'auto-on'});
 ok(snap().sync.auto && gs['arkon.autoSync'][P],'«Siempre a la par» se guarda por proyecto');
 g(other,'pull','-q');fs.writeFileSync(other+'/otro.txt','z');g(other,'add','-A');g(other,'commit','-qm','remoto2');g(other,'push','-q');
 await p.syncRefresh(true);await wait(300);
 ok(fs.existsSync(P+'/otro.txt') && snap().sync.state==='synced','siempre a la par: trae lo nuevo solo');
 // Inicio
 p.homeSyncCache().clear();
 p.homeSyncOf(P);await wait(1500);
 const v=p.homeSyncView(P);
 ok(v && v.state==='synced' && v.auto,'el Inicio muestra el estado de cada proyecto');
 process.exit();
})().catch(e=>{console.log('FAIL '+e.stack);process.exit(1)});
