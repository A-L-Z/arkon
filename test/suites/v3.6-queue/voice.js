const Module=require('module');const path=require('path');const fs=require('fs');
process.env.NODE_PATH=path.join(__dirname,'mock/node_modules');Module._initPaths();
const vscode=require('vscode');vscode._conf.verifyCommand='off';vscode._conf.flowMode='direct';vscode._conf.smallTaskAgent='codex';
vscode.env.appName='Arkon';
vscode.StatusBarAlignment={Left:1,Right:2};
const bar=[];vscode.window.createStatusBarItem=(id,align,prio)=>{const it={id,align,prio,shown:false,show(){this.shown=true},dispose(){}};bar.push(it);return it};
vscode.ProgressLocation={Notification:15};
vscode.window.withProgress=async(o,fn)=>fn({report(){}},{onCancellationRequested(){}});
const infos=[];let infoAnswer;vscode.window.showInformationMessage=async(m)=>{infos.push(m);return infoAnswer};
const errors=[];vscode.window.showErrorMessage=async(m)=>{errors.push(m)};
const STORE='/tmp/t7-voice-store';fs.rmSync(STORE,{recursive:true,force:true});
const ext=require(process.env.ARKON_ROOT+'/extension.js');
const voice=require(process.env.ARKON_ROOT+'/lib/voice.js');
// En Windows el programa incluido es un .exe; el falso es un .cmd
if(process.platform==='win32')voice.findWhisper=()=>fs.existsSync(path.join(__dirname,'bin','whisper-cli'))?path.join(__dirname,'bin','whisper-cli.cmd'):null;
const gs={'arkon.setupShown':true};const ctx={subscriptions:[],workspaceState:{get:(k,d)=>d,update:async()=>{}},globalState:{get:(k,d)=>k in gs?gs[k]:d,update:async(k,v)=>{gs[k]=v}},globalStorageUri:{fsPath:STORE},extensionUri:vscode.Uri.file(process.env.ARKON_ROOT+'')};
let p;vscode.window.registerWebviewViewProvider=(id,x)=>{p=x;return{dispose(){}}};ext.activate(ctx);
const sent=[];p.resolveWebviewView({visible:true,webview:{cspSource:'x',asWebviewUri:u=>({toString:()=>'x'}),options:{},html:'',postMessage:m=>{sent.push(m);return Promise.resolve(true)},onDidReceiveMessage:()=>({dispose(){}})},onDidChangeVisibility:()=>({dispose(){}}),onDidDispose:()=>({dispose(){}})});
const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)process.exitCode=1};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const of=t=>sent.filter(m=>m.type===t);
function wav(sec){const n=16000*sec,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(36+n*2,4);b.write('WAVE',8);b.write('fmt ',12);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);return b.toString('base64')}
(async()=>{
 await p.handle({type:'ready'});
 await wait(1000);
 const L=bar.filter(b=>b.align===1).sort((a,b)=>b.prio-a.prio).map(b=>b.text), R=bar.filter(b=>b.align===2).sort((a,b)=>b.prio-a.prio).map(b=>b.text);
 ok(bar.every(b=>b.shown&&b.command) && L.join(' ')==='$(home) $(files) $(search) $(source-control) $(debug-alt) $(extensions)' && R.join(' ')==='$(terminal) $(comment-discussion) $(settings-gear)','barra inferior tipo Zed: paneles a la izquierda; terminal, Arkon y ajustes a la derecha');
 const iv=vscode._calls.findIndex(c=>c[0]==='workbench.view.explorer'), ia=vscode._calls.findIndex(c=>c[0]==='workbench.view.extension.arkon');
 ok(ia>=0,'en el editor Arkon, el chat se abre solo al iniciar');
 ok(iv>=0 && iv<ia,'con un proyecto abierto, también se muestran sus archivos');
 const snap=of('snapshot').pop();
 ok(snap.nativeVoice===true && snap.inArkonEditor===true,'en el editor Arkon el micrófono graba en el chat');
 vscode.env.appName='Visual Studio Code';p.push();
 ok(of('snapshot').pop().nativeVoice===false,'en VS Code normal se usa el dictado del editor');
 vscode._conf.voiceInput='native';p.push();
 ok(of('snapshot').pop().nativeVoice===true,'el ajuste voiceInput=native lo fuerza');
 delete vscode._conf.voiceInput;vscode.env.appName='Arkon';
 // primera vez: pide permiso para descargar el modelo; si dice que no, no se descarga nada
 infoAnswer=undefined;
 await p.handle({type:'voiceAudio',data:wav(1)});
 ok(infos.length===1 && /57 MB/.test(infos[0]) && /sin enviar tu voz/.test(infos[0]),'la primera vez explica la descarga del modelo (57 MB, local)');
 ok(of('dictation').pop().final===null && !fs.existsSync(voice.modelPath(STORE,'base')),'si no acepta, no descarga ni transcribe');
 // acepta: se descarga (simulado) y transcribe
 infoAnswer='Descargar';
 voice.downloadModel=async(name,dir)=>{const f=voice.modelPath(dir,name);fs.mkdirSync(path.dirname(f),{recursive:true});const b=Buffer.alloc(11*1024*1024);b.writeUInt32LE(0x67676d6c,0);fs.writeFileSync(f,b);return f};
 await p.handle({type:'voiceAudio',data:wav(1)});
 const d=of('dictation').pop();
 ok(d.final==='Agrega un botón de exportar a Excel.','transcribe y deja el texto en el chat (sin [BLANK_AUDIO])');
 ok(fs.readFileSync('/tmp/t7_whisper_lang','utf8').trim()==='es','transcribe en español por defecto');
 ok(!fs.readdirSync(require('os').tmpdir()).some(f=>f.startsWith('arkon-voz-'+process.pid)),'borra el audio temporal');
 // segunda vez: ya no pregunta
 infos.length=0;
 await p.handle({type:'voiceAudio',data:wav(1)});
 ok(infos.length===0 && of('dictation').pop().final.startsWith('Agrega'),'la segunda vez ya no pregunta: el modelo queda guardado');
 // audio inválido
 errors.length=0;
 await p.handle({type:'voiceAudio',data:Buffer.from('no es audio').toString('base64')});
 ok(of('dictation').pop().final===null && /grabación|audio/i.test(errors[0]||''),'audio inválido: avisa y no rompe nada');
 // sin whisper: avisa cómo instalarlo
 const fake=path.join(__dirname,'bin','whisper-cli');fs.renameSync(fake,fake+'.off');
 errors.length=0;
 await p.handle({type:'voiceAudio',data:wav(1)});
 fs.renameSync(fake+'.off',fake);
 ok(/whisper\.cpp/.test(errors[0]||'') && /brew install whisper-cpp/.test(errors[0]||''),'sin whisper: explica cómo instalarlo');
 // micrófono denegado: ofrece el dictado del editor
 let offered=null;vscode.window.showWarningMessage=async(m,b)=>{offered=m;return undefined};
 await p.handle({type:'voiceError',name:'NotAllowedError'});
 ok(/permiso para usar el micrófono/.test(offered||''),'micrófono denegado: lo explica');
 process.exit();
})().catch(e=>{console.error('ERROR',e);process.exit(1)});
