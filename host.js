import { $, h, fb, at, byJoin, now, connect, configured, emu, setupNotice, showClock, range, units, KM_PER_UNIT, bauble, colorOf, starIcon,
  worldMap, gallery, credits, dist, drawReveal, board, finale,
  TEAMS, setTeams, teamNames, teamDot, teamBoard, lobbyList, modChips } from "./common.js";
import { score, scoreRound, distanceKm, standings, teamStandings, DEFAULTS, speedIsKey, speedWorthKm } from "./scoring.js";
import { sound, setSound, music, effect } from "./sound.js";
import { allPhotos, savePhoto, removePhoto, readPhoto, newPhoto, shots, parseCoords, searchPlace } from "./library.js";

const app = $("#app");
const READY_MS = 4000;  // "get ready" pause while phones load the photo
const GRACE_MS = 1800;  // wait for pins still in flight when the clock runs out
const MAX_SHOTS = 8;    // photos per location, so phones can load them quickly

let uid, photos = [], session = null, state = null, players = {}, results = {}, guesses = {};
let subs = [], unwatchGuesses = null, busy = false, view = "";
let ticked = 0;  // last second of the clock that made a sound
let shown = ""; // the phase and round on screen
let picked = null; // photos chosen so far while grouping
let opts = { rounds: 5 };
let rules = { ...DEFAULTS, ...JSON.parse(localStorage.getItem("host-rules") || "{}") };

const saveRules = () => localStorage.setItem("host-rules", JSON.stringify(rules));
const TIMES = [[30, "30 seconds"], [45, "45 seconds"], [60, "1 minute"], [90, "1½ minutes"], [120, "2 minutes"], [180, "3 minutes"], [300, "5 minutes"], [600, "10 minutes"], [0, "No limit"]];
const timePicker = (onchange) => h("select", { onchange }, TIMES.map(([v, t]) => h("option", { value: v, selected: rules.limit === v }, t)));

const mute = h("button", { type: "button", className: "quiet mute hidden", onclick: () => { setSound({ muted: !sound.muted }); drawMute(); } });
const drawMute = () => { mute.textContent = sound.muted ? "Sound off" : "Sound on"; mute.setAttribute("aria-pressed", String(!sound.muted)); };
document.body.append(mute);
drawMute();
function setMusic() {
  const on = subs.length > 0;
  mute.classList.toggle("hidden", !on);
  music(on, { quiet: state?.phase === "round", hurry: state?.phase === "round" && Boolean(state.rush) });
}

const show = (...kids) => app.replaceChildren(...kids);
const saveSession = () => session
  ? localStorage.setItem("host-session", JSON.stringify(session))
  : localStorage.removeItem("host-session");
const located = () => photos.filter((p) => p.lat != null);
const fail = (e) => { console.error(e); alert("That didn't go through. Check the internet connection and try again.\n\n" + e.message); };
const guard = (fn) => async (...a) => {
  if (busy) return;
  busy = true;
  try { await fn(...a); } catch (e) { fail(e); } finally { busy = false; }
};

/* ---------- Photo library ---------- */
function library(note = "") {
  view = "library";
  picked = null;
  const missing = photos.length - located().length;
  const input = h("input", { type: "file", accept: "image/*,.heic,.heif", multiple: true, className: "hidden",
    onchange: () => addFiles([...input.files]) });
  const drop = h("section", { className: "shelf",
    ondragover: (e) => e.preventDefault(),
    ondrop: (e) => { e.preventDefault(); addFiles([...e.dataTransfer.files]); } },
    photos.length
      ? photos.map(card)
      : h("div", { className: "empty" }, h("h2", {}, "Add your photos"),
          h("p", {}, "Drop them here or choose files. If a photo has its location saved, it's filled in for you.")));
  const total = photos.reduce((n, p) => n + shots(p).length, 0);
  show(h("main", { className: "sheet wide" },
    h("header", { className: "bar" },
      h("div", {}, h("h1", {}, "Your photos"),
        h("p", { id: "status", role: "status" }, note || (photos.length
          ? `${total} ${total === 1 ? "photo" : "photos"}` + (total > photos.length ? ` in ${photos.length} ${photos.length === 1 ? "round" : "rounds"}` : "") + (missing ? `, ${missing} still ${missing === 1 ? "needs" : "need"} a location` : ", all with locations")
          : "They stay in this browser until you play them."))),
      h("div", { id: "tools", className: "row" }, input,
        photos.length > 1 && h("button", { className: "quiet", onclick: startGrouping }, "Group photos"),
        h("button", { className: "quiet", onclick: () => input.click() }, "Add photos"),
        h("button", { disabled: !located().length, onclick: guard(openRoom) }, session ? "Back to the game" : "Open the game"))),
    drop,
    h("footer", { className: "row small" },
      photos.length > 0 && h("button", { className: "link", onclick: backup }, "Save a backup"),
      h("button", { className: "link", onclick: restore }, "Restore a backup"))));
}

function card(p) {
  return h("button", { className: "postcard" + (p.lat == null ? " todo" : ""), onclick: (e) => (picked ? pick(p, e.currentTarget) : edit(p)) },
    h("img", { src: p.data, alt: p.caption || "Photo", loading: "lazy" }),
    h("span", {}, p.caption || (p.lat == null ? "Set location" : `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`)),
    p.lat == null && p.caption && h("em", {}, "Set location"),
    shots(p).length > 1 && h("i", { className: "count" }, `${shots(p).length} photos`),
    p.played && h("i", {}, "Played"));
}

