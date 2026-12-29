"""Estima o carregamento por transformador, seguindo a NDU 006 da Energisa (v7.0, 12/2024).
- Pico provável: consumo mensal x curvas típicas da BDGD, somadas hora a hora, mais iluminação pública. A norma manda
  verificar no horário de ponta do transformador (11.3.3, p. 109 e 110).
- Pico máximo: soma das demandas individuais, Dm = C / (FC x FP x 730), com C = maior mês dos últimos três (Tabela 01, p. 161).
  A Tabela 03 não traz fator de carga residencial: usa o da curva típica de cada cliente. Não desconta a diversidade.
- FP 0,95 para residência e comércio e 0,92 para indústria (Tabela 01). Iluminação pública: 0,92, que é escolha nossa.
uso: python carregamento.py BDGD PASTA_DADOS [código_ibge ...]   (sem código, todas as da Energisa em PASTA_DADOS)
Saída <código>/carga.json, uma linha por transformador, na mesma ordem de transformadores.json:
[pico provável kVA, hora do pico, menor consumo típico kW entre 10h e 14h, kWh do mês de maior consumo, pico máximo kVA]"""
import sys,json,os,numpy as np,pandas as pd
from bdgd import abre
rd=abre(sys.argv[1]); saida=sys.argv[2]
E=[f'ENE_{i:02}' for i in range(1,13)]; P=[f'POT_{i:02}' for i in range(1,97)]
c=rd('CRVCRG').set_index(['COD_ID','TIP_DIA'])[P]
# na base da Elektro o último quarto de hora vem zerado em todas as curvas, até na iluminação: usa a média dos vizinhos
if (c.POT_96==0).all(): c['POT_96']=(c.POT_95+c.POT_01)/2
def gera(mun,out):
    u=rd('UCBT_tab',['UNI_TR_MT','TIP_CC','SIT_ATIV','CLAS_SUB','MUN']+E,mun); ip=rd('PIP',['UNI_TR_MT','TIP_CC','SIT_ATIV','MUN']+E,mun)
    ids=[r[0] for r in json.load(open(out+'/transformadores.json',encoding='utf-8'))]; ix={k:i for i,k in enumerate(ids)}
    # só unidades ativas: o consumo das desligadas durante o ano não volta
    u=u[(u.SIT_ATIV=='AT')&u.UNI_TR_MT.isin(ix)].assign(ip=False); ip=ip[(ip.SIT_ATIV=='AT')&ip.UNI_TR_MT.isin(ix)].assign(ip=True)
    u['fp']=np.where(u.CLAS_SUB.str.startswith('IN'),.92,.95); ip['fp']=.92
    x=pd.concat([u,ip]).groupby(['ip','fp','TIP_CC','UNI_TR_MT'])[E].sum()
    dias=np.array([31,28,31,30,31,30,31,31,30,31,30,31]); prop={'DU':5/7,'SA':1/7,'DO':1/7}
    n=len(ids); L=np.zeros((n,12,3,96),'f4'); V=np.zeros_like(L); M=np.zeros((n,12)); hi=np.zeros(n) # L em kW só de clientes; V em kVA com iluminação
    for (publ,fp,tc),g in x.groupby(level=[0,1,2]):
        cv=np.array([c.loc[(tc,k)].values for k in prop]); dia=.25*(np.array(list(prop.values()))@cv.sum(1)); fc=dia/24/cv.max()
        i=np.array([ix[k] for k in g.index.get_level_values(3)]); w=(g.values/dia/dias)[:,:,None,None]*cv[None,None]
        V[i]+=(w/fp).astype('f4')
        if publ: hi[i]+=(w/fp).reshape(len(i),-1).max(1) # lâmpadas acendem juntas
        else: L[i]+=w.astype('f4'); M[i]+=g.values
    # C é o maior mês de cada cliente, então soma cliente a cliente
    FCc={tc:sum(prop[k]*c.loc[(tc,k)].values.mean() for k in prop)/max(c.loc[(tc,k)].values.max() for k in prop) for tc in u.TIP_CC.unique()}
    dm=u[E[-3:]].max(axis=1)/(u.TIP_CC.map(FCc)*u.fp*730); np.add.at(hi,u.UNI_TR_MT.map(ix).values,dm.values)
    f=V.reshape(n,-1); pk=f.max(1); h=(f.argmax(1)%96)/4; mid=L[:,:,:,40:56].min(axis=(1,2,3)); pk[M.sum(1)==0]=0; hi=np.where(pk>0,np.maximum(hi,pk),0)
    # conferência: a energia reconstruída tem de bater com a informada
    rec=(L.sum(3)*.25*np.array([5/7,1/7,1/7])).sum(2)*dias; erro=abs(rec-M).max()
    with open(out+'/carga.json','w',encoding='utf-8',newline='\n') as a: a.write('[\n'+',\n'.join(json.dumps([round(float(pk[i]),1),int(h[i]),round(float(mid[i]),1),int(round(M[i].max())),round(float(hi[i]),1)],separators=(',',':')) for i in range(len(ids)))+'\n]')
    return (pk>0).sum(),n,M.sum(),erro
for m in sys.argv[3:] or sorted(d for d in os.listdir(saida) if d.isdigit() and '"dist":"ELK"' not in open(f'{saida}/{d}/base.json',encoding='utf-8').read(40)): print(m,'com carga %d de %d, %.0f kWh no ano, erro máximo de energia %.3f kWh'%gera(m,f'{saida}/{m}'),flush=True)
