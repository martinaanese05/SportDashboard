"use strict";
const UI = {sleep: 30, rec: 30, night: 0, sport: "", shown: 25, map: "", iron: 365, kind: "", more: 25};

const card = (title, body, o = {}) => `<section class="card${o.span ? " span" : ""}">${title ? `<div class="hd"><h2>${title}</h2>${o.go ? `<a class="go" href="#/${o.go}">${o.goText || "Vedi tutto"}</a>` : o.right ? `<span class="mut">${o.right}</span>` : ""}</div>` : ""}${body}</section>`;
const note = t => t ? `<p class="note">${t}</p>` : "";
const tile = (l, v, u = "", n = "") => `<div class="tile"><div class="l">${l}</div><div class="v">${v}${u ? `<small>${u}</small>` : ""}</div>${n ? `<div class="n">${n}</div>` : ""}</div>`;
const seg = (key, opts, cur) => `<div class="seg" role="group">${opts.map(([v, t]) => `<button data-set="${key}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${t}</button>`).join("")}</div>`;
const legend = items => `<div class="legend">${items.map(([n, c, v]) => `<span><i style="background:${c}"></i>${n}${v ? `<b>${v}</b>` : ""}</span>`).join("")}</div>`;
const PERIODS = [[7, "7 g"], [30, "30 g"], [90, "3 mesi"], [365, "1 anno"], [9999, "Tutto"]];
const TITLES = {oggi: "Oggi", sonno: "Sonno", recupero: "HRV e recupero", attivita: "Attività", row: "Canottaggio", run: "Corsa", bike: "Ciclismo", swim: "Nuoto", altri: "Altri sport", ironman: "Verso l'Ironman", mappa: "Mappa", impostazioni: "Impostazioni"};

/** Serie giornaliera; oltre 3 mesi diventa media settimanale o mensile. */
function series(n, getters) {
  const first = Object.keys(Data.idx.days)[0] || Data.today;
  n = clamp(n, 7, Math.max(7, diffDays(first, Data.today) + 1));
  const days = Data.range(n), size = n > 800 ? "m" : n > 100 ? "w" : "d", groups = new Map();
  days.forEach(d => { const k = size === "m" ? d.slice(0, 7) + "-01" : size === "w" ? monday(d) : d; groups.has(k) ? groups.get(k).push(d) : groups.set(k, [d]); });
  const keys = [...groups.keys()];
  return {
    x: keys.map(k => size === "m" ? fmtDate(k, {month: "long", year: "numeric"}) : size === "w" ? "Sett. del " + fmtDate(k) : fmtDate(k, {weekday: "short", day: "numeric", month: "short"})),
    lab: keys.map(k => size === "m" ? fmtDate(k, {month: "short", year: "2-digit"}) : size === "w" ? fmtDate(k, {month: "short", year: "2-digit"}) : n <= 7 ? fmtDate(k, {weekday: "short"}) : fmtDate(k)),
    v: getters.map(g => keys.map(k => mean(groups.get(k).map(d => g(Data.day(d)))))), size, days,
  };
}

const level = v => v >= 70 ? ["Buono", "var(--good)"] : v >= 45 ? ["Nella media", "var(--mid)"] : ["Basso", "var(--bad)"];
const sleepWord = s => s >= 90 ? "Eccellente" : s >= 80 ? "Buono" : s >= 60 ? "Discreto" : "Scarso";

/* ---------- commenti, nello stile asciutto di Garmin ---------- */
function sayRecovery(r, d) {
  if (!r) return "Serve qualche altra notte con l'orologio al polso per calcolare il recupero.";
  const x = r.parts.slice().sort((a, b) => a[1] - b[1]), low = x[0], best = x[x.length - 1];
  if (r.v >= 70) return `Il corpo ha recuperato. Il contributo maggiore arriva da: ${best[0] === "HRV" ? "HRV" : best[0].toLowerCase()}.`;
  if (r.v >= 45) return `Recupero parziale. Il valore più basso è: ${low[0] === "HRV" ? "HRV" : low[0].toLowerCase()}.`;
  return `Recupero basso, soprattutto per: ${low[0] === "HRV" ? "HRV" : low[0].toLowerCase()}. Un allenamento leggero o il riposo aiutano a recuperare.`;
}
function saySleep(s) {
  if (!s) return "";
  const base = mean(Data.range(30, addDays(Data.last, -1)).map(d => Data.day(d).sl?.t)), diff = base ? s.t - base : 0;
  const deep = s.d / s.t, rem = s.r / s.t;
  const a = Math.abs(diff) < 20 ? "Durata in linea con le ultime 30 notti." : `Hai dormito ${hm(Math.abs(diff))} ${diff > 0 ? "in più" : "in meno"} rispetto alla media delle ultime 30 notti.`;
  const b = deep < .13 ? "Poco sonno profondo." : rem < .17 ? "Poco sonno REM." : s.w > 45 ? "Diversi momenti di veglia." : "Fasi ben distribuite.";
  return `${a} ${b}`;
}
function sayHrv(h) {
  if (!h || !ok(h.w)) return "Il tuo intervallo abituale compare dopo circa tre settimane di notti registrate.";
  if (!ok(h.lo) || !ok(h.up)) return "Intervallo abituale non ancora disponibile.";
  return h.w < h.lo ? `La media di 7 giorni (${h.w} ms) è sotto il tuo intervallo abituale. Carico, stress o poco sonno possono abbassarla.`
    : h.w > h.up ? `La media di 7 giorni (${h.w} ms) è sopra il tuo intervallo abituale.`
    : `HRV equilibrata: la media di 7 giorni (${h.w} ms) è nel tuo intervallo abituale.`;
}

/* ---------- pezzi riusati ---------- */
const actRow = a => `<a class="act" href="#/a/${a.id}"><span class="th">${thumb(a)}</span><span class="m"><b>${esc(a.n || (a.sp === "other" ? kindName(a.k) : SPORT[a.sp].name))}</b><span class="mut">${fmtDate(a.t, {weekday: "short", day: "numeric", month: "short", ...(a.t.slice(0, 4) !== Data.today.slice(0, 4) ? {year: "numeric"} : {})})}, ${a.t.slice(11, 16)}</span></span><span class="r"><b>${a.d ? distTxt(a.sp, a.d) : dur(a.m || a.s)}</b><span class="mut">${a.d && a.sp !== "other" ? pace(a.sp, a.d / a.m) : a.hr ? `${a.hr} bpm` : ""}</span></span></a>`;

