"""Junta o app inteiro em um HTML que abre com dois cliques. uso: python pagina_unica.py SAIDA.html"""
import base64,glob,os,re,sys
le=lambda f:open(f,encoding='utf-8').read()
b64=lambda f,t:f'data:{t};base64,'+base64.b64encode(open(f,'rb').read()).decode()
h=le('index.html')
def troca(a,b):
    global h
    assert h.count(a)==1,a
    h=h.replace(a,b)
fontes=re.sub(r'url\(([^)]+)\)',lambda m:'url('+b64('lib/'+m[1],'font/woff2')+')',le('lib/barlow.css'))
folha=re.sub(r'url\((images/[^)]+)\)','none',le('lib/leaflet.css')  # ícones que o app não usa
)
troca('<link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icone-192.png"><link rel="apple-touch-icon" href="icone-192.png">','<link rel="icon" href="'+b64('icone-192.png','image/png')+'">')
troca('<link rel="stylesheet" href="lib/barlow.css">','<style>'+fontes+'</style>')
troca('<link rel="stylesheet" href="lib/leaflet.css">','<style>'+folha+'</style>')
dados=''.join(f'<script type="application/json" id="dados-{os.path.relpath(f,"dados")[:-5].replace(os.sep,"-")}">'+le(f).replace('</','<\\/')+'</script>' for f in sorted(glob.glob('dados/**/*.json',recursive=True)))
for f in ('lib/leaflet.js','app.js'): assert '</script' not in le(f)
troca('<script src="lib/leaflet.js"></script>',dados+'<script>'+le('lib/leaflet.js')+'</script>')
troca('<script src="app.js"></script>','<script>'+le('app.js')+'</script>')
open(sys.argv[1],'w',encoding='utf-8').write(h)
