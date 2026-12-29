"""Extrai da BDGD (ANEEL) os dados de cada município para o mapa.
uso: python extrair.py BDGD PASTA_DADOS [código_ibge ...]   (requer pyogrio pandas shapely)
BDGD é o .gdb.zip ou a pasta .gdb já descompactada, que é bem mais rápida. Sem código, faz todos os de MS com 50 transformadores ou mais.
Grava PASTA_DADOS/<código>/*.json"""
import sys,json,re,os,shutil,numpy as np,pandas as pd,shapely
from collections import Counter
from bdgd import abre
rd=abre(sys.argv[1]); saida=sys.argv[2]
q=lambda v:int(round(v*1e5))
# Neoenergia Elektro (385): o campo de bitola junta 25 a 185 mm² em "200 mm²" e diz 50 mm² onde o código patrimonial é 50, que vale 240 mm² (fica "50 ou 240", com aviso no app).
# O código patrimonial A4 separa os casos e bate com a base da Energisa, então a bitola vem dele.
A4={'02':'2 AWG','03':'250 MCM','04':'4 AWG','06':'6 AWG','11':'1/0 AWG','12':'2/0 AWG','13':'3/0 AWG','14':'4/0 AWG','15':'101,8 MCM','16':'176,9 MCM','21':'266,8 MCM','23':'336,4 MCM','26':'465,4 MCM','27':'477 MCM','29':'636 MCM','31':'795 MCM','42':'25 mm²','43':'35 mm²','44':'50 mm²','45':'70 mm²','47':'120 mm²','48':'150 mm²','49':'185 mm²','50':'240 mm²','51':'300 mm²'}
for v,k in {10:(60,61,72),16:(62,63,73),25:(64,67,74),35:(65,68,76),50:(69,79,80),70:(70,81,83),95:(84,),120:(85,),240:(87,)}.items(): A4.update({str(i):f'{v} mm²' for i in k})
CT=['COD_ID','CTMT','SUB','POT_NOM','CAP_ELO','TIP_TRAFO','TEN_LIN_SE','FAS_CON_P','POSTO','POS','ARE_LOC','DAT_CON','BANC','SIT_ATIV','MUN']
def gera(mun,out):
    os.makedirs(out,exist_ok=True)
    t=rd('UNTRMT',CT,mun,True)
    idx={c:i for i,c in enumerate(t.COD_ID)}
    u=rd('UCBT_tab',['UNI_TR_MT','BRR','CEP','SIT_ATIV','MUN'],mun); u=u[(u.SIT_ATIV=='AT')]
    u['BRR']=u.BRR.str.strip().str.upper(); nuc=u.groupby('UNI_TR_MT').size()
    mode=lambda s:s.value_counts().index[0]
    br=u.groupby('UNI_TR_MT').BRR.agg(mode); cep=u.groupby('UNI_TR_MT').CEP.agg(mode)
    g=rd('UGBT_tab',['UNI_TR_MT','POT_INST','SIT_ATIV','MUN'],mun); g=g[g.SIT_ATIV=='AT']
    gn=g.groupby('UNI_TR_MT').size(); gk=g.groupby('UNI_TR_MT').POT_INST.sum()
    e=rd('EQTRMT',['UNI_TR_MT','TEN_PRI']); e=e[e.UNI_TR_MT.isin(idx)].drop_duplicates('UNI_TR_MT').set_index('UNI_TR_MT').TEN_PRI
    s=rd('SUB',['COD_ID','NOME'],geo=True)
    c=rd('CTMT',['COD_ID','NOME','SUB','TEN_NOM'])
    pn=set(rd('PONNOT',['COD_ID','MUN'],mun).COD_ID)
    mt=rd('SSDMT',['PN_CON_1','PN_CON_2','CTMT','FAS_CON','TIP_CND','COMP'],geo=True); mt=mt[mt.PN_CON_1.isin(pn)|mt.PN_CON_2.isin(pn)]
    bt=rd('SSDBT',['UNI_TR_MT','FAS_CON','TIP_CND','COMP'],geo=True); bt=bt[bt.UNI_TR_MT.isin(idx)]
    feeds=sorted(set(t.CTMT)|set(mt.CTMT)); c=c.set_index('COD_ID'); sn=s.set_index('COD_ID').NOME
    feeds=[f for f in feeds if f in c.index]; fi={f:i for i,f in enumerate(feeds)}
    kv=lambda x:{'39':7.96,'49':13.8,'58':19.92,'72':34.5}.get(str(x))
    F=[[c.NOME[f],sn.get(c.SUB[f],''),kv(c.TEN_NOM[f])] for f in feeds]
    def paths(gs):
        m=shapely.line_merge(shapely.union_all(np.array(list(gs)),grid_size=1e-6)); r=[]
        for l in shapely.get_parts(m):
            if l.geom_type!='LineString' : continue
            a=np.round(shapely.get_coordinates(shapely.simplify(l,1.5e-5))*1e5).astype(int)
            if len(a)<2: continue
            r.append([int(v) for v in a[0]]+[int(v) for v in np.diff(a,axis=0).ravel()])
        return r
    def dump(n,rows):
        with open(f'{out}/{n}.json','w',encoding='utf-8',newline='\n') as f: f.write('[\n'+',\n'.join(json.dumps(r,separators=(',',':'),ensure_ascii=False) for r in rows)+'\n]')
    bn=sorted(set(br)); bi={b:i for i,b in enumerate(bn)}
    R=[]
    for r in t.itertuples():
        k=r.COD_ID; d=r.DAT_CON.split('/'); elo=re.sub(r'^0+(?=\d)','',(r.CAP_ELO or '').strip())
        R.append([k,q(r.g.x),q(r.g.y),float(r.POT_NOM),r.TIP_TRAFO,fi.get(r.CTMT,-1),elo,round(float(r.TEN_LIN_SE)*1000),kv(e.get(k)),r.POSTO,r.POS,r.ARE_LOC,'-'.join(d[::-1]),int(nuc.get(k,0)),int(gn.get(k,0)),round(float(gk.get(k,0)),1),bi.get(br.get(k),-1),cep.get(k,'')])
    dump('transformadores',R)
    M=[]
    cabos=sorted(set(mt.TIP_CND)|set(bt.TIP_CND)); ci={c:i for i,c in enumerate(cabos)}
    # cabeçalho: alimentador, nº de fases, cabo, letras das fases (A=1 B=2 C=4 N=8)
    fas=lambda v:sum(b for l,b in (('A',1),('B',2),('C',4),('N',8)) if l in v)
    for (f,fc,cb),x in mt.groupby(['CTMT','FAS_CON','TIP_CND']):
        if f in fi: M+=[[fi[f],sum(fc.count(l) for l in 'ABC'),ci[cb],fas(fc)]+z for z in paths(x.g)]
    dump('rede-mt',M)
    B=[]
    # cabeçalho: transformador, cabo, letras das fases
    for (f,fc,cb),x in bt.groupby(['UNI_TR_MT','FAS_CON','TIP_CND']): B+=[[idx[f],ci[cb],fas(fc)]+z for z in paths(x.g)]
    dump('rede-bt',B)
    L=[]
    t['b']=t.COD_ID.map(br); t['n']=t.COD_ID.map(nuc).fillna(0); t['x']=[a.x for a in t.g]; t['y']=[a.y for a in t.g]
    for b in bn:
        x=t[(t.b==b)&(t.ARE_LOC=='UB')]
        L.append([b,q(x.x.median()) if len(x) else None,q(x.y.median()) if len(x) else None,int(t[t.b==b].n.sum())])
    bx=[t.x.min(),t.y.min(),t.x.max(),t.y.max()]
    SB=[[r.NOME,q(r.g.centroid.x),q(r.g.centroid.y)] for r in s.itertuples() if bx[0]<r.g.centroid.x<bx[2] and bx[1]<r.g.centroid.y<bx[3]]
    # códigos do Manual da BDGD rev. 5, anexo II
    sc=rd('SEGCON',['COD_ID','GEOM_CAB','FORM_CAB','BIT_FAS_1','BIT_NEU','MAT_FAS_1','MAT_NEU','ISO_FAS_1','R_REGUL','CNOM','CMAX','R1','DIST','A4_FAS']).drop_duplicates('COD_ID').set_index('COD_ID')
    elk=str(sc.DIST.iloc[0])=='385'
    CB=[[str(sc.at[c,k]) for k in ['GEOM_CAB','BIT_FAS_1','BIT_NEU','MAT_FAS_1','MAT_NEU','ISO_FAS_1','R_REGUL']]+[float(sc.at[c,k]) for k in ['CNOM','CMAX','R1']]+((['50 ou 240 mm²',1] if sc.at[c,'A4_FAS']=='50' and sc.at[c,'BIT_FAS_1']=='30' else [A4.get(str(sc.at[c,'A4_FAS']),''),0]) if elk else []) for c in cabos]
    def pts(l,tipos=None,ex=[]):
        d=rd(l,['TIP_UNID','CTMT','MUN']+ex,mun,True); return [[str(r.TIP_UNID),q(r.g.x),q(r.g.y),fi.get(r.CTMT,-1)]+[getattr(r,e) for e in ex] for r in d.itertuples() if tipos is None or str(r.TIP_UNID) in tipos]
    # a chave fusível (22) fica de fora: quase toda é a do próprio transformador
    EQ=[r for r in pts('UNSEMT',ex=['P_N_OPE']) if r[0]!='22']+[r+['F'] for r in pts('UNREMT')]+[r+['F'] for r in pts('UNCRMT')]
    json.dump(dict(**({'dist':'ELK'} if elk else {}),alimentadores=F,bairros=L,subestacoes=SB,cabos=CB,equipamentos=EQ),open(f'{out}/base.json','w',encoding='utf-8',newline='\n'),ensure_ascii=False,separators=(',',':'))
    return len(R),int(t.n.sum()),len(M),len(B),sum(r[5]<0 for r in R)
if __name__=='__main__':
    n=Counter(rd('UNTRMT',CT,None,True).MUN); muns=sys.argv[3:] or sorted(m for m,v in n.items() if m.startswith('50') and v>=50)
    for m in muns:
        r=gera(m,f'{saida}/{m}')
        if not r[1]: shutil.rmtree(f'{saida}/{m}'); print(m,'fora: só passagem de rede, sem cliente da distribuidora',flush=True); continue
        print(m,'trafos %d, clientes %d, linhas MT %d, BT %d, sem alimentador %d'%r,flush=True)
