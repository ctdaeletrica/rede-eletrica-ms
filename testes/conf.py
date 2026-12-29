import json,pandas as pd,sys
T=json.load(open('/home/user/rede-energisa-cg/dados/transformadores.json'));N=json.load(open('/home/user/rede-energisa-cg/dados/carga.json')); q=pd.read_pickle(sys.argv[1]).set_index('id')
a=pd.Series({t[0]:n[0]/t[3]*100 for t,n in zip(T,N)}); d=q.join(a.rename('novo')); r=d.novo/(d['com IP']); print(r.describe(percentiles=[.01,.5,.99]).round(3).to_dict(),'esperado entre',round(.92/.95,3),'e 1')
