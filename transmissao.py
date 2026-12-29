"""Gera transmissao.json (estado todo).  uso: python transmissao.py BDGD linhas.json subestacoes.json osm.json ms.json PASTA_PUB PASTA_DADOS [BDGD_ELEKTRO]
Linhas da Energisa (69 e 138 kV): camada SSDAT da BDGD. A tensão não vem na camada: sai dos transformadores (UNTRAT/EQTRAT) das subestações das pontas.
Linhas e subestações das outras transmissoras (230 kV ou mais): EPE, serviço SMA/ENG_Webmap_EPE_Sistema_Eletrico_Existente, camadas 9 e 8, em GeoJSON.
osm.json: subestações do OpenStreetMap (ODbL), pelo Overpass: nwr["power"="substation"] na área BR-MS, com "out tags center". Traz usinas, indústrias e as que faltam na BDGD, como a Mimoso 2.
ms.json: contorno do estado, API de malhas do IBGE.
PASTA_PUB: LINHA_TRANSMISSAO.csv e CAPACIDADE_TRANSFORMACAO.csv (dados.ons.org.br); siget-contrato-modulolinhatransmissao-subestacaoorigem-subestacaodestino.csv e gcem-linha-transmissao.csv (dadosabertos.aneel.gov.br); osml.json: way["power"~"^(line|cable)$"] do OpenStreetMap em MS, com "out tags geom".
BDGD_ELEKTRO (opcional): base da Neoenergia Elektro, que atende Três Lagoas, Selvíria e Brasilândia. Traz cabo e torres das linhas de lá.
As linhas de 69 kV ou mais que não estão em nenhuma base da ANEEL ou da EPE (usinas, CTEEP, Eletrosul) vêm do osml.json.
PASTA_PUB/dup.json: faixas declaradas de utilidade pública (SIGEL, PORTAL/Camadas_Downloads/10), só para o nome oficial e o ato de linhas que já estão no mapa. Faixa sem linha é obra só autorizada: não entra.
Códigos de cabo, torre, altura, esforço e tensão: Dicionário de Dados da ANEEL (Módulo 10 do PRODIST), nas tabelas abaixo só com o que aparece em MS.
Os códigos de tipo de cabo, circuito e estrutura da SIGET não têm tabela publicada: ficam de fora, sem deduzir.
Saída de torres.json: {t: [[material, estrutura, altura m, esforço daN]], p: [x,y,tipo,dx,dy,tipo,...]}.
Detalhes: K: [[cabo, material, disposição, condutores por fase, A nominal, A máxima, ohm/km R, ohm/km X]]; na linha, 5º item = índice do cabo de cada traçado e 6º = {km, c: [[cabo, km]], t: torres, o: ONS, g: SIGET, f: faixa e campos}.
Saída: {K, L: [[nome, kV (0 = não informado), dono, [[x,y,dx,dy,...], ...]]], S: [[nome, kV, dono, x, y, fonte]]}; x e y em 1e-5 grau."""
import sys,json,re,math,csv,unicodedata,shapely
from collections import defaultdict,Counter
from shapely.geometry import shape
from bdgd import abre
bd,fl,fs,fo,fm,pub,out=sys.argv[1:8]; rd=abre(bd); re_=abre(sys.argv[8]) if len(sys.argv)>8 else None; le=lambda f:json.load(open(f,encoding='utf-8'))
ms=shapely.union_all([shape(f['geometry']).buffer(0) for f in le(fm)['features']])
TEN={'82':69,'94':138}
KV={'49':'13,8','72':'34,5','82':'69','94':'138','84':'88'}
BIT={'2':'2 AWG','4':'6 AWG','13':'3/0 AWG','14':'4/0 AWG','22':'7,5 mm²','23':'9,53 mm²','25':'16 mm²','33':'120 mm²','36':'185 mm²','38':'300 mm²','40':'500 mm²','46':'266,8 MCM','49':'336,4 MCM','57':'556,5 MCM','58':'636 MCM','60':'795 MCM','132':'3/8"'}
MAT={'1':'aço','4':'aço zincado','5':'alumínio (CA)','6':'alumínio com alma de aço (CAA)'}
GEO={'1':'aérea compacta','3':'aérea horizontal','6':'aérea triangular','7':'aérea vertical'}
TMAT={'AC':'aço','CO':'concreto','EC':'compósito','FE':'ferro','MT':'metálica'}
TEST={'AT':'autoportante','CI':'circular','DT':'duplo T','RE':'retangular','TP':'trusspole'}
ALT=dict(zip(map(str,range(1,72)),'4.3 4.5 5 6 7 7.5 8 8.5 9 10 10.5 11 12 13 14 15 16 17 17.5 18 19 20 20.5 21 21.5 22 23 23.5 24 24.6 25 26 26.6 27 27.6 27.7 28 28.6 28.7 29 29.6 29.7 30 30.2 31 32 33 34 35 36 37 38 39 40 42 43 44 45 46 47 48 49 50 51 52 54 64 66 84 53 55'.split()))|{'72':'56'}
ESF=dict(zip(map(str,range(1,66)),'50 75 90 100 150 200 300 400 450 500 600 700 750 800 850 900 950 1000 1050 1100 1150 1200 1250 1300 1350 1400 1450 1500 1550 1600 1650 1700 1750 1800 2000 2400 2500 2600 2700 2800 2900 3000 3100 3200 3300 3400 3500 3600 3700 3800 3900 4000 4100 4200 4300 4400 4500 4600 4700 4800 4900 5000 5100 5600 5700'.split()))|{'73':'1900','74':'2100','75':'2200','76':'2300'}
LIG={'10':'estrela / estrela aterrada / triângulo','2':'triângulo / estrela aterrada','4':'estrela aterrada / estrela aterrada'}
eq=rd('EQTRAT',['UNI_TR_AT','TEN_PRI','TEN_SEC']); un=rd('UNTRAT',['COD_ID','SUB','PAC_1','PAC_2']); sub=dict(rd('SUB',['COD_ID','NOME']).values)
pt=defaultdict(set)
for u,a,b in eq.values: pt[u]|={TEN[t] for t in (a,b) if t in TEN}
kv=defaultdict(set); nome={}
for c,s,a,b in un.values:
    for p in (a,b):
        m=re.match(r'[A-Z]{3}(?=\d)',p)
        if m: kv[m[0]]|=pt[c]; nome.setdefault(m[0],re.sub(r'\b(D[aeo]s?)\b',lambda m:m[0].lower(),sub.get(s,'').title()))
