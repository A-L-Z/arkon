rm -rf proj home /tmp/t6-store /tmp/t6_* && mkdir -p home proj/src && cd proj && git init -q -b main && git config user.email t@t && git config user.name T && \
printf 'const app = require("express")();\napp.listen(5001);\n' > src/app.js && echo '{"name":"proj","scripts":{"test":"echo ok"}}' > package.json && git add -A && git commit -qm init && echo READY
