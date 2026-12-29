const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const D='/home/user/rede-energisa-cg',S=process.argv[2],modo=process.argv[3];
const M={html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',woff2:'font/woff2',png:'image/png',webmanifest:'application/json'};
(async()=>{
 const sv=http.createServer((q,r)=>{const f=path.join(D,decodeURIComponent(q.url.split('?')[0]).replace(/\/$/,'/index.html'));fs.readFile(f,(e,b)=>{if(/app\.js$/.test(f)){const x=b.toString(),i=x.lastIndexOf('})();');b=i>0&&x.length-i<20?x.slice(0,i)+';window.__e=s=>eval(s);'+x.slice(i):x+';window.__e=s=>eval(s);'}r.writeHead(e?404:200,{'content-type':M[f.split('.').pop()]||'text/plain'});r.end(b)})}).listen(0);
 const cel=modo!=='d',b=await chromium.launch(),c=await b.newContext({viewport:cel?{width:390,height:800}:{width:1280,height:800},colorScheme:modo==='ce'?'dark':'light',hasTouch:cel,isMobile:cel});
 await c.route(/openstreetmap/,r=>r.abort());
 const p=await c.newPage(),er=[];p.on('pageerror',e=>er.push(e.message));p.on('console',m=>m.type()==='error'&&!/ERR_FAILED|Failed to load/.test(m.text())&&er.push(m.text()));
 let n=0,fail=0;const ok=(t,v,x='')=>{if(!v)fail++;console.log(modo,v?'ok':'FALHOU',t,x)};
 const foto=async()=>p.screenshot({path:`${S}/v5-${modo}-${++n}.png`});
 await p.goto(`http://localhost:${sv.address().port}/`);await p.waitForFunction(()=>window.T||document.querySelector('#leg')?.innerText.length>5,null,{timeout:30000});await p.waitForTimeout(1500);await foto();
 await p.fill('#busca','rua marques de recife 866');await p.waitForSelector('#achados .item',{timeout:20000});await p.waitForTimeout(400);ok('acha endereço',/866/.test(await p.innerText('#achados .item')),(await p.innerText('#achados .item')).replace(/\n/g,' '));
 await p.click('#achados .item');await p.waitForTimeout(1200);await foto();
 ok('titulo',(await p.innerText('#tit'))==='Transformador provável');ok('rotulos no mapa',(await p.locator('.rot').count())===2,(await p.locator('.rot').allInnerTexts()).join('|'));
 ok('campo kW',await p.locator('#kw').count()===1);
 const vis=await p.evaluate(()=>{const m=document.querySelector('#map').getBoundingClientRect();return [...document.querySelectorAll('.rot')].every(e=>{const r=e.getBoundingClientRect();return r.left>=m.left&&r.right<=m.right&&r.top>=m.top&&r.bottom<=m.bottom})});ok('rotulos inteiros no mapa',vis);
 await p.click('[data-a=rede]');await p.waitForTimeout(200);const t=await p.innerText('#aba');ok('abas continuam visíveis',await p.evaluate(()=>{const a=document.querySelector('.abas').getBoundingClientRect(),r=document.querySelector('#rol').getBoundingClientRect();return a.top>=r.top-1&&a.bottom<=r.bottom}));ok('cabo e tensão',/AWG|mm²/.test(t)&&/kV/.test(t)&&/\d V/.test(t)&&!/undefined|NaN/.test(t),t.replace(/\n+/g,' | ').slice(0,700));await foto();
 await p.click('[data-a=dados]');ok('dados sem lixo',!/undefined|NaN/.test(await p.innerText('#ficha')));
 if(await p.locator('#outro').count()){await p.click('#outro');ok('segunda opção',(await p.innerText('#tit'))==='Segunda opção');await p.click('#outro');ok('volta à primeira',(await p.innerText('#tit'))==='Transformador provável')}
 if(cel){await p.click('#tam');await p.waitForTimeout(300);ok('expandir',await p.evaluate(()=>document.querySelector('#side').offsetHeight>550));await p.click('#tam');await p.waitForTimeout(300)}
 // toque numa linha: varre o mapa até achar
 const mb=await p.locator('#map').boundingBox();let ach='';for(let y=60;y<mb.height-60&&!ach;y+=22)for(let x=30;x<mb.width-110&&!ach;x+=22){await p.mouse.click(mb.x+x,mb.y+y);const q=await p.innerText('#tit');if(/^Rede/.test(q))ach=q}
 await p.waitForTimeout(400);ok('toque na linha',!!ach,(await p.innerText('#ficha')).replace(/\n+/g,' | ').slice(0,400));await foto();
 if(await p.locator('#vf').count()){await p.click('#vf');await p.waitForTimeout(800);ok('alimentador',(await p.innerText('#tit'))==='Alimentador'&&!/undefined|NaN/.test(await p.innerText('#ficha')));await foto()}
 for(const [nm,js,re] of [['média+baixa',`(()=>{for(const l of MT){if(l.p.length<4)continue;const x=(l.p[0]+l.p[2])/2,y=(l.p[1]+l.p[3])/2,b=proxima(BT,x,y,5e-8);if(b){linhas({l},b);return}}})()`,/Redes neste ponto/],['chave',`chave(base.E.find(e=>e.tipo==='32'))`,/Equipamento/],['alimentador',`alim(3)`,/Alimentador/]]){await p.evaluate(j=>{window.__e(j)},js);await p.waitForTimeout(300);const t=await p.innerText('#ficha');ok(nm,re.test(await p.innerText('#tit'))&&!/undefined|NaN/.test(t),t.replace(/\n+/g,' | ').slice(0,420))}
 await p.click('#fx');ok('fechar volta ao início',(await p.innerText('#tit'))==='Como usar');
 await p.click('#camadas');await p.waitForTimeout(300);ok('camadas',await p.isVisible('#cEQ')&&await p.isVisible('#cor'));await foto();await p.selectOption('#cor','pico');await p.waitForTimeout(500);
 ok('voltar do Android',await p.evaluate(()=>window.voltar()));ok('no início não consome voltar',!(await p.evaluate(()=>window.voltar())));
 await p.click('#ex');await p.waitForTimeout(900);ok('exemplo',(await p.innerText('#tit'))==='Transformador provável',(await p.innerText('#ficha')).slice(0,90).replace(/\n+/g,' | '));ok('título inteiro',await p.evaluate(()=>{const e=document.querySelector('#tit');return e.scrollWidth<=e.clientWidth}));
 ok('sem rolagem lateral',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 ok('sem erros',!er.length,er.join(' / '));console.log(modo,'falhas',fail);await b.close();sv.close();
})().catch(e=>{console.log(modo,'QUEBROU',e.message.slice(0,400));process.exit(1)});