COD={}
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
K=[]; ki={}; seg={}
sc=rd('SEGCON',['COD_ID','GEOM_CAB','BIT_FAS_1','MAT_FAS_1','CND_FAS','CNOM','CMAX','R1','X1','DESCR'])
# bitola que não existe em 69 ou 138 kV (16 mm² ou menos) é erro de cadastro: vale a descrição do mesmo cabo, se houver; senão o app avisa
fino={'4','22','23','25'}; base_=lambda c:re.match(r'\d*',c)[0]
dc={base_(c):d.strip() for c,b,d in sc[['COD_ID','BIT_FAS_1','DESCR']].values if str(b) in fino and re.fullmatch(r'[\d,]+ MCM',(d or '').strip())}
def rcc(b):
    n=float(re.match(r'[\d,]+',b)[0].replace(',','.')) if re.match(r'\d',b) else 0
    return 55.8/n if 'MCM' in b else 28.3/n if 'mm²' in b else {'4/0':.264,'3/0':.333,'2 A':.84}.get(b[:3],0)
def cabos(sc,pre=''):
    for r in sc.itertuples():
        b=str(r.BIT_FAS_1); n=(not pre and dc.get(base_(r.COD_ID))) or BIT.get(b,'')+(' (cadastro duvidoso)' if b in fino else '')
        # resistência que não combina com a bitola (fora de 0,85 a 1,6 vez a do alumínio) é erro de cadastro: sai R e X
        q=rcc(n) if 'duvidoso' not in n and str(r.MAT_FAS_1) in '56' else 0; ok=q and .85<float(r.R1)/q<1.6
        seg[pre+r.COD_ID]=(n,MAT.get(str(r.MAT_FAS_1),''),GEO.get(str(r.GEOM_CAB),''),int(r.CND_FAS or 0),float(r.CNOM),float(r.CMAX),float(r.R1) if ok else 0,float(r.X1) if ok else 0)
cabos(sc)
def cabo(c):
    k=seg.get(c)
    if not k: return -1
    if k not in ki: ki[k]=len(K); K.append(list(k))
    return ki[k]
# torres: um ponto por suporte da alta tensão
TT=[]; ti={}; TX=[]; L=[]; sem=[]; num=lambda v:float(v) if v else 0
def suportes(rd,d,tipos):
    tor=defaultdict(set); por=defaultdict(list)
    for n,a,b in zip(d.CT_COD_OP,d.PN_CON_1,d.PN_CON_2): tor[a].add(n); tor[b].add(n)
    pn=rd('PONNOT',['COD_ID','TIP_PN','ESTR','MAT','ESF','ALT'],None,True); pn=pn[pn.TIP_PN.isin(tipos)&pn.COD_ID.isin(tor)].drop_duplicates('COD_ID')
    for r in pn.itertuples():
        k=(TMAT.get(r.MAT,''),TEST.get(r.ESTR,''),num(ALT.get(str(r.ALT))),num(ESF.get(str(r.ESF))))
        if not any(k): continue
        if k not in ti: ti[k]=len(TT); TT.append(list(k))
        TX.append((round(r.g.y*1e5),round(r.g.x*1e5),ti[k]))
        for n in tor[r.COD_ID]: por[n].append(k)
    return por
