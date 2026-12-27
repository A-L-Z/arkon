// Ojos: capturas tras los cambios, revisión de Codex con las imágenes y corrección automática.
const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const eyes=require(process.env.ARKON_ROOT+'/lib/eyes.js');
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
// Funciones puras (siempre)
ok(eyes.isVisualChange(['src/App.tsx']) && eyes.isVisualChange(['styles/main.css']) && !eyes.isVisualChange(['server/api.js','README.md','src/a.test.js']),'detecta qué cambios afectan a lo que se ve');
ok(eyes.pickTarget(process.env.PROJ,[{port:5173,url:'http://localhost:5173'}]).url==='http://localhost:5173','prefiere el servidor que esté corriendo');
{const os=require('os');const d=fs.mkdtempSync(path.join(os.tmpdir(),'ojos-pick-'));fs.writeFileSync(path.join(d,'index.html'),'<p>i');fs.writeFileSync(path.join(d,'arkon.html'),'<p>a');
ok(eyes.pickTarget(d,[],['styles.css','arkon.html']).file==='arkon.html','abre la página en la que se trabajó, no index.html');
ok(eyes.pickTarget(d,[],['falta.html']).file==='index.html' && eyes.pickTarget(d,[]).file==='index.html','sin página válida, vuelve a index.html');
ok(eyes.pickTarget(d,[],['../fuera.html']).file==='index.html','no abre páginas fuera del proyecto');
ok(eyes.htmlMentions('Mejora @arkon.html @styles.css y docs/guia.html').join()==='arkon.html,docs/guia.html','lee las páginas mencionadas en la tarea');}
const rp=eyes.reviewPrompt({task:'x',url:'u',issues:[{kind:'Red',text:'404 logo.png'}],reference:true});
ok(/404 logo\.png/.test(rp) && /REFERENCIA/.test(rp) && /VISUAL OK/.test(rp),'el texto de revisión lleva errores, referencia y la respuesta esperada');
const browser=eyes.findBrowser();
if(!browser){console.log('PASS (sin navegador en esta máquina: se omite la parte con capturas)');return;}
process.env.ARKON_BROWSER=browser;
const vscode=require('vscode');Object.assign(vscode._conf,{verifyCommand:'off',flowMode:'direct',smallTaskAgent:'codex',visualCheck:'auto',visualRetries:1});
vscode.env.appName='Visual Studio Code';
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const ws={};const gs={'arkon.setupShown':true};
const ctx={subscriptions:[],workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-eyes-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'vw:'+u.fsPath}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const snap=()=>sent.filter(m=>m.type==='snapshot').pop();
const R=f=>{try{return fs.readFileSync(f,'utf8')}catch{return ''}};
(async()=>{
 await p.handle({type:'ready'});
 await p.handle({type:'task',text:'pon la caja roja debajo del título'});
 const msgs=snap().messages, vistas=msgs.filter(m=>m.role==='vista');
 ok(vistas.length===2,'dos tarjetas de vista: cómo quedó y tras la corrección ('+vistas.length+')');
 if(!vistas.length)console.log('mensajes:',msgs.slice(-4).map(m=>m.role+': '+(m.text||'').slice(0,300)).join(' | '));
 const v1=vistas[0];
 ok(v1 && v1.shots.length===3 && v1.shots.every(s=>fs.existsSync(s.path) && fs.statSync(s.path).size>1000),'capturas de escritorio, tableta y móvil guardadas');
 ok(v1 && v1.shots.every(s=>s.uri.startsWith('vw:')),'las capturas llegan al chat como imágenes del panel');
 ok(v1 && v1.issues.some(i=>i.kind==='Diseño' && /Desborde horizontal en móvil/.test(i.text)),'detecta el desborde en móvil');
 ok(v1 && v1.issues.some(i=>i.kind==='Consola' && /fallo de prueba/.test(i.text)),'anota el error de consola');
 const vis=R('/tmp/t7_visual');
 ok(/-i \S+escritorio\.png/.test(vis) && /-i \S+movil\.png/.test(vis),'Codex recibe las dos capturas como imágenes');
 ok(v1.verdict==='fixed' && /desborde/.test(v1.fix),'la primera vista queda marcada como corregida');
 const v2=vistas[1];
 ok(v2 && !v2.issues.some(i=>i.kind==='Diseño'),'tras la corrección ya no hay desborde');
 ok(/max-width:100%/.test(R(path.join(process.env.PROJ,'index.html'))),'Codex corrigió el archivo');
 ok(msgs.some(m=>m.role==='changes'),'la revisión de cambios sigue apareciendo');
 ok(snap().state==='idle','termina en reposo');
 // /ver sin cambios
 const n=vistas.length;
 await p.handle({type:'task',text:'/ver'});
 const after=snap().messages.filter(m=>m.role==='vista');
 ok(after.length===n+1 && after.pop().manual,'/ver muestra la vista actual sin llamar a la IA');
 // Ojos apagados: no hay capturas
 vscode._conf.visualCheck='off';
 await p.handle({type:'task',text:'cambia el texto de la caja roja'});
 ok(snap().messages.filter(m=>m.role==='vista').length===n+1,'con visualCheck=off no se toman capturas');
 // No se abren archivos fuera de las capturas
 const before=vscode._calls.length;
 await p.handle({type:'eyesOpen',path:'/etc/passwd'});
 ok(vscode._calls.length===before,'eyesOpen rechaza rutas que no son capturas');
 process.exit();
})().catch(e=>{console.log('FAIL excepción '+e.stack);process.exit(1)});
