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
    this.cache.clear(); this.rec = new Map();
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
