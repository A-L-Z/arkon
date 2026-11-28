const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.verifyCommand='off';vscode._conf.flowMode='direct';vscode._conf.smallTaskAgent='codex';
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const gs={'arkon.setupShown':true};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const wait=ms=>new Promise(r=>setTimeout(r,ms));const PROJ=process.env.PROJ;
const of=t=>sent.filter(m=>m.type===t);
(async()=>{
 await p.handle({type:'ready'});
 // Dictado: primer clic empieza, texto en vivo, segundo clic termina
 await p.handle({type:'dictate'});
 ok(of('dictation').pop().on===true && p.dictating,'primer clic: empieza el dictado');
 const doc=vscode.workspace.textDocuments.find(d=>d.uri.fsPath===p.dictationFile);
 fs.writeFileSync(p.dictationFile,'agrega un botón');
 vscode._fire('td',{document:doc,contentChanges:[{}]});
 fs.writeFileSync(p.dictationFile,'agrega un botón de exportar a excel');
 vscode._fire('td',{document:doc,contentChanges:[{}]});
 const live=of('dictationLive');
 ok(live.length===2 && live[1].text==='agrega un botón de exportar a excel','el texto aparece en vivo en el chat mientras hablas');
 await p.handle({type:'dictate'});
 const fin=of('dictation').pop();
 ok(fin.on===false && fin.final==='agrega un botón de exportar a excel' && !p.dictating,'segundo clic: termina y deja el texto en el chat');
 ok(vscode._calls.some(c=>c[0]==='workbench.action.editorDictation.stop'),'se detiene el dictado de VS Code');
 await p.handle({type:'dictate'});await p.dictationCancel();
 ok(of('dictation').pop().final===null,'Esc / Cancelar: descarta lo dictado');
 // @ — navegación y búsqueda
 fs.mkdirSync(PROJ+'/client/src/components',{recursive:true});
 ['Pagos.js','Prestamos.js','Login.jsx'].forEach(f=>fs.writeFileSync(PROJ+'/client/src/components/'+f,'// '+f));
 fs.writeFileSync(PROJ+'/client/index.html','<h1>hola</h1>');fs.mkdirSync(PROJ+'/docs');fs.writeFileSync(PROJ+'/docs/DESPLIEGUE.md','# d');
 const M=require(process.env.ARKON_ROOT+'/lib/mentions.js');
 let r=await M.suggest('',PROJ);
 ok(r.slice(0,3).map(x=>x.label).join(',')==='@selección,@errores,@archivo' && r.some(x=>x.label==='client/'&&x.folder) && r.some(x=>x.label==='package.json'),'"@" muestra especiales + carpetas y archivos de la raíz');
 r=await M.suggest('client/src/components/',PROJ);
 ok(r.map(x=>x.label).join(',')==='Login.jsx,Pagos.js,Prestamos.js','"@client/src/components/" muestra el contenido de la carpeta');
 r=await M.suggest('client/src/components/P',PROJ);
 ok(r.map(x=>x.label).join(',')==='Pagos.js,Prestamos.js','filtra dentro de la carpeta');
 r=await M.suggest('pagos',PROJ);
 ok(r.find(x=>!x.folder).value==='client/src/components/Pagos.js','búsqueda en todo el proyecto: @pagos');
 r=await M.suggest('cmpnts',PROJ);
 ok(r.some(x=>x.folder&&x.value==='client/src/components/')||r.some(x=>x.value.includes('components')),'búsqueda con letras salteadas');
 // menciones múltiples + carpeta
 const ms=M.parse('en @client/index.html falla el título, en @Pagos.js el total y revisa @client/src/components/ y @docs/DESPLIEGUE.md',PROJ);
 ok(ms.map(x=>x.kind+':'+x.value).join(' | ')==='file:client/index.html | file:client/src/components/Pagos.js | folder:client/src/components | file:docs/DESPLIEGUE.md','varias menciones en un mensaje, incluida una carpeta');
 const res=M.resolve(ms,PROJ,13000);
 ok(res.text.includes('<h1>hola</h1>') && res.text.includes('// Pagos.js') && res.text.includes('### Carpeta @client/src/components/') && res.text.includes('Login.jsx'),'cada archivo aporta su contenido y la carpeta su lista');
 // selector múltiple
 vscode.window.showQuickPick=async items=>items.filter(i=>/Pagos.js|DESPLIEGUE.md/.test(i.value));
 await p.handle({type:'pickFiles'});await wait(300);
 ok(of('insert').pop().text==='@client/src/components/Pagos.js @docs/DESPLIEGUE.md ','el botón @ abre un buscador y permite elegir varios');
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
