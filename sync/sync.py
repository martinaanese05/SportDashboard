"""Scarica i dati da Garmin (API personale ufficiale) e li salva cifrati.

Variabili d'ambiente:
  GARMIN_API_KEY      chiave API personale di Garmin Connect
  DASHBOARD_PASSWORD  password della dashboard (cifra i dati, minimo 12 caratteri)
  DASHBOARD_TZ        fuso orario (predefinito Europe/Rome)
  SYNC_MINUTES        durata massima di una sincronizzazione (predefinito 40)

Senza password i dati veri NON vengono mai scritti: un sito GitHub Pages e' pubblico.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from fitparse import parse_activity_file

ITERATIONS = 600_000
VERSION = 1
KEEP_NIGHTS = 30
FIT_TRIES = 3


def log(msg: str) -> None:
    print(msg, flush=True)


# ------------------------------------------------------------------ archivio

class PlainStore:
    """Usato solo per i dati di esempio."""

    def __init__(self, root: Path):
        self.root = root
        (root / "a").mkdir(parents=True, exist_ok=True)

    def load_index(self):
        return None

    def name(self, aid) -> str:
        return str(aid)

    def save(self, name: str, obj) -> None:
        (self.root / f"{name}.json").write_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))

    def manifest(self, **extra) -> None:
        body = {"v": VERSION, "enc": False, "updated": now_iso(), **extra}
        (self.root / "manifest.json").write_text(json.dumps(body))


class SecretStore:
    """AES-256-GCM, chiave derivata dalla password con PBKDF2-SHA256."""

    def __init__(self, root: Path, password: str):
        self.root = root
        (root / "a").mkdir(parents=True, exist_ok=True)
        old = {}
        try:
            old = json.loads((root / "manifest.json").read_text())
        except (FileNotFoundError, ValueError):
            pass
        self.salt = bytes.fromhex(old["salt"]) if old.get("enc") and old.get("salt") else secrets.token_bytes(16)
        self.key = hashlib.pbkdf2_hmac("sha256", password.encode(), self.salt, ITERATIONS, 32)
        self.name_key = hashlib.sha256(b"nomi" + self.key).digest()

    def load_index(self):
        path = self.root / "index.bin"
        if not path.exists():
            return None
        blob = path.read_bytes()
        try:
            return json.loads(gzip.decompress(AESGCM(self.key).decrypt(blob[:12], blob[12:], None)))
        except InvalidTag:
            log("La password e' cambiata: ricomincio da zero e riscarico lo storico.")
            for f in self.root.glob("**/*.bin"):
                f.unlink()
            self.salt = secrets.token_bytes(16)
            password = os.environ["DASHBOARD_PASSWORD"]
            self.key = hashlib.pbkdf2_hmac("sha256", password.encode(), self.salt, ITERATIONS, 32)
            self.name_key = hashlib.sha256(b"nomi" + self.key).digest()
            return None

    def name(self, aid) -> str:
        return hmac.new(self.name_key, str(aid).encode(), hashlib.sha256).hexdigest()[:20]

    def save(self, name: str, obj) -> None:
        raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode()
        iv = secrets.token_bytes(12)
        (self.root / f"{name}.bin").write_bytes(iv + AESGCM(self.key).encrypt(iv, gzip.compress(raw, 9), None))

    def manifest(self, **extra) -> None:
        body = {"v": VERSION, "enc": True, "salt": self.salt.hex(), "iter": ITERATIONS, "updated": now_iso(), **extra}
        (self.root / "manifest.json").write_text(json.dumps(body))


# ------------------------------------------------------------------ utilita'

def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def g(obj, *path):
    for key in path:
        if not isinstance(obj, dict):
            return None
        obj = obj.get(key)
    return obj


def num(value, digits=0):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return round(value, digits) if digits else round(value)


def first(*values):
    return next((v for v in values if v is not None), None)


def rows(body, *keys):
    if isinstance(body, list):
        return body
    if isinstance(body, dict):
        for k in keys:
            if isinstance(body.get(k), list):
                return body[k]
        return next((v for v in body.values() if isinstance(v, list)), [])
    return []


def clean(d: dict) -> dict:
    return {k: v for k, v in d.items() if v is not None}


def day_of(item):
    for k in ("calendarDate", "date", "startDate"):
        v = g(item, k)
        if isinstance(v, str) and re.match(r"\d{4}-\d\d-\d\d", v):
            return v[:10]
    return None


def windows(start: date, end: date, size: int):
    """Finestre dalla piu' recente alla piu' vecchia."""
    while end >= start:
        a = max(start, end - timedelta(days=size - 1))
        yield a, end
        end = a - timedelta(days=1)


# ------------------------------------------------------------------ accesso API

class KeyRejected(RuntimeError):
    pass


class Gate:
    """Una richiesta alla volta, con pausa e nuovi tentativi se Garmin rallenta."""

    def __init__(self, client, refresh=None, interval=0.6, sleep=time.sleep):
        self.client, self.refresh, self.interval, self.sleep = client, refresh, interval, sleep
        self.last = 0.0

    def __call__(self, method: str, *args, **kw):
        import requests
        from garmin_personal_api.errors import HttpError
        refreshed = False
        for attempt in range(6):
            wait = self.interval - (time.monotonic() - self.last)
            if wait > 0:
                self.sleep(wait)
            try:
                return getattr(self.client, method)(*args, **kw)
            except HttpError as e:
                code = e.status_code
                if code in (400, 403, 404):  # dato non disponibile per questo account o periodo
                    if code != 404:
                        log(f"  (Garmin risponde {code} a {method})")
                    return None
                if code == 401 and self.refresh and not refreshed:
                    refreshed = True
                    self.client.update_bearer_token(self.refresh())
                    continue
                if code == 401:
                    raise KeyRejected(f"Garmin ha risposto {code}") from e
                if code != 429 and code < 500:
                    raise
                if attempt == 5:
                    raise
                hint = re.search(r'"retryInSeconds":\s*(\d+)', e.response_text or "")
                if hint:
                    self.sleep(min(300, int(hint[1]) + 1))
                    continue
            except requests.RequestException:
                if attempt == 5:
                    raise
            finally:
                self.last = time.monotonic()
            self.sleep(min(90, 3 * 2 ** attempt))


def connect(api_key: str) -> Gate:
    from garmin_personal_api.auth import PersonalApiAuthenticator
    from garmin_personal_api.client import GarminPersonalApiClient
    from garmin_personal_api.errors import HttpError
    import requests
    import tempfile
    cache = Path(tempfile.mkdtemp()) / "token.json"
    auth = PersonalApiAuthenticator(bearer_token_cache_file=cache)
    for attempt in range(5):
        try:
            token = auth.obtain_token(api_key).access_token
            break
        except HttpError as e:
            if e.status_code in (400, 401, 403):
                raise KeyRejected(f"chiave rifiutata ({e.status_code})") from e
            if attempt == 4:
                raise
        except requests.RequestException:
            if attempt == 4:
                raise
        time.sleep(5 * 2 ** attempt)
    client = GarminPersonalApiClient(token)
    return Gate(client, refresh=lambda: auth.obtain_token(api_key, force_refresh=True).access_token)


# ------------------------------------------------------------------ dati giornalieri

def local_minutes(item, which, tz):
    """Minuti dalla mezzanotte del giorno di risveglio (negativi = sera prima)."""
    loc, gmt = g(item, f"sleep{which}TimestampLocal"), g(item, f"sleep{which}TimestampGMT")
    day = day_of(item)
    if isinstance(loc, (int, float)):
        t = datetime.fromtimestamp(loc / 1000, timezone.utc).replace(tzinfo=None)
    elif isinstance(gmt, (int, float)):
        t = datetime.fromtimestamp(gmt / 1000, tz).replace(tzinfo=None)
    elif isinstance(gmt, str):
        t = datetime.fromisoformat(gmt.replace("Z", "")[:19]).replace(tzinfo=timezone.utc).astimezone(tz).replace(tzinfo=None)
    else:
        return None
    return round((t - datetime.fromisoformat(day)).total_seconds() / 60)


def put_summary(days, body, tz):
    for it in rows(body, "data"):
        d = day_of(it)
        if not d:
            continue
        mod, vig = g(it, "intensityMinutes", "moderate"), g(it, "intensityMinutes", "vigorous")
        days.setdefault(d, {}).update(clean({
            "st": num(g(it, "movement", "steps", "value")),
            "cal": num(g(it, "calories", "burnedTotal")),
            "rhr": num(g(it, "heartRate", "restingValue")),
            "str": num(g(it, "stress", "avgLevel")) if (g(it, "stress", "avgLevel") or -1) >= 0 else None,
            "bh": num(g(it, "bodyBattery", "maxValue")),
            "bl": num(g(it, "bodyBattery", "minValue")),
            "rsp": num(g(it, "respiration", "avgValue"), 1),
            "ox": num(g(it, "pulseOx", "avgValue"), 1),
            "im": (mod or 0) + 2 * (vig or 0) if mod is not None or vig is not None else None,
        }))


def put_sleep(days, body, tz):
    for raw in rows(body, "dailySleepSummaries", "sleepSummaries"):
        it = g(raw, "dailySleepDTO") or raw
        d, total = day_of(it), g(it, "sleepTimeSeconds")
        if not d or not total:
            continue
        scores = g(it, "sleepScores") or {}
        overall = first(scores.get("overall"), scores.get("overallScore"), g(it, "overallSleepScore"), g(it, "sleepScore"))
        days.setdefault(d, {})["sl"] = clean({
            "t": num(total / 60),
            "d": num((g(it, "deepSleepSeconds") or 0) / 60),
            "l": num((g(it, "lightSleepSeconds") or 0) / 60),
            "r": num((g(it, "remSleepSeconds") or 0) / 60),
            "w": num((g(it, "awakeSleepSeconds") or 0) / 60),
            "a": local_minutes(it, "Start", tz),
            "b": local_minutes(it, "End", tz),
            "s": num(overall.get("value") if isinstance(overall, dict) else overall),
            "ox": num(first(g(it, "averageSpO2Value"), g(it, "averageSpO2")), 1),
            "rsp": num(first(g(it, "averageRespirationValue"), g(it, "averageRespiration")), 1),
            "str": num(g(it, "avgSleepStress")),
            "hr": num(g(it, "avgHeartRate")),
        })


def put_hrv(days, body, tz):
    for raw in rows(body, "hrvSummaries"):
        it = g(raw, "hrvSummary") or raw
        d = day_of(it)
        if not d:
            continue
        days.setdefault(d, {})["hv"] = clean({
            "n": num(g(it, "lastNightAvg")),
            "w": num(g(it, "weeklyAvg")),
            "hi": num(g(it, "lastNight5MinHigh")),
            "lo": num(g(it, "baseline", "balancedLow")),
            "up": num(g(it, "baseline", "balancedUpper")),
            "q": g(it, "status"),
        })


def put_vo2(days, body, tz):
    for it in rows(body):
        for sport, key in (("generic", "vo"), ("cycling", "vc")):
            d = day_of(g(it, sport))
            v = first(g(it, sport, "vo2MaxPreciseValue"), g(it, sport, "vo2MaxValue"))
            if d and v:
                days.setdefault(d, {})[key] = num(v, 1)


def body_battery_curve(state, body, keep_from: str):
    for it in rows(body):
        d = day_of(it)
        if not d or d < keep_from:
            continue
        pts = [p for p in (g(it, "bodyBatteryValuesArray") or [])
               if isinstance(p, list) and len(p) > 1 and isinstance(p[0], (int, float)) and isinstance(p[1], (int, float))]
        if pts:
            step = max(1, len(pts) // 96)
            keep = pts[::step] + ([pts[-1]] if (len(pts) - 1) % step else [])
            state["bb"][d] = [[round(p[0] / 1000), round(p[1])] for p in keep]


DATASETS = [
    ("summary", "get_daily_summaries", 365, put_summary),
    ("sleep", "get_daily_sleep_summaries", 31, put_sleep),
    ("hrv", "get_daily_hrv_summaries", 28, put_hrv),
    ("vo2", "vo2", 31, put_vo2),
]


def sync_days(gate, state, start: date, today: date, tz) -> list[str]:
    from garmin_personal_api.errors import GarminPersonalApiError
    import requests
    failed = []
    for name, method, size, put in DATASETS:
        done = state["done"].get(name)
        since = max(start, date.fromisoformat(done) - timedelta(days=5)) if done else start
        try:
            for a, b in windows(since, today, size):
                if method == "vo2":
                    body = gate("get", f"/metrics-service/metrics/maxmet/daily/{a}/{b}")
                else:
                    body = gate(method, a, b)
                put(state["days"], body, tz)
            state["done"][name] = today.isoformat()
            log(f"  {name}: aggiornato da {since}")
        except (GarminPersonalApiError, requests.RequestException, ValueError) as e:
            failed.append(name)
            log(f"  {name}: errore, riprovo la prossima volta ({type(e).__name__})")
    return failed


def sync_nights(gate, state, today: date):
    have = state["nights"]
    for back in range(14):
        d = (today - timedelta(days=back)).isoformat()
        if d in have and back > 1:
            continue
        s, h = gate("get_daily_sleep", d), gate("get_daily_hrv", d)
        levels = []
        for lv in g(s, "sleepLevels") or []:
            try:
                a, b = (datetime.fromisoformat(str(lv[k])[:19]).replace(tzinfo=timezone.utc) for k in ("startGMT", "endGMT"))
                levels.append([round(a.timestamp()), round(b.timestamp()), int(lv["activityLevel"])])
            except (KeyError, ValueError, TypeError):
                pass
        hrv = []
        for r in g(h, "hrvReadings") or []:
            try:
                t = datetime.fromisoformat(str(r["readingTimeGMT"])[:19]).replace(tzinfo=timezone.utc)
                hrv.append([round(t.timestamp()), round(r["hrvValue"])])
            except (KeyError, ValueError, TypeError):
                pass
        if levels or hrv:
            have[d] = {"lv": levels, "hv": hrv}
    a = today - timedelta(days=6)
    body_battery_curve(state, gate("get_daily_body_battery", a, today), a.isoformat())
    limit = (today - timedelta(days=KEEP_NIGHTS)).isoformat()
    for key in ("nights", "bb"):
        state[key] = {d: v for d, v in state[key].items() if d >= limit}


# ------------------------------------------------------------------ attivita'

def sport_of(key: str) -> str:
    k = key or ""
    if re.search(r"(^|_)rowing", k):
        return "row"
    if "swim" in k:
        return "swim"
    if re.search(r"(^|_)(running|run)(_|$)", k):
        return "run"
    if "motor" not in k and re.search(r"cycling|biking|bmx|virtual_ride|cyclocross", k):
        return "bike"
    return "other"


def activity_row(it) -> dict | None:
    aid = g(it, "activityId")
    when = g(it, "startTimeLocal")
    if aid is None or not isinstance(when, str):
        return None
    key = g(it, "activityType", "typeKey") or ""
    zones = [num(g(it, f"hrTimeInZone_{z}")) or 0 for z in range(1, 6)]
    return clean({
        "id": aid, "n": g(it, "activityName"), "k": key, "sp": sport_of(key),
        "in": 1 if re.search(r"indoor|treadmill|virtual|lap_swim", key) else None,
        "t": when.replace("T", " ")[:16],
        "s": num(first(g(it, "duration"), g(it, "movingDuration"))),
        "m": num(first(g(it, "movingDuration"), g(it, "duration"))),
        "d": num(g(it, "distance")) or None,
        "up": num(g(it, "elevationGain")),
        "hr": num(g(it, "averageHR")), "hx": num(g(it, "maxHR")),
        "cal": num(g(it, "calories")),
        "pw": num(g(it, "avgPower")),
        "tl": num(g(it, "activityTrainingLoad")),
        "te": num(g(it, "aerobicTrainingEffect"), 1),
        "ta": num(g(it, "anaerobicTrainingEffect"), 1),
        "z": zones if any(zones) else None,
    })


def sync_activity_list(gate, state, today: date):
    known = {a["id"]: a for a in state["acts"]}
    full = not state["done"].get("acts")
    recent = (today - timedelta(days=21)).isoformat()
    seen, start = set(), 0
    while True:
        page = rows(gate("search_activities", start=start, limit=99), "activityList", "activities")
        for it in page:
            row = activity_row(it)
            if not row:
                continue
            seen.add(row["id"])
            old = known.get(row["id"], {})
            kept = {k: old[k] for k in ("f", "tr", "pl", "pb", "x") if k in old}
            known[row["id"]] = {**row, **({"z": old["z"]} if "z" in old and "z" not in row else {}), **kept}
        start += len(page)
        oldest = min((str(g(i, "startTimeLocal"))[:10] for i in page), default="")
        if len(page) < 99 or (not full and oldest < recent):
            break
    # attivita' cancellate su Garmin
    acts = [a for a in known.values() if a["id"] in seen or (not full and a["t"][:10] < recent)]
    state["acts"] = sorted(acts, key=lambda a: a["t"], reverse=True)
    state["done"]["acts"] = today.isoformat()
    log(f"  attivita': {len(state['acts'])} in totale")


def sync_details(gate, state, store, deadline: float) -> int:
    from garmin_personal_api.errors import GarminPersonalApiError
    import requests
    todo = [a for a in state["acts"] if not a.get("f") and a.get("tr", 0) < FIT_TRIES]
    log(f"  tracciati da leggere: {len(todo)}")
    done = 0
    for a in todo:
        if time.monotonic() > deadline:
            break
        try:
            blob = gate("download_activity", a["id"])
        except KeyRejected:
            raise
        except (GarminPersonalApiError, requests.RequestException):
            a["tr"] = a.get("tr", 0) + 1
            continue
        try:
            detail, extra = parse_activity_file(blob, a, state.get("zones")) if blob else (None, {})
        except Exception as e:  # un file rovinato non deve fermare gli altri
            log(f"  un tracciato non e' leggibile ({type(e).__name__})")
            detail, extra = None, {}
        if detail:
            store.save(f"a/{store.name(a['id'])}", detail)
            a.update(extra)
            a["f"] = store.name(a["id"])
            a.pop("tr", None)
        else:
            a["tr"] = FIT_TRIES
        done += 1
        if done % 50 == 0:
            log(f"  letti {done} tracciati")
    return len(todo) - done


# ------------------------------------------------------------------ programma

def new_state():
    return {"v": VERSION, "done": {}, "days": {}, "nights": {}, "bb": {}, "acts": [], "zones": None}


def read_zones(body):
    items = [z for z in rows(body) if g(z, "zone1Floor")]
    pick = next((z for z in items if g(z, "sport") == "DEFAULT"), items[0] if items else None)
    return [num(pick[f"zone{i}Floor"]) for i in range(1, 6)] if pick and pick.get("zone5Floor") else None


def run(gate, store, today: date, tz, minutes: float, **manifest) -> int:
    t0 = time.monotonic()
    state = store.load_index() or new_state()
    log("Attivita'")
    sync_activity_list(gate, state, today)
    zones = read_zones(gate("get_heart_rate_zones"))
    state["zones"] = zones or state.get("zones")
    log("Sonno, HRV e recupero")
    oldest = min((a["t"][:10] for a in state["acts"]), default=(today - timedelta(days=365)).isoformat())
    start = min(date.fromisoformat(oldest), today - timedelta(days=60))
    failed = sync_days(gate, state, start, today, tz)
    sync_nights(gate, state, today)
    log("Tracciati e grafici")
    left = sync_details(gate, state, store, t0 + minutes * 60)
    state["days"] = dict(sorted(state["days"].items()))
    state["updated"], state["left"] = now_iso(), left
    store.save("index", state)
    store.manifest(**manifest)
    log(f"Fatto. Tracciati ancora da leggere: {left}. Dati non aggiornati: {', '.join(failed) or 'nessuno'}.")
    return left


def output(name: str, value) -> None:
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"{name}={value}\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("out", type=Path)
    out: Path = ap.parse_args().out
    key = os.environ.get("GARMIN_API_KEY", "").strip()
    password = os.environ.get("DASHBOARD_PASSWORD", "").strip()
    output("status", "demo")
    if not key:
        log("::notice::GARMIN_API_KEY non impostata: il sito mostra i dati di esempio.")
        return 0
    if len(password) < 12:
        log("::warning::DASHBOARD_PASSWORD manca o ha meno di 12 caratteri: per sicurezza i dati veri "
            "non vengono pubblicati. Il sito mostra i dati di esempio.")
        return 0
    tz = ZoneInfo(os.environ.get("DASHBOARD_TZ") or "Europe/Rome")
    store = SecretStore(out, password)
    try:
        left = run(connect(key), store, datetime.now(tz).date(), tz, float(os.environ.get("SYNC_MINUTES") or 40))
    except KeyRejected as e:
        log(f"::error::Garmin rifiuta la chiave ({e}). Probabilmente e' scaduta: creane una nuova e aggiorna GARMIN_API_KEY.")
        path = out / "manifest.json"
        if path.exists():
            body = json.loads(path.read_text())
            path.write_text(json.dumps({**body, "error": "key"}))
            output("status", "ok")
        output("failed", "1")
        return 0
    except Exception as e:  # i log di un repository pubblico sono pubblici: solo il tipo di errore
        where = e.__traceback__
        while where.tb_next:
            where = where.tb_next
        log(f"::error::Sincronizzazione interrotta: {type(e).__name__} ({where.tb_frame.f_code.co_name}, riga {where.tb_lineno})")
        return 1
    output("status", "ok")
    output("left", left)
    return 0


if __name__ == "__main__":
    sys.exit(main())
