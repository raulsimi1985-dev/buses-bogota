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

### Avisos con la app cerrada y datos livianos (`worker.js`, versión 3)

En Cloudflare, dentro del Worker `radar`:

1. **KV:** crear un espacio llamado `ALARMS` y conectarlo al Worker (Bindings → KV namespace) con el nombre de variable `ALARMS`.
2. **Código:** reemplazar todo el código por el de `worker.js` y desplegar.
3. **Reloj:** Settings → Trigger events → Cron Triggers → `* * * * *` (cada minuto).
4. En la app: ⚙ Ajustes → Activar avisos → Probar.

Para comprobar la versión: abrir el Worker con `?tm=1&box=0,0,0,0`; debe responder `"v":3`.

El mapa usa [Leaflet](https://leafletjs.com) 1.9.4 (licencia BSD-2), guardado en `leaflet/` para que la app abra sin señal.

## Vista 3D (`vista3d.js`)

Toque un bus → **🎥 Ver en 3D**. Motor [MapLibre GL JS](https://maplibre.org) 5.24.0 (BSD-3) y mapa de [OpenFreeMap](https://openfreemap.org) (gratis, sin clave) con datos de © OpenStreetMap y © OpenMapTiles. Se descarga solo al abrirla.

### Ciudad real (`ciudad3d.js`)

Datos abiertos del Distrito, sin clave: foto aérea 2017 (Fuerza Aérea Colombiana y UAECD), construcciones con número de pisos (Catastro Distrital) y censo del arbolado (Jardín Botánico de Bogotá). Algunas ortofotos del Distrito tienen licencia CC BY-NC: uso no comercial, citando la fuente. Los colores de las fachadas, las ventanas y la gente de los paraderos son ambientación.
- Estaciones: `consulta_esquemas_estaciones` de TRANSMILENIO S.A. (CC BY 4.0). Relieve de los cerros: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) en AWS. Balcones, fachadas y detalles de los buses son ambientación.
