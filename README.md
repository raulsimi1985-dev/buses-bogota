# Buses Bogotá

Mapa con la ubicación en vivo de los buses de TransMilenio y SITP, con buscador de rutas y paraderos cercanos.

- **Buses en vivo:** datos abiertos GTFS Realtime de TRANSMILENIO S.A. (`gtfs.transmilenio.gov.co`), se actualizan cada ~20 segundos.
- **Rutas y paraderos:** se descargan solos todos los días con la GitHub Action `Actualizar rutas y paraderos`.
- **Mapa:** © colaboradores de OpenStreetMap, © CARTO.

App independiente; no es oficial de TransMilenio.

## Intermediario (si los buses no cargan)

TransMilenio no deja que una página web lea sus datos directamente. La app prueba varios intermediarios públicos;
si ninguno funciona, se puede montar uno propio gratis en Cloudflare Workers con el archivo `worker.js`
y pegar su dirección en ⚙ Ajustes.
