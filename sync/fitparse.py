"""Legge il file FIT originale di un'attivita' e ne ricava mappa, grafici, parziali e record."""
from __future__ import annotations

import io
import math
import zipfile

import fitdecode

SEMI = 180 / 2 ** 31
MAX_ROUTE, MAX_SERIES, MAX_THUMB = 420, 220, 48
SPLIT = {"run": 1000, "row": 500, "bike": 5000, "swim": 100}
BEST = {
    "run": (1000, 5000, 10000, 21097),
    "row": (500, 2000, 5000, 10000),
    "bike": (10000, 20000, 40000, 90000),
    "swim": (100, 400, 1500, 1900),
}
TOP_SPEED = {"run": 7.6, "row": 6.6, "bike": 22.0, "swim": 2.2}


def unzip(blob: bytes) -> bytes | None:
    if blob[:2] != b"PK":
        return blob if blob[8:12] == b".FIT" else None
    with zipfile.ZipFile(io.BytesIO(blob)) as zf:
        for name in zf.namelist():
            if name.lower().endswith(".fit"):
                return zf.read(name)
    return None


def val(msg, *names):
    for n in names:
        if msg.has_field(n):
            v = msg.get_value(n)
            if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v):
                return v
    return None


def even(n: int, limit: int) -> list[int]:
    if n <= limit:
        return list(range(n))
    return sorted({round(i * (n - 1) / (limit - 1)) for i in range(limit)})


def simplify(pts, limit):
    """Douglas-Peucker con tolleranza crescente finche' i punti sono pochi."""
    if len(pts) <= limit:
        return pts
    pts = [pts[i] for i in even(len(pts), 600)]
    k = math.cos(math.radians(pts[0][0]))
    tol = 5e-5
    while True:
        keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
        while stack:
            a, b = stack.pop()
            ax, ay = pts[a][1] * k, pts[a][0]
            dx, dy = pts[b][1] * k - ax, pts[b][0] - ay
            size = math.hypot(dx, dy)
            far, at = 0.0, None
            for i in range(a + 1, b):
                px, py = pts[i][1] * k - ax, pts[i][0] - ay
                dist = abs(px * dy - py * dx) / size if size > 1e-9 else math.hypot(px, py)
                if dist > far:
                    far, at = dist, i
            if at is not None and far > tol:
                keep.add(at)
                stack += [(a, at), (at, b)]
        if len(keep) <= limit:
            return [pts[i] for i in sorted(keep)]
        tol *= 1.6


def bests(points, sport):
    """Miglior tempo su ogni distanza, con finestra scorrevole su (secondi, metri)."""
    out = {}
    for target in BEST.get(sport, ()):
        if len(points) < 2 or points[-1][1] - points[0][1] < target * 0.995:
            continue
        best, i = None, 0
        for j in range(1, len(points)):
            while i + 1 < j and points[j][1] - points[i + 1][1] >= target:
                i += 1
            span = points[j][1] - points[i][1]
            if span >= target * 0.995:
                sec = (points[j][0] - points[i][0]) * target / span
                if sec > 0 and target / sec <= TOP_SPEED[sport] and (best is None or sec < best):
                    best = sec
        if best:
            out[str(target)] = round(best)
    return out


def splits(recs, step):
    out, t0, d0, bag = [], None, None, []
    for r in recs:
        if r["d"] is None:
            continue
        if t0 is None:
            t0, d0 = r["t"], r["d"]
        bag.append(r)
        if r["d"] - d0 >= step:
            out.append(split_row(bag, r["d"] - d0, r["t"] - t0, step))
            t0, d0, bag = r["t"], r["d"], []
    if bag and d0 is not None and bag[-1]["d"] - d0 > step * 0.2:
        out.append(split_row(bag, bag[-1]["d"] - d0, bag[-1]["t"] - t0, None))
    return out[:200]


def split_row(bag, dist, sec, full):
    hr = [r["hr"] for r in bag if r["hr"]]
    cad = [r["c"] for r in bag if r["c"]]
    if full and dist:
        sec, dist = sec * full / dist, full
    return [round(dist), round(sec, 1), round(sum(hr) / len(hr)) if hr else None, round(sum(cad) / len(cad)) if cad else None]


