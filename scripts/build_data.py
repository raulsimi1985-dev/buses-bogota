"""Descarga el GTFS estático de TransMilenio y genera:
- data/routes.json y data/stops.json
- data/stop_routes.json: qué rutas paran en cada paradero
- data/r/<ruta>.json: el recorrido (línea en el mapa) y los paraderos en orden, por sentido

Lo corre la GitHub Action una vez al día.
"""
import csv
import io
import json
import os
import sys
import urllib.request
import zipfile

GTFS_URL = "https://gtfs.transmilenio.gov.co/GTFS.zip"
OUT = os.path.join(os.path.dirname(__file__), "..", "data")


def read(z, name):
    for n in z.namelist():
        if n.split("/")[-1] == name:
            with z.open(n) as f:
                text = io.TextIOWrapper(f, encoding="utf-8-sig")
                return list(csv.DictReader(text))
    return []


def stream(z, name):
    for n in z.namelist():
        if n.split("/")[-1] == name:
            with z.open(n) as f:
                yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))
            return


def simplify(pts, tol=0.00008):
    """Douglas-Peucker: deja la línea con menos puntos sin cambiar su forma."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (y1, x1), (y2, x2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        L = (dx * dx + dy * dy) or 1e-18
        best, bi = 0, -1
        for i in range(a + 1, b):
            y, x = pts[i]
            t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / L))
            d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if d > best:
                best, bi = d, i
        if bi >= 0 and best > tol * tol:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def build_paths(z, stop_pos):
    trips = {}
    for t in stream(z, "trips.txt"):
        trips[t["trip_id"]] = (t["route_id"], (t.get("direction_id") or "0").strip() or "0", (t.get("shape_id") or "").strip(), (t.get("trip_headsign") or "").strip())
    count = {}
    for st in stream(z, "stop_times.txt"):
        tid = st["trip_id"]
        count[tid] = count.get(tid, 0) + 1
    best = {}
    for tid, n in count.items():
        if tid not in trips:
            continue
        rid, d = trips[tid][0], trips[tid][1]
        k = (rid, d)
        if k not in best or n > best[k][1]:
            best[k] = (tid, n)
    chosen = {v[0]: k for k, v in best.items()}
    seq = {tid: [] for tid in chosen}
    for st in stream(z, "stop_times.txt"):
        tid = st["trip_id"]
        if tid in seq:
            try:
                seq[tid].append((int(st["stop_sequence"]), st["stop_id"]))
            except ValueError:
                pass
    need = {trips[t][2] for t in chosen if trips[t][2]}
    shapes = {}
    for sh in stream(z, "shapes.txt"):
        sid = sh["shape_id"]
        if sid in need:
            try:
                shapes.setdefault(sid, []).append((int(sh["shape_pt_sequence"]), round(float(sh["shape_pt_lat"]), 5), round(float(sh["shape_pt_lon"]), 5)))
            except (KeyError, ValueError):
                pass
    per_route, stop_routes = {}, {}
    for tid, (rid, d) in sorted(chosen.items(), key=lambda x: x[1]):
        stops_ = [s for _, s in sorted(seq[tid])]
        shp = shapes.get(trips[tid][2])
        if shp:
            line = [[la, lo] for _, la, lo in sorted(shp)]
        else:
            line = [stop_pos[s] for s in stops_ if s in stop_pos]
        if len(line) < 2:
            continue
        per_route.setdefault(rid, []).append({"d": d, "h": trips[tid][3], "s": simplify(line), "p": stops_})
        for s in stops_:
            stop_routes.setdefault(s, set()).add(rid)
    return per_route, {k: sorted(v) for k, v in stop_routes.items()}


def main():
    print("Descargando", GTFS_URL)
    req = urllib.request.Request(GTFS_URL, headers={"User-Agent": "buses-bogota"})
    with urllib.request.urlopen(req, timeout=600) as r:
        blob = r.read()
    print("Bytes:", len(blob))
    z = zipfile.ZipFile(io.BytesIO(blob))

    routes = {}
    for r in read(z, "routes.txt"):
        routes[r["route_id"]] = [
            (r.get("route_short_name") or "").strip(),
            (r.get("route_long_name") or "").strip(),
            (r.get("route_color") or "").strip(),
            (r.get("agency_id") or "").strip(),
        ]

    stops = []
    for s in read(z, "stops.txt"):
        if (s.get("location_type") or "0") not in ("0", "1", ""):
            continue
        try:
            lat = round(float(s["stop_lat"]), 6)
            lon = round(float(s["stop_lon"]), 6)
        except (KeyError, ValueError):
            continue
        stops.append([
            s["stop_id"],
            (s.get("stop_name") or "").strip(),
            lat,
            lon,
            (s.get("stop_code") or "").strip(),
        ])

    if not routes or not stops:
        print("El GTFS vino vacío; no se cambia nada")
        sys.exit(1)

    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "routes.json"), "w", encoding="utf-8") as f:
        json.dump(routes, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    with open(os.path.join(OUT, "stops.json"), "w", encoding="utf-8") as f:
        json.dump(sorted(stops), f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(routes)} rutas, {len(stops)} paraderos")

    stop_pos = {s[0]: [s[2], s[3]] for s in stops}
    per_route, stop_routes = build_paths(z, stop_pos)
    rdir = os.path.join(OUT, "r")
    os.makedirs(rdir, exist_ok=True)
    for f in os.listdir(rdir):
        os.remove(os.path.join(rdir, f))
    for rid, dirs in per_route.items():
        safe = "".join(c for c in rid if c.isalnum() or c in "-_")
        with open(os.path.join(rdir, safe + ".json"), "w", encoding="utf-8") as f:
            json.dump(dirs, f, separators=(",", ":"))
    with open(os.path.join(OUT, "stop_routes.json"), "w", encoding="utf-8") as f:
        json.dump(stop_routes, f, separators=(",", ":"), sort_keys=True)
    print(f"{len(per_route)} recorridos, {len(stop_routes)} paraderos con rutas")


if __name__ == "__main__":
    main()
