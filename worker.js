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
      });
    });
    if (x.lat && x.lon) out.push(x);
  });
  return {ts, out};
}
export default {
  async fetch(req) {
    const q = new URL(req.url).searchParams;
    const H = {'Access-Control-Allow-Origin':'*','Content-Type':'application/json','Cache-Control':'no-store'};
    const out = (o, s=200) => new Response(JSON.stringify(o), {status:s, headers:H});
    const get = async url => { const r = await fetch(url, {headers:{'User-Agent':'Mozilla/5.0 radar-raul','Accept':'application/json'}}); if (!r.ok) throw new Error('HTTP '+r.status); return r.json(); };
    try {
      if (q.get('tm')) {
        const r = await fetch('https://gtfs.transmilenio.gov.co/positions.pb', {cf:{cacheTtl:10, cacheEverything:true}});
        if (!r.ok) return out({error:'HTTP '+r.status}, 502);
        const f = buses(new Uint8Array(await r.arrayBuffer()));
        const box = q.get('box') ? q.get('box').split(',').map(Number) : null, rs = q.get('routes') ? q.get('routes').split(',') : null;
        const b = f.out.filter(x => (!rs || rs.includes(x.route)) && (!box || (x.lat >= box[0] && x.lon >= box[1] && x.lat <= box[2] && x.lon <= box[3])))
          .map(x => [x.route || '', Math.round(x.lat * 1e5) / 1e5, Math.round(x.lon * 1e5) / 1e5, x.plate || '', x.stop || '', x.ts || 0, x.id || '', x.trip || '', x.vid || '']);
        return out({ts:f.ts, total:f.out.length, b});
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
