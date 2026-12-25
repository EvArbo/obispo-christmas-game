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
export const KM_PER_UNIT = units === "mi" ? 1.609344 : 1;
export { units };
export const range = (km) => `${+(km / KM_PER_UNIT).toFixed(1)} ${units}`;
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const nth = (n) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th");

// What's special about a round
export const modChips = (mods, streak) => h("div", { className: "mods" },
  mods?.double && h("span", {}, "2× points"),
  mods?.key && h("span", {}, "Speed is key"),
  mods?.streak && h("span", {}, `${streak || "Hot streaks"}: within ${range(mods.streakKm)}`));

// Clock for a round, and the notice when a team has finished and the others are on a countdown
export function showClock(state) {
  const t = now(), left = state.endsAt - t, el = $("#clock"), note = $("#rush");
  if (!el) return;
  el.textContent = t < state.startsAt ? "Get ready" : state.endsAt ? clock(left) : "No limit";
  el.classList.toggle("urgent", t >= state.startsAt && state.endsAt > 0 && (left < 10000 || Boolean(state.rush)));
  note.textContent = state.rush ? `${TEAMS[state.rush.team][0]} are all in. Hurry!` : "";
}

/* ---------- Pins ---------- */
const COLORS = ["#c8202f", "#1f6fb5", "#7a3fa0", "#d9620f", "#0b7d6f", "#c42a7d", "#5a6b16", "#3a45b0",
  "#8a4a22", "#1a7f37", "#a01848", "#2b6777", "#6d4bc9", "#a35a00", "#4a4f57"];
// Teams for the round on screen: null or { n, of: { uid: team number } }. Pins take their team's colour.
export const TEAMS = [["Reindeer", "#b81a2b"], ["Snowmen", "#1f6fb5"], ["Elves", "#1a7f37"], ["Penguins", "#7a3fa0"],
  ["Polar Bears", "#b8500a"], ["Robins", "#0b7480"], ["Gingerbreads", "#7a4a24"], ["Candy Canes", "#c42a7d"]];
let teams = null;
export const setTeams = (t) => (teams = t?.n ? { n: t.n, of: t.of || {} } : null);
export const teamNames = (t) => TEAMS.slice(0, t.n).map((x) => x[0]);
export const teamDot = (i) => h("span", { className: "dot", style: `background:${TEAMS[i][1]}` });
// The lobby's player list, split up by team when there are teams
export function lobbyList(players, row) {
  const ids = Object.keys(players);
  if (!teams) return h("ul", { className: "people" }, ids.map(row));
  return h("div", { className: "sides" }, teamNames(teams).map((name, i) => h("section", {},
    h("h3", {}, teamDot(i), name), h("ul", { className: "people" }, ids.filter((id) => teams.of[id] === i).map(row)))));
}

export function colorOf(players, uid) {
  if (teams?.of[uid] != null) return TEAMS[teams.of[uid]][1];
  const ids = Object.keys(byJoin(players));
  return COLORS[Math.max(0, ids.indexOf(uid)) % COLORS.length];
}
const initials = (name) => [...name.trim()].slice(0, 2).join("");

export function bauble(name, color) {
  return h("span", { className: "bauble", style: `--c:${color}` }, initials(name));
}
// The tip of the pin is the exact spot.
function pinShape(name, color) {
  const el = h("span", { className: "pin", style: `--c:${color}` });
  el.innerHTML = '<svg viewBox="0 0 30 42" aria-hidden="true"><path d="M15 40.5C13.5 33 2 25.5 2 14.8a13 13 0 0 1 26 0C28 25.5 16.5 33 15 40.5z"/></svg>';
  el.append(h("b", {}, initials(name)));
  return el;
}
export const pinIcon = (name, color) =>
  L.divIcon({ className: "", iconSize: [30, 42], iconAnchor: [15, 41], html: pinShape(name, color) });
export const starIcon = () =>
  L.divIcon({
    className: "", iconSize: [44, 44], iconAnchor: [22, 22],
    html: '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.6l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.7l-6.4 3.5L7 14.1l-5.3-5 7.2-.9z"/></svg>',
  });

