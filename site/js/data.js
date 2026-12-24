"use strict";
/** Carica i dati: in chiaro se di esempio, altrimenti li decifra sul dispositivo. */
const Data = {
  idx: null, man: null, key: null, today: null, byId: new Map(), cache: new Map(),

  async manifest() {
    if (window.__DEMO__) return window.__DEMO__.manifest;
    const r = await fetch("data/manifest.json", {cache: "no-store"});
    if (!r.ok) throw new Error("manifest");
    return r.json();
  },

  db() {
    return new Promise((res, rej) => {
      const q = indexedDB.open("sport-dashboard", 1);
      q.onupgradeneeded = () => q.result.createObjectStore("k");
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
  },
  async store(mode, fn) {
    try {
      const db = await this.db();
      return await new Promise((res, rej) => {
        const t = db.transaction("k", mode), q = fn(t.objectStore("k"));
        t.oncomplete = () => { db.close(); res(q.result); }; t.onerror = () => rej(t.error);
      });
    } catch { return null; }
  },

  /** true = dati pronti, false = serve la password */
  async open(password) {
    this.man = await this.manifest();
    if (this.man.enc) {
      if (password) this.key = await this.derive(password);
      else {
        const saved = await this.store("readonly", s => s.get("key"));
        if (!saved || saved.salt !== this.man.salt) return false;
        this.key = saved.key;
      }
    }
    try { this.use(await this.file("index")); }
    catch (e) { if (e.name === "OperationError") return false; throw e; }
    if (password) await this.store("readwrite", s => s.put({salt: this.man.salt, key: this.key}, "key"));
    return true;
  },

  async derive(password) {
    const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.trim()), "PBKDF2", false, ["deriveKey"]);
    const salt = Uint8Array.from(this.man.salt.match(/../g), h => parseInt(h, 16));
    return crypto.subtle.deriveKey({name: "PBKDF2", hash: "SHA-256", salt, iterations: this.man.iter}, raw, {name: "AES-GCM", length: 256}, false, ["decrypt"]);
  },

  async file(name) {
    if (window.__DEMO__) return window.__DEMO__.files[name];
    const r = await fetch(`data/${name}.${this.man.enc ? "bin" : "json"}?v=${encodeURIComponent(name === "index" ? this.man.updated : this.man.salt || 1)}`);
    if (!r.ok) throw new Error(name);
    if (!this.man.enc) return r.json();
    const b = new Uint8Array(await r.arrayBuffer());
    const zip = await crypto.subtle.decrypt({name: "AES-GCM", iv: b.slice(0, 12)}, this.key, b.slice(12));
    return new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream("gzip"))).json();
  },

  use(idx) {
    this.idx = idx;
    this.byId = new Map(idx.acts.map(a => [String(a.id), a]));
    const days = Object.keys(idx.days);
    this.last = days.filter(d => idx.days[d].sl || idx.days[d].hv).pop() || days[days.length - 1] || localToday();
    this.today = this.man.demo ? days[days.length - 1] : localToday();
    this.cache.clear(); this.rec = new Map(); this.vo2c = undefined;
  },

  async detail(a) {
    if (!a.f) return null;
    if (!this.cache.has(a.f)) this.cache.set(a.f, await this.file("a/" + a.f));
    return this.cache.get(a.f);
  },

  async changed() {
    if (window.__DEMO__) return false;
    const m = await this.manifest();
    return m.updated !== this.man.updated || m.salt !== this.man.salt || m.error !== this.man.error;
  },
  async forget() { this.key = null; await this.store("readwrite", s => s.delete("key")); },

  day(d) { return this.idx.days[d] || {}; },
  range(n, end = this.today) { return Array.from({length: n}, (_, i) => addDays(end, i - n + 1)); },
  acts(sp, from, to) { return this.idx.acts.filter(a => (!sp || a.sp === sp) && (!from || a.t.slice(0, 10) >= from) && (!to || a.t.slice(0, 10) <= to)); },

  /**
   * VO2 max stimato su tutti gli sport.
   * Da ogni allenamento: lavoro svolto (dal passo) diviso la quota di riserva cardiaca usata.
   * Ogni sport ha una sua scala, tarata sui valori Garmin dello stesso periodo; gli sport piu' costanti pesano di piu'.
   */
  vo2All() {
    if (this.vo2c !== undefined) return this.vo2c;
    this.vo2c = null;
    const days = Object.keys(this.idx.days), num = d => diffDays("2000-01-01", d), med = a => { a = a.slice().sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
    const garmin = days.filter(d => this.day(d).vo).map(d => [num(d), this.day(d).vo]);
    const rest = days.filter(d => this.day(d).rhr).map(d => [num(d), this.day(d).rhr]);
    const tops = this.idx.acts.map(a => a.hx).filter(v => v > 120 && v < 215).sort((a, b) => b - a);
    if (garmin.length < 3 || rest.length < 14 || tops.length < 10) return null;
    const max = Math.max(med(tops.slice(0, 7)), this.idx.zones ? this.idx.zones[4] + 5 : 0);
    const near = (list, t, lim) => { let lo = 0, hi = list.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; list[m][0] <= t ? lo = m : hi = m; } const b = Math.abs(list[lo][0] - t) <= Math.abs(list[hi][0] - t) ? list[lo] : list[hi]; return Math.abs(b[0] - t) <= lim ? b[1] : null; };
    const work = (a, v) => a.sp === "run" ? v * (12 + 54 * Math.min(.15, (a.up || 0) / a.d)) : a.sp === "bike" ? .049 * v + .0024 * v ** 3 + 5.9 * (a.up || 0) / a.m : v ** 3;
    const names = {run: ["Corsa", "Tapis roulant"], row: ["Canottaggio in acqua", "Vogatore"], bike: ["Ciclismo", null], swim: ["Nuoto in acque libere", "Nuoto in piscina"]}, groups = {};
    for (const a of this.idx.acts) {
      const name = names[a.sp]?.[a.in ? 1 : 0], t = num(a.t);
      if (!name || !a.d || !a.hr || a.m < 900 || a.m > 14400) continue;
      const r = near(rest, t, 30); if (!r) continue;
      const used = (a.hr - r) / (max - r); if (used < .5 || used > .97) continue;
      (groups[name] ||= {sp: a.sp, l: []}).l.push({t, raw: work(a, a.d / a.m) / used, g: near(garmin, t, 60)});
    }
    const all = [], by = [];
    for (const [name, {sp, l}] of Object.entries(groups)) {
      const ref = l.filter(q => q.g); if (ref.length < 5) continue;
      const k = med(ref.map(q => (q.g - 3.5) / q.raw));
      const good = l.map(q => ({t: q.t, v: 3.5 + k * q.raw, g: q.g})).filter(q => q.v > 20 && q.v < 90 && (!q.g || Math.abs(q.v / q.g - 1) < .25));
      const spread = Math.max(.03, sd(good.filter(q => q.g).map(q => q.v / q.g)) || .2);
      good.forEach(q => all.push({t: q.t, v: q.v, w: 1 / spread ** 2}));
      by.push({name, sp, l: good});
    }
    if (all.length < 8) return null;
    const at = (list, t) => { const p = list.filter(q => q.t <= t && q.t > t - 56).map(q => ({v: q.v, w: (q.w || 1) * Math.exp((q.t - t) / 21)})); return p.length < 4 ? null : sum(p.map(q => q.v * q.w)) / sum(p.map(q => q.w)); };
    const from = this.idx.acts[this.idx.acts.length - 1].t.slice(0, 10), x = [];
    for (let d = this.today; d >= from; d = addDays(d, -7)) x.unshift(d);
    const v = x.map(d => at(all, num(d))), g = x.map(d => near(garmin, num(d), 7)), li = v.findLastIndex(ok), now = num(this.today);
    if (li < 1) return null;
    this.vo2c = {x, v, g, last: v[li], lastDay: x[li], sports: by.map(b => { const r = b.l.filter(q => q.t > now - 90); return {name: b.name, sp: b.sp, n: r.length, v: r.length > 2 ? med(r.map(q => q.v)) : null}; }).sort((a, b) => b.n - a.n)};
    return this.vo2c;
  },

  /** Indice di recupero 0-100: HRV 40%, sonno 30%, battito a riposo 20%, Body Battery 10%. */
  recovery(d) {
    if (this.rec.has(d)) return this.rec.get(d);
    const x = this.day(d), parts = [];
    const z = (v, get, n) => {
      if (!ok(v)) return null;
      const base = this.range(n, addDays(d, -1)).map(k => get(this.day(k))).filter(ok);
      return base.length < 10 ? null : (v - mean(base)) / Math.max(sd(base), 1);
    };
    const h = z(x.hv?.n, k => k.hv?.n, 60), r = z(x.rhr, k => k.rhr, 30);
    if (h !== null) parts.push(["HRV", clamp(68 + 18 * h, 5, 100), .4]);
    if (ok(x.sl?.s)) parts.push(["Sonno", x.sl.s, .3]);
    if (r !== null) parts.push(["Battito a riposo", clamp(68 - 18 * r, 5, 100), .2]);
    if (ok(x.bh)) parts.push(["Body Battery", x.bh, .1]);
    const w = sum(parts.map(p => p[2]));
    const out = w < .5 ? null : {v: Math.round(sum(parts.map(p => p[1] * p[2])) / w), parts};
    this.rec.set(d, out);
    return out;
  },
};
