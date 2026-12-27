const {spawn,execSync}=require('child_process');const fs=require('fs'),os=require('os'),path=require('path');
const eyes=require(process.env.GITHUB_WORKSPACE+'/lib/eyes');
const B=[eyes.findBrowser(),'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];
(async()=>{for(const b of B)for(const extra of [[],['--do-not-de-elevate'],['--no-sandbox']]){
 const u=fs.mkdtempSync(path.join(os.tmpdir(),'d-'));const t=Date.now();
 const c=spawn(b,['--headless=new','--remote-debugging-port=0','--user-data-dir='+u,'--no-first-run','--disable-gpu',...extra,'about:blank'],{stdio:['ignore','pipe','pipe']});
 let o='';c.stderr.on('data',d=>o+=d);c.stdout.on('data',d=>o+=d);let ex=null;c.on('exit',(k,s)=>ex=k+'/'+s+' a los '+(Date.now()-t));c.on('error',e=>ex=e.message);
 let f=null;for(let i=0;i<40&&!f;i++){await new Promise(r=>setTimeout(r,500));if(fs.existsSync(path.join(u,'DevToolsActivePort'))||/listening/.test(o))f=Date.now()-t}
 console.log(path.basename(b),extra.join(),'listo:',f,'salida:',ex,'carpeta:',fs.readdirSync(u).slice(0,8).join(),'texto:',o.slice(0,500));try{execSync('taskkill /pid '+c.pid+' /T /F',{stdio:'ignore'})}catch{}
}process.exit()})();