// Grouping: click the photos that belong together and they become one round.
function startGrouping() {
  picked = new Set();
  $("#status").textContent = "Click the photos taken at the same place. The first one you click is shown first.";
  $("#tools").replaceChildren(
    h("button", { className: "quiet", onclick: () => library() }, "Cancel"),
    h("button", { id: "group", disabled: true, onclick: guard(groupPicked) }, "Group"));
}
function pick(p, el) {
  picked.has(p) ? picked.delete(p) : picked.add(p);
  el.classList.toggle("picked", picked.has(p));
  el.setAttribute("aria-pressed", picked.has(p));
  const n = [...picked].reduce((sum, x) => sum + shots(x).length, 0);
  $("#group").disabled = picked.size < 2 || n > MAX_SHOTS;
  $("#group").textContent = n > MAX_SHOTS ? `${MAX_SHOTS} photos at most` : picked.size > 1 ? `Group ${n} photos` : "Group";
}
async function groupPicked() {
  const [main, ...rest] = picked;
  const all = [main, ...rest];
  const spots = all.filter((p) => p.lat != null);
  const far = Math.max(0, ...spots.map((p) => distanceKm(spots[0], p)));
  if (far > 1 && !confirm(`These photos were taken up to ${dist(far)} apart. The round will use one location, from the first photo you clicked that has one. Group them?`)) return;
  const { lat = null, lng = null } = spots[0] || {};
  const grouped = { ...main, lat, lng, more: all.flatMap(shots).slice(1),
    caption: all.find((p) => p.caption)?.caption || "", played: all.some((p) => p.played) };
  await savePhoto(grouped);
  for (const p of rest) await removePhoto(p.id);
  photos = photos.filter((p) => !rest.includes(p)).map((p) => (p === main ? grouped : p));
  library(`Grouped ${shots(grouped).length} photos into one round`);
}

async function addFiles(files) {
  const bad = [];
  for (const [i, f] of files.entries()) {
    library(`Adding photo ${i + 1} of ${files.length}…`);
    try { const p = await readPhoto(f); await savePhoto(p); photos.push(p); } catch (e) { console.error(f.name, e); bad.push(f.name); }
  }
  library(bad.length ? `Couldn't open: ${bad.join(", ")}` : "");
}

function edit(p) {
  let spot = p.lat == null ? null : { lat: p.lat, lng: p.lng };
  let marker, map;
  // Changes to the set of photos wait for Save.
  let pics = shots(p), cur = 0;
  const split = [];
  const big = h("img", { alt: "" });
  const tray = h("div", { className: "tray" });
  const note = h("p", { className: "small", role: "status" });
  const files = h("input", { type: "file", accept: "image/*,.heic,.heif", multiple: true, className: "hidden", onchange: async () => {
    const bad = [];
    more.disabled = save.disabled = true;
    note.textContent = "Adding…";
    for (const f of [...files.files].slice(0, MAX_SHOTS - pics.length)) {
      try {
        const x = await readPhoto(f);
        cur = pics.push(x.data) - 1;
        if (!spot && x.lat != null) put({ lat: x.lat, lng: x.lng }, 14);
      } catch (e) { console.error(f.name, e); bad.push(f.name); }
    }
    files.value = "";
    drawPics(bad.length ? `Couldn't open: ${bad.join(", ")}` : "");
  } });
  const more = h("button", { type: "button", className: "quiet", onclick: () => files.click() }, "Add photos of this place");
  const drop = () => { const [x] = pics.splice(cur, 1); cur = Math.min(cur, pics.length - 1); return x; };
  const drawPics = (text = "") => {
    big.src = pics[cur];
    save.disabled = false;
    more.disabled = pics.length >= MAX_SHOTS;
    note.textContent = text || (pics.length >= MAX_SHOTS ? `${MAX_SHOTS} photos is the most for one round.` : "");
    tray.replaceChildren(
      ...(pics.length > 1 ? [
        h("div", { className: "thumbs" }, pics.map((src, i) => h("button", { type: "button", "aria-label": `Photo ${i + 1}`, "aria-pressed": String(i === cur),
          onclick: () => { cur = i; drawPics(); } }, h("img", { src, alt: "" })))),
        h("div", { className: "row" },
          cur > 0 && h("button", { type: "button", className: "link", onclick: () => { pics.unshift(drop()); cur = 0; drawPics(); } }, "Show first"),
          h("button", { type: "button", className: "link", onclick: () => { split.push(drop()); drawPics("It gets its own round when you save."); } }, "Make its own round"),
          h("button", { type: "button", className: "link", onclick: () => { drop(); drawPics(); } }, "Delete")),
      ] : []),
      h("div", { className: "row" }, more, files), note);
  };
  const mapEl = h("div", { className: "map" });
  const list = h("ul", { className: "hits" });
  const q = h("input", { type: "text", placeholder: "Eiffel Tower, or 48.858, 2.294", "aria-label": "Place, coordinates or Google Maps link" });
  const cap = h("input", { type: "text", value: p.caption, maxLength: 120, placeholder: "Grandma's 70th, Lisbon" });
  const save = h("button", { type: "button", onclick: async () => {
    const own = split.map((data) => newPhoto(data, { ...spot, played: p.played }));
    try {
      for (const x of own) await savePhoto(x);
      const kept = { ...p, ...spot, data: pics[0], more: pics.slice(1), caption: cap.value.trim() };
      await savePhoto(kept);
      Object.assign(p, kept);
      photos.push(...own);
    } catch (e) { return fail(e); }
    dlg.close();
  } }, "Save");
  const put = (s, zoom) => {
    spot = s;
    marker ? marker.setLatLng(s) : (marker = L.marker(s, { icon: starIcon() }).addTo(map));
    if (zoom) map.setView(s, zoom);
  };
  const find = async (e) => {
    e.preventDefault();
    const text = q.value.trim();
    if (!text) return;
    const c = parseCoords(text);
    if (c) { list.replaceChildren(); return put(c, 14); }
    list.replaceChildren(h("li", {}, "Searching…"));
    try {
      const hits = await searchPlace(text);
      list.replaceChildren(...(hits.length
        ? hits.map((x) => h("li", {}, h("button", { type: "button", className: "link", onclick: () => { put({ lat: x.lat, lng: x.lng }, 14); list.replaceChildren(); } }, x.name)))
        : [h("li", {}, "Nothing found. Try a nearby town, or click the map.")]));
    } catch { list.replaceChildren(h("li", {}, "Search isn't responding. Click the map instead.")); }
  };
  const dlg = h("dialog", { className: "editor", onclose: () => { dlg.remove(); library(); } },
    h("div", { className: "editor-photo" }, big, tray),
    h("div", { className: "editor-form" },
      h("h2", {}, "Where was this?"),
      h("form", { className: "row", onsubmit: find }, q, h("button", { className: "quiet" }, "Find")),
      list, mapEl,
      h("label", {}, "Caption, shown after the round (optional)", cap),
      h("div", { className: "row" },
        h("button", { type: "button", className: "link", onclick: async () => {
          if (!confirm(pics.length > 1 ? `Remove all ${pics.length} photos of this place from the game?` : "Remove this photo from the game?")) return;
          await removePhoto(p.id);
          photos = photos.filter((x) => x !== p);
          dlg.close();
        } }, shots(p).length > 1 ? "Remove this round" : "Remove photo"),
        h("span", { className: "gap" }),
        h("button", { type: "button", className: "quiet", onclick: () => dlg.close() }, "Cancel"), save)));
  drawPics();
  document.body.append(dlg);
  dlg.showModal();
  map = worldMap(mapEl);
  map.on("click", (e) => { const w = e.latlng.wrap(); put({ lat: w.lat, lng: w.lng }); });
  if (spot) put(spot, 12);
}