d=rd('SSDAT',['CT_COD_OP','TIP_CND','COMP','PN_CON_1','PN_CON_2'],None,True)
d['k']=d.TIP_CND.map(cabo); por=suportes(rd,d,['TOR'])
def torres(v):
    h=sorted(k[2] for k in v if k[2]); return dict(n=len(v),m=Counter(' '.join(filter(None,k[:2])) or 'não informado' for k in v).most_common(),h=[h[0],round(sum(h)/len(h),1),h[-1]] if h else None)
for n,a in d.groupby('CT_COD_OP'):
    g=shapely.line_merge(shapely.union_all(a.g.values)); p=[re.sub(r'\s.*','',q) for q in n.split('/')]
    c=[kv.get(q) or kv.get(q.rstrip('0123456789')) for q in p]; c=[k for k in c if k]
    v=set.intersection(*c) if c else set(); v=v if len(v)==1 else set()
    t=[nome.get(q,'') for q in p]; tx=' - '.join(t) if len(t)==2 and all(t) and t[0]!=t[1] else ''
    if not v: sem.append(n)
    P=[]; I=[]
    for k,b in a.groupby('k'):
        f=deltas(shapely.line_merge(shapely.union_all(b.g.values))); P+=f; I+=[k]*len(f)
    km=a.groupby('k').COMP.sum().sort_values(ascending=False)/1000
    L.append([f'{tx} ({n})' if tx else n,v.pop() if v else 0,'Energisa MS',P,I,dict(km=round(a.COMP.sum()/1000,1),c=[[k,round(q,2)] for k,q in km.items() if k>=0],t=torres(por[n]))]); COD[id(L[-1])]=n
def eixo(p): return p.buffer(.0004).area/.0008*106
if re_:
    msb=ms.buffer(.01); shapely.prepare(msb); d=re_('SSDAT',['CT_COD_OP','TIP_CND','COMP','PN_CON_1','PN_CON_2'],None,True); d=d[[g is not None and g.intersects(msb) for g in d.g]].copy()
    q=re_('SEGCON',['COD_ID','GEOM_CAB','BIT_FAS_1','MAT_FAS_1','CND_FAS','CNOM','CMAX','R1','X1','DESCR']); cabos(q[q.COD_ID.isin(d.TIP_CND)],'E'); d['k']=('E'+d.TIP_CND).map(cabo); por=suportes(re_,d,['TOR','POS'])
    NE={'LD138KVRAMALBRASILANDIA2':'Três Lagoas 3 - Brasilândia 2','LDRAMALPETRFERTILIZANTES':'Ramal Petrobras Fertilizantes','LI138KVFIBRIAMAREC':'Fibria - Marechal Rondon'}
    for n,a in d.groupby('CT_COD_OP'):
        km=a.COMP.sum()/1000; u=shapely.union_all(a.g.values)
        if km<.3: continue
        # dois circuitos desenhados lado a lado: o comprimento da linha é o de um só
        nc=2 if km/eixo(u)>1.5 else 1; P=[]; I=[]
        for k,b in a.groupby('k'):
            f=deltas(shapely.line_merge(shapely.union_all(b.g.values))); P+=f; I+=[k]*len(f)
        c=a.groupby('k').COMP.sum().sort_values(ascending=False)/1000/nc
        L.append([f'{NE[n]} ({n})' if n in NE else n,138,'Neoenergia Elektro',P,I,dict(km=round(km/nc,1),c=[[k,round(z,2)] for k,z in c.items() if k>=0],t=torres(por[n]),w='ELK',**(dict(q=2) if nc>1 else {}))]); print('Elektro',n,round(km/nc,1),'km',nc,'circ.',len(por[n]),'torres')
dono=lambda s:'' if not s or s.strip()=='-' else re.split(r'\s+-\s+',s.strip())[0].title() if len(re.split(r'\s+-\s+',s.strip())[0])>5 else re.split(r'\s+-\s+',s.strip())[0]
for f in le(fl)['features']:
    if not f['geometry']: continue
    g=shape(f['geometry']); p=f['properties']
    if g.intersects(ms): L.append([(p['Nome'] or 'Linha de transmissão').replace('- lha ','- Ilha '),int(p['Tensao'] or 0),dono(p['Concession']),deltas(g),[],{}])
# subestações: as da Energisa (BDGD), depois EPE e OpenStreetMap, só o que ainda não apareceu a menos de 500 m
D=lambda a,x,y:math.hypot((a[3]-x)*1.04,(a[4]-y)*1.107)
S=[]
def poe(n,k,o,x,y,f,lim=500):
    x,y=round(x*1e5),round(y*1e5); q=min(S,key=lambda a:D(a,x,y),default=None)
    if q and D(q,x,y)<lim:
        if k and not q[1]: q[1]=k
        if f=='EPE' and k: q[1]=k; q[0]=n; q[2]=o; q[5]=f
        return
    S.append([n,k,o,x,y,f])
tit=lambda n:re.sub(r'\b(D[aeo]s?)\b',lambda m:m[0].lower(),n.title())
s_=rd('SUB',['NOME'],None,True)
for n,g in zip(s_.NOME,s_.g):
    if 'ABERTA' not in n and g.centroid.within(ms.buffer(.03)): poe(tit(n),'','Energisa MS',g.centroid.x,g.centroid.y,'BDGD',1)
