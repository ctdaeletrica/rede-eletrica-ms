#!/bin/bash
# uso: BT=pasta/build-tools JAR=android.jar CHAVE=chave.jks SENHA_ARQ=senha.txt ./build.sh saida.apk
set -euo pipefail
cd "$(dirname "$0")"; O=$(mktemp -d); trap 'rm -rf "$O"' EXIT
mkdir -p "$O/a/assets/www" "$O/c" "$O/d"
cp -r ../index.html ../app.js ../lib ../dados ../manifest.webmanifest ../icone-192.png ../icone-512.png "$O/a/assets/www/"
"$BT/aapt2" compile --dir res -o "$O/r.zip"
"$BT/aapt2" link -o "$O/u.apk" -I "$JAR" --manifest AndroidManifest.xml "$O/r.zip"
# -parameters: sem ele, o D8 34 falha com classes do Java 21
javac -parameters -nowarn -source 11 -target 11 -classpath "$JAR" -d "$O/c" src/com/redecg/app/*.java
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$JAR" --output "$O/d" $(find "$O/c" -name '*.class')
(cd "$O/d" && jar uf "$O/u.apk" classes.dex)
# pelo jar, e não pelo -A do aapt2: no Windows ele grava os caminhos com barra invertida e o app abre vazio
(cd "$O/a" && jar uf "$O/u.apk" assets)
"$BT/zipalign" -f 4 "$O/u.apk" "$O/z.apk"
java -jar "$BT/lib/apksigner.jar" sign --ks "$CHAVE" --ks-pass "file:$SENHA_ARQ" --out "$1" "$O/z.apk"
