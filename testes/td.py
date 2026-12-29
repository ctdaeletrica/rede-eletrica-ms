import sys,json,pyogrio,numpy as np,pandas as pd
p='/vsizip/'+sys.argv[1]+'/Energisa_MS_404_2025-12-31_V11_20260830-0339.gdb'
def rd(l,c=None,w=None):
    m,_,g,f=pyogrio.raw.read(p,layer=l,columns=c,where=w,read_geometry=False); return pd.DataFrame(dict(zip(m['fields'],f)))
t=rd('UNTRMT'); print(t.DESCR.value_counts().head(5).to_dict(), t.COD_ID.head(3).tolist())
R=r'(?:TD)?\W*0*8515\W*'
def acha(d): 
    k=np.zeros(len(d),bool)
    for q in d.select_dtypes('object'): k|=d[q].astype(str).str.fullmatch(R).values
    return d[k]
print(acha(t)[['COD_ID','MUN','POT_NOM','DESCR','CTMT']].to_string()); print(acha(rd('EQTRMT')).to_string()[:500])
# perfil em todo o estado
u=rd('UCBT_tab',['UNI_TR_MT','SIT_ATIV','CLAS_SUB','MUN']); a=u[u.SIT_ATIV=='AT']; a=a.assign(r=a.CLAS_SUB.str.startswith('RE')); n=a.groupby('UNI_TR_MT').agg(n=('MUN','size'),mun=('MUN','first'),re=('r','sum'))
g=rd('UGBT_tab',['UNI_TR_MT','POT_INST']).groupby('UNI_TR_MT').POT_INST.agg(['size','sum']); z=t.set_index('COD_ID')[['POT_NOM']].join(n).join(g).dropna(); z=z[(z.POT_NOM==75)&z.n.between(33,39)&z['size'].between(9,14)&z['sum'].between(60,100)]; z['pre']=z.re/z.n; z['d']=(z.n-36).abs()+(z['size']-14).abs()+(z['sum']-97).abs()/5+(z.pre-.861).abs()*20; print(z.sort_values('d').head(12).to_string())
T=json.load(open('/home/user/rede-energisa-cg/dados/transformadores.json'));N=json.load(open('/home/user/rede-energisa-cg/dados/carga.json'))
for s in(.8,1.):
  print(s,'invertidos',sum(n[0]>0 and s*x[15]>n[2] for x,n in zip(T,N)),'sobra acima do nominal',sum(n[0]>0 and s*x[15]-n[2]>x[3] for x,n in zip(T,N)))
