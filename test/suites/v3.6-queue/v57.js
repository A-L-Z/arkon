// 5.7: Inicio de Arkon: saludo con tu nombre, proyectos locales y de GitHub, y abrir con un clic.
const Module=require('module');const path=require('path');const fs=require('fs');const http=require('http');const {execSync}=require('child_process');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const TOKEN='tok_123456789012345678901';
// Carpeta personal de prueba con ~/Proyectos/tienda (clonado de GitHub) y ~/Proyectos/notas (solo local)
const HOME=path.resolve('/tmp/t7-v57-home');process.env.HOME=HOME;
const SH_HOME='/tmp/t7-v57-home';
execSync(`mkdir -p ${SH_HOME}/Proyectos/tienda ${SH_HOME}/Proyectos/notas ${SH_HOME}/Proyectos/sin-git && cd ${SH_HOME}/Proyectos/tienda && git init -q && git remote add origin git@github.com:A-L-Z/tienda.git && cd ../notas && git init -q`);
const srv=http.createServer((req,res)=>{let b='';req.on('data',d=>b+=d);req.on('end',()=>{
  if(req.headers.authorization!=='Bearer '+TOKEN){res.statusCode=401;return res.end('{"message":"Bad credentials"}')}
  if(req.url==='/user')return res.end(JSON.stringify({login:'A-L-Z',name:'Alejandro López Zacarias'}));
  if(req.url.startsWith('/user/repos'))return res.end(JSON.stringify([{full_name:'A-L-Z/tienda',name:'tienda',owner:{login:'A-L-Z',type:'User'},private:true,default_branch:'main',permissions:{push:true}},{full_name:'A-L-Z/arkon',name:'arkon',owner:{login:'A-L-Z',type:'User'},private:false,default_branch:'main',permissions:{push:true}},{full_name:'empresa/api',name:'api',owner:{login:'empresa',type:'Organization'},private:true,default_branch:'main',permissions:{push:false}}]));
  res.statusCode=404;res.end('{}');});});
srv.listen(0,'127.0.0.1',async()=>{
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',githubApiUrl:'http://127.0.0.1:'+srv.address().port});
 vscode.env.appName='Arkon';
 vscode.StatusBarAlignment={Left:1,Right:2};
 if(!vscode.window.createStatusBarItem)vscode.window.createStatusBarItem=()=>({show(){},hide(){},dispose(){}});
 vscode.workspace.workspaceFolders=undefined;
 const panels=[];vscode.ViewColumn={One:1,Active:-1};
 vscode.window.createWebviewPanel=(id,title)=>{const posted=[];let handler=null;const p={id,title,posted,reveal(){p.revealed=true},onDidDispose(){return{dispose(){}}},webview:{cspSource:'x',html:'',asWebviewUri:u=>u,postMessage:m=>{posted.push(m);return Promise.resolve(true)},onDidReceiveMessage:f=>{handler=f;return{dispose(){}}}},send:m=>handler(m)};panels.push(p);return p};
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true,'arkon.welcomeDone':true,'arkon.gh.method':'token'};const secrets={'arkon.github.token':TOKEN};
 const ctx={subscriptions:[],secrets:{get:async k=>secrets[k],store:async(k,v)=>{secrets[k]=v},delete:async k=>{delete secrets[k]}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v57-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const HomeFeature=require(process.env.ARKON_ROOT+'/src/features/home.js');
 try{
  const g=HomeFeature.greeting;
  ok(g(new Date(2026,0,1,8))==='Buenos días'&&g(new Date(2026,0,1,15))==='Buenas tardes'&&g(new Date(2026,0,1,22))==='Buenas noches'&&g(new Date(2026,0,1,3))==='Buenas noches','saludo según la hora');
  ok(g(new Date(2026,0,1,8),true)==='Good morning','y en inglés');
  // Al arrancar el editor Arkon sin proyecto, aparece el inicio
  await new Promise(r=>setTimeout(r,1200));
  const home=panels.find(x=>x.id==='arkon.home');
  ok(home,'el editor Arkon abre el Inicio al arrancar sin proyecto');
  ok(vscode._conf.startupEditor==='none','y apaga la bienvenida genérica de VSCodium');
  ok(vscode._calls.some(c=>c[0]==='workbench.action.closeSidebar'),'en pantalla completa (sin barras laterales)');
  ok(/media[\\/]home\.js/.test(home.webview.html)&&/script-src 'nonce-/.test(home.webview.html)&&!/unsafe-inline/.test(home.webview.html),'página con política de seguridad estricta');
  await home.send({type:'ready'});
  const d=home.posted.filter(m=>m.type==='home').pop();
  ok(d&&d.name==='Alejandro'&&d.user==='A-L-Z'&&/^Buen/.test(d.greeting),'saluda con tu nombre de GitHub y tu usuario: '+(d&&d.greeting+', '+d.name+' @'+d.user));
  const names=d.local.map(x=>x.name);
  ok(names.includes('tienda')&&names.includes('notas')&&!names.includes('sin-git'),'proyectos locales: las carpetas con git en ~/Proyectos');
  ok(d.local.find(x=>x.name==='tienda').github==='A-L-Z/tienda'&&d.local.find(x=>x.name==='tienda').home.replace(/\\/g,'/')==='~/Proyectos/tienda','reconoce de qué repo de GitHub es cada uno');
  ok(d.repos.length===3&&d.repos.find(r=>r.full==='empresa/api').canPush===false,'repos de GitHub, también los de la empresa');
  ok(d.repos.find(r=>r.full==='A-L-Z/tienda').local===path.join(HOME,'Proyectos','tienda'),'si ya lo clonaste, el repo se abre desde tu copia');
  ok(!JSON.stringify(home.posted).includes(TOKEN),'el token nunca llega a la página');
  // Abrir un proyecto local
  await home.send({type:'openLocal',path:path.join(HOME,'Proyectos','notas')});
  const open1=vscode._calls.filter(c=>c[0]==='vscode.openFolder').pop();
  ok(open1&&open1[1].fsPath===path.join(HOME,'Proyectos','notas'),'clic en un proyecto local lo abre con el chat y todo');
  ok(gs['arkon.recentProjects'][0].path===path.join(HOME,'Proyectos','notas'),'y queda primero en recientes');
  // Abrir un repo en línea
  await home.send({type:'openRepo',full:'A-L-Z/arkon',mode:'online'});
  const open2=vscode._calls.filter(c=>c[0]==='vscode.openFolder').pop();
  ok(open2&&open2[1].scheme==='arkon-gh'&&open2[1].path==='/A-L-Z/arkon','un repo de GitHub se abre en línea');
  // Sin sesión de GitHub: usa el nombre del usuario de la computadora
  await p.githubSignOut();
  await home.send({type:'ready'});
  const d2=home.posted.filter(m=>m.type==='home').pop();
  ok(d2.signedIn===false&&d2.name&&d2.user==='','sin GitHub saluda con el nombre de la computadora ('+d2.name+') y ofrece conectar');
  // Con un proyecto abierto no aparece solo; en VS Code tampoco
  panels.length=0;vscode.workspace.workspaceFolders=[{name:'x',uri:vscode.Uri.file(path.join(HOME,'Proyectos','notas'))}];
  await p.homeOnStartup();
  ok(!panels.length,'con un proyecto abierto no se interpone');
  vscode.workspace.workspaceFolders=undefined;vscode.env.appName='Visual Studio Code';
  await p.homeOnStartup();
  ok(!panels.length,'en VS Code no aparece solo (se abre con «Arkon: Inicio»)');
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 srv.close();process.exit();
});
