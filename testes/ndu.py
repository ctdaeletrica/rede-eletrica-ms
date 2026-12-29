import sys,json,pyogrio,numpy as np,pandas as pd
p='/vsizip/'+sys.argv[1]+'/Energisa_MS_404_2025-12-31_V11_20260830-0339.gdb'; D='/home/user/rede-energisa-cg/dados/'
def rd(l,c=None,w=None):
    m,_,g,f=pyogrio.raw.read(p,layer=l,columns=c,where=w,read_geometry=False); return pd.DataFrame(dict(zip(m['fields'],f)))
P=[f'POT_{i:02}' for i in range(1,97)]; W="MUN='5002704'"
c=rd('CRVCRG').set_index(['COD_ID','TIP_DIA'])[P]; k={'DU':5/7,'SA':1/7,'DO':1/7}; cur=c.index.get_level_values(0).unique()
FC={a:sum(k[d]*c.loc[(a,d)].values.mean() for d in k)/max(c.loc[(a,d)].values.max() for d in k) for a in cur}
u=rd('UCBT_tab',['UNI_TR_MT','TIP_CC','SIT_ATIV','CLAS_SUB','MUN','ENE_10','ENE_11','ENE_12'],W); u=u[u.SIT_ATIV=='AT']; u['C']=u[['ENE_10','ENE_11','ENE_12']].max(axis=1)
u['fc']=u.TIP_CC.map(FC); u['fp']=np.where(u.CLAS_SUB.str.startswith('IN'),.92,.95); u['Dm']=u.C/(u.fc*u.fp*730)
print(u.groupby(u.CLAS_SUB.str[:2]).fc.describe().round(2).to_string())
T=pd.DataFrame(json.load(open(D+'transformadores.json'))).rename(columns={0:'id',3:'kva',10:'pos',13:'uc'}); C=json.load(open(D+'carga.json')); T['pk']=[x[0] for x in C]
s=u.groupby('UNI_TR_MT').Dm.sum(); T['soma']=T.id.map(s).fillna(0)/T.kva*100; T['curva']=T.pk/.95/T.kva*100; t=T[T.pk>0]
print(t[['curva','soma']].describe(percentiles=[.25,.5,.75,.9]).round(0)); 
for a in('curva','soma'): print(a,{l:int((t[a]>l).sum()) for l in (91,100)})
print('coincidencia implicita mediana',(t.curva/t.soma).median()); print(t[t.id=='10242866'][['curva','soma']])
print('kva>112.5',(t.kva>112.5).sum(),'pos',t.pos.value_counts().to_dict())
g=rd('UNTRMT',['COD_ID','MUN','TIP_TRAFO','TIP_UNID','CAP_ELO','POSTO'],W); print(g.groupby(['TIP_TRAFO','TIP_UNID','POSTO']).size())