function weekCard(o) {
  const w0 = monday(Data.today), n = o.n || 8, weeks = Array.from({length: n}, (_, i) => addDays(w0, (i - n + 1) * 7));
  const kinds = [...ORDER, "other"].filter(s => Data.acts(s, weeks[0]).length);
  const val = (s, w) => sum(Data.acts(s, w, addDays(w, 6)).map(a => a.m || a.s)) / 3600;
  const now = sum(Data.acts(null, w0).map(a => a.m || a.s)) / 60, prev = sum(Data.acts(null, addDays(w0, -7), addDays(Data.today, -7)).map(a => a.m || a.s)) / 60;
  const diff = now - prev;
  return card("Settimana", `<div class="big">${hm(now)}</div>${barChart({x: weeks.map(w => "Sett. del " + fmtDate(w)), lab: weeks.map(w => fmtDate(w)), series: kinds.map(s => ({name: SPORT[s].name, c: SPORT[s].color, v: weeks.map(w => val(s, w))})), f: v => hm(v * 60), tick: v => nf(v, v % 1 ? 1 : 0) + " h", h: 160, label: "Ore di allenamento per settimana"})}${legend(kinds.map(s => [SPORT[s].name, SPORT[s].color]))}${note(Math.abs(diff) < 10 ? "Volume in linea con lo stesso punto della settimana scorsa." : `${hm(Math.abs(diff))} in ${diff > 0 ? "più" : "meno"} rispetto allo stesso punto della settimana scorsa.`)}`, {go: "attivita", ...o});
}

function zonesCard(z, title = "Zone di frequenza cardiaca", o = {}) {
  const t = sum(z || []); if (!t) return "";
  const names = ["Riscaldamento", "Facile", "Aerobica", "Soglia", "Massima"], col = ["var(--other)", "var(--row)", "var(--bike)", "var(--run)", "var(--bad)"];
  const lim = Data.idx.zones;
  return card(title, `${z.map((s, i) => `<div class="zone" title="${names[i]}"><span>Zona ${i + 1}</span><div class="bar"><i style="width:${s / t * 100}%;background:${col[i]}"></i></div><span>${t > 36000 ? `${nf(s / 3600, 1)} h` : dur(s)}</span></div>`).reverse().join("")}${lim ? note(`Zona 2: ${lim[1]}–${lim[2] - 1} bpm. Zona 4: ${lim[3]}–${lim[4] - 1} bpm.`) : ""}`, o);
}
const stageLegend = s => legend([["Profondo", "var(--deep)", hm(s.d)], ["Leggero", "var(--light)", hm(s.l)], ["REM", "var(--rem)", hm(s.r)], ["Sveglio", "var(--awake)", hm(s.w)]]);

