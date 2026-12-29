# Rede elétrica MS

Mapa da rede de distribuição das 79 cidades de Mato Grosso do Sul, 74 da Energisa e 5 da Neoenergia Elektro, com as linhas de transmissão. Escolha a cidade, digite um endereço e veja o transformador provável, o cabo e a tensão da rede, o carregamento estimado e se um projeto solar em kW cabe nele.

App independente, sem vínculo com a Energisa, a Neoenergia ou a ANEEL. Os resultados são estimativas para triagem: quem decide é a distribuidora, no orçamento de conexão.

## Usar

- **Sem instalar:** <https://ctdaeletrica.github.io/rede-eletrica-ms>
- **Android:** [baixar o APK](https://github.com/ctdaeletrica/rede-eletrica-ms/raw/downloads/rede-ms-1.7.apk) (13 MB). Se tiver a versão antiga, "Rede CG", desinstale antes.
- **Windows:** [baixar o programa](https://github.com/ctdaeletrica/rede-eletrica-ms/raw/downloads/rede-ms-1.8.exe) (53 MB) e abrir com dois cliques. O Windows pode avisar que ele não tem assinatura digital.

## Dados

- Rede, consumo e geração: ANEEL, Base de Dados Geográfica da Distribuidora (BDGD), Energisa MS e Neoenergia Elektro (Três Lagoas, Selvíria, Anaurilândia, Brasilândia e Santa Rita do Pardo), posição de 31/12/2025.
- Endereços: IBGE, CNEFE 2022.
- Linhas de 69 e 138 kV, com cabo, torres e subestações: a mesma BDGD e a da Neoenergia Elektro (Três Lagoas, Selvíria e Brasilândia), posição de 31/12/2025.
- Linhas de 230 kV ou mais: traçado da EPE (WebMap), capacidade e parâmetros do ONS, condutores por fase e torres do SIGET (ANEEL).
- Faixa de servidão e campos elétrico e magnético: GCEM (ANEEL). Nome e ato de utilidade pública: SIGEL (ANEEL).
- Linhas de 138 kV e subestações de usinas e indústrias que não estão nessas bases, a tensão de algumas linhas e as ruas ao fundo: © colaboradores do OpenStreetMap, licença ODbL.

Cada ficha diz a fonte. O que a fonte não informa aparece como "não informado" ou não aparece: nada é deduzido, a não ser a potência em MVA, marcada como calculada.

Os códigos de cabo, isolação e chaves seguem o Manual de Instruções da BDGD, revisão 5, anexo II. A bitola vem do código de resistência regulatória.

`dados/<código do IBGE>/` tem a rede de cada cidade, `dados/cidades.json` a lista, `dados/transmissao.json` a transmissão do estado (linhas, cabos e subestações) e `dados/torres.json` as torres. São totais por transformador. Não há dados de clientes individuais.

Para atualizar, baixe a BDGD em <https://dadosabertos-aneel.opendata.arcgis.com> e o CNEFE em <https://ftp.ibge.gov.br>:

```bash
pip install pyogrio pandas shapely
python extrair.py Energisa_MS.gdb dados
python carregamento.py Energisa_MS.gdb dados
python extrair.py Elektro.gdb dados 5000807 5002308 5007554 5007802 5008305
python carregamento.py Elektro.gdb dados 5000807 5002308 5007554 5007802 5008305
python enderecos.py PASTA_CNEFE dados
python cidades.py municipios.json dados
python transmissao.py Energisa_MS.gdb linhas.json subestacoes.json osm.json ms.json PASTA_PUB dados Elektro.gdb
```

Os três primeiros aceitam códigos do IBGE no fim, para refazer só algumas cidades. O começo de cada arquivo diz de onde vêm as entradas. A pasta `.gdb` descompactada é bem mais rápida que o `.zip`.

## Rodar

`python -m http.server 8000` e abra <http://localhost:8000>. O GPS exige https ou localhost.

## Android

`android/build.sh` gera o APK com o mapa dentro. A chave de assinatura não fica neste repositório.

## Windows

`windows/build.sh SAIDA.exe` gera um executável único, com o mapa dentro. Ele serve a página só para o próprio computador (127.0.0.1:47318) e abre em janela do Edge ou do Chrome. Os projetos salvos ficam em `%LOCALAPPDATA%\RedeCG`.
