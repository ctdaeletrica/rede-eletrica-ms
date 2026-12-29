"""Gera <código>/enderecos.json a partir do CNEFE/IBGE 2022.  uso: python enderecos.py PASTA_CNEFE PASTA_DADOS [código_ibge ...]
PASTA_CNEFE tem os .zip do IBGE, um por município, com o nome original (5000708_ANASTACIO.zip). Sem código, faz todas as pastas de PASTA_DADOS.
Uma rua por linha: [nome, [bairros], [número, bairro, x, y, ...]]; x e y em 1e-5 grau, em deltas."""
import sys,json,os,glob,pandas as pd
def gera(arq,out):
    d=pd.read_csv(arq,sep=';',dtype=str,usecols=['DSC_LOCALIDADE','NOM_TIPO_SEGLOGR','NOM_TITULO_SEGLOGR','NOM_SEGLOGR','NUM_ENDERECO','LATITUDE','LONGITUDE']).fillna('')
    d['rua']=(d.NOM_TIPO_SEGLOGR+' '+d.NOM_TITULO_SEGLOGR+' '+d.NOM_SEGLOGR).str.split().str.join(' ')
    d['n']=pd.to_numeric(d.NUM_ENDERECO,errors='coerce').fillna(0).astype(int)
    d['x']=(d.LONGITUDE.astype(float)*1e5).round(); d['y']=(d.LATITUDE.astype(float)*1e5).round()
    g=d.groupby(['rua','DSC_LOCALIDADE','n'],as_index=False)[['x','y']].median()
    R=[]
    for rua,a in g.groupby('rua'):
        b=sorted(set(a.DSC_LOCALIDADE)); f=[]; px=py=0
        for r in a.sort_values(['n','DSC_LOCALIDADE']).itertuples():
            x,y=int(r.x),int(r.y); f+=[r.n,b.index(r.DSC_LOCALIDADE),x-px,y-py]; px,py=x,y
        R.append([rua,b,f])
    open(out+'/enderecos.json','w',encoding='utf-8',newline='\n').write('[\n'+',\n'.join(json.dumps(r,separators=(',',':'),ensure_ascii=False) for r in R)+'\n]')
    return len(R),len(g)
for m in sys.argv[3:] or sorted(d for d in os.listdir(sys.argv[2]) if d.isdigit()):
    print(m,'ruas %d, endereços %d'%gera(glob.glob(f'{sys.argv[1]}/{m}_*.zip')[0],f'{sys.argv[2]}/{m}'),flush=True)
