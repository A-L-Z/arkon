// 5.3: Escudo, versiones, diseño y Proyectos de GitHub (con GitHub y OSV simulados).
const Module=require('module');const path=require('path');const fs=require('fs');const http=require('http');const crypto=require('crypto');const {execSync}=require('child_process');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const sha=b=>crypto.createHash('sha1').update(b).digest('hex');
const TOKEN='tok_123456789012345678901';
// ---- GitHub simulado (API) + repositorio git local como origen de las copias
const files={'README.md':'Hola\n','src/app.js':'const a = 1;\n'};
const blobs={},trees={},commits={};
const mkTree=map=>{for(const c of Object.values(map))blobs[sha(c)]=c;const t=sha(JSON.stringify(map));trees[t]=map;return t};
const c0='c'.repeat(40);commits[c0]={tree:mkTree(files)};const refs={main:c0};let pulls=0;
// ---- OSV simulado
const osvSeen=[];
const srv=http.createServer((req,res)=>{let b='';req.on('data',d=>b+=d);req.on('end',()=>{
  const j=b?JSON.parse(b):null;const send=(c,o)=>{res.statusCode=c;res.end(JSON.stringify(o))};let m;
  if(req.url==='/v1/querybatch'){osvSeen.push(b);return send(200,{results:j.queries.map(q=>q.package.name==='lodash'?{vulns:[{id:'GHSA-test'}]}:{})})}
  if(req.url.startsWith('/v1/vulns/'))return send(200,{summary:'Prototype pollution',database_specific:{severity:'HIGH'},affected:[{ranges:[{events:[{fixed:'4.17.21'}]}]}]});
  if(req.headers.authorization!=='Bearer '+TOKEN)return send(401,{message:'Bad credentials'});
  if(req.url==='/user')return send(200,{login:'A-L-Z'});
  if(req.url.startsWith('/user/repos'))return send(200,[{full_name:'A-L-Z/web',name:'web',owner:{login:'A-L-Z',type:'User'},private:true,default_branch:'main',permissions:{push:true},pushed_at:new Date().toISOString(),description:'Sitio'},{full_name:'empresa/api',name:'api',owner:{login:'empresa',type:'Organization'},private:true,default_branch:'main',permissions:{push:false}}]);
  if((m=/\/git\/ref\/heads\/(.+)$/.exec(req.url)))return refs[m[1]]?send(200,{object:{sha:refs[m[1]]}}):send(404,{message:'Not Found'});
  if((m=/\/git\/commits\/(\w+)$/.exec(req.url)))return send(200,{tree:{sha:commits[m[1]].tree}});
  if((m=/\/git\/trees\/(\w+)\?recursive=1$/.exec(req.url)))return send(200,{tree:Object.entries(trees[m[1]]).map(([p,c])=>({path:p,type:'blob',sha:sha(c),size:c.length,mode:'100644'}))});
  if((m=/\/git\/blobs\/(\w+)$/.exec(req.url))&&req.method==='GET')return send(200,{content:Buffer.from(blobs[m[1]]).toString('base64'),encoding:'base64'});
  if(req.url.endsWith('/git/blobs')){const c=Buffer.from(j.content,'base64').toString();blobs[sha(c)]=c;return send(201,{sha:sha(c)})}
  if(req.url.endsWith('/git/trees')){const map={...trees[j.base_tree]};for(const e of j.tree){if(e.sha===null)delete map[e.path];else map[e.path]=blobs[e.sha]}return send(201,{sha:mkTree(map)})}
  if(req.url.endsWith('/git/commits')){const s=sha(JSON.stringify(j));commits[s]={tree:j.tree,parents:j.parents,message:j.message};return send(201,{sha:s})}
  if((m=/\/git\/refs\/heads\/(.+)$/.exec(req.url))){refs[m[1]]=j.sha;return send(200,{})}
  if(req.url.endsWith('/git/refs')){refs[j.ref.replace('refs/heads/','')]=j.sha;return send(201,{})}
  if(req.url.endsWith('/pulls')){pulls++;return send(201,{html_url:'https://github.com/A-L-Z/web/pull/1'})}
  send(404,{message:'no '+req.url});});});
