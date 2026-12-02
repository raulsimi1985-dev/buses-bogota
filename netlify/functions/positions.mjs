// Intermediario para Netlify: trae las posiciones de TransMilenio y se las pasa a la app.
export default async () => {
  try {
    const r = await fetch("https://gtfs.transmilenio.gov.co/positions.pb", {
      headers: { "User-Agent": "buses-bogota" },
    });
    return new Response(await r.arrayBuffer(), {
      status: r.status,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return new Response("No se pudo leer TransMilenio: " + e.message, {
      status: 502,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  }
};

export const config = { path: "/api/positions" };
