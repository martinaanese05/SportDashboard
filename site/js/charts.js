"use strict";
/** Grafici SVG. Ogni grafico e' un segnaposto <div data-c="n"> riempito da Charts.mount(). */
const Charts = {
  list: [],
  reset() { this.list = []; },
  put(draw, opt) { this.list.push({draw, opt}); return `<div class="chart" data-c="${this.list.length - 1}" style="min-height:${opt.h || 170}px"></div>${opt.table ? this.table(opt) : ""}`; },
  mount(root = document) {
    root.querySelectorAll("[data-c]").forEach(el => {
      const c = this.list[+el.dataset.c], w = el.clientWidth;
      if (!c || !w || el._w === w) return;
      el._w = w; el.innerHTML = ""; c.draw(el, w, c.opt);
    });
  },
  table(o) {
    const cols = o.series || [];
    return `<details class="tab"><summary>Mostra i dati</summary><div class="scroll"><table><tr><th>Data</th>${cols.map(s => `<th>${esc(s.name)}</th>`).join("")}</tr>${o.x.map((x, i) => cols.some(s => ok(s.v[i])) ? `<tr><td>${esc(x)}</td>${cols.map(s => `<td>${ok(s.v[i]) ? esc((s.f || o.f || nf)(s.v[i])) : "–"}</td>`).join("")}</tr>` : "").reverse().join("")}</table></div></details>`;
  },
};

function niceTicks(lo, hi, n = 3, base) {
  const raw = (hi - lo) / n || 1;
  const steps = base || [1, 2, 2.5, 5, 10].flatMap(k => [-2, -1, 0, 1, 2, 3, 4, 5].map(e => k * 10 ** e)).sort((a, b) => a - b);
  const step = steps.find(s => s >= raw) || steps[steps.length - 1];
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(6));
  return out;
}
const TIME_STEPS = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600];

function tooltip(el, w, n, at, html, mark) {
  const svg = el.querySelector("svg"), tip = document.createElement("div");
  tip.className = "tip"; tip.hidden = true; el.append(tip);
  const show = e => {
    const x = e.clientX - el.getBoundingClientRect().left;
    let best = -1, bd = 1e9;
    for (let i = 0; i < n; i++) { const d = Math.abs(at(i) - x); if (d < bd && html(i)) { bd = d; best = i; } }
    if (best < 0) return;
    tip.innerHTML = html(best); tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = clamp(at(best), half, w - half) + "px";
    mark(svg, best, true);
  };
  const hide = () => { tip.hidden = true; mark(svg, 0, false); };
  el.addEventListener("pointermove", show); el.addEventListener("pointerdown", show);
  el.addEventListener("pointerleave", hide); el.addEventListener("pointercancel", hide);
}
const cross = (at, y0, y1) => (svg, i, on) => { const c = svg.querySelector(".cx"); if (on) { c.setAttribute("x1", at(i)); c.setAttribute("x2", at(i)); } c.style.opacity = on ? 1 : 0; };

function xLabels(labels, at, y, w, max) {
  const n = labels.length, k = Math.min(max || Math.floor(w / 74), n), idx = k < 2 ? [0] : [...new Set(Array.from({length: k}, (_, i) => Math.round(i * (n - 1) / (k - 1))))];
  return idx.map(i => { const x = at(i), a = x < 26 ? "start" : x > w - 30 ? "end" : "middle"; return `<text x="${a === "start" ? Math.max(0, x - 10) : a === "end" ? Math.min(w, x + 12) : x}" y="${y}" text-anchor="${a}">${esc(labels[i])}</text>`; }).join("");
}

