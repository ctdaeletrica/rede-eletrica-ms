"""Gera transmissao.json (estado todo).  uso: python transmissao.py BDGD linhas.json subestacoes.json ms.json PASTA_DADOS
Linhas da Energisa (69 e 138 kV): camada SSDAT da BDGD. A tensão não vem na camada: sai dos transformadores (UNTRAT/EQTRAT) das subestações das pontas.
Linhas e subestações das outras transmissoras (230 kV ou mais): EPE, serviço SMA/ENG_Webmap_EPE_Sistema_Eletrico_Existente, camadas 9 e 8, em GeoJSON.
ms.json: contorno do estado, API de malhas do IBGE.
Saída: {L: [[nome, kV (0 = não informado), dono, [[x,y,dx,dy,...], ...]]], S: [[nome, kV, dono, x, y]]}; x e y em 1e-5 grau."""
import sys,json,re,shapely
from collections import defaultdict
from shapely.geometry import shape
from bdgd import abre
bd,fl,fs,fm,out=sys.argv[1:6]; rd=abre(bd); le=lambda f:json.load(open(f,encoding='utf-8'))
ms=shapely.union_all([shape(f['geometry']).buffer(0) for f in le(fm)['features']])
TEN={'82':69,'94':138}
eq=rd('EQTRAT',['UNI_TR_AT','TEN_PRI','TEN_SEC']); un=rd('UNTRAT',['COD_ID','SUB','PAC_1','PAC_2']); sub=dict(rd('SUB',['COD_ID','NOME']).values)
pt=defaultdict(set)
for u,a,b in eq.values: pt[u]|={TEN[t] for t in (a,b) if t in TEN}
kv=defaultdict(set); nome={}
for c,s,a,b in un.values:
    for p in (a,b):
        m=re.match(r'[A-Z]{3}(?=\d)',p)
        if m: kv[m[0]]|=pt[c]; nome.setdefault(m[0],re.sub(r'\b(D[aeo]s?)\b',lambda m:m[0].lower(),sub.get(s,'').title()))
def deltas(g):
    R=[]
    for l in shapely.get_parts(shapely.line_merge(shapely.simplify(g,.00008)) if g.geom_type!='LineString' else shapely.simplify(g,.00008)):
        f=[];px=py=0
        for x,y in l.coords:
            x,y=round(x*1e5),round(y*1e5)
            if f and x==px and y==py: continue
            f+=[x-px,y-py]; px,py=x,y
        if len(f)>=4: R.append(f)
    return R
L=[]; d=rd('SSDAT',['CT_COD_OP'],None,True); sem=[]
for n,a in d.groupby('CT_COD_OP'):
    g=shapely.line_merge(shapely.union_all(a.g.values)); p=[re.sub(r'\s.*','',q) for q in n.split('/')]
    c=[kv.get(q) or kv.get(q.rstrip('0123456789')) for q in p]; c=[k for k in c if k]
    v=set.intersection(*c) if c else set(); v=v if len(v)==1 else set()
    t=[nome.get(q,'') for q in p]; tx=' - '.join(t) if len(t)==2 and all(t) and t[0]!=t[1] else ''
    if not v: sem.append(n)
    L.append([f'{tx} ({n})' if tx else n,v.pop() if v else 0,'Energisa MS',deltas(g)])
dono=lambda s:'' if not s or s.strip()=='-' else re.split(r'\s+-\s+',s.strip())[0].title() if len(re.split(r'\s+-\s+',s.strip())[0])>5 else re.split(r'\s+-\s+',s.strip())[0]
for f in le(fl)['features']:
    if not f['geometry']: continue
    g=shape(f['geometry']); p=f['properties']
    if g.intersects(ms): L.append([p['Nome'] or 'Linha de transmissão',int(p['Tensao'] or 0),dono(p['Concession']),deltas(g)])
S=[]
for f in le(fs)['features']:
    g=shape(f['geometry']); p=f['properties']
    if g.within(ms.buffer(.03)): S.append([p['Nome'],p['Tensao'] or '',dono(p['Concession']),round(g.x*1e5),round(g.y*1e5)])
json.dump(dict(L=L,S=S),open(out+'/transmissao.json','w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':'))
from collections import Counter
print(len(L),'linhas',Counter(l[1] for l in L),'|',len(S),'subestações | sem tensão:',sem)
print([l[:3] for l in L[:12]]); print([l[:3] for l in L if l[2]!='Energisa MS']); print(S)