for f in le(fs)['features']:
    g=shape(f['geometry']); p=f['properties']
    if g.within(ms.buffer(.03)): poe(re.sub(r'^SE ','',p['Nome']),p['Tensao'] or '',dono(p['Concession']),g.x,g.y,'EPE',150)
for e in sorted(le(fo)['elements'],key=lambda e:-len(e['tags'].get('voltage',''))):
    t=e['tags']; c=e.get('center',e); n=(t.get('name') or '').replace('Analrilândia','Anaurilândia')
    if t['power']!='substation' or not n or n=='Subestação Unset': continue
    k='/'.join(f'{int(v)/1000:g}'.replace('.',',') for v in sorted({v for v in t.get('voltage','').split(';') if v.isdigit()},key=int,reverse=True))
    poe(re.sub(r'^(Subesta[çc][ãa]o( de)?)[ -]*','',n).strip() or n,k,'Energisa MS' if t.get('operator','').startswith('Energisa') and 'Bio' not in t['operator'] else t.get('operator',''),c['lon'],c['lat'],'OSM')
if re_:
    msb=ms.buffer(.01); q=re_('SUB',['COD_ID','NOME'],None,True)
    SE_=[]
    for c,g in zip(q.COD_ID,q.g):
        if g is None or not g.centroid.within(msb): continue
        x,y=round(g.centroid.x*1e5),round(g.centroid.y*1e5); a=min(S,key=lambda a:D(a,x,y)); print('SE Elektro',c,'->',a[0],round(D(a,x,y)),'m'); SE_.append((c,a if D(a,x,y)<700 else None,x,y))