/* ---------- pagine ---------- */
const Views = {
  oggi() {
    const d = Data.last, x = Data.day(d), r = Data.recovery(d), s = x.sl, late = d !== Data.today;
    const bb = Data.idx.bb[Data.today] || Data.idx.bb[d], now = bb?.[bb.length - 1], [word, col] = r ? level(r.v) : ["In attesa", "var(--other)"];
    const days = Data.range(14, d), lastAct = Data.idx.acts[0];
    return {
      title: "Oggi", sub: longDate(Data.today),
      html: `${late ? `<div class="demo">Ultima notte ricevuta: ${longDate(d).toLowerCase()}. I nuovi dati arrivano dopo la sincronizzazione dell'orologio.</div>` : ""}<div class="grid">
      <section class="card span hero">${ring(r?.v, 196, 18, col, `<b>${r?.v ?? "–"}</b><span>Recupero</span>`)}
        <div style="width:100%"><div class="state">${word}</div><p class="note" style="margin:4px 0 16px">${sayRecovery(r, d)}</p>
        <div class="pair"><a class="mini" href="#/sonno">${ring(s?.s, 62, 7, "var(--rem)", `<b>${s?.s ?? "–"}</b>`)}<span><strong>Sonno</strong><em>${ok(s?.s) ? sleepWord(s.s) : "Nessun dato"}</em></span></a>
        <a class="mini" href="#/recupero">${ring(now?.[1] ?? x.bh, 62, 7, "var(--accent)", `<b>${now?.[1] ?? x.bh ?? "–"}</b>`)}<span><strong>Energia</strong><em>${now ? "alle " + clockTs(now[0]) : "Massimo del giorno"}</em></span></a></div></div></section>
      ${s ? card("Sonno", `<div class="big">${hm(s.t)}</div><p class="mut" style="margin:2px 0 12px">${ok(s.a) ? `${clock(s.a)} – ${clock(s.b)}` : ""}</p>${Data.idx.nights[d]?.lv?.length ? hypno(Data.idx.nights[d].lv) : ""}${stageLegend(s)}${note(saySleep(s))}`, {go: "sonno"}) : ""}
      ${x.hv ? card("HRV notturna", `<div class="big">${x.hv.n ?? "–"}<small>ms</small></div><p class="mut" style="margin:2px 0 6px">Media 7 giorni: ${x.hv.w ?? "–"} ms</p>${lineChart({x: days.map(k => fmtDate(k, {weekday: "short", day: "numeric", month: "short"})), lab: days.map(k => fmtDate(k)), series: [{name: "HRV", c: "var(--accent)", v: days.map(k => Data.day(k).hv?.n), f: v => nf(v) + " ms", end: true}], band: {lo: days.map(k => Data.day(k).hv?.lo), up: days.map(k => Data.day(k).hv?.up)}, h: 160, label: "HRV delle ultime due settimane"})}${note(sayHrv(x.hv))}`, {go: "recupero"}) : ""}
      ${bb ? card("Energia", `${bbChart(bb)}${note(sayBattery(bb))}`, {go: "recupero"}) : ""}
      ${weekCard({})}
      ${lastAct ? card("Ultimo allenamento", `${actRow(lastAct)}${lastAct.te ? note(sayEffect(lastAct)) : ""}`, {go: "attivita", span: true}) : ""}
      </div>`,
    };
  },

  sonno() {
    const list = Data.range(14, Data.last).filter(d => Data.day(d).sl).reverse();
    UI.night = clamp(UI.night, 0, Math.max(0, list.length - 1));
    const d = list[UI.night], s = d && Data.day(d).sl, n = d && Data.idx.nights[d];
    const q = series(UI.sleep, [x => x.sl?.d / 60, x => x.sl?.l / 60, x => x.sl?.r / 60, x => x.sl?.s, x => x.sl?.a, x => x.sl?.b, x => x.sl?.t]);
    const nights = q.days.map(k => Data.day(k).sl).filter(Boolean), bed = nights.map(k => k.a).filter(ok), spread = sd(bed);
    return {
      title: "Sonno", sub: "Come hai dormito, notte per notte",
      html: `<div class="grid">${s ? `<section class="card span"><div class="nav2"><button class="round" style="background:var(--fill)" data-night="1" aria-label="Notte precedente" ${UI.night >= list.length - 1 ? "disabled" : ""}>${icon("back")}</button><h2>${longDate(d)}</h2><button class="round" style="background:var(--fill)" data-night="-1" aria-label="Notte successiva" ${UI.night ? "" : "disabled"}>${icon("next")}</button></div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px"><div><div class="big">${hm(s.t)}</div><span class="mut">${ok(s.a) ? `${clock(s.a)} – ${clock(s.b)}` : ""}</span></div>${ring(s.s, 74, 8, "var(--rem)", `<b style="font-size:23px;letter-spacing:-.02em">${s.s ?? "–"}</b>`)}</div>
        ${n?.lv?.length ? hypno(n.lv) : ""}${stageLegend(s)}${UI.night ? "" : note(saySleep(s))}
        <div class="tiles" style="margin-top:18px">${tile("Battito medio", s.hr ?? "–", "bpm")}${tile("Respirazione", nf(s.rsp, 1), "atti/min")}${tile("Ossigeno", nf(s.ox), "%")}${tile("Stress nel sonno", s.str ?? "–")}</div></section>` : card("", '<p class="mut">Nessuna notte registrata.</p>', {span: true})}
        <div class="span" style="margin-top:8px">${seg("sleep", PERIODS, UI.sleep)}<div class="tiles">${tile("Durata media", hm(mean(nights.map(k => k.t))))}${tile("Punteggio medio", nf(mean(nights.map(k => k.s))))}${tile("A letto alle", bed.length ? clock(mean(bed)) : "–")}${tile("Regolarità", ok(spread) ? `± ${nf(spread)}` : "–", "min")}</div></div>
        ${card("Durata e fasi", barChart({x: q.x, lab: q.lab, series: [["Profondo", "var(--deep)", 0], ["Leggero", "var(--light)", 1], ["REM", "var(--rem)", 2]].map(([name, c, i]) => ({name, c, v: q.v[i]})), f: v => hm(v * 60), tick: v => nf(v) + " h", h: 190, table: 1, label: "Durata del sonno per fase"}) + legend([["Profondo", "var(--deep)"], ["Leggero", "var(--light)"], ["REM", "var(--rem)"]]), {right: q.size === "d" ? "" : q.size === "w" ? "Media settimanale" : "Media mensile"})}
        ${card("Punteggio", lineChart({x: q.x, lab: q.lab, series: [{name: "Punteggio", c: "var(--rem)", v: q.v[3], area: true, end: true}], h: 190, table: 1, label: "Punteggio del sonno"}))}
        ${card("Orari", spanChart({x: q.x, lab: q.lab, a: q.v[4], b: q.v[5], h: 220}) + note(!ok(spread) ? "" : spread < 35 ? "Orari regolari. La costanza favorisce un sonno più stabile." : `L'ora in cui vai a letto varia in media di ${nf(spread)} minuti.`), {span: true})}
      </div>`,
    };
  },

  recupero() {
    const d = Data.last, r = Data.recovery(d), h = Data.day(d).hv, bb = Data.idx.bb[Data.today] || Data.idx.bb[d];
    const q = series(UI.rec, [x => x.hv?.n, x => x.hv?.lo, x => x.hv?.up, x => x.rhr, x => x.str, x => x.bh, x => x.bl, x => x.vo, x => x.hv?.w]);
    const nn = Data.idx.nights[d]?.hv, [word, col] = r ? level(r.v) : ["In attesa", "var(--other)"];
    const vo = Object.keys(Data.idx.days).filter(k => Data.day(k).vo), vv = vo.map(k => Data.day(k).vo);
    return {
      title: "HRV e recupero", sub: longDate(d),
      html: `<div class="grid"><section class="card span hero">${ring(r?.v, 170, 16, col, `<b>${r?.v ?? "–"}</b><span>${word}</span>`)}<div style="width:100%">${(r?.parts || []).map(p => `<div class="goal"><div class="t"><span>${p[0]}</span><span>${Math.round(p[1])}</span></div><div class="bar"><i style="width:${p[1]}%;background:${level(p[1])[1]}"></i></div></div>`).join("")}<p class="note">${sayRecovery(r, d)}</p></div></section>
      <div class="span">${seg("rec", PERIODS, UI.rec)}</div>
      ${card("HRV notturna", lineChart({x: q.x, lab: q.lab, series: q.size === "d" && UI.rec > 7 ? [{name: "Notte", c: "var(--accent)", v: q.v[0], dots: true, soft: true, f: v => nf(v) + " ms"}, {name: "Media 7 giorni", c: "var(--accent)", v: q.v[8], end: true, f: v => nf(v) + " ms"}] : [{name: "HRV", c: "var(--accent)", v: q.v[0], end: true, f: v => nf(v) + " ms"}], band: {lo: q.v[1], up: q.v[2]}, h: 220, table: 1, label: "HRV notturna"}) + legend([["HRV", "var(--accent)"], ["Intervallo abituale", "color-mix(in srgb,var(--good) 35%,var(--card))"]]) + note(sayHrv(h)), {span: true})}
      ${nn?.length ? card("HRV della notte", lineChart({x: nn.map(p => clockTs(p[0])), series: [{name: "HRV", c: "var(--accent)", v: nn.map(p => p[1]), area: true, f: v => nf(v) + " ms"}], h: 170, label: "HRV durante la notte"}), {right: h ? `Picco ${h.hi ?? "–"} ms` : ""}) : ""}
      ${card("Battito a riposo", lineChart({x: q.x, lab: q.lab, series: [{name: "Battito a riposo", c: "var(--run)", v: q.v[3], end: true, f: v => nf(v) + " bpm"}], tick: nf, h: 170, table: 1, label: "Battito a riposo"}), {right: Data.day(d).rhr ? `${Data.day(d).rhr} bpm` : ""})}
      ${bb ? card("Energia", bbChart(bb) + note(sayBattery(bb))) : ""}
      ${card("Body Battery", lineChart({x: q.x, lab: q.lab, series: [{name: "Massimo", c: "var(--accent)", v: q.v[5]}, {name: "Minimo", c: "var(--run)", v: q.v[6]}], min: 0, max: 100, h: 170, table: 1, label: "Body Battery massima e minima"}) + legend([["Massimo", "var(--accent)"], ["Minimo", "var(--run)"]]))}
      ${card("Stress", lineChart({x: q.x, lab: q.lab, series: [{name: "Stress medio", c: "var(--swim)", v: q.v[4], area: true}], min: 0, h: 170, table: 1, label: "Stress medio"}))}
      ${vo2Card(vo, vv)}
      ${effectCard()}
      ${card("Come si calcola", '<p class="mut" style="margin:0">L\'indice di recupero è una stima di questa dashboard, non un dato Garmin. Confronta HRV (40%) e battito a riposo (20%) con i tuoi valori abituali, e aggiunge il punteggio del sonno (30%) e la Body Battery (10%). Non è un parere medico.</p>', {span: true})}</div>`,
    };
  },

  attivita() {
    const list = Data.acts(UI.sport || null), kinds = [...ORDER, "other"].filter(s => Data.acts(s).length), y = Data.today.slice(0, 4), yr = list.filter(a => a.t.startsWith(y));
    return {
      title: "Attività", sub: `${nf(Data.idx.acts.length)} allenamenti registrati`,
      html: `<div class="chips" role="group">${[["", "Tutte"], ...kinds.map(k => [k, SPORT[k].name])].map(([v, t]) => `<button data-set="sport" data-v="${v}" aria-pressed="${UI.sport === v}">${t}</button>`).join("")}</div>
      <div class="grid"><div class="span tiles">${tile(`Allenamenti ${y}`, nf(yr.length))}${tile("Ore", nf(sum(yr.map(a => a.m || a.s)) / 3600))}${tile("Distanza", nf(sum(yr.map(a => a.d)) / 1000), "km")}${tile("Calorie", nf(sum(yr.map(a => a.cal))), "kcal")}</div>
      ${card("Ultimo anno", calendar(list), {span: true})}
      ${UI.sport ? "" : weekCard({n: 12, span: true, go: null})}
      ${card("Elenco", list.slice(0, UI.shown).map(actRow).join("") + (list.length > UI.shown ? '<button class="more" data-more>Mostra altre</button>' : "") || '<p class="mut">Nessuna attività.</p>', {span: true})}</div>`,
    };
  },

  sport(sp) {
    const S = SPORT[sp], list = Data.acts(sp), y = Data.today.slice(0, 4), yr = list.filter(a => a.t.startsWith(y)), ly = list.filter(a => a.t.startsWith(String(y - 1)) && a.t.slice(5, 10) <= Data.today.slice(5));
    if (!list.length) return {title: S.name, sub: "", html: card("", '<p class="mut">Nessuna attività registrata per questo sport.</p>')};
    const km = a => sum(a.map(q => q.d)) / 1000, months = Array.from({length: 12}, (_, i) => { const d = D(Data.today.slice(0, 7) + "-01"); d.setUTCMonth(d.getUTCMonth() - 11 + i); return iso(d).slice(0, 7); });
    const inM = (m, f = () => true) => km(list.filter(a => a.t.startsWith(m) && f(a)));
    const min = {row: 1500, run: 2000, bike: 8000, swim: 300}[sp], pts = list.filter(a => a.d > min && a.m).slice(0, 60).reverse(), pv = pts.map(a => paceVal(sp, a.d / a.m)), roll = pv.map((_, i) => i < 4 ? null : mean(pv.slice(i - 4, i + 1)));
    const split = {row: ["In acqua", "Vogatore"], swim: ["Acque libere", "Piscina"]}[sp], colors = [S.color, `color-mix(in srgb,${S.color} 42%,var(--card))`];
    const diff = km(yr) - km(ly), recent = Data.acts(sp, addDays(Data.today, -89)), z = [0, 1, 2, 3, 4].map(i => sum(recent.map(a => a.z?.[i])));
    const best = Object.entries(S.best).map(([m, n]) => { const c = list.filter(a => a.pb?.[m]).sort((a, b) => a.pb[m] - b.pb[m])[0]; return c && [n, c, m]; }).filter(Boolean), long = list.slice().sort((a, b) => (b.d || 0) - (a.d || 0))[0];
    const cad = pts.map(a => a.x?.cad ?? null), sw = pts.map(a => a.x?.swolf ?? null);
    const extra = (name, v, unit) => v.filter(ok).length > 4 ? card(name, lineChart({x: pts.map(a => fmtDate(a.t, {day: "numeric", month: "short", year: "numeric"})), lab: pts.map(a => fmtDate(a.t)), series: [{name, c: S.color, v, end: true, f: q => nf(q) + unit}], tick: nf, gap: 99, h: 170, label: name})) : "";
    return {
      title: S.name, sub: `Ultima ${S.one}: ${fmtDate(list[0].t, {day: "numeric", month: "long"})}`,
      html: `<div class="grid"><div class="span tiles">${tile(`Distanza ${y}`, nf(km(yr), km(yr) < 100 ? 1 : 0), "km")}${tile("Uscite", nf(yr.length))}${tile("Ore", nf(sum(yr.map(a => a.m || a.s)) / 3600))}${sp === "bike" ? tile("Dislivello", nf(sum(yr.map(a => a.up))), "m") : tile("Passo medio", pace(sp, sum(yr.map(a => a.d)) / sum(yr.filter(a => a.d).map(a => a.m)), false), S.unit)}</div>
      ${card("Distanza per mese", barChart({x: months.map(m => fmtDate(m + "-01", {month: "long", year: "numeric"})), lab: months.map(m => fmtDate(m + "-01", {month: "short"}).slice(0, 3)), series: split ? [{name: split[0], c: colors[0], v: months.map(m => inM(m, a => !a.in))}, {name: split[1], c: colors[1], v: months.map(m => inM(m, a => a.in))}] : [{name: "Distanza", c: S.color, v: months.map(m => inM(m))}], f: v => nf(v, 1) + " km", tick: v => nf(v), h: 190, table: 1, label: "Distanza per mese"}) + (split ? legend([[split[0], colors[0]], [split[1], colors[1]]]) : "") + (ly.length ? note(`${nf(Math.abs(diff))} km in ${diff >= 0 ? "più" : "meno"} rispetto allo stesso periodo del ${y - 1}.`) : ""), {span: true})}
      ${card(S.per ? "Passo" : "Velocità", lineChart({x: pts.map(a => fmtDate(a.t, {day: "numeric", month: "short", year: "numeric"})), lab: pts.map(a => fmtDate(a.t)), series: [{name: "Singola", c: S.color, v: pv, dots: true, soft: true}, {name: "Media di 5", c: S.color, v: roll, end: true}], f: v => `${paceTxt(sp, v)} ${S.unit}`, tick: v => paceTxt(sp, v), inv: !!S.per, time: !!S.per, h: 200, table: 1, label: "Andamento del passo"}) + note(sayPace(sp, pts)))}
      ${card("Record", (best.length ? `<table>${best.map(([n, a, m]) => `<tr><td>${n}</td><td><b>${dur(a.pb[m])}</b></td><td><a class="mut" href="#/a/${a.id}">${fmtDate(a.t, {day: "numeric", month: "short", year: "numeric"})}</a></td></tr>`).join("")}<tr><td>Più lunga</td><td><b>${distTxt(sp, long.d)}</b></td><td><a class="mut" href="#/a/${long.id}">${fmtDate(long.t, {day: "numeric", month: "short", year: "numeric"})}</a></td></tr></table>` : '<p class="mut">In arrivo con la lettura dello storico.</p>'))}
      ${zonesCard(z, "Zone, ultimi 90 giorni")}
      ${sp === "row" ? extra("Colpi al minuto", cad, " colpi/min") : sp === "run" ? extra("Cadenza", cad, " passi/min") : sp === "swim" ? extra("SWOLF in piscina", sw, "") : ""}
      ${card("Ultime uscite", list.slice(0, 6).map(actRow).join("") + `<button class="more" data-all="${sp}">Vedi tutte</button>`, {span: true})}</div>`,
    };
  },

  altri() {
    const all = Data.acts("other"), y = Data.today.slice(0, 4);
    if (!all.length) return {title: "Altri sport", sub: "", html: card("", '<p class="mut">Qui compaiono le attività diverse da canottaggio, corsa, ciclismo e nuoto, per esempio sci o escursioni.</p>')};
    const by = new Map(); all.forEach(a => { const k = kindName(a.k); by.has(k) ? by.get(k).push(a) : by.set(k, [a]); });
    if (UI.kind && !by.has(UI.kind)) UI.kind = "";
    const kinds = [...by].sort((a, b) => b[1].length - a[1].length), list = UI.kind ? by.get(UI.kind) : all, yr = list.filter(a => a.t.startsWith(y));
    const time = l => sum(l.map(a => a.m || a.s)), dist = l => sum(l.map(a => a.d));
    const months = Array.from({length: 12}, (_, i) => { const d = D(Data.today.slice(0, 7) + "-01"); d.setUTCMonth(d.getUTCMonth() - 11 + i); return iso(d).slice(0, 7); });
    const long = list.slice().sort((a, b) => (b.m || b.s) - (a.m || a.s))[0], up = sum(yr.map(a => a.up));
    return {
      title: "Altri sport", sub: `${nf(all.length)} attività in ${kinds.length === 1 ? "uno sport" : `${kinds.length} sport`}`,
      html: `${kinds.length > 1 ? `<div class="chips" role="group">${[["", "Tutti"], ...kinds.map(([k]) => [k, k])].map(([v, t]) => `<button data-set="kind" data-v="${esc(v)}" aria-pressed="${UI.kind === v}">${esc(t)}</button>`).join("")}</div>` : ""}
      <div class="grid"><div class="span tiles">${tile(`Attività ${y}`, nf(yr.length))}${tile("Tempo", hm(time(yr) / 60))}${tile("Distanza", dist(yr) ? nf(dist(yr) / 1000, 1) : "–", dist(yr) ? "km" : "")}${up ? tile("Dislivello", nf(up), "m") : tile("Calorie", nf(sum(yr.map(a => a.cal))), "kcal")}</div>
      ${UI.kind ? "" : card("Per sport", `<table><tr><th>Sport</th><th>Volte</th><th>Tempo</th><th>Ultima</th></tr>${kinds.map(([k, l]) => `<tr><td><b>${esc(k)}</b></td><td>${nf(l.length)}</td><td>${hm(time(l) / 60)}</td><td class="mut">${fmtDate(l[0].t, {day: "numeric", month: "short", year: "2-digit"})}</td></tr>`).join("")}</table>`)}
      ${card("Tempo per mese", barChart({x: months.map(m => fmtDate(m + "-01", {month: "long", year: "numeric"})), lab: months.map(m => fmtDate(m + "-01", {month: "short"}).slice(0, 3)), series: [{name: "Tempo", c: "var(--other)", v: months.map(m => time(list.filter(a => a.t.startsWith(m))) / 3600)}], f: v => hm(v * 60), tick: v => nf(v, v % 1 ? 1 : 0) + " h", h: 180, label: "Tempo per mese"}) + note(`La più lunga: ${esc(long.n || kindName(long.k))}, ${hm((long.m || long.s) / 60)}, ${fmtDate(long.t, {day: "numeric", month: "long", year: "numeric"})}.`), {span: !!UI.kind})}
      ${card("Elenco", list.slice(0, UI.more).map(actRow).join("") + (list.length > UI.more ? '<button class="more" data-moreother>Mostra altre</button>' : ""), {span: true})}</div>`,
    };
  },

  attivitaSingola(id) {
    const a = Data.byId.get(id);
    if (!a) return {title: "Attività", sub: "", html: card("", '<p class="mut">Attività non trovata.</p>')};
    const S = SPORT[a.sp];
    return {
      title: esc(a.n || (a.sp === "other" ? kindName(a.k) : S.name)), sub: `${longDate(a.t)} ${a.t.slice(0, 4)}, ${a.t.slice(11, 16)}`, back: true,
      html: `<div class="grid"><div class="span" id="mapslot"></div><div class="span tiles">${a.d ? tile("Distanza", distTxt(a.sp, a.d).replace(/ (k?m)$/, ""), distTxt(a.sp, a.d).slice(-2).trim()) : ""}${tile("Tempo", dur(a.m || a.s))}${a.d ? tile(S.per ? "Passo medio" : "Velocità media", pace(a.sp, a.d / a.m, false), S.unit) : ""}${a.hr ? tile("Battito medio", a.hr, "bpm", a.hx ? `Massimo ${a.hx}` : "") : ""}${a.up ? tile("Dislivello", nf(a.up), "m") : ""}${a.pw ? tile("Potenza media", a.pw, "W") : ""}${a.x?.cad ? tile("Cadenza", a.x.cad, S.cad) : ""}${a.x?.swolf ? tile("SWOLF", a.x.swolf) : ""}${a.cal ? tile("Calorie", nf(a.cal), "kcal") : ""}${a.tl ? tile("Carico", nf(a.tl)) : ""}</div><div class="span grid" id="detail"><p class="mut">${a.f ? "Carico i grafici…" : "Per questa attività non ci sono grafici dettagliati."}</p></div>
      ${a.te ? card("Effetto dell'allenamento", `<div class="goal"><div class="t"><span>Aerobico</span><span>${nf(a.te, 1)} / 5</span></div><div class="bar"><i style="width:${a.te * 20}%;background:var(--accent)"></i></div></div><div class="goal"><div class="t"><span>Anaerobico</span><span>${nf(a.ta || 0, 1)} / 5</span></div><div class="bar"><i style="width:${(a.ta || 0) * 20}%;background:var(--run)"></i></div></div>${note(sayEffect(a))}`) : ""}${zonesCard(a.z)}
      ${a.x?.stance ? card("Dinamica di corsa", `<div class="tiles">${tile("Contatto a terra", nf(a.x.stance), "ms")}${a.x.osc ? tile("Oscillazione", nf(a.x.osc / 10, 1), "cm") : ""}${a.x.ratio ? tile("Rapporto verticale", nf(a.x.ratio, 1), "%") : ""}${a.x.step ? tile("Lunghezza passo", nf(a.x.step / 1000, 2), "m") : ""}</div>`) : ""}</div>`,
      after: root => fillDetail(root, a),
    };
  },

  ironman() {
    const from = UI.iron > 9000 ? null : addDays(Data.today, -UI.iron), top = Object.fromEntries(["swim", "bike", "run"].map(s => [s, Data.acts(s, from).filter(a => a.d).sort((a, b) => b.d - a.d)[0]]));
    const G = [["Triathlon sprint", 750, 20000, 5000], ["Triathlon olimpico", 1500, 40000, 10000], ["Mezzo Ironman", 1900, 90000, 21097], ["Ironman", 3800, 180000, 42195]];
    const pct = (s, t) => clamp((top[s]?.d || 0) / t * 100, 0, 100), done = G.map(g => ["swim", "bike", "run"].every((s, i) => pct(s, g[i + 1]) >= 99.5)), next = done.indexOf(false);
    const g = G[next], gaps = g && ["swim", "bike", "run"].map((s, i) => [s, g[i + 1] - (top[s]?.d || 0), pct(s, g[i + 1])]).sort((a, b) => a[2] - b[2])[0];
    return {
      title: "Verso l'Ironman", sub: "Le tue distanze più lunghe a confronto con la gara",
      html: `${seg("iron", [[90, "3 mesi"], [365, "1 anno"], [9999, "Sempre"]], UI.iron)}<div class="grid"><section class="card span"><h2>${g ? `Prossima tappa: ${g[0]}` : "Tutte le distanze coperte"}</h2>${note(g ? `Lo sport più lontano dall'obiettivo è ${SPORT[gaps[0]].name.toLowerCase()}: mancano ${distTxt(gaps[0], gaps[1])} sulla distanza singola.` : "Hai già coperto, in allenamenti separati, ogni distanza dell'Ironman.")}<div class="tiles" style="margin-top:16px">${["swim", "bike", "run"].map(s => tile(SPORT[s].name, top[s] ? distTxt(s, top[s].d) : "–", "", top[s] ? fmtDate(top[s].t, {day: "numeric", month: "short", year: "numeric"}) : "")).join("")}</div></section>
      ${G.map((q, k) => card(q[0], ["swim", "bike", "run"].map((s, i) => `<div class="goal"><div class="t"><span>${SPORT[s].name}</span><span>${s === "swim" ? `${nf(Math.min(top[s]?.d || 0, q[i + 1]))} / ${nf(q[i + 1])} m` : `${nf(Math.min(top[s]?.d || 0, q[i + 1]) / 1000, 1)} / ${nf(q[i + 1] / 1000, 1)} km`}</span></div><div class="bar"><i style="width:${pct(s, q[i + 1])}%;background:${SPORT[s].color}"></i></div></div>`).join(""), {right: done[k] ? "Coperto" : `${nf(Math.floor(mean(["swim", "bike", "run"].map((s, i) => pct(s, q[i + 1])))))}%`})).join("")}
      ${card("", '<p class="mut" style="margin:0">Il confronto riguarda le singole distanze, non la somma in gara, e non è un programma di allenamento.</p>', {span: true})}</div>`,
    };
  },

  mappa() {
    const list = Data.idx.acts.filter(a => a.pl && (!UI.map || a.sp === UI.map)), kinds = [...ORDER, "other"].filter(s => Data.idx.acts.some(a => a.pl && a.sp === s));
    return {
      title: "Mappa", sub: `${nf(list.length)} percorsi, ${nf(sum(list.map(a => a.d)) / 1000)} km`,
      html: `<div class="chips" role="group">${[["", "Tutti"], ...kinds.map(k => [k, SPORT[k].name])].map(([v, t]) => `<button data-set="map" data-v="${v}" aria-pressed="${UI.map === v}">${t}</button>`).join("")}</div><div class="map full" id="map"></div>${legend(kinds.map(k => [SPORT[k].name, SPORT[k].color]))}`,
      after: root => {
        if (!list.length) return;
        const m = baseMap($("#map", root)), box = L.latLngBounds([]), css = getComputedStyle(document.documentElement), draw = L.canvas({padding: .3});
        list.forEach(a => { const p = decode(a.pl); p.forEach(q => box.extend(q)); L.polyline(p, {renderer: draw, color: css.getPropertyValue("--" + a.sp).trim(), weight: 3, opacity: .45}).addTo(m).on("click", () => { location.hash = `#/a/${a.id}`; }); });
        m.fitBounds(box, {padding: [20, 20]});
      },
    };
  },

  impostazioni() {
    const u = Data.idx.updated && new Date(Data.idx.updated), host = location.hostname.match(/^([\w-]+)\.github\.io$/), repo = host && (location.pathname.split("/")[1] || location.hostname);
    return {
      title: "Impostazioni", sub: "Nome e tema valgono per questo dispositivo",
      html: `<div class="grid">${card("Nome della dashboard", `<label class="field" for="nm" hidden>Nome</label><input id="nm" type="text" maxlength="40" value="${esc(App.name())}" autocomplete="off"><button class="btn" data-name>Salva nome</button>`)}
      ${card("Tema", seg("theme", [["auto", "Automatico"], ["light", "Chiaro"], ["dark", "Scuro"]], Local.get("theme", "auto")) + '<p class="mut" style="margin:0">Automatico segue le impostazioni del telefono o del computer.</p>')}
      ${card("Sincronizzazione", `<p style="margin:0">Ultimo aggiornamento: <b>${u ? u.toLocaleString("it-IT", {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"}) : "–"}</b></p><p class="note">I dati si aggiornano da soli ogni 2 ore durante il giorno, dopo che l'orologio si è sincronizzato con Garmin Connect.${Data.idx.left ? ` Storico in lettura: mancano ${nf(Data.idx.left)} tracciati.` : ""}</p>${host ? `<a class="btn alt" style="display:block;text-align:center" target="_blank" rel="noopener" href="https://github.com/${esc(host[1])}/${esc(repo)}/actions/workflows/sync.yml">Aggiorna ora su GitHub</a>` : ""}`)}
      ${card("Aggiungi alla schermata Home", '<p class="mut" style="margin:0">Su iPhone: apri questa pagina in Safari, tocca Condividi e poi "Aggiungi alla schermata Home". La prima volta l\'app chiede di nuovo la password.</p>')}
      ${Data.man.enc ? card("Accesso", '<p class="mut" style="margin:0">La password resta memorizzata su questo dispositivo finché non lo blocchi.</p><button class="btn alt" data-lock>Blocca questo dispositivo</button>') : ""}</div>`,
    };
  },
};

/* ---------- supporto alle pagine ---------- */
const bbChart = bb => lineChart({x: bb.map(p => clockTs(p[0])), series: [{name: "Energia", c: "var(--accent)", v: bb.map(p => p[1]), area: true, end: true}], min: 0, max: 100, h: 160, label: "Body Battery di oggi"});
function sayBattery(bb) {
  const v = bb[bb.length - 1][1], top = Math.max(...bb.map(p => p[1]));
  return v >= 70 ? "Riserva alta: c'è margine per un allenamento impegnativo." : v >= 35 ? `Hai usato ${top - v} punti dal massimo del giorno (${top}).` : `Riserva bassa. Il massimo del giorno era ${top}.`;
}
function sayEffect(a) {
  const t = a.te || 0;
  return t >= 5 ? "Allenamento eccessivo: prevedi un recupero più lungo." : t >= 4 ? "Migliora in modo marcato la capacità aerobica." : t >= 3 ? "Migliora la capacità aerobica." : t >= 2 ? "Mantiene la forma aerobica." : t >= 1 ? "Effetto leggero, utile al recupero." : "Nessun effetto rilevante sulla forma.";
}
function sayPace(sp, pts) {
  if (pts.length < 12) return "";
  const v = l => sum(l.map(a => a.d)) / sum(l.map(a => a.m)), now = v(pts.slice(-6)), before = v(pts.slice(-12, -6)), p = (now / before - 1) * 100;
  return Math.abs(p) < 1 ? "Ritmo stabile nelle ultime sei uscite." : `Ultime sei uscite ${p > 0 ? "più veloci" : "più lente"} del ${nf(Math.abs(p), 1)}% rispetto alle sei precedenti.`;
}
function vo2Card(vo, vv) {
  const e = Data.vo2All(), full = {day: "numeric", month: "short", year: "numeric"}, f = v => nf(v, 1), tick = v => nf(v, v % 1 ? 1 : 0);
  if (!e) return vv.length > 1 ? card("VO2 max", lineChart({x: vo.map(k => fmtDate(k, full)), lab: vo.map(k => fmtDate(k, {month: "short", year: "2-digit"})), series: [{name: "VO2 max", c: "var(--run)", v: vv, end: true, f}], tick, h: 170, label: "VO2 max"}) + note("La stima su tutti gli sport compare con qualche settimana di allenamenti con battito cardiaco."), {right: f(vv[vv.length - 1])}) : "";
  const g = vv[vv.length - 1], old = e.v[Math.max(0, e.v.findLastIndex(ok) - 12)], diff = ok(old) ? e.last - old : 0;
  return card("VO2 max, tutti gli sport", `<div class="tiles">${tile("Stima su tutti gli sport", f(e.last), "ml/kg/min")}${tile("Garmin", f(g), "ml/kg/min", fmtDate(vo[vo.length - 1], full))}</div><div style="height:14px"></div>${lineChart({x: e.x.map(k => fmtDate(k, full)), lab: e.x.map(k => fmtDate(k, {month: "short", year: "2-digit"})), series: [{name: "Garmin", c: "var(--run)", v: e.g, f}, {name: "Tutti gli sport", c: "var(--accent)", v: e.v, end: true, f}], gap: 8, tick, h: 210, table: 1, label: "VO2 max stimato su tutti gli sport e valore Garmin"})}${legend([["Tutti gli sport", "var(--accent)"], ["Garmin", "var(--run)"]])}${note(Math.abs(diff) < .7 ? "Stabile negli ultimi 3 mesi." : `${diff > 0 ? "In aumento" : "In calo"} di ${f(Math.abs(diff))} punti negli ultimi 3 mesi.`)}
    <table style="margin-top:12px"><tr><th>Ultimi 90 giorni</th><th>Allenamenti</th><th>Stima</th></tr>${e.sports.map(s => `<tr><td>${s.name}</td><td>${nf(s.n)}</td><td><b>${ok(s.v) ? f(s.v) : "–"}</b></td></tr>`).join("")}</table>
    <p class="mut" style="margin:12px 0 0">Stima di questa dashboard, non un dato Garmin. Confronta passo e battito in canottaggio, corsa, ciclismo e nuoto, e usa i valori Garmin come riferimento. Vento, corrente, dislivello e tecnica la influenzano: conta più l'andamento del singolo numero.</p>`, {span: true});
}
function effectCard() {
  const loads = {}; Data.acts(null, addDays(Data.today, -180)).forEach(a => { const d = a.t.slice(0, 10); loads[d] = (loads[d] || 0) + (a.tl || 0); });
  const v = Object.values(loads).filter(Boolean).sort((a, b) => a - b); if (v.length < 20) return "";
  const cut = v[Math.floor(v.length * .75)], next = f => mean(Data.range(180).filter(f).map(d => Data.day(addDays(d, 1)).hv?.n)), hard = next(d => loads[d] >= cut), rest = next(d => !loads[d]);
  if (!ok(hard) || !ok(rest)) return "";
  const diff = hard - rest;
  return card("HRV dopo l'allenamento", `<div class="tiles">${tile("Dopo giorni intensi", nf(hard), "ms")}${tile("Dopo il riposo", nf(rest), "ms")}</div>${note(Math.abs(diff) < 1.5 ? "Negli ultimi 6 mesi la notte dopo un giorno intenso non mostra differenze rilevanti." : `Negli ultimi 6 mesi, la notte dopo un giorno intenso l'HRV è in media ${nf(Math.abs(diff))} ms più ${diff < 0 ? "bassa" : "alta"} che dopo il riposo.`)}`);
}

function baseMap(el) {
  if (App.map) { App.map.remove(); App.map = null; }
  const m = App.map = L.map(el, {zoomSnap: .5, scrollWheelZoom: matchMedia("(min-width:1000px)").matches});
  m.attributionControl.setPrefix(false);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(m);
  return m;
}
const RAMP = ["#84b9f3", "#519ced", "#257de0", "#1757ac", "#0c2f63"];

async function fillDetail(root, a) {
  const box = $("#detail", root);
  if (!a.f) return;
  let d;
  try { d = await Data.detail(a); } catch { d = null; }
  if (!box.isConnected) return;
  if (!d) { box.innerHTML = '<p class="mut">Non riesco a caricare i grafici. Controlla la connessione e riprova.</p>'; return; }
  const S = SPORT[a.sp], s = d.s, km = s?.d, out = [];
  if (d.r) {
    $("#mapslot", root).innerHTML = `<div class="map" id="map"></div><div class="legend"><span>Lento <span style="display:inline-block;vertical-align:middle;width:90px;height:8px;border-radius:9px;margin:0 6px;background:linear-gradient(90deg,${RAMP.join(",")})"></span> veloce</span></div>`;
    const m = baseMap($("#map", root)), pts = d.r.map(p => [p[0], p[1]]), draw = L.canvas({padding: .3}), v = d.r.map((_, i) => mean(d.r.slice(Math.max(0, i - 2), i + 3).map(p => p[2]))), sorted = v.slice().sort((x, y) => x - y), cut = [.2, .4, .6, .8].map(q => sorted[Math.floor(q * (sorted.length - 1))]);
    m.fitBounds(pts, {padding: [24, 24]});
    L.polyline(pts, {renderer: draw, color: "#fff", weight: 8, opacity: .95}).addTo(m);
    let run = [pts[0]], col = -1;
    pts.forEach((p, i) => { const c = cut.filter(q => v[i] > q).length; if (c !== col && i) { L.polyline([...run, p], {renderer: draw, color: RAMP[col], weight: 4.500}).addTo(m); run = [p]; } else if (i) run.push(p); col = c; });
    L.polyline(run, {renderer: draw, color: RAMP[col], weight: 4.500}).addTo(m);
    [[pts[pts.length - 1], "#dc3c3d", "Arrivo"], [pts[0], "#0aac23", "Partenza"]].forEach(([p, c, t]) => L.circleMarker(p, {radius: 7, color: "#fff", weight: 2.500, fillColor: c, fillOpacity: 1}).bindTooltip(t).addTo(m));
  }
  if (s) {
    const useD = km && km.filter(ok).length > 10 && Math.max(...km.filter(ok)) > 300 && a.sp !== "other", n = s.t.length;
    let lastD = 0; const px = useD ? km.map(v => lastD = ok(v) ? v : lastD) : s.t;
    const x = px.map(v => useD ? distTxt(a.sp, v || 1) : dur(v)), base = {x, px, lab: px.map(v => useD ? a.sp === "swim" ? nf(v) + " m" : nf(v / 1000, 1) + " km" : dur(v)), gap: 3, h: 170};
    if (s.v && !(a.sp === "swim" && d.w)) {
      const mid = mean(s.v.filter(q => q > .2)), p = s.v.map(q => q > mid * .45 ? paceVal(a.sp, q) : null);
      out.push(card(S.per ? "Passo" : "Velocità", lineChart({...base, series: [{name: "Passo", c: S.color, v: p, area: !S.per}], f: q => `${paceTxt(a.sp, q)} ${S.unit}`, tick: q => paceTxt(a.sp, q), inv: !!S.per, time: !!S.per, label: "Passo"})));
    }
    const add = (k, name, c, unit, area) => s[k] && out.push(card(name, lineChart({...base, series: [{name, c, v: s[k], area}], f: q => nf(q) + unit, tick: nf, label: name})));
    add("hr", "Battito", "var(--bad)", " bpm", true); add("e", "Altitudine", "var(--other)", " m", true); add("c", a.sp === "row" ? "Colpi al minuto" : "Cadenza", "var(--swim)", " " + S.cad); add("p", "Potenza", "var(--mid)", " W");
  }
  if (d.k) {
    const full = d.k.filter(k => k[0] === d.k[0][0]), sp = k => k[0] / k[1], hi = Math.max(...full.map(sp)), lo = Math.min(...full.map(sp)) * .8, hasC = d.k.some(k => k[3]);
    out.push(card("Parziali", `<div class="scroll" style="max-height:420px"><table><tr><th>${S.split}</th><th>${S.per ? "Passo" : "km/h"}</th><th style="width:34%"></th><th>bpm</th>${hasC ? `<th>${a.sp === "row" ? "Colpi" : "Cad."}</th>` : ""}</tr>${d.k.map((k, i) => `<tr><td>${k[0] === d.k[0][0] ? a.sp === "run" ? i + 1 : nf((i + 1) * k[0]).replace(/\.000$/, a.sp === "bike" ? " km" : ".000") : distTxt(a.sp, k[0])}</td><td><b>${pace(a.sp, sp(k), false)}</b></td><td><div class="bar"><i style="width:${clamp((sp(k) - lo) / (hi - lo || 1) * 100, 4, 100)}%;background:${S.color}"></i></div></td><td>${k[2] ?? "–"}</td>${hasC ? `<td>${k[3] ?? "–"}</td>` : ""}</tr>`).join("")}</table></div>`));
  }
  if (d.w) {
    const ST = {freestyle: "Stile libero", backstroke: "Dorso", breaststroke: "Rana", butterfly: "Delfino", drill: "Tecnica", mixed: "Misti", im: "Misti"}, W = d.w.l, count = {};
    W.forEach(l => { const k = ST[l[2]] || "Altro"; count[k] = (count[k] || 0) + 1; });
    const c = {"Stile libero": "var(--swim)", Rana: "var(--run)", Dorso: "var(--bike)", Delfino: "var(--row)"};
    out.push(card("Vasche", barChart({x: W.map((l, i) => `Vasca ${i + 1}`), lab: W.map((_, i) => String(i + 1)), series: Object.keys(count).map(k => ({name: k, c: c[k] || "var(--other)", v: W.map(l => (ST[l[2]] || "Altro") === k ? l[0] : 0)})), f: v => nf(v, 1) + " s", tick: v => nf(v) + " s", h: 180, label: "Tempo di ogni vasca"}) + legend(Object.entries(count).map(([k, n]) => [k, c[k] || "var(--other)", `${nf(n * d.w.pool)} m`]))));
    const st = W.map(l => l[1]); if (st.some(Boolean)) out.push(card("Bracciate per vasca", lineChart({x: W.map((_, i) => `Vasca ${i + 1}`), lab: W.map((_, i) => String(i + 1)), series: [{name: "Bracciate", c: "var(--swim)", v: st}], h: 170, label: "Bracciate per vasca"})));
  }
  box.innerHTML = out.join("") || '<p class="mut">Nessun grafico disponibile.</p>';
  Charts.mount(box);
}
