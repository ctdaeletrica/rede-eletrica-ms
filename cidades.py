"""Junta a lista de cidades do app.  uso: python cidades.py municipios.json PASTA_DADOS
municipios.json vem de https://servicodados.ibge.gov.br/api/v1/localidades/estados/50/municipios
Saída cidades.json: {passo, lista: [[código, nome, transformadores, clientes, MB]], grade: {"x,y": posição na lista}}.
A grade diz a cidade de cada quadrado de `passo` graus: a que tem mais transformadores ali."""
import sys,json,os
from collections import Counter,defaultdict
nomes={str(m['id']):m['nome'] for m in json.load(open(sys.argv[1],encoding='utf-8'))}; D=sys.argv[2]; P=.05
L=[]; G=defaultdict(Counter)
for m in sorted((d for d in os.listdir(D) if d.isdigit()),key=lambda m:nomes[m]):
    T=json.load(open(f'{D}/{m}/transformadores.json',encoding='utf-8'))
    mb=sum(os.path.getsize(f'{D}/{m}/{n}.json') for n in ('base','transformadores','rede-mt','rede-bt','carga'))/1e6
    for t in T: G[f'{int(t[1]/1e5//P)},{int(t[2]/1e5//P)}'][len(L)]+=1
    L.append([m,nomes[m],len(T),sum(t[13] for t in T),round(mb,1)])
json.dump(dict(passo=P,lista=L,grade={k:c.most_common(1)[0][0] for k,c in G.items()}),open(D+'/cidades.json','w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':'))
print(len(L),'cidades',sum(l[2] for l in L),'transformadores',sum(l[3] for l in L),'clientes',round(sum(l[4] for l in L)),'MB')
