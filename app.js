{
const $ = i => document.getElementById(i);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const nf = (v, d = 0) => v.toLocaleString('pt-BR', {maximumFractionDigits: d});
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
const nome = s => s.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()).replace(/\b(D[aeo]s?|E)\b/g, c => c.toLowerCase()).replace(/\bI{2,3}\b|\bI[iv]+\b/gi, c => c.toUpperCase());
// cinco cidades são da Neoenergia Elektro: a base traz só a sigla da subestação, e as regras da Energisa valem como referência
const elk = () => base?.dist === 'ELK', DI = () => elk() ? 'Neoenergia Elektro' : 'Energisa';
const nSE = s => !s ? 'não informada' : elk() ? s + (base.NS[s] ? ` (${base.NS[s]})` : '') : nome(s);
const solto = window.top === window; // fora do Claude: GPS e mapa de ruas funcionam
const TIPO = {T: 'trifásico', B: 'bifásico', M: 'monofásico', MT: 'monofásico a três fios'};
const POSTO = {PT: 'Poste', CB: 'Cabine', PL: 'Plataforma', E: 'Estaleiro'};
const FAIXAS = [['Até 15', 0, 15], ['25 a 45', 16, 45], ['75', 46, 75], ['112,5', 76, 112.5], ['150 a 300', 113, 300], ['500 ou mais', 301, 1e9]];
const SOL = [['Sem solar', 's0'], ['Até 50% da potência', 's1'], ['50% a 100%', 's2'], ['Acima de 100%', 's3']];
const PEQ = 25, FOLGA = .7, OBRA = 50; // nos casos reais: até PEQ kW e até 70% do transformador, sem obra; acima de OBRA kW ("Carga > 50kW" na carta da Energisa) ou do tamanho do transformador, com obra
const SIM = 1, LIM = .8, LC = 1 / 1.1; // fração da potência solar gerando ao meio-dia (1,0 nas análises da Energisa), margem de segurança solar, carregamento de hoje que ainda cabe em 100% com o menor crescimento de 10 anos da NDU 006 (Tabela IV)
// consumo ao meio-dia: nas análises da Energisa fica perto da média de 24 horas. Usa a média do mês de maior consumo; t.mid é o menor consumo típico
const dia = t => Math.max(t.mid, t.kwh / 730);
const sobra = (t, mais = 0, c = dia(t)) => SIM * (t.gk + mais) - c; // kW que sobem do transformador ao meio-dia
// 0 cabe no limite da NDU 006 até no pico máximo; 1 só no provável; 2 passa já no provável
const nivel = t => t.cm <= LC ? 0 : t.cg <= LC ? 1 : 2;
const semBase = t => !t.uc || !t.pk;
const MODOS = {
  pico: [[['Sem estimativa', 's0'], ['Dentro do limite da norma', 'ok'], ['Perto do limite', 's2'], ['Acima do limite', 's3']], t => semBase(t) ? 's0' : ['ok', 's2', 's3'][nivel(t)]],
  sobra: [[['Sem estimativa', 's0'], ['Sem sobra', 'ok'], ['Sobra até 80% do trafo', 's1'], ['Acima de 80%', 's3']], t => semBase(t) ? 's0' : sobra(t) <= 0 ? 'ok' : sobra(t) <= LIM * t.kva ? 's1' : 's3'],
  inst: [SOL, t => solCor(t)]
};
const solCor = t => !t.gn ? 's0' : t.rs <= .5 ? 's1' : t.rs <= 1 ? 's2' : 's3';