function backup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(photos)], { type: "application/json" }));
  h("a", { href: url, download: "photo-guesser-backup.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function restore() {
  const input = h("input", { type: "file", accept: ".json", onchange: async () => {
    try {
      const list = JSON.parse(await input.files[0].text());
      if (!Array.isArray(list) || !list.every((p) => p.id && shots(p).every((d) => String(d).startsWith("data:image/jpeg;base64,")))) throw 0;
      for (const p of list) await savePhoto(p);
      photos = await allPhotos();
      library(`Restored ${list.length} photos`);
    } catch { library("That file isn't a photo backup."); }
  } });
  input.click();
}

/* ---------- Room ---------- */
async function openRoom() {
  if (!session) {
    const letters = "ABCDEFGHJKMNPQRSTUVWXYZ";
    for (let tries = 0; !session; tries++) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => letters[n % letters.length]).join("");
      try {
        await fb.set(at(`${code}/host`), uid);
        session = { code, game: 0, order: [] };
      } catch (e) { if (tries > 4) throw e; }
    }
    await fb.set(at(`${session.code}/state`), { phase: "lobby" });
    saveSession();
  }
  enterRoom();
}

function enterRoom() {
  leaveSubs();
  state = null;
  shown = "";
  const { code } = session;
  subs = [
    fb.onValue(at(`${code}/players`), (s) => { players = byJoin(s.val()); if (!handOver()) refresh(); }),
    fb.onValue(at(`${code}/results`), (s) => {
      results = s.val() || {};
      if (state?.phase !== "reveal") return;
      view === "reveal" ? fillReveal() : render();
    }),
    fb.onValue(at(`${code}/state`), (s) => { state = s.val(); if (state) render(); }),
  ];
  setMusic();
}
function leaveSubs() {
  subs.forEach((f) => f());
  subs = [];
  unwatchGuesses?.();
  unwatchGuesses = null;
  setMusic();
}

const closeRoom = guard(async () => {
  if (!confirm("End the game for everyone? Your photos are kept.")) return;
  leaveSubs();
  await fb.remove(at(session.code));
  session = null;
  saveSession();
  library();
});

const joinUrl = () => {
  const u = new URL("./", location.href);
  if (emu) u.searchParams.set("emu", "1");
  u.searchParams.set("room", session.code);
  return u.href;
};

// The code stays up during the game, so anyone can join late or come back. Click it for a big one.
const qrImage = (size) => {
  const qr = qrcode(0, "M");
  qr.addData(joinUrl());
  qr.make();
  return h("img", { className: "qr", src: qr.createDataURL(size, size * 2), alt: "QR code to join" });
};
const joinCard = () => h("button", { type: "button", className: "joincard", title: "Show it bigger", onclick: () => {
  const dlg = h("dialog", { className: "editor teams bigcode", onclose: () => dlg.remove(), onclick: () => dlg.close() },
    h("h2", {}, "Join or rejoin the game"), qrImage(12), h("p", { className: "code" }, session.code), h("p", { className: "url" }, joinUrl()),
    h("button", { className: "quiet" }, "Close"));
  document.body.append(dlg);
  dlg.showModal();
} }, qrImage(4), h("span", {}, h("small", {}, "Join or rejoin"), h("b", {}, session.code), h("small", {}, new URL("./", location.href).href.replace(/^https?:\/\/|\/$/g, ""))));

