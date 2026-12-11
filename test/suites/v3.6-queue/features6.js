// Versión 5.1: mapa del proyecto, conversaciones, asistente, avisos, publicar, plantillas, /pruebas, línea de tiempo.
const Module=require('module');const path=require('path');const fs=require('fs');const http=require('http');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
const PROJ=process.env.PROJ, HOME=process.env.HOME;
const W=(f,t)=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,t)};
const vscode=require('vscode');Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'direct',smallTaskAgent:'codex'});
vscode.env.appName='Visual Studio Code';
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const ws={};const gs={};
const ctx={subscriptions:[],secrets:{get:async()=>undefined,store:async()=>{},delete:async()=>{}},workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v6-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const snap=()=>sent.filter(m=>m.type==='snapshot').pop();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Proyecto con conexiones para el mapa
W(path.join(PROJ,'src/util.js'),'export function formatear(x){return String(x)}\nexport const IVA=0.16;\n');
W(path.join(PROJ,'src/precio.js'),"import {formatear, IVA} from './util.js';\nexport function total(p){return formatear(p*(1+IVA))}\n");
W(path.join(PROJ,'src/main.js'),"import {total} from './precio.js';\nconsole.log(total(10));\n");
W(path.join(PROJ,'app.py'),'from helpers import limpiar\nprint(limpiar(" x "))\n');
W(path.join(PROJ,'helpers.py'),'def limpiar(s):\n    return s.strip()\n');
(async()=>{
 await sleep(900); // el asistente de primer uso aparece solo
 // ---------- Asistente de primer uso ----------
 let wl=snap().messages.find(m=>m.role==='bienvenida');
 ok(wl && wl.step==='lang' && wl.status==='open','la primera vez aparece el asistente de inicio');
 await p.handle({type:'welcome',step:'lang',value:'es'});
 wl=snap().messages.find(m=>m.role==='bienvenida');
 ok(wl.step==='tools' && Array.isArray(wl.checks) && wl.checks.some(c=>c.id==='codex'),'paso 2: revisa tus herramientas');
 await p.handle({type:'welcome',step:'tools'});
 await p.handle({type:'welcome',step:'mode',value:'accounts'});
 ok(snap().messages.find(m=>m.role==='bienvenida').step==='try' && vscode._conf.brain==='claude','paso 3: con tus cuentas');
 await p.handle({type:'welcome',step:'done'});
 ok(gs['arkon.welcomeDone']===true && snap().messages.find(m=>m.role==='bienvenida').status==='closed','termina y no vuelve a aparecer');
 // ---------- Mapa del proyecto ----------
 const g=p.projectGraph; g.update();
 const nb=g.neighborhood(['src/precio.js']);
 ok(/usa: src\/util\.js/.test(nb) && /lo usan: src\/main\.js/.test(nb) && /llama a: src\/util\.js#formatear/.test(nb),'el mapa sabe qué usa cada archivo, quién lo usa y qué funciones llama');
 ok(/lo usan: app\.py/.test(g.neighborhood(['helpers.py'])),'también entiende importaciones de Python');
 ok(g.impact('src/util.js').direct.includes('src/precio.js') && g.impact('src/util.js').indirect.includes('src/main.js'),'calcula qué se rompe si cambias un archivo');
 fs.writeFileSync('/tmp/t7_codex_in','');
 await p.handle({type:'task',text:'cambia el IVA en src/util.js'});
 const cin=R('/tmp/t7_codex_in');
 ok(/MAPA DEL PROYECTO/.test(cin) && /Archivos centrales/.test(cin),'Codex recibe el mapa del proyecto en sus instrucciones');
 ok(cin.indexOf('MAPA DEL PROYECTO')>0 && !/\.env|helpers\n/.test(cin.slice(cin.indexOf('MAPA'), cin.indexOf('CÓDIGO SEGURO')>0?cin.indexOf('CÓDIGO SEGURO'):cin.indexOf('REGLAS'))),'el mapa no menciona archivos de claves');
 const hist=g.load().history;
 ok(hist.length>=1 && hist[hist.length-1].base,'cada cambio queda en el historial del mapa con su punto de control');
 const v=g.view();
 ok(v.nodes.some(n=>n.id==='src/precio.js' && n.importedBy.includes('src/main.js')) && v.edges.length>=3,'datos para el mapa visual');
 // ---------- Varias conversaciones ----------
 const firstCount=snap().messages.length;
 await p.handle({type:'convNew'});
 ok(snap().messages.length===0 && snap().conv.id!=='main','nueva conversación vacía');
 await p.handle({type:'task',text:'/ayuda'});
 const ix=p.convIndex();
 ok(ix.list.filter(c=>c.count).length===2,'las dos conversaciones quedan guardadas');
 await p.convSwitch('main');
 ok(snap().messages.length>=firstCount && snap().conv.id==='main','volver a la conversación anterior recupera su historial');
 await p.handle({type:'task',text:'/nuevo'});
 ok(snap().messages.length===0 && p.convIndex().list.some(c=>c.id==='main'&&c.count>0),'/nuevo empieza otra conversación sin borrar la anterior');
 // ---------- Línea de tiempo ----------
 await p.convSwitch('main');
 const before=R(path.join(PROJ,'src/app.js'));
 fs.appendFileSync(path.join(PROJ,'src/app.js'),'\n// cambio posterior del usuario\n');
 vscode.window.showQuickPick=async items=>items[items.length-1];
 vscode.window.showWarningMessage=async(m,o,...b)=>b[0];
 await p.timeline();
 const tl=snap().messages.filter(m=>m.role==='changes').pop();
 ok(tl && /Volver a antes de/.test(tl.task),'la línea de tiempo regresa el proyecto a un punto anterior');
 ok(!/cambio posterior del usuario/.test(R(path.join(PROJ,'src/app.js'))),'los archivos vuelven a como estaban');
 await p.handle({type:'revertAll',msgId:tl.id});
 ok(/cambio posterior del usuario/.test(R(path.join(PROJ,'src/app.js'))),'y se puede deshacer el regreso');
 // ---------- /pruebas ----------
 fs.writeFileSync('/tmp/t7_codex_in','');
 await p.handle({type:'task',text:'/pruebas src/precio.js'});
 ok(/Escribe pruebas automáticas para src\/precio\.js/.test(R('/tmp/t7_codex_in')),'/pruebas pide pruebas para lo indicado');
 // ---------- Modo aprender ----------
 vscode._conf.learnMode=true;
 ok(/MODO APRENDER/.test(p.buildCodexPrompt({task:'x',images:[]})),'modo aprender: la IA explica lo que hizo');
 vscode._conf.learnMode=false;
 // ---------- Avisos al teléfono ----------
 const got=[];const srv=http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{got.push(JSON.parse(b));r.end('{}')})});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));
 const nl=require(process.env.ARKON_ROOT+'/lib/notify.js');
 const topic=nl.newTopic();
 ok(nl.validTopic(topic) && topic.length>=18,'el tema de avisos es aleatorio y largo');
 let blocked=false;try{await nl.send({server:'http://127.0.0.1:'+srv.address().port,topic,title:'x'})}catch(e){blocked=/https/.test(e.message)}
 ok(blocked,'los avisos solo se envían por https');
 srv.close();
 await p.handle({type:'notify',action:'on'});
 ok(vscode._conf.notifyPhone===true && nl.validTopic(gs['arkon.notifyTopic']),'activar avisos genera tu tema privado');
 // ---------- Publicar ----------
 const dp=require(process.env.ARKON_ROOT+'/lib/deploy.js');
 const site=fs.mkdtempSync('/tmp/t7-site-');W(site+'/index.html','<h1>hola</h1>');
 ok(dp.analyze(site).recommended==='pages','una web estática se recomienda para GitHub Pages');
 W(site+'/.env','TOKEN=x');
 ok(dp.secretFilesIn(site).includes('.env'),'antes de publicar detecta archivos con claves');
 const vr=fs.mkdtempSync('/tmp/t7-vercel-');W(vr+'/.env','x');dp.protectSecrets(vr,'vercel');
 ok(/^\.env$/m.test(R(vr+'/.vercelignore')),'y los excluye de la subida');
 ok(dp.findUrl('vercel','Production: https://mi-app-abc.vercel.app [2s]')==='https://mi-app-abc.vercel.app' && dp.pagesUrl('git@github.com:A-L-Z/web.git')==='https://A-L-Z.github.io/web/','encuentra la dirección publicada');
 // ---------- Plantillas ----------
 const tp=require(process.env.ARKON_ROOT+'/lib/templates.js');
 const nd=fs.mkdtempSync('/tmp/t7-tpl-')+'/app';
 const fl=tp.create('fastapi',nd,'mi-api');
 ok(fl.includes('main.py') && fl.includes('.gitignore') && /\.env/.test(R(nd+'/.gitignore')),'crea el proyecto desde la plantilla, con .gitignore que protege claves');
 let threw=false;try{tp.create('python',nd,'x')}catch{threw=true}
 ok(threw,'no sobrescribe una carpeta existente');
 // Sesión de Claude vencida: se explica y Codex sigue con la tarea
 const er=require(process.env.ARKON_ROOT+'/lib/errors.js').explain('Failed to authenticate: this login reached its time limit and cannot be renewed. Run claude auth login to sign in again');
 ok(er && /sesión válida/.test(er.title) && er.actions[0].id==='loginClaude','reconoce la sesión vencida de Claude y ofrece iniciar sesión');
 fs.writeFileSync('/tmp/t7_claude_expired','1'); vscode._conf.flowMode='approve';
 fs.writeFileSync('/tmp/t7_codex_in','');
 await p.handle({type:'task',text:'agrega una sección de contacto con formulario y validación en la página principal'});
 fs.rmSync('/tmp/t7_claude_expired',{force:true}); vscode._conf.flowMode='direct';
 const ms=snap().messages;
 ok(ms.some(m=>m.kind==='error' && /sesión válida/.test(m.text)) && ms.some(m=>/Codex hace la tarea directamente/.test(m.text)),'si la sesión de Claude venció, avisa y Codex sigue con la tarea');
 ok(/sección de contacto/.test(R('/tmp/t7_codex_in')),'Codex recibió la tarea');
 process.exit();
})().catch(e=>{console.log('FAIL excepción '+e.stack);process.exit(1)});
