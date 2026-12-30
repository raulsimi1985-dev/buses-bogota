// 🌎 La ciudad de verdad para la vista 3D, con datos abiertos del Distrito:
//  · Foto aérea a color (Fuerza Aérea Colombiana y Catastro Distrital, 2017): suelo y techos
//  · Construcciones con su número de pisos (Catastro Distrital)
//  · Censo de árboles con su altura (Jardín Botánico de Bogotá)
//  · Estaciones de TransMilenio: vagones, transiciones y entradas con su forma (TRANSMILENIO S.A.)
//  · Relieve de los cerros (Terrain Tiles, en AWS)
// Se baja por cuadros de unos 300 m, solo alrededor del bus. Los colores y ventanas de las fachadas son aproximados.
window.Ciudad3D = (() => {
const GIS = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/', FOTO = GIS + 'imagenes/Ortho2017/MapServer', CASAS = GIS + 'catastro/construccion/MapServer/0/query', ARBOLES = 'https://geoportal.jbb.gov.co/agc/rest/services/IDECA/CensoArbol/MapServer/0/query', ESTAC = 'https://gis.transmilenio.gov.co/arcgis/rest/services/Troncal/consulta_esquemas_estaciones/MapServer/0/query', RELIEVE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
const Z = 17, N = 2 ** Z, R = 6378137, WORLD = 2 * Math.PI * R, SIDE = WORLD / N, PAD = .12, PISO = 2.9;
const mx = lon => (lon + 180) / 360, my = lat => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2;
const lonOf = x => x * 360 - 180, latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
const get = async (url, kind, ms = 20000) => { const c = new AbortController(), t = setTimeout(() => c.abort(), ms); try { const r = await fetch(url, {signal: c.signal}); if (!r.ok) throw new Error('HTTP ' + r.status); return await r[kind](); } finally { clearTimeout(t); } };
const rnd = s => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const BAJOS = ['#a9634a', '#b87455', '#e2d5be', '#d8c4a0', '#e8e4dc', '#c9c3b8', '#b5694c', '#dcb873', '#9fb0b3', '#cf9a78', '#e6dccb', '#a35b43'].map(rgb), ALTOS = ['#a8644c', '#b46f52', '#9d5b45', '#dccdb4', '#c4bfb5', '#d6d1c7', '#b87a5e'].map(rgb), VERDES = ['#4d7a35', '#5b8a3c', '#3f6b30', '#6b9445', '#557f3a'].map(rgb);

// Mallas: 28 bytes por vértice = posición (3 f) · textura o ventanas (2 f) · color + tipo (4 b) · normal (4 b)
class Mesh {
  constructor(n){ this.cap = n; this.n = 0; this.b = new ArrayBuffer(n * 28); this.f = new Float32Array(this.b); this.u = new Uint8Array(this.b); this.i = new Int8Array(this.b); }
  v(x, y, z, s, t, c, kind, nx, ny, nz, e = 0){
    if (this.n === this.cap){ const o = this.u; this.cap *= 2; this.b = new ArrayBuffer(this.cap * 28); this.f = new Float32Array(this.b); this.u = new Uint8Array(this.b); this.i = new Int8Array(this.b); this.u.set(o); }
    const f = this.n * 7, b = this.n * 28; this.f[f] = x; this.f[f + 1] = y; this.f[f + 2] = z; this.f[f + 3] = s; this.f[f + 4] = t;
    this.u[b + 20] = c[0]; this.u[b + 21] = c[1]; this.u[b + 22] = c[2]; this.u[b + 23] = kind; this.i[b + 24] = nx * 127; this.i[b + 25] = ny * 127; this.i[b + 26] = nz * 127; this.i[b + 27] = e; this.n++;
  }
  data(){ return new Uint8Array(this.b, 0, this.n * 28); }
}
// Parte un polígono en triángulos (recorte de orejas); p va en sentido contrario al reloj
function ears(p){
  const I = p.map((_, i) => i), out = [], cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = p.length * p.length;
  while (I.length > 3 && guard-- > 0){
    let cut = false;
    for (let k = 0; k < I.length; k++){
      const a = p[I[(k + I.length - 1) % I.length]], b = p[I[k]], c = p[I[(k + 1) % I.length]]; const q = cr(a, b, c);
      if (q < -1e-9) continue;
      if (q > 1e-9 && I.some(j => { const x = p[j]; return x !== a && x !== b && x !== c && cr(a, b, x) > 0 && cr(b, c, x) > 0 && cr(c, a, x) > 0; })) continue;
      if (q > 1e-9) out.push(I[(k + I.length - 1) % I.length], I[k], I[(k + 1) % I.length]);
      I.splice(k, 1); cut = true; break;
    }
    if (!cut) break;
  }
  if (I.length === 3) out.push(...I);
  return out;
}
// Caja derecha pegada a una pared: o = punto de la pared, (tx,ty) = a lo largo, (nx,ny) = hacia afuera
function slab(M, o, tx, ty, nx, ny, half, d0, d1, z0, z1, c){
  const P = (a, d, z) => [o[0] + tx * a + nx * d, o[1] + ty * a + ny * d, z], q = (A, B, C, D, n) => { for (const p of [A, B, C, A, C, D]) M.v(p[0], p[1], p[2], 0, 0, c, 170, ...n); };
  q(P(-half, d1, z0), P(half, d1, z0), P(half, d1, z1), P(-half, d1, z1), [nx, ny, 0]); q(P(-half, d0, z1), P(half, d0, z1), P(half, d1, z1), P(-half, d1, z1), [0, 0, 1]);
  q(P(-half, d0, z0), P(-half, d1, z0), P(-half, d1, z1), P(-half, d0, z1), [-tx, -ty, 0]); q(P(half, d0, z0), P(half, d1, z0), P(half, d1, z1), P(half, d0, z1), [tx, ty, 0]);
}
const ring = (g, loc) => { const p = g[0].slice(0, -1).map(loc); let a = 0; p.forEach((q, i) => { const w = p[(i + 1) % p.length]; a += q[0] * w[1] - w[0] * q[1]; }); if (a < 0) p.reverse(); return [p, Math.abs(a) / 2]; };
// Estación: plataforma alta, vidrios con puertas y techo volado con su franja roja
function station(M, p, kind){
  const wagon = kind === 'Vagon', top = wagon ? 3.7 : 3.3, T = [232, 236, 238], red = [200, 32, 28], cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length;
  const wall = (a, b, z0, z1, w, c, k, nx, ny, e) => { const q = (P, z, s, t) => M.v(P[0], P[1], z, s, t, c, k, nx, ny, 0, e); q(a, z0, 0, 0); q(b, z0, w, 0); q(b, z1, w, 1); q(a, z0, 0, 0); q(b, z1, w, 1); q(a, z1, 0, 1); };
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < .1) return; const nx = dy / L, ny = -dx / L;
    wall(a, b, 0, .9, 0, [138, 140, 142], 170, nx, ny, 0); wall(a, b, .9, top, Math.max(1, Math.round(L / 2.4)), T, 255, nx, ny, wagon && L > 12 ? 1 : 0); });
  const up = p.map(q => { const d = Math.hypot(q[0] - cx, q[1] - cy) || 1; return [q[0] + (q[0] - cx) / d * .8, q[1] + (q[1] - cy) / d * .8]; });
  up.forEach((a, i) => { const b = up[(i + 1) % up.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1; wall(a, b, top, top + .38, 0, red, 170, dy / L, -dx / L, 0); });
  for (const i of ears(up)) M.v(up[i][0], up[i][1], top + .38, 0, 0, [214, 219, 222], 170, 0, 0, 1);
}
// Puente peatonal: tablero alto con baranda, para que los buses pasen por debajo
function bridge(M, p, free){
  const Z0 = 5.3, Z1 = 5.65, G = [150, 156, 160];
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < .1) return; const o = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], tx = dx / L, ty = dy / L;
    slab(M, o, tx, ty, ty, -tx, L / 2, -.1, 0, Z0, Z1, G); slab(M, o, tx, ty, ty, -tx, L / 2, -.06, 0, Z1 + .95, Z1 + 1.05, [196, 40, 34]); for (let k = 0; k <= L; k += 1.6) slab(M, [a[0] + tx * k, a[1] + ty * k], tx, ty, ty, -tx, .04, -.08, 0, Z1, Z1 + 1, G);
    if (free(a)) slab(M, a, tx, ty, ty, -tx, .22, -.44, 0, 0, Z0, [128, 132, 135]); });
  for (const i of ears(p)) M.v(p[i][0], p[i][1], Z1, 0, 0, [176, 178, 178], 170, 0, 0, 1);
}
const dseg = (q, a, b) => { const x = b[0] - a[0], y = b[1] - a[1], t = Math.max(0, Math.min(1, ((q[0] - a[0]) * x + (q[1] - a[1]) * y) / (x * x + y * y || 1e-9))); return Math.hypot(q[0] - a[0] - t * x, q[1] - a[1] - t * y); };
const axis = p => { let L = 0, r = [1, 0]; p.forEach((a, i) => { const b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > L){ L = l; r = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; } }); return r; };
const within = (q, p) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > q[1]) !== (p[j][1] > q[1]) && q[0] < (p[j][0] - p[i][0]) * (q[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
// Clasifica cada pieza: la zona de la calzada no se construye, lo que cruza la vía va elevado y el resto a nivel
function pieces(ch, estac, roads){
  const L = [];
  for (const f of estac || []){ const g = f.geometry, pr = f.properties; if (!g || pr.externa === 't' || /^externa/i.test(pr.secciontipo || '')) continue; // "Externa": pedazo de calzada donde arrima el bus
    for (const poly of g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]){ const [p, area] = ring(poly, ch.loc); if (p.length < 3 || area < 5 || area > 6000) continue; L.push({p, geo: poly[0].map(q => [q[1], q[0]]), kind: /^vagon/i.test(pr.secciontipo) ? 'Vagon' : pr.secciontipo, x: p.reduce((s, q) => s + q[0], 0) / p.length, y: p.reduce((s, q) => s + q[1], 0) / p.length}); } }
  const wag = L.filter(e => e.kind === 'Vagon'), lines = roads.map(s => s.map(q => ch.loc([q[1], q[0]])));
  const near = lines.flatMap(l => l.slice(1).map((b, i) => [l[i], b])).filter(([a, b]) => dseg([0, 0], a, b) < ch.h * 1.6);
  for (const e of L){
    if (/^(vagon|transici|plataforma|edificio)/i.test(e.kind)) continue;
    let b = null; for (const q of wag){ const d = Math.hypot(q.x - e.x, q.y - e.y); if (d < 130 && (!b || d < b.d)) b = {d, q}; }
    if (b){ const u = axis(b.q.p); if (Math.max(...e.p.map(q => Math.abs((q[0] - b.q.x) * u[1] - (q[1] - b.q.y) * u[0]))) > 6.5) e.up = true; }
    if (!e.up) for (const [s, t] of near){ const l = Math.hypot(t[0] - s[0], t[1] - s[1]); if (l < 1) continue; const u = [(t[0] - s[0]) / l, (t[1] - s[1]) / l], x = axis(e.p); if (Math.abs(u[0] * x[0] + u[1] * x[1]) > .82 && e.p.length < 6) continue; let on = 0; for (let k = 0; k <= l && !on; k += 1.5) if (within([s[0] + u[0] * k, s[1] + u[1] * k], e.p)) on = 1; if (on && Math.abs(u[0] * x[0] + u[1] * x[1]) <= .82){ e.up = true; break; } }
  }
  return {L, free: a => near.every(([s, t]) => dseg(a, s, t) > 3.2)};
}
function build(ch, casas, arboles, est){
  const M = new Mesh(24000), inside = (x, y) => Math.abs(x) <= ch.h && Math.abs(y) <= ch.h, uv = (x, y) => [.5 + x / (2 * ch.h * (1 + 2 * PAD)), .5 - y / (2 * ch.h * (1 + 2 * PAD))], W = [255, 255, 255];
  const wag = est.L.map(e => [e.x, e.y]);
  for (const e of est.L) if (inside(e.x, e.y)){ if (e.up) bridge(M, e.p, est.free); else station(M, e.p, e.kind); }
  let balcones = 0; const tope = ch.d < 280 ? 1100 : 260;
  for (const f of casas || []){
    const fl = f.properties.CONNPISOS; if (!(fl > 0) || !f.geometry) continue;
    for (const poly of f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]){
      let p = poly[0].slice(0, -1).map(ch.loc); if (p.length < 3) continue;
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length; if (!inside(cx, cy) || (fl < 3 && wag.some(q => Math.hypot(q[0] - cx, q[1] - cy) < 12))) continue; // le toca a otro cuadro, o es una estación que ya se dibujó
      let ar = 0; p.forEach((q, i) => { const w = p[(i + 1) % p.length]; ar += q[0] * w[1] - w[0] * q[1]; }); if (Math.abs(ar) < 6) continue; if (ar < 0) p.reverse();
      const sd = Math.round(cx * 7) + Math.round(cy * 13) * 3.7, pal = fl >= 7 ? ALTOS : BAJOS, c0 = pal[Math.floor(rnd(sd) * pal.length)], sh = .92 + rnd(sd + 5) * .14, c = c0.map(x => Math.min(255, x * sh)), H = Math.min(fl, 70) * PISO + .5;
      p.forEach((a, i) => { const b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < .05) return;
        const w = L < 2.2 ? 0 : Math.round(L / 2.7), nx = dy / L, ny = -dx / L, t = H / PISO, q = (P, z, s, h) => M.v(P[0], P[1], z, s, h, c, 0, nx, ny, 0, w ? Math.min(fl, 70) : -Math.min(fl, 70));
        q(a, 0, 0, 0); q(b, 0, w, 0); q(b, H, w, t); q(a, 0, 0, 0); q(b, H, w, t); q(a, H, 0, t);
        // balcones en los edificios (no en todos)
        if (fl >= 4 && L > 6.5 && balcones < tope && rnd(sd + 9) > .3){ const paso = rnd(sd + 11) > .5 ? 2 : 3, cw = L / w, tx = dx / L, ty = dy / L, bar = rnd(sd + 13) > .5 ? [176, 190, 198] : c.map(x => x * .86);
          for (let k = Math.floor(rnd(sd + i) * paso); k < w; k += paso) for (let z = 1; z < Math.min(fl, 20) && balcones < tope; z++, balcones++){ const o = [a[0] + tx * (k + .5) * cw, a[1] + ty * (k + .5) * cw]; slab(M, o, tx, ty, nx, ny, cw * .46, 0, .95, z * PISO - .08, z * PISO + .1, [196, 192, 186]); slab(M, o, tx, ty, nx, ny, cw * .46, .87, .95, z * PISO + .1, z * PISO + 1, bar); } }
      });
      for (const i of ears(p)) M.v(p[i][0], p[i][1], H, ...uv(p[i][0], p[i][1]), W, 85, 0, 0, 1);
    }
  }
  for (const f of (arboles || []).filter(f => f.geometry).sort((a, b) => (b.properties.Altura_Total || 0) - (a.properties.Altura_Total || 0)).slice(0, 420)){
    const [x, y] = ch.loc(f.geometry.coordinates), h = Math.min(28, f.properties.Altura_Total || 0); if (h < 1.5 || !inside(x, y)) continue;
    const s = x * 3.1 + y * 7.7, r = Math.max(.7, Math.min(4.6, h * (.24 + rnd(s) * .1))), z0 = h * .28, mid = (h + z0) / 2, hz = (h - z0) / 2, g = VERDES[Math.floor(rnd(s + 1) * VERDES.length)], tw = Math.max(.1, h * .018), T = [98, 78, 60];
    for (const [ax, ay, bx, by, nx, ny] of [[-1, -1, 1, -1, 0, -1], [1, -1, 1, 1, 1, 0], [1, 1, -1, 1, 0, 1], [-1, 1, -1, -1, -1, 0]]){ const q = (i, j, z) => M.v(x + i * tw, y + j * tw, z, 0, 0, T, 170, nx, ny, 0); q(ax, ay, 0); q(bx, by, 0); q(bx, by, mid); q(ax, ay, 0); q(bx, by, mid); q(ax, ay, mid); }
    const SG = 6, RG = 4, pt = (i, j) => { const A = i % SG / SG * 6.283 + rnd(s + 2), B = j / RG * Math.PI, k = j === 0 || j === RG ? 1 : .82 + rnd(s + i % SG * 3 + j * 11) * .36, n = [Math.cos(A) * Math.sin(B), Math.sin(A) * Math.sin(B), -Math.cos(B)]; return [x + n[0] * r * k, y + n[1] * r * k, mid + n[2] * hz * (j === 0 || j === RG ? 1 : k), n]; };
    for (let j = 0; j < RG; j++) for (let i = 0; i < SG; i++){ const A = pt(i, j), B = pt(i + 1, j), C = pt(i + 1, j + 1), D = pt(i, j + 1); for (const q of [...(j ? [A, B, C] : []), ...(j < RG - 1 ? [A, C, D] : [])]) M.v(q[0], q[1], q[2], 0, 0, g, 170, ...q[3]); }
  }
  return M;
}
const VS = `#version 300 es
in vec3 p;in vec2 t;in vec4 c;in vec4 n;uniform mat4 u;out vec2 T;out vec4 C;out float L;out float Zm;out float E;
void main(){vec3 k=normalize(vec3(-.45,-.35,.82));L=.58+.5*max(0.,dot(normalize(n.xyz+1e-4),k));T=t;C=c;Zm=p.z;E=n.w;gl_Position=u*vec4(p,1.);}`;
const FS = `#version 300 es
precision highp float;in vec2 T;in vec4 C;in float L;in float Zm;in float E;uniform sampler2D s;out vec4 o;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float bx(float x,float a,float b,float w){return smoothstep(a-w,a+w,x)-smoothstep(b-w,b+w,x);}
void main(){
 vec2 f=fract(T),i=floor(T),w=max(fwidth(T),vec2(.003));
 if(C.a>.8){ // estación: vidrio, parales y puertas
  float far=smoothstep(.4,1.2,max(w.x,w.y*4.));float par=1.-bx(f.x,.05,.95,w.x);float puerta=step(.5,E*127.)*step(1.5,mod(i.x,3.));
  vec3 v=mix(vec3(.42,.55,.6),vec3(.74,.83,.86),T.y*.7+.3*h(i));v=mix(v,vec3(.2,.27,.31),puerta*bx(f.x,.12,.88,w.x)*step(T.y,.82));
  v=mix(v,vec3(.86),puerta*bx(f.x,.47,.53,w.x)*step(T.y,.82));v=mix(v,vec3(.9,.91,.92),max(par,bx(T.y,.84,.9,w.y)));
  o=vec4(mix(v,vec3(.62,.7,.73),far)*(L*.75+.3),1.);return;}
 if(C.a>.6){o=vec4(C.rgb*L*(.72+.28*smoothstep(0.,9.,Zm)),1.);return;}
 if(C.a>.2){vec3 q=texture(s,T).rgb*1.06;if(Zm<.01){vec2 g=T*3800.;float a=1.-smoothstep(.3,1.2,max(fwidth(g).x,fwidth(g).y));q*=1.+a*.16*(h(floor(g))-.5);}o=vec4(q,1.);return;}
 vec3 k=C.rgb;vec2 b=floor(C.rg*255.+.5);float est=h(b+3.),bajo=step(T.y,1.),pisos=abs(E)*127.,r=h(i+b);
 // ladrillo y juntas (solo se ven de cerca)
 float lad=step(1.28,k.r/max(k.g,.01));vec2 m=vec2(T.x*2.7,T.y*2.9)/vec2(.42,.17);vec2 mw=fwidth(m);m.x+=.5*mod(floor(m.y),2.);vec2 mf=fract(m);
 float cerca=1.-smoothstep(.35,1.,max(mw.x,mw.y));k*=1.+lad*cerca*(.2*(h(floor(m)+b)-.5)-.2*max(1.-smoothstep(.04,.04+mw.x,mf.x),1.-smoothstep(.1,.1+mw.y,mf.y)));
 k*=1.+(1.-lad)*.05*(h(floor(T*vec2(1.,6.)))-.5);
 float hay=step(0.,E);
 // ventana: ancho y alto cambian según el edificio
 float x0=mix(.12,.27,est),y0=mix(.24,.36,h(b+7.)),y1=.86;
 float marco=bx(f.x,x0-.045,1.-x0+.045,w.x)*bx(f.y,y0-.045,y1+.04,w.y),vid=bx(f.x,x0,1.-x0,w.x)*bx(f.y,y0,y1,w.y);
 vid*=1.-(bx(f.x,.485,.515,w.x)*step(est,.75));
 vec3 g=mix(vec3(.1,.14,.18),vec3(.52,.66,.78),clamp((f.y-y0)*1.1+.35*r-.1,0.,1.));
 float cort=step(.62,r)*step(f.y,y1)*step(mix(.35,.75,h(i+b+5.)),abs(f.x-.5)*2.+.15);g=mix(g,vec3(.8,.77,.7),cort*.75);
 vec3 cm=h(b+1.)>.5?vec3(.88):vec3(.24,.24,.25);
 vec3 p=mix(k,cm,marco);p=mix(p,g,vid);p*=1.-.3*bx(f.y,y0-.12,y0-.045,w.y)*bx(f.x,x0-.05,1.05-x0,w.x);
 // primer piso: puerta, ventana o local con cortina metálica y aviso
 float q1=h(i+b+11.),loc=step(.45,h(b+17.))*step(pisos,6.5);
 vec3 a1=mix(k,vec3(.25,.16,.1)+.2*h(b),bx(f.x,.32,.68,w.x)*bx(f.y,.0,.74,w.y)*step(q1,.4));a1=mix(a1,g,vid*step(.4,q1));
 vec3 cor=mix(vec3(.55,.57,.6),vec3(h(i+2.),h(i+3.),h(i+4.))*.6+.15,.45);cor*=.86+.14*sin(T.y*150.)*(1.-smoothstep(.01,.03,w.y));
 vec3 a2=mix(k,mix(cor,vec3(.16,.2,.24)+.25*f.y,step(.55,q1)),bx(f.x,.06,.94,w.x)*bx(f.y,.0,.74,w.y));
 vec3 av=vec3(h(i+b+21.),h(i+b+22.),h(i+b+23.));av=mix(av,vec3(max(av.r,max(av.g,av.b))),-.5);a2=mix(a2,clamp(av,.1,.95),bx(f.x,.03,.97,w.x)*bx(f.y,.79,.96,w.y));
 p=mix(p,mix(a1,a2,loc),bajo);p=mix(k,p,hay);
 p*=1.-.2*(1.-smoothstep(.03,.03+w.y,f.y))*step(1.,T.y); // borde de placa
 float cim=smoothstep(pisos-.02,pisos+.02,T.y);p=mix(p,k*.8,cim); // remate del techo
 float far=smoothstep(.35,1.1,max(w.x,w.y));p=mix(p,mix(k,vec3(.36,.42,.47),.3*hay),far);
 o=vec4(p*L*(.68+.32*smoothstep(0.,4.,Zm)),1.);
}`;

