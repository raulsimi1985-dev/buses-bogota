const OK = ['api.airplanes.live','api.adsb.lol','opendata.adsb.fi','api.adsb.one','opensky-network.org','api.adsbdb.com','gtfs.transmilenio.gov.co'];
function readMsg(b, s, e, cb) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let p = s;
  const vi = () => { let r = 0, m = 1, x; do { x = b[p++]; r += (x & 127) * m; m *= 128; } while (x >= 128); return r; };
  while (p < e) { const k = vi(), f = Math.floor(k / 8), w = k & 7;
    if (w === 0) cb(f, w, vi()); else if (w === 2) { const l = vi(); cb(f, w, [p, p + l]); p += l; }
    else if (w === 5) { cb(f, w, dv.getFloat32(p, true)); p += 4; } else if (w === 1) { cb(f, w, dv.getFloat64(p, true)); p += 8; } else throw new Error('wire'); }
}
const td = new TextDecoder(), str = (b, r) => td.decode(b.subarray(r[0], r[1]));
function buses(b) {
  let ts = 0; const out = [];
  readMsg(b, 0, b.length, (f, w, v) => {
    if (f === 1 && w === 2) readMsg(b, v[0], v[1], (f2, w2, v2) => { if (f2 === 3 && w2 === 0) ts = v2; });
    if (f !== 2 || w !== 2) return;
    const x = {};
    readMsg(b, v[0], v[1], (f2, w2, v2) => {
      if (f2 === 1 && w2 === 2) x.id = str(b, v2);
      if (f2 === 4 && w2 === 2) readMsg(b, v2[0], v2[1], (f3, w3, v3) => {
        if (f3 === 1 && w3 === 2) readMsg(b, v3[0], v3[1], (f4, w4, v4) => { if (f4 === 1 && w4 === 2) x.trip = str(b, v4); if (f4 === 5 && w4 === 2) x.route = str(b, v4); });
        if (f3 === 2 && w3 === 2) readMsg(b, v3[0], v3[1], (f4, w4, v4) => { if (f4 === 1) x.lat = v4; if (f4 === 2) x.lon = v4; });
        if (f3 === 8 && w3 === 2) readMsg(b, v3[0], v3[1], (f4, w4, v4) => { if (f4 === 1 && w4 === 2) x.vid = str(b, v4); if (f4 === 3 && w4 === 2) x.plate = str(b, v4); });
        if (f3 === 7 && w3 === 2) x.stop = str(b, v3);
        if (f3 === 5 && w3 === 0) x.ts = v3;
        if (f3 === 9 && w3 === 0) x.occ = v3;
        if (f3 === 10 && w3 === 0) x.pct = v3;
      });
    });
    if (x.lat && x.lon) out.push(x);
  });
  return {ts, out};
}
// ---------- Notificaciones push (Web Push: RFC 8291 + VAPID RFC 8292) ----------
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a){ o.set(x, p); p += x.length; } return o; };
const te = new TextEncoder();
async function hkdf(salt, ikm, info, len){
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info}, k, len * 8));
}
async function vapidKeys(env){
  let v = await env.ALARMS.get('vapid', 'json');
  if (!v){
    const kp = await crypto.subtle.generateKey({name: 'ECDSA', namedCurve: 'P-256'}, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey));
    v = {jwk, pub}; await env.ALARMS.put('vapid', JSON.stringify(v));
  }
  return v;
}
async function encrypt(sub, payload){
  const uaPub = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth);
  const as = await crypto.subtle.generateKey({name: 'ECDH', namedCurve: 'P-256'}, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, {name: 'ECDH', namedCurve: 'P-256'}, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({name: 'ECDH', public: uaKey}, as.privateKey, 256));
  const ikm = await hkdf(auth, shared, cat(te.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv: nonce}, key, cat(te.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
async function sendPush(env, sub, data){
  const v = await vapidKeys(env);
  const aud = new URL(sub.endpoint).origin;
  const head = b64u(te.encode(JSON.stringify({typ: 'JWT', alg: 'ES256'})));
  const body = b64u(te.encode(JSON.stringify({aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://raulsimi1985-dev.github.io/buses-bogota/'})));
  const pk = await crypto.subtle.importKey('jwk', v.jwk, {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  const sig = b64u(await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, pk, te.encode(head + '.' + body)));
  const r = await fetch(sub.endpoint, {method: 'POST', headers: {'Authorization': 'vapid t=' + head + '.' + body + '.' + sig + ', k=' + v.pub, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'TTL': '300', 'Urgency': 'high'}, body: await encrypt(sub, JSON.stringify(data))});
  return r.status;
}

// ---------- Avisos con la app cerrada: se revisan cada minuto ----------
function lineCum(l){ const c = [0]; for (let i = 1; i < l.length; i++) c.push(c[i - 1] + mdist(l[i - 1], l[i])); return c; }
function mdist(a, b){ const r = Math.PI / 180, x = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) / 2 * r), y = (b[0] - a[0]) * r; return Math.sqrt(x * x + y * y) * 6371000; }
function along(l, c, p){
  const k = Math.cos(p[0] * Math.PI / 180); let best = Infinity, a = 0;
  for (let i = 1; i < l.length; i++){
    const ax = l[i - 1][1] * k, ay = l[i - 1][0], bx = l[i][1] * k, by = l[i][0], px = p[1] * k, py = p[0];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-18;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
    const dd = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
    if (dd < best){ best = dd; a = c[i - 1] + t * (c[i] - c[i - 1]); }
  }
  return {a, off: Math.sqrt(best) * 111320};
}
// Segundos que faltan desde un punto del recorrido hasta el paradero. El celular manda ese tiempo ya calculado
// (trancón, paradas y lo aprendido); si es una app vieja que no lo manda, se usa una velocidad promedio.
function secsLeft(a, route, at){
  const c = a.cums[route], T = a.secs && a.secs[route];
  if (!T || T.length !== c.length) return Math.max(0, c[c.length - 1] - at) / (a.troncal ? 6.5 : 4.2);
  let i = 1; while (i < c.length - 1 && c[i] < at) i++;
  const f = Math.max(0, Math.min(1, (at - c[i - 1]) / ((c[i] - c[i - 1]) || 1)));
  return Math.max(0, T[i - 1] + f * (T[i] - T[i - 1]));
}
async function checkAlarms(env){
  const list = await env.ALARMS.get('alarms', 'json') || [], now = Date.now(), done = new Set();
  for (const a of list) if (a.until <= now) done.add(a.id + a.until);
  const on = list.filter(a => a.until > now);
  if (on.length){
    const r = await fetch('https://gtfs.transmilenio.gov.co/positions.pb');
    if (r.ok){
      const f = buses(new Uint8Array(await r.arrayBuffer()));
      // Dónde estaba cada bus en la revisión anterior: así se sabe si va más lento o más rápido de lo calculado
      const old = await env.ALARMS.get('antes', 'json') || {t: 0, b: {}}, prev = now - old.t < 8 * 60000 ? old.b : {}, seen = {};
      for (const a of on){
        const near = []; let real = 0, plan = 0;
        for (const b of f.out){
          const L = a.lines[b.route]; if (!L) continue;
          const id = b.id || b.plate;
          if (b.ts && now / 1000 - b.ts > 300) continue;
          const c = a.cums[b.route], p = along(L, c, [b.lat, b.lon]);
          if (p.off > 100) continue;
          seen[id] = [b.lat, b.lon, b.ts || 0];
          let quiet = false;
          const o = prev[id];
          if (o && b.ts > o[2] + 30){
            const q = along(L, c, o);
            if (q.off <= 100){
              if (p.a < q.a - 150) continue; // va de para atrás en la línea: es el sentido contrario
              const want = secsLeft(a, b.route, q.a) - secsLeft(a, b.route, p.a);
              if (p.a < c[c.length - 1] - 30){ real += b.ts - o[2]; plan += want; }
              quiet = p.a - q.a < 25;
            }
          }
          if (a.bus && id !== a.bus) continue; // aviso de un bus específico
          if (c[c.length - 1] - p.a < 1 && mdist([b.lat, b.lon], L[L.length - 1]) > 60) continue; // ya pasó el paradero
          near.push({s: secsLeft(a, b.route, p.a), age: b.ts && !quiet ? Math.min(45, Math.max(0, now / 1000 - b.ts)) : 0});
        }
        // Trancón en vivo: con al menos 3 minutos de recorrido observado se corrige la mitad de la diferencia
        const k = real >= 180 ? 0.5 + 0.5 * Math.max(0.6, Math.min(2, real / Math.max(plan, 1))) : 1;
        let mins = near.map(x => Math.max(0, x.s * k - x.age) / 60).sort((x, y) => x - y);
        if (a.kind === 'salir') mins = mins.filter(m => m >= a.walk - 1); // el que ya no alcanza no cuenta: se espera el siguiente
        const eta = mins.length ? mins[0] : null;
        if (eta == null) continue;
        let title = '', body = '';
        if (a.kind === 'bus' && eta <= a.thr + 0.5){ title = '🚌 ¡Ya viene su ' + a.label + '!'; body = 'Llega a ' + a.stop + ' en unos ' + Math.max(1, Math.round(eta)) + ' min.'; }
        if (a.kind === 'salir' && eta - a.walk <= 1.5){ title = '⏰ ¡Salga ya!'; body = 'El ' + a.label + ' pasa por ' + a.stop + ' en unos ' + Math.round(eta) + ' min y usted tarda ' + Math.round(a.walk) + ' caminando.'; }
        if (title){ try { await sendPush(env, a.sub, {title, body, tag: 'cuenta-' + a.id}); } catch (e) {} done.add(a.id + a.until); continue; }
        // ⏳ cuenta regresiva: se actualiza cada minuto en silencio (la misma notificación)
        const left = a.kind === 'salir' ? eta - a.walk : eta;
        if (left <= 20){
          const t = a.kind === 'salir' ? '⏳ Salga en ' + Math.max(1, Math.round(left)) + ' min' : '⏳ ' + a.label + ' llega en ' + Math.max(1, Math.round(eta)) + ' min';
          try { await sendPush(env, a.sub, {title: t, body: (a.kind === 'salir' ? 'El ' + a.label + ' pasa por ' : 'A ') + a.stop, tag: 'cuenta-' + a.id, silent: true}); } catch (e) {}
        }
      }
      // Cada 2 minutos y solo si hay avisos puestos: el plan gratis deja guardar 1.000 veces al día
      if (now - old.t > 110000 && Object.keys(seen).length) try { await env.ALARMS.put('antes', JSON.stringify({t: now, b: seen})); } catch (e) {}
    }
  }
  if (done.size){ // se vuelve a leer, por si mientras tanto llegó un aviso nuevo
    const cur = await env.ALARMS.get('alarms', 'json') || [];
    await env.ALARMS.put('alarms', JSON.stringify(cur.filter(a => !done.has(a.id + a.until))));
  }
}
// Retrasos: del archivo de toda la ciudad se dejan solo los viajes de las rutas pedidas, sin leer lo demás
function onlyRoutes(b, want){
  const parts = [], vi = p => { let r = 0, m = 1, x; do { x = b[p++]; r += (x & 127) * m; m *= 128; } while (x >= 128); return [r, p]; };
  const skip = (p, w) => { if (w === 0) return vi(p)[1]; if (w === 1) return p + 8; if (w === 5) return p + 4; if (w === 2){ const [l, q] = vi(p); return q + l; } throw new Error('wire'); };
  const find = (s, e, f) => { let p = s; while (p < e){ const [k, q] = vi(p); if (k === f * 8 + 2){ const [l, t] = vi(q); return [t, t + l]; } p = skip(q, k & 7); } return null; };
  let p = 0;
  while (p < b.length){
    const s = p, [k, q] = vi(p); p = skip(q, k & 7);
    if (k !== 18){ parts.push(b.subarray(s, p)); continue; } // encabezado
    const [, t] = vi(q), u = find(t, p, 3), tr = u && find(u[0], u[1], 1), rt = tr && find(tr[0], tr[1], 5);
    if (tr && (!rt || want.has(str(b, rt)))) parts.push(b.subarray(s, p));
  }
  return cat(...parts);
}
async function saveAlarm(env, a){
  let list = await env.ALARMS.get('alarms', 'json') || [];
  list = list.filter(x => x.id !== a.id && x.until > Date.now());
  if (a.lines){ a.cums = {}; for (const r in a.lines) a.cums[r] = lineCum(a.lines[r]); list.push(a); }
  if (list.length > 200) list = list.slice(-200);
  await env.ALARMS.put('alarms', JSON.stringify(list));
}

export default {
  async scheduled(event, env, ctx) { if (env.ALARMS) ctx.waitUntil(checkAlarms(env)); },
  async fetch(req, env) {
    const q = new URL(req.url).searchParams;
    const H = {'Access-Control-Allow-Origin':'*','Content-Type':'application/json','Cache-Control':'no-store'};
    const out = (o, s=200) => new Response(JSON.stringify(o), {status:s, headers:H});
    const get = async url => { const r = await fetch(url, {headers:{'User-Agent':'Mozilla/5.0 radar-raul','Accept':'application/json'}}); if (!r.ok) throw new Error('HTTP '+r.status); return r.json(); };
    if (req.method === 'OPTIONS') return new Response(null, {headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST','Access-Control-Allow-Headers':'Content-Type'}});
    try {
      if (q.get('vapid')) { if (!env.ALARMS) return out({error:'falta ALARMS'}, 500); return out({key:(await vapidKeys(env)).pub}); }
      if (q.get('alarm') && req.method === 'POST') { if (!env.ALARMS) return out({error:'falta ALARMS'}, 500); const a = await req.json(); await saveAlarm(env, a); return out({ok:true}); }
      if (q.get('test') && req.method === 'POST') { const a = await req.json(); return out({status: await sendPush(env, a.sub, {title:'🚌 Buses Bogotá', body:'¡Listo! Los avisos con la app cerrada funcionan.'})}); }
      // ¿Qué tan lleno va? Reportes de los usuarios (duran 15 min)
      if (q.get('lleno')) {
        if (!env.ALARMS) return out({error:'falta ALARMS'}, 500);
        let r = await env.ALARMS.get('lleno', 'json') || {};
        const now = Date.now();
        for (const k in r) if (now - r[k][1] > 15 * 60000) delete r[k];
        if (req.method === 'POST') {
          const a = await req.json(), n = Math.max(0, Math.min(2, Math.round(+a.n || 0))), id = String(a.id || '').slice(0, 40);
          if (id) {
            const old = r[id], recent = old && now - old[1] < 15 * 60000;
            // si ya había reporte, se promedia con el nuevo (redondeando hacia lo más lleno)
            r[id] = recent ? [Math.round((old[0] * old[2] + n) / (old[2] + 1) + 0.01), now, old[2] + 1] : [n, now, 1];
            await env.ALARMS.put('lleno', JSON.stringify(r));
          }
        }
        return out({r});
      }
      if (q.get('viajes')) {
        const want = new Set((q.get('routes') || '').split(',').filter(Boolean).slice(0, 100));
        const r = await fetch('https://gtfs.transmilenio.gov.co/tripupdates.pb', {cf:{cacheTtl:60, cacheEverything:true}});
        if (!r.ok) return out({error:'HTTP '+r.status}, 502);
        let b = new Uint8Array(await r.arrayBuffer());
        if (b[0] === 0x1f && b[1] === 0x8b) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        return new Response(onlyRoutes(b, want), {headers:{'Access-Control-Allow-Origin':'*','Content-Type':'application/octet-stream','Cache-Control':'no-store'}});
      }
      if (q.get('tm')) {
        const r = await fetch('https://gtfs.transmilenio.gov.co/positions.pb', {cf:{cacheTtl:10, cacheEverything:true}});
        if (!r.ok) return out({error:'HTTP '+r.status}, 502);
        const f = buses(new Uint8Array(await r.arrayBuffer()));
        const box = q.get('box') ? q.get('box').split(',').map(Number) : null, rs = q.get('routes') ? q.get('routes').split(',') : null;
        const b = f.out.filter(x => (!rs || rs.includes(x.route)) && (!box || (x.lat >= box[0] && x.lon >= box[1] && x.lat <= box[2] && x.lon <= box[3])))
          .map(x => [x.route || '', Math.round(x.lat * 1e5) / 1e5, Math.round(x.lon * 1e5) / 1e5, x.plate || '', x.stop || '', x.ts || 0, x.id || '', x.trip || '', x.vid || '', x.occ ?? null, x.pct ?? null]);
        return out({v:3, ts:f.ts, total:f.out.length, b});
      }
      const u = q.get('u');
      if (u) {
        if (!OK.includes(new URL(u).hostname)) return out({error:'no permitido'}, 403);
        const r = await fetch(u, {headers:{'User-Agent':'Mozilla/5.0 radar-raul'}, cf:{cacheTtl:10, cacheEverything:true}});
        return new Response(r.body, {status:r.status, headers:{'Access-Control-Allow-Origin':'*','Content-Type':r.headers.get('Content-Type')||'application/octet-stream','Cache-Control':'no-store'}});
      }
      if (q.get('ruta')) return out(await get('https://api.adsbdb.com/v0/callsign/' + encodeURIComponent(q.get('ruta'))));
      const la = (+q.get('lat')).toFixed(4), lo = (+q.get('lon')).toFixed(4), nm = Math.max(5, Math.min(250, +q.get('nm') || 43));
      const src = [['airplanes.live',`https://api.airplanes.live/v2/point/${la}/${lo}/${nm}`],['adsb.lol',`https://api.adsb.lol/v2/point/${la}/${lo}/${nm}`],['adsb.fi',`https://opendata.adsb.fi/api/v2/lat/${la}/lon/${lo}/dist/${nm}`],['adsb.one',`https://api.adsb.one/v2/point/${la}/${lo}/${nm}`]];
      const res = await Promise.allSettled(src.map(s => get(s[1])));
      const m = {}, fuentes = [], errores = [];
      res.forEach((r, i) => {
        if (r.status !== 'fulfilled') { errores.push(src[i][0] + ': ' + r.reason.message); return; }
        const L = r.value.ac || r.value.aircraft || []; fuentes.push(src[i][0] + ' ' + L.length);
        for (const a of L) { if (a.lat == null || !a.hex) continue; const h = a.hex.toLowerCase().replace('~',''); const s = a.seen_pos ?? a.seen ?? 0;
          if (!m[h] || s < m[h].seen_pos) m[h] = {...m[h], ...a, hex:h, seen_pos:s, flight:a.flight || m[h]?.flight, r:a.r || m[h]?.r, t:a.t || m[h]?.t}; }
      });
      return out({now:Date.now(), ac:Object.values(m), fuentes, errores});
    } catch (e) { return out({error:String(e)}, 502); }
  }
};