// projeção Mercator normalizada (0..1)
const mx = q => (q / 1e5 + 180) / 360;
const my = q => { const s = Math.sin(q / 1e5 * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const ll = (x, y) => [y / 1e5, x / 1e5];

let T = [], MT = [], BT = [], base, vis = [], sel = null, modo = '', ende = null, ruas = null, feed = -1, bytes = 0, BTf = [], AT = [], AS = [], AK = [], TO = [], TT = [];
const pot = new Set();
// cidade aberta: vem do endereço da página (#c=código) ou da última vez. Trocar de cidade recarrega a página.
const CG = '5002704', pedido = new URLSearchParams(location.hash.slice(1));
let cid = CG, cidades = [], passo = 1, grade = {};
try { cid = localStorage.getItem('rede-cidade') || CG; } catch {}
if (/^\d{7}$/.test(pedido.get('c') || '')) cid = pedido.get('c');
const cidade = c => cidades.find(x => x.id === c);
const vaiPara = (c, extra = {}) => { try { localStorage.setItem('rede-cidade', c); } catch {} location.hash = new URLSearchParams({c, ...extra}); location.reload(); };
const cidadeEm = (lat, lng) => cidades[grade[Math.floor(lng / passo) + ',' + Math.floor(lat / passo)]];
let guarda = 'rede-cg-v1';
let ruasOk = false;

const baixa = async (n, pasta = cid + '/') => {
  const dentro = document.getElementById('dados-' + pasta.replace('/', '-') + n); if (dentro) return JSON.parse(dentro.textContent); // versão em página única
  const r = await fetch('dados/' + pasta + n + '.json');
  if (!r.ok) throw Error(n + ' ' + r.status);
  const rd = r.body.getReader(), partes = [];
  for (;;) {
    const {done, value} = await rd.read();
    if (done) break;
    partes.push(value); bytes += value.length;
    if ($('prog')) $('prog').textContent = nf(bytes / 1e6, 1) + ' MB' + (cidade(cid) ? ' de ' + nf(Math.max(cidade(cid).mb, bytes / 1e6), 1) + ' MB' : '');
  }
  return JSON.parse(await new Blob(partes).text());
};
// linha: n números de cabeçalho, depois x,y inicial e deltas
const linha = (r, n) => {
  const m = (r.length - n) / 2, p = new Float64Array(m * 2), g = [];
  let x = 0, y = 0, a = 1, b = 1, c = 0, d = 0;
  for (let i = 0; i < m; i++) {
    x += r[n + 2 * i]; y += r[n + 2 * i + 1]; g.push(ll(x, y));
    const u = p[2 * i] = mx(x), v = p[2 * i + 1] = my(y);
    a = Math.min(a, u); c = Math.max(c, u); b = Math.min(b, v); d = Math.max(d, v);
  }
  return {k: r[0], p, g, a, b, c, d};
};

const map = L.map('map', {zoomControl: false, minZoom: 8, maxZoom: 20, zoomSnap: .5, attributionControl: true, preferCanvas: true}).setView([-20.4697, -54.6201], 13);
map.attributionControl.setPrefix(false).addAttribution('Dados: ANEEL 12/2025, EPE e ONS');
L.control.zoom({position: 'bottomright', zoomInTitle: 'Aproximar', zoomOutTitle: 'Afastar'}).addTo(map);
if (innerWidth >= 760) L.control.scale({imperial: false, position: 'bottomright'}).addTo(map);

let C = {};
const cores = () => {
  const e = document.createElement('i'); document.body.append(e);
  for (const k of ['ink', 'mut', 'map', 'mt', 'bt', 'at', 'tr', 'hi', 'hc', 'ok', 's0', 's1', 's2', 's3']) { e.style.color = `var(--${k})`; C[k] = getComputedStyle(e).color; }
  e.remove();
};
// o que está escolhido: amarelo com contorno preto, cor que nenhuma rede usa. O contorno vai todo antes, para não cortar os encontros
const realce = (gs, w) => { if (gs.length) for (const [color, weight] of [[C.hc, w + 4], [C.hi, w]]) L.polyline(gs, {color, weight, interactive: false}).addTo(marca); };
const anel = (o, radius) => { for (const [color, weight] of [[C.hc, 9], [C.hi, 5]]) L.circleMarker([o.lat, o.lng], {radius, color, weight, fill: false, interactive: false}).addTo(marca); };
const raio = (t, z) => (z < 12 ? 1.1 : z < 14 ? 1.7 : z < 15.5 ? 3.6 : z < 17 ? 5.5 : 7.5) * (.75 + Math.min(1.1, Math.sqrt(t.kva) / 20));

// nomes que cabem em cada zoom, do bairro com mais clientes ao menor
const nomesZ = {}, med = document.createElement('canvas').getContext('2d');
const nomes = z => nomesZ[z] ??= (() => {
  med.font = '600 14px Barlow,sans-serif';
  const W = 256 * 2 ** z, ok = (AS.length ? AS : base.S).map(s => ({x: s.x * W, y: s.y * W + 10, w: z >= 13 ? med.measureText('SE ' + s.t).width / 2 + 6 : 8, h: 40}));
  for (const b of base.B) {
    if (z < 11 || (b.n < 1500 && z < 13) || (b.n < 300 && z < 14)) continue;
    const w = med.measureText(b.t).width / 2 + 8, x = b.x * W, y = b.y * W;
    if (ok.every(o => Math.abs(o.x - x) > o.w + w || Math.abs(o.y - y) > (o.h || 26))) ok.push({x, y, w, t: b.t});
  }
  return ok.filter(o => o.t);
})();

// filtros do mapa: o que aparece e o que dá para tocar
const CAM = ['cSE', 'cAT', 'cTO', 'cMT', 'cBT', 'cTR', 'cEQ', 'cBR'], SUB = ['dSE', 'kAT', 'kMT', 'fMT', 'fBT', 'tEQ'], on = i => $(i).checked;
const okSE = s => !$('dSE').value || $('dSE').value === (s.dono === 'Neoenergia Elektro' ? 'K' : !s.f || s.dono === 'Energisa MS' ? 'E' : 'O');
const okAT = l => $('kAT').value === '' || l.kv === +$('kAT').value;
const okMT = l => (!$('kMT').value || base.F[l.k]?.[2] === +$('kMT').value) && (!$('fMT').value || nFases(l.fa) === +$('fMT').value);
const okBT = l => !$('fBT').value || nFases(l.fa) === +$('fBT').value;
const okEQ = q => EQUIP[q.tipo] && (!$('tEQ').value || EQUIP[q.tipo] === $('tEQ').value);
// as torres com posição são só de 69 e 138 kV
const torresOn = () => on('cTO') && !(+$('kAT').value >= 230);
// sem os transformadores no mapa sobra espaço: os detalhes aparecem de mais longe
const zTO = () => on('cTR') ? 14 : 10, zEQ = () => on('cTR') ? 15 : 12, zBT = () => on('cTR') || on('cMT') ? 16 : 14, zSE = () => on('cTR') ? 13 : 10;
// "MT trifásica" escrito ao longo da rede. Calcula por blocos fixos de 2048 px, para o texto não quebrar entre os quadros do mapa
let rotK = '', rotB = new Map();
const rotulosFase = (z, bx, by) => {
  const k = [z, on('cMT') && z >= 15, on('cBT') && z >= Math.max(17, zBT()), $('kMT').value, $('fMT').value, $('fBT').value].join();
  if (k !== rotK) { rotK = k; rotB.clear(); }
  const B = 2048, id = bx + ',' + by; if (rotB.has(id)) return rotB.get(id);
  const W = 256 * 2 ** z, x0 = bx * B, y0 = by * B, G = new Map(), larg = {}, o = []; med.font = '600 12px Barlow,sans-serif';
  const poe = (v, cond, sg, lado) => {
    for (const l of v) {
      if (l.a * W > x0 + B || l.c * W < x0 || l.b * W > y0 + B || l.d * W < y0) continue;
      const n = nFases(l.fa); if (!n || !cond(l)) continue;
      const t = sg + ' ' + FASES[n], w = larg[t] ??= med.measureText(t).width;
      for (let i = 2; i < l.p.length; i += 2) {
        let ax = l.p[i - 2] * W, ay = l.p[i - 1] * W, dx = l.p[i] * W - ax, dy = l.p[i + 1] * W - ay; const c = Math.hypot(dx, dy); if (c < w + 8) continue;
        const N = Math.max(1, Math.floor(c / 420));
        for (let q = 0; q < N; q++) {
          const f = (q + .5) / N, a = Math.atan(dy / (dx || 1e-9)), x = ax + dx * f - Math.sin(a) * lado, y = ay + dy * f + Math.cos(a) * lado, gx = Math.floor(x / 200), gy = Math.floor(y / 200); let ok = x > x0 + 24 && x < x0 + B - 24 && y > y0 + 24 && y < y0 + B - 24;
          for (let u = -1; u < 2 && ok; u++) for (let j = -1; j < 2 && ok; j++) for (const p of G.get((gx + u) + ',' + (gy + j)) || []) if (Math.hypot(p.x - x, p.y - y) < (p.t === t ? 190 : p.sg === sg ? 90 : 24)) { ok = false; break; }
          if (!ok) continue;
          const p = {x, y, a, t, sg, w}, h = gx + ',' + gy; o.push(p); G.has(h) ? G.get(h).push(p) : G.set(h, [p]);
        }
      }
    }
  };
  if (on('cMT') && z >= 15) poe(MT, okMT, 'MT', -11);
  if (on('cBT') && z >= Math.max(17, zBT())) poe(BT, okBT, 'BT', 13);
  rotB.set(id, o); return o;
};
const Rede = L.GridLayer.extend({
  createTile(co) {
    const c = document.createElement('canvas'), r = Math.min(3, window.devicePixelRatio || 1), S = 256;
    c.width = c.height = S * r;
    const g = c.getContext('2d'), z = co.z, W = S * 2 ** z, ox = co.x * S, oy = co.y * S;
    g.scale(r, r); g.lineJoin = g.lineCap = 'round';
    const m = 24 / W, a = ox / W - m, b = oy / W - m, d = (ox + S) / W + m, e = (oy + S) / W + m;
    const tra = (v, cond) => {
      g.beginPath();
      for (const l of v) {
        if (l.c < a || l.a > d || l.d < b || l.b > e || !cond(l)) continue;
        const p = l.p; g.moveTo(p[0] * W - ox, p[1] * W - oy);
        for (let i = 2; i < p.length; i += 2) g.lineTo(p[i] * W - ox, p[i + 1] * W - oy);
      }
      g.stroke();
    };
    if (on('cBT') && z >= zBT()) { g.strokeStyle = C.bt; g.lineWidth = z >= 18 ? 9 : z >= 17 ? 7 : z >= 16 ? 5 : 2; tra(BT, okBT); }
    if ($('cMT').checked) {
      g.strokeStyle = C.mt; g.globalAlpha = z < 13 ? .55 : .85;
      const so = on('cTR') ? 1 : 2; if (so > 1) g.globalAlpha = 1;
      g.lineWidth = so * (z < 13 ? .7 : z < 16 ? 1.3 : on('cTR') ? 2.4 : 1.6); tra(MT, l => l.f === 3 && okMT(l));
      g.lineWidth = so * (z < 13 ? .4 : z < 16 ? .8 : on('cTR') ? 1.4 : .9); tra(MT, l => l.f !== 3 && okMT(l));
      g.globalAlpha = 1;
    }
    if ($('cAT').checked) { g.strokeStyle = C.at; g.lineWidth = z < 13 ? 1.6 : 3; tra(AT, l => l.kv < 230 && okAT(l)); g.lineWidth = z < 13 ? 2.6 : 5; tra(AT, l => l.kv >= 230 && okAT(l)); }
    if (torresOn() && z >= zTO()) { g.strokeStyle = C.at; const k = z >= 17 ? 5 : z >= 16 ? 3.5 : z >= 14 ? 2 : 1; g.lineWidth = 1.5; g.fillStyle = C.map; for (const q of TO) if (q.x > a && q.x < d && q.y > b && q.y < e) { g.fillRect(q.x * W - ox - k, q.y * W - oy - k, 2 * k, 2 * k); g.strokeRect(q.x * W - ox - k, q.y * W - oy - k, 2 * k, 2 * k); } }
    g.strokeStyle = C.map; g.lineWidth = 1;
    if (on('cTR')) for (const t of vis) {
      if (t.x < a || t.x > d || t.y < b || t.y > e) continue;
      g.fillStyle = C[modo ? MODOS[modo][1](t) : 'tr'];
      g.beginPath(); g.arc(t.x * W - ox, t.y * W - oy, raio(t, z), 0, 7); g.fill(); if (z >= 14) g.stroke();
      if (z >= 18) { g.font = '600 13px Barlow,sans-serif'; g.textAlign = 'left'; g.lineWidth = 3; const s = nf(t.kva, 1), u = t.x * W - ox + 21, v = t.y * W - oy + 4; g.strokeText(s, u, v); g.fillStyle = C.ink; g.fillText(s, u, v); g.lineWidth = 1; }
    }
    if (on('cEQ') && z >= zEQ()) for (const q of base.E) {
      if (q.x < a || q.x > d || q.y < b || q.y > e || !okEQ(q)) continue;
      const u = q.x * W - ox, v = q.y * W - oy, k = z >= 17 ? 6 : z >= 15 ? 4 : 3;
      g.lineWidth = 2; g.strokeStyle = C.mt; g.fillStyle = q.est === 'A' ? C.map : C.mt; g.fillRect(u - k, v - k, 2 * k, 2 * k); g.strokeRect(u - k, v - k, 2 * k, 2 * k);
    }
    g.textAlign = 'center'; g.strokeStyle = C.map;
    if ($('cFA').checked && z >= 15) {
      g.font = '600 12px Barlow,sans-serif'; g.lineWidth = 3.5; g.fillStyle = C.ink; g.textBaseline = 'middle';
      const v = []; for (let i = Math.floor((ox - 60) / 2048); i <= Math.floor((ox + S + 60) / 2048); i++) for (let j = Math.floor((oy - 60) / 2048); j <= Math.floor((oy + S + 60) / 2048); j++) v.push(...rotulosFase(z, i, j));
      for (const n of v) {
        const x = n.x - ox, y = n.y - oy; if (x < -60 || x > S + 60 || y < -60 || y > S + 60) continue;
        g.save(); g.translate(x, y); g.rotate(n.a); g.strokeText(n.t, 0, 0); g.fillText(n.t, 0, 0); g.restore();
      }
      g.textBaseline = 'alphabetic';
    }
    if ($('cBR').checked && z < 18) {
      g.font = '600 14px Barlow,sans-serif'; g.lineWidth = 4; g.fillStyle = C.ink;
      for (const n of nomes(z)) {
        const x = n.x - ox, y = n.y - oy;
        if (x < -n.w || x > S + n.w || y < -20 || y > S + 20) continue;
        g.strokeText(n.t, x, y); g.fillText(n.t, x, y);
      }
    }
    if (on('cSE')) for (const s of AS.length ? AS : base.S) {
      if (!okSE(s)) continue;
      const x = s.x * W - ox, y = s.y * W - oy;
      if (x < -150 || x > S + 150 || y < -30 || y > S + 30) continue;
      g.fillStyle = C.ink; g.lineWidth = 2; g.fillRect(x - 7, y - 7, 14, 14); g.strokeRect(x - 7, y - 7, 14, 14);
      if (z >= zSE()) { g.font = '700 14px Barlow,sans-serif'; g.lineWidth = 4; g.fillStyle = C.ink; const n = 'SE ' + s.t + (s.kv && z >= 15 ? ` ${s.kv} kV` : ''); g.strokeText(n, x, y + 23); g.fillText(n, x, y + 23); }
    }
    return c;
  }
});
const rede = new Rede({maxZoom: 20, updateWhenZooming: false, zIndex: 5});
const marca = L.layerGroup().addTo(map), pino = L.layerGroup().addTo(map);
let rua = null;

const V = i => $(i).value;
const passa = t => (!pot.size || [...pot].some(i => t.kva >= FAIXAS[i][1] && t.kva <= FAIXAS[i][2]))
  && (!V('fase') || (V('fase') === '3') === (t.tipo === 'T')) && (!V('area') || t.area === V('area'))
  && (!V('dono') || (V('dono') === 'PD') === (t.pos === 'PD')) && (feed < 0 || t.f === feed)
  && (!V('solar') || (V('solar') === '0' ? !t.gn : V('solar') === '1' ? t.gn > 0 : V('solar') === '75' ? t.rs >= .75 : t.rs > 1));
const salva = () => { try { const c = map.getCenter(); localStorage.setItem(guarda, JSON.stringify({c: [c.lat, c.lng], z: map.getZoom(), p: [...pot], v: ['fase', 'area', 'solar', 'dono'].map(V), m: modo, id: sel?.id, kw: kw})); } catch {} };
const aplica = () => {
  vis = T.filter(passa);
  $('resumo').textContent = vis.length === T.length ? `Filtrar os transformadores (${nf(T.length)})` : `Transformadores: ${nf(vis.length)} de ${nf(T.length)}`;
  document.querySelectorAll('#pots button').forEach((b, i) => { b.classList.toggle('on', pot.has(i)); b.setAttribute('aria-pressed', pot.has(i)); });
  rede.redraw(); perto(); salva();
};
const legenda = () => {
  $('cor').value = modo;
  const p = (k, t, c = 'pt') => `<span class="${c === 'pt' || c === 'sq' ? 'pt' : ''}"><i class="${c}" style="background:var(--${k})"></i>${t}</span>`;
  $('leg').innerHTML = modo ? MODOS[modo][0].map(([t, k]) => p(k, t)).join('') : '';
  if (!on('cTR')) $('leg').innerHTML = ''; else if (!modo) $('leg').innerHTML = p('tr', 'Transformador');
  if (on('cSE')) $('leg').innerHTML += p('ink', 'Subestação', 'sq');
  const zz = map.getZoom(), ap = z => zz < z ? ' <small>aproxime para ver</small>' : '';
  $('leg').innerHTML += ($('cMT').checked ? p('mt', `Média tensão (MT) <small>${map.getZoom() < 13 ? 'alimenta o trafo' : 'fina: mono ou bifásica'}</small>`, 'ln') : '') + ($('cBT').checked ? p('bt', `Baixa tensão (BT) <small>${zz < zBT() ? 'aproxime para ver' : 'chega às casas'}</small>`, 'ln gr') : '') + ($('cAT').checked ? p('at', 'Transmissão e alta tensão', 'ln') : '') + (torresOn() && TO.length && (zz >= zTO() || !on('cTR')) ? p('at', 'Torre ou poste de alta tensão' + ap(zTO()), 'sq') : '') + (on('cEQ') && (zz >= zEQ() || !on('cTR')) ? p('mt', 'Chave ou religador' + ap(zEQ()), 'sq') : '') + (sel || trecho || feed >= 0 ? p('hi', sel ? 'Rede do trafo escolhido' : feed >= 0 ? 'Alimentador escolhido' : 'Escolhido', 'ln gr') : '');
};

// códigos do Manual da BDGD, revisão 5, anexo II
const EQUIP = {10: 'Banco de capacitores', 12: 'Compensador de reativos', 14: 'Regulador de tensão', 16: 'Chave a gás', 17: 'Chave a óleo', 19: 'Chave faca', 20: 'Chave faca tripolar com carga', 21: 'Chave faca unipolar com carga', 23: 'Chave fusível', 26: 'Chave fusível com lâmina', 27: 'Chave fusível religadora', 29: 'Disjuntor', 30: 'Disjuntor de interligação de barra', 31: 'Lâmina desligadora', 32: 'Religador', 33: 'Seccionadora tripolar', 34: 'Seccionadora unipolar', 35: 'Seccionalizador', 36: 'Seccionalizador monofásico', 47: 'Seccionadora com lâmina de terra', 49: 'Chave tandem'};
const MATE = {1: 'aço', 3: 'aço cobreado', 4: 'aço zincado', 9: 'alumínio liga (CAL)', 5: 'alumínio (CA)', 6: 'alumínio com alma de aço (CAA)', 10: 'cobre'};
const ISO = {7: 'isolado em EPR', 14: 'protegido em PVC', 9: 'isolado em PVC', 10: 'isolado em XLPE', 12: 'nu, sem isolação', 17: 'protegido em XLPE'};
const GEO = {1: 'aérea compacta', 3: 'aérea horizontal', 4: 'aérea multiplexada', 5: 'subterrânea', 7: 'aérea vertical'};
// A bitola vem do código de resistência regulatória (AL1_0AWG, ALI185MM2): o campo de bitola da base
// troca AWG por mm² em alguns cabos de alumínio, e a resistência confirma o AWG.
const cabo = r => {
  const m = r[6].match(/(?:1X)?([\d_]+)(AWG|MCM|MM2?)$/);
  let b = m ? m[1] : '';
  b = !m ? '' : m[2] === 'AWG' ? b.replace('_', '/') + ' AWG' : b.replace('_', ',') + (m[2] === 'MCM' ? ' MCM' : m[2] === 'MM2' ? ' mm²' : ' mm');
  if (r[10]) b = r[10]; // Elektro: bitola pelo código patrimonial, ver extrair.py
  return {b, mat: MATE[r[3]] || '', iso: ISO[r[5]] || '', geo: GEO[r[0]] || '', a: r[7] > 1 ? r[7] : 0, dup: r[11], nu: r[5] === '12', mcm: / MCM$/.test(b) ? parseFloat(b) : 0, n: b ? `${b} ${(MATE[r[3]] || '').replace(/ \(.*| com alma.*/, m => /CA\)$/.test(m) ? ' CA' : /CAA/.test(m) ? ' CAA' : '')}`.trim() : 'Cabo não informado'};
};
const FASES = ['', 'monofásica', 'bifásica', 'trifásica'], nFases = f => (f & 1) + (f >> 1 & 1) + (f >> 2 & 1);
const fases = f => ['A', 'B', 'C'].filter((_, i) => f & 1 << i).join('') + (f & 8 ? ' + neutro' : '');
const voltBT = t => t.sec >= 1000 ? tensao(t.sec) : t.tipo === 'T' && {220: 1, 380: 1, 440: 1}[t.sec] ? {220: '220/127 V', 380: '380/220 V', 440: '440/254 V'}[t.sec] : t.sec === 254 ? '254/127 V' : t.sec + ' V';
const metros = l => { let d = 0; const k = 40075017 * Math.cos(20.47 * Math.PI / 180); for (let i = 2; i < l.p.length; i += 2) d += Math.hypot(l.p[i] - l.p[i - 2], l.p[i + 1] - l.p[i - 1]); return d * k; };
const compr = d => d < 1000 ? nf(d) + ' m' : nf(d / 1000, 1) + ' km';
// ponto da linha mais próximo de (x, y), em unidades normalizadas
const maisPerto = (l, x, y) => { let r = {d: 1e9}; for (let i = 2; i < l.p.length; i += 2) { const ax = l.p[i - 2], ay = l.p[i - 1], u = l.p[i] - ax, v = l.p[i + 1] - ay, h = Math.max(0, Math.min(1, ((x - ax) * u + (y - ay) * v) / (u * u + v * v || 1))), px = ax + h * u, py = ay + h * v, d = Math.hypot(px - x, py - y); if (d < r.d) r = {d, x: px, y: py}; } return r; };
const volta = (x, y) => [Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI, x * 360 - 180];
const proxima = (V, x, y, m) => { let r = null, d = m; for (const l of V) { if (l.c < x - m || l.a > x + m || l.d < y - m || l.b > y + m) continue; const o = maisPerto(l, x, y); if (o.d < d) { d = o.d; r = {l, ...o}; } } return r; };
const alerta = (c, mt) => c.dup ? '<p class="mut">Confira em campo: a base se contradiz neste cabo. O código do cabo e a corrente indicam 240 mm², e dois outros campos dizem 50 mm².</p>' : elk() && !mt && c.nu && c.mcm >= 336 ? '<p class="mut">Confira em campo: é o cabo do cadastro da Neoenergia Elektro, mas é grosso demais para o comum em baixa tensão.</p>' : '';
const fio = (l, mt, tt) => { const c = base.C[l.cb], kv = mt ? (base.F[l.k][2] ? nf(base.F[l.k][2], 1) + ' kV' : 'não informada') : voltBT(T[l.k]); return `<div class="fio ${mt ? 'm' : 'b'}"><h3>${tt}</h3><p><strong>${esc(kv)}${l.fa & 7 ? `, rede ${FASES[nFases(l.fa)]}` : ''}</strong></p><p>Cabo <strong>${esc(c.n)}</strong></p><p class="mut">${esc([/alma/.test(c.mat) ? 'alma de aço' : '', c.iso, c.geo && 'rede ' + c.geo].filter(Boolean).join(', ').replace(/^./, x => x.toUpperCase()))}. ${l.fa & 7 ? (nFases(l.fa) > 1 ? 'Fases ' : 'Fase ') + fases(l.fa) + '. ' : l.fa & 8 ? 'Trecho só com o neutro. ' : ''}${c.a > 0 ? 'Corrente nominal do cabo: ' + nf(c.a) + ' A.' : ''}</p>${alerta(c, mt)}</div>`; };
// quanto da rede é trifásico, bifásico e monofásico, pelo número de fases de cada trecho
const tabFase = v => { const d = [0, 0, 0, 0]; for (const l of v) d[nFases(l.fa)] += metros(l); return `<dl>${[3, 2, 1].filter(n => d[n]).map(n => `<dt>Rede ${FASES[n]}</dt><dd>${compr(d[n])}</dd>`).join('')}</dl>`; };
const porCabo = v => { const m = new Map(); for (const l of v) m.set(base.C[l.cb].n, (m.get(base.C[l.cb].n) || 0) + metros(l)); return [...m].sort((a, b) => b[1] - a[1]); };
const tabCabo = v => `<dl>${porCabo(v).slice(0, 8).map(([n, d]) => `<dt>${esc(n)}</dt><dd>${compr(d)}</dd>`).join('')}</dl>${elk() ? '<p class="mut">Cadastro da Neoenergia Elektro, com bitolas que parecem erradas em parte da rede: confira em campo.</p>' : ''}`;

// painel: mostra uma coisa por vez
let vista = 'inicio';
// anotações da pessoa, uma por item do mapa. Ficam só neste aparelho: {chave: {c cidade, n nome do item, e endereço buscado, t texto, d data, ll}}
let notas = {}, notaDe = null;
const leNotas = () => { try { const v = JSON.parse(localStorage.getItem('rede-notas')); if (v && typeof v === 'object' && !Array.isArray(v)) notas = v; } catch {} };
leNotas();
const alvoNota = (tipo, id, n, ll, e = '', c = cid) => { notaDe = {k: `${c}|${tipo}|${id}`, c, n, e, ll: ll && [+(+ll[0]).toFixed(6), +(+ll[1]).toFixed(6)]}; };
const gravaNota = (a, t) => {
  leNotas(); const v = notas[a.k];
  if (t.trim()) notas[a.k] = {c: a.c, n: a.n, e: v?.e || a.e, ll: a.ll, t, d: new Date().toLocaleDateString('sv')}; else delete notas[a.k];
  let ok = true; try { localStorage.setItem('rede-notas', JSON.stringify(notas)); } catch { ok = false; }
  poeNotas(); return ok;
};
const camN = L.layerGroup().addTo(map);
const poeNotas = () => {
  camN.clearLayers(); if (!on('cNO')) return;
  for (const [k, v] of Object.entries(notas)) if (v.c === cid && v.ll) L.marker(v.ll, {icon: L.divIcon({className: 'np', iconSize: [26, 26], iconAnchor: [34, 34]}), title: 'Anotação: ' + v.t.slice(0, 80), alt: 'Anotação', zIndexOffset: 500}).on('click', () => abreNota(k)).addTo(camN);
};
const pintaNota = edita => {
  const f = $('ficha'), a = notaDe; if (!a) return;
  if (!edita && f.querySelector('#nota')) return;
  let q = f.querySelector('#nota');
  if (!q) {
    q = document.createElement('div'); q.id = 'nota'; const h = f.querySelector('h2'), c = document.createElement('div'); c.className = 'cab';
    f.prepend(c); if (h) c.append(h); c.insertAdjacentHTML('beforeend', '<button class="btn" id="nbt">Anotar</button>'); c.after(q); $('nbt').onclick = () => pintaNota('sim');
  }
  const v = notas[a.k], cel = matchMedia('(max-width:759px)').matches;
  $('nbt').hidden = !!v || edita === 'sim';
  if (edita !== 'sim') { q.innerHTML = v ? `<div class="nota"><b>Minha anotação</b><p>${esc(v.t)}</p><div class="row"><button class="btn" id="ned">Editar</button><small>${dataBr(v.d)}</small></div></div>` : ''; if (v) $('ned').onclick = () => pintaNota('sim'); return; }
  q.innerHTML = `<div class="nota"><label for="ntx"><b>Minha anotação</b></label><textarea id="ntx" rows="4" maxlength="3000" placeholder="Ex.: poste trocado, transformador novo, falar com o vizinho"></textarea><p class="mut" id="nst" role="status">Fica só neste aparelho.</p><div class="row"><button class="btn on" id="nok">Salvar</button><button class="btn" id="nap"${v ? '' : ' hidden'}>Apagar</button></div></div>`;
  const x = $('ntx'); x.value = v?.t || '';
  const g = () => { const ok = gravaNota(a, x.value); $('nst').textContent = !ok ? 'Não consegui salvar neste aparelho. Copie o texto antes de sair.' : x.value.trim() ? 'Salvo neste aparelho.' : 'Fica só neste aparelho.'; $('nap').hidden = !x.value.trim(); return ok; };
  x.oninput = g; // salva a cada letra: nada se perde se o app fechar
  $('nok').onclick = () => { if (!g()) return; if (cel) tamanho('meio'); pintaNota('nao'); };
  $('nap').onclick = e => { const b = e.currentTarget; if (b.dataset.c) { gravaNota(a, ''); if (cel) tamanho('meio'); return pintaNota('nao'); } b.dataset.c = 1; b.textContent = 'Confirmar'; setTimeout(() => { if (b.isConnected) { delete b.dataset.c; b.textContent = 'Apagar'; } }, 4000); };
  if (cel) tamanho('cheio');
  x.focus({preventScroll: true}); q.scrollIntoView({block: 'nearest'});
};
// abre o item da anotação; se ele não existir mais na base, marca o ponto e mostra a anotação do mesmo jeito
const abreNota = k => {
  const v = notas[k]; if (!v) return; if (v.c !== cid) return vaiPara(v.c, {nt: k});
  $('achados').innerHTML = ''; const [, tipo, ...r] = k.split('|'), id = r.join('|'), z = Math.max(17, map.getZoom()), eq = o => o.lat.toFixed(5) + ',' + o.lng.toFixed(5) === id, vai = f => o => { map.setView(v.ll, z); f(o); };
  const [acha, f] = {T: [() => T.find(t => t.id === id), t => abre(t, true)], C: [() => base.E.find(eq), vai(chave)], S: [() => AS.find(eq), vai(subest)], O: [() => TO.find(eq), vai(torre)],
    A: [() => base.F.findIndex(o => o[0] + '|' + o[1] === id) + 1, i => alim(i - 1)], X: [() => AT.find(l => l.t + '|' + l.kv === id), l => { alta(l); map.fitBounds(L.latLngBounds(AT.filter(o => o.r === l.r).flatMap(o => o.g)), {padding: [30, 30]}); }],
    L: [() => { const p = map.project(v.ll, 0), m = 3 / 37500000, a = proxima(MT, p.x / 256, p.y / 256, m), b = proxima(BTf, p.x / 256, p.y / 256, m); return a || b ? [a, b] : null; }, vai(o => linhas(...o))]}[tipo] || [() => null];
  const o = acha(); if (o) f(o); else if (v.ll) ponto(...v.ll, z); else return;
  if (notaDe.k !== k) { notaDe = {k, c: v.c, n: v.n, e: v.e, ll: v.ll}; pintaNota('nao'); }
};
const listaNotas = () => {
  const v = Object.entries(notas).sort((a, b) => b[1].d.localeCompare(a[1].d)); $('notas').hidden = !v.length; if (!v.length) return;
  $('nqt').textContent = `Minhas anotações (${v.length})`;
  lista($('nli'), '', v.map(([k, n]) => ({t: n.t.length > 90 ? n.t.slice(0, 90) + '…' : n.t, s: [n.e || n.n, n.c !== cid && cidade(n.c)?.nome].filter(Boolean).join(', '), f: () => abreNota(k)})));
};
const mostra = (v, t) => { vista = v; for (const i of ['inicio', 'ficha', 'opcoes']) $(i).hidden = i !== v; $('tit').textContent = t; $('perto').hidden = v !== 'ficha'; if ($('main').dataset.s === 'min' && v !== 'inicio') tamanho('meio'); $('fx').hidden = v === 'inicio' && !matchMedia('(max-width:759px)').matches; $('fx').textContent = v === 'inicio' ? 'Esconder' : 'Fechar'; $('tam').hidden = false; $('rol').scrollTop = 0; if (v === 'ficha') pintaNota(); if (v === 'inicio') listaNotas(); };
const tamanho = s => { $('main').dataset.s = s; $('tam').textContent = {min: 'Mostrar', meio: 'Expandir', cheio: 'Reduzir'}[s]; if (s === 'min') $('fx').hidden = true; else if (vista !== 'inicio' || s === 'meio') $('fx').hidden = false; };

const titulo = t => `${nf(t.kva, 1)} kVA ${TIPO[t.tipo] || ''}`;
const tensao = v => v >= 1000 ? nf(v / 1000, 1) + ' kV' : v + ' V';
const lista = (el, h, v) => {
  el.innerHTML = h + v.map((o, i) => `<button class="item" data-i="${i}"><span>${esc(o.t)}</span><small>${esc(o.s)}</small></button>`).join('');
  el.querySelectorAll('.item').forEach(b => b.onclick = () => { if (el.id === 'achados') { const o = v[b.dataset.i]; if (o.o !== undefined) $('busca').value = o.t; $('busca').blur(); } v[b.dataset.i].f(); });
};
let ref = null;
const perto = () => {
  $('main').classList.toggle('sel', !!sel);
  if (sel || feed >= 0 || !ref) { $('perto').innerHTML = ''; return; }
  const c = ref || map.getCenter();
  const k = Math.cos(c.lat * Math.PI / 180);
  const v = vis.map(t => [t, Math.hypot((t.lng - c.lng) * k, t.lat - c.lat) * 111195]).sort((a, b) => a[1] - b[1]).slice(0, 6);
  lista($('perto'), `<h3>Mais próximos do ${ref ? 'ponto marcado' : 'centro do mapa'}</h3>` + (v.length ? '' : '<p class="mut">Nenhum transformador com esses filtros. Limpe os filtros para ver todos.</p>'),
    [...v.map(([t, d]) => ({t: titulo(t), s: d < 1000 ? nf(d) + ' m' : nf(d / 1000, 1) + ' km', f: () => abre(t, true)})), ...(ref ? [{t: 'Desmarcar ponto', s: '', f: () => { ref = null; pino.clearLayers(); perto(); }}] : [])]);
};
const fecha = () => {
  if (vista === 'opcoes') { sel || feed >= 0 || trecho ? mostra('ficha', tituloFicha) : mostra('inicio', 'Como usar'); return true; }
  if (vista === 'inicio') return false;
  const f = feed; sel = null; ende = null; feed = -1; trecho = null; ref = null; marca.clearLayers(); pino.clearLayers(); $('ficha').innerHTML = ''; $('busca').value = '';
  mostra('inicio', 'Como usar'); f >= 0 ? aplica() : (perto(), salva()); legenda(); return true;
};
window.voltar = () => !$('lc').hidden ? ($('cid').blur(), true) : $('achados').innerHTML ? ($('achados').innerHTML = '', true) : fecha(); // botão Voltar do Android
let trecho = null, tituloFicha = '', aba = 'solar';
let kw = 5;
const cor = (v, a, b) => v <= a ? 'ok' : v <= b ? 's2' : 's3';
const topo = t => {
  if (!ende) return ['', ''];
  const o = ende.v.find(x => x.t !== t), eu = ende.v.find(x => x.t === t), um = ende.v[0].t === t;
  const bt = o ? `<div class="row" style="margin:6px 0"><button class="btn" id="outro">${um ? 'Ver a segunda opção' : 'Voltar ao mais provável'} (${nf(o.t.kva, 1)} kVA)</button></div>` : '';
  return [`<p>${esc(ende.r)}</p>${ende.aviso ? `<p class="mut">${esc(ende.aviso)}</p>` : ''}<p class="mut">${eu.so ? `O transformador fica a ${nf(eu.d)} m do endereço e não tem rede de baixa própria na base.` : `A rede dele passa a ${nf(eu.d)} m do endereço.`}${ende.duv ? ' Outra rede passa quase à mesma distância: confira as duas opções.' : ''}</p>${ende.duv || !um ? bt : ''}`, ende.duv || !um ? '' : bt];
};
const calc = t => {
  const el = $('calc');
  if (semBase(t)) { el.innerHTML = `<div class="sinal"><b><i style="background:var(--s0)"></i>Sem estimativa</b><p>${t.pos !== 'PD' ? 'Transformador particular sem clientes de baixa tensão na base. Use a conta de energia ou a medição da própria unidade.' : 'A base não tem consumo ligado a este transformador.'}</p></div>`; return; }
  const p = t.cg * 100, pm = t.cm * 100, n = nivel(t);
  el.innerHTML = `<div class="sinal"><b><i style="background:var(--${['ok', 's2', 's3'][n]})"></i>${(elk() ? ['Dentro do limite de referência', 'Perto do limite de referência', 'Acima do limite de referência'] : ['Dentro do limite da Energisa', 'Perto do limite da Energisa', 'Acima do limite da Energisa'])[n]}</b><p>${['O consumo cabe no limite da norma NDU 006, já contando o crescimento mínimo de 10 anos.', 'Pelo pico provável o consumo cabe no limite da norma NDU 006. Pelo pico máximo, não.', 'Pela estimativa, o consumo passa do limite da norma NDU 006.' + (elk() || t.tipo !== 'T' || t.pos !== 'PD' ? '' : t.kva >= 112.5 ? ' Neste tamanho, a norma prevê dividir a rede com outro transformador em vez de pôr um maior.' : ' Se a Energisa for melhorar este ponto, a norma prevê transformador de até 112,5 kVA.')][n]}${elk() ? ' Essa norma é da Energisa. Aqui quem atende é a Neoenergia Elektro, e a regra dela não foi conferida.' : ''}</p></div>
  <div class="med"><span>Pico provável, perto das ${t.h}h</span><b>${nf(p)}%</b></div><div class="bar"><i style="width:${Math.min(100, p)}%;background:var(--${cor(p, LC * 100, 100)})"></i><u style="left:${LC * 100}%"></u></div>
  <div class="med"><span>Pico máximo, se todos usarem juntos</span><b>${nf(pm)}%</b></div><div class="bar"><i style="width:${Math.min(100, pm)}%;background:var(--${cor(pm, LC * 100, 100)})"></i><u style="left:${LC * 100}%"></u></div><p class="mut">De ${nf(t.pk, 1)} a ${nf(t.pm, 1)} kVA em um transformador de ${nf(t.kva, 1)} kVA. O limite hoje é ${nf(LC * 100)}%, para chegar a no máximo 100% em 10 anos. ${t.h >= 17 || t.h < 7 ? 'Consumo da noite não impede solar.' : 'O pico acontece com sol, então a geração solar ajuda a aliviar o transformador.'}</p>
  <h3>Testar um projeto solar</h3><div class="sim"><label for="kw">Potência do inversor</label><input type="number" id="kw" min="0" step="0.5" inputmode="decimal" value="${kw}"><span>kW</span></div><div id="res" aria-live="polite"></div>`;
  const res = () => {
    const a = sobra(t), d = sobra(t, kw), pior = sobra(t, kw, t.mid), pc = v => Math.max(0, v / t.kva * 100), semInv = Math.max(0, dia(t) / SIM - t.gk), max = Math.max(0, (LIM * t.kva + dia(t)) / SIM - t.gk);
    // sinal pelo tamanho do projeto e do transformador, como nas cartas da Energisa de 2024 a 2026; a sobra solar não separou os casos com e sem obra
    const so = t.uc <= 3, grande = kw > t.kva || (kw >= t.kva && !so); // até 3 clientes: trafo exclusivo ou quase
    const cheio = a > LIM * t.kva ? ' A solar já ligada aqui passa de 80% do transformador.' : d > LIM * t.kva ? ' Com o projeto, a sobra passa de 80% do transformador.' : '';
    const [n, k, x] = !kw ? ['Informe a potência', 's0', 'Digite os kW do inversor para ver a chance de obra.']
      : kw > OBRA && so && !grande ? ['Obra possível', 's2', `O transformador de ${nf(t.kva, 1)} kVA atende só ${t.uc > 1 ? t.uc + ' clientes' : 'um cliente'} e o projeto cabe nele. Em casos assim passou sem obra, mas o aumento de carga ainda pode pedir. Consulte a ${DI()} antes de fechar com o cliente.` + cheio]
      : kw > OBRA ? ['Obra provável', 's3', 'Acima de 50 kW, a Energisa trata como carga nova grande (padrão de 200 A) e costuma pedir obra na rede, mesmo com pouca sobra de solar. A obra também pode vir no pedido de aumento de carga.' + cheio]
      : grande ? ['Obra provável', 's3', `O projeto ${kw > t.kva ? 'é maior que' : 'ocupa todo'} o transformador de ${nf(t.kva, 1)} kVA. Em casos assim, a Energisa trocou o transformador por um maior.` + cheio]
      : kw > PEQ || kw > FOLGA * t.kva ? ['Obra possível', 's2', `O projeto usa ${nf(kw / t.kva * 100)}% do transformador de ${nf(t.kva, 1)} kVA, e há poucos casos reais assim para comparar. Consulte a ${DI()} antes de fechar com o cliente.` + cheio]
      : d <= 0 ? ['Obra pouco provável', 'ok', pior > 0 ? 'Pela estimativa, os clientes deste transformador consomem toda a solar em um dia comum. No dia de menor consumo pode sobrar.' : 'Pela estimativa, os clientes deste transformador consomem toda a solar mesmo no dia de menor consumo.']
      : ['Obra pouco provável', cheio ? 's1' : 'ok', 'Projetos deste tamanho têm passado sem obra, mesmo devolvendo energia para a rede ao meio-dia.' + cheio];
    const reg = d > 0 ? (kw <= 7.5 ? 'Até 7,5 kW em autoconsumo local, a regra da ANEEL (art. 73-A) dispensa a análise de inversão de fluxo.' : 'Acima de 7,5 kW, a distribuidora pode analisar inversão de fluxo e pedir obra ou redução.') : '';
    const linhaB = (r, v) => `<div class="med"><span>${r}</span><b>${v > 0 ? nf(v, 1) + ' kW, ' + nf(pc(v)) + '%' : 'sem sobra'}</b></div><div class="bar"><i style="width:${Math.min(100, pc(v))}%;background:var(--${v <= 0 ? 'ok' : v <= LIM * t.kva ? 's1' : 's3'})"></i><u style="left:80%"></u></div>`;
    $('res').innerHTML = `<div class="sinal"><b><i style="background:var(--${k})"></i>${n}</b><p>${x} ${reg}</p></div>${linhaB('Sobra ao meio-dia hoje', a)}${linhaB('Com o projeto', d)}<dl><dt>Com o projeto, no dia de menor consumo</dt><dd>${pior > 0 ? nf(pior, 1) + ' kW, ' + nf(pc(pior)) + '%' : 'sem sobra'}</dd><dt>Sem devolver à rede</dt><dd>${semInv >= .5 ? 'até ' + nf(semInv, 1) + ' kW' : 'não há espaço'}</dd><dt>Até o limite de 80%</dt><dd>${max >= .5 ? 'até ' + nf(max, 1) + ' kW' : 'não há espaço'}</dd></dl><p class="mut">Triagem com dados de 12/2025. ${elk() ? 'A chance de obra vem de casos da Energisa MS, não da Neoenergia Elektro: use só como referência. ' : ''}Quem decide é a ${DI()}, no orçamento de conexão.</p>`;
  };
  $('kw').oninput = () => { const v = parseFloat(V('kw')); kw = v > 0 ? Math.min(v, 5000) : 0; res(); salva(); };
  res();
};
// distância em metros do ponto à rede de baixa tensão de cada transformador
// aproxima no endereço e no transformador escolhido; refaz quando o teclado do celular fecha e o mapa cresce
let quadro = 0;
const enquadra = novo => {
  if (!ende || !sel) return;
  if (!novo) quadro = Date.now() + 1500;
  map.invalidateSize({animate: false, pan: false});
  const b = L.latLngBounds([ende.casa, [sel.lat, sel.lng]]), q = map.getSize();
  if (q.y < 230 || q.x < 260) map.setView(b.getCenter(), 17, {animate: false});
  else map.fitBounds(b, {paddingTopLeft: [70, 50], paddingBottomRight: [90, 60], maxZoom: 19, animate: false});
};
new ResizeObserver(() => { if (Date.now() < quadro) enquadra(true); }).observe($('map'));
map.on('dragstart', () => { quadro = 0; });
// os dois transformadores cuja rede de baixa tensão passa mais perto do ponto
let comBT;
const candidatos = (lat, lng) => {
  const mx1 = 40075017 * Math.cos(lat * Math.PI / 180), x = mx(lng * 1e5), y = my(lat * 1e5), m = 250 / mx1, best = new Map();
  for (const l of BT) {
    if (l.c < x - m || l.a > x + m || l.d < y - m || l.b > y + m) continue;
    const o = maisPerto(l, x, y), a = best.get(l.k);
    if (!a || o.d < a.o.d) best.set(l.k, {o, l});
  }
  const v = [...best].map(([k, a]) => ({t: T[k], d: a.o.d * mx1, l: a.l, p: volta(a.o.x, a.o.y)})).filter(o => o.d <= 100).sort((a, b) => a.d - b.d).slice(0, 2);
  if (v.length) return v;
  // sem rede de baixa por perto, comum na área rural: vale o transformador exclusivo, que não tem rede própria na base
  comBT ??= new Set(BT.map(l => l.k));
  return T.filter(t => t.uc && !comBT.has(t.i)).map(t => ({t, d: Math.hypot(t.x - x, t.y - y) * mx1, l: null, p: [t.lat, t.lng], so: true})).filter(o => o.d <= 100).sort((a, b) => a.d - b.d).slice(0, 2);
};
// coordenada digitada ou colada: decimal (-20.4697, -54.6201) ou graus, minutos e segundos (20°28'11"S 54°37'12"W).
// Devolve null se não for coordenada; {fora} se for, mas não for em Mato Grosso do Sul.
const lerCoord = q => {
  const t = norm(q).replace(/[º˚]/g, '°').replace(/[′’‘´`]/g, "'").replace(/[″“”]|''/g, '"').replace(/[−–]/g, '-').replace(/\s*(?:LATITUDE|LONGITUDE|LAT|LONG|LNG|LON)\b\.?\s*[:=]?\s*/g, ' ').replace(/^[\s(]+|[\s).]+$/g, '');
  const n = '([-+]?)\\s*(?:(\\d{1,3}(?:[.,]\\d+)?)\\s*°\\s*(?:(\\d{1,2}(?:[.,]\\d+)?)\\s*\'\\s*(?:(\\d{1,2}(?:[.,]\\d+)?)\\s*"?)?)?|(\\d{1,3}[.,]\\d+))', h = '\\s*([NSLEOW])', sep = '(?:\\s*[,;/]\\s*|\\s+|(?=-))';
  let m, a, b;
  const um = (sinal, g, mi, se, d, letra = '') => {
    const f = x => x ? +x.replace(',', '.') : 0, v = d ? f(d) : f(g) + f(mi) / 60 + f(se) / 3600;
    return f(mi) >= 60 || f(se) >= 60 ? null : {v: sinal === '-' || /[SOW]/.test(letra) ? -v : v, letra, solto: !sinal && !letra};
  };
  if ((m = t.match(new RegExp(`^${n}${h}\\s*[,;/]?\\s*${n}${h}$`)))) { a = um(...m.slice(1, 7)); b = um(...m.slice(7, 13)); }
  else if ((m = t.match(new RegExp(`^([NSLEOW])\\s*${n}\\s*[,;/]?\\s*([NSLEOW])\\s*${n}$`)))) { a = um(...m.slice(2, 7), m[1]); b = um(...m.slice(8, 13), m[7]); }
  else if ((m = t.match(new RegExp(`^${n}${sep}${n}$`)))) { a = um(...m.slice(1, 6)); b = um(...m.slice(6, 11)); }
  if (!a || !b) return null;
  const lat = x => Math.abs(x.v) > 17 && Math.abs(x.v) < 24.3, lng = x => Math.abs(x.v) > 50.7 && Math.abs(x.v) < 58.4;
  if (/[LEOW]/.test(a.letra) && /[NS]/.test(b.letra) || !a.letra && !b.letra && lng(a) && lat(b)) [a, b] = [b, a]; // veio longitude primeiro
  if (/[LEOW]/.test(a.letra) || /[NS]/.test(b.letra)) return null;
  // em MS as duas são negativas: sem sinal e sem letra, só pode ser esquecimento
  if (lat(a) && lng(b)) for (const x of [a, b]) if (x.solto) x.v = -x.v;
  const p = [a.v, b.v].map(x => Math.round(x * 1e6) / 1e6);
  return lat(a) && lng(b) && a.v < 0 && b.v < 0 ? {p, t: p.join(', ')} : {fora: true};
};
const provavel = (lat, lng, r, aviso = '') => {
  const v = candidatos(lat, lng);
  if (feed >= 0) { feed = -1; }
  ponto(lat, lng);
  $('achados').innerHTML = '';
  if (!v.length) { notaDe.e = r; map.setView([lat, lng], 17); tituloFicha = 'Sem rede por perto'; $('ficha').innerHTML = `<p style="margin-top:8px"><strong>${esc(r)}</strong></p><p>Nenhuma rede de baixa tensão a menos de 100 m deste ponto. Pode ser área rural, atendimento em média tensão ou rede nova. Veja os transformadores mais próximos:</p>`; const o = cidadeEm(lat, lng); if (o && o.id !== cid) { $('ficha').innerHTML = `<p style="margin-top:8px"><strong>${esc(r)}</strong></p><p>Este ponto parece ser de ${esc(o.nome)}. O mapa aberto é o de ${esc(cidade(cid).nome)}.</p><div class="row"><button class="btn" id="voutra">Abrir ${esc(o.nome)} neste ponto</button></div>`; $('voutra').onclick = () => vaiPara(o.id, {ll: lat + ',' + lng, r, kw}); } mostra('ficha', tituloFicha); return; }
  ende = {r, aviso, v, casa: [lat, lng], duv: v[1] && v[1].d - v[0].d < 10};
  abre(v[0].t);
  enquadra();
};
const TIPOS = {R: 'RUA', AV: 'AVENIDA', TV: 'TRAVESSA', AL: 'ALAMEDA', ROD: 'RODOVIA', PCA: 'PRACA', DR: 'DOUTOR', PROF: 'PROFESSOR', CATORZE: 'QUATORZE', '1O': '1', '1º': '1', GAL: 'GENERAL', CEL: 'CORONEL', MAL: 'MARECHAL', PRES: 'PRESIDENTE'};
const VIAS = new Set(['RUA', 'AVENIDA', 'TRAVESSA', 'ALAMEDA', 'RODOVIA', 'PRACA', 'ESTRADA', 'VIELA', 'BECO']);
const NUM = {PRIMEIRO: 1, UM: 1, DOIS: 2, TRES: 3, QUATRO: 4, CINCO: 5, SEIS: 6, SETE: 7, OITO: 8, NOVE: 9, DEZ: 10, ONZE: 11, DOZE: 12, TREZE: 13, QUATORZE: 14, QUINZE: 15, DEZESSEIS: 16, DEZESSETE: 17, DEZOITO: 18, DEZENOVE: 19, VINTE: 20, TRINTA: 30};
// palavras da rua, com os números também em algarismos: VINTE E SEIS vale 26
const palavras = n => { const w = n.split(' '), o = [...w]; for (let i = 0; i < w.length; i++) if (NUM[w[i]]) { if (NUM[w[i]] >= 20 && w[i + 1] === 'E' && NUM[w[i + 2]] < 10) { o.push(String(NUM[w[i]] + NUM[w[i + 2]])); i += 2; } else o.push(String(NUM[w[i]])); } return o; };
const carregaRuas = () => ruas ??= baixa('enderecos').then(a => a.map(r => ({n: norm(r[0]), p: palavras(norm(r[0])), t: nome(r[0]), b: r[1], f: r[2]})).map(r => ({...r, ps: r.p.filter(x => !LIGA.has(x) && !VIAS.has(x)), pb: r.b.flatMap(b => norm(b).split(' '))}))).catch(e => { ruas = null; throw e; });
const LIGA = new Set(['DE', 'DO', 'DA', 'DOS', 'DAS', 'E', 'O', 'A', 'EM']);
// grafias que soam igual: Luiz/Luis, Thomaz/Tomas, Souza/Sousa
const som = x => x.replace(/PH/g, 'F').replace(/([TRC])H/g, '$1').replace(/^H/, '').replace(/Y/g, 'I').replace(/Z/g, 'S').replace(/W/g, 'V').replace(/K/g, 'C').replace(/(.)\1+/g, '$1');
const dist = (a, b, m) => { // distância de edição, desiste acima de m
  if (Math.abs(a.length - b.length) > m) return m + 1;
  let p = Array.from({length: b.length + 1}, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); if (Math.min(...c) > m) return m + 1; p = c; }
  return p[b.length];
};
const parece = (q, w) => { const a = som(q), b = som(w), m = a.length >= 7 ? 2 : a.length >= 4 ? 1 : 0; return b.startsWith(a) || dist(a, b, m) <= m; };
const igual = (x, z) => /^\d+$/.test(x) ? x === z : z.startsWith(x);
// do mais exigente ao mais tolerante; para no primeiro que achar alguma rua
const NIVEIS = [
  (q, r) => q.every(x => r.p.some(z => igual(x, z))),
  (q, r) => { const n = q.filter(x => !VIAS.has(x)); let rua = 0; return n.every(x => r.p.some(z => igual(x, z)) ? ++rua : r.pb.some(z => igual(x, z))) && rua > 0; },
  (q, r) => { const n = q.filter(x => !VIAS.has(x)); let rua = 0; return n.every(x => /^\d+$/.test(x) ? r.p.includes(x) : r.ps.some(z => parece(x, z)) ? ++rua : r.pb.some(z => igual(x, z))) && rua > 0; },
  (q, r) => { const n = q.filter(x => !VIAS.has(x) && !/^\d+$/.test(x)); return n.length > 1 && n.filter(x => r.ps.some(z => parece(x, z))).length >= n.length - 1; }
];
const enderecos = (s, R) => {
  const w0 = s.replace(/[.,;/]/g, ' ').replace(/\s-\s/g, ' ').replace(/\bN[Oº°]?\s*(?=\d)/g, ' ').replace(/\s+MS\s*$/, '').replace(new RegExp('\\s+' + (cidade(cid)?.k || 'CAMPO GRANDE') + '\\s*$'), '').split(/\s+/).filter(Boolean).map(x => TIPOS[x] || x);
  const w = w0.filter(x => !LIGA.has(x));
  if (!w.some(x => !VIAS.has(x))) return [];
  let v = [], num = 0, nivel = 0;
  for (; nivel < NIVEIS.length && !v.length; nivel++) {
    const casa = q => q.some(x => !VIAS.has(x)) ? R.filter(r => NIVEIS[nivel](q, r)) : [];
    // o número da casa é o último número, salvo quando faz parte do nome da rua
    for (let i = w.length - 1; i > 0 && !v.length; i--) if (/^\d+$/.test(w[i])) {
      v = casa(w.slice(0, i));
      if (!v.length) continue;
      num = +w[i];
      const resto = w.slice(i + 1), z = resto.length ? v.filter(r => resto.every(x => r.pb.some(k => igual(x, k)))) : [];
      if (z.length) v = z;
    }
    if (!v.length) v = casa(w);
  }
  const chave = w.filter(x => !VIAS.has(x) && !/^\d+$/.test(x)), frase = w0.filter(x => !VIAS.has(x) && !/^\d+$/.test(x)).join(' ');
  // melhor primeiro: frase igual, menos letras trocadas, nome mais curto
  const nota = r => (r.n.endsWith(frase) ? 0 : 5) + chave.reduce((t, x) => t + Math.min(4, ...r.p.map(z => z.startsWith(x) ? (z === x ? 0 : .5) : dist(x, z, 3))), 0) + r.p.length * .3;
  v = v.map(r => [nota(r), r]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  return v.slice(0, 6).flatMap(r => {
    const P = []; let x = 0, y = 0;
    for (let i = 0; i < r.f.length; i += 4) { x += r.f[i + 2]; y += r.f[i + 3]; P.push({n: r.f[i], b: r.b[r.f[i + 1]], x, y}); }
    const C = P.filter(p => p.n);
    if (!num || !C.length) return [{t: r.t, s: num ? 'sem numeração' : 'digite o número', f: () => { if (!num && C.length) { map.fitBounds(L.latLngBounds(C.map(p => [p.y / 1e5, p.x / 1e5])), {padding: [20, 20], maxZoom: 17}); $('busca').value = r.t + ', '; $('busca').focus(); $('achados').innerHTML = '<p class="mut">Agora digite o número da casa.</p>'; } else { const p = P[P.length >> 1]; ponto(p.y / 1e5, p.x / 1e5, 17); $('achados').innerHTML = ''; } }}];
    let e = C.filter(p => p.n === num), perto = false;
    if (!e.length) { const c = p => Math.abs(p.n - num) + (p.n % 2 === num % 2 ? 0 : 12), m = Math.min(...C.map(c)); e = C.filter(p => c(p) === m).slice(0, 2); perto = true; }
    // mesmo número em bairros diferentes: só repete quando os pontos estão longe um do outro
    const u = []; for (const p of e) if (u.every(o => Math.hypot(o.x - p.x, o.y - p.y) > 60)) u.push(p);
    return u.slice(0, 4).map(p => ({o: Math.abs(p.n - num), certo: !perto, p: [p.y / 1e5, p.x / 1e5], r: `${r.t}, ${p.n}, ${nome(p.b)}`, t: `${r.t}, ${p.n}`, s: perto ? `mais próximo do ${num}` : nome(p.b), f: () => provavel(p.y / 1e5, p.x / 1e5, `${r.t}, ${p.n}, ${nome(p.b)}`, perto ? `O número ${num} não está no cadastro do IBGE. Usei o mais próximo.` : '')}));
  }).sort((a, b) => (a.o ?? 1e9) - (b.o ?? 1e9));
};
const rotulo = (ll, t, dir) => L.tooltip({permanent: true, direction: dir, className: 'rot', offset: dir === 'top' ? [0, -14] : [0, 14]}).setLatLng(ll).setContent(document.createTextNode(t).textContent).addTo(marca);
const ABAS = {
  solar: t => `<div id="calc"></div><h3>Solar já instalada em baixa tensão</h3>${t.gn ? `<div class="bar"><i style="width:${Math.min(100, t.rs * 100)}%;background:var(--${solCor(t)})"></i></div><p>${nf(t.gk, 1)} kW em ${nf(t.gn)} ${t.gn > 1 ? 'sistemas' : 'sistema'}, ${nf(t.rs * 100)}% da potência do transformador</p>` : '<p>Nenhum sistema registrado</p>'}`,
  rede: t => {
    const m = proxima(MT, t.x, t.y, 15 / 37544000), v = BT.filter(l => l.k === t.i), e = ende?.v.find(o => o.t === t);
    return `${e?.l ? fio(e.l.fa & 7 ? e.l : proxima(v.filter(l => l.fa & 7), mx(ende.casa[1] * 1e5), my(ende.casa[0] * 1e5), 1)?.l || e.l, false, 'Passa na frente do endereço: baixa tensão') : ''}${m ? fio(m.l, true, 'Chega no transformador: média tensão') : ''}${!e && v.length ? fio(v.reduce((a, l) => metros(l) > metros(a) ? l : a), false, 'Sai do transformador: baixa tensão') : ''}
    ${v.length ? `<h3>Fases da baixa tensão deste transformador</h3>${tabFase(v)}<h3>Cabos da baixa tensão deste transformador</h3>${tabCabo(v)}` : '<p>A base não tem rede de baixa tensão ligada a este transformador.</p>'}${base.F[t.f] ? '<div class="row"><button class="btn" id="vf">Ver o alimentador inteiro</button></div>' : ''}<p class="mut">Toque em qualquer linha do mapa para ver o cabo daquele trecho.</p>`;
  },
  dados: t => {
    const F = base.F[t.f], co = t.lat.toFixed(5) + ',' + t.lng.toFixed(5);
    const d = [['Potência', nf(t.kva, 1) + ' kVA'], ['Ligação', TIPO[t.tipo] || ''], ['Tensão primária', t.kv ? nf(t.kv, 2) + ' kV' : ''], ['Tensão secundária', t.sec ? voltBT(t) : ''], ['Alimentador', F ? F[0] : 'Não informado'], ['Subestação', F ? nSE(F[1]) : ''],
      ['Elo fusível', t.elo], ['Bairro', t.b >= 0 ? nome(base.N[t.b][0]) : ''], ['CEP', t.cep], ['Instalação', POSTO[t.posto] || ''], ['Propriedade', t.pos === 'PD' ? 'Distribuidora' : 'Particular ou outros'],
      ['Conectado em', t.dt.split('-').reverse().join('/')], ['Código na base', t.id], ['Coordenadas', co]].filter(x => x[1]);
    return `<dl>${d.map(x => `<dt>${x[0]}</dt><dd>${esc(x[1])}</dd>`).join('')}</dl><div class="row"><a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${co}">Abrir no Google Maps</a><button class="btn" id="cop">Copiar coordenadas</button></div>`;
  }
};
const pintaAba = t => {
  document.querySelectorAll('.abas button').forEach(b => { b.classList.toggle('on', b.dataset.a === aba); b.setAttribute('aria-pressed', b.dataset.a === aba); });
  $('aba').innerHTML = ABAS[aba](t);
  if (aba === 'solar') calc(t);
  if ($('vf')) $('vf').onclick = () => alim(t.f);
  if ($('cop')) $('cop').onclick = async e => { const b = e.currentTarget, co = t.lat.toFixed(5) + ',' + t.lng.toFixed(5); let ok = true; try { await navigator.clipboard.writeText(co); } catch { const i = document.createElement('textarea'); i.value = co; document.body.append(i); i.select(); ok = document.execCommand('copy'); i.remove(); } b.textContent = ok ? 'Copiado' : 'Copie o texto acima'; };
};
const abre = (t, vai) => {
  sel = t; trecho = null; marca.clearLayers();
  if (ende && ende.v[0].t !== t && ende.v[1]?.t !== t) { ende = null; ref = null; pino.clearLayers(); }
  realce(BT.filter(l => l.k === t.i).map(l => l.g), 6); anel(t, 14);
  if (ende) {
    const e = ende.v.find(o => o.t === t), sobe = t.lat > ende.casa[0];
    L.polyline([ende.casa, e.p], {color: C.ink, weight: 3, dashArray: '5 6', interactive: false}).addTo(marca);
    rotulo(ende.casa, 'Endereço', sobe ? 'bottom' : 'top');
    rotulo([t.lat, t.lng], ende.v[0].t === t ? 'Transformador provável' : 'Segunda opção', sobe ? 'top' : 'bottom');
  }
  if (vai) map.setView([t.lat, t.lng], Math.max(17, map.getZoom()));
  $('ficha').innerHTML = `<h2>${esc(titulo(t))}</h2>${topo(t)[0]}<p>${t.uc ? nf(t.uc) + (t.uc > 1 ? ' clientes ativos' : ' cliente ativo') + ' em baixa tensão' : 'Sem cliente ativo de baixa tensão na base'}</p>
  <div class="abas"><button data-a="solar">Solar</button><button data-a="rede">Cabo e tensão</button><button data-a="dados">Dados</button></div><div id="aba"></div>${topo(t)[1]}${solto ? '<div class="row pc"><button class="btn" id="psalva">Salvar em Meus projetos</button><button class="btn" id="presumo">Resumo para o memorial</button></div>' : ''}`;
  if (solto) { $('psalva').onclick = () => { guardaProj({end: ende?.r || '', ll: ende?.casa || [t.lat, t.lng], tid: t.id, kw}); abreProj(); }; $('presumo').onclick = () => mostraResumo({end: ende?.r || '', ll: ende?.casa || [t.lat, t.lng], tid: t.id, kw}); }
  document.querySelectorAll('.abas button').forEach(b => b.onclick = () => { aba = b.dataset.a; pintaAba(t); $('rol').scrollTop = b.parentNode.offsetTop - 8; });
  $('outro')?.addEventListener('click', () => { abre(ende.v.find(o => o.t !== t).t); enquadra(); });
  pintaAba(t);
  alvoNota('T', t.id, `Transformador de ${titulo(t)}, código ${t.id}`, [t.lat, t.lng], ende?.r);
  tituloFicha = ende ? (ende.v[0].t === t ? 'Transformador provável' : 'Segunda opção') : 'Transformador';
  $('perto').innerHTML = ''; $('achados').innerHTML = ''; mostra('ficha', tituloFicha); $('main').classList.add('sel'); legenda(); salva();
};
// toque em uma linha: mostra tudo o que passa ali, porque média e baixa dividem os mesmos postes
const linhas = (m, b) => {
  if (feed >= 0) { feed = -1; aplica(); }
  sel = null; ende = null; ref = null; pino.clearLayers(); marca.clearLayers(); trecho = [m, b]; $('main').classList.remove('sel');
  if (b) realce([b.l.g], 9); if (m) realce([m.l.g], 4);
  $('ficha').innerHTML = `${m ? fio(m.l, true, 'Média tensão') + `<p>Alimentador <strong>${esc(base.F[m.l.k][0])}</strong>, subestação ${esc(nSE(base.F[m.l.k][1]))}</p>` : ''}${b ? fio(b.l, false, 'Baixa tensão') + `<p>Vem do transformador de <strong>${esc(titulo(T[b.l.k]))}</strong></p>` : ''}<div class="row">${b ? '<button class="btn" id="vt">Ver o transformador</button>' : ''}${m ? '<button class="btn" id="vf">Ver o alimentador inteiro</button>' : ''}</div><p class="mut">Fases, bitola e corrente são do cadastro da ${DI()}. Confira em campo antes de dimensionar.</p>`;
  if ($('vt')) $('vt').onclick = () => abre(T[b.l.k], true);
  if ($('vf')) $('vf').onclick = () => alim(m.l.k);
  { // a linha não tem código na base: vale a anotação já feita a menos de 3 m deste trecho, senão o ponto tocado
    const o = b || m, ll = volta(o.x, o.y), perto = Object.entries(notas).find(([k, v]) => v.c === cid && k.split('|')[1] === 'L' && [m, b].some(q => { if (!q) return false; const p = map.project(v.ll, 0); return maisPerto(q.l, p.x / 256, p.y / 256).d < 3 / 37500000; }));
    alvoNota('L', ll.map(x => x.toFixed(5)).join(','), m && b ? 'Rede de média e baixa tensão' : m ? 'Rede de média tensão' : 'Rede de baixa tensão', ll);
    if (perto) notaDe = {k: perto[0], c: cid, n: perto[1].n, e: '', ll: perto[1].ll};
  }
  mostra('ficha', tituloFicha = m && b ? 'Redes neste ponto' : 'Rede neste ponto'); legenda();
};
const chave = q => {
  sel = null; ende = null; ref = null; pino.clearLayers(); marca.clearLayers(); trecho = [q]; const F = base.F[q.f], fixo = ['10', '12', '14'].includes(q.tipo);
  anel(q, 14);
  $('ficha').innerHTML = `<h2>${esc(EQUIP[q.tipo])}</h2><dl>${fixo ? '' : `<dt>Posição normal</dt><dd>${q.est === 'A' ? 'Aberta' : 'Fechada'}</dd>`}<dt>Tensão</dt><dd>${F?.[2] ? nf(F[2], 1) + ' kV' : 'Não informada'}</dd><dt>Alimentador</dt><dd>${esc(F ? F[0] : 'Não informado')}</dd></dl>${fixo ? '' : '<p class="mut">É a posição de operação normal no cadastro, não a de agora.</p>'}`;
  alvoNota('C', q.lat.toFixed(5) + ',' + q.lng.toFixed(5), EQUIP[q.tipo], [q.lat, q.lng]);
  mostra('ficha', tituloFicha = 'Equipamento da rede'); legenda();
};
const alim = i => {
  sel = null; ende = null; ref = null; trecho = null; pino.clearLayers(); feed = i; marca.clearLayers();
  const b = L.latLngBounds([]), F = base.F[i], v = T.filter(t => t.f === i), s = k => v.reduce((a, t) => a + t[k], 0);
  const meu = MT.filter(l => l.k === i); realce(meu.map(l => l.g), 3); for (const l of meu) b.extend(l.g);
  if (b.isValid()) map.fitBounds(b, {padding: [20, 20]});
  $('ficha').innerHTML = `<h2>${elk() ? 'Alimentador ' : ''}${esc(F[0])}</h2><p>Subestação ${esc(nSE(F[1]))}</p><dl><dt>Tensão</dt><dd>${F[2] ? nf(F[2], 1) + ' kV' : 'Não informada'}</dd><dt>Transformadores</dt><dd>${nf(v.length)}</dd><dt>Potência somada</dt><dd>${nf(s('kva'))} kVA</dd><dt>Clientes ativos</dt><dd>${nf(s('uc'))} em baixa tensão</dd><dt>Solar</dt><dd>${nf(s('gk'))} kW em ${nf(s('gn'))} sistemas de baixa tensão</dd></dl><h3>Fases da média tensão</h3>${tabFase(meu)}<h3>Cabos da média tensão</h3>${tabCabo(meu)}<p class="mut">Só a parte dentro de ${esc(cidade(cid).nome)}. O mapa mostra apenas os transformadores deste alimentador.</p>`;
  alvoNota('A', F[0] + '|' + F[1], 'Alimentador ' + F[0], null);
  $('achados').innerHTML = ''; mostra('ficha', tituloFicha = 'Alimentador'); aplica(); legenda();
};
const ponto = (lat, lng, z) => {
  sel = null; ende = null; feed = -1; marca.clearLayers(); $('ficha').innerHTML = ''; ref = L.latLng(lat, lng); pino.clearLayers();
  L.circleMarker(ref, {radius: 8, color: C.map, weight: 3, fillColor: C.ink, fillOpacity: 1, interactive: false}).addTo(pino);
  trecho = null; if (z) map.setView(ref, z);
  alvoNota('P', lat.toFixed(5) + ',' + lng.toFixed(5), 'Ponto no mapa', [lat, lng], '', cidadeEm(lat, lng)?.id ?? cid);
  $('ficha').innerHTML = ''; mostra('ficha', tituloFicha = 'Transformadores próximos'); aplica(); legenda();
};

let vez = 0;
// cidade: digitar filtra. Aceita sem acento, número (3 Lagoas), pedaço do nome, iniciais (CG) e um erro pequeno de digitação
const achaCidade = q => {
  q = norm(q).replace(/[\s,/-]+MS$/, ''); if (!q) return cidades;
  const w = q.split(/\s+/), por = f => cidades.filter(f), ini = c => c.k.split(' ').filter(x => !LIGA.has(x)).map(x => x[0]).join('');
  const v = por(c => { const p = palavras(c.k); return w.every(x => p.some(z => z.startsWith(x))); });
  if (v.length) return v.sort((a, b) => (b.k.startsWith(q) || b.d.startsWith(q)) - (a.k.startsWith(q) || a.d.startsWith(q)));
  const i = por(c => ini(c) === q); if (i.length) return i;
  return por(c => { const p = palavras(c.k); return w.every(x => p.some(z => parece(x, z))); });
};
{
  const e = $('cid'), l = $('lc'); let v = [], at = 0;
  const fechaC = () => { l.hidden = true; e.setAttribute('aria-expanded', false); e.removeAttribute('aria-activedescendant'); };
  const marcaC = () => { [...l.querySelectorAll('.item')].forEach((b, i) => { b.classList.toggle('on', i === at); b.setAttribute('aria-selected', i === at); if (i === at) { b.scrollIntoView({block: 'nearest'}); e.setAttribute('aria-activedescendant', b.id); } }); };
  const vai = c => { fechaC(); e.value = c.nome; e.blur(); if (c.id !== cid) vaiPara(c.id); };
  const mostraC = q => {
    v = achaCidade(q); at = q ? 0 : Math.max(0, v.findIndex(c => c.id === cid));
    l.innerHTML = v.length ? v.map((c, i) => `<div class="item" role="option" id="lc${i}"><span>${esc(c.nome)}</span><small>${nf(c.uc)} clientes</small></div>`).join('') : '<p class="mut">Nenhuma cidade de MS com esse nome.</p>';
    l.querySelectorAll('.item').forEach((b, i) => b.onclick = () => vai(v[i])); l.hidden = false; e.setAttribute('aria-expanded', true); marcaC();
  };
  l.onmousedown = x => x.preventDefault(); // o toque na lista não tira o foco do campo
  e.onfocus = () => { e.select(); mostraC(''); };
  e.onclick = () => { if (l.hidden) mostraC(''); };
  e.oninput = () => mostraC(e.value);
  e.onblur = () => { fechaC(); e.value = cidade(cid)?.nome || ''; };
  e.onkeydown = x => {
    if (x.key === 'Escape') { x.preventDefault(); e.blur(); }
    else if (x.key === 'Enter') { if (!l.hidden && v[at]) vai(v[at]); }
    else if (x.key === 'ArrowDown' || x.key === 'ArrowUp') { x.preventDefault(); if (l.hidden) return mostraC(''); at = Math.max(0, Math.min(v.length - 1, at + (x.key === 'ArrowDown' ? 1 : -1))); marcaC(); }
  };
}

$('busca').oninput = async () => {
  const eu = ++vez;
  const s = norm(V('busca')), r = [], cc = lerCoord(V('busca')), dg = s.replace(/\D/g, '');
  if (cc) { if (!cc.fora) r.push({t: 'Ir para a coordenada', s: cc.t, f: () => provavel(...cc.p, 'Coordenada ' + cc.t)}); }
  else if (s.length > 1) {
    const sm = s.replace(/[\s,-]+MS$/, '');
    for (const c of cidades) if (c.id !== cid && s.length > 2) {
      if (c.k.startsWith(sm) || c.d.startsWith(sm)) r.push({t: c.nome, s: 'abrir a cidade', f: () => vaiPara(c.id)});
      else if (new RegExp('[\\s,-]' + c.k + '$').test(sm)) { const b = V('busca').trim().replace(/[\s,-]+MS$/i, ''), resto = b.slice(0, b.length - c.nome.length).replace(/[\s,-]+$/, ''); if (/\d/.test(resto)) r.push({t: `Buscar em ${c.nome}`, s: resto, f: () => vaiPara(c.id, {b: resto})}); }
    }
    for (const [i, f] of base.F.entries()) if (f[0].startsWith(s.replace(/^ALIM(ENTADOR)?\s+/, ''))) r.push({t: 'Alimentador ' + f[0], s: f[1] ? nSE(f[1]) : '', f: () => alim(i)});
    for (const e of (AS.length ? AS : base.S).filter(e => norm(e.t).includes(s)).sort((p, q) => norm(q.t).startsWith(s) - norm(p.t).startsWith(s)).slice(0, 5)) r.push({t: 'Subestação ' + e.t, s: e.kv ? e.kv + ' kV' : '', f: () => { $('achados').innerHTML = ''; map.setView([e.lat, e.lng], 16); if (e.f) subest(e); else ponto(e.lat, e.lng, 16); }});
    if (s.length > 2) { const v = new Map(); for (const l of AT) if (norm(l.t).includes(s) && !v.has(l.r)) v.set(l.r, l); for (const l of [...v.values()].slice(0, 4)) r.push({t: 'Linha ' + l.t, s: l.kv ? l.kv + ' kV' : '', f: () => { $('achados').innerHTML = ''; alta(l); map.fitBounds(L.latLngBounds(AT.filter(o => o.r === l.r).flatMap(o => o.g)), {padding: [30, 30]}); }}); }
    for (const b of base.B) if (b.k.includes(s)) r.push({t: b.t, s: nf(b.n) + ' clientes', f: () => { ponto(b.lat, b.lng, 15.5); $('achados').innerHTML = ''; }});
    if (/^[\d-]+$/.test(s) && dg.length >= 5) {
      const v = T.filter(t => t.cep.replace('-', '').startsWith(dg));
      if (v.length) r.push({t: 'CEP ' + V('busca').trim(), s: nf(v.length) + (v.length > 1 ? ' transformadores' : ' transformador'), f: () => { if (v.length === 1) return abre(v[0], true); const m = L.latLngBounds(v.map(t => [t.lat, t.lng])).getCenter(); ponto(m.lat, m.lng); map.fitBounds(L.latLngBounds(v.map(t => [t.lat, t.lng])), {maxZoom: 17, padding: [30, 30]}); $('achados').innerHTML = ''; }});
      for (const t of T) if (t.id.startsWith(dg)) { r.push({t: titulo(t), s: 'cód. ' + t.id, f: () => abre(t, true)}); if (r.length > 12) break; }
    }
  }
  const vazio = cc ? '<p class="mut">Esta coordenada fica fora de Mato Grosso do Sul. Confira os números.</p>' : '<p class="mut">Nada encontrado. Tente só parte do nome da rua e o número, o bairro, o CEP ou uma coordenada (-20.46, -54.62).</p>';
  if (cc || s.length < 3 || /^[\d-]+$/.test(s)) return lista($('achados'), s.length > 1 && !r.length ? vazio : '', r.slice(0, 10));
  if (!ruasOk) lista($('achados'), '<p class="mut">Carregando endereços…</p>', r.slice(0, 5));
  try {
    const R = await carregaRuas(); ruasOk = true;
    if (eu !== vez) return;
    const e = enderecos(s, R), dig = /\d/.test(s), z = dig ? [...e, ...r] : [...r.slice(0, 4), ...e];
    lista($('achados'), z.length ? '' : vazio, z.slice(0, 10));
    // só um endereço exato: abre sozinho quando a pessoa para de digitar
    const c = e.filter(o => o.certo);
    if (c.length === 1) setTimeout(() => { if (eu === vez && document.activeElement === $('busca') && $('achados').innerHTML) { $('busca').blur(); c[0].f(); } }, 1200);
  } catch { if (eu === vez) lista($('achados'), '<p class="mut">Não consegui carregar os endereços. Digite de novo para tentar outra vez.</p>', r.slice(0, 10)); }
};
$('busca').onkeydown = e => { if (e.key === 'Enter') $('achados').querySelector('.item')?.click(); };

map.on('click', e => {
  const z = map.getZoom(), W = 256 * 2 ** z, p = map.project(e.latlng), x = p.x / W, y = p.y / W;
  let m = null, d = 22;
  if (on('cTR')) for (const t of vis) { const k = Math.hypot(t.x - x, t.y - y) * W; if (k < d) { d = k; m = t; } }
  $('achados').innerHTML = ''; $('busca').blur();
  {
    const mais = (v, r) => { let o = null; for (const q of v) { const k = Math.hypot(q.x - x, q.y - y) * W; if (k < r) { r = k; o = q; } } return o; };
    const s = on('cSE') ? mais(AS.filter(okSE), m ? Math.min(d, 12) : 14) : null; if (s) return subest(s);
    const q = torresOn() && z >= Math.min(15, zTO() + 2) ? mais(TO, m ? Math.min(d, 10) : 12) : null; if (q) return torre(q);
  }
  if (m) { if (feed >= 0) { feed = -1; aplica(); } return abre(m); }
  if (on('cEQ') && z >= zEQ()) { d = 18; for (const q of base.E) { const k = Math.hypot(q.x - x, q.y - y) * W; if (k < d && okEQ(q)) { d = k; m = q; } } if (m) return chave(m); }
  const a = on('cMT') && z >= (on('cTR') ? 13 : 11) ? proxima(MT.filter(okMT), x, y, 22 / W) : null, b = on('cBT') && z >= zBT() ? proxima(BTf.filter(okBT), x, y, 22 / W) || (!$('fBT').value && proxima(BT, x, y, 22 / W)) || null : null;
  const t = on('cAT') ? proxima(AT.filter(okAT), x, y, 16 / W) : null;
  if (t && !b && (!a || t.d <= a.d)) return alta(t.l);
  if (a || b) linhas(a, b);
});
// linha de transmissão ou subtransmissão, subestação e torre: só mostra o que a fonte informa
const limpaAlta = () => { if (feed >= 0) { feed = -1; aplica(); } sel = null; ende = null; ref = null; trecho = null; pino.clearLayers(); marca.clearLayers(); $('main').classList.remove('sel'); $('perto').innerHTML = ''; };
const dl = v => { v = v.filter(o => o && o[1] !== '' && o[1] != null && o[1] !== false); return v.length ? `<dl>${v.map(o => `<dt>${o[0]}</dt><dd>${esc(String(o[1]))}</dd>`).join('')}</dl>` : ''; };
const bloco = (t, v) => { const d = dl(v); return d ? `<h3>${t}</h3>${d}` : ''; };
const maiu = s => s.replace(/^./, x => x.toUpperCase());
const mva = (kv, a) => kv && a ? `${nf(Math.sqrt(3) * kv * a / 1000)} MVA (calculado)` : '';
const dataBr = s => s ? s.split('-').reverse().join('/') : '';
const porFase = n => n ? `${n} ${n > 1 ? 'cabos' : 'cabo'} por fase` : '';
const alta = l => {
  limpaAlta(); const i = l.i || {}, k = AK[l.cb], o = i.o, g = i.g, t = i.t, f = i.f;
  realce(AT.filter(q => q.r === l.r && q !== l).map(q => q.g), 3); realce([l.g], 6);
  $('ficha').innerHTML = `<h2>${l.kv ? l.kv + ' kV' : 'Alta tensão'}</h2><p><strong>${esc(l.t)}</strong></p>` + dl([['Dono', l.dono || 'não informado'], ['Tensão', l.kv ? nf(l.kv) + ' kV' + (i.v ? ' (pelo OpenStreetMap)' : '') : 'não informada na base (69 ou 138 kV)'], ['Comprimento', i.km || o?.km ? nf(i.km || o.km, 1) + ' km' + (i.w === 'OSM' ? ' (medido no traçado)' : '') : ''], ['Circuitos', i.q ? `${i.q}${i.q > 1 ? ' na mesma linha' : ''}` : ''], ['Nome no ato da ANEEL', i.u?.[0]], ['Ato da ANEEL', i.u?.[1]], ['Em operação desde', dataBr(o?.d)]])
    + (k ? bloco('Cabo neste trecho', [['Bitola', k[0] || 'não informada'], ['Material', maiu(k[1])], ['Condutores', porFase(k[3])], ['Disposição', maiu(k[2])], ['Corrente nominal', k[4] ? nf(k[4]) + ' A' : ''], ['Corrente máxima', k[5] ? nf(k[5]) + ' A' : ''], ['Potência na corrente nominal', mva(l.kv, k[4])], ['Resistência', k[6] ? nf(k[6], 3) + ' Ω/km' : ''], ['Reatância', k[7] ? nf(k[7], 3) + ' Ω/km' : '']]) : '')
    + (g ? bloco('Cabos da linha', [['Condutores', porFase(g.n)], ['Para-raios', g.p ? `${g.p} ${g.p > 1 ? 'cabos' : 'cabo'}` : ''], ['Corrente em longa duração', g.l ? nf(g.l) + ' A' : ''], ['Corrente em curta duração', g.c ? nf(g.c) + ' A' : ''], ['Potência em longa duração', mva(l.kv, g.l)]]) : '')
    + (i.c?.length > 1 ? bloco('Todos os cabos da linha', [...i.c.reduce((m, [c, d]) => { const n = [AK[c][0], AK[c][1]].filter(Boolean).join(', ') || 'Não informado'; return m.set(n, (m.get(n) || 0) + d); }, new Map())].map(([n, d]) => [esc(n), d < 1 ? nf(d * 1000) + ' m' : nf(d, 1) + ' km'])) : '')
    + (o ? bloco('Capacidade', [['Longa duração', o.l ? nf(o.l) + ' A' : ''], ['Curta duração', o.c ? nf(o.c) + ' A' : ''], ['Potência em longa duração', mva(l.kv, o.l)], ...(o.z ? [['Verão, dia', nf(o.z[0]) + ' A'], ['Verão, noite', nf(o.z[1]) + ' A'], ['Inverno, dia', nf(o.z[2]) + ' A'], ['Inverno, noite', nf(o.z[3]) + ' A']] : [])]) + bloco('Parâmetros elétricos (sequência positiva)', [['Resistência', o.r ? nf(o.r, 3) + ' %' : ''], ['Reatância', o.x ? nf(o.x, 3) + ' %' : ''], ['Susceptância', o.b ? nf(o.b, 2) + ' Mvar' : '']]) : '')
    + (t?.n || g?.t ? bloco('Torres e postes', [['Quantidade', nf(t?.n || g.t)], ...(t ? t.m.map(([m, n]) => [esc(maiu(m)), nf(n)]) : []), ['Altura', t?.h ? `${nf(t.h[0], 1)} a ${nf(t.h[2], 1)} m, média ${nf(t.h[1], 1)} m` : '']]) : '')
    + (f ? bloco('Faixa de servidão', [['Largura', f.l ? nf(f.l, 1) + ' m' : ''], ...(f.m ? [['Campo elétrico', `${nf(f.e, 2)} kV/m (limite ${nf(f.le, 2)})`], ['Campo magnético', `${nf(f.b, 2)} µT (limite ${nf(f.lb)})`], ['Como foi obtido', {M: 'Medido', C: 'Calculado'}[f.m] ? {M: 'Medido', C: 'Calculado'}[f.m] + (f.a ? ' em ' + f.a : '') : 'Medido e calculado']] : [])]) : '')
    + `<p class="mut">${i.w === 'OSM' ? `Fonte: OpenStreetMap${g?.t ? ' e ANEEL/SIGET' : ''}${i.u ? ' e ANEEL (ato)' : ''}. A bitola do cabo desta linha não é publicada.` : k ? `Fonte: ANEEL/BDGD 12/2025${f ? ' e GCEM' : ''}. Bitola, corrente e torres são do cadastro da ${i.w === 'ELK' ? 'Neoenergia Elektro' : 'Energisa'}.` : `Fonte: EPE${o ? ', ONS' : ''}${g || o?.s ? ', ANEEL/SIGET' : ''}${f ? ', ANEEL/GCEM' : ''}. A bitola desta linha não é publicada.`} O que não aparece aqui a fonte não informa.</p>`;
  alvoNota('X', l.t + '|' + l.kv, 'Linha ' + l.t, null);
  mostra('ficha', tituloFicha = 'Transmissão'); legenda(); salva();
};
const subest = s => {
  limpaAlta(); anel(s, 16);
  const i = s.i, x = s.x, y = s.y, m = 500 / (40075017 * Math.cos(s.lat * Math.PI / 180)), v = new Map(), soma = (i.t || []).reduce((a, t) => a + t[0], 0);
  for (const l of AT) if (!v.has(l.r) && (Math.hypot(l.p[0] - x, l.p[1] - y) < m || Math.hypot(l.p.at(-2) - x, l.p.at(-1) - y) < m)) v.set(l.r, l);
  $('ficha').innerHTML = `<h2>${esc(s.t)}</h2>` + dl([['Tensão', s.kv ? s.kv + ' kV' : 'não informada'], ['Dono', s.dono || 'não informado'], ['Potência instalada', soma ? nf(soma, 1) + ' MVA' : ''], ['Disjuntores', i.c?.[29]], ['Disjuntores de interligação', i.c?.[30]], ['Seccionadoras tripolares', i.c?.[33]], ['Chaves tripolares com carga', i.c?.[20]], ['Chaves faca', i.c?.[19]]])
    + (i.t || []).map((t, n) => bloco(`Transformador ${n + 1}`, [['Potência', nf(t[0], 1) + ' MVA'], ['Com ventilação forçada', t[1] ? [t[1], t[2]].filter(Boolean).map(p => nf(p, 1)).join(' / ') + ' MVA' : ''], ['Tensões', t[3] ? `${t[3]} / ${t[4]} kV` : `secundário ${t[4]} kV`], ['Ligação', maiu(t[5])], [s.f === 'BDGD' || i.w ? 'Ano de conexão' : 'Em operação desde', t[6]], ['Energia em 2025', t[7] ? nf(t[7]) + ' MWh' : '']])).join('')
    + (v.size ? `<h3>Linhas que chegam aqui</h3><div id="sl"></div>` : '')
    + (i.a ? `<h3>Alimentadores (${i.a.length})</h3><p>${esc(i.a.join(', '))}</p>` : '')
    + `<p class="mut">Fonte: ${{BDGD: 'ANEEL/BDGD 12/2025', ELK: 'ANEEL/BDGD 12/2025, cadastro da Neoenergia Elektro', EPE: i.w ? 'EPE, ONS e ANEEL/BDGD 12/2025 (Neoenergia Elektro)' : i.t ? 'EPE e ONS' : 'EPE', OSM: i.w ? 'OpenStreetMap e ANEEL/BDGD 12/2025 (Neoenergia Elektro)' : 'OpenStreetMap. Não está no cadastro de subestações que a Energisa mandou para a ANEEL, por isso há menos dados'}[s.f]}.</p>`;
  if (v.size) lista($('sl'), '', [...v.values()].map(l => ({t: l.t, s: l.kv ? l.kv + ' kV' : '', f: () => alta(l)})));
  alvoNota('S', s.lat.toFixed(5) + ',' + s.lng.toFixed(5), 'Subestação ' + s.t, [s.lat, s.lng]);
  mostra('ficha', tituloFicha = 'Subestação'); legenda(); salva();
};
const torre = q => {
  limpaAlta(); anel(q, 12);
  const t = TT[q.k], v = new Map(), m = 15 / 37500000; for (const l of AT) { if (v.has(l.r) || l.c < q.x - m || l.a > q.x + m || l.d < q.y - m || l.b > q.y + m) continue; if (maisPerto(l, q.x, q.y).d < m) v.set(l.r, l); }
  $('ficha').innerHTML = `<h2>${t[2] ? nf(t[2], 1) + ' m de altura' : 'Torre ou poste'}</h2>` + dl([['Material', maiu(t[0]) || 'não informado'], ['Estrutura', maiu(t[1]) || 'não informada'], ['Esforço', t[3] ? nf(t[3]) + ' daN' : 'não informado'], ['Coordenadas', `${q.lat.toFixed(5)}, ${q.lng.toFixed(5)}`]]) + (v.size ? '<h3>Linhas nesta torre</h3><div id="sl"></div>' : '') + '<p class="mut">Fonte: ANEEL/BDGD 12/2025.</p>';
  if (v.size) lista($('sl'), '', [...v.values()].map(l => ({t: l.t, s: l.kv ? l.kv + ' kV' : '', f: () => alta(l)})));
  alvoNota('O', q.lat.toFixed(5) + ',' + q.lng.toFixed(5), 'Torre ou poste de alta tensão', [q.lat, q.lng]);
  mostra('ficha', tituloFicha = 'Torre de alta tensão'); legenda();
};
map.on('contextmenu', e => provavel(e.latlng.lat, e.latlng.lng, 'Ponto marcado no mapa'));
map.on('moveend', () => { if (T.length) { legenda(); salva(); } });

$('camadas').onclick = $('abreop').onclick = () => { if (vista === 'opcoes') return fecha(); mostra('opcoes', 'Camadas e filtros'); if ($('main').dataset.s === 'min') tamanho('meio'); };
$('fx').onclick = () => { if (!fecha()) tamanho('min'); };
$('tam').onclick = () => tamanho({min: 'meio', meio: 'cheio', cheio: 'meio'}[$('main').dataset.s]);
let y0 = null; // arrastar a barra também muda o tamanho
$('barra').addEventListener('pointerdown', e => { y0 = e.target.closest('button') ? null : e.clientY; });
addEventListener('pointerup', e => { if (y0 === null) return; const d = e.clientY - y0, o = ['min', 'meio', 'cheio'], i = o.indexOf($('main').dataset.s); y0 = null; if (Math.abs(d) > 25) tamanho(o[Math.max(0, Math.min(2, i + (d < 0 ? 1 : -1)))]); });
$('ex').onclick = () => { $('busca').value = 'Rua Flor de Maio, 776'; provavel(-20.518638, -54.64545, 'Rua Flor de Maio, 776, Aero Rancho'); };
$('cor').onchange = () => { modo = V('cor'); legenda(); rede.redraw(); salva(); };
$('pots').innerHTML = FAIXAS.map(f => `<button class="btn">${f[0]}</button>`).join('');
document.querySelectorAll('#pots button').forEach((b, i) => b.onclick = () => { pot.has(i) ? pot.delete(i) : pot.add(i); aplica(); });
for (const i of ['fase', 'area', 'solar', 'dono']) $(i).onchange = aplica;
// guardado só enquanto a aba está aberta: vale ao trocar de cidade e não esconde nada na próxima visita
const guardaF = () => { try { sessionStorage.setItem('rede-filtros', JSON.stringify([CAM.map(on), SUB.map(V)])); } catch {} };
const marcaF = () => { const f = CAM.some(i => !on(i)) || SUB.some(i => V(i)); $('camadas').textContent = f ? 'Filtros ligados' : 'Filtros'; $('camadas').classList.toggle('on', f); document.querySelectorAll('[data-so]').forEach(b => { const s = on(b.dataset.so) && CAM.every(i => i === b.dataset.so || !on(i)); b.classList.toggle('on', s); b.setAttribute('aria-pressed', s); }); };
const mudaF = () => { marcaF(); guardaF(); rede.redraw(); legenda(); };
for (const i of [...CAM, ...SUB]) $(i).onchange = mudaF;
try { $('cFA').checked = localStorage.getItem('rede-fases') !== '0'; } catch {}
$('cFA').onchange = () => { try { localStorage.setItem('rede-fases', on('cFA') ? '1' : '0'); } catch {} rede.redraw(); };
try { $('cNO').checked = localStorage.getItem('rede-notas-ver') !== '0'; } catch {}
$('cNO').onchange = () => { try { localStorage.setItem('rede-notas-ver', on('cNO') ? '1' : '0'); } catch {} poeNotas(); };
$('ncop').onclick = async () => {
  const tx = Object.values(notas).map(n => [cidade(n.c)?.nome, n.n, n.e, n.ll?.join(', '), dataBr(n.d)].filter(Boolean).join(' | ') + '\n' + n.t).join('\n\n'); let ok = true;
  try { await navigator.clipboard.writeText(tx); } catch { const i = document.createElement('textarea'); i.value = tx; document.body.append(i); i.select(); ok = document.execCommand('copy'); i.remove(); }
  $('ncop').textContent = ok ? 'Copiado' : 'Não consegui copiar'; setTimeout(() => $('ncop').textContent = 'Copiar todas', 3000);
};
$('bleg').onclick = () => { const a = $('main').classList.toggle('leg'); $('bleg').textContent = a ? 'Fechar legenda' : 'Legenda'; $('bleg').setAttribute('aria-expanded', a); };
// escolher um tipo no filtro liga a camada dele
for (const [i, c] of [['dSE', 'cSE'], ['kAT', 'cAT'], ['kMT', 'cMT'], ['fMT', 'cMT'], ['fBT', 'cBT'], ['tEQ', 'cEQ']]) $(i).addEventListener('change', () => { if (V(i) && !on(c)) { $(c).checked = true; mudaF(); } });
document.querySelectorAll('[data-so]').forEach(b => b.onclick = () => { for (const i of CAM) $(i).checked = i === b.dataset.so; mudaF(); });
$('tudo').onclick = () => { for (const i of CAM) $(i).checked = true; mudaF(); };
$('limpar').onclick = () => { for (const i of CAM) $(i).checked = true; for (const i of SUB) $(i).value = ''; mudaF(); pot.clear(); for (const i of ['fase', 'area', 'solar', 'dono']) $(i).value = ''; aplica(); };
// ---- Meus projetos: só na versão de computador e no site, em tela larga ----
const RES = ['Ainda não enviado', 'Aguardando Energisa', 'Aprovado sem obra', 'Aprovado com obra'];
let projs = []; try { const v = JSON.parse(localStorage.getItem('rede-cg-projetos')); if (Array.isArray(v)) projs = v; } catch {}
const daqui = p => (p.cid || CG) === cid;
const trafoDe = p => p.tid && daqui(p) ? T.find(t => t.id === p.tid) : null;
const gravaProj = () => { for (const p of projs) if (daqui(p) && T.length) { p.cid = cid; p.col = colunas(p); } try { localStorage.setItem('rede-cg-projetos', JSON.stringify(projs)); return true; } catch { $('pmsg').textContent = 'Não consegui salvar neste navegador. Baixe uma cópia antes de fechar.'; return false; } };
const guardaProj = p => { const n = {cid, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), nome: '', end: '', ll: null, kw: 0, tid: '', res: RES[0], obs: '', aviso: '', data: new Date().toISOString().slice(0, 10), ...p}; projs.unshift(n); gravaProj(); return n; };
const cabosDe = p => { const t = trafoDe(p); if (!t) return {}; const v = BTf.filter(l => l.k === t.i), b = p.ll && proxima(v, mx(p.ll[1] * 1e5), my(p.ll[0] * 1e5), 1), m = proxima(MT, t.x, t.y, 15 / 37544000); return {b: b?.l, m: m?.l}; };
const doDono = p => ({Cliente: p.nome, Cidade: cidade(p.cid || CG)?.nome || '', 'Endereço': p.end, 'Projeto kW': p.kw || '', Resultado: p.res, 'Observações': p.obs, 'Conferir': p.aviso});
const colunas = p => { if (!daqui(p)) return Object.fromEntries(COLS.map(k => [k, {...p.col, ...doDono(p)}[k] ?? ''])); const t = trafoDe(p), F = t && base.F[t.f], c = cabosDe(p); return {
  Cliente: p.nome, Cidade: cidade(cid).nome, 'Endereço': p.end, 'Projeto kW': p.kw || '', 'Transformador kVA': t ? t.kva : '', 'Ligação': t ? TIPO[t.tipo] || '' : '', 'Código do transformador': p.tid, Alimentador: F ? F[0] : '', 'Pico provável %': t && !semBase(t) ? Math.round(t.cg * 100) : '', 'Pico máximo %': t && !semBase(t) ? Math.round(t.cm * 100) : '', 'Solar já instalada kW': t ? t.gk : '',
  'Tensão secundária': t && t.sec ? voltBT(t) : '', 'Cabo de baixa': c.b ? base.C[c.b.cb].n : '', 'Cabo de média': c.m ? base.C[c.m.cb].n : '', Resultado: p.res, 'Observações': p.obs, 'Conferir': p.aviso, Data: p.data, Latitude: p.ll ? p.ll[0].toFixed(5) : '', Longitude: p.ll ? p.ll[1].toFixed(5) : ''}; };
const COLS = ['Cliente', 'Cidade', 'Endereço', 'Projeto kW', 'Transformador kVA', 'Ligação', 'Código do transformador', 'Alimentador', 'Pico provável %', 'Pico máximo %', 'Solar já instalada kW', 'Tensão secundária', 'Cabo de baixa', 'Cabo de média', 'Resultado', 'Observações', 'Conferir', 'Data', 'Latitude', 'Longitude'];
const baixaArq = (n, txt, tipo) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], {type: tipo})); a.download = n; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const hojeArq = () => new Date().toISOString().slice(0, 10);
const paraCsv = v => { const c = x => { x = typeof x === 'number' ? String(x).replace('.', ',') : String(x ?? ''); if (/^[=+@\t\r]|^-(?![\d.,]+$)/.test(x)) x = "'" + x; return /[";\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }; const L = v.map(colunas), h = Object.keys(L[0]); return '\ufeff' + [h, ...L.map(o => h.map(k => /itude$/.test(k) ? o[k].replace('.', ',') : o[k]))].map(l => l.map(c).join(';')).join('\r\n'); };
const resumo = p => { const t = trafoDe(p), F = base.F[t.f], c = cabosDe(p), fx = (n, l) => { const k = base.C[l.cb]; return `${n}: ${k.n}${k.iso ? ', ' + k.iso : ''}${k.geo ? ', rede ' + k.geo : ''}${k.a > 0 ? ', ' + nf(k.a) + ' A nominais' : ''}`; };
  return [p.nome && 'Cliente: ' + p.nome, p.end && 'Endereço: ' + p.end, 'Cidade: ' + cidade(cid).nome + '/MS', p.ll && `Coordenadas do ponto: ${p.ll[0].toFixed(5)}, ${p.ll[1].toFixed(5)}`, p.kw && `Potência do projeto: ${nf(p.kw, 2)} kW`, '',
  'REDE DA DISTRIBUIDORA (transformador provável)', `Transformador: ${titulo(t)}, código ${t.id} na base da ANEEL`, `Coordenadas do transformador: ${t.lat.toFixed(5)}, ${t.lng.toFixed(5)}`, t.kv && `Tensão primária: ${nf(t.kv, 2)} kV`, t.sec && `Tensão secundária: ${voltBT(t)}`, F && `Alimentador: ${F[0]}, subestação ${nSE(F[1])}`, c.m && fx('Cabo de média tensão', c.m), c.b && fx('Cabo de baixa tensão', c.b),
  `Clientes ativos em baixa tensão: ${nf(t.uc)}`, `Geração solar já ligada no transformador: ${nf(t.gk, 1)} kW em ${nf(t.gn)} ${t.gn === 1 ? 'sistema' : 'sistemas'}`, !semBase(t) && `Pico de consumo estimado: ${nf(t.cg * 100)}% (provável) a ${nf(t.cm * 100)}% (máximo) da potência, perto das ${t.h}h. Limite pela NDU 006${elk() ? ' (norma da Energisa, só referência)' : ''}: ${nf(LC * 100)}%`, '',
  `Fonte: ANEEL, BDGD da ${elk() ? 'Neoenergia Elektro' : 'Energisa MS'}, posição de 31/12/2025. O transformador é o provável, pela rede mais próxima do endereço. O pico é estimativa.${elk() ? ' As bitolas do cadastro da Neoenergia Elektro parecem erradas em parte da rede.' : ''} Confira em campo antes de usar em projeto.`].filter((x, i, a) => x || (x === '' && a[i - 1] !== '')).join('\n'); };
const mostraResumo = p => { $('rtxt').value = resumo(p); $('rcop').textContent = 'Copiar'; $('dres').showModal(); };
const pintaProj = () => {
  $('pvazio').hidden = projs.length > 0; $('ptab').hidden = !projs.length; for (const i of ['pcsv', 'pbak']) $(i).disabled = !projs.length;
  $('pn').textContent = projs.length ? `Meus projetos (${nf(projs.length)})` : 'Meus projetos';
  $('pcorpo').innerHTML = projs.map(p => { const t = trafoDe(p), c = cabosDe(p), k = !daqui(p) && p.col; return `<tr data-id="${esc(p.id)}"><td><input data-k="nome" aria-label="Cliente" value="${esc(p.nome)}" placeholder="Cliente"></td><td>${p.ll ? `<button class="lk" data-a="ver">${esc(p.end || 'Ponto no mapa')}</button>` : esc(p.end)}${p.aviso ? `<small class="av">${esc(p.aviso)}</small>` : ''}</td><td><input data-k="kw" aria-label="kW do projeto" type="number" min="0" step="0.5" value="${p.kw || ''}"></td><td>${t ? `<strong>${esc(titulo(t))}</strong><small>cód. ${esc(t.id)}</small>` : k ? `<strong>${k['Transformador kVA'] ? nf(k['Transformador kVA'], 1) + ' kVA ' + esc(k['Ligação']) : 'Não encontrado'}</strong><small>${esc(cidade(p.cid || CG)?.nome || '')}</small>` : 'Não encontrado'}</td><td>${t && !semBase(t) ? nf(t.cg * 100) + '%' : k && k['Pico provável %'] !== '' ? nf(k['Pico provável %']) + '%' : ''}</td><td>${t ? nf(t.gk, 1) + ' kW' : k && k['Solar já instalada kW'] !== '' ? nf(k['Solar já instalada kW'], 1) + ' kW' : ''}</td><td>${c.b ? esc(base.C[c.b.cb].n) : k ? esc(k['Cabo de baixa']) : ''}</td><td><select data-k="res" aria-label="Resultado">${RES.map(r => `<option${r === p.res ? ' selected' : ''} value="${r}">${r.replace('Aguardando Energisa', 'Aguardando distribuidora')}</option>`).join('')}</select><input data-k="obs" aria-label="Observações" value="${esc(p.obs)}" placeholder="Qual obra? Custo?"></td><td>${t ? '<button class="btn" data-a="res">Resumo</button>' : ''}<button class="btn" data-a="del">Excluir</button></td></tr>`; }).join('');
};
const abreProj = () => { $('pmsg').textContent = ''; pintaProj(); $('proj').hidden = false; $('proj').scrollTop = 0; };
const lote = async () => {
  const L = $('plinhas').value.split('\n').map(x => x.trim()).filter(Boolean); if (!L.length) { $('pmsg').textContent = 'Cole pelo menos um endereço.'; return; }
  if (L.length > 500) { $('pmsg').textContent = 'Cole até 500 endereços por vez.'; return; }
  $('padd').disabled = true; $('pmsg').textContent = 'Procurando…';
  try {
    const R = await carregaRuas(); ruasOk = true; let ok = 0, conf = 0, nao = 0; const novos = [];
    for (const [i, l] of L.entries()) {
      if (i % 10 === 9) { $('pmsg').textContent = `Procurando… ${i + 1} de ${L.length}`; await new Promise(r => setTimeout(r)); }
      const [end, k = '', ...n] = l.split(/[;\t]/).map(x => x.trim()), num = parseFloat(k.replace(/kw/i, '').replace(',', '.')), co = lerCoord(end), E = co ? co.fora ? [] : [{p: co.p, r: 'Coordenada ' + co.t, certo: true}] : enderecos(norm(end), R).filter(o => o.p), c = E.filter(o => o.certo), e = c[0] || E[0];
      const p = {nome: n.join(' '), kw: num > 0 ? Math.min(num, 5000) : 0, end, aviso: ''};
      if (!e) { p.aviso = co ? 'Coordenada fora de Mato Grosso do Sul. Confira os números.' : 'Endereço não encontrado. Busque no mapa e salve por lá.'; nao++; }
      else {
        const v = candidatos(...e.p); p.end = e.r; p.ll = e.p; p.tid = v[0]?.t.id || '';
        if (!c.length) p.aviso = `Usei o número mais próximo de: ${end}`; else if (c.length > 1) p.aviso = `Há ${c.length} endereços parecidos. Confira o bairro.`; else if (!v.length) p.aviso = 'Sem rede de baixa tensão a menos de 100 m.'; else if (v[1] && v[1].d - v[0].d < 10) p.aviso = `Dúvida: pode ser o de ${nf(v[1].t.kva, 1)} kVA, código ${v[1].t.id}.`;
        p.aviso ? conf++ : ok++;
      }
      novos.push(p);
    }
    for (const p of novos.reverse()) guardaProj(p);
    $('plinhas').value = ''; pintaProj(); $('pmsg').textContent = `${ok} sem dúvida, ${conf} para conferir, ${nao} não encontrados.`;
  } catch (e) { $('pmsg').textContent = 'Não consegui carregar os endereços. Tente de novo.'; } finally { $('padd').disabled = false; }
};
if (solto) {
  $('bproj').hidden = false; $('bproj').onclick = abreProj; $('pfecha').onclick = () => { $('proj').hidden = true; }; $('padd').onclick = lote;
  $('pcsv').onclick = () => baixaArq(`projetos-${hojeArq()}.csv`, paraCsv(projs), 'text/csv;charset=utf-8');
  $('pbak').onclick = () => baixaArq(`copia-projetos-${hojeArq()}.json`, JSON.stringify(projs), 'application/json');
  $('pabre').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const v = JSON.parse(await f.text()); if (!Array.isArray(v)) throw 0; const tem = new Set(projs.map(p => p.id)), tx = x => String(x ?? '').slice(0, 2000); const n = v.filter(p => p && p.id && !tem.has(String(p.id))).map(p => ({id: tx(p.id), nome: tx(p.nome), end: tx(p.end), ll: Array.isArray(p.ll) && p.ll.length === 2 && p.ll.every(Number.isFinite) ? p.ll : null, kw: +p.kw || 0, tid: tx(p.tid), cid: cidade(p.cid) ? p.cid : CG, col: p.col && typeof p.col === 'object' ? Object.fromEntries(COLS.map(k => [k, typeof p.col[k] === 'number' ? p.col[k] : tx(p.col[k])])) : undefined, res: RES.includes(p.res) ? p.res : RES[0], obs: tx(p.obs), aviso: tx(p.aviso), data: tx(p.data)})); projs = [...n, ...projs]; gravaProj(); pintaProj(); $('pmsg').textContent = `${n.length} projetos adicionados da cópia.`; } catch { $('pmsg').textContent = 'Esse arquivo não é uma cópia de projetos.'; } };
  const acha = e => projs.find(p => p.id === e.target.closest('tr')?.dataset.id);
  $('pcorpo').onchange = e => { const p = acha(e), k = e.target.dataset.k; if (!p || !k) return; p[k] = k === 'kw' ? Math.max(0, parseFloat(e.target.value) || 0) : e.target.value; gravaProj(); };
  $('pcorpo').onclick = e => { const p = acha(e), b = e.target.closest('[data-a]'); if (!p || !b) return;
    if (b.dataset.a === 'res') mostraResumo(p);
    else if (!daqui(p) && b.dataset.a === 'ver') vaiPara(p.cid || CG, {ll: p.ll.join(), r: p.end, kw: p.kw || 0});
    else if (b.dataset.a === 'ver') { $('proj').hidden = true; if (p.kw) kw = p.kw; provavel(p.ll[0], p.ll[1], p.end); }
    else if (b.dataset.c) { projs = projs.filter(x => x !== p); gravaProj(); pintaProj(); } else { b.dataset.c = 1; b.textContent = 'Confirmar'; setTimeout(() => { if (b.isConnected) { delete b.dataset.c; b.textContent = 'Excluir'; } }, 4000); } };
  $('rcop').onclick = async () => { let ok = true; try { await navigator.clipboard.writeText($('rtxt').value); } catch { $('rtxt').select(); ok = document.execCommand('copy'); } $('rcop').textContent = ok ? 'Copiado' : 'Selecione e copie'; };
  $('rfec').onclick = () => $('dres').close();
}

if (solto) {
  if (location.protocol !== 'file:') { // o OpenStreetMap recusa página aberta como arquivo local
  rua = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 20, maxNativeZoom: 19, opacity: .45, zIndex: 1, attribution: '© OpenStreetMap'}).addTo(map);
  $('lRua').hidden = false; $('cRua').onchange = e => e.target.checked ? rua.addTo(map) : rua.remove();
  }
  $('gps').hidden = !navigator.geolocation;
  $('gps').onclick = () => { $('gps').textContent = 'Localizando…'; navigator.geolocation.getCurrentPosition(p => { $('gps').textContent = 'GPS'; provavel(p.coords.latitude, p.coords.longitude, 'Minha posição', `Precisão do GPS: ${nf(p.coords.accuracy)} m`); }, e => { $('gps').textContent = e.code === 1 ? 'GPS sem permissão' : 'GPS sem sinal'; setTimeout(() => $('gps').textContent = 'GPS', 4000); }, {enableHighAccuracy: true, timeout: 15000}); };
}
const tema = () => { cores(); if (T.length) { rede.redraw(); if (sel) abre(sel); } };
const mo = new MutationObserver(tema); mo.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', tema);
const ro = new ResizeObserver(() => map.invalidateSize({pan: false})); ro.observe($('mapa'));