// Someone came back on another phone or browser: the same name is in the room twice. The later one takes over
// the earlier one's scores, team and guess.
function handOver() {
  if (busy) return false;
  const all = Object.entries(players), same = (a, b) => a.name.toLowerCase() === b.name.toLowerCase();
  const next = all.find(([, p], i) => all.slice(0, i).some(([, q]) => same(p, q)));
  if (!next) return false;
  const id = next[0], old = all.find(([, q]) => same(next[1], q))[0];
  busy = true;
  (async () => {
    const change = { [`players/${old}`]: null };
    const done = (await fb.get(at(`${session.code}/results`))).val() || {};
    for (const [key, r] of Object.entries(done)) {
      const was = r.scores?.[old];
      if (!was) continue;
      change[`results/${key}/scores/${old}`] = null;
      if ((r.scores[id]?.total || 0) <= (was.total || 0)) change[`results/${key}/scores/${id}`] = was;
      Object.entries(r.teamScores || {}).forEach(([t, side]) => { if (side.best === old) change[`results/${key}/teamScores/${t}/best`] = id; });
      if (r.teams?.of?.[old] != null) { change[`results/${key}/teams/of/${old}`] = null; change[`results/${key}/teams/of/${id}`] = r.teams.of[old]; }
    }
    if (session.teams?.of[old] != null) { session.teams.of[id] = session.teams.of[old]; delete session.teams.of[old]; }
    if (state?.teams?.of?.[old] != null) { change[`state/teams/of/${old}`] = null; change[`state/teams/of/${id}`] = state.teams.of[old]; }
    const by = session.places?.by;
    if (by?.[old]) { by[id] = by[old]; delete by[old]; }
    session.moved = { ...session.moved, [old]: id };
    delete session.moved[id];
    saveSession();
    guesses = moved(guesses);
    await fb.update(at(session.code), change);
  })().catch(console.error).finally(() => { busy = false; refresh(); });
  return true;
}
// Guesses sent before switching phones count for the new one, until it sends its own.
function moved(list) {
  const out = { ...list };
  for (const id of Object.keys(list)) {
    let to = id;
    while (session.moved?.[to]) to = session.moved[to];
    if (to === id) continue;
    delete out[id];
    out[to] ||= list[id];
  }
  return out;
}

/* ---------- Teams and modifiers ---------- */
const teamsNow = () => (session.teams?.n ? session.teams : null);
const teamSize = (t) => Object.keys(players).filter((id) => session.teams.of[id] === t).length;
// Puts anyone without a team on the smallest one.
function placeEveryone() {
  const t = teamsNow();
  if (!t) return false;
  const lost = Object.keys(players).filter((id) => !(t.of[id] < t.n));
  for (const id of lost) {
    const sizes = Array.from({ length: t.n }, (_, i) => teamSize(i));
    t.of[id] = sizes.indexOf(Math.min(...sizes));
  }
  if (lost.length) saveSession();
  return lost.length > 0;
}
const sendTeams = () => fb.set(at(`${session.code}/state/teams`), teamsNow()).catch(fail);
function setTeamCount(n) {
  session.teams = n ? { n, of: {} } : null;
  placeEveryone();
  saveSession();
  sendTeams();
}

// Pick who's on which team. In the lobby it takes effect at once, during a game from the next round.
function teamEditor() {
  const { n, of } = session.teams;
  let draft = { ...of };
  const totals = Object.fromEntries(standings(players, state.phase === "lobby" ? {} : results).map((r) => [r.uid, r.total]));
  const list = h("div", { className: "swap" });
  const note = h("p", { className: "note", role: "status" });
  const done = h("button", { type: "button", onclick: () => {
    session.teams.of = { ...session.teams.of, ...draft };
    saveSession();
    if (state.phase === "lobby") sendTeams();
    dlg.close();
  } }, "Save teams");
  const draw = () => {
    const ids = Object.keys(players);
    const sizes = Array.from({ length: n }, (_, i) => ids.filter((id) => draft[id] === i).length);
    note.textContent = sizes.includes(0) ? "Every team needs at least one player." : "";
    done.disabled = sizes.includes(0);
    const buttons = (id) => Array.from({ length: n }, (_, i) => h("button", { type: "button", "aria-pressed": String(draft[id] === i), style: `--c:${TEAMS[i][1]}`,
      onclick: () => { draft[id] = i; draw(); } }, TEAMS[i][0]));
    const menu = (id) => h("select", { "aria-label": `Team for ${players[id].name}`, style: `border-color:${TEAMS[draft[id]]?.[1]}`, onchange: (e) => { draft[id] = +e.target.value; draw(); } },
      Array.from({ length: n }, (_, i) => h("option", { value: i, selected: draft[id] === i }, TEAMS[i][0])));
    list.replaceChildren(...ids.map((id) => h("div", { className: "row" },
      h("span", { className: "who" }, players[id].name, state.phase !== "lobby" && h("small", {}, `${(totals[id] || 0).toLocaleString("en-US")} points so far`)),
      h("span", { className: "pick", role: "group", "aria-label": `Team for ${players[id].name}` },
        n > 4 ? menu(id) : buttons(id)))));
  };
  const dlg = h("dialog", { className: "editor teams", onclose: () => dlg.remove() },
    h("h2", {}, "Choose the teams"),
    h("p", { className: "small" }, state.phase === "lobby" ? "New players join the smallest team." : "Changes count from the next round on. Each team keeps the points it already has."),
    list, note,
    h("div", { className: "row" },
      h("button", { type: "button", className: "link", onclick: () => {
        Object.keys(players).map((id) => [Math.random(), id]).sort((a, b) => a[0] - b[0]).forEach(([, id], i) => (draft[id] = i % n));
        draw();
      } }, "Shuffle"),
      h("span", { className: "gap" }),
      h("button", { type: "button", className: "quiet", onclick: () => dlg.close() }, "Cancel"), done));
  draw();
  document.body.append(dlg);
  dlg.showModal();
}

// Distance scoring, streak range, speed bonus and team countdown. Kept in this browser for later games too.
const rulesText = () => `Half points at ${range(Math.round(rules.halfKm / KM_PER_UNIT) * KM_PER_UNIT)} away. Hot streak within ${range(rules.streakKm)}. Speed bonus up to ${rules.speed.toLocaleString("en-US")}. `
  + (rules.rush ? `${rules.rush} seconds left once a team is all in.` : "No countdown when a team is all in.");
