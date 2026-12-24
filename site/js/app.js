"use strict";
const MENU = ["oggi", "sonno", "recupero", "attivita", "row", "run", "bike", "swim", "altri", "ironman", "mappa"];
const App = {
  map: null, seen: Date.now(),
  name: () => Local.get("name", "").trim() || "Sport Dashboard",
  theme() { const t = Local.get("theme", "auto"); t === "auto" ? document.documentElement.removeAttribute("data-theme") : document.documentElement.setAttribute("data-theme", t); },
  title() { document.title = this.name(); $('meta[name="apple-mobile-web-app-title"]')?.setAttribute("content", this.name()); },
  color: k => SPORT[k]?.color || {sonno: "var(--rem)", recupero: "var(--accent)", ironman: "var(--bad)"}[k],

  async start() {
    this.theme(); this.title();
    try { await Data.open() ? this.render() : this.lock(); }
    catch (e) { console.error(e); $("#app").innerHTML = '<div class="lock"><div style="text-align:center"><h1>Dati non disponibili</h1><p class="sub">Controlla la connessione e riprova.</p><button class="btn" data-retry>Riprova</button></div></div>'; }
  },

  lock() {
    $("#app").innerHTML = `<div class="lock"><form><img src="icons/icon-192.png" alt=""><h1>${esc(this.name())}</h1><p class="sub">Inserisci la password. La chiediamo una volta sola su questo dispositivo.</p><input type="password" aria-label="Password" autocomplete="current-password" required><button class="btn">Entra</button><p class="err" role="alert"></p></form></div>`;
    const f = $("form"), i = $("input", f), b = $("button", f);
    f.addEventListener("submit", async e => {
      e.preventDefault(); b.disabled = true; b.textContent = "Apro…"; $(".err", f).textContent = "";
      let good = false, bad = "Password non corretta.";
      try { good = await Data.open(i.value); } catch { bad = "Connessione assente. Riprova."; }
      if (good) return this.render();
      b.disabled = false; b.textContent = "Entra"; $(".err", f).textContent = bad; i.select();
    });
  },

  route() { const [a, b] = location.hash.replace(/^#\/?/, "").split("/"); return a === "a" && b ? ["a", b] : [TITLES[a] ? a : "oggi"]; },

  render(keep) {
    const [r, id] = this.route(), y = scrollY;
    if (this.map) { this.map.remove(); this.map = null; }
    Charts.reset();
    const v = r === "a" ? Views.attivitaSingola(id) : ORDER.includes(r) ? Views.sport(r) : Views[r](), cur = r === "a" ? (Data.byId.get(id)?.sp === "other" ? "altri" : "attivita") : r;
    const link = k => `<a href="#/${k}"${k === cur ? ' aria-current="page"' : ""}>${icon(k, this.color(k))}<span>${TITLES[k]}</span></a>`;
    this.links = [...MENU, "impostazioni"].map(link).join("");
    $("#app").innerHTML = `<nav class="side" aria-label="Sezioni"><div class="name">${esc(this.name())}</div>${this.links}</nav><div class="shell"><header class="top">${v.back ? `<button class="round" data-back aria-label="Indietro">${icon("back")}</button>` : ""}<div class="brand">${esc(this.name())}</div>${r === "impostazioni" ? "" : `<a class="round" href="#/impostazioni" aria-label="Impostazioni">${icon("impostazioni")}</a>`}</header><main><h1>${v.title}</h1><p class="sub">${v.sub}</p>
      ${Data.man.error === "key" ? '<div class="alert"><b>Chiave Garmin scaduta.</b> Creane una nuova in Garmin Connect e aggiorna GARMIN_API_KEY su GitHub. I dati qui sotto sono gli ultimi ricevuti.</div>' : ""}${Data.man.demo ? '<div class="demo">Dati di esempio: percorsi e valori sono inventati.</div>' : ""}${v.html}</main></div>
      <button class="menu" data-menu aria-haspopup="dialog">${icon("menu")}<span>${TITLES[cur]}</span></button>`;
    Charts.mount(); v.after?.($("#app"));
    scrollTo(0, keep ? y : 0);
  },

  sheet() {
    const s = document.createElement("div"); s.className = "sheet"; s.setAttribute("role", "dialog"); s.setAttribute("aria-modal", "true"); s.setAttribute("aria-label", "Sezioni");
    s.innerHTML = `<nav><div class="items">${this.links}</div></nav>`;
    const close = () => { s.remove(); removeEventListener("keydown", key); $("[data-menu]")?.focus({preventScroll: true}); }, key = e => e.key === "Escape" && close();
    s.addEventListener("click", e => { if (e.target === s || e.target.closest("a")) close(); });
    addEventListener("keydown", key); document.body.append(s); $("a[aria-current]", s)?.focus({preventScroll: true});
  },

  async refresh() {
    if (!Data.idx || Date.now() - this.seen < 3e5) return;
    this.seen = Date.now();
    try { if (await Data.changed()) await Data.open() ? this.render(true) : this.lock(); } catch { /* offline: restano i dati gia' aperti */ }
  },
};

addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const s = b.dataset;
  if ("menu" in s) App.sheet();
  else if ("back" in s) history.length > 1 ? history.back() : location.hash = "#/attivita";
  else if ("retry" in s) location.reload();
  else if (s.set === "theme") { Local.set("theme", s.v); App.theme(); App.render(true); }
  else if (s.set) { UI[s.set] = isNaN(s.v) || s.v === "" ? s.v : +s.v; if (s.set === "sport") UI.shown = 25; App.render(true); }
  else if (s.night) { UI.night += +s.night; App.render(true); }
  else if ("more" in s) { UI.shown += 25; App.render(true); }
  else if ("moreother" in s) { UI.more += 25; App.render(true); }
  else if (s.all) { UI.sport = s.all; UI.shown = 25; location.hash = "#/attivita"; }
  else if ("name" in s) { Local.set("name", $("#nm").value.trim()); App.title(); App.render(true); $("[data-name]").textContent = "Salvato"; }
  else if ("lock" in s) { await Data.forget(); App.lock(); }
});
addEventListener("hashchange", () => Data.idx && App.render());
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => Charts.mount(), 150); });
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && App.refresh());
App.start();
