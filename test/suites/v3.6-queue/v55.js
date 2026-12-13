// 5.5: crear repositorios en GitHub desde Arkon y editarlos en línea; /nuevo-proyecto con subida a GitHub.
const Module=require('module');const path=require('path');const fs=require('fs');const http=require('http');const crypto=require('crypto');const {execSync}=require('child_process');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const sha=b=>crypto.createHash('sha1').update(b).digest('hex');
const TOKEN='tok_123456789012345678901';
const REM='/tmp/t7-v55-remote';
// GitHub simulado con varios repositorios
const repos={};const blobs={},trees={},commits={};const created=[];
const mkTree=map=>{for(const c of Object.values(map))blobs[sha(c)]=c;const t=sha(JSON.stringify(map)+Object.keys(map).length);trees[t]=map;return t};
let readyIn=0;
const srv=http.createServer((req,res)=>{let b='';req.on('data',d=>b+=d);req.on('end',()=>{
  const j=b?JSON.parse(b):null;const send=(c,o)=>{res.statusCode=c;res.end(JSON.stringify(o))};let m;
  if(req.headers.authorization!=='Bearer '+TOKEN)return send(401,{message:'Bad credentials'});
  if(req.url==='/user')return send(200,{login:'A-L-Z'});
  if(req.url.startsWith('/user/orgs'))return send(200,[{login:'mi-empresa'}]);
  if(req.url.startsWith('/user/repos')&&req.method==='GET')return send(200,Object.values(repos).map(r=>r.info));
  if((req.url==='/user/repos'||(m=/^\/orgs\/([^/]+)\/repos$/.exec(req.url)))&&req.method==='POST'){
    const owner=m?m[1]:'A-L-Z';const full=owner+'/'+j.name;
    if(repos[full])return send(422,{message:'name already exists on this account'});
    const info={full_name:full,name:j.name,owner:{login:owner,type:m?'Organization':'User'},private:j.private,default_branch:'main',permissions:{push:true},html_url:'https://github.com/'+full};
    repos[full]={info,refs:{}};created.push({full,body:j});
    if(j.auto_init){const c=sha('init'+full);commits[c]={tree:mkTree({'README.md':'# '+j.name+'\n'})};repos[full].refs.main=c;readyIn=2;}
    else execSync('mkdir -p '+REM+'/'+owner+' && git init -q --bare '+REM+'/'+full+'.git');
    return send(201,info);}
  const rm=/^\/repos\/([^/]+\/[^/]+)\/(.*)$/.exec(req.url);if(!rm)return send(404,{message:'no'});
  const repo=repos[decodeURIComponent(rm[1])];const rest=rm[2];if(!repo)return send(404,{message:'Not Found'});
  if((m=/^git\/ref\/heads\/(.+)$/.exec(rest))){if(readyIn>0){readyIn--;return send(409,{message:'Git Repository is empty.'})}return repo.refs[m[1]]?send(200,{object:{sha:repo.refs[m[1]]}}):send(404,{message:'Not Found'});}
  if((m=/^git\/commits\/(\w+)$/.exec(rest)))return send(200,{tree:{sha:commits[m[1]].tree}});
  if((m=/^git\/trees\/(\w+)\?recursive=1$/.exec(rest)))return send(200,{tree:Object.entries(trees[m[1]]).map(([p,c])=>({path:p,type:'blob',sha:sha(c),size:c.length,mode:'100644'}))});
  if((m=/^git\/blobs\/(\w+)$/.exec(rest))&&req.method==='GET')return send(200,{content:Buffer.from(blobs[m[1]]).toString('base64'),encoding:'base64'});
  if(rest==='git/blobs'){const c=Buffer.from(j.content,'base64').toString();blobs[sha(c)]=c;return send(201,{sha:sha(c)})}
  if(rest==='git/trees'){const map={...trees[j.base_tree]};for(const e of j.tree){if(e.sha===null)delete map[e.path];else map[e.path]=blobs[e.sha]}return send(201,{sha:mkTree(map)})}
  if(rest==='git/commits'){const s=sha(JSON.stringify(j));commits[s]={tree:j.tree,parents:j.parents,message:j.message};return send(201,{sha:s})}
  if((m=/^git\/refs\/heads\/(.+)$/.exec(rest))){repo.refs[m[1]]=j.sha;return send(200,{})}
  send(404,{message:'no '+rest});});});