function settings() {
  const playing = state.phase === "round";
  const num = (value, min, max, step = 1) => h("input", { type: "number", value, min, max, step, required: true, inputMode: "decimal" });
  const halfShown = Math.round(rules.halfKm / KM_PER_UNIT);
  const half = num(halfShown, 1, 5000);
  const halfKm = () => (+half.value === halfShown ? rules.halfKm : half.value * KM_PER_UNIT); // unchanged: keep the exact value
  const miles = num(+(rules.streakKm / KM_PER_UNIT).toFixed(1), 0.1, 5000, "any");
  const speed = num(rules.speed, 0, 2000);
  const rush = num(rules.rush, 0, 600);
  const time = timePicker();
  const volume = (key, after) => h("input", { type: "range", min: 0, max: 100, value: Math.round(sound[key] * 100),
    oninput: (e) => setSound({ [key]: e.target.value / 100 }), onchange: after });
  const worth = h("span", { className: "small" }), examples = h("span", { className: "small" });
  const explain = () => {
    const n = Math.max(0, +speed.value || 0), km = half.value >= 1 ? halfKm() : 0;
    examples.textContent = "Lower is stricter. " + (km ? [10, 50, 250, 1000].map((d) =>
      `${d.toLocaleString("en-US")} ${units} off: ${score(d * KM_PER_UNIT, km).toLocaleString("en-US")}`.replaceAll(" ", "\u00a0")).join(" · ") : "");
    const closer = speedWorthKm(n, km || rules.halfKm) / KM_PER_UNIT;
    worth.textContent = n
      ? `The first gets up to ${n.toLocaleString("en-US")}, the tenth up to ${Math.round(n / 10).toLocaleString("en-US")}. Someone slower still beats the first if they're about ${range((closer < 10 ? closer : Math.round(closer)) * KM_PER_UNIT)} closer.`
      : "No points for being quick, except in \"Speed is key\" rounds.";
  };
  speed.addEventListener("input", explain);
  half.addEventListener("input", explain);
  explain();
  const dlg = h("dialog", { className: "editor teams", onclose: () => dlg.remove() },
    h("form", { onsubmit: (e) => {
      e.preventDefault();
      rules = { halfKm: halfKm(), streakKm: miles.value * KM_PER_UNIT, speed: +speed.value, rush: +rush.value, limit: +time.value };
      saveRules();
      if (view === "lobby") lobby();
      changeClock();
      dlg.close();
    } },
      h("h2", {}, "Game settings"),
      playing && h("p", { className: "small" }, "The round time and countdown change right away. Everything about points changes from the next round."),
      h("div", { className: "fields" },
      h("label", {}, "Time per round", time,
        h("span", { className: "small" }, "With no limit, a round ends when everyone has guessed, a team's countdown runs out, or you end it.")),
      h("label", {}, "Countdown once a whole team has guessed (seconds)", rush,
        h("span", { className: "small" }, "For team games. It never adds time. Use 0 for no countdown.")),
      h("label", {}, `Distance for half points (${units === "mi" ? "miles" : "km"})`, half, examples),
      h("label", {}, "Speed bonus (points for the first to guess)", speed, worth),
      h("label", {}, `Hot streak range (${units === "mi" ? "miles" : "km"})`, miles,
        h("span", { className: "small" }, "A guess this close keeps a streak going.")),
      h("label", {}, "Music volume", volume("music")),
      h("label", {}, "Sound effects volume", volume("effects", () => effect("guess")))),
      h("div", { className: "row" }, h("span", { className: "gap" }),
        h("button", { type: "button", className: "quiet", onclick: () => dlg.close() }, "Cancel"),
        h("button", {}, "Save settings"))));
  document.body.append(dlg);
  dlg.showModal();
}

// Once everyone on a team has pressed "Guess", the other teams get only so long.
const roundEnd = () => (rules.limit ? state.startsAt + rules.limit * 1000 : 0);
const rushEnd = (from) => Math.min(roundEnd() || Infinity, from + rules.rush * 1000);
function checkRush() {
  const t = teamsNow();
  if (busy || !t || !rules.rush || state?.phase !== "round" || state.rush) return;
  const team = Array.from({ length: t.n }, (_, i) => i).find((i) => {
    const mine = Object.keys(players).filter((id) => t.of[id] === i);
    return mine.length && mine.every((id) => guesses[id]?.final);
  });
  if (team == null) return;
  const from = Math.max(now(), state.startsAt);
  effect("team");
  sendClock({ rush: { team, from }, endsAt: Math.min(state.endsAt || Infinity, rushEnd(from)) });
}
// New round time or countdown during a round. Both count from when they started, but if that cuts the
// round short everyone still gets a few seconds to react.
function changeClock() {
  if (state?.phase !== "round") return;
  const rush = rules.rush ? state.rush || null : null;
  const end = rush ? rushEnd(rush.from) : roundEnd();
  const soonest = Math.min(state.endsAt || Infinity, Math.max(now(), state.startsAt) + 5000);
  sendClock({ rush, endsAt: end && Math.max(soonest, end) });
  checkRush();
}
const sendClock = (change) => fb.update(at(`${session.code}/state`), change).catch(fail);