/* ---------- Maps ---------- */
const PINCH = 1 / 40;   // zoom levels per unit of trackpad pinch
const SCROLL = 1 / 100; // zoom levels per pixel of two-finger scroll or mouse wheel

function wheelStep(e) {
  const px = e.deltaY * (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 400 : 1);
  // Browsers report a trackpad pinch as a wheel event with ctrlKey set.
  return Math.max(-1, Math.min(1, -px * (e.ctrlKey ? PINCH : SCROLL)));
}

// Laptop zooming that follows the fingers, like pinching on a phone. Leaflet's own wheel zoom
// moves in slow steps. This drives the map the way its touch zoom does (_moveStart, _move, _moveEnd).
function smoothWheel(map) {
  map.scrollWheelZoom.disable();
  let settle = null, cursor, spot;
  map.getContainer().addEventListener("wheel", (e) => {
    e.preventDefault();
    if (map._animatingZoom || !map._loaded) return;
    const zoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + wheelStep(e)));
    if (zoom !== map.getZoom()) {
      const p = map.mouseEventToContainerPoint(e);
      if (!settle) { map._stop(); map._moveStart(true, false); }
      // Keep the spot under the cursor in place. Looked up once per gesture, or rounding makes it drift.
      if (!settle || p.distanceTo(cursor) > 2) { cursor = p; spot = map.containerPointToLatLng(p); }
      const center = map.unproject(map.project(spot, zoom).subtract(cursor.subtract(map.getSize().divideBy(2))), zoom);
      map._move(center, zoom, { pinch: true, round: false });
    } else if (!settle) return;
    clearTimeout(settle);
    settle = setTimeout(() => { settle = null; map._moveEnd(true); }, 120);
  }, { passive: false });
}

export function worldMap(el) {
  const map = L.map(el, { worldCopyJump: true, minZoom: 1, zoomSnap: 0.5, attributionControl: true }).setView([25, 5], 1);
  map.attributionControl.setPrefix(false);
  smoothWheel(map);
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

// Drag, scroll, pinch or double-tap to zoom a photo. The spot under the cursor or fingers stays put, also at the
// edges: these can be pulled in from the side of the screen, so every corner can be looked at up close.
export function photoViewer(el, src, alt) {
  const img = h("img", { alt, draggable: false });
  let k = 1, x = 0, y = 0;                    // zoom (1 = whole photo) and position of the top left corner
  let W = 0, H = 0, w = 0, t = 0, most = 8;   // size of the frame, size of the photo at zoom 1, highest zoom
  const keepIn = (pos, frame, size) => {
    const side = (frame - size) / 2 + Math.min(k - 1, 1) * frame * 0.25;
    return Math.min(side, Math.max(frame - side - size * k, pos));
  };
  const draw = () => {
    x = keepIn(x, W, w);
    y = keepIn(y, H, t);
    img.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
  };
  const zoomAt = (cx, cy, to) => {
    const next = Math.max(1, Math.min(most, to));
    x = cx - ((cx - x) * next) / k;
    y = cy - ((cy - y) * next) / k;
    k = next;
    draw();
  };
  const fit = () => {
    if (!el.clientWidth || !el.clientHeight || !img.naturalWidth) return;
    // Keep looking at the same spot when the frame changes size
    const mx = w ? (W / 2 - x) / (w * k) : 0.5, my = t ? (H / 2 - y) / (t * k) : 0.5;
    W = el.clientWidth;
    H = el.clientHeight;
    const scale = Math.min(W / img.naturalWidth, H / img.naturalHeight);
    w = img.naturalWidth * scale;
    t = img.naturalHeight * scale;
    most = Math.max(8, 4 / scale);
    img.style.width = `${w}px`;
    x = W / 2 - mx * w * k;
    y = H / 2 - my * t * k;
    draw();
  };
  img.onload = () => { fit(); new ResizeObserver(fit).observe(el); };
  img.src = src;
  el.append(img);

  const spot = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  el.addEventListener("wheel", (e) => {
    e.preventDefault();
    const p = spot(e);
    zoomAt(p.x, p.y, k * 2 ** (wheelStep(e) * 0.6));
  }, { passive: false });

  const down = new Map(); // fingers or mouse on the photo
  let tap = null, last = null;
  el.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    el.setPointerCapture(e.pointerId);
    down.set(e.pointerId, spot(e));
    tap = down.size === 1 ? { ...spot(e), at: e.timeStamp } : null;
  });
  el.addEventListener("pointermove", (e) => {
    const was = down.get(e.pointerId);
    if (!was) return;
    const p = spot(e), other = [...down].find(([id]) => id !== e.pointerId)?.[1];
    if (tap && Math.hypot(p.x - tap.x, p.y - tap.y) > 10) tap = null;
    down.set(e.pointerId, p);
    if (!other) { x += p.x - was.x; y += p.y - was.y; draw(); return; }
    // Two fingers: follow the point halfway between them, zoom by how far apart they are
    x += (p.x - was.x) / 2;
    y += (p.y - was.y) / 2;
    const gap = (q) => Math.max(20, Math.hypot(q.x - other.x, q.y - other.y));
    zoomAt((p.x + other.x) / 2, (p.y + other.y) / 2, (k * gap(p)) / gap(was));
  });
  const up = (e) => {
    down.delete(e.pointerId);
    if (e.type === "pointerup" && tap && e.timeStamp - tap.at < 300) {
      if (last && tap.at - last.at < 350 && Math.hypot(tap.x - last.x, tap.y - last.y) < 30) { zoomAt(tap.x, tap.y, k > 1.05 ? 1 : 3); last = null; }
      else last = tap;
    }
    tap = null;
  };
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  return { zoomed: () => k > 1.03 };
}

