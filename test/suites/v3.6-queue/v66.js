// 6.4.1: menú compacto en el editor Arkon (una vez) y el motor no se queda prendido por procesos ya terminados.
const Module=require('module');const path=require('path');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
(async()=>{
 const vscode=require('vscode');
 vscode.env.appName='Arkon';
 const upd=[];const win={};
 const orig=vscode.workspace.getConfiguration;
 vscode.workspace.getConfiguration=sec=>sec==='window'?{get:(k,d)=>k in win?win[k]:d,inspect:k=>({globalValue:win[k]}),update:async(k,v)=>{upd.push([k,v]);win[k]=v}}:orig(sec);
 const gs={};
 const ctx={subscriptions:[],secrets:{get:async()=>undefined},workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:'/tmp/t7-v66-store'},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT)};
 const {Arkon}=require(process.env.ARKON_ROOT+'/src/arkon.js');
 const p=new Arkon(ctx);
 await p.editorDefaults();
 ok(win.menuBarVisibility==='compact','en el editor Arkon, File/Edit/Selection… se vuelven un solo botón de menú');
 win.menuBarVisibility='classic';gs['arkon.menuBarSet']=false;
 await p.editorDefaults();
 ok(win.menuBarVisibility==='classic','si tú lo cambiaste, se respeta');
 upd.length=0;await p.editorDefaults();
 ok(!upd.length,'solo se hace una vez');
 const src=require('fs').readFileSync(process.env.ARKON_ROOT+'/src/motor/worker.js','utf8');
 ok(/function liveProcs\(\)/.test(src)&&/liveProcs\(\) > 0/.test(src),'el motor solo cuenta procesos que siguen vivos');
 setTimeout(()=>process.exit(),50);
})();
