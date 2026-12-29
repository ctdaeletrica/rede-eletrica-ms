"""Leitura da BDGD: cada camada é lida uma vez e fica na memória, separada por município quando tem MUN."""
import zipfile,pyogrio,pandas as pd,shapely
def abre(src):
    p='/vsizip/'+src+'/'+zipfile.ZipFile(src).namelist()[0].split('/')[0] if src.endswith('.zip') else src
    tudo={}
    def rd(l,c=None,mun=None,geo=False):
        k=(l,tuple(c or ()),geo)
        if k not in tudo:
            m,_,g,f=pyogrio.raw.read(p,layer=l,columns=c,read_geometry=geo)
            d=pd.DataFrame(dict(zip(m['fields'],f)))
            if geo: d['g']=shapely.from_wkb(g)
            tudo[k]=[d,d.groupby('MUN').indices if 'MUN' in d else None]
        d,i=tudo[k]
        return d.copy(deep=False) if mun is None else d.iloc[i.get(mun,[])].reset_index(drop=True)
    return rd