// One or more photos of the same place. Each keeps its own zoom while you switch between them.
export function gallery(el, list, alt) {
  const views = [];
  let i = 0;
  const count = h("span", { "aria-live": "polite" });
  const go = (to) => {
    i = (to + list.length) % list.length;
    if (!views[i]) {
      const shot = h("div", { className: "shot" });
      el.append(shot);
      views[i] = { shot, photo: photoViewer(shot, list[i], list.length > 1 ? `${alt}, ${i + 1} of ${list.length}` : alt) };
    }
    views.forEach((v, n) => (v.shot.style.visibility = n === i ? "" : "hidden"));
    count.textContent = `Photo ${i + 1} of ${list.length}`;
  };
  el.replaceChildren();
  go(0);
  if (list.length < 2) return;
  el.append(h("div", { className: "flip" },
    h("button", { type: "button", "aria-label": "Previous photo", onclick: () => go(i - 1) }, "‹"), count,
    h("button", { type: "button", "aria-label": "Next photo", onclick: () => go(i + 1) }, "›")));
  // Swipe to switch, unless the photo is zoomed in and the finger is moving it around.
  let from = null;
  el.addEventListener("touchstart", (e) => {
    from = e.touches.length === 1 && !views[i].photo.zoomed() ? e.touches[0] : null;
  }, { passive: true, capture: true });
  el.addEventListener("touchend", (e) => {
    if (!from) return;
    const dx = e.changedTouches[0].clientX - from.clientX, dy = e.changedTouches[0].clientY - from.clientY;
    from = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > 2 * Math.abs(dy)) go(i + (dx < 0 ? 1 : -1));
  }, { passive: true, capture: true });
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
const extras = (s) => [s?.bonus > 0 && `${nth(s.place)} to guess, +${pts(s.bonus)}`, s?.mult > 1 && s.pts > 0 && `then ×${s.mult}`].filter(Boolean).join(", ");