// ¿La foto llegó vacía (toda blanca o negra)?
function blank(im){ const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d', {willReadFrequently: true}); x.drawImage(im, 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; let n = 0; for (let i = 0; i < d.length; i += 4){ const s = d[i] + d[i + 1] + d[i + 2]; if (s > 755 || s < 9) n++; } return n > 235; }
function gray(){ const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.fillStyle = '#7f8277'; x.fillRect(0, 0, 8, 8); return c; }
class City {
  constructor(onState){ this.ch = new Map(); this.on = true; this.busy = 0; this.queue = []; this.dead = false; this.fail = 0; this.good = 0; this.onState = onState || (() => {});
    const me = this;
    this.ground = {id: 'foto-cerca', type: 'custom', renderingMode: '2d', onAdd(m, gl){ me.init(m, gl); }, render(gl, a){ me.draw(gl, a, true); }};
    this.solid = {id: 'ciudad', type: 'custom', renderingMode: '3d', render(gl, a){ me.draw(gl, a, false); }, onRemove(m, gl){ me.dead = true; for (const c of me.ch.values()) me.free(c); gl.deleteProgram(me.p); }};
  }
  roads(){ return this.lines ? this.lines() : []; }
  // Piezas a nivel del piso cerca del bus (para que ningún bus pase por encima de un vagón)
  stations(){ return [...this.ch.values()].flatMap(c => c.est || []); }
  static ok(gl){ return typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext; }
  init(map, gl){
    this.map = map; this.gl = gl; if (!City.ok(gl)){ this.bad = true; return; }
    const p = this.p = gl.createProgram(), sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); };
    sh(gl.VERTEX_SHADER, VS); sh(gl.FRAGMENT_SHADER, FS); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)){ this.bad = true; return; }
    this.at = ['p', 't', 'c', 'n'].map(x => gl.getAttribLocation(p, x)); this.um = gl.getUniformLocation(p, 'u');
  }
  free(c){ const gl = this.gl; for (const k of ['gb', 'mb']) if (c[k]) gl.deleteBuffer(c[k]); if (c.tex) gl.deleteTexture(c.tex); c.gone = true; }
  buf(M){ const gl = this.gl, b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, M.data(), gl.STATIC_DRAW); return b; }
  // Qué cuadros hacen falta alrededor de este punto (y un poco adelante)
  update(pos, head){
    if (this.bad || this.dead || !this.on) return;
    const k = Math.cos(pos[0] * Math.PI / 180), m = SIDE * k, h = head * Math.PI / 180, X = mx(pos[1]) * N + Math.sin(h) * 110 / m, Y = my(pos[0]) * N - Math.cos(h) * 110 / m, want = [];
    for (let i = Math.floor(X) - 2; i <= Math.floor(X) + 2; i++) for (let j = Math.floor(Y) - 2; j <= Math.floor(Y) + 2; j++){ const d = Math.hypot(i + .5 - X, j + .5 - Y) * m; if (d < 440) want.push([d, i, j]); }
    want.sort((a, b) => a[0] - b[0]);
    for (const [d, i, j] of want){
      const id = i + ',' + j; let c = this.ch.get(id);
      if (!c){
        const la = latOf((j + .5) / N), lo = lonOf((i + .5) / N), kk = Math.cos(la * Math.PI / 180), mm = WORLD * kk;
        c = {id, i, j, x: (i + .5) / N, y: (j + .5) / N, s: 1 / mm, h: SIDE * kk / 2, loc: q => [(mx(q[0]) - (i + .5) / N) * mm, ((j + .5) / N - my(q[1])) * mm]}; this.ch.set(id, c);
        this.queue.push(() => this.photo(c, d < 270 ? 1024 : 512), () => this.solidData(c));
      } else if (c.px === 512 && d < 230 && !c.up){ c.up = true; this.queue.unshift(() => this.photo(c, 1024)); }
      c.d = d;
    }
    for (const [id, c] of this.ch){ const d = Math.hypot(c.i + .5 - X, c.j + .5 - Y) * m; if (d > 850){ this.free(c); this.ch.delete(id); } }
    this.run();
  }
  run(){ while (this.busy < 4 && this.queue.length){ this.busy++; this.queue.shift()().catch(() => {}).finally(() => { this.busy--; if (!this.dead) this.run(); }); } }
  async photo(c, px){
    if (c.gone) return;
    const x0 = (c.i - PAD) * SIDE - WORLD / 2, x1 = (c.i + 1 + PAD) * SIDE - WORLD / 2, y1 = WORLD / 2 - (c.j - PAD) * SIDE, y0 = WORLD / 2 - (c.j + 1 + PAD) * SIDE;
    let im; const ask = async b => createImageBitmap(await get(b + '/export?bbox=' + [x0, y0, x1, y1].map(x => x.toFixed(1)).join(',') + '&bboxSR=3857&imageSR=3857&size=' + px + ',' + px + '&format=jpg&f=image', 'blob'));
    try { im = await ask(FOTO); if (blank(im)) im = await ask(ESRI).then(x => blank(x) ? gray() : x).catch(gray); } // fuera de la foto del Distrito (Soacha, por ejemplo)
    catch(e){ if (!c.px){ this.fail++; this.onState(this); if (!c.retry){ c.retry = 1; setTimeout(() => { if (!c.gone && !this.dead){ this.queue.push(() => this.photo(c, 512)); this.run(); } }, 4000); } } return; }
    if (c.gone || this.dead) return;
    const gl = this.gl, t = gl.createTexture(), A = gl.getParameter(gl.ACTIVE_TEXTURE); gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic'); if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(A); im.close && im.close();
    if (c.tex) gl.deleteTexture(c.tex); c.tex = t; c.px = px; this.good++; this.dirty();
    if (!c.gb){ const g = new Mesh(6), h = c.h, a = PAD / (1 + 2 * PAD), b = 1 - a; for (const [x, y, s, w] of [[-h, -h, a, b], [h, -h, b, b], [h, h, b, a], [-h, -h, a, b], [h, h, b, a], [-h, h, a, a]]) g.v(x, y, 0, s, w, [255, 255, 255], 85, 0, 0, 1); c.gb = this.buf(g); }
    this.onState(this);
  }
  async solidData(c){
    if (c.gone) return;
    const e = '&geometry=' + [lonOf(c.i / N), latOf((c.j + 1) / N), lonOf((c.i + 1) / N), latOf(c.j / N)].map(x => x.toFixed(6)).join(',') + '&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&geometryPrecision=6&f=geojson';
    const page = async n => { const u = CASAS + '?where=1%3D1&outFields=CONNPISOS&maxAllowableOffset=0.000003&orderByFields=OBJECTID&resultRecordCount=2000&resultOffset=' + n + e, g = async () => { const j = await get(u, 'json'); if (!j.features) throw new Error('sin datos'); return j.features; }; const f = await g().catch(async () => { await new Promise(r => setTimeout(r, 2500)); return g(); }); return f.length >= 2000 && n < 4000 ? f.concat(await page(n + 2000)) : f; };
    const [casas, est, arb] = await Promise.all([page(0).catch(() => null), get(ESTAC + '?where=1%3D1&outFields=secciontipo,estacion,externa' + e, 'json').then(j => j.features).catch(() => null), get(ARBOLES + '?where=Altura_Total%3E1.5&outFields=Altura_Total' + e, 'json').then(j => j.features).catch(() => null)]);
    if (c.gone || this.dead) return;
    const E = pieces(c, est, this.roads()); c.est = E.L.filter(e => !e.up && Math.abs(e.x) <= c.h && Math.abs(e.y) <= c.h).map(e => e.geo); this.rev = (this.rev || 0) + 1;
    const M = build(c, casas, arb, E); c.stations = est ? est.length : 0; c.houses = casas ? casas.length : 0; c.trees = arb ? arb.length : 0; c.solid = true;
    if (M.n){ c.mb = this.buf(M); c.n = M.n; } this.dirty(); this.onState(this);
  }
  dirty(){ try { this.map.triggerRepaint(); } catch(e){} }
  draw(gl, args, ground){
    if (this.bad || !this.on || !this.p) return;
    const M = args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args, V = gl.getParameter(gl.VERTEX_ARRAY_BINDING); if (V) gl.bindVertexArray(null);
    gl.useProgram(this.p); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST);
    if (ground) gl.disable(gl.DEPTH_TEST); else { gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); }
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(gl.getUniformLocation(this.p, 's'), 0);
    const m = new Float32Array(16), [ap, at, ac, an] = this.at;
    for (const c of this.ch.values()){
      const b = ground ? c.gb : c.mb; if (!b || (ground && !c.tex)) continue;
      const S = c.s, T = [S, 0, 0, 0, 0, -S, 0, 0, 0, 0, S, 0, c.x, c.y, 0, 1];
      for (let q = 0; q < 4; q++) for (let w = 0; w < 4; w++){ let t = 0; for (let k = 0; k < 4; k++) t += M[k * 4 + w] * T[q * 4 + k]; m[q * 4 + w] = t; }
      gl.uniformMatrix4fv(this.um, false, m); gl.bindTexture(gl.TEXTURE_2D, c.tex || null); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      const A = (a, n, ty, nr, o) => { if (a >= 0){ gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, n, ty, nr, 28, o); } };
      A(ap, 3, gl.FLOAT, false, 0); A(at, 2, gl.FLOAT, false, 12); A(ac, 4, gl.UNSIGNED_BYTE, true, 20); A(an, 4, gl.BYTE, true, 24);
      gl.drawArrays(gl.TRIANGLES, 0, ground ? 6 : c.n);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}
