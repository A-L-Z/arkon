rm -rf proj /tmp/t3-store /tmp/t3_* && mkdir -p proj/src && cd proj && git init -q -b main && git config user.email t@t && git config user.name T && \
printf 'const express = require("express");\nconst API_KEY = "sk-live-abcdefghijklmnop1234567890";\nconst db = "postgres://admin:SuperSecreta99@localhost/db";\nconst app = express();\napp.listen(5001);\n' > src/app.js && \
printf 'const fs=require("fs");if(!fs.existsSync(__dirname+"/src/ok.txt")){console.error("FAIL: falta ok.txt");process.exit(1)}console.log("1 passing")\n' > test.js && \
printf 'require("http").createServer((q,r)=>r.end("hola")).listen(5199,()=>console.log("listo"))\n' > server.js && \
echo '{"name":"proj","scripts":{"test":"node test.js","dev":"node server.js"},"dependencies":{"express":"4"}}' > package.json && echo node_modules > .gitignore && git add -A && git commit -qm init
