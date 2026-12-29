import sys,json,pyogrio,pandas as pd,numpy as np,pyarrow.parquet as pq
S=sys.argv[1]; P=S+'/sim/gd.parquet'; sc=pq.read_schema(P); 
mc=[c for c in sc.names if 'CodMunicipioIbge' in c or 'CodMunicipio' in c][0]
t=sc.field(mc).type; v='5002704' if 'string' in str(t) else 5002704
d=pq.read_table(P,filters=[(mc,'=',v)]).to_pandas(); print(len(d))
kw=[c for c in d if 'PotenciaInstalada' in c][0]; d['kw']=pd.to_numeric(d[kw].astype(str).str.replace(',','.'))
cg=[c for c in d if 'Empreendimento' in c and 'Cod' in c][0]; dt=['DthAtualizaCadastralEmpreend']; print(cg,dt)
d['d']=pd.to_datetime(d[dt[0]],errors='coerce'); d['ceg']=d[cg].astype(str).str.strip()
print('por ano',d.groupby(d.d.dt.year).kw.agg(['size','sum']).round().tail(4).to_string(),'ultima',d.d.max())
p='/vsizip/'+S+'/data/ms.gdb.zip/Energisa_MS_404_2025-12-31_V11_20260830-0339.gdb'
def rd(l,c,w=None):
    m,_,g,f=pyogrio.raw.read(p,layer=l,columns=c,where=w,read_geometry=False); return pd.DataFrame(dict(zip(m['fields'],f)))
g=rd('UGBT_tab',['UNI_TR_MT','CEG_GD','POT_INST','SIT_ATIV','CEP','DAT_CON','MUN'],"MUN='5002704'"); g=g[g.SIT_ATIV=='AT']; g['ceg']=g.CEG_GD.str.strip()
j=g.merge(d[['ceg','kw','d']],on='ceg',how='left'); m=j[j.kw.notna()]
print('casou %.1f%%'%(100*j.kw.notna().mean()),'somas BDGD',round(m.POT_INST.sum()),'ANEEL',round(m.kw.sum())); r=m.POT_INST/m.kw; print('razao',r.quantile([.05,.25,.5,.75,.95]).round(3).to_dict(),'iguais ±5%% %.1f%%'%(100*((r-1).abs()<.05).mean()))
T=json.load(open('/home/user/rede-energisa-cg/dados/transformadores.json')); print(T[1])
n=d[~d.ceg.isin(set(g.ceg))]; print('fora da BDGD-BT',len(n),round(n.kw.sum()),'conectadas em 2026',(n.d>='2026-01-01').sum(),round(n[n.d>='2026-01-01'].kw.sum()))
cp=[c for c in d if 'CEP' in c.upper()]; print('CEP',cp,d[cp[0]].astype(str).head(5).tolist() if cp else '')
g['cep5']=g.CEP.str.replace('-','').str[:5]
# efeito no app: kW por trafo, BDGD x ANEEL
z=m.groupby('UNI_TR_MT').agg(b=('POT_INST','sum'),a=('kw','sum')); kva={t[0]:t[4] if isinstance(t[4],(int,float)) else None for t in T}
print('trafos com GD',len(z),'dif >20%%: %.1f%%'%(100*((z.b/z.a-1).abs()>.2).mean()))
print('modalidade kW',d.groupby('DscModalidadeHabilitado').kw.agg(['size','sum']).round().to_string()); print('porte',d.groupby('DscPorte').kw.agg(['size','sum']).round().to_string())