// Switches for the round that comes next. Double points and speed last one round, streaks stay on.
function modSwitches() {
  const next = (session.next ||= {});
  const one = (key, label, title) => h("button", { type: "button", title, "aria-pressed": String(!!next[key]), onclick: (e) => {
    next[key] = !next[key];
    e.currentTarget.setAttribute("aria-pressed", next[key]);
    saveSession();
  } }, label);
  return h("div", { className: "switches", role: "group", "aria-label": "Next round" },
    one("double", "2× points", "The next round is worth double"),
    one("speed", "Speed is key", "In the next round, being quick is worth at least 1,000 points"),
    one("streak", "Hot streaks", "Every close guess in a row adds 10% to the next score. Set how close under Settings. Tops out at 50%. Stays on until you switch it off."));
}

/* ---------- Game flow ---------- */
const startGame = guard(async () => {
  const pool = located();
  const n = Math.min(opts.rounds, pool.length);
  // Photos nobody has seen yet go first.
  const shuffled = pool.map((p) => [p.played ? 1 : 0, Math.random(), p.id]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  session.order = shuffled.slice(0, n).map((x) => x[2]).sort(() => Math.random() - 0.5);
  session.game++;
  saveSession();
  await fb.remove(at(`${session.code}/results`));
  await startRound(1);
});

// Photos go out while everyone looks at the previous result, so the next round starts for all at once.
let sent = {};
function sendPhotos(round) {
  const p = photos.find((x) => x.id === session.order[round - 1]);
  if (!p) throw new Error("A photo for this round was removed.");
  const key = `g${session.game}r${round}`, id = session.code + key;
  if (sent.id !== id) {
    const mine = (sent = { id });
    mine.done = fb.set(at(`${session.code}/photo`), { key, photos: shots(p) });
    mine.done.catch((e) => { console.error(e); if (sent === mine) sent = {}; });
  }
  return sent.done;
}

async function startRound(round) {
  const p = photos.find((x) => x.id === session.order[round - 1]);
  await sendPhotos(round);
  const key = `g${session.game}r${round}`;
  // Only the first round's photos still have to load now.
  placeEveryone();
  const { double, speed: fast, streak } = session.next || {};
  const mods = { double: !!double, key: !!fast, streak: !!streak, halfKm: rules.halfKm, streakKm: rules.streakKm, speed: fast ? speedIsKey(rules.speed) : rules.speed };
  const startsAt = now() + READY_MS + (round === 1 ? (shots(p).length - 1) * 1000 : 0);
  await fb.set(at(`${session.code}/state`), {
    phase: "round", key, round, total: session.order.length, startsAt,
    endsAt: rules.limit ? startsAt + rules.limit * 1000 : 0,
    mods, teams: teamsNow(),
  });
  session.next = { streak: mods.streak };
  saveSession();
  p.played = true;
  await savePhoto(p);
}

// Who pressed "Guess" first, second and so on, as their guesses reach this page. Saved so a reload keeps the order.
function notePlaces(key, list) {
  if (session.places?.key !== key) session.places = { key, by: {} };
  const { by } = session.places;
  // Whoever takes their guess back loses their place, and those behind move up.
  for (const id of Object.keys(by).filter((x) => list[x] && !list[x].final)) {
    const gone = by[id];
    delete by[id];
    for (const x of Object.keys(by)) if (by[x] > gone) by[x]--;
    saveSession();
  }
  const fresh = Object.keys(list).filter((id) => list[id].final && !by[id]);
  if (!fresh.length) return;
  const place = Object.keys(by).length + 1;
  for (const id of fresh) by[id] = place;
  saveSession();
}

const finishRound = guard(async () => {
  if (state?.phase !== "round") return;
  const { key, round, total, mods = {} } = state;
  const p = photos.find((x) => x.id === session.order[round - 1]);
  const got = moved((await fb.get(at(`${session.code}/guesses/${key}`))).val() || {});
  const answer = { lat: p.lat, lng: p.lng, caption: p.caption || "" };
  notePlaces(key, got);
  placeEveryone();
  const teams = teamsNow();
  const { scores, teamScores } = scoreRound({ answer, guesses: got, players, places: session.places.by, mods, teams, results });
  await fb.update(at(session.code), {
    [`results/${key}`]: { round, answer, scores, teamScores, mods, teams },
    state: { phase: "reveal", key, round, total, teams },
  });
  if (round < total) sendPhotos(round + 1).catch(() => {}); // "Next round" tries again
});

const next = guard(async () => {
  if (state.phase !== "reveal") return;
  if (state.round < state.total) await startRound(state.round + 1);
  else await showFinal();
});

const showFinal = () => fb.set(at(`${session.code}/state`), { phase: "final", teams: teamsNow() });
// Stop before the last round. A round still being played doesn't count.
const stopEarly = guard(async () => {
  const playing = state.phase === "round";
  if (!confirm(playing ? "End the game now? This round won't count." : "End the game now and show the winner?")) return;
  if (Object.keys(results).length) await showFinal();
  else await fb.set(at(`${session.code}/state`), { phase: "lobby", teams: teamsNow() });
});

const again = guard(async () => {
  await fb.set(at(`${session.code}/state`), { phase: "lobby", teams: teamsNow() });
});

// From the winning screen: photos first, then "Back to the game" opens the lobby.
const editPhotos = guard(async () => {
  await fb.set(at(`${session.code}/state`), { phase: "lobby", teams: teamsNow() });
  leaveSubs();
  library();
});

const kick = (id) => {
  if (confirm(`Remove ${players[id].name} from the game? They can join again with the code.`)) return fb.remove(at(`${session.code}/players/${id}`)).catch(fail);
};
const playerRow = (id, props = {}) => h("li", props, bauble(players[id].name, colorOf(players, id)), h("span", {}, players[id].name),
  h("button", { type: "button", className: "kick", title: `Remove ${players[id].name}`, "aria-label": `Remove ${players[id].name}`, onclick: () => kick(id) }, "×"));
// For the results screen, where the list is a scoreboard
function removePlayers() {
  const list = h("div", { className: "swap" });
  const draw = () => list.replaceChildren(...Object.keys(players).map((id) => h("div", { className: "row" },
    h("span", { className: "who" }, players[id].name),
    h("button", { type: "button", className: "quiet", onclick: async () => { await kick(id); draw(); } }, "Remove"))));
  const dlg = h("dialog", { className: "editor teams", onclose: () => dlg.remove() }, h("h2", {}, "Remove players"), list,
    h("div", { className: "row" }, h("span", { className: "gap" }), h("button", { type: "button", onclick: () => dlg.close() }, "Done")));
  draw();
  document.body.append(dlg);
  dlg.showModal();
}

setInterval(() => {
  if (state?.phase !== "round" || view !== "round" || handOver()) return;
  const t = now();
  showClock(state);
  const left = state.endsAt ? Math.ceil((state.endsAt - t) / 1000) : 0;
  if (t > state.startsAt && left > 0 && left <= 10 && left !== ticked) effect("tick");
  ticked = left;
  if (state.endsAt && t > state.endsAt + GRACE_MS) finishRound();
  else checkAllIn();
}, 250);

function checkAllIn() {
  const ids = Object.keys(players);
  if (state?.phase === "round" && ids.length && ids.every((id) => guesses[id]?.final)) finishRound();
  else checkRush();
}

/* ---------- Host screens ---------- */
function render() {
  setTeams(state.teams);
  setMusic();
  const want = state.phase + (state.key || "");
  if (shown === want) return refresh(); // same screen, only the teams changed
  if (state.phase !== "round") { unwatchGuesses?.(); unwatchGuesses = null; }
  ({ lobby, round: roundView, reveal, final }[state.phase])();
  if (view === state.phase) {
    shown = want;
    if (view !== "lobby") effect({ round: "start", reveal: "reveal", final: "winner" }[view]);
  }
}
// Player list changes without a change of phase
function refresh() {
  if (!state) return;
  if (["lobby", "round"].includes(state.phase) && placeEveryone()) sendTeams();
  if (view === "lobby") fillLobby();
  if (view === "round") { fillRound(); checkAllIn(); }
  if (view === "reveal") fillReveal();
}

// Forget which rounds were played, so all of them can come up again
const resetPlayed = guard(async () => {
  if (!confirm("Mark every round as not played yet? They'll all have the same chance of coming up again. Your photos stay as they are.")) return;
  const done = photos.filter((p) => p.played);
  await Promise.all(done.map((p) => savePhoto({ ...p, played: false })));
  for (const p of done) p.played = false;
  if (view === "lobby") lobby();
});

function lobby() {
  view = "lobby";
  const max = located().length;
  opts.rounds = Math.min(opts.rounds, max);
  const pick = (label, key, choices) => h("label", {}, label,
    h("select", { onchange: (e) => (opts[key] = +e.target.value) },
      choices.map(([v, t]) => h("option", { value: v, selected: opts[key] === v }, t))));
  const fresh = located().filter((p) => !p.played).length;
  show(h("main", { className: "sheet wide lobby" },
    h("section", { className: "invite" },
      h("h1", {}, "Join the game"),
      qrImage(8),
      h("p", { className: "code", "aria-label": "Room code" }, session.code),
      h("p", { className: "small url" }, joinUrl())),
    h("section", {},
      h("h2", { id: "count" }), h("div", { id: "people" }),
      h("div", { className: "row" },
        h("label", {}, "Teams", h("select", { onchange: (e) => setTeamCount(+e.target.value) },
          [[0, "No teams"], ...TEAMS.slice(1).map((_, i) => [i + 2, `${i + 2} teams`])].map(([v, t]) => h("option", { value: v, selected: (session.teams?.n || 0) === v }, t)))),
        pick("Rounds", "rounds", Array.from({ length: max }, (_, i) => [i + 1, String(i + 1)])),
        h("label", {}, "Time per round", timePicker((e) => { rules.limit = +e.target.value; saveRules(); }))),
      h("button", { id: "choose", className: "quiet", onclick: teamEditor }, "Choose the teams"),
      h("p", { className: "mods-title" }, "For the first round"), modSwitches(),
      h("p", { className: "small" }, h("span", { id: "rules" }, rulesText()), " ", h("button", { className: "link", onclick: settings }, "Change settings")),
      h("p", { className: "small" },
        fresh ? `${fresh} of ${max} rounds not played yet. Those come up first.` : `All ${max} rounds have been played, so they come up in any order.`,
        fresh < max && [" ", h("button", { className: "link", onclick: resetPlayed }, "Reset played rounds")]),
      h("div", { className: "row" },
        h("button", { id: "start", className: "big", onclick: startGame }, "Start the game"),
        h("button", { className: "quiet", onclick: () => { leaveSubs(); library(); } }, "Edit photos")),
      h("button", { className: "link", onclick: closeRoom }, "Close this room"))));
  fillLobby();
}
function fillLobby() {
  const ids = Object.keys(players);
  $("#count").textContent = ids.length ? `${ids.length} ${ids.length === 1 ? "player" : "players"} in` : "Waiting for players";
  const t = teamsNow();
  const empty = t && Array.from({ length: t.n }, (_, i) => teamSize(i)).includes(0);
  $("#start").disabled = !ids.length || empty;
  $("#start").textContent = ids.length && empty ? "Every team needs a player" : "Start the game";
  $("#choose").classList.toggle("hidden", !t || !ids.length);
  $("#people").replaceChildren(lobbyList(players, (id) => playerRow(id)));
}

function roundView() {
  view = "round";
  guesses = {};
  const p = photos.find((x) => x.id === session.order[state.round - 1]);
  const photo = h("div", { className: "photo" });
  show(h("main", { className: "stage" }, photo,
    h("div", { className: "hud" }, h("span", {}, `Round ${state.round} of ${state.total}`), h("b", { id: "clock" }), h("p", { id: "rush", role: "status" }), modChips(state.mods)),
    h("aside", { className: "side" }, joinCard(), h("h2", { id: "count" }), h("ul", { id: "people", className: "people" }),
      h("div", { className: "foot" },
        h("button", { className: "quiet", onclick: finishRound }, "End round now"),
        h("div", { className: "row" },
          h("button", { className: "link", onclick: settings }, "Settings"), h("span", { className: "gap" }),
          h("button", { className: "link", onclick: stopEarly }, "End the game"))))));
  if (p) gallery(photo, shots(p), "Photo to locate");
  fillRound();
  unwatchGuesses?.();
  unwatchGuesses = fb.onValue(at(`${session.code}/guesses/${state.key}`), (s) => {
    const before = Object.values(guesses).filter((g) => g.final).length;
    guesses = moved(s.val() || {});
    if (Object.values(guesses).filter((g) => g.final).length > before) effect("guess");
    notePlaces(state.key, guesses);
    fillRound();
    checkAllIn();
  });
}
function fillRound() {
  const ids = Object.keys(players);
  $("#count").textContent = `${ids.filter((id) => guesses[id]?.final).length} of ${ids.length} guessed`;
  $("#people").replaceChildren(...ids.map((id) => playerRow(id, { className: guesses[id]?.final ? "in" : "" })));
}

function reveal() {
  const r = results[state.key];
  if (!r) return; // its listener renders this again
  view = "reveal";
  setTeams(r.teams);
  const mapEl = h("div", { className: "map" });
  const p = photos.find((x) => x.id === session.order[state.round - 1]);
  const last = state.round === state.total;
  const photo = h("div", { className: "photo" });
  const size = h("button", { className: "quiet size", onclick: () => {
    size.textContent = views.classList.toggle("full") ? "Show the map" : "Enlarge photo";
  } }, "Enlarge photo");
  const views = h("div", { className: "views" }, p && h("div", { className: "frame" }, photo, size), mapEl);
  show(h("main", { className: "stage reveal" }, views,
    h("aside", { className: "side" }, joinCard(),
      h("h2", {}, r.answer.caption || `Round ${state.round} of ${state.total}`),
      modChips(r.mods),
      h("div", { id: "standings" }),
      h("button", { className: "link small", onclick: removePlayers }, "Remove a player"),
      h("div", { className: "foot" },
        !last && h("p", { className: "mods-title" }, "For the next round"),
        !last && modSwitches(),
        h("button", { className: "big", onclick: next }, last ? "Show the winner" : "Next round"),
        !last && h("div", { className: "row" },
          r.teams && h("button", { className: "link", onclick: teamEditor }, "Swap players"),
          h("button", { className: "link", onclick: settings }, "Settings"),
          h("span", { className: "gap" }),
          h("button", { className: "link", onclick: stopEarly }, "End the game"))))));
  fillReveal();
  if (p) {
    // Wide photos sit above the map, tall ones beside it.
    const img = new Image();
    img.onload = () => {
      views.classList.toggle("tall", img.naturalHeight > img.naturalWidth);
      gallery(photo, shots(p), "The photo from this round");
      drawReveal(worldMap(mapEl), r, players);
    };
    img.src = p.data;
  } else drawReveal(worldMap(mapEl), r, players);
}

// The scores, again when someone joins, leaves or comes back
function fillReveal() {
  const r = results[state?.key];
  if (!r || !$("#standings")) return;
  setTeams(r.teams);
  $("#standings").replaceChildren(r.teams ? teamBoard(teamStandings(teamNames(r.teams), results), players, { result: r })
    : board(standings(players, results), players, { result: r }));
}

function final() {
  view = "final";
  const rows = standings(players, results);
  const sides = state.teams && teamStandings(teamNames(state.teams), results);
  // Every photo of the rounds that counted, in the order they were played
  const seen = Object.values(results).sort((a, b) => a.round - b.round)
    .map((r) => photos.find((p) => p.id === session.order[r.round - 1])).filter(Boolean)
    .flatMap((p) => shots(p).map((src) => ({ src, caption: p.caption || "" })));
  const [left, right] = seen.length ? credits(seen) : [];
  show(h("main", { className: "finish" }, left, h("section", { className: "sheet final" },
    h("h1", {}, sides ? finale(sides, true) : finale(rows)),
    h("div", { className: "row" },
      h("button", { className: "big", onclick: again }, "New game"),
      h("button", { className: "quiet", onclick: editPhotos }, "Edit photos"),
      h("button", { className: "link", onclick: closeRoom }, "Close this room")),
    h("p", { className: "small" }, "A new game starts from the lobby. Everyone stays in the room, and you can change the teams and settings first."),
    sides && teamBoard(sides, players), sides && h("h2", {}, "Player by player"), board(rows, players)), right));
}

/* ---------- Start ---------- */
if (!configured) show(setupNotice());
else {
  try {
    [uid, photos] = await Promise.all([connect(), allPhotos()]);
    navigator.storage?.persist?.();
    session = JSON.parse(localStorage.getItem("host-session") || "null");
    if (session) {
      const owner = (await fb.get(at(`${session.code}/host`))).val();
      if (owner !== uid) { session = null; saveSession(); }
    }
    const live = session && (await fb.get(at(`${session.code}/state/phase`))).val();
    live && live !== "lobby" ? enterRoom() : library();
  } catch (e) {
    console.error(e);
    show(h("main", { className: "sheet" }, h("h1", {}, "Can't connect"),
      h("p", {}, "Check the internet connection and the Firebase settings in README.md, then reload."),
      h("p", { className: "small" }, e.message)));
  }
}