# tensão que a BDGD não informa: a da linha do OpenStreetMap que passa a menos de 60 m em pelo menos 80% do traçado
W=[(shapely.LineString([(p['lon'],p['lat']) for p in e['geometry']]),e['tags'].get('voltage','')) for e in le(pub+'/osml.json')['elements'] if e['tags'].get('line')!='busbar']
W=[(g,int(v)//1000) for g,v in W if v.isdigit() and int(v) in (69000,138000)]; ar=shapely.STRtree([g for g,_ in W])
for l in L:
    if l[1] or id(l) not in COD: continue
    c=Counter(); n=0
    for f in l[3]:
        x=y=0; P=[]
        for a in range(0,len(f),2): x+=f[a]; y+=f[a+1]; P.append((x/1e5,y/1e5))
        g=shapely.LineString(P)
        for i in range(max(2,int(g.length/.005))):
            p=g.interpolate((i+.5)/max(2,int(g.length/.005)),normalized=True); n+=1
            for v in {W[j][1] for j in ar.query(p,predicate='dwithin',distance=.00056)}: c[v]+=1
    if len(c)==1 and c.most_common(1)[0][1]>=.8*n: l[1]=c.most_common(1)[0][0]; l[5]['v']='OSM'
print('tensão pelo OSM:',[(COD[id(l)],l[1]) for l in L if id(l) in COD and 'v' in l[5]],'| ainda sem:',[COD[id(l)] for l in L if id(l) in COD and not l[1]])
# ---------- ONS, SIGET e GCEM: casa pelo par de subestações, pela tensão e pelo circuito
def tab(f):
    b=open(pub+'/'+f,'rb').read()
    try: x=b.decode('utf-8-sig')
    except UnicodeDecodeError: x=b.decode('latin-1')
    return list(csv.DictReader(x.splitlines(),delimiter=';'))
APE={'il solteira 2':'ilha solteira 2','campo grande2':'campo grande 2','marech rondon':'marechal rondon','n p primavera':'nova porto primavera','lha solteira':'ilha solteira'}
def lim(x):
    x=re.sub(r'[^a-z0-9]+',' ',unicodedata.normalize('NFD',x.lower()).encode('ascii','ignore').decode()).strip(); return APE.get(x,x)
f_=lambda v:float((v or '0').replace('.','').replace(',','.') if ',' in (v or '') else v or 0)
ons={}; sig={}
for r in tab('LINHA_TRANSMISSAO.csv'):
    m=re.search(r' C +(\d+)',r['nom_linhadetransmissao'])
    if m and not r['dat_desativacao'].strip(): ons[frozenset((lim(r['nom_subestacao_de']),lim(r['nom_subestacao_para']))),int(float(r['val_niveltensao_kv'])),m[1]]=r
for r in tab('siget-contrato-modulolinhatransmissao-subestacaoorigem-subestacaodestino.csv'):
    if r['DscSitLinTms']=='Ativa' and r['NumCaboCondutorLinhaTransm']: sig[frozenset((lim(r['NomSubestacaoOrigem']),lim(r['NomSubestacaoDestino']))),int(f_(r['NumTensaoBaseLinhaTransm'])),r['NumCcuLinTms']]=r
gc=defaultdict(list)
for r in tab('gcem-linha-transmissao.csv'):
    if r['CodMunSbeOri'][:2]=='50' or r['CodMunSbeDst'][:2]=='50': gc[r['NomAgente'],r['NomLin']].append(r)
def faixa(v):
    o=dict(l=f_(v[0]['MdaLngFaiSvc']))
    g=[r for r in v if r['IdcTipPop'].strip().upper()=='PG' and r['DscUndMdaCpoEle'].lower()=='kv/m' and r['DscUndMdaCpoMgt'].lower()=='ut']
    if g: o|=dict(e=max(f_(r['MdaCpoEle']) for r in g),b=max(f_(r['MdaCpoMgt']) for r in g),le=f_(g[0]['VlrRefCpoEle']),lb=f_(g[0]['VlrRefCpoMgt']),m='/'.join(sorted({r['IdcTipMda'].strip().upper() for r in g})),a=max(r['DatMda'] or '' for r in g)[:4])
    return o
# siglas das transmissoras na GCEM, só onde agente, pontas e circuito não deixam dúvida
GC={('anastacio','corumba 2','1'):('LINHA DE TRANSMISSAO CORUMBA SA','ANA-COR2'),('anastacio','corumba 2','2'):('LINHA DE TRANSMISSAO CORUMBA SA','ANA-COR2'),('anastacio','dourados','1'):('ELETROSUL CENTRAIS ELETRICAS S/A','ANA-DOU'),
 ('chapadao','paraiso 2','1'):('BRILHANTE TRANSMISSORA DE ENERGIA SA','CHA-PSO2'),('campo grande 2','paraiso 2','1'):('BRILHANTE TRANSMISSORA DE ENERGIA SA','PSO2-CGT'),('campo grande 2','imbirussu','1'):('BRILHANTE TRANSMISSORA DE ENERGIA SA','CGT-IMB'),
 ('chapadao','paraiso 2','2'):('NEOENERGIA PARAISO TRANSMISSAO DE ENERGIA ELETRICA S.A.','CAO-PSO2'),('campo grande 2','paraiso 2','2'):('NEOENERGIA PARAISO TRANSMISSAO DE ENERGIA ELETRICA S.A.','CGT2-PSO2'),
 ('campo grande 2','rio brilhante','1'):('NEOENERGIA DOURADOS TRANSMISSAO DE ENERGIA S.A.','RBE1-CGT2'),('nova porto primavera','rio brilhante','2'):('NEOENERGIA DOURADOS TRANSMISSAO DE ENERGIA S.A.','NPP1-RBE1'),('dourados 2','rio brilhante','1'):('NEOENERGIA DOURADOS TRANSMISSAO DE ENERGIA S.A.','RBE1-DOU2'),
 ('campo grande 2','imbirussu','2'):('NEOENERGIA DOURADOS TRANSMISSAO DE ENERGIA S.A.','CGT2-IMB1'),('dourados','dourados 2','2'):('NEOENERGIA DOURADOS TRANSMISSAO DE ENERGIA S.A.','DOU2-DOU1'),('ivinhema 2','nova porto primavera','2'):('NEOENERGIA DOURADOS TRANSMISSAO DE ENERGIA S.A.','NPP1-IVI2'),
 ('nova porto primavera','rio brilhante','1'):('PORTO PRIMAVERA TRANSMISSORA DE ENERGIA S A','NPP-RBT-C1'),('imbirussu','rio brilhante','1'):('PORTO PRIMAVERA TRANSMISSORA DE ENERGIA S A','RBT-IMB-C1'),('dourados 2','ivinhema 2','1'):('PORTO PRIMAVERA TRANSMISSORA DE ENERGIA S A','IV2-DO2-C1'),
 ('dourados','dourados 2','1'):('PORTO PRIMAVERA TRANSMISSORA DE ENERGIA S A','DO2-DOU-C1'),('ivinhema 2','nova porto primavera','1'):('PORTO PRIMAVERA TRANSMISSORA DE ENERGIA S A','NPP-IV2-C1'),
 ('chapadao','inocencia','1'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','INC-CHP-C1'),('chapadao','inocencia','2'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','INC-CHP-C2'),('chapadao','inocencia','3'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','INC-CHP-C3'),
 ('ilha solteira 2','inocencia','1'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','IS2-INC-C1'),('ilha solteira 2','inocencia','2'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','IS2-INC-C2'),('ilha solteira 2','inocencia','3'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','IS2-INC-C3'),
 ('ilha solteira','ilha solteira 2','1'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','ILS-IS2-C1'),('ilha solteira','ilha solteira 2','2'):('LINHAS DE TRANSMISSAO DO ITATIM S.A.','ILS-IS2-C2')}
EN={re.sub(r'\s+','',k[1]).replace('II','2').replace('AQUI','AQU1').replace('CGM01','CGMC1').replace('CGM02','CGMC2'):v for k,v in gc.items() if k[0].startswith('ENERGISA MATO GROSSO DO SUL')}
fora=[]; nf=0
for l in L:
    e=l[5]
    if id(l) in COD:
        n=COD[id(l)].replace(' ',''); a,_,b=n.partition('/'); v=EN.get(n) or EN.get(b+'/'+a)
        if v: e['f']=faixa(v); nf+=1
        continue
    m=re.match(r'LT \d+ kV (.+) - (.+), C(\d)',l[0])
    if not m: fora.append(l[0]); continue
    a,b=lim(m[1]),lim(m[2]); k=(frozenset((a,b)),l[1],m[3]); o=ons.get(k); g=sig.get(k)
    if o:
        e['o']=dict(km=f_(o['val_comprimento']),d=o['dat_entradaoperacao'][:10],a=o['nom_agenteproprietario'].strip().title(),r=f_(o['val_resistencia']),x=f_(o['val_reatancia']),b=f_(o['val_shunt']),l=f_(o['val_capacoperlongacomlimit']),c=f_(o['val_capacopercurtacomlimit']))
        z=[f_(o[q]) for q in ('val_capacidadeoperveraodialonga','val_capacidadeoperveraonoitelonga','val_capacoperinvernodialonga','val_capacoperinvernonoitelonga')]
        if all(z): e['o']['z']=z
        # em duas linhas o ONS traz a capacidade longa maior que a curta (campos trocados): vale a da SIGET
        if e['o']['l']>e['o']['c'] and g and f_(g['NumCpdCnteCutLinhaTransm'])>f_(g['NumCpdCnteLgaLinhaTransm'])>0: e['o']|=dict(l=f_(g['NumCpdCnteLgaLinhaTransm']),c=f_(g['NumCpdCnteCutLinhaTransm']),s=1)
    if g:
        q=int(f_(g['QtdTorLinTms'])); km=f_(g['NumEtnLinTms'])
        e['g']=dict(n=int(f_(g['NumCaboCondutorLinhaTransm'])),p=int(f_(g['NumCaboParaRaioLinhaTransm'])))
        # a SIGET às vezes conta só as torres da obra (3 torres em 232 km): só vale com vão médio de até 700 m
        if q and km/q<=.7: e['g']['t']=q
    v=gc.get(GC.get((*sorted((a,b)),m[3])))
    if v: e['f']=faixa(v); nf+=1
    if not o and not g: fora.append(l[0])
# linhas de 69 kV ou mais que só existem no OpenStreetMap: entram quando 40% ou mais do traçado fica a mais de 270 m das que já temos
def traco(l):
    for f in l[3]:
        x=y=0; P=[]
        for a in range(0,len(f),2): x+=f[a]; y+=f[a+1]; P.append((x/1e5,y/1e5))
        if len(P)>1: yield shapely.LineString(P)
ja=shapely.STRtree([g for l in L for g in traco(l)]); shapely.prepare(ms); N=[]
perto=lambda c,m:next(iter(sorted((D(a,round(c[0]*1e5),round(c[1]*1e5)),a[0]) for a in S if D(a,round(c[0]*1e5),round(c[1]*1e5))<m)),None)
for e in le(pub+'/osml.json')['elements']:
    t=e['tags']; v=[int(z) for z in t.get('voltage','').split(';') if z.isdigit()]
    if t.get('line') in ('busbar','bay') or not v or max(v)<60000: continue
    g=shapely.LineString([(p['lon'],p['lat']) for p in e['geometry']]); n=max(2,int(g.length*106/.4)); p=[g.interpolate((i+.5)/n,normalized=True) for i in range(n)]; p=[z for z in p if ms.contains(z)]
    if p and sum(not len(ja.query(z,predicate='dwithin',distance=.0025)) for z in p)>=.4*len(p) and g.length*106>.5: N.append([g,max(v)//1000,t])
# pedaços da mesma linha: juntam quando a emenda não é numa subestação
ju=True
while ju:
    ju=False
    for i in range(len(N)):
        for k in range(i+1,len(N)):
            if N[i][1]!=N[k][1]: continue
            a,b=N[i][0].coords,N[k][0].coords
            if any(math.dist(p,q)<.0003 and not perto(p,900) for p in (a[0],a[-1]) for q in (b[0],b[-1])):
                m=shapely.line_merge(shapely.union_all([N[i][0],N[k][0]]))
                if m.geom_type=='LineString': N[i][0]=m; del N[k]; ju=True; break
        if ju: break
for g,v,t in N:
    p=[perto(c,900) for c in (g.coords[0],g.coords[-1])]; p=list(dict.fromkeys(q[1] for q in p if q))
    o=t.get('operator','').replace('Eenrgia','Energia'); o='CTEEP' if o.startswith('CTEEP') else 'Eletrosul' if o.upper().startswith('ELETROSUL') else 'Neoenergia Elektro' if o=='Elektro' else 'Energisa MS' if o=='Energisa' else o
    e=dict(km=round(g.length*106,1),w='OSM'); w={'single':1,'double':2,'quad':4}.get(t.get('wires')); 
    if w: e['g']=dict(n=w)
    if t.get('circuits','').isdigit(): e['q']=int(t['circuits'])
    L.append([' - '.join(p) if len(p)==2 else f'Linha de {v} kV'+(f', {p[0]}' if p else ''),v,o,deltas(g),[],e]); print('OSM',L[-1][0],v,o,e)
for r in sig.values():
    if {lim(r['NomSubestacaoOrigem']),lim(r['NomSubestacaoDestino'])}=={'santa luzia ii','ute eldorado'}:
        for l in L:
            if l[5].get('w')=='OSM' and set(l[0].split(' - '))=={'UTE Eldorado','Santa Luzia 2'}: l[5]['g']=dict(n=int(f_(r['NumCaboCondutorLinhaTransm'])),p=int(f_(r['NumCaboParaRaioLinhaTransm'])),t=int(f_(r['QtdTorLinTms'])),l=f_(r['NumCpdCnteLgaLinhaTransm']),c=f_(r['NumCpdCnteCutLinhaTransm'])); print('SIGET 138',l[0],l[5])
# ato da ANEEL: a faixa cobre pelo menos 80% da linha, e a linha pelo menos 60% da faixa
U=[]
for f in le(pub+'/dup.json')['features']:
    p=f['properties']; g=shapely.make_valid(shape(f['geometry']))
    if p['OBJETO_TEXT'].startswith('Linhas') and g.intersects(ms) and '*' not in p['EMPREEM'] and not re.search(r'[Ss]ecc',p['EMPREEM']): U.append((g.buffer(.0008),g.length/2,p))
for l in L:
    g=shapely.union_all(list(traco(l))); c=[]
    cl=re.search(r', C(\d)$',l[0])
    for b,n,p in U:
        # circuitos lado a lado dividem a faixa: com número no ato, só vale o mesmo circuito
        cu=re.search(r'C(\d)\b',p['EMPREEM'])
        if cl and cu and cl[1]!=cu[1]: continue
        if b.intersects(g) and b.intersection(g).length>=.8*g.length and g.length>=.6*n: c.append((-g.length/n if n>g.length else -n/g.length,p))
    if c:
        p=min(c,key=lambda q:q[0])[1]; l[5]['u']=[re.sub(r'\s+',' ',p['EMPREEM']).strip(),p['ATO_LEGAL'].strip()]; print('ato',l[0],'<-',l[5]['u'],len(c))
print('com ONS',sum('o' in l[5] for l in L),'com SIGET',sum('g' in l[5] for l in L),'com faixa',nf,'| sem ONS nem SIGET:',fora)
# ---------- subestações: transformadores, barras, disjuntores, chaves e alimentadores
u=rd('UNTRAT',['COD_ID','SUB','POT_NOM','POT_F01','POT_F02','DAT_CON','SIT_ATIV']+[f'ENES_{m:02}' for m in range(1,13)]).merge(rd('EQTRAT',['UNI_TR_AT','TEN_PRI','TEN_SEC','LIG']),left_on='COD_ID',right_on='UNI_TR_AT')
det=defaultdict(lambda:dict(t=[]))
for r in u.sort_values('POT_NOM',ascending=False).to_dict('records'):
    det[r['SUB']]['t'].append([float(r['POT_NOM']),float(r['POT_F01'] or 0),float(r['POT_F02'] or 0),KV.get(r['TEN_PRI'],''),KV.get(r['TEN_SEC'],''),LIG.get(r['LIG'],''),str(r['DAT_CON'])[-4:],round(sum(float(r[f'ENES_{m:02}'] or 0) for m in range(1,13))/1000)])
for c,k in rd('BAR',['SUB','TEN_NOM']).drop_duplicates().values:
    if k in KV: det[c].setdefault('b',[]).append(KV[k])
q=rd('UNSEAT',['SUB','TIP_UNID'])
for c,t,n in q.groupby(['SUB','TIP_UNID']).size().reset_index().values:
    if t in ('29','33','19','20','30'): det[c].setdefault('c',{})[t]=int(n)
for c,n in rd('CTMT',['SUB','NOME'])[['SUB','NOME']].drop_duplicates().values: det[str(c).strip()].setdefault('a',[]).append(str(n).strip())
sb=rd('SUB',['COD_ID','NOME'],None,True)
for c,g in zip(sb.COD_ID,sb.g):
    if c not in det: continue
    x,y=round(g.centroid.x*1e5),round(g.centroid.y*1e5); q=next((s for s in S if s[3]==x and s[4]==y),None)
    if not q: continue
    o=det[c]; o['b']=sorted(o.get('b',[]),key=lambda v:-float(v.replace(',','.'))); o['a']=sorted(o.get('a',[]))
    if o['b']: q[1]='/'.join(o['b'])
    q.append({k:v for k,v in o.items() if v})
if re_:
    ids={c for c,*_ in SE_}; u=re_('UNTRAT',['COD_ID','SUB','POT_NOM','POT_F01','POT_F02','DAT_CON']+[f'ENES_{m:02}' for m in range(1,13)]); u=u[u.SUB.isin(ids)].merge(re_('EQTRAT',['UNI_TR_AT','TEN_PRI','TEN_SEC','LIG']),left_on='COD_ID',right_on='UNI_TR_AT')
    B=re_('BAR',['SUB','TEN_NOM']).drop_duplicates(); C=re_('UNSEAT',['SUB','TIP_UNID']); A=re_('CTMT',['SUB','NOME'])[['SUB','NOME']].drop_duplicates()
    for c,q,x,y in SE_:
        o=dict(t=[[float(r['POT_NOM']),float(r['POT_F01'] or 0),float(r['POT_F02'] or 0),KV.get(r['TEN_PRI'],''),KV.get(r['TEN_SEC'],''),LIG.get(r['LIG'],''),str(r['DAT_CON'])[-4:],round(sum(float(r[f'ENES_{m:02}'] or 0) for m in range(1,13))/1000)] for r in u[u.SUB==c].sort_values('POT_NOM',ascending=False).to_dict('records')],
            b=sorted({KV[k] for k in B[B.SUB==c].TEN_NOM if k in KV},key=lambda v:-float(v.replace(',','.'))),c={k:int(v) for k,v in C[C.SUB==c].TIP_UNID.value_counts().items() if k in ('29','33','19','20','30')},a=sorted(re.sub(r'\s+',' ',n).strip() for n in A[A.SUB==c].NOME))
        o={k:v for k,v in o.items() if v}
        # tensão do trafo que não aparece em nenhuma barra nem no nome da subestação é erro de cadastro: sai
        for z in o.get('t',[]):
            if sum(w[7]==z[7] for w in o['t'])>1: z[7]=-1 # mesma energia em trafos diferentes: valor repetido na base
            if z[3] not in o.get('b',[]) and z[3] not in (q[1].split('/') if q else []): z[3]=''
        for z in o.get('t',[]): z[7]=max(z[7],0)
        if not q: S.append([c,'/'.join(o.get('b',[])),'Neoenergia Elektro',x,y,'ELK',o]); continue
        # em subestação de outra fonte fica o que ela já tem; a Elektro completa
        if len(q)<7: q.append({})
        q[6]|={k:v for k,v in o.items() if k not in q[6]}|{'w':'ELK'}
        if o.get('b') and q[5]=='OSM': q[1]='/'.join(sorted(set(o['b'])|set(filter(None,q[1].split('/'))),key=lambda v:-float(v.replace(',','.'))))
        print('SE',q)
for r in tab('CAPACIDADE_TRANSFORMACAO.csv'):
    if r['id_estado']!='MS' or r['dat_desativacao'].strip(): continue
    q=next((s for s in S if s[5]=='EPE' and lim(s[0])==lim(r['nom_subestacao'])),None)
    if not q: print('trafo ONS sem subestação:',r['nom_subestacao']); continue
    if len(q)<7: q.append(dict(t=[]))
    q[6].setdefault('t',[]).append([f_(r['val_potencianominal_mva']),0,0,f"{f_(r['val_tensaoprimario_kv']):g}".replace('.',','),f"{f_(r['val_tensaosecundario_kv']):g}".replace('.',','),'',r['dat_entradaoperacao'][:4],0])
# linhas só com sigla: nome pelas subestações das pontas
for l in L:
    if '(' in l[0] or id(l) not in COD and (l[5].get('w')!='ELK'): continue
    k=Counter()
    for f in l[3]:
        x=y=0; P=[]
        for a in range(0,len(f),2): x+=f[a]; y+=f[a+1]; P.append((x,y))
        k[P[0]]+=1; k[P[-1]]+=1
    p=[]
    for x,y in (q for q,v in k.items() if v==1):
        q=min(S,key=lambda a:D(a,x,y))
        if D(q,x,y)<500 and q[0] not in p: p.append(q[0])
    if len(p)==2: l[0]=f'{p[0]} - {p[1]} ({l[0]})'
    elif len(p)>2: l[0]=f'{", ".join(p[:-1])} e {p[-1]} ({l[0]})'
for q in S:
    if q[2]=='Elektro': q[2]='Neoenergia Elektro'
json.dump(dict(K=K,L=L,S=S),open(out+'/transmissao.json','w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':'))
print(len(L),'linhas',Counter(l[1] for l in L),'|',len(S),'subestações | sem tensão:',sem)
print(Counter(a[5] for a in S))
TP=[]; px=py=0
for y,x,k in sorted(TX): TP+=[x-px,y-py,k]; px,py=x,y
json.dump(dict(t=TT,p=TP),open(out+'/torres.json','w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':'))
print(len(K),'cabos',len(TP)//3,'torres',len(TT),'tipos;',sum(len(q)>6 for q in S),'subestações com detalhes; sem cabo:',sum(k<0 for l in L for k in l[4]))
