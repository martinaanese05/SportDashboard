"""Prove della sincronizzazione con un finto Garmin. Uso: python tools/test_sync.py"""
import json, os, sys, tempfile
from datetime import date, timedelta
from pathlib import Path
from demo_garmin import DemoGarmin, TZ, sync
from garmin_personal_api.errors import HttpError

T = date(2026, 12, 24)
def err(code, body=""): return HttpError(status_code=code, method="GET", url="x", response_text=body)
with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp); pw = "quattro parole a caso qui"; os.environ["DASHBOARD_PASSWORD"] = pw
    g = DemoGarmin(T - timedelta(days=3), days=90)
    assert sync.run(sync.Gate(g, interval=0), sync.SecretStore(out, pw), T - timedelta(days=3), TZ, 5) == 0
    assert not list(out.glob("**/*.json"))[1:], "solo il manifest e' in chiaro"
    st = sync.SecretStore(out, pw).load_index(); n = len(st["acts"]); files = {f.name for f in out.glob("a/*")}
    # giro successivo: solo novita', niente riscarichi
    g2 = DemoGarmin(T, days=93); calls = []; real = g2.download_activity
    old = {a["id"] for a in st["acts"]}; g2.acts = [a for a in g.acts] + [{**g2.acts[-1], "activityId": 1}]; g2.spec = {**g.spec, 1: g2.spec[max(g2.spec)]}
    g2.download_activity = lambda i: calls.append(i) or DemoGarmin.download_activity(g2, i)
    sync.run(sync.Gate(g2, interval=0), sync.SecretStore(out, pw), T, TZ, 5)
    st = sync.SecretStore(out, pw).load_index(); assert calls == [1] and len(st["acts"]) == n + 1 and str(T) in st["days"]
    # attivita' cancellata su Garmin
    g2.acts.pop(); sync.run(sync.Gate(g2, interval=0), sync.SecretStore(out, pw), T, TZ, 5)
    assert len(sync.SecretStore(out, pw).load_index()["acts"]) == n
    # password cambiata: riparte da zero
    os.environ["DASHBOARD_PASSWORD"] = "un'altra password lunga"
    s = sync.SecretStore(out, os.environ["DASHBOARD_PASSWORD"]); assert s.load_index() is None and not list(out.glob("**/*.bin"))
# errori dell'API
class C:
    def __init__(s, seq): s.seq = list(seq); s.tok = None
    def update_bearer_token(s, t): s.tok = t
    def f(s):
        x = s.seq.pop(0)
        if isinstance(x, Exception): raise x
        return x
slept = []; c = C([err(429, '{"retryInSeconds":7}'), err(503), err(401), "ok"])
assert sync.Gate(c, refresh=lambda: "nuovo", interval=0, sleep=slept.append)("f") == "ok" and c.tok == "nuovo" and slept[0] == 8
assert sync.Gate(C([err(403)]), interval=0)("f") is None
try: sync.Gate(C([err(401), err(401)]), refresh=lambda: "x", interval=0)("f"); raise SystemExit("doveva fallire")
except sync.KeyRejected: pass
print("TUTTO OK")
