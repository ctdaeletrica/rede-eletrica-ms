# Rede elétrica MS

Mapa da rede de distribuição das 74 cidades atendidas pela Energisa em Mato Grosso do Sul, com as linhas de transmissão. Escolha a cidade, digite um endereço e veja o transformador provável, o cabo e a tensão da rede, o carregamento estimado e se um projeto solar em kW cabe nele.

App independente, sem vínculo com a Energisa ou a ANEEL. Os resultados são estimativas para triagem: quem decide é a distribuidora, no orçamento de conexão.

## Usar

- **Sem instalar:** <https://ctdaeletrica.github.io/rede-eletrica-ms>
- **Android:** [baixar o APK](https://github.com/ctdaeletrica/rede-eletrica-ms/raw/downloads/rede-ms-1.5.apk) (12 MB). Se tiver a versão antiga, "Rede CG", desinstale antes.
- **Windows:** [baixar o programa](https://github.com/ctdaeletrica/rede-eletrica-ms/raw/downloads/rede-ms-1.6.exe) (49 MB) e abrir com dois cliques. O Windows pode avisar que ele não tem assinatura digital.

## Dados

- Rede, consumo e geração: ANEEL, Base de Dados Geográfica da Distribuidora (BDGD), Energisa MS, posição de 31/12/2025.
- Endereços: IBGE, CNEFE 2022.
- Transmissão: linhas de 69 e 138 kV da mesma BDGD; linhas e subestações de 230 kV ou mais, da EPE (WebMap, sistema elétrico existente).
- Ruas ao fundo: © colaboradores do OpenStreetMap.

Os códigos de cabo, isolação e chaves seguem o Manual de Instruções da BDGD, revisão 5, anexo II. A bitola vem do código de resistência regulatória.

`dados/<código do IBGE>/` tem a rede de cada cidade, `dados/cidades.json` a lista e `dados/transmissao.json` a transmissão do estado. São totais por transformador. Não há dados de clientes individuais.

Para atualizar, baixe a BDGD em <https://dadosabertos-aneel.opendata.arcgis.com> e o CNEFE em <https://ftp.ibge.gov.br>:

```bash
pip install pyogrio pandas shapely
python extrair.py Energisa_MS.gdb dados
python carregamento.py Energisa_MS.gdb dados
python enderecos.py PASTA_CNEFE dados
python cidades.py municipios.json dados
python transmissao.py Energisa_MS.gdb linhas.json subestacoes.json ms.json dados
```

Os três primeiros aceitam códigos do IBGE no fim, para refazer só algumas cidades. O começo de cada arquivo diz de onde vêm as entradas. A pasta `.gdb` descompactada é bem mais rápida que o `.zip`.

## Rodar

`python -m http.server 8000` e abra <http://localhost:8000>. O GPS exige https ou localhost.

## Android

`android/build.sh` gera o APK com o mapa dentro. A chave de assinatura não fica neste repositório.

## Windows

`windows/build.sh SAIDA.exe` gera um executável único, com o mapa dentro. Ele serve a página só para o próprio computador (127.0.0.1:47318) e abre em janela do Edge ou do Chrome. Os projetos salvos ficam em `%LOCALAPPDATA%\RedeCG`.
