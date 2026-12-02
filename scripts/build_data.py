"""Descarga el GTFS estático de TransMilenio y genera data/routes.json y data/stops.json.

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


if __name__ == "__main__":
    main()
