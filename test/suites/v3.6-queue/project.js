const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.verifyCommand='off';vscode._conf.flowMode='direct';vscode._conf.smallTaskAgent='codex';
vscode.env.appName='Visual Studio Code';
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const ws={};const gs={'arkon.setupShown':true};
const ctx={subscriptions:[],workspaceState:{get:(k,d)=>k in ws?ws[k]:d,update:async(k,v)=>{ws[k]=v}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-proj-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const PROJ=process.env.PROJ, OTRO=path.join(path.dirname(PROJ),'portafolio-prueba');
fs.mkdirSync(OTRO,{recursive:true});
const opens=()=>vscode._calls.filter(c=>c[0]==='vscode.openFolder');
const snap=()=>sent.filter(m=>m.type==='snapshot').pop();
let asked=[],answer;
vscode.window.showInformationMessage=async(m,o,...b)=>{asked.push(m);return answer};
const pickOther=()=>{vscode.window.showQuickPick=async items=>items.find(i=>i.kind2==='pick');vscode.window.showOpenDialog=async()=>[vscode.Uri.file(OTRO)]};
(async()=>{
 await p.handle({type:'ready'});
 ok(snap().projectInWindow===true,'al inicio el chat usa el proyecto abierto en el editor');
 // 1) Extensión: pregunta; "Abrir en esta ventana" abre la carpeta y quita la selección manual
 pickOther();answer='Abrir en esta ventana';
 await p.handle({type:'selectProject'});
 const o1=opens().pop();
 ok(asked.length===1 && /portafolio-prueba/.test(asked[0]),'en VS Code pregunta si abrirlo también en el editor');
 ok(o1 && o1[1].fsPath===OTRO && o1[2].forceNewWindow===false && ws['arkon.manualRoot']==='','"Abrir en esta ventana" abre el proyecto en el editor');
 // 2) Ventana nueva
 pickOther();answer='Abrir en una ventana nueva';const n2=opens().length;
 await p.handle({type:'selectProject'});
 ok(opens().length===n2+1 && opens().pop()[2].forceNewWindow===true,'"Abrir en una ventana nueva" abre otra ventana');
 // 3) Solo en el chat: el chat cambia y avisa que no coincide con el editor
 pickOther();answer='Solo en el chat';const n3=opens().length;
 await p.handle({type:'selectProject'});
 ok(opens().length===n3 && p.project===OTRO && snap().projectInWindow===false,'"Solo en el chat" cambia el chat sin abrirlo y marca que no coincide');
 // 4) Con el chat desincronizado, el selector ofrece abrirlo en el editor
 let items;vscode.window.showQuickPick=async it=>{items=it;return it[0]};
 await p.handle({type:'selectProject'});
 ok(items[0].kind2==='openCurrent' && /portafolio-prueba/.test(items[0].label) && opens().pop()[1].fsPath===OTRO,'si no coinciden, el selector ofrece "Abrir en el editor" como primera opción');
 // 5) Cancelar no cambia nada
 ws['arkon.manualRoot']='';p.manualRoot='';p.syncProject();
 pickOther();answer=undefined;const n5=opens().length;
 await p.handle({type:'selectProject'});
 ok(opens().length===n5 && p.project===PROJ,'si cierra la pregunta, no cambia nada');
 // 6) Editor Arkon: lo abre directo, sin preguntar
 vscode.env.appName='Arkon';vscode.StatusBarAlignment={Left:1,Right:2};asked=[];
 pickOther();const n6=opens().length;
 await p.handle({type:'selectProject'});
 ok(asked.length===0 && opens().length===n6+1 && opens().pop()[1].fsPath===OTRO,'en el editor Arkon lo abre directamente, sin preguntar');
 // 7) Ajuste never: nunca abre
 vscode._conf.openProjectInEditor='never';pickOther();const n7=opens().length;
 await p.handle({type:'selectProject'});
 ok(opens().length===n7 && p.project===OTRO,'con openProjectInEditor=never solo cambia el chat');
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
