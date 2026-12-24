"""Finto account Garmin: genera dati di esempio nello stesso formato dell'API e li passa per la vera sincronizzazione."""
import io, json, math, os, random, shutil, sys, zipfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
sys.path.insert(0, str(Path(__file__).parent.parent / "sync"))
import sync
from garmin_fit_sdk import Encoder, Profile

M = Profile["mesg_num"]
R = random.Random(7)
TZ = ZoneInfo("Europe/Rome")
# punti di passaggio inventati nel golfo di Trieste
WAY = {
    "run": [(45.6735, 13.7530), (45.6790, 13.7500), (45.6840, 13.7440), (45.6885, 13.7365), (45.6930, 13.7290), (45.6975, 13.7205), (45.7010, 13.7140)],
    "row": [(45.6700, 13.7480), (45.6760, 13.7400), (45.6830, 13.7320), (45.6890, 13.7220), (45.6950, 13.7110), (45.7020, 13.7000), (45.7100, 13.6880)],
    "bike": [(45.6740, 13.7560), (45.6850, 13.7700), (45.6990, 13.7680), (45.7130, 13.7450), (45.7290, 13.7230), (45.7450, 13.6990), (45.7560, 13.6700), (45.7720, 13.6420), (45.7830, 13.6020)],
    "swim": [(45.6870, 13.7385), (45.6885, 13.7350), (45.6900, 13.7318), (45.6917, 13.7285), (45.6935, 13.7250)],
}
KINDS = {
    ("row", 0): ("rowing", "Canottaggio"), ("row", 1): ("indoor_rowing", "Vogatore"), ("run", 0): ("running", "Corsa"),
    ("bike", 0): ("road_biking", "Ciclismo su strada"), ("swim", 1): ("lap_swimming", "Nuoto in piscina"), ("swim", 0): ("open_water_swimming", "Nuoto in acque libere"),
}

def dist_m(a, b):
    k = math.cos(math.radians(a[0]))
    return math.hypot((b[0] - a[0]) * 111320, (b[1] - a[1]) * 111320 * k)

def track(sport, total, seed):
    """Andata e ritorno lungo i punti, con leggere variazioni."""
    r = random.Random(seed); off = r.uniform(-.0006, .0006)
    pts = [WAY[sport][0]]
    way = WAY[sport]
    dense = []
    for i in range(len(way) - 1):
        for j in range(20):
            t = j / 20
            p = [way[max(0, i - 1)], way[i], way[i + 1], way[min(len(way) - 1, i + 2)]]
            f = lambda a: .5 * ((2 * p[1][a]) + (-p[0][a] + p[2][a]) * t + (2 * p[0][a] - 5 * p[1][a] + 4 * p[2][a] - p[3][a]) * t * t + (-p[0][a] + 3 * p[1][a] - 3 * p[2][a] + p[3][a]) * t ** 3)
            dense.append((f(0), f(1)))
    cum = [0]
    for a, b in zip(dense, dense[1:]):
        cum.append(cum[-1] + dist_m(a, b))
    def at(d):
        half = total / 2
        back = d > half
        x = (total - d if back else d) % (2 * cum[-1])
        if x > cum[-1]: x = 2 * cum[-1] - x
        i = max(1, next((i for i, c in enumerate(cum) if c >= x), len(cum) - 1))
        f = (x - cum[i - 1]) / max(1e-9, cum[i] - cum[i - 1])
        y = dense[i - 1][0] + (dense[i][0] - dense[i - 1][0]) * f
        z = dense[i - 1][1] + (dense[i][1] - dense[i - 1][1]) * f
        side = .00035 if back else -.0001
        return y + side + off * .3, z + side + off
    return at