(async () => {
  try {
    const G = await baixa('cidades', ''); passo = G.passo; grade = G.grade;
    cidades = G.lista.map(c => ({id: c[0], nome: c[1], k: norm(c[1]), d: norm(c[1]).split(' ').map(x => NUM[x] || x).join(' '), n: c[2], uc: c[3], mb: c[4]}));
    if (!cidade(cid)) cid = CG;
    if (cid !== CG) { guarda = 'rede-' + cid; $('ex').hidden = true; }
    const aqui = cidade(cid).nome; document.title = 'Rede elétrica ' + aqui; $('carga').textContent = 'Carregando a rede de ' + aqui;
    $('cid').value = aqui; $('cid').disabled = false;
    const X = await baixa('transmissao', '');
    AK = X.K; AT = X.L.flatMap(r => r[3].map((f, i) => ({...linha([0, ...f], 1), t: r[0], kv: r[1], dono: r[2], cb: r[4][i] ?? -1, i: r[5], r})));
    baixa('torres', '').then(o => { TT = o.t; let x = 0, y = 0; for (let i = 0; i < o.p.length; i += 3) { x += o.p[i]; y += o.p[i + 1]; TO.push({x: mx(x), y: my(y), lat: y / 1e5, lng: x / 1e5, k: o.p[i + 2]}); } if (T.length) { rede.redraw(); legenda(); } }).catch(() => {});
    AS = X.S.map(r => ({t: r[0], kv: r[1], dono: r[2], x: mx(r[3]), y: my(r[4]), lng: r[3] / 1e5, lat: r[4] / 1e5, f: r[5], i: r[6] || {}}));
    const [b, t, m, l, q] = await Promise.all(['base', 'transformadores', 'rede-mt', 'rede-bt', 'carga'].map(n => baixa(n)));
    const pt = (r, t) => ({t, lat: r[2] / 1e5, lng: r[1] / 1e5, x: mx(r[1]), y: my(r[2])});
    base = {dist: b.dist, NS: {}, F: b.dist ? b.alimentadores.map(f => [f[0].replace(/^ALIM(ENTADOR)?\s+/, '').replace(/\s+/g, ' '), f[1], f[2]]) : b.alimentadores, N: b.bairros, S: b.subestacoes.map(r => pt(r, nome(r[0].startsWith(cidade(cid).k + ' ') ? r[0].slice(cidade(cid).k.length + 1) : r[0]))),
      B: b.bairros.filter(r => r[1] && r[0] !== 'RURAL').map(r => ({...pt(r, nome(r[0])), n: r[3], k: norm(r[0])})).sort((p, q) => q.n - p.n)};
    T = t.map((r, i) => ({i, id: r[0], lng: r[1] / 1e5, lat: r[2] / 1e5, x: mx(r[1]), y: my(r[2]), kva: r[3], tipo: r[4], f: r[5], elo: r[6], sec: r[7], kv: r[8], posto: r[9], pos: r[10], area: r[11], dt: r[12], uc: r[13], gn: r[14], gk: r[15], rs: r[15] / r[3], pk: q[i][0], h: q[i][1], mid: q[i][2], kwh: q[i][3], pm: q[i][4], cg: q[i][0] / r[3], cm: q[i][4] / r[3], b: r[16], cep: r[17]}));
    MT = m.map(r => ({...linha(r, 4), f: r[1], cb: r[2], fa: r[3]})); BT = l.map(r => ({...linha(r, 3), cb: r[1], fa: r[2]}));
    if (elk()) for (const [c, x, y] of b.subestacoes) { const p = AS.map(s => [Math.hypot(s.lng - x / 1e5, s.lat - y / 1e5), s.t]).sort((p, q) => p[0] - q[0])[0]; if (p && p[0] < .003) base.NS[c] = p[1]; }
    BTf = BT.filter(l => l.fa & 7); /* sem os trechos só de neutro */ base.C = b.cabos.map(cabo); base.E = b.equipamentos.map(r => ({tipo: r[0], x: mx(r[1]), y: my(r[2]), lng: r[1] / 1e5, lat: r[2] / 1e5, f: r[3], est: r[4]}));
    await Promise.race([Promise.all(['600 14px Barlow', '700 14px Barlow'].map(f => document.fonts.load(f))).catch(() => 0), new Promise(r => setTimeout(r, 2500))]);
    cores();
    let g = null; try { g = JSON.parse(localStorage.getItem(guarda)); } catch {}
    // a posição salva só vale se ainda for desta cidade
    const aquiOk = g?.c && (cidadeEm(...g.c)?.id ?? cid) === cid && L.latLngBounds(T.map(t => [t.lat, t.lng])).contains(g.c);
    if (g?.c) { if (aquiOk) map.setView(g.c, g.z, {animate: false}); g.p?.forEach(i => pot.add(i)); ['fase', 'area', 'solar', 'dono'].forEach((i, n) => $(i).value = g.v?.[n] ?? ''); modo = MODOS[g.m] ? g.m : ''; if (g.kw > 0) kw = g.kw; }
    if (!aquiOk && cid !== CG) base.B.length ? map.setView([base.B[0].lat, base.B[0].lng], 14, {animate: false}) : map.fitBounds(L.latLngBounds(T.map(t => [t.lat, t.lng])), {animate: false});
    for (const n of [...new Set(base.E.map(q => EQUIP[q.tipo]).filter(Boolean))].sort()) $('tEQ').add(new Option(n, n));
    try { const f = JSON.parse(sessionStorage.getItem('rede-filtros')); if (f) { CAM.forEach((i, n) => $(i).checked = f[0][n]); SUB.forEach((i, n) => { $(i).value = f[1][n]; if ($(i).selectedIndex < 0) $(i).value = ''; }); } } catch {}
    marcaF(); vis = T; rede.addTo(map); legenda();
    const s = g?.id && T.find(x => x.id === g.id);
    aplica(); poeNotas(); if (vista === 'inicio') listaNotas();
    const alvo = (pedido.get('ll') || '').split(',').map(Number); try { if (location.hash) history.replaceState(null, '', location.pathname + location.search); } catch {}
    if (+pedido.get('kw') > 0) kw = Math.min(+pedido.get('kw'), 5000);
    if (alvo.length === 2 && alvo.every(Number.isFinite)) provavel(...alvo, pedido.get('r') || 'Ponto no mapa');
    else if (pedido.get('b')) { $('busca').value = pedido.get('b'); $('busca').focus(); $('busca').oninput(); }
    else if (pedido.get('nt') && notas[pedido.get('nt')]?.c === cid) abreNota(pedido.get('nt'));
    else if (s) abre(s);
    $('load').remove();
  } catch (e) { $('load').innerHTML = '<strong>Não foi possível carregar os dados</strong><span>Confira a conexão e recarregue a página.</span>'; console.error(e); }
})();
}
