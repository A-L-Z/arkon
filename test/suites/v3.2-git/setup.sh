rm -rf proj remote.git home /tmp/t4-store /tmp/t4_* && mkdir -p home proj/src && export HOME="$PWD/home" && cd proj && git init -q -b main && \
printf 'const app = require("express")();\napp.listen(5001);\n' > src/app.js && \
printf 'require("http").createServer((q,r)=>r.end("hola")).listen(5198,()=>console.log("listo"))\n' > server.js && \
echo '{"name":"proj","scripts":{"test":"echo ok","dev":"node server.js"}}' > package.json && echo node_modules > .gitignore && \
git -c user.name=Init -c user.email=init@x.io add -A && git -c user.name=Init -c user.email=init@x.io commit -qm init && git init -q --bare ../remote.git && git remote add origin https://github.com/alz/proj.git && git remote set-url --push origin ../remote.git && git -c user.name=Init -c user.email=init@x.io push -q -u origin main 2>/dev/null; git update-ref refs/remotes/origin/HEAD refs/remotes/origin/main 2>/dev/null; git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main; echo READY