srv.listen(0,'127.0.0.1',async()=>{
 const base='http://127.0.0.1:'+srv.address().port;
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',githubApiUrl:base,githubCloneBase:'file://'+REM,githubCreateWaitMs:10});
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};const secrets={};
 const ctx={subscriptions:[],secrets:{get:async k=>secrets[k],store:async(k,v)=>{secrets[k]=v},delete:async k=>{delete secrets[k]}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v55-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const snap=()=>sent.filter(m=>m.type==='snapshot').pop();const msgs=()=>snap().messages;
 let inputs=[],picks=[],infos=[];
 vscode.window.showInputBox=async()=>inputs.shift();
 vscode.window.showQuickPick=async(items,o)=>{const want=picks.shift();return items.find(i=>i.id===want||i.label===want)};
 vscode.window.showInformationMessage=async(msg,...btns)=>{const o=typeof btns[0]==='object'?btns.shift():null;const want=infos.shift();return btns.includes(want)?want:undefined};
 try{
  await p.handle({type:'ready'});
  inputs=[TOKEN];await p.handle({type:'githubSignIn',method:'token'});
  await p.handle({type:'view',view:'github'});
  ok(snap().github.signedIn&&snap().github.user==='A-L-Z','sesión iniciada');
  // Nuevo repositorio con plantilla, en una organización, privado → abrir en línea
  inputs=['tienda-web'];picks=['mi-empresa','private','vite-react'];infos=['Abrir en línea'];
  await p.handle({type:'githubNewRepo'});
  const c=created.find(x=>x.full==='mi-empresa/tienda-web');
  ok(c&&c.body.private===true&&c.body.auto_init===true,'crea el repositorio privado en la organización elegida');
  const head=repos['mi-empresa/tienda-web'].refs.main;const files=trees[commits[head].tree];
  ok(files['src/App.jsx']&&files['package.json']&&/node_modules/.test(files['.gitignore'])&&/tienda-web/.test(files['README.md']),'sube la plantilla (React) en el primer commit');
  ok(/Proyecto creado con Arkon/.test(commits[head].message),'commit con mensaje claro');
  ok(snap().github.repos[0].full==='mi-empresa/tienda-web','aparece arriba en la lista');
  const open=vscode._calls.filter(x=>x[0]==='vscode.openFolder').pop();
  ok(open&&open[1].path==='/mi-empresa/tienda-web'&&gs['arkon.gh.branch.mi-empresa/tienda-web']==='main','y lo abre en línea para editarlo ahí mismo');
  // Editarlo en línea de inmediato
  vscode.workspace.workspaceFolders=[{name:'tienda-web',uri:{scheme:'arkon-gh',path:'/mi-empresa/tienda-web',fsPath:'/x'}}];
  p.syncProject();
  const fsp=p.githubFsProvider();const U=x=>({scheme:'arkon-gh',path:'/mi-empresa/tienda-web'+x});
  ok(/useState/.test(Buffer.from(await fsp.readFile(U('/src/App.jsx'))).toString()),'el archivo de la plantilla se abre desde GitHub');
  await fsp.writeFile(U('/src/App.jsx'),Buffer.from('export default function App(){return <h1>Tienda</h1>}\n'),{create:true,overwrite:true});
  ok(snap().github.online.changes===1,'editar deja el cambio listo para subir');
  // Nombre repetido
  vscode.workspace.workspaceFolders=undefined;p.syncProject();
  inputs=['tienda-web'];picks=['mi-empresa','private',''];infos=[];
  await p.handle({type:'githubNewRepo'});
  ok(sent.some(m=>m.type==='notice'&&/Ya existe un repositorio llamado tienda-web/.test(m.text))||msgs().some(m=>/Ya existe un repositorio/.test(m.text||'')),'avisa si el nombre ya existe');
  // Vacío en tu cuenta, público, sin abrir
  inputs=['notas'];picks=['','public',''];infos=['Ahora no'];
  await p.handle({type:'githubNewRepo'});
  const n=repos['A-L-Z/notas'];
  ok(n&&n.info.private===false&&Object.keys(trees[commits[n.refs.main].tree]).sort().join(',')==='.gitignore,README.md','repositorio vacío: solo README y .gitignore, público, en tu cuenta');
  // /nuevo-proyecto → también lo sube a GitHub
  fs.mkdirSync('/tmp/t7-v55-local',{recursive:true});
  vscode.window.showOpenDialog=async()=>[{fsPath:'/tmp/t7-v55-local'}];
  inputs=['blog'];picks=['landing','','private'];infos=['Subir a GitHub','Abrir'];
  const oo=p.openInEditor;p.openInEditor=async()=>{};
  await p.newProject();
  p.openInEditor=oo;
  const b=created.find(x=>x.full==='A-L-Z/blog');
  ok(b&&b.body.auto_init===false,'/nuevo-proyecto crea el repositorio sin README automático');
  const log=execSync('git --git-dir='+REM+'/A-L-Z/blog.git log --oneline main 2>&1').toString();
  ok(/Proyecto creado con Arkon/.test(log),'y sube el primer commit');
  const cfgText=R('/tmp/t7-v55-local/blog/.git/config');
  ok(/remote "origin"/.test(cfgText)&&!cfgText.includes(TOKEN)&&/merge = refs\/heads\/main/.test(cfgText),'queda conectado a GitHub (origin) sin guardar el token');
  ok(msgs().some(m=>/Proyecto subido a GitHub: A-L-Z\/blog/.test(m.text||'')),'mensaje de confirmación');
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 srv.close();process.exit();
});
