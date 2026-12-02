// Intermediario opcional para Cloudflare Workers (gratis).
// TransMilenio no deja que una página web lea sus datos directamente;
// este pequeño programa los trae y se los pasa a la app.
export default {
  async fetch() {
    const r = await fetch("https://gtfs.transmilenio.gov.co/positions.pb", {
      cf: { cacheTtl: 10, cacheEverything: true },
    });
    return new Response(r.body, {
      status: r.status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
      },
    });
  },
};
