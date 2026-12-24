"use strict";
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const ok = v => v !== null && v !== undefined && !Number.isNaN(v);
const mean = a => { a = a.filter(ok); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; };
const sum = a => a.reduce((x, y) => x + (y || 0), 0);
const sd = a => { a = a.filter(ok); const m = mean(a); return a.length > 1 ? Math.sqrt(sum(a.map(v => (v - m) ** 2)) / (a.length - 1)) : null; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const nf = (v, d = 0) => ok(v) ? v.toLocaleString("it-IT", {minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: "always"}) : "–";
const p2 = n => String(n).padStart(2, "0");

// date come stringhe AAAA-MM-GG, senza sorprese di fuso orario
const D = s => new Date(s.slice(0, 10) + "T12:00:00Z");
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = D(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const diffDays = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const monday = s => addDays(s, -((D(s).getUTCDay() + 6) % 7));
const fmtDate = (s, o = {day: "numeric", month: "short"}) => D(s).toLocaleDateString("it-IT", {...o, timeZone: "UTC"});
const longDate = s => { const t = fmtDate(s, {weekday: "long", day: "numeric", month: "long"}); return t[0].toUpperCase() + t.slice(1); };
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const hm = min => ok(min) ? Math.round(min) < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)}h ${p2(Math.round(min) % 60)}m` : "–";
const clock = min => { const m = ((Math.round(min) % 1440) + 1440) % 1440; return `${p2(Math.floor(m / 60))}:${p2(m % 60)}`; };
const clockTs = ts => new Date(ts * 1000).toLocaleTimeString("it-IT", {hour: "2-digit", minute: "2-digit"});
const dur = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h}:${p2(m)}:${p2(s % 60)}` : `${m}:${p2(s % 60)}`; };

const SPORT = {
  row: {name: "Canottaggio", one: "uscita", per: 500, unit: "/500 m", color: "var(--row)", best: {500: "500 m", 2000: "2 km", 5000: "5 km", 10000: "10 km"}, cad: "colpi/min", split: "500 m"},
  run: {name: "Corsa", one: "corsa", per: 1000, unit: "/km", color: "var(--run)", best: {1000: "1 km", 5000: "5 km", 10000: "10 km", 21097: "Mezza maratona"}, cad: "passi/min", split: "Km"},
  bike: {name: "Ciclismo", one: "uscita", per: 0, unit: "km/h", color: "var(--bike)", best: {10000: "10 km", 20000: "20 km", 40000: "40 km", 90000: "90 km"}, cad: "rpm", split: "5 km"},
  swim: {name: "Nuoto", one: "nuotata", per: 100, unit: "/100 m", color: "var(--swim)", best: {100: "100 m", 400: "400 m", 1500: "1.500 m", 1900: "1.900 m"}, cad: "bracciate/min", split: "100 m"},
  other: {name: "Altri sport", one: "attività", per: 0, unit: "km/h", color: "var(--other)", best: {}, cad: "", split: ""},
};
/** Nome italiano di un'attività Garmin; se il tipo è sconosciuto usa il codice reso leggibile */
const KINDS = [["backcountry_ski", "Sci alpinismo"], ["cross_country_ski", "Sci di fondo"], ["skate_ski", "Sci di fondo"], ["snowboard(?!ing_ws)", "Snowboard"], ["ski", "Sci"], ["snow_shoe", "Ciaspole"], ["hiking", "Escursionismo"], ["mountaineering", "Alpinismo"], ["walking", "Camminata"], ["strength", "Forza"], ["yoga", "Yoga"], ["pilates", "Pilates"], ["hiit", "HIIT"], ["boulder", "Boulder"], ["climbing", "Arrampicata"], ["elliptical", "Ellittica"], ["stair", "Scale"], ["cardio", "Cardio"], ["paddleboard", "SUP"], ["kayak", "Kayak"], ["surf", "Surf"], ["sail", "Vela"], ["padel", "Padel"], ["pickleball", "Pickleball"], ["table_tennis", "Ping pong"], ["tennis", "Tennis"], ["soccer", "Calcio"], ["basketball", "Basket"], ["volleyball", "Pallavolo"], ["golf", "Golf"], ["skating", "Pattinaggio"], ["triathlon|multi_sport", "Multisport"], ["breath|meditation", "Respirazione"]];
const kindName = k => { const q = KINDS.find(([re]) => new RegExp(re).test(k || "")); if (q) return q[1]; const t = (k || "").replace(/_(ws|v2)$/, "").replace(/_/g, " ").trim(); return !t || /^(other|uncategorized)$/.test(t) ? "Altro" : t[0].toUpperCase() + t.slice(1); };
const ORDER = ["row", "run", "bike", "swim"];
/** Velocità in m/s -> valore da disegnare e testo leggibile */
const paceVal = (sp, v) => !v ? null : SPORT[sp].per ? SPORT[sp].per / v : v * 3.6;
const paceTxt = (sp, x) => !ok(x) ? "–" : SPORT[sp].per ? dur(x) : nf(x, 1);
const pace = (sp, v, unit = true) => v ? paceTxt(sp, paceVal(sp, v)) + (unit ? ` ${SPORT[sp].unit}` : "") : "–";
const distTxt = (sp, m) => !m ? "–" : sp === "swim" || (sp === "row" && m < 1000) ? `${nf(m)} m` : `${nf(m / 1000, m >= 1e5 ? 0 : 1)} km`;

const I = (p, c) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${c ? ` style="color:${c}"` : ""}>${p}</svg>`;
const ICON = {
  oggi: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  sonno: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
  recupero: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  attivita: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  row: '<path d="M2 15c3 3.5 17 3.5 20 0M5 20L18 5M18 5l2-2.4M10 9.500a1.800 1.800 0 1 0-.01 0"/>',
  run: '<circle cx="15.500" cy="4.500" r="1.900"/><path d="M8 9.500l4-2 3 2.500 3.500 1M12 7.500l-1.500 6 3.500 2.500 1 5M10.500 13.500L8 17l-4 .5"/>',
  bike: '<circle cx="5.500" cy="16" r="3.800"/><circle cx="18.500" cy="16" r="3.800"/><path d="M5.500 16l4-7.500h6l3 7.500M9.500 8.500l3.500 7.500 2.500-7.500M8 8.500h2.500M15.500 8.500L14.500 5.500H17"/>',
  swim: '<circle cx="17.500" cy="9" r="1.900"/><path d="M4 12.500l5-5 5.500 5M2 16.500c2-1.600 4-1.600 6 0s4 1.600 6 0 4-1.600 6 0M4 20.500c2-1.600 4-1.600 6 0s4 1.600 6 0"/>',
  other: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  altri: '<path d="M3 19l6-11 4 6.500 2.500-4L21 19zM16.500 5.500h.01"/>',
  ironman: '<path d="M6 21V4M6 5h12l-2.500 4L18 13H6"/>',
  mappa: '<path d="M9 4L3 6.500V20l6-2.500 6 2.500 6-2.500V4l-6 2.500zM9 4v13.500M15 6.500V20"/>',
  impostazioni: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.200"/><circle cx="9" cy="17" r="2.200"/>',
  menu: '<path d="M4 8h16M4 16h16"/>', back: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
};
const icon = (k, c) => I(ICON[k] || ICON.other, c);

const Local = {
  get(k, d) { try { return localStorage.getItem("sd-" + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sd-" + k, v); } catch { /* navigazione privata */ } },
};