srv.listen(0,'127.0.0.1',async()=>{
 const port=srv.address().port,base='http://127.0.0.1:'+port;
 const remote='/tmp/t7-ghremote/A-L-Z/web.git';
 execSync('mkdir -p /tmp/t7-ghremote/A-L-Z && rm -rf /tmp/t7-ghsrc && mkdir -p /tmp/t7-ghsrc/src && cd /tmp/t7-ghsrc && git init -q -b main && printf "Hola\\n" > README.md && printf "const a = 1;\\n" > src/app.js && git add -A && git -c user.email=t@t -c user.name=T commit -qm init && git clone -q --bare /tmp/t7-ghsrc '+remote);
 const vscode=require('vscode');
 // Como el VS Code real: registrar dos veces el mismo comando es un error que corta la activación
 const reg=new Set();vscode.commands.registerCommand=(id)=>{if(reg.has(id))throw new Error('command '+id+' already exists');reg.add(id);return{dispose(){}}};
 vscode.FileType={File:1,Directory:2};
 Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'auto',smallTaskAgent:'codex',osvUrl:base,githubApiUrl:base,githubCloneBase:'file:///tmp/t7-ghremote'});
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};const secrets={};
 const ctx={subscriptions:[],secrets:{get:async k=>secrets[k],store:async(k,v)=>{secrets[k]=v},delete:async k=>{delete secrets[k]}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v53-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};
 let activated=true;try{ext.activate(ctx)}catch(e){activated=false;console.log('activate:',e.message)}
 ok(activated,'la extensión se activa sin comandos repetidos');
 ok(reg.has('arkon.githubProjects')&&reg.has('arkon.security')&&reg.has('arkon.design'),'comandos nuevos registrados');
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const snap=()=>sent.filter(m=>m.type==='snapshot').pop();const msgs=()=>snap().messages;
 const PROJ=process.env.PROJ;
 const lastIn=()=>R('/tmp/t7_codex_in').split('=====').filter(x=>x.trim()).pop()||'';
 try{
  await p.handle({type:'ready'});
  fs.writeFileSync(PROJ+'/package.json',JSON.stringify({name:'p',dependencies:{lodash:'4.17.15',express:'4.21.0',react:'^19.1.0'},devDependencies:{moment:'2.29.0'}}));
  // 1) Reglas en el prompt + revisión después de la tarea
  await p.handle({type:'task',text:'MOSTRAR NOMBRE del usuario en la vista'});
  const prompt=lastIn();
  ok(/CÓDIGO SEGURO/.test(prompt)&&/textContent/.test(prompt),'Codex recibe reglas de código seguro');
  ok(/VERSIONES DEL PROYECTO/.test(prompt)&&/react 19\.1\.0/.test(prompt),'Codex recibe las versiones exactas del proyecto');
  ok(/moment → /.test(prompt),'y lo que ya está obsoleto');
  ok(/DISEÑO/.test(prompt),'tarea visual: reglas de diseño');
  const card=msgs().filter(m=>m.role==='seguridad').pop();
  ok(card&&card.findings.some(f=>f.rule==='xss-innerhtml'&&f.file==='src/vista.js'&&f.line===2),'el Escudo marca el innerHTML que escribió la IA');
  // 2) Corregir
  for(const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id))await p.handle({type:'acceptAll',msgId:id});
  await p.handle({type:'securityFix',msgId:card.id});
ok(/textContent = datos\.nombre/.test(R(PROJ+'/src/vista.js')),'«Que la IA lo corrija» arregla el problema');
  const after=msgs().filter(m=>m.role==='seguridad').pop();
  ok(after.id===card.id||!after.findings.some(f=>f.rule==='xss-innerhtml'),'ya no aparece el problema después de corregir');
  for(const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id))await p.handle({type:'acceptAll',msgId:id});
  // 3) /seguridad completa con dependencias
  fs.writeFileSync(PROJ+'/src/db.js','db.query(`SELECT * FROM t WHERE id = ${id}`);\n');
  await p.handle({type:'task',text:'/seguridad'});
  const audit=msgs().filter(m=>m.role==='seguridad'&&m.scope==='project').pop();
  ok(audit&&audit.status==='done'&&audit.findings.some(f=>f.rule==='sql-concat'),'/seguridad revisa todo el proyecto');
  ok(audit.deps.length===1&&audit.deps[0].name==='lodash'&&audit.deps[0].vulns[0].fixed==='4.17.21','dependencias con fallas conocidas (OSV)');
  ok(osvSeen.length&&!osvSeen[0].includes('SELECT'),'a OSV solo van nombres y versiones');
  ok(audit.findings.some(f=>f.rule==='obsoleto'&&/moment/.test(f.title)),'también marca librerías obsoletas');
  // 4) Antes de publicar: se frena con problemas graves
  const warns=[];const ow=vscode.window.showWarningMessage;vscode.window.showWarningMessage=async(m,o,b,c)=>{warns.push(String(m));if(/Se publicará/.test(m))return b;if(/seguridad graves/.test(m))return c;return b};
  const oq=vscode.window.showQuickPick;vscode.window.showQuickPick=async(items)=>items.find(i=>i.id==='netlify')||items[0];
  fs.writeFileSync('/tmp/t7_npx_called','');
  await p.handle({type:'task',text:'/publicar netlify'});
  ok(warns.some(w=>/seguridad graves/.test(w)&&/db\.js/.test(w)),'publicar avisa de los problemas graves antes de subir');
  vscode.window.showWarningMessage=ow;vscode.window.showQuickPick=oq;
  fs.unlinkSync(PROJ+'/src/db.js');
  // 5) /diseño
  const qp=[];vscode.window.showQuickPick=async(items,o)=>{qp.push(o&&o.placeHolder);return items.find(i=>i.id==='calido')||items[0]};
  let inputs=['mujeres emprendedoras de Oaxaca','aesop.com'];vscode.window.showInputBox=async()=>inputs.shift();
  await p.handle({type:'task',text:'/diseño'});
  const dmd=R(PROJ+'/.arkon/diseno.md');
  ok(/Cálido y cercano/.test(dmd)&&/Oaxaca/.test(dmd),'/diseño crea la dirección de diseño del proyecto');
  vscode.window.showQuickPick=oq;vscode.window.showInputBox=async()=>null;
  await p.handle({type:'task',text:'cambia el color del botón principal'});
  ok(/DIRECCIÓN DE DISEÑO DEL PROYECTO/.test(lastIn())&&/#D9622B/.test(lastIn()),'las tareas visuales siguen esa dirección');
  for(const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id))await p.handle({type:'acceptAll',msgId:id});
  // 6) Proyectos de GitHub
  await p.handle({type:'view',view:'github'});
  ok(snap().view==='github'&&snap().github.signedIn===false,'vista de GitHub sin sesión');
  vscode.window.showInputBox=async()=>TOKEN;
  await p.handle({type:'githubSignIn',method:'token'});
  const g=snap().github;
  ok(g.signedIn&&g.user==='A-L-Z'&&g.repos.length===2,'iniciar sesión con token lista los repositorios');
  ok(g.repos.find(r=>r.full==='empresa/api').canPush===false,'los repos de la empresa sin permiso salen como solo lectura');
  ok(secrets['arkon.github.token']===TOKEN&&!JSON.stringify(snap()).includes(TOKEN),'el token se guarda cifrado y nunca llega al panel');
  // Abrir en línea
  await p.handle({type:'githubOpenOnline',full:'A-L-Z/web'});
  const open=vscode._calls.find(c=>c[0]==='vscode.openFolder');
  ok(open&&open[1].scheme==='arkon-gh'&&open[1].path==='/A-L-Z/web','«Abrir en línea» abre la carpeta virtual de GitHub');
  // La ventana se recarga con la carpeta en línea
  vscode.workspace.workspaceFolders=[{name:'web',uri:{scheme:'arkon-gh',path:'/A-L-Z/web',fsPath:'/A-L-Z/web'}}];
  p.syncProject();
  ok(snap().github.online&&snap().github.online.full==='A-L-Z/web'&&snap().github.online.branch==='main','modo en línea: repo y rama');
  ok(!fs.existsSync('/tmp/t7-v53-store/en-linea'),'abrir en línea no descarga nada');
  const fsp=p.githubFsProvider();const U=x=>({scheme:'arkon-gh',path:'/A-L-Z/web'+x});
  const top=await fsp.readDirectory(U(''));
  ok(JSON.stringify(top)===JSON.stringify([['src',2],['README.md',1]]),'el explorador lista los archivos desde GitHub');
  ok(Buffer.from(await fsp.readFile(U('/src/app.js'))).toString()==='const a = 1;\n','abrir un archivo lo lee de GitHub');
  await fsp.writeFile(U('/src/app.js'),Buffer.from('const a = 2;\n'),{create:true,overwrite:true});
  ok(snap().github.online.changes===1,'guardar deja el cambio pendiente (1 cambio)');
  // Pedirle algo a la IA en un proyecto en línea → copia temporal
  await p.handle({type:'task',text:'EN LINEA CAMBIO al README'});
  ok(/en-linea\/A-L-Z__web/.test(R('/tmp/t7_online_pwd')),'la IA trabaja en una copia temporal');
  ok(R('/tmp/t7-v53-store/en-linea/A-L-Z__web/src/app.js')==='const a = 2;\n','la copia incluye lo que editaste en línea');
  await p.onlineSyncBack();
  ok(snap().github.online.changes===2,'lo que cambió la IA pasa a los cambios pendientes ('+snap().github.online.changes+')');
  ok(!R('/tmp/t7-v53-store/en-linea/A-L-Z__web/.git/config').includes(TOKEN),'el token no queda en la copia');
  // Subir a una rama nueva con Pull Request
  vscode.window.showQuickPick=async items=>items.find(i=>i.id==='pr');
  inputs=['arkon/prueba','Cambios desde Arkon'];vscode.window.showInputBox=async()=>inputs.shift();
  await p.handle({type:'githubPush'});
  const head=refs['arkon/prueba'];
  ok(head&&trees[commits[head].tree]['src/app.js']==='const a = 2;\n'&&/cambio desde la IA/.test(trees[commits[head].tree]['README.md']),'«Subir a GitHub» hace un solo commit con todo en la rama nueva');
  ok(refs.main===c0,'main no se tocó');
  ok(pulls===1,'y abre el Pull Request');
  ok(msgs().some(m=>/Subido a GitHub/.test(m.text||'')&&/pull\/1/.test(m.text)),'mensaje con el enlace del Pull Request');
  ok(gs['arkon.gh.branch.A-L-Z/web']==='arkon/prueba','sigues trabajando en la rama nueva');
  // Clonar
  vscode.window.showOpenDialog=async()=>[{fsPath:'/tmp/t7-ghremote'}];
  const oc=p.askOpenInEditor;p.askOpenInEditor=async()=>'cancel';
  await p.handle({type:'githubClone',full:'A-L-Z/web'});
  ok(fs.existsSync('/tmp/t7-ghremote/web/README.md'),'«Clonar» descarga el proyecto completo');
  p.askOpenInEditor=oc;
  await p.handle({type:'githubSignOut'});
  ok(!secrets['arkon.github.token'],'cerrar sesión borra el token');
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 srv.close();process.exit();
});
