// 🎥 Vista 3D: la cámara va detrás del bus por la ciudad. Se carga solo cuando se abre, para no hacer pesada la app.
// Mapa: OpenFreeMap (gratis, sin clave) con datos de OpenStreetMap. Motor: MapLibre GL JS.
window.Vista3D = (() => {
const VER = '5.24.0', CDN = ['https://unpkg.com/maplibre-gl@' + VER + '/dist/', 'https://cdn.jsdelivr.net/npm/maplibre-gl@' + VER + '/dist/'];
const SRI = {js: 'sha256-RamwepGJzlYFTGIKlHzPQeKR5YyV6bYVM7dAqqZe5cs=', css: 'sha256-qx5w1Z7EBGW65+cDDaLzzPKBM/1QLmK9WY7vut/XpzI='};
const put = (tag, o) => new Promise((ok, no) => { const e = Object.assign(document.createElement(tag), o, {crossOrigin: 'anonymous', onload: ok}); e.onerror = () => { e.remove(); no(new Error('motor')); }; document.head.append(e); });
let lib = null;
function engine(){
  return lib ||= (async () => {
    for (const c of CDN) try {
      await Promise.all([put('link', {rel: 'stylesheet', href: c + 'maplibre-gl.css', integrity: SRI.css}), window.maplibregl || put('script', {src: c + 'maplibre-gl.js', integrity: SRI.js})]);
      return;
    } catch(e){}
    lib = null; throw new Error('No se pudo bajar el motor 3D. Revise la señal e intente otra vez.');
  })();
}

// ---------- Mapa de día y de noche ----------
const PAL = {
  day: {bg: '#e9e6df', park: '#b9d8a0', water: '#8fc3ea', road: '#8f959d', main: '#7d838c', edge: '#d8d5cd', path: '#d9cfbd', b: ['#d9cdbb', '#cdbfae', '#e2d8c9', '#c8b6a4', '#d6c3b4'], tall: '#b9c6d2', txt: '#2b2f36', halo: '#ffffff', sky: '#5aa9ea', hor: '#dbeaf5'},
  night: {bg: '#141a24', park: '#16301f', water: '#0f2c49', road: '#39414e', main: '#4b5361', edge: '#222a36', path: '#262f3c', b: ['#2a3446', '#303a4d', '#263043', '#343f55', '#2d3850'], tall: '#46587a', txt: '#e6edf3', halo: '#0d1117', sky: '#070b16', hor: '#33415f'}
};
const wide = m => ['interpolate', ['exponential', 2], ['zoom'], 13, Math.max(0.6, m / 9.53), 22, m / 0.0186]; // ancho en metros de verdad
const SKETCH = ['verde', 'parque', 'cancha', 'agua', 'cano', 'anden', 'b1', 'b2', 'b3', 'v1', 'v2', 'v3', 'edificios'];
function style(p){
  const S = {source: 'omt'}, road = ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], true, false], mid = ['match', ['get', 'class'], ['secondary', 'tertiary'], true, false], min = ['match', ['get', 'class'], ['minor', 'service', 'busway'], true, false];
  const line = (id, f, m, c) => ({id, type: 'line', ...S, 'source-layer': 'transportation', filter: ['all', ['==', ['geometry-type'], 'LineString'], f], layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': c, 'line-width': wide(m)}});
  return {version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {omt: {type: 'vector', url: 'https://tiles.openfreemap.org/planet'}, foto: {type: 'raster', tiles: [Ciudad3D.foto], tileSize: 256, minzoom: 11, maxzoom: 17, attribution: Ciudad3D.credito}},
    sky: {'sky-color': p.sky, 'horizon-color': p.hor, 'fog-color': p.hor, 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.6, 'atmosphere-blend': 0},
    light: {anchor: 'map', position: [1.3, 210, 40], intensity: 0.38},
    layers: [
      {id: 'bg', type: 'background', paint: {'background-color': p.bg}},
      {id: 'foto', type: 'raster', source: 'foto', layout: {visibility: 'none'}, paint: {'raster-fade-duration': 0}},
      {id: 'verde', type: 'fill', ...S, 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false], paint: {'fill-color': p.park}},
      {id: 'parque', type: 'fill', ...S, 'source-layer': 'park', paint: {'fill-color': p.park}},
      {id: 'cancha', type: 'fill', ...S, 'source-layer': 'landuse', filter: ['match', ['get', 'class'], ['pitch', 'cemetery'], true, false], paint: {'fill-color': p.park}},
      {id: 'agua', type: 'fill', ...S, 'source-layer': 'water', paint: {'fill-color': p.water}},
      {id: 'cano', type: 'line', ...S, 'source-layer': 'waterway', paint: {'line-color': p.water, 'line-width': wide(5)}},
      line('anden', ['match', ['get', 'class'], ['path', 'pedestrian'], true, false], 2.5, p.path),
      line('b1', min, 10, p.edge), line('b2', mid, 15, p.edge), line('b3', road, 17, p.edge),
      line('v1', min, 7, p.road), line('v2', mid, 11.5, p.road), line('v3', road, 13.5, p.main),
      {id: 'edificios', type: 'fill-extrusion', ...S, 'source-layer': 'building', minzoom: 13.5, filter: ['!', ['has', 'hide_3d']], paint: {
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-vertical-gradient': true,
        'fill-extrusion-color': ['case', ['>', ['coalesce', ['get', 'render_height'], 5], 30], p.tall, ['match', ['%', ['to-number', ['id'], 0], 5], 0, p.b[0], 1, p.b[1], 2, p.b[2], 3, p.b[3], p.b[4]]]}},
      {id: 'calles', type: 'symbol', ...S, 'source-layer': 'transportation_name', minzoom: 14, layout: {'symbol-placement': 'line', 'symbol-spacing': 420, 'text-field': ['coalesce', ['get', 'name'], ['get', 'ref'], ''], 'text-font': ['Noto Sans Regular'], 'text-size': 13}, paint: {'text-color': p.txt, 'text-halo-color': p.halo, 'text-halo-width': 1.6}}
    ]};
}

// ---------- Buses en 3D (cajas en metros: x = derecha, y = adelante, z = arriba) ----------
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
function boxes(list){
  const v = [];
  for (const [x0, x1, y0, y1, z0, z1, c, glow] of list){
    const C = hex(c), g = glow ? 1 : 0;
    const q = (n, a, b, d, e) => { for (const p of [a, b, d, a, d, e]) v.push(...p, ...n, ...C, g); };
    q([0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    q([0, 1, 0], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
    q([0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    q([1, 0, 0], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    q([-1, 0, 0], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]);
  }
  return new Float32Array(v);
}
// len = largo; front/back = si lleva cabina o cola; stripe = franja de otro color
function body(len, col, {front = true, back = true, stripe, night}){
  const h = len / 2, W = 1.3, glass = night ? '#ffe9a8' : '#24323f', L = [];
  L.push([-W - .5, W + .5, -h - .4, h + .4, .02, .05, night ? '#080b10' : '#5b6067']); // sombra
  for (const y of [-h * .62, h * .62]) for (const s of [-1, 1]) L.push([s < 0 ? -W - .06 : W - .3, s < 0 ? -W + .3 : W + .06, y - .5, y + .5, .05, 1.05, '#17191c']);
  L.push([-W, W, -h, h, .4, 1.35, col], [-W + .05, W - .05, -h + .05, h - .05, 1.35, 2.45, glass, night]);
  for (let y = -h; y <= h - .1; y += (2 * h - .18) / Math.max(3, Math.round(len / 1.9))) L.push([-W, W, y, y + .18, 1.35, 2.45, col]); // parales
  L.push([-W, W, -h, h, 2.45, 2.95, col], [-W + .25, W - .25, -h + .5, h - .5, 2.95, 3.12, '#f1f3f5']);
  if (stripe) L.push([-W - .02, W + .02, -h - .02, h + .02, .95, 1.22, stripe]);
  if (front){
    L.push([-W + .1, W - .1, h - .02, h + .05, 1.25, 2.5, night ? '#7f98ad' : '#1b2833'], [-.95, .95, h, h + .08, 2.55, 2.9, '#ffb000', 1]);
    for (const s of [-1, 1]) L.push([s * .9 - .22, s * .9 + .22, h, h + .08, .62, .86, '#fffbe0', 1], [s * 1.55 - .12, s * 1.55 + .12, h - .1, h + .15, 1.7, 2.25, '#17191c']);
  }
  if (back) for (const s of [-1, 1]) L.push([s * 1 - .16, s * 1 + .16, -h - .06, -h, .75, 1.15, '#ff3b30', 1]);
  return boxes(L);
}
const SCALE = 1.35; // un poquito más grandes que en la vida real, para que se vean bien en el celular
// Una persona: piernas, camisa y cabeza
function person(shirt, pants, skin){ const L = [[-.3, .3, -.3, .3, .01, .03, '#4a4d50']]; for (const s of [-1, 1]) L.push([s * .1 - .08, s * .1 + .08, -.1, .1, 0, .8, pants], [s * .3 - .055, s * .3 + .055, -.08, .08, .75, 1.38, shirt]); L.push([-.23, .23, -.13, .13, .78, 1.42, shirt], [-.11, .11, -.11, .11, 1.46, 1.72, skin], [-.12, .12, -.13, .08, 1.62, 1.78, '#241a14']); return boxes(L); }
const GENTE = [['#c0392b', '#2c3e50', '#c68e6a'], ['#f1c40f', '#34495e', '#8d5a3a'], ['#2e86c1', '#1c2833', '#d9a47e'], ['#ecf0f1', '#566573', '#b57a55'], ['#27ae60', '#283747', '#c68e6a'], ['#5b2c6f', '#424949', '#e0b08c'], ['#1b2631', '#2e4053', '#a9714b']];
class Buses {
  constructor(night){ this.id = 'buses3d'; this.type = 'custom'; this.renderingMode = '3d'; this.night = night; this.list = []; }
  onAdd(map, gl){
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
    const p = this.p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, 'uniform mat4 u;uniform float sh;attribute vec3 a,n,c;attribute float g;varying vec3 v;void main(){float l=.62+.38*max(0.,dot(n,normalize(vec3(-.35,-.3,.9))));l+=.12*abs(n.x);v=c*mix(l*sh,1.,g);gl_Position=u*vec4(a,1.);}'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec3 v;void main(){gl_FragColor=vec4(v,1.);}'));
    gl.linkProgram(p);
    this.at = ['a', 'n', 'c', 'g'].map(x => gl.getAttribLocation(p, x)); this.um = gl.getUniformLocation(p, 'u'); this.us = gl.getUniformLocation(p, 'sh');
    const mesh = d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); return {b, n: d.length / 10}; };
    const set = n => ({
      Tf: mesh(body(9.2, '#d7261e', {back: false, night: n})), Tb: mesh(body(8.2, '#d7261e', {front: false, night: n})),
      Z: mesh(body(11, '#1f6feb', {night: n})), A: mesh(body(11, '#2ea043', {night: n})), D: mesh(body(12, '#2ea043', {stripe: '#d7261e', night: n})), C: mesh(body(3.4, '#e30613', {night: n}))
    });
    this.sets = [set(false), set(true)]; this.people = GENTE.map(g => mesh(person(...g)));
  }
  onRemove(map, gl){ for (const s of [...this.sets, this.people]) for (const k in s) gl.deleteBuffer(s[k].b); gl.deleteProgram(this.p); }
  render(gl, args){
    const M = args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args;
    gl.useProgram(this.p); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.disable(gl.STENCIL_TEST);
    gl.uniform1f(this.us, this.night ? .72 : 1);
    for (const x of this.list){
      const g = typeof x.k === 'number', m = g ? this.people[x.k] : this.sets[this.night ? 1 : 0][x.k]; if (!m) continue;
      const o = maplibregl.MercatorCoordinate.fromLngLat([x.p[1], x.p[0]]), s = o.meterInMercatorCoordinateUnits() * (g ? 1.15 : SCALE), r = x.h * Math.PI / 180, S = Math.sin(r) * s, C = Math.cos(r) * s;
      const T = [C, S, 0, 0, S, -C, 0, 0, 0, 0, s, 0, o.x, o.y, 0, 1], R = new Float32Array(16);
      for (let c = 0; c < 4; c++) for (let w = 0; w < 4; w++){ let t = 0; for (let k = 0; k < 4; k++) t += M[k * 4 + w] * T[c * 4 + k]; R[c * 4 + w] = t; }
      gl.uniformMatrix4fv(this.um, false, R);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
      this.at.forEach((a, i) => { if (a < 0) return; gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, i < 3 ? 3 : 1, gl.FLOAT, false, 40, i * 12); });
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    }
  }
}

// ---------- La pantalla ----------
const css = `#v3{position:fixed;inset:0;z-index:5000;background:#0d1117;color:#fff;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
#v3 .m{position:absolute;inset:0}#v3 .top{position:absolute;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));display:flex;gap:10px;align-items:flex-start;pointer-events:none}
#v3 .card{flex:1;min-width:0;background:rgba(13,17,23,.86);border-radius:16px;padding:10px 14px;font-size:15px;line-height:1.35}
#v3 .tag{display:inline-block;border-radius:8px;padding:1px 9px;font-weight:800;margin-right:6px}#v3 .sub{color:#c3ccd6;font-size:13px;margin-top:3px}
#v3 button{pointer-events:auto;border:0;color:#fff;background:rgba(13,17,23,.86);border-radius:14px;font-size:15px;min-height:46px;padding:0 14px;cursor:pointer}#v3 .x{width:46px;padding:0;font-size:19px;flex:none}
#v3 .col3{display:flex;flex-direction:column;gap:8px}#v3 .col3 button{width:46px;padding:0;font-size:20px;flex:none}#v3 .cams{position:absolute;left:12px;right:12px;bottom:calc(34px + env(safe-area-inset-bottom));display:flex;gap:8px;justify-content:center}#v3 .cams button{flex:1;max-width:150px}#v3 .cams .on{background:#d7261e;font-weight:700}
#v3 .load{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:30px;font-size:17px;background:#0d1117}#v3 .load[hidden]{display:none}#v3 .maplibregl-ctrl-attrib{font-size:10px}`;
let V = null;
const near = (a, b, k) => a + (b - a) * k, turn = (a, b, k) => a + (((b - a + 540) % 360) - 180) * k;
const mpd = 111320, off = (p, e, n) => [p[0] + n / mpd, p[1] + e / (mpd * Math.cos(p[0] * Math.PI / 180))];
const vec = (a, b) => [(b[1] - a[1]) * mpd * Math.cos(a[0] * Math.PI / 180), (b[0] - a[0]) * mpd]; // metros este, norte
const headOf = (d, a, A) => { const q = vec(A.pointAt(d, a - 5), A.pointAt(d, a + 5)); return Math.hypot(...q) < .5 ? null : Math.atan2(q[0], q[1]) * 180 / Math.PI; };

function close(){
  if (!V) return; const v = V; V = null;
  cancelAnimationFrame(v.raf); clearInterval(v.hud); removeEventListener('popstate', close); document.removeEventListener('visibilitychange', v.vis);
  try { v.lock && v.lock.release(); } catch(e){}
  try { v.map && v.map.remove(); } catch(e){}
  v.el.remove(); if (history.state && history.state.v3) history.back();
  v.api.onClose();
}
async function open(api, id){
  if (V) close();
  if (!document.getElementById('v3css')) document.head.append(Object.assign(document.createElement('style'), {id: 'v3css', textContent: css}));
  const el = document.createElement('div'); el.id = 'v3';
  el.innerHTML = '<div class="m"></div><div class="top"><div class="card"></div><div class="col3"><button class="x" aria-label="Cerrar la vista 3D">✕</button><button class="sv" aria-label="Ver fotos reales de esta calle en Google Street View">📷</button><button class="md" aria-label="Cambiar entre ciudad real y dibujo">🗺️</button></div></div><div class="cams"><button data-c="atras" class="on">🎥 Detrás</button><button data-c="chofer">🧑‍✈️ Conductor</button><button data-c="dron">🚁 Dron</button></div><div class="load"><div>🎥<br>Preparando la ciudad en 3D…</div></div>';
  document.body.append(el);
  const night = !document.body.classList.contains('day'), v = V = {el, api, id, cam: 'atras', yaw: 0, zoom: 1, tilt: 0, st: new Map(), night, bus: api.get(id), t: 0, orbit: 0};
  const q = s => el.querySelector(s), fail = t => { q('.load').hidden = false; q('.load').firstChild.textContent = '⚠ ' + t; q('.top').style.zIndex = 2; };
  v.real = localStorage.getItem('v3modo') !== 'dibujo';
  q('.md').onclick = () => { v.real = !v.real; try { localStorage.setItem('v3modo', v.real ? 'real' : 'dibujo'); } catch(e){} mode(v); };
  q('.sv').onclick = () => { const p = v.pos || [v.bus.lat, v.bus.lon], s = v.st.get(v.id); window.open('https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + p.map(x => x.toFixed(6)).join(',') + '&heading=' + Math.round(((s ? s.h : 0) % 360 + 360) % 360), '_blank', 'noopener'); };
  q('.x').onclick = close; history.pushState({v3: 1}, ''); addEventListener('popstate', close);
  q('.cams').onclick = e => { const b = e.target.closest('[data-c]'); if (!b) return; v.cam = b.dataset.c; v.yaw = v.tilt = 0; v.zoom = 1; v.from = null; for (const x of q('.cams').children) x.classList.toggle('on', x === b); };
  v.vis = () => { v.t = 0; if (!document.hidden && V === v) wake(v); }; document.addEventListener('visibilitychange', v.vis); wake(v);
  hud(v); v.hud = setInterval(() => hud(v), 500);
  try {
    await Promise.all([engine(), window.Ciudad3D || put('script', {src: 'ciudad3d.js'}), api.match([v.bus])]);
    if (V !== v) return;
    const P = PAL[night ? 'night' : 'day'], b = v.bus;
    const map = v.map = new maplibregl.Map({container: q('.m'), style: style(P), center: [b.lon, b.lat], zoom: 17, pitch: 60, maxPitch: 85, maxZoom: 24, interactive: false, pixelRatio: Math.min(devicePixelRatio || 1, 1.6), fadeDuration: 0, attributionControl: {compact: true}, canvasContextAttributes: {antialias: true}});
    window.__v3map = map;
    map.on('error', () => {}); // una teja que no baje no daña la vista
    await new Promise((ok, no) => { map.once('style.load', ok); setTimeout(() => no(new Error('El mapa 3D no cargó. Revise la señal e intente otra vez.')), 25000); });
    if (V !== v) return;
    v.layer = new Buses(night); v.city = new Ciudad3D.City(() => note(v)); map.addLayer(v.city.ground, 'edificios');
    if (b.m){
      const d = b.m.d, c = api.info(b).color, gj = f => ({type: 'geojson', data: {type: 'FeatureCollection', features: f}});
      map.addSource('ruta', gj([{type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: d.s.map(p => [p[1], p[0]])}}]));
      map.addLayer({id: 'ruta', type: 'line', source: 'ruta', layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': c, 'line-opacity': .75, 'line-width': wide(1.6)}}, 'edificios');
      map.addSource('paradas', gj(api.stops(d).map(s => ({type: 'Feature', properties: {n: s[1]}, geometry: {type: 'Point', coordinates: [s[3], s[2]]}}))));
      map.addLayer({id: 'paradas', type: 'circle', source: 'paradas', paint: {'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 15, 2, 20, 34], 'circle-color': '#ffd54a', 'circle-stroke-color': '#1b1f24', 'circle-stroke-width': 2, 'circle-pitch-alignment': 'map'}}, 'edificios');
    }
    map.addLayer(v.city.solid); map.addLayer(v.layer);
    v.stops = b.m ? api.stops(b.m.d) : []; if (v.city.bad) v.real = false; mode(v);
    if (b.m) map.addLayer({id: 'nombres', type: 'symbol', source: 'paradas', minzoom: 14, layout: {'text-field': ['concat', '🚏 ', ['get', 'n']], 'text-font': ['Noto Sans Regular'], 'text-size': 14, 'text-offset': [0, -1.6], 'text-anchor': 'bottom', 'text-max-width': 12}, paint: {'text-color': '#1b1f24', 'text-halo-color': '#ffd54a', 'text-halo-width': 2.5}});
    touch(v); v.raf = requestAnimationFrame(t => frame(v, t));
    await Promise.race([new Promise(ok => map.once('idle', ok)), new Promise(ok => setTimeout(ok, 5000))]);
    if (V === v) q('.load').hidden = true;
  } catch(e){ if (V === v) fail(/webgl/i.test(e.message || '') ? 'Este celular o navegador no permite gráficos 3D.' : e.message || 'No se pudo abrir la vista 3D.'); }
}
// 🌎 Ciudad real (foto aérea, edificios y árboles) o 🗺️ dibujo sencillo, que gasta menos datos
function mode(v){
  const m = v.map; if (!m || !v.layer) return; const P = PAL[v.real || !v.night ? 'day' : 'night'];
  for (const l of SKETCH) m.setLayoutProperty(l, 'visibility', v.real ? 'none' : 'visible');
  m.setLayoutProperty('foto', 'visibility', v.real ? 'visible' : 'none');
  m.setPaintProperty('bg', 'background-color', v.real ? '#8b9478' : P.bg); m.setSky({'sky-color': P.sky, 'horizon-color': P.hor, 'fog-color': P.hor, 'sky-horizon-blend': .7, 'horizon-fog-blend': .6, 'fog-ground-blend': .6, 'atmosphere-blend': 0});
  m.setPaintProperty('calles', 'text-color', P.txt); m.setPaintProperty('calles', 'text-halo-color', P.halo);
  if (m.getLayer('ruta')){ m.setPaintProperty('ruta', 'line-opacity', v.real ? .42 : .75); m.setPaintProperty('ruta', 'line-width', wide(v.real ? 1 : 1.6)); }
  v.city.on = v.real; v.layer.night = v.night && !v.real; v.oT = 0;
  v.el.querySelector('.md').textContent = v.real ? '🗺️' : '🌎'; note(v);
}
function note(v){ const c = v.city; v.msg = !v.real ? '' : c.good ? ([...c.ch.values()].some(x => !x.solid && x.d < 260) ? '🏗️ Levantando edificios…' : '') : c.fail > 3 ? '⚠ La foto de la ciudad no carga; toque 🗺️ para ver el dibujo' : '🌎 Bajando la foto de la ciudad…'; }
// Gente en los paraderos: es ambientación (nadie publica dónde está la gente), pero parada en los paraderos de verdad
function people(v, out){
  for (const s of v.stops || []){
    const c = vec(v.pos, [s[2], s[3]]); if (Math.hypot(...c) > 320) continue;
    const id = +s[0] || 7, n = 3 + id % 5, h = ((v.st.get(v.id) || {}).h || 0), sp = s.ph ??= h, r = sp * Math.PI / 180;
    for (let i = 0; i < n; i++){
      const q = Math.sin(id * 1.7 + i * 12.9) * .5 + .5, k = (id + i * 3) % GENTE.length;
      if (i < n - 2){ const a = (i - (n - 3) / 2) * 1.1, b = q * 1.2; out.push({k, p: off([s[2], s[3]], Math.sin(r) * a + Math.cos(r) * b, Math.cos(r) * a - Math.sin(r) * b), h: sp - 90 + q * 60 - 30}); }
      else { const T = 36 + q * 20, t = (v.now / 1000 + q * 50) % (2 * T), go = t < T, a = ((go ? t : 2 * T - t) - T / 2) * 1.25, b = 1.8 + q; out.push({k, p: off([s[2], s[3]], Math.sin(r) * a + Math.cos(r) * b, Math.cos(r) * a - Math.sin(r) * b), h: go ? sp : sp + 180}); }
    }
  }
}
async function wake(v){ try { const l = await navigator.wakeLock.request('screen'); if (V === v) v.lock = l; else l.release(); } catch(e){} } // que no se apague la pantalla
// Un dedo: girar alrededor del bus. Dos dedos: acercar o alejar.
function touch(v){
  const P = new Map(), m = v.el.querySelector('.m'); let gap = 0;
  m.onpointerdown = e => { P.set(e.pointerId, [e.clientX, e.clientY]); gap = 0; try { m.setPointerCapture(e.pointerId); } catch(x){} };
  m.onpointerup = m.onpointercancel = e => { P.delete(e.pointerId); gap = 0; };
  m.onpointermove = e => {
    const o = P.get(e.pointerId); if (!o) return; const n = [e.clientX, e.clientY]; P.set(e.pointerId, n);
    if (P.size === 1){ v.yaw += (n[0] - o[0]) * .4; v.tilt = Math.max(-1, Math.min(1.6, v.tilt + (n[1] - o[1]) * .006)); }
    else if (P.size === 2){ const [a, b] = [...P.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) v.zoom = Math.max(.45, Math.min(4, v.zoom * gap / g)); gap = g; }
  };
  m.onwheel = e => { v.zoom = Math.max(.45, Math.min(4, v.zoom * (e.deltaY > 0 ? 1.12 : .89))); };
}
// Mueve un bus suavemente por su ruta. El dato real llega cada tanto; entre uno y otro avanza a la velocidad que traía.
function step(v, b, dt){
  const A = v.api, id = b.id || b.plate; let s = v.st.get(id);
  if (b.m){
    const d = b.m.d, ta = A.along(b);
    if (!s || s.d !== d || Math.abs(ta - s.a) > 900) v.st.set(id, s = {d, a: ta, v: b.speed || 0, h: headOf(d, ta, A) ?? b.head ?? 0});
    const gap = ta - s.a, want = Math.max(0, Math.min(24, gap / 6)); // va cerrando la distancia con el dato real, sin saltos ni reversa
    s.v = near(s.v, want, 1 - Math.exp(-dt * 1.2)); s.a += s.v * dt;
    const h = headOf(d, s.a, A); if (h != null) s.h = turn(s.h, h, 1 - Math.exp(-dt * 5));
    s.p = A.pointAt(d, s.a);
  } else {
    const tg = [b.lat, b.lon]; if (!s || s.d) v.st.set(id, s = {p: tg, h: b.head || 0, v: 0});
    s.p = Math.hypot(...vec(s.p, tg)) > 400 ? tg : [near(s.p[0], tg[0], 1 - Math.exp(-dt / 2)), near(s.p[1], tg[1], 1 - Math.exp(-dt / 2))]; s.h = turn(s.h, b.head || 0, 1 - Math.exp(-dt * 2));
  }
  s.seen = v.now; return s;
}
function parts(v, b, s, out){
  const k = v.api.type(b);
  if (k !== 'T'){ out.push({k, p: s.p, h: s.h}); return; }
  // articulado: el vagón de atrás va por la curva, no derecho
  const g = 9 * SCALE; let p, h;
  if (s.d && s.a > g){ p = v.api.pointAt(s.d, s.a - g); h = headOf(s.d, s.a - g, v.api) ?? s.h; } else { const r = s.h * Math.PI / 180; p = off(s.p, -Math.sin(r) * g, -Math.cos(r) * g); h = s.h; }
  out.push({k: 'Tf', p: s.p, h: s.h}, {k: 'Tb', p, h});
}
function frame(v, t){
  if (V !== v) return;
  v.raf = requestAnimationFrame(x => frame(v, x));
  if (document.hidden) return;
  const dt = v.t ? Math.min(.1, (t - v.t) / 1000) : .016; if (v.t){ v.ms = near(v.ms || 16, t - v.t, .04); } v.t = t; v.now = t;
  if (v.ms > 45 && !v.low && (v.n = (v.n || 0) + 1) > 90){ v.low = true; v.map.setPixelRatio(1); } // celular lento: baja un poco la nitidez para que no se trabe
  const A = v.api, b = v.bus = A.get(v.id) || v.bus, s = step(v, b, dt), out = [];
  v.pos = s.p; A.setPos(s.p);
  if (v.cam !== 'chofer') parts(v, b, s, out);
  for (const o of v.others || []) { const x = step(v, o, dt); if (Math.hypot(...vec(s.p, x.p)) < 1200) parts(v, o, x, out); }
  if (v.real) people(v, out);
  v.layer.list = out;
  // Cámara
  let from, to = s.p, hgt; const r = s.h * Math.PI / 180, fwd = m => s.d ? A.pointAt(s.d, s.a + m) : off(s.p, Math.sin(r) * m, Math.cos(r) * m);
  if (v.cam === 'chofer'){ const z = (s.h + v.yaw) * Math.PI / 180; from = fwd(6); hgt = 4.6; to = off(from, Math.sin(z) * 42, Math.cos(z) * 42); }
  else {
    if (v.cam === 'dron') v.orbit += dt * 5;
    const dist = (v.cam === 'dron' ? 68 : A.type(b) === 'T' ? 58 : 48) * v.zoom, y = (v.yaw + (v.cam === 'dron' ? v.orbit + 180 : 0)) * Math.PI / 180;
    let q = v.cam === 'dron' ? [Math.sin(y) * dist, Math.cos(y) * dist] : (() => { const w = s.d && s.a > dist && Math.hypot(...vec(s.p, fwd(-dist))) > dist * .6 ? vec(s.p, fwd(-dist)) : [-Math.sin(r) * dist, -Math.cos(r) * dist]; // por la misma calle, para no meterse en los edificios
      return [w[0] * Math.cos(y) + w[1] * Math.sin(y), w[1] * Math.cos(y) - w[0] * Math.sin(y)]; })();
    from = off(s.p, ...q); hgt = (v.cam === 'dron' ? 115 : 21) * v.zoom * (1 + v.tilt * .6);
    if (v.cam === 'atras' && Math.abs(v.yaw) < 60) to = off(s.p, -q[0] * .85, -q[1] * .85);
  }
  // la cámara se mueve con un pequeño retraso, como en los videojuegos
  const e = vec(s.p, from), g = vec(s.p, to), k = v.from ? 1 - Math.exp(-dt * 3.5) : 1;
  if (!v.from) v.from = {e, g, hgt};
  const F = v.from; F.e = [near(F.e[0], e[0], k), near(F.e[1], e[1], k)]; F.g = [near(F.g[0], g[0], k), near(F.g[1], g[1], k)]; F.hgt = near(F.hgt, hgt, k);
  const a = off(s.p, ...F.e), z = off(s.p, ...F.g);
  const c = v.map.calculateCameraOptionsFromTo(new maplibregl.LngLat(a[1], a[0]), F.hgt, new maplibregl.LngLat(z[1], z[0]), 0);
  c.pitch = Math.min(85, c.pitch); v.map.jumpTo(c);
}
function hud(v){
  const A = v.api, b = v.bus = A.get(v.id) || v.bus, i = A.info(b), s = v.st.get(v.id), n = A.next(b, s && s.d ? s.a : null), e = A.esc;
  const age = b.ts ? Date.now() / 1000 - b.ts : 0, km = Math.round((s ? s.v : b.speed || 0) * 3.6);
  const h = '<span class="tag" style="background:' + e(i.color) + '">' + e(i.short) + '</span><b>' + e(i.long || '') + '</b><div class="sub">' + (n ? '🚏 Próxima: <b>' + e(n.name) + '</b> · ' + e(n.dist) + '<br>' : '') + '⏱ ~' + km + ' km/h · ' + (age > 180 ? '⚠ sin dato nuevo ' : 'dato real de ') + e(A.ago(age)) + (v.msg ? '<br>' + e(v.msg) : '') + '</div>';
  if (h !== v.h) v.el.querySelector('.card').innerHTML = v.h = h;
  if (v.city && v.pos && v.real) v.city.update(v.pos, s ? s.h : 0);
  // los otros buses que se ven alrededor
  if (v.pos && Date.now() - (v.oT || 0) > 2500){
    v.oT = Date.now(); v.others = A.all().filter(x => (x.id || x.plate) !== v.id && Math.hypot(...vec(v.pos, [x.lat, x.lon])) < 900).slice(0, 60);
    A.match(v.others); for (const [k, x] of v.st) if (v.now - x.seen > 20000) v.st.delete(k);
  }
}
return {open, close, isOpen: () => !!V, _v: () => V};
})();
