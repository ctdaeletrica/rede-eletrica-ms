#!/bin/sh
# uso: windows/build.sh SAIDA.exe  (precisa de Go; o ícone usa go-winres)
set -e
cd "$(dirname "$0")"
saida=$1
rm -rf www && mkdir www
cp -r ../index.html ../app.js ../lib ../dados ../manifest.webmanifest ../icone-192.png ../icone-512.png www/
go run github.com/tc-hib/go-winres@v0.3.3 simply --arch amd64 --icon ../icone-512.png --manifest gui --product-name "Rede elétrica MS" --file-description "Rede elétrica MS" --product-version 1.10.0.0 --file-version 1.10.0.0
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui" -o "$saida" .
