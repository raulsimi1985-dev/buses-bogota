// Intermediario para Vercel: trae las posiciones de TransMilenio y se las pasa a la app.
module.exports = async (req, res) => {
  try {
    const r = await fetch("https://gtfs.transmilenio.gov.co/positions.pb", {
      headers: { "User-Agent": "buses-bogota" },
    });
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Cache-Control", "public, s-maxage=10, stale-while-revalidate=20");
    res.status(r.status).send(buf);
  } catch (e) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.status(502).send("No se pudo leer TransMilenio: " + e.message);
  }
};
