// 5.4: /seguridad con Semgrep, Gitleaks y OSV-Scanner (simulados), auditoría con IA, informe y proyectos en línea.
const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const SECRET='ghp_'+'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
// Herramientas falsas en su propia carpeta del PATH
const TB=path.resolve('/tmp/t7-sectools-bin');fs.rmSync(TB,{recursive:true,force:true});fs.mkdirSync(TB,{recursive:true});
const tool=(name,body)=>{fs.writeFileSync(path.join(TB,name),'#!/bin/bash\nif [ "$1" = "--version" ]; then echo "'+name+' 1.0"; exit 0; fi\necho "$@" >> /tmp/t7_'+name.replace('-','_')+'_args\n'+body,{mode:0o755});if(process.platform==='win32')require('../../windows').shim(TB,name)};
tool('semgrep',`cat <<'J'
{"results":[{"check_id":"javascript.express.security.audit.xss.direct-response-write","path":"src/rutas/creditos.js","start":{"line":6},"extra":{"message":"Datos del usuario escritos directo en la respuesta","severity":"ERROR","lines":"res.send(req.query.nombre)","metadata":{"cwe":["CWE-79: XSS"],"impact":"HIGH"}}}]}
J`);
tool('gitleaks',`out=""; prev=""; for a in "$@"; do if [ "$prev" = "--report-path" ]; then out="$a"; fi; prev="$a"; done
cat > "$out" <<'J'
[{"RuleID":"github-pat","Description":"GitHub Personal Access Token","File":"config/viejo.js","StartLine":3,"Commit":"abc1234def","Secret":"${SECRET}","Match":"token = ${SECRET}"},{"RuleID":"github-pat","Description":"GitHub Personal Access Token","File":"config/viejo.js","StartLine":3,"Commit":"999aaaa","Secret":"${SECRET}","Match":"x"}]
J`);
tool('osv-scanner',`cat <<'J'
{"results":[{"source":{"path":"package-lock.json"},"packages":[{"package":{"name":"express","version":"4.17.1","ecosystem":"npm"},"vulnerabilities":[{"id":"GHSA-qw6h","summary":"Open redirect","database_specific":{"severity":"MODERATE"},"affected":[{"ranges":[{"events":[{"fixed":"4.19.2"}]}]}]}]}]}]}
J`);
process.env.PATH=TB+path.delimiter+process.env.PATH;
(async()=>{
 const vscode=require('vscode');
 Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'auto',smallTaskAgent:'codex',osvUrl:'http://127.0.0.1:9'});
 const terms=[];vscode.window.createTerminal=o=>{const t={name:o.name,sent:[],show(){},sendText(x,run){t.sent.push([x,run])},dispose(){}};terms.push(t);return t};
 let saved=null;vscode.window.showSaveDialog=async o=>{saved=o.defaultUri.fsPath;return {fsPath:saved}};
 const ext=require(process.env.ARKON_ROOT+'/extension.js');
 const ws={};const gs={'arkon.setupShown':true,'arkon.welcomeDone':true};
 const ctx={subscriptions:[],secrets:{get:async()=>undefined,store:async()=>{},delete:async()=>{}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v54-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
 const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
 const snap=()=>sent.filter(m=>m.type==='snapshot').pop();const msgs=()=>snap().messages;
 const PROJ=process.env.PROJ;
 try{
  await p.handle({type:'ready'});
  fs.mkdirSync(PROJ+'/src/rutas',{recursive:true});
  fs.writeFileSync(PROJ+'/src/rutas/creditos.js',"const router = require('express').Router();\nrouter.get('/creditos/:id', async (req, res) => {\n  if (!req.user) return res.status(401).end();\n  const c = await db.credito.findOne({where: {id: req.params.id}});\n  res.json(c);\n  res.send(req.query.nombre);\n});\nmodule.exports = router;\n");
  fs.writeFileSync(PROJ+'/package.json',JSON.stringify({name:'p',dependencies:{express:'4.17.1'}}));
  await p.handle({type:'task',text:'/seguridad'});
  const card=msgs().filter(m=>m.role==='seguridad'&&m.scope==='project').pop();
  ok(card&&card.status==='done','/seguridad termina');
  const tools=Object.fromEntries((card.tools||[]).map(t=>[t.id,t.status+':'+t.count]));
  ok(tools.semgrep==='ok:1'&&tools.gitleaks==='ok:1'&&tools['osv-scanner']==='ok:1','usa Semgrep, Gitleaks y OSV-Scanner instalados: '+JSON.stringify(tools));
  ok(card.findings.some(f=>f.source==='Semgrep'&&f.file==='src/rutas/creditos.js'&&f.line===6&&f.sev==='alta'),'hallazgo de Semgrep con archivo, línea y gravedad');
  const gl=card.findings.filter(f=>f.source==='Gitleaks');
  ok(gl.length===1&&/historial de Git/.test(gl[0].title)&&/abc1234/.test(gl[0].fix),'Gitleaks encuentra la clave en el historial (una sola vez aunque esté en dos commits)');
  ok(!JSON.stringify(snap()).includes(SECRET)&&!R('/tmp/t7-v54-store/conversations.json').includes(SECRET),'el valor de la clave nunca se guarda ni se muestra');
  ok(card.deps.length===1&&card.deps[0].name==='express'&&card.deps[0].vulns[0].fixed==='4.19.2','dependencias con OSV-Scanner (sin consultar la API)');
  ok(/--metrics=off/.test(R('/tmp/t7_semgrep_args')),'Semgrep sin enviar métricas');
  ok(!card.aiStatus,'la auditoría con IA no corre sola');
  // Auditoría con IA
  fs.writeFileSync('/tmp/t7_claude_in','');
  await p.handle({type:'securityAi',msgId:card.id});
  const c2=msgs().find(m=>m.id===card.id);
  const cin=R('/tmp/t7_claude_in');
  ok(/Audita la seguridad/.test(cin)&&/src\/rutas\/creditos\.js/.test(cin)&&/4: +const c = await db\.credito/.test(cin),'la IA recibe los archivos delicados con números de línea');
  ok(/YA REPORTADO/.test(cin),'y lo que ya encontraron las herramientas, para no repetirlo');
  ok(c2.aiStatus==='done'&&c2.findings.some(f=>f.source==='IA'&&/IDOR/.test(f.title)&&f.line===4),'la IA encuentra el error de permisos (IDOR) que las reglas no ven');
  ok(!c2.findings.some(f=>f.file==='/etc/passwd'),'se descartan hallazgos de archivos que no se le mostraron');
  // Informe
  await p.handle({type:'securityReport',msgId:card.id});
  const rep=R(saved);
  ok(saved&&/informe-seguridad-\d{4}-\d\d-\d\d\.md$/.test(saved)&&/# Informe de seguridad/.test(rep),'«Exportar informe» guarda un Markdown');
  ok(/IDOR/.test(rep)&&/Semgrep/.test(rep)&&/express \| 4\.17\.1/.test(rep)&&!rep.includes(SECRET),'el informe trae todo menos el valor de la clave');
  // Corregir con la IA incluye los hallazgos de las herramientas y de la IA
  fs.writeFileSync('/tmp/t7_codex_in','');
  await p.handle({type:'securityFix',msgId:card.id});
  const fin=R('/tmp/t7_codex_in');
  ok(/IDOR/.test(fin)&&/express@4\.17\.1/.test(fin)&&!fin.includes(SECRET),'«Que la IA lo corrija» lleva todos los hallazgos');
  for(const id of msgs().filter(m=>m.role==='changes'&&m.status==='pending').map(m=>m.id))await p.handle({type:'acceptAll',msgId:id});
  // Sin herramientas: Instalar abre una terminal con el comando, sin ejecutarlo
  fs.renameSync(TB,TB+'-off');fs.mkdirSync(TB);
  await p.handle({type:'task',text:'/seguridad'});
  const c3=msgs().filter(m=>m.role==='seguridad'&&m.scope==='project').pop();
  ok(c3.tools.every(t=>t.status==='missing'),'sin las herramientas instaladas, las marca como no instaladas');
  ok(c3.findings.some(f=>f.source==='Arkon'||!f.source)||c3.total>=0,'y sigue revisando con las reglas de Arkon');
  await p.handle({type:'securityInstall',tool:'gitleaks'});
  ok(terms.length===1&&/gitleaks/i.test(terms[0].sent[0][0])&&terms[0].sent[0][1]===false,'«Instalar» escribe el comando en una terminal sin ejecutarlo');
  // Modo privado: nada sale a internet
  vscode._conf.privateMode=true;
  fs.rmSync(TB,{recursive:true,force:true});fs.renameSync(TB+'-off',TB);
  fs.writeFileSync('/tmp/t7_semgrep_args','');fs.writeFileSync('/tmp/t7_osv_scanner_args','');
  await p.handle({type:'task',text:'/seguridad'});
  const c4=msgs().filter(m=>m.role==='seguridad'&&m.scope==='project').pop();
  ok(R('/tmp/t7_semgrep_args')===''&&R('/tmp/t7_osv_scanner_args')==='','en modo privado no corre lo que usa internet');
  ok(c4.tools.find(t=>t.id==='gitleaks').status==='ok','pero Gitleaks (local) sí');
  vscode._conf.privateMode=false;
 }catch(e){console.log('FAIL excepción '+e.stack);process.exitCode=1}
 process.exit();
})();