// ---------- ⛰️ Los cerros ----------
// Se dibujan al fondo con su altura real. Cerca del bus se aplanan, porque el resto de la vista es plana.
const VC = `#version 300 es
in vec3 p;in vec4 n;uniform mat4 u;uniform vec3 b;out float D;out vec2 T;out float Z;out float L;out float B;uniform float lado;
void main(){D=length(p.xy-b.xy);float f=smoothstep(1300.,3600.,D);Z=(p.z-b.z)*f;L=.55+.6*max(0.,dot(normalize(n.xyz+1e-4),normalize(vec3(-.55,-.3,.75))));B=n.w;T=vec2(.5+p.x/lado,.5-p.y/lado);vec4 q=u*vec4(p.xy,max(Z,0.),1.);q.z=(clamp(D/45000.,0.,1.)*2.-1.)*q.w;gl_Position=q;}`;
const FC = `#version 300 es
precision highp float;in float D;in vec2 T;in float Z;in float L;in float B;uniform sampler2D s;uniform vec3 cielo;out vec4 o;
void main(){if(Z<5.)discard;vec3 c=texture(s,T).rgb;c=mix(c,vec3(.25,.36,.2),.35)*L*1.05;if(B>.5)c=vec3(.97,.96,.92)*(.8+.3*L);o=vec4(mix(c,cielo,1.-exp(-max(0.,D-1500.)/17000.)),1.);}`;
class Hills {
  constructor(){ this.t = new Map(); this.on = true; const me = this; this.layer = {id: 'cerros', type: 'custom', renderingMode: '2d', onAdd(m, gl){ me.init(m, gl); }, render(gl, a){ me.draw(gl, a); }, onRemove(m, gl){ me.dead = true; for (const t of me.t.values()) for (const k of ['vb', 'ib']) t[k] && gl.deleteBuffer(t[k]); for (const t of me.t.values()) t.tex && gl.deleteTexture(t.tex); gl.deleteProgram(me.p); }}; }
  init(m, gl){
    this.map = m; this.gl = gl; if (!City.ok(gl)){ this.bad = true; return; } const p = this.p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, VC], [gl.FRAGMENT_SHADER, FC]]){ const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(x)); gl.attachShader(p, x); }
    gl.linkProgram(p); this.bad = !gl.getProgramParameter(p, gl.LINK_STATUS); this.l = {}; for (const k of ['u', 'b', 'lado', 'cielo', 's']) this.l[k] = gl.getUniformLocation(p, k); this.a = [gl.getAttribLocation(p, 'p'), gl.getAttribLocation(p, 'n')];
  }
  update(pos){
    if (this.bad || this.dead || !this.on) return; this.pos = pos; const n = 2 ** 11, X = mx(pos[1]) * n, Y = my(pos[0]) * n, i = Math.floor(X), j = Math.floor(Y);
    for (const a of [i, X - i > .5 ? i + 1 : i - 1]) for (const b of [j, Y - j > .5 ? j + 1 : j - 1]) if (!this.t.has(a + ',' + b)){ const t = {i: a, j: b}; this.t.set(a + ',' + b, t); this.load(t).catch(() => { t.err = 1; setTimeout(() => this.t.delete(a + ',' + b), 60000); }); }
  }
  async load(t){
    const n = 2 ** 11, S = 256, side = WORLD / n * Math.cos(latOf((t.j + .5) / n) * Math.PI / 180), cv = () => { const c = document.createElement('canvas'); c.width = c.height = 512; return [c, c.getContext('2d', {willReadFrequently: true})]; };
    const im = await createImageBitmap(await get(RELIEVE + '11/' + t.i + '/' + t.j + '.png', 'blob'), {colorSpaceConversion: 'none', premultiplyAlpha: 'none'}); const [, x] = cv(); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, S, S).data, H = t.H = new Float32Array(S * S);
    for (let k = 0; k < S * S; k++) H[k] = d[k * 4] * 256 + d[k * 4 + 1] + d[k * 4 + 2] / 256 - 32768;
    Object.assign(t, {side, x: (t.i + .5) / n, y: (t.j + .5) / n, s: Math.cos(latOf((t.j + .5) / n) * Math.PI / 180) * WORLD}); if (this.dead) return;
    const sitios = [[4.60556, -74.05556, 34, 13, 15], [4.60556, -74.05548, 9, 9, 30], [4.59183, -74.05417, 9, 9, 34]], ex = []; // Monserrate (iglesia y torre) y la virgen de Guadalupe
    for (const [la, lo, a, b, h] of sitios){ const u = mx(lo) * n - t.i, v = my(la) * n - t.j; if (u > 0 && u < 1 && v > 0 && v < 1) ex.push([(u - .5) * side, (.5 - v) * side, a, b, h, Math.floor(u * S), Math.floor(v * S)]); }
    const N0 = S * S, buf = new ArrayBuffer((N0 + ex.length * 20) * 16), F = new Float32Array(buf), I8 = new Int8Array(buf), c = side / (S - 1), id = [];
    for (let v = 0; v < S; v++) for (let u = 0; u < S; u++){
      const k = v * S + u, h = H[k], hx = H[v * S + Math.min(S - 1, u + 1)] - H[v * S + Math.max(0, u - 1)], hy = H[Math.max(0, v - 1) * S + u] - H[Math.min(S - 1, v + 1) * S + u], q = Math.hypot(hx, hy, 2 * c);
      F[k * 4] = (u / (S - 1) - .5) * side; F[k * 4 + 1] = (.5 - v / (S - 1)) * side; F[k * 4 + 2] = h; I8[k * 16 + 12] = -hx / q * 127; I8[k * 16 + 13] = -hy / q * 127; I8[k * 16 + 14] = 2 * c / q * 127;
      if (u < S - 1 && v < S - 1 && Math.max(h, H[k + 1], H[k + S], H[k + S + 1]) > 2600) id.push(k, k + S, k + 1, k + 1, k + S, k + S + 1);
    }
    let k = N0; const vt = (x, y, z, a, b, c) => { F[k * 4] = x; F[k * 4 + 1] = y; F[k * 4 + 2] = z; I8[k * 16 + 12] = a * 127; I8[k * 16 + 13] = b * 127; I8[k * 16 + 14] = c * 127; I8[k * 16 + 15] = 127; return k++; };
    for (const [X, Y, a, b, h, u, v] of ex){ const g = H[v * S + u] - 6, z = g + h + 6; for (const [p, n3] of [[[[-a, -b, g], [a, -b, g], [a, -b, z], [-a, -b, z]], [0, -1, 0]], [[[a, b, g], [-a, b, g], [-a, b, z], [a, b, z]], [0, 1, 0]], [[[a, -b, g], [a, b, g], [a, b, z], [a, -b, z]], [1, 0, 0]], [[[-a, b, g], [-a, -b, g], [-a, -b, z], [-a, b, z]], [-1, 0, 0]], [[[-a, -b, z], [a, -b, z], [a, b, z], [-a, b, z]], [0, 0, 1]]]){ const q = p.map(o => vt(X + o[0], Y + o[1], o[2], ...n3)); id.push(q[0], q[1], q[2], q[0], q[2], q[3]); } }
    t.n = id.length; const [c2, x2] = cv(); x2.fillStyle = '#56703f'; x2.fillRect(0, 0, 512, 512);
    if (t.n) await Promise.all([0, 1, 2, 3].map(async q => { try { const u = t.i * 2 + q % 2, v = t.j * 2 + (q >> 1), b = await createImageBitmap(await get(FOTO + '/tile/12/' + v + '/' + u, 'blob')); x2.drawImage(b, q % 2 * 256, (q >> 1) * 256); } catch(e){} }));
    if (this.dead) return; const gl = this.gl;
    if (t.n){
      gl.bindVertexArray(null); t.vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, t.vb); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW); t.ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t.ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(id), gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      const T = t.tex = gl.createTexture(), A = gl.getParameter(gl.ACTIVE_TEXTURE); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c2); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(A);
    }
    t.ok = true; this.map.triggerRepaint();
  }
  // Altura de la ciudad donde va el bus
  height(){ const n = 2 ** 11, X = mx(this.pos[1]) * n, Y = my(this.pos[0]) * n, t = this.t.get(Math.floor(X) + ',' + Math.floor(Y)); return t && t.H ? t.H[Math.floor((Y % 1) * 256) * 256 + Math.floor((X % 1) * 256)] : 2560; }
  draw(gl, args){
    if (this.bad || !this.on || !this.pos) return; const L = [...this.t.values()].filter(t => t.ok && t.n); if (!L.length) return;
    const M = args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args, h = this.height(), m = new Float32Array(16); this.z = this.z == null ? h : this.z + (h - this.z) * .02;
    gl.bindVertexArray(null); gl.useProgram(this.p); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.STENCIL_TEST); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.depthRange(0, 1); gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(this.l.s, 0); gl.uniform3f(this.l.cielo, .78, .87, .94);
    for (const t of L){
      const S = 1 / t.s, T = [S, 0, 0, 0, 0, -S, 0, 0, 0, 0, S, 0, t.x, t.y, 0, 1]; for (let q = 0; q < 4; q++) for (let w = 0; w < 4; w++){ let s = 0; for (let k = 0; k < 4; k++) s += M[k * 4 + w] * T[q * 4 + k]; m[q * 4 + w] = s; }
      gl.uniformMatrix4fv(this.l.u, false, m); gl.uniform3f(this.l.b, (mx(this.pos[1]) - t.x) * t.s, (t.y - my(this.pos[0])) * t.s, this.z); gl.uniform1f(this.l.lado, t.side); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.bindBuffer(gl.ARRAY_BUFFER, t.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, t.ib);
      gl.enableVertexAttribArray(this.a[0]); gl.vertexAttribPointer(this.a[0], 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(this.a[1]); gl.vertexAttribPointer(this.a[1], 4, gl.BYTE, true, 16, 12); gl.drawElements(gl.TRIANGLES, t.n, gl.UNSIGNED_INT, 0);
    }
    gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  }
}
return {City, Hills, foto: FOTO + '/tile/{z}/{y}/{x}', credito: 'Foto: FAC y Catastro Bogotá 2017 · Árboles: Jardín Botánico · Estaciones: TransMilenio · Relieve: Terrain Tiles', _t: {ears, build}};
})();