/** Linee: {x, series:[{name,v,c,f,area,dots}], band:{lo,up}, h, f, inv, min, max, time} */
function drawLine(el, w, o) {
  const h = o.h || 170, R = 44, T = 12, B = 22, W = w - R, n = o.x.length;
  const all = o.series.flatMap(s => s.v).concat(o.band ? [...o.band.lo, ...o.band.up] : []).filter(ok);
  if (all.length < 2) { el.innerHTML = '<p class="mut">Dati non ancora sufficienti.</p>'; el.style.minHeight = 0; return; }
  let lo = o.min ?? Math.min(...all), hi = o.max ?? Math.max(...all);
  const pad = Math.max((hi - lo) * .1, hi === lo ? Math.max(2, Math.abs(hi) * .03) : 0); if (!ok(o.min)) lo -= pad; if (!ok(o.max)) hi += pad;
  const px = o.px, x0 = px ? px[0] : 0, x1 = px ? px[n - 1] : 1;
  const X = i => 5 + (px ? (px[i] - x0) / (x1 - x0 || 1) : n > 1 ? i / (n - 1) : .5) * (W - 12);
  const Y = v => { const t = (v - lo) / (hi - lo); return T + (o.inv ? t : 1 - t) * (h - T - B); };
  const f = o.f || nf;
  let s = niceTicks(lo, hi, 3, o.time ? TIME_STEPS : null).map(v => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${w}" y="${Y(v) + 4}" text-anchor="end">${esc((o.tick || f)(v))}</text>`).join("");
  if (o.band) {
    const i0 = o.band.lo.map((v, i) => ok(v) && ok(o.band.up[i]) ? i : -1).filter(i => i >= 0);
    if (i0.length > 1) s += `<path d="M${i0.map(i => `${X(i)},${Y(o.band.up[i])}`).join("L")}L${i0.slice().reverse().map(i => `${X(i)},${Y(o.band.lo[i])}`).join("L")}Z" fill="var(--good)" opacity=".16"/>`;
  }
  s += `<line class="cx" y1="${T}" y2="${h - B}" stroke="var(--axis)" style="opacity:0"/>`;
  for (const q of o.series) {
    const segs = []; let cur = [], gap = 0;
    q.v.forEach((v, i) => { if (ok(v)) { if (gap > (o.gap ?? 6) && cur.length) { segs.push(cur); cur = []; } cur.push(i); gap = 0; } else gap++; });
    if (cur.length) segs.push(cur);
    if (q.dots) s += q.v.map((v, i) => ok(v) ? `<circle cx="${X(i)}" cy="${Y(v)}" r="${n > 60 ? 2 : 3}" fill="${q.c}" opacity="${q.soft ? .45 : 1}"/>` : "").join("");
    else for (const g of segs) {
      const p = g.map(i => `${X(i).toFixed(1)},${Y(q.v[i]).toFixed(1)}`).join("L");
      if (q.area) s += `<path d="M${p}L${X(g[g.length - 1])},${h - B}L${X(g[0])},${h - B}Z" fill="${q.c}" opacity=".12"/>`;
      s += `<path d="M${p}" fill="none" stroke="${q.c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    const li = q.v.findLastIndex(ok);
    if (q.end && li >= 0) s += `<circle cx="${X(li)}" cy="${Y(q.v[li])}" r="4.500" fill="${q.c}" stroke="var(--card)" stroke-width="2"/>`;
  }
  el.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="${esc(o.label || "")}">${s}${xLabels(o.lab || o.x, X, h - 4, W)}</svg>`;
  tooltip(el, w, n, X, i => { const r = o.series.filter(q => ok(q.v[i])); return r.length ? `<b>${esc(o.x[i])}</b>${r.map(q => `${o.series.length > 1 ? esc(q.name) + ": " : ""}${esc((q.f || f)(q.v[i]))}`).join("<br>")}` : ""; }, cross(X));
}
const lineChart = o => Charts.put(drawLine, o);

const topBar = (x, y, w, h, r) => { r = Math.min(r, w / 2, h); return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`; };

/** Barre impilate: {x, series:[{name,v,c}], h, f, ref:{v,name}} */
function drawBars(el, w, o) {
  const h = o.h || 170, R = 44, T = 12, B = 22, W = w - R, n = o.x.length;
  const tot = o.x.map((_, i) => sum(o.series.map(s => s.v[i])));
  const hi = Math.max(...tot, o.ref?.v || 0) * 1.05 || 1, f = o.f || nf;
  const step = W / n, bw = Math.min(24, Math.max(2, step * .66)), X = i => step * (i + .5), Y = v => T + (1 - v / hi) * (h - T - B);
  let s = niceTicks(0, hi, 3).map(v => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v ? "var(--line)" : "var(--axis)"}"/><text x="${w}" y="${Y(v) + 4}" text-anchor="end">${esc((o.tick || f)(v))}</text>`).join("");
  s += o.x.map((_, i) => {
    let base = 0; const parts = o.series.filter(q => q.v[i] > 0);
    return `<g class="b">${parts.map((q, k) => { const y1 = Y(base), y0 = Y(base += q.v[i]), gap = k ? 1.500 : 0, hh = Math.max(.8, y1 - y0 - gap); return `<path d="${topBar(X(i) - bw / 2, y0, bw, hh, k === parts.length - 1 ? 4 : 0)}" fill="${q.c}"/>`; }).join("")}</g>`;
  }).join("");
  if (o.ref) s += `<line x1="0" x2="${W}" y1="${Y(o.ref.v)}" y2="${Y(o.ref.v)}" stroke="var(--ink2)" stroke-width="1.500" stroke-dasharray="6 4"/>`;
  el.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="${esc(o.label || "")}">${s}${xLabels(o.lab || o.x, X, h - 4, W, n <= 12 && step > (o.lab || o.x)[0].length * 7 + 6 ? n : 0)}</svg>`;
  tooltip(el, w, n, X, i => `<b>${esc(o.x[i])}</b>${tot[i] ? o.series.filter(q => q.v[i] > 0).map(q => `${o.series.length > 1 ? esc(q.name) + ": " : ""}${esc((q.f || f)(q.v[i]))}`).join("<br>") : "Nessun dato"}`,
    (svg, i, on) => svg.querySelectorAll(".b").forEach((b, k) => { b.style.opacity = on && k !== i ? .4 : 1; }));
}
const barChart = o => Charts.put(drawBars, o);

/** Intervalli orari (letto-sveglia): {x, a, b, h} con minuti da mezzanotte */
function drawSpans(el, w, o) {
  const h = o.h || 200, R = 44, T = 8, B = 22, W = w - R, n = o.x.length;
  const A = o.a.filter(ok), Z = o.b.filter(ok);
  if (!A.length) { el.innerHTML = '<p class="mut">Dati non ancora sufficienti.</p>'; return; }
  const lo = Math.floor(Math.min(...A) / 60) * 60, hi = Math.ceil(Math.max(...Z) / 60) * 60;
  const step = W / n, bw = Math.min(18, Math.max(2, step * .6)), X = i => step * (i + .5), Y = v => T + (v - lo) / (hi - lo) * (h - T - B);
  let s = niceTicks(lo, hi, 4, [60, 120, 180, 240]).map(v => `<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${w}" y="${Y(v) + 4}" text-anchor="end">${clock(v)}</text>`).join("");
  s += o.x.map((_, i) => `<g class="b">${ok(o.a[i]) && ok(o.b[i]) ? `<rect x="${X(i) - bw / 2}" y="${Y(o.a[i])}" width="${bw}" height="${Math.max(2, Y(o.b[i]) - Y(o.a[i]))}" rx="${Math.min(4, bw / 2)}" fill="var(--rem)"/>` : ""}</g>`).join("");
  el.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="Orari di sonno">${s}${xLabels(o.lab || o.x, X, h - 4, W)}</svg>`;
  tooltip(el, w, n, X, i => ok(o.a[i]) ? `<b>${esc(o.x[i])}</b>${clock(o.a[i])} – ${clock(o.b[i])}` : "", (svg, i, on) => svg.querySelectorAll(".b").forEach((b, k) => { b.style.opacity = on && k !== i ? .4 : 1; }));
}
const spanChart = o => Charts.put(drawSpans, o);

/** Fasi del sonno durante la notte */
const STAGE = [["Profondo", "var(--deep)", 3], ["Leggero", "var(--light)", 2], ["REM", "var(--rem)", 1], ["Sveglio", "var(--awake)", 0]];
function drawHypno(el, w, o) {
  const h = o.h || 130, B = 20, rowH = (h - B) / 4, a = o.lv[0][0], b = o.lv[o.lv.length - 1][1], X = t => (t - a) / (b - a) * w;
  const L = o.lv.filter(l => STAGE[l[2]]);
  let s = "";
  L.forEach((l, i) => {
    const y = STAGE[l[2]][2] * rowH, nx = L[i + 1];
    if (nx) { const y2 = STAGE[nx[2]][2] * rowH; s += `<line x1="${X(l[1])}" x2="${X(l[1])}" y1="${Math.min(y, y2) + rowH / 2}" y2="${Math.max(y, y2) + rowH / 2}" stroke="var(--axis)"/>`; }
  });
  s += L.map(l => `<rect x="${X(l[0])}" y="${STAGE[l[2]][2] * rowH + 3}" width="${Math.max(2, X(l[1]) - X(l[0]))}" height="${rowH - 6}" rx="4" fill="${STAGE[l[2]][1]}"/>`).join("");
  el.innerHTML = `<svg width="${w}" height="${h}" role="img" aria-label="Fasi del sonno"><line class="cx" y1="0" y2="${h - B}" stroke="var(--ink2)" style="opacity:0"/>${s}<text x="0" y="${h - 3}">${clockTs(a)}</text><text x="${w / 2}" y="${h - 3}" text-anchor="middle">${clockTs((a + b) / 2)}</text><text x="${w}" y="${h - 3}" text-anchor="end">${clockTs(b)}</text></svg>`;
  const mid = i => X((L[i][0] + L[i][1]) / 2);
  tooltip(el, w, L.length, mid, i => `<b>${STAGE[L[i][2]][0]}</b>${clockTs(L[i][0])} – ${clockTs(L[i][1])}`, cross(mid));
}
const hypno = lv => Charts.put(drawHypno, {lv, h: 130});

/** Calendario dell'ultimo anno */
function drawCal(el, w, o) {
  const c = 13, g = 3, start = monday(addDays(Data.today, -364)), days = diffDays(start, Data.today) + 1, cols = Math.ceil(days / 7), W = cols * (c + g);
  const load = {}, list = {};
  o.acts.forEach(a => { const d = a.t.slice(0, 10); load[d] = (load[d] || 0) + a.m / 60; (list[d] ||= []).push(SPORT[a.sp].name); });
  let s = "", last = "", lx = -99;
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i), x = Math.floor(i / 7) * (c + g), v = load[d] || 0;
    if (i % 7 === 0 && d.slice(5, 7) !== last) { last = d.slice(5, 7); if (x - lx > 30) { s += `<text x="${x}" y="11">${fmtDate(d, {month: "short"})}</text>`; lx = x; } }
    s += `<rect data-d="${d}" x="${x}" y="${18 + (i % 7) * (c + g)}" width="${c}" height="${c}" rx="3" fill="var(--h${v ? v < 35 ? 1 : v < 60 ? 2 : v < 100 ? 3 : 4 : 0})"/>`;
  }
  el.style.minHeight = 0;
  el.innerHTML = `<div class="cal"><svg width="${W}" height="${18 + 7 * (c + g)}" role="img" aria-label="Allenamenti dell'ultimo anno">${s}</svg></div><p class="mut" style="margin:8px 0 0;min-height:20px">Tocca un giorno per i dettagli.</p>`;
  const box = el.firstChild, p = el.lastChild; box.scrollLeft = W; el.style.touchAction = "auto";
  box.addEventListener("click", e => { const d = e.target.dataset?.d; if (d) p.textContent = `${longDate(d)}: ${load[d] ? `${hm(load[d])}, ${[...new Set(list[d])].join(" e ").toLowerCase()}` : "riposo"}`; });
}
const calendar = acts => Charts.put(drawCal, {acts, h: 150});

function ring(v, size, stroke, color, inner) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, t = clamp((v || 0) / 100, 0, 1);
  return `<div class="ringbox" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" aria-hidden="true"><g transform="rotate(-90 ${size / 2} ${size / 2})" fill="none" stroke-width="${stroke}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${color}" opacity=".18"/>${t ? `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${color}" stroke-linecap="round" stroke-dasharray="${c * t} ${c}"/>` : ""}</g></svg><div>${inner}</div></div>`;
}

/** Miniatura del percorso */
function decode(pl) { const out = []; let y = 0, x = 0; for (let i = 0; i < pl.length; i += 2) { y += pl[i]; x += pl[i + 1]; out.push([y / 1e5, x / 1e5]); } return out; }
function thumb(a, size = 44) {
  if (!a.pl || a.pl.length < 6) return icon(a.sp, SPORT[a.sp].color);
  const p = decode(a.pl), k = Math.cos(p[0][0] * Math.PI / 180), xs = p.map(q => q[1] * k), ys = p.map(q => -q[0]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), dx = Math.max(...xs) - x0, dy = Math.max(...ys) - y0, s = (size - 8) / Math.max(dx, dy, 1e-6);
  const ox = (size - dx * s) / 2, oy = (size - dy * s) / 2;
  return `<svg class="rt" viewBox="0 0 ${size} ${size}" aria-hidden="true"><path d="M${xs.map((x, i) => `${((x - x0) * s + ox).toFixed(1)},${((ys[i] - y0) * s + oy).toFixed(1)}`).join("L")}" fill="none" stroke="${SPORT[a.sp].color}" stroke-width="2.200" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}
