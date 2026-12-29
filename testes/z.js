const fs=require('fs');let s=fs.readFileSync(__dirname+'/v5.js','utf8');
const i=s.indexOf(" await p.fill('#busca'"),j=s.indexOf(" ok('sem rolagem lateral'");
s=s.slice(0,i)+`
 const est=()=>p.evaluate(()=>window.__e("(()=>{const m=map.getBounds();return {z:map.getZoom(),t:$('tit').textContent,casa:ende&&m.contains(ende.casa),trafo:sel&&m.contains([sel.lat,sel.lng]),sel:sel&&sel.id,foco:document.activeElement.id}})()"));
 if(cel)await p.setViewportSize({width:390,height:470}); // teclado aberto
 await p.click('#busca');await p.keyboard.type('rua marques de recife 86',{delay:60});await p.waitForTimeout(700);await p.keyboard.type('6');await p.waitForTimeout(1900);
 if(cel)await p.setViewportSize({width:390,height:800});await p.waitForTimeout(700);
 let e=await est();ok('abre e aproxima sozinho',e.z>=17&&e.casa&&e.trafo&&e.t==='Transformador provável',JSON.stringify(e));await foto();
 if(await p.locator('#outro').count()){await p.click('#outro');await p.waitForTimeout(400);e=await est();ok('segunda opção enquadrada',e.casa&&e.trafo&&e.z>=16,JSON.stringify(e))}
 await p.click('#busca');await p.fill('#busca','rua bahia 500');await p.waitForTimeout(2200);ok('sem exato, espera escolher',await p.locator('#achados .item').count()>1);
 if(cel)await p.setViewportSize({width:390,height:470});await p.waitForTimeout(200);await p.click('#achados .item');if(cel)await p.setViewportSize({width:390,height:800});await p.waitForTimeout(900);e=await est();ok('toque com teclado aberto',e.z>=16&&e.casa&&e.trafo,JSON.stringify(e));
 await p.fill('#busca','rua treze de maio 2500');await p.waitForTimeout(400);await p.press('#busca','Enter');await p.waitForTimeout(600);e=await est();ok('Enter',e.casa&&e.trafo&&e.z>=16,JSON.stringify(e));
 const r=await p.evaluate(()=>window.__e("(()=>{let mal=0,n=0,z=[];const q=T.filter(t=>t.uc>5);for(let i=0;i<150;i++){const t=q[(i*97)%q.length];const l=BTf.find(l=>l.k===t.i);if(!l)continue;const k=volta(l.p[0],l.p[1]);provavel(k[0]+1e-4,k[1]+1e-4,'x');if(!ende)continue;n++;const b=map.getBounds();if(!b.contains(ende.casa)||!b.contains([sel.lat,sel.lng]))mal++;z.push(map.getZoom())}z.sort((a,b)=>a-b);return {n,mal,min:z[0],meio:z[z.length>>1],max:z.at(-1)}})()"));ok('150 pontos enquadrados',r.mal===0&&r.n>100,JSON.stringify(r));
`+s.slice(j);
s=s.replace(/v5-\$\{modo\}/g,'z-${modo}');fs.writeFileSync(__dirname+'/z2.js',s);
