const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.verifyCommand='off';
vscode._conf.flowMode='smart';vscode._conf.smallTaskAgent='codex';const ext=require(process.env.ARKON_ROOT+'/extension.js');
const gs={'arkon.setupShown':true};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t6-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const last=()=>sent.filter(m=>m.type==='snapshot').pop();const msgs=()=>last().messages;
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const IMG=fs.readFileSync(__dirname+'/img.b64','utf8');const PROJ=process.env.PROJ;
(async()=>{
 await p.handle({type:'ready'});
 fs.mkdirSync(PROJ+'/docs',{recursive:true});fs.writeFileSync(PROJ+'/docs/DESPLIEGUE-LINUX.md','# Desplegar\nUsar Caddy y systemd.\n');fs.writeFileSync(PROJ+'/docs/IMPORTANTE_PDF_LINUX.md','# PDF\nInstalar chromium.\n');
 const M=require(process.env.ARKON_ROOT+'/lib/mentions.js');
 const m1=M.parse('tenemos este error @Despliegue linux',PROJ), m2=M.parse('revisa @importante_pdf',PROJ);
 ok(m1[0]&&m1[0].value==='docs/DESPLIEGUE-LINUX.md' && m2[0]&&m2[0].value==='docs/IMPORTANTE_PDF_LINUX.md','menciones aproximadas: @Despliegue → '+(m1[0]&&m1[0].value)+', @importante_pdf → '+(m2[0]&&m2[0].value));
 // 1) imagen + tarea mediana → Codex directo
 const nClaude=R('/tmp/t6_claude_args').split('---').filter(x=>x.trim()).length;
 await p.handle({type:'attachImage',name:'error.png',mime:'image/png',data:IMG});
 await p.handle({type:'task',text:'tenemos este error al generar el pdf, revisa @Despliegue y corrígelo para que funcione en linux con chromium'});
 ok(R('/tmp/t6_claude_args').split('---').filter(x=>x.trim()).length===nClaude,'con imagen (tarea mediana) no se llama a Claude');
 ok(msgs().some(m=>m.kind==='route'&&/^Con imagen → Codex directo.*contexto: docs\/DESPLIEGUE-LINUX.md/.test(m.text)),'ruta: Con imagen → Codex directo + contexto del .md');
 const cin=R('/tmp/t6_codex_in').split('=====').filter(x=>x.trim()).pop();
 ok(cin.includes('Usar Caddy y systemd') && / -i /.test(R('/tmp/t6_codex_args').split('---').filter(x=>x.trim()).pop()),'Codex recibe la imagen y el contenido del .md');
 // 2) imagen + tarea grande + Claude sin pasos → Codex
 fs.writeFileSync('/tmp/t6_maxturns','1');
 await p.handle({type:'acceptAll',msgId:msgs().filter(m=>m.role==='changes').pop().id});
 await p.handle({type:'attachImage',name:'diseño.png',mime:'image/png',data:IMG});
 await p.handle({type:'task',text:'crea el sistema completo de autenticación con roles y permisos, migración de base de datos y panel de administración como en este diseño'});
 const cl=R('/tmp/t6_claude_args').split('---').filter(x=>x.trim()).pop();
 ok(/--max-turns 6/.test(cl),'con 1 imagen Claude tiene 6 pasos (antes 3)');
 ok(msgs().some(m=>m.kind==='route'&&/Claude no terminó de revisar los archivos adjuntos a tiempo. Codex trabaja/.test(m.text)) && !msgs().some(m=>m.kind==='error'&&/max_turns/.test(m.raw||m.text)),'sin pasos → Codex sigue con la imagen, sin mostrar error');
 ok(msgs().filter(m=>m.role==='result').pop().agent==='Codex','Codex terminó la tarea');
 fs.unlinkSync('/tmp/t6_maxturns');
 const E=require(process.env.ARKON_ROOT+'/lib/errors.js');
 ok(E.explain('Claude no pudo generar el plan: error_max_turns').title==='Claude se quedó sin pasos','error_max_turns explicado en español');
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
