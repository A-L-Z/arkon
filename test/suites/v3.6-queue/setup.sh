rm -rf proj home /tmp/t7-store /tmp/t7-eyes-store /tmp/t7-connect-store /tmp/t7-models-store /tmp/t7-local-store /tmp/t7-v53-store /tmp/t7-v54-store /tmp/t7-v55-store /tmp/t7-v56-store /tmp/t7-v57-store /tmp/t7-v57-home /tmp/t7-v59-store /tmp/t7_ollama_installed /tmp/t7_ollama_running /tmp/t7-v55-remote /tmp/t7-v55-local /tmp/t7-ghremote /tmp/t7-v5-store /tmp/t7-v6-store /tmp/t7_* && mkdir -p home proj/src && cd proj && git init -q -b main && git config user.email t@t && git config user.name T && \
python3 -c "
L=['// app']+['const A = 1;']+['// linea %d'%i for i in range(3,19)]+['const B = 10;']+['// fin']
open('src/app.js','w').write('\n'.join(L))" && echo '{"name":"proj","scripts":{"test":"node -e \"process.exit(0)\""}}' > package.json && git add -A && git commit -qm init && echo READY