def parse_activity_file(blob: bytes, act: dict, zones):
    data = unzip(blob)
    if data is None:
        return None, {}
    sport = act["sp"]
    recs, lengths, sessions = [], [], []
    with fitdecode.FitReader(io.BytesIO(data), check_crc=fitdecode.CrcCheck.DISABLED,
                             error_handling=fitdecode.ErrorHandling.IGNORE) as fr:
        for f in fr:
            if not isinstance(f, fitdecode.FitDataMessage):
                continue
            if f.name == "record" and f.has_field("timestamp"):
                when = f.get_value("timestamp")
                if not hasattr(when, "timestamp"):
                    continue
                lat, lon = val(f, "position_lat"), val(f, "position_long")
                recs.append({
                    "ts": when.timestamp(), "lat": lat * SEMI if lat is not None else None,
                    "lon": lon * SEMI if lon is not None else None, "d": val(f, "distance"),
                    "hr": val(f, "heart_rate"), "v": val(f, "enhanced_speed", "speed"),
                    "e": val(f, "enhanced_altitude", "altitude"), "c": val(f, "cadence"), "p": val(f, "power"),
                })
            elif f.name == "length":
                lengths.append(f)
            elif f.name == "session":
                sessions.append(f)
    if not recs and not lengths:
        return None, {}

    detail, extra = {}, {}
    if recs:
        t0 = recs[0]["ts"]
        for r in recs:
            r["t"] = r["ts"] - t0
            if r["c"] is not None and sport == "run":
                r["c"] *= 2
        gps = [r for r in recs if r["lat"] is not None and r["lon"] is not None and abs(r["lat"]) + abs(r["lon"]) > 0.01]
        if len(gps) > 10:
            pick = [gps[i] for i in even(len(gps), MAX_ROUTE)]
            detail["r"] = [[round(r["lat"], 5), round(r["lon"], 5), round(r["v"] or 0, 2)] for r in pick]
            thumb = simplify([(r["lat"], r["lon"]) for r in gps], MAX_THUMB)
            flat, py, px = [], 0, 0
            for lat, lon in thumb:
                y, x = round(lat * 1e5), round(lon * 1e5)
                flat += [y - py, x - px]
                py, px = y, x
            extra["pl"] = flat
        pick = bucket(recs, MAX_SERIES)
        detail["s"] = {"t": [round(r["t"]) for r in pick]}
        for key, digits in (("d", 0), ("hr", 0), ("v", 2), ("e", 1), ("c", 0), ("p", 0)):
            col = [None if r[key] is None else (round(r[key], digits) if digits else round(r[key])) for r in pick]
            if sum(v is not None and v != 0 for v in col) > len(col) * 0.2:
                detail["s"][key] = col
        if sport in SPLIT and not (sport == "swim" and lengths):
            sp = splits(recs, SPLIT[sport])
            if sp:
                detail["k"] = sp
        line = [(r["t"], r["d"]) for r in recs if r["d"] is not None]
        if zones and not act.get("z"):
            tot = [0.0] * 5
            for a, b in zip(recs, recs[1:]):
                gap = b["t"] - a["t"]
                if a["hr"] and 0 < gap < 15:
                    z = sum(a["hr"] >= lim for lim in zones)
                    if z:
                        tot[z - 1] += gap
            if any(tot):
                extra["z"] = [round(z) for z in tot]
    else:
        line = []

    ses = sessions[0] if len(sessions) == 1 else None
    if lengths:
        pool = (val(ses, "pool_length") if ses else None) or 25
        rows, t, d, line = [], 0.0, 0.0, [(0.0, 0.0)]
        for f in lengths:
            sec = val(f, "total_timer_time", "total_elapsed_time") or 0
            kind = str(f.get_value("length_type")) if f.has_field("length_type") else "active"
            t += sec
            if kind != "active":
                line.append((t, d))
                continue
            d += pool
            line.append((t, d))
            strokes = val(f, "total_strokes")
            style = str(f.get_value("swim_stroke")) if f.has_field("swim_stroke") else None
            rows.append([round(sec, 1), round(strokes) if strokes else None, style])
        if rows:
            detail["w"] = {"pool": round(pool, 1), "l": rows[:400]}
            sw = [r[0] + r[1] for r in rows if r[1]]
            if sw:
                extra["x"] = {"swolf": round(sum(sw) / len(sw)), "vas": round(pool)}
    if ses:
        cad = val(ses, "avg_running_cadence", "avg_cadence")
        more = {
            "cad": round(cad * (2 if sport == "run" else 1)) if cad else None,
            "stance": val(ses, "avg_stance_time"), "osc": val(ses, "avg_vertical_oscillation"),
            "ratio": val(ses, "avg_vertical_ratio"), "step": val(ses, "avg_step_length"),
        }
        more = {k: round(v, 1) for k, v in more.items() if v}
        if more:
            extra["x"] = {**extra.get("x", {}), **more}
    pb = bests(line, sport)
    if pb:
        extra["pb"] = pb
    return detail, extra


def bucket(recs, limit):
    """Media per gruppi, cosi' i grafici sono leggibili e leggeri."""
    n = len(recs)
    if n <= limit:
        return recs
    out = []
    for i in range(limit):
        part = recs[i * n // limit:(i + 1) * n // limit]
        row = {"t": part[len(part) // 2]["t"]}
        for key in ("hr", "v", "e", "c", "p"):
            vals = [r[key] for r in part if r[key] is not None]
            row[key] = sum(vals) / len(vals) if vals else None
        ds = [r["d"] for r in part if r["d"] is not None]
        row["d"] = ds[len(ds) // 2] if ds else None
        out.append(row)
    return out
