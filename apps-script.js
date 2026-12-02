// Intermediario en Google Apps Script (script.google.com).
// Trae las posiciones de TransMilenio y devuelve solo los buses pedidos,
// para que la app gaste pocos datos.
function doGet(e) {
  var q = (e && e.parameter) || {};
  var raw = UrlFetchApp.fetch('https://gtfs.transmilenio.gov.co/positions.pb', {muteHttpExceptions: true}).getContent();
  var b = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) b[i] = raw[i] & 255;
  var feed = decodeFeed(b);
  var box = q.box ? q.box.split(',').map(Number) : null;
  var routes = q.routes ? q.routes.split(',') : null;
  var out = [];
  feed.buses.forEach(function (x) {
    if (routes && routes.indexOf(x.route) < 0) return;
    if (box && (x.lat < box[0] || x.lon < box[1] || x.lat > box[2] || x.lon > box[3])) return;
    out.push([x.route || '', Math.round(x.lat * 1e5) / 1e5, Math.round(x.lon * 1e5) / 1e5, x.plate || '', x.stop || '', x.ts || 0, x.id || '']);
  });
  return ContentService.createTextOutput(JSON.stringify({ts: feed.ts, total: feed.buses.length, b: out}))
    .setMimeType(ContentService.MimeType.JSON);
}

function readMsg(b, start, end, cb) {
  var dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  var p = start;
  function varint() { var r = 0, m = 1, x; do { x = b[p++]; r += (x & 127) * m; m *= 128; } while (x >= 128); return r; }
  while (p < end) {
    var key = varint(), f = Math.floor(key / 8), w = key & 7;
    if (w === 0) cb(f, w, varint());
    else if (w === 2) { var len = varint(); cb(f, w, [p, p + len]); p += len; }
    else if (w === 5) { cb(f, w, dv.getFloat32(p, true)); p += 4; }
    else if (w === 1) { cb(f, w, dv.getFloat64(p, true)); p += 8; }
    else throw new Error('wire ' + w);
  }
}

function str(b, r) { var s = ''; for (var i = r[0]; i < r[1]; i++) s += String.fromCharCode(b[i]); return s; }

function decodeFeed(b) {
  var ts = 0, out = [];
  readMsg(b, 0, b.length, function (f, w, v) {
    if (f === 1 && w === 2) readMsg(b, v[0], v[1], function (f2, w2, v2) { if (f2 === 3 && w2 === 0) ts = v2; });
    if (f === 2 && w === 2) {
      var e = {};
      readMsg(b, v[0], v[1], function (f2, w2, v2) {
        if (f2 === 1 && w2 === 2) e.id = str(b, v2);
        if (f2 === 4 && w2 === 2) readMsg(b, v2[0], v2[1], function (f3, w3, v3) {
          if (w3 === 2 && f3 === 1) readMsg(b, v3[0], v3[1], function (f4, w4, v4) { if (w4 === 2 && f4 === 5) e.route = str(b, v4); });
          if (w3 === 2 && f3 === 2) readMsg(b, v3[0], v3[1], function (f4, w4, v4) { if (f4 === 1) e.lat = v4; if (f4 === 2) e.lon = v4; });
          if (w3 === 2 && f3 === 8) readMsg(b, v3[0], v3[1], function (f4, w4, v4) { if (w4 === 2 && f4 === 3) e.plate = str(b, v4); });
          if (w3 === 2 && f3 === 7) e.stop = str(b, v3);
          if (w3 === 0 && f3 === 5) e.ts = v3;
        });
      });
      if (e.lat && e.lon) out.push(e);
    }
  });
  return {ts: ts, buses: out};
}
