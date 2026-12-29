import sys,json,pyogrio,numpy as np,pandas as pd
p='/vsizip/'+sys.argv[1]+'/Energisa_MS_404_2025-12-31_V11_20260830-0339.gdb'; D='/home/user/rede-energisa-cg/dados/'
def rd(l,c=None,w=None):
    m,_,g,f=pyogrio.raw.read(p,layer=l,columns=c,where=w,read_geometry=False); return pd.DataFrame(dict(zip(m['fields'],f)))
W="MUN='5002704'"; E=[f'ENE_{i:02}' for i in range(1,13)]; P=[f'POT_{i:02}' for i in range(1,97)]
u=rd('UCBT_tab',['UNI_TR_MT','CTMT','TIP_CC','SIT_ATIV','CEG_GD','MUN']+E,W); ip=rd('PIP',['UNI_TR_MT','CTMT','TIP_CC','SIT_ATIV','MUN']+E,W)
c=rd('CRVCRG').set_index(['COD_ID','TIP_DIA'])[P]; T=pd.DataFrame(json.load(open(D+'transformadores.json'))); T=T.rename(columns={0:'id',3:'kva',4:'tipo',10:'pos'}); ix={k:i for i,k in enumerate(T.id)}; N=len(T)
dias=np.array([31,28,31,30,31,30,31,31,30,31,30,31]); prop={'DU':5/7,'SA':1/7,'DO':1/7}
def curvas(x,quad=False):
    L=np.zeros((N,3,96)); 
    x=x[(x.SIT_ATIV=='AT')&x.UNI_TR_MT.isin(ix)].copy(); e=x[E].values/dias; k=e.max(1)  # kWh/dia do pior mês de cada cliente
    Lm=np.zeros((N,12,3,96),'f4'); Q=np.zeros((N,12,3,96),'f4') if quad else None
    for tc,g in x.groupby('TIP_CC'):
        dia=.25*sum(prop[d]*c.loc[(tc,d)].values.sum() for d in prop); i=np.array([ix[z] for z in g.UNI_TR_MT]); ee=g[E].values/dias/dia
        a=np.zeros((N,12)); np.add.at(a,i,ee); b=np.zeros((N,12)); np.add.at(b,i,ee**2)
        for j,d in enumerate(prop):
            v=c.loc[(tc,d)].values; Lm[:,:,j]+=(a[:,:,None]*v).astype('f4')
            if quad: Q[:,:,j]+=(b[:,:,None]*v**2).astype('f4')
    return Lm,Q
L,Q=curvas(u,True); LI,_=curvas(ip)
fp=.92; kva=T.kva.values.astype(float); pk=lambda X:X.reshape(N,-1).max(1)/fp/kva*100
n=u[u.SIT_ATIV=='AT'].UNI_TR_MT.value_counts().reindex(T.id).fillna(0).values
M=u[(u.SIT_ATIV=='AT')&u.UNI_TR_MT.isin(ix)].groupby('UNI_TR_MT')[E].sum().reindex(T.id).fillna(0).values.max(1)
R=pd.DataFrame({'atual':pk(L),'com IP':pk(L+LI),'IP+90% (dp=1,0 media)':pk(L+LI+1.28*np.sqrt(Q)),'IP+90% (dp=0,5)':pk(L+LI+.64*np.sqrt(Q)),'kVAs EDP 0,022*kWh^0,84':.022*M**.84/kva*100})
ok=(n>0)&(R['atual']>0); print('trafos',ok.sum()); q=R[ok]
print(q.describe(percentiles=[.25,.5,.75,.9]).round(0).to_string()); print('acima de 100%',(q>100).sum().to_dict()); print('acima de 150%',(q>150).sum().to_dict())
f=pd.cut(n[ok],[0,1,5,10,20,50,100,1000]); print('mediana por nº de clientes'); print(q.groupby(f,observed=True).median().round(0).assign(n=q.groupby(f,observed=True).size()).to_string())
print('hora do pico',pd.Series((L+LI).reshape(N,-1).argmax(1)[ok]%96//4).value_counts().head(6).to_dict())
s=u[u.CEG_GD.str.len()>3]; print('clientes com solar: kWh/mes mediano',s[E].mean(axis=1).median(),'sem',u[(u.CEG_GD.str.len()<=3)&(u.SIT_ATIV=='AT')][E].mean(axis=1).median())
a=rd('CTMT',['COD_ID']+E).set_index('COD_ID')[E].sum(axis=1); m=rd('UCMT_tab',['CTMT']+E).groupby('CTMT')[E].sum().sum(axis=1); ub=rd('UCBT_tab',['CTMT']+E).groupby('CTMT')[E].sum().sum(axis=1); pi=rd('PIP',['CTMT']+E).groupby('CTMT')[E].sum().sum(axis=1)
z=pd.DataFrame({'inj':a,'mt':m,'bt':ub,'ip':pi}).fillna(0).loc[lambda d:d.index.isin(set(u.CTMT))&(d.inj>0)]; r=(z.mt+z.bt+z.ip)/z.inj; print('faturado/injetado por alimentador',r.quantile([.1,.25,.5,.75,.9]).round(2).to_dict(),'total',round((z.mt+z.bt+z.ip).sum()/z.inj.sum(),3),len(z))
i=ix.get('10242866'); print('Marques do Recife',q.loc[i].round(0).to_dict(),'clientes',n[i])
q.assign(id=T.id[ok],n=n[ok]).to_pickle(sys.argv[2])
