// 🌎 La ciudad de verdad para la vista 3D, con datos abiertos del Distrito:
//  · Foto aérea a color (Fuerza Aérea Colombiana y Catastro Distrital, 2017): suelo y techos
//  · Construcciones con su número de pisos (Catastro Distrital)
//  · Censo de árboles con su altura (Jardín Botánico de Bogotá)
// Se baja por cuadros de unos 300 m, solo alrededor del bus. Los colores y ventanas de las fachadas son aproximados.
window.Ciudad3D = (() => {
const GIS = 'https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/', FOTO = GIS + 'imagenes/Ortho2017/MapServer', CASAS = GIS + 'catastro/construccion/MapServer/0/query', ARBOLES = 'https://geoportal.jbb.gov.co/agc/rest/services/IDECA/CensoArbol/MapServer/0/query';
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
  v(x, y, z, s, t, c, kind, nx, ny, nz){
    if (this.n === this.cap){ const o = this.u; this.cap *= 2; this.b = new ArrayBuffer(this.cap * 28); this.f = new Float32Array(this.b); this.u = new Uint8Array(this.b); this.i = new Int8Array(this.b); this.u.set(o); }
    const f = this.n * 7, b = this.n * 28; this.f[f] = x; this.f[f + 1] = y; this.f[f + 2] = z; this.f[f + 3] = s; this.f[f + 4] = t;
    this.u[b + 20] = c[0]; this.u[b + 21] = c[1]; this.u[b + 22] = c[2]; this.u[b + 23] = kind; this.i[b + 24] = nx * 127; this.i[b + 25] = ny * 127; this.i[b + 26] = nz * 127; this.n++;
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
function build(ch, casas, arboles){
  const M = new Mesh(24000), inside = (x, y) => Math.abs(x) <= ch.h && Math.abs(y) <= ch.h, uv = (x, y) => [.5 + x / (2 * ch.h * (1 + 2 * PAD)), .5 - y / (2 * ch.h * (1 + 2 * PAD))], W = [255, 255, 255];
  for (const f of casas || []){
    const fl = f.properties.CONNPISOS; if (!(fl > 0) || !f.geometry) continue;
    for (const poly of f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]){
      let p = poly[0].slice(0, -1).map(ch.loc); if (p.length < 3) continue;
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cy = p.reduce((s, q) => s + q[1], 0) / p.length; if (!inside(cx, cy)) continue; // le toca a otro cuadro
      let ar = 0; p.forEach((q, i) => { const w = p[(i + 1) % p.length]; ar += q[0] * w[1] - w[0] * q[1]; }); if (Math.abs(ar) < 6) continue; if (ar < 0) p.reverse();
      const sd = Math.round(cx * 7) + Math.round(cy * 13) * 3.7, pal = fl >= 7 ? ALTOS : BAJOS, c0 = pal[Math.floor(rnd(sd) * pal.length)], sh = .92 + rnd(sd + 5) * .14, c = c0.map(x => Math.min(255, x * sh)), H = Math.min(fl, 70) * PISO + .5;
      p.forEach((a, i) => { const b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < .05) return;
        const w = L < 2.2 ? 0 : Math.round(L / 2.7), nx = dy / L, ny = -dx / L, t = H / PISO, q = (P, z, s, h) => M.v(P[0], P[1], z, s, h, c, 0, nx, ny, 0);
        q(a, 0, 0, 0); q(b, 0, w, 0); q(b, H, w, t); q(a, 0, 0, 0); q(b, H, w, t); q(a, H, 0, t); });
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
in vec3 p;in vec2 t;in vec4 c;in vec4 n;uniform mat4 u;out vec2 T;out vec4 C;out float L;out float Zm;
void main(){vec3 k=normalize(vec3(-.45,-.35,.82));L=.58+.5*max(0.,dot(normalize(n.xyz+1e-4),k));T=t;C=c;Zm=p.z;gl_Position=u*vec4(p,1.);}`;
const FS = `#version 300 es
precision highp float;in vec2 T;in vec4 C;in float L;in float Zm;uniform sampler2D s;out vec4 o;
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float bx(float x,float a,float b,float w){return smoothstep(a-w,a+w,x)-smoothstep(b-w,b+w,x);}
void main(){
 if(C.a>.6){o=vec4(C.rgb*L*(.72+.28*smoothstep(0.,9.,Zm)),1.);return;}
 if(C.a>.2){vec3 q=texture(s,T).rgb*1.06;if(Zm<.01){vec2 g=T*3800.;float a=1.-smoothstep(.3,1.2,max(fwidth(g).x,fwidth(g).y));q*=1.+a*.16*(h(floor(g))-.5);}o=vec4(q,1.);return;}
 vec2 f=fract(T),i=floor(T),w=max(fwidth(T),vec2(.004));vec3 k=C.rgb;
 float bajo=step(T.y,1.);
 float v=bx(f.x,mix(.2,.1,bajo),mix(.8,.9,bajo),w.x)*bx(f.y,mix(.32,.06,bajo),mix(.84,.8,bajo),w.y)*step(.001,abs(dFdx(T.x))+abs(dFdy(T.x)));
 float r=h(i+floor(C.rg*50.));
 vec3 vid=mix(vec3(.13,.17,.21),vec3(.5,.62,.72),r*r*.8+.2*f.y);
 vid=mix(vid,mix(vec3(.42,.44,.46),vec3(.62,.3,.22),step(.6,r)),bajo*step(.45,r));
 float far=smoothstep(.35,1.1,max(w.x,w.y));
 k*=1.-.16*(1.-smoothstep(.03,.03+w.y,f.y))*(1.-far);
 k=mix(k,vid,mix(v,.32,far)*.92);
 o=vec4(k*L*(.7+.3*smoothstep(0.,4.,Zm)),1.);
}`;

class City {
  constructor(onState){ this.ch = new Map(); this.on = true; this.busy = 0; this.queue = []; this.dead = false; this.fail = 0; this.good = 0; this.onState = onState || (() => {});
    const me = this;
    this.ground = {id: 'foto-cerca', type: 'custom', renderingMode: '2d', onAdd(m, gl){ me.init(m, gl); }, render(gl, a){ me.draw(gl, a, true); }};
    this.solid = {id: 'ciudad', type: 'custom', renderingMode: '3d', render(gl, a){ me.draw(gl, a, false); }, onRemove(m, gl){ me.dead = true; for (const c of me.ch.values()) me.free(c); gl.deleteProgram(me.p); }};
  }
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
    let im;
    try { im = await createImageBitmap(await get(FOTO + '/export?bbox=' + [x0, y0, x1, y1].map(x => x.toFixed(1)).join(',') + '&bboxSR=3857&imageSR=3857&size=' + px + ',' + px + '&format=jpg&f=image', 'blob')); }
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
    const [casas, arb] = await Promise.all([page(0).catch(() => null), get(ARBOLES + '?where=Altura_Total%3E1.5&outFields=Altura_Total' + e, 'json').then(j => j.features).catch(() => null)]);
    if (c.gone || this.dead) return;
    const M = build(c, casas, arb); c.houses = casas ? casas.length : 0; c.trees = arb ? arb.length : 0; c.solid = true;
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
return {City, foto: FOTO + '/tile/{z}/{y}/{x}', credito: 'Foto: FAC y Catastro Bogotá 2017 · Árboles: Jardín Botánico', _t: {ears, build}};
})();