// Teams with their members' guesses underneath. The guess that counted has a star.
export function teamBoard(rows, players, { me, result } = {}) {
  return h("ol", { className: "board" }, rows.map((r) => {
    const t = result?.teamScores?.[r.team];
    const of = result?.teams?.of || teams?.of || {};
    const mine = Object.keys(players).filter((id) => of[id] === r.team)
      .sort((a, b) => (result?.scores?.[b]?.total || 0) - (result?.scores?.[a]?.total || 0));
    return h("li", { className: "team" + (of[me] === r.team ? " me" : "") },
      h("b", { className: "rank" }, r.rank), teamDot(r.team),
      h("span", { className: "who" }, r.name,
        result && h("small", {}, `+${pts(t?.total || 0)}`, t?.streak > 0 && h("span", { className: "quick" }, `, ${t.streak} in a row within ${range(result.mods.streakKm)}`))),
      h("b", { className: "total" }, pts(r.total)),
      h("ul", {}, mine.map((id) => {
        const s = result?.scores?.[id];
        return h("li", { className: t && t.best === id ? "best" : "" }, h("span", { className: "name" }, players[id].name),
          result && h("span", {}, s?.km != null ? `${dist(s.km)}, ${pts(s.total)}` : "No guess",
            s?.bonus > 0 && h("small", { className: "quick" }, ` (${nth(s.place)})`)));
      })));
  }));
}

export function board(rows, players, { me, result } = {}) {
  return h("ol", { className: "board" }, rows.map((r) => {
    const s = result?.scores?.[r.uid];
    return h("li", { className: r.uid === me ? "me" : "" },
      h("b", { className: "rank" }, r.rank),
      bauble(r.name, colorOf(players, r.uid)),
      h("span", { className: "who" }, r.name,
        result && h("small", {}, s?.km != null ? `${dist(s.km)} away, +${pts(s.pts)}` : "No guess, +0"),
        extras(s) && h("small", { className: "quick" }, extras(s))),
      h("b", { className: "total" }, pts(r.total)));
  }));
}

export function finale(rows, plural) {
  const top = rows.length ? rows.filter((r) => r.rank === 1).map((r) => r.name) : [];
  const names = top.length > 1 ? `${top.slice(0, -1).join(", ")} and ${top.at(-1)}` : top[0];
  return top.length ? `${names} ${top.length > 1 ? "tie for the win" : plural ? "win" : "wins"}!` : "Game over";
}

// Photos from the game rolling slowly upwards, like the credits of a film. Returns two columns, for either side
// of the results. Each goes round forever, and shares the photos with the other when there are enough of them.
const ROLL = 26; // pixels per second
export function credits(list) {
  const few = list.length < 6;
  return [0, 1].map((side) => {
    const mine = few ? [...list.slice(side), ...list.slice(0, side)] : list.filter((_, i) => i % 2 === side);
    const set = () => h("div", { className: "set" }, mine.map((p) =>
      h("figure", { className: "print" }, h("img", { src: p.src, alt: p.caption || "Photo from the game" }), p.caption && h("figcaption", {}, p.caption))));
    const first = set(), track = h("div", { className: "track" }, first);
    const el = h("aside", { className: "credits", "aria-label": "Photos from this game" }, track);
    let roll = null;
    // Enough copies to fill the column, then move up by exactly one set and start over without a visible jump.
    const fit = () => {
      const tall = first.offsetHeight;
      if (!tall || !el.clientHeight) return;
      const need = Math.ceil(el.clientHeight / tall) + 1;
      while (track.children.length < need) { const copy = set(); copy.setAttribute("aria-hidden", "true"); track.append(copy); }
      while (track.children.length > need) track.lastChild.remove();
      const done = roll?.effect.getComputedTiming().progress || 0, duration = (tall / ROLL) * 1000;
      roll?.cancel();
      roll = track.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-tall}px)` }], { duration, iterations: Infinity });
      roll.currentTime = done * duration;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) roll.pause();
    };
    const watch = new ResizeObserver(fit);
    watch.observe(first);
    watch.observe(el);
    return el;
  });
}

export const setupNotice = () =>
  h("main", { className: "sheet" }, h("h1", {}, "Almost ready"),
    h("p", {}, "Firebase isn't connected yet. Follow step 1 in README.md and paste your project's values into config.js."));