class DemoGarmin:
    def __init__(self, today, days=780):
        self.today, self.start = today, today - timedelta(days=days)
        self.days, self.acts, self.spec = {}, [], {}
        self.build()

    def build(self):
        aid, fatigue, n = 9_000_000_000, 0.0, (self.today - self.start).days
        for i in range(n + 1):
            d = self.start + timedelta(days=i)
            fit = i / n
            wd, load = d.weekday(), 0
            season = math.cos((d.timetuple().tm_yday - 200) / 365 * 2 * math.pi)
            plan = {0: None, 1: "row", 2: "run", 3: "swim", 4: None, 5: "row", 6: "bike" if season > -.3 else "run"}[wd]
            if plan and R.random() < .82 and not (d.month == 8 and 8 < d.day < 18):
                aid += 1; load = self.add(aid, d, plan, fit, season)
                if wd == 5 and R.random() < .3:
                    aid += 1; load += self.add(aid, d, "run", fit, season, True)
            fatigue = fatigue * .72 + load * .28
            hrv = 61 + 9 * fit - fatigue * .13 + R.gauss(0, 4.2)
            tot = max(270, R.gauss(442, 42) - (30 if wd in (4, 5) else 0))
            if i == n: tot, hrv = 461, 72
            deep, rem = tot * R.uniform(.14, .22), tot * R.uniform(.18, .26)
            score = round(min(97, max(38, 78 + (tot - 440) * .13 + R.gauss(0, 5) - fatigue * .05)))
            bed = R.gauss(-32, 32) + (55 if wd in (5, 6) else 0)
            self.days[d] = dict(hrv=round(hrv), tot=tot, deep=deep, rem=rem, awake=R.uniform(6, 38), score=score, bed=bed,
                rhr=round(52 - 5 * fit + fatigue * .045 + R.gauss(0, 1.1)), stress=round(27 + fatigue * .07 + R.gauss(0, 4)),
                steps=round(max(2500, R.gauss(8200, 2300) + load * 25)), bb=round(min(100, max(35, score + 6 + R.gauss(0, 5)))),
                im=round(load * .7 + R.uniform(5, 25)), vo=round(50 + 4.5 * fit + .5 * math.sin(i / 24), 1))

    def add(self, aid, d, sport, fit, season, short=False):
        indoor = {"row": season < -.35 or R.random() < .25, "swim": season < .55, "run": False, "bike": False}[sport]
        dist = {"row": R.choice([6000, 8000, 10000, 12000]) if not indoor else R.choice([5000, 6000, 8000, 10000]),
                "run": R.choice([5200, 7100, 8300, 10200, 12400, 16100]) * (.6 if short else 1), "bike": R.choice([32000, 41000, 52000, 68000, 84000]),
                "swim": R.choice([1200, 1500, 1800, 2000, 2400]) if indoor else R.choice([1100, 1600, 2100])}[sport]
        dist *= R.uniform(.97, 1.03) if not (indoor and sport == "swim") else 1
        speed = {"row": 3.55 + .32 * fit, "run": 3.02 + .38 * fit, "bike": 7.3 + .7 * fit, "swim": .84 + .11 * fit}[sport] * R.uniform(.95, 1.05)
        hr = R.gauss({"row": 151, "run": 153, "bike": 138, "swim": 134}[sport], 6)
        sec, key = dist / speed, KINDS[(sport, int(indoor))]
        hh = R.choice([7, 17, 18]) if d.weekday() < 5 else R.choice([8, 9, 10])
        if d == self.today: hh = 8
        at = datetime(d.year, d.month, d.day, hh, R.randrange(60))
        z = [max(0, 1 - abs(hr - c) / 26) for c in (108, 126, 142, 158, 174)]; tz = sum(z)
        load = sec / 60 * (hr / 150) ** 3 * 1.7
        self.spec[aid] = (sport, indoor, dist, sec, speed, hr, at)
        self.acts.append({"activityId": aid, "activityName": key[1], "activityType": {"typeKey": key[0]}, "startTimeLocal": at.strftime("%Y-%m-%d %H:%M:%S"),
            "duration": sec * 1.02, "movingDuration": sec, "distance": dist, "elevationGain": {"run": dist * .006, "bike": dist * .011}.get(sport),
            "averageHR": hr, "maxHR": hr + R.uniform(14, 28), "calories": sec / 60 * hr * .075, "activityTrainingLoad": load,
            "aerobicTrainingEffect": min(5, 1.6 + load / 75), "anaerobicTrainingEffect": R.uniform(0, 1.8), "avgPower": 265 * speed / 3.3 if sport == "run" else None,
            **{f"hrTimeInZone_{i + 1}": sec * v / tz for i, v in enumerate(z)}})
        return load

    def span(self, a, b):
        return [(d, v) for d, v in self.days.items() if a <= d <= b]

    def get_daily_summaries(self, a, b):
        return {"data": [{"calendarDate": str(d), "movement": {"steps": {"value": v["steps"]}}, "calories": {"burnedTotal": 2300 + v["im"] * 7},
            "heartRate": {"restingValue": v["rhr"]}, "stress": {"avgLevel": v["stress"]}, "bodyBattery": {"maxValue": v["bb"], "minValue": max(5, v["bb"] - 66)},
            "respiration": {"avgValue": 14.2}, "pulseOx": {"avgValue": 96.0}, "intensityMinutes": {"moderate": v["im"], "vigorous": 0}} for d, v in self.span(a, b)]}

    def stamps(self, d, v):
        a = datetime(d.year, d.month, d.day, tzinfo=TZ) + timedelta(minutes=v["bed"])
        return a, a + timedelta(minutes=v["tot"] + v["awake"])

    def get_daily_sleep_summaries(self, a, b):
        out = []
        for d, v in self.span(a, b):
            s, e = self.stamps(d, v)
            out.append({"calendarDate": str(d), "sleepTimeSeconds": v["tot"] * 60, "deepSleepSeconds": v["deep"] * 60, "remSleepSeconds": v["rem"] * 60,
                "lightSleepSeconds": (v["tot"] - v["deep"] - v["rem"]) * 60, "awakeSleepSeconds": v["awake"] * 60, "sleepStartTimestampGMT": s.timestamp() * 1000,
                "sleepEndTimestampGMT": e.timestamp() * 1000, "sleepScores": {"overall": {"value": v["score"]}}, "averageSpO2Value": 95.5, "averageRespirationValue": 13.8, "avgSleepStress": 17, "avgHeartRate": v["rhr"] + 5})
        return out

    def get_daily_hrv_summaries(self, a, b):
        out = []
        for d, v in self.span(a, b):
            w = [self.days[x]["hrv"] for x in (d - timedelta(days=i) for i in range(7)) if x in self.days]
            base = [self.days[x]["hrv"] for x in (d - timedelta(days=i) for i in range(60)) if x in self.days]
            m, wk = sum(base) / len(base), round(sum(w) / len(w))
            out.append({"calendarDate": str(d), "lastNightAvg": v["hrv"], "weeklyAvg": wk, "lastNight5MinHigh": v["hrv"] + 24,
                "baseline": {"balancedLow": round(m - 6), "balancedUpper": round(m + 7)}, "status": "BALANCED" if m - 6 <= wk <= m + 7 else "UNBALANCED"})
        return {"hrvSummaries": out}

    def get(self, path):
        a, b = map(date.fromisoformat, path.split("/")[-2:])
        return [{"generic": {"calendarDate": str(d), "vo2MaxPreciseValue": v["vo"]}} for d, v in self.span(a, b) if d.weekday() == 2]

    def get_daily_sleep(self, d):
        d = date.fromisoformat(d)
        if d not in self.days: return None
        v = self.days[d]; s, e = self.stamps(d, v); r = random.Random(d.toordinal()); t, lv = s, []
        cyc = 0
        while t < e:
            for stage, lo, hi in ((1, 12, 28), (0, max(4, 34 - cyc * 9), max(8, 44 - cyc * 9)), (1, 14, 28), (2, 8 + cyc * 7, 14 + cyc * 8), (3, 1, 5)):
                if stage == 3 and r.random() < .4: continue
                n = min(e, t + timedelta(minutes=r.uniform(lo, hi)))
                if n > t: lv.append({"startGMT": t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.0"), "endGMT": n.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.0"), "activityLevel": float(stage)})
                t = n
            cyc += 1
        return {"dailySleepDTO": {"calendarDate": str(d)}, "sleepLevels": lv}

    def get_daily_hrv(self, d):
        d = date.fromisoformat(d)
        if d not in self.days: return None
        v = self.days[d]; s, e = self.stamps(d, v); r = random.Random(d.toordinal() + 1); out, t, x = [], s, 0
        while t < e:
            x = x * .8 + r.gauss(0, 5)
            out.append({"hrvValue": round(v["hrv"] + x + 8 * math.sin((t - s).seconds / 5200)), "readingTimeGMT": t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.0")}); t += timedelta(minutes=5)
        return {"hrvReadings": out}

    def get_daily_body_battery(self, a, b):
        out = []
        for d, v in self.span(a, b):
            m0 = datetime(d.year, d.month, d.day, tzinfo=TZ); wake = v["bed"] + v["tot"] + v["awake"]; pts = []
            end = 20 * 60 if d == self.today else 1440
            for m in range(0, end, 15):
                lvl = v["bb"] - (wake - m) * .13 if m < wake else v["bb"] - (m - wake) * .066 - (9 if m > wake + 150 else 0)
                pts.append([(m0 + timedelta(minutes=m)).timestamp() * 1000, round(max(5, lvl))])
            out.append({"date": str(d), "bodyBatteryValuesArray": pts})
        return out

    def get_heart_rate_zones(self):
        return [{"sport": "DEFAULT", "zone1Floor": 98, "zone2Floor": 117, "zone3Floor": 137, "zone4Floor": 156, "zone5Floor": 176}]

    def search_activities(self, start, limit):
        return sorted(self.acts, key=lambda a: a["startTimeLocal"], reverse=True)[start:start + limit]

    def download_activity(self, aid):
        sport, indoor, dist, sec, speed, hr, at = self.spec[aid]
        r = random.Random(aid); enc = Encoder(); t0 = at.replace(tzinfo=TZ).astimezone(timezone.utc)
        w = enc.write_mesg
        w({"mesg_num": M["FILE_ID"], "type": "activity", "manufacturer": "garmin", "time_created": t0, "serial_number": 1})
        path = None if indoor else track(sport, dist, aid)
        step, t, d, x = 5, 0, 0.0, 0.0
        cad0 = {"row": 23, "run": 84, "bike": 0, "swim": 0}[sport]
        while d < dist and t < sec * 1.3:
            x = x * .93 + r.gauss(0, .022)
            hill = math.sin(d / (2600 if sport == "bike" else 1500)) if sport in ("run", "bike") else 0
            fast = .1 if sport in ("row", "run") and aid % 3 == 0 and int(d / 1000) % 2 else 0
            v = max(.3, speed * (1 + x + fast - hill * (.16 if sport == "bike" else .05)))
            h = hr - 34 * math.exp(-t / 170) + x * 60 + fast * 90 + 7 * t / sec + hill * 3
            m = {"mesg_num": M["RECORD"], "timestamp": t0 + timedelta(seconds=t), "heart_rate": int(h), "distance": d, "enhanced_speed": v}
            if path:
                la, lo = path(d); m["position_lat"], m["position_long"] = int(la * 2 ** 31 / 180), int(lo * 2 ** 31 / 180)
            if sport in ("run", "bike"): m["enhanced_altitude"] = 12 + (hill + 1) * (110 if sport == "bike" else 9)
            if cad0: m["cadence"] = int(cad0 + (v / speed - 1) * 18 + r.gauss(0, .6))
            if sport == "run": m["power"] = int(265 * v / 3.3)
            if not (sport == "swim" and indoor) or t % 10 == 0: w(m)
            d += v * step; t += step
        if sport == "swim" and indoor:
            tt = 0
            for i in range(int(dist / 25)):
                stroke = "breaststroke" if i % 12 > 9 else "freestyle"
                s = 25 / speed * r.uniform(.94, 1.06) * (1.12 if stroke != "freestyle" else 1)
                w({"mesg_num": M["LENGTH"], "timestamp": t0 + timedelta(seconds=tt), "total_timer_time": s, "total_elapsed_time": s, "total_strokes": r.choice([10, 11, 11, 12, 13]), "swim_stroke": stroke, "length_type": "active"}); tt += s
                if i % 8 == 7:
                    w({"mesg_num": M["LENGTH"], "timestamp": t0 + timedelta(seconds=tt), "total_timer_time": 20.0, "total_elapsed_time": 20.0, "length_type": "idle"}); tt += 20
        ses = {"mesg_num": M["SESSION"], "timestamp": t0 + timedelta(seconds=t), "start_time": t0, "total_timer_time": sec, "total_elapsed_time": sec, "total_distance": dist,
               "sport": {"row": "rowing", "run": "running", "bike": "cycling", "swim": "swimming"}[sport]}
        if cad0: ses["avg_cadence"] = cad0 + r.choice([-2, -1, 0, 0, 1, 2])
        if sport == "swim" and indoor: ses["pool_length"] = 25.0
        w(ses)
        z = io.BytesIO()
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as f: f.writestr(f"{aid}_ACTIVITY.fit", bytes(enc.close()))
        return z.getvalue()

def gate_for(today): return sync.Gate(DemoGarmin(today), interval=0)

if __name__ == "__main__":
    out = Path(sys.argv[1]); shutil.rmtree(out, ignore_errors=True)
    today = date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else date.today()
    store = sync.PlainStore(out)
    sync.run(gate_for(today), store, today, TZ, 30, demo=True)
    p = out / "index.json"; idx = json.loads(p.read_text())
    for i, a in enumerate(idx["acts"]):
        if i >= 45 and a.get("f"):
            (out / "a" / f"{a['f']}.json").unlink(missing_ok=True); a["f"] = None
    p.write_text(json.dumps(idx, separators=(",", ":"), ensure_ascii=False))
