import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import * as fb from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { firebaseConfig, units } from "./config.js";

export { fb };
export const $ = (s) => document.querySelector(s);

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}

/* ---------- Firebase ---------- */
// ?emu=1 on localhost talks to the local Firebase emulator instead of the real project.
export const emu =
  ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("emu");
export const configured = emu || Boolean(firebaseConfig.apiKey && firebaseConfig.databaseURL);

let db, offset = 0;
export async function connect() {
  const app = initializeApp(
    emu
      ? { apiKey: "demo", projectId: "demo-xmas", databaseURL: "http://127.0.0.1:9000?ns=demo-xmas-default-rtdb" }
      : firebaseConfig
  );
  const auth = getAuth(app);
  db = fb.getDatabase(app);
  if (emu) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    fb.connectDatabaseEmulator(db, "127.0.0.1", 9000);
  }
  await auth.authStateReady();
  const user = auth.currentUser || (await signInAnonymously(auth)).user;
  fb.onValue(fb.ref(db, ".info/serverTimeOffset"), (s) => (offset = s.val() || 0));
  fb.onValue(fb.ref(db, ".info/connected"), (s) => document.body.classList.toggle("offline", !s.val()));
  return user.uid;
}
export const at = (path) => fb.ref(db, "rooms/" + path);
// Players in the order they joined
export const byJoin = (players) => Object.fromEntries(Object.entries(players || {}).sort((a, b) => a[1].joinedAt - b[1].joinedAt || (a[0] < b[0] ? -1 : 1)));
export const now = () => Date.now() + offset;

/* ---------- Formatting ---------- */
export const pts = (n) => n.toLocaleString("en-US");
export function dist(km) {
  const v = units === "mi" ? km * 0.621371 : km;
  if (v < 0.1) return units === "mi" ? `${Math.round(v * 5280)} ft` : `${Math.round(v * 1000)} m`;
  return `${v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US")} ${units}`;
}
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/* ---------- Pins ---------- */
const COLORS = ["#c8202f", "#1f6fb5", "#7a3fa0", "#d9620f", "#0b7d6f", "#c42a7d", "#5a6b16", "#3a45b0",
  "#8a4a22", "#1a7f37", "#a01848", "#2b6777", "#6d4bc9", "#a35a00", "#4a4f57"];
export function colorOf(players, uid) {
  const ids = Object.keys(byJoin(players));
  return COLORS[Math.max(0, ids.indexOf(uid)) % COLORS.length];
}
const initials = (name) => [...name.trim()].slice(0, 2).join("");

export function bauble(name, color) {
  return h("span", { className: "bauble", style: `--c:${color}` }, initials(name));
}
export const pinIcon = (name, color) =>
  L.divIcon({ className: "", html: bauble(name, color), iconSize: [32, 40], iconAnchor: [16, 40] });
export const starIcon = () =>
  L.divIcon({
    className: "", iconSize: [44, 44], iconAnchor: [22, 22],
    html: '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.7l-6.4 3.5L7 14.1l-5.3-5 7.2-.9z"/></svg>',
  });

/* ---------- Maps ---------- */
export function worldMap(el) {
  const map = L.map(el, { worldCopyJump: true, minZoom: 1, zoomSnap: 0.5, attributionControl: true }).setView([25, 5], 1);
  map.attributionControl.setPrefix(false);
  // A tap that slips a little is still a tap. Leaflet's default of 3px turns most of them into drags.
  map.dragging._draggable.options.clickTolerance = matchMedia("(pointer: coarse)").matches ? 14 : 7;
  const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
  const tiles = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}", {
    maxZoom: 18, attribution: `Esri, HERE, Garmin, ${osm} contributors`,
  }).addTo(map);
  // If Esri stops answering, carry on with OpenStreetMap.
  let errors = 0;
  tiles.on("tileerror", () => {
    if (++errors !== 6) return;
    tiles.remove();
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: osm }).addTo(map);
  });
  new ResizeObserver(() => map.invalidateSize()).observe(el);
  return map;
}

// Pan and pinch-zoom for a photo.
export function photoViewer(el, src, alt) {
  const map = L.map(el, {
    crs: L.CRS.Simple, attributionControl: false, zoomControl: false, zoomSnap: 0, zoomDelta: 0.75,
    wheelPxPerZoomLevel: 120, minZoom: -8, maxZoom: 3, maxBoundsViscosity: 1,
  });
  const img = new Image();
  img.onload = () => {
    const bounds = [[0, 0], [img.naturalHeight, img.naturalWidth]];
    L.imageOverlay(src, bounds, { alt }).addTo(map);
    const fit = () => {
      if (!el.isConnected || !el.clientWidth) return;
      map.invalidateSize({ animate: false });
      map.setMinZoom(-8);
      map.fitBounds(bounds, { animate: false });
      map.setMinZoom(map.getZoom());
      map.setMaxBounds(bounds);
    };
    fit();
    new ResizeObserver(fit).observe(el);
  };
  img.src = src;
  return map;
}

// Star on the answer, a pin and dashed line for every guess.
export function drawReveal(map, result, players, me) {
  const { lat, lng } = result.answer;
  map.setMinZoom(0);
  const all = [[lat, lng]];
  for (const [uid, s] of Object.entries(result.scores || {})) {
    if (s.lat == null || !players[uid]) continue;
    // Draw the short way round the globe.
    let x = s.lng;
    if (x - lng > 180) x -= 360;
    if (lng - x > 180) x += 360;
    const color = colorOf(players, uid);
    all.push([s.lat, x]);
    L.polyline([[lat, lng], [s.lat, x]], { color, weight: uid === me ? 4 : 2, dashArray: "5 7" }).addTo(map);
    L.marker([s.lat, x], { icon: pinIcon(players[uid].name, color), zIndexOffset: uid === me ? 500 : 0 })
      .bindTooltip(h("span", {}, `${players[uid].name}: ${dist(s.km)}`), { direction: "top", offset: [0, -38] })
      .addTo(map);
  }
  L.marker([lat, lng], { icon: starIcon(), zIndexOffset: 1000 }).addTo(map);
  const fit = () => map.fitBounds(all, { padding: [45, 45], maxZoom: 12, animate: false });
  fit();
  setTimeout(() => { if (map.getContainer().isConnected) { map.invalidateSize(); fit(); } }, 60);
}

/* ---------- Scoreboards ---------- */
export function board(rows, players, { me, result } = {}) {
  return h("ol", { className: "board" }, rows.map((r) => {
    const s = result?.scores?.[r.uid];
    return h("li", { className: r.uid === me ? "me" : "" },
      h("b", { className: "rank" }, r.rank),
      bauble(r.name, colorOf(players, r.uid)),
      h("span", { className: "who" }, r.name,
        result && h("small", {}, s?.km != null ? `${dist(s.km)} away, +${pts(s.pts)}` : "No guess, +0")),
      h("b", { className: "total" }, pts(r.total)));
  }));
}

export function finale(rows) {
  const top = rows.length ? rows.filter((r) => r.rank === 1).map((r) => r.name) : [];
  const names = top.length > 1 ? `${top.slice(0, -1).join(", ")} and ${top.at(-1)}` : top[0];
  return top.length ? `${names} ${top.length > 1 ? "tie for the win" : "wins"}!` : "Game over";
}

export const setupNotice = () =>
  h("main", { className: "sheet" }, h("h1", {}, "Almost ready"),
    h("p", {}, "Firebase isn't connected yet. Follow step 1 in README.md and paste your project's values into config.js."));
