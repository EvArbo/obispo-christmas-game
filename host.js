import { $, h, fb, at, byJoin, now, connect, configured, emu, setupNotice, clock, bauble, colorOf, starIcon,
  worldMap, photoViewer, drawReveal, board, finale } from "./common.js";
import { score, distanceKm, standings } from "./scoring.js";
import { allPhotos, savePhoto, removePhoto, importPhoto, parseCoords, searchPlace } from "./library.js";

const app = $("#app");
const READY_MS = 4000;  // "get ready" pause while phones load the photo
const GRACE_MS = 1800;  // wait for pins still in flight when the clock runs out

let uid, photos = [], session = null, state = null, players = {}, results = {}, guesses = {};
let subs = [], unwatchGuesses = null, busy = false, view = "";
let opts = { rounds: 5, limit: 60 };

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
  show(h("main", { className: "sheet wide" },
    h("header", { className: "bar" },
      h("div", {}, h("h1", {}, "Your photos"),
        h("p", { role: "status" }, note || (photos.length
          ? `${photos.length} ${photos.length === 1 ? "photo" : "photos"}` + (missing ? `, ${missing} still ${missing === 1 ? "needs" : "need"} a location` : ", all with locations")
          : "They stay in this browser until you play them."))),
      h("div", { className: "row" }, input,
        h("button", { className: "quiet", onclick: () => input.click() }, "Add photos"),
        h("button", { disabled: !located().length, onclick: guard(openRoom) }, session ? "Back to the game" : "Open the game"))),
    drop,
    h("footer", { className: "row small" },
      photos.length > 0 && h("button", { className: "link", onclick: backup }, "Save a backup"),
      h("button", { className: "link", onclick: restore }, "Restore a backup"))));
}

function card(p) {
  return h("button", { className: "postcard" + (p.lat == null ? " todo" : ""), onclick: () => edit(p) },
    h("img", { src: p.data, alt: p.caption || "Photo", loading: "lazy" }),
    h("span", {}, p.caption || (p.lat == null ? "Set location" : `${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`)),
    p.lat == null && p.caption && h("em", {}, "Set location"),
    p.played && h("i", {}, "Played"));
}

async function addFiles(files) {
  const bad = [];
  for (const [i, f] of files.entries()) {
    library(`Adding photo ${i + 1} of ${files.length}…`);
    try { photos.push(await importPhoto(f)); } catch (e) { console.error(f.name, e); bad.push(f.name); }
  }
  library(bad.length ? `Couldn't open: ${bad.join(", ")}` : "");
}

function edit(p) {
  let spot = p.lat == null ? null : { lat: p.lat, lng: p.lng };
  let marker, map;
  const mapEl = h("div", { className: "map" });
  const list = h("ul", { className: "hits" });
  const q = h("input", { type: "text", placeholder: "Eiffel Tower, or 48.858, 2.294", "aria-label": "Place, coordinates or Google Maps link" });
  const cap = h("input", { type: "text", value: p.caption, maxLength: 120, placeholder: "Grandma's 70th, Lisbon" });
  const save = h("button", { type: "button", disabled: !spot, onclick: async () => {
    Object.assign(p, spot, { caption: cap.value.trim() });
    try { await savePhoto(p); } catch (e) { return fail(e); }
    dlg.close();
  } }, "Save");
  const put = (s, zoom) => {
    spot = s;
    save.disabled = false;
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
    h("div", { className: "editor-photo" }, h("img", { src: p.data, alt: "" })),
    h("div", { className: "editor-form" },
      h("h2", {}, "Where was this?"),
      h("form", { className: "row", onsubmit: find }, q, h("button", { className: "quiet" }, "Find")),
      list, mapEl,
      h("label", {}, "Caption, shown after the round (optional)", cap),
      h("div", { className: "row" },
        h("button", { type: "button", className: "link", onclick: async () => {
          if (!confirm("Remove this photo from the game?")) return;
          await removePhoto(p.id);
          photos = photos.filter((x) => x !== p);
          dlg.close();
        } }, "Remove photo"),
        h("span", { className: "gap" }),
        h("button", { type: "button", className: "quiet", onclick: () => dlg.close() }, "Cancel"), save)));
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
      if (!Array.isArray(list) || !list.every((p) => p.id && String(p.data).startsWith("data:image/jpeg;base64,"))) throw 0;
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
  const { code } = session;
  subs = [
    fb.onValue(at(`${code}/players`), (s) => { players = byJoin(s.val()); refresh(); }),
    fb.onValue(at(`${code}/results`), (s) => { results = s.val() || {}; if (state?.phase === "reveal" && view !== "reveal") render(); }),
    fb.onValue(at(`${code}/state`), (s) => { state = s.val(); if (state) render(); }),
  ];
}
function leaveSubs() {
  subs.forEach((f) => f());
  subs = [];
  unwatchGuesses?.();
  unwatchGuesses = null;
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

/* ---------- Game flow ---------- */
const startGame = guard(async () => {
  const pool = located();
  const n = Math.min(opts.rounds, pool.length);
  // Photos nobody has seen yet go first.
  const shuffled = pool.map((p) => [p.played ? 1 : 0, Math.random(), p.id]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  session.order = shuffled.slice(0, n).map((x) => x[2]).sort(() => Math.random() - 0.5);
  session.limit = opts.limit;
  session.game++;
  saveSession();
  await fb.remove(at(`${session.code}/results`));
  await startRound(1);
});

async function startRound(round) {
  const p = photos.find((x) => x.id === session.order[round - 1]);
  if (!p) throw new Error("A photo for this round was removed.");
  const key = `g${session.game}r${round}`;
  await fb.set(at(`${session.code}/photo`), { key, data: p.data });
  const startsAt = now() + READY_MS;
  await fb.set(at(`${session.code}/state`), {
    phase: "round", key, round, total: session.order.length, startsAt,
    endsAt: session.limit ? startsAt + session.limit * 1000 : 0,
  });
  p.played = true;
  await savePhoto(p);
}

const finishRound = guard(async () => {
  if (state?.phase !== "round") return;
  const { key, round, total } = state;
  const p = photos.find((x) => x.id === session.order[round - 1]);
  const got = (await fb.get(at(`${session.code}/guesses/${key}`))).val() || {};
  const answer = { lat: p.lat, lng: p.lng, caption: p.caption || "" };
  const scores = {};
  for (const id of Object.keys(players)) {
    const g = got[id];
    if (!g) { scores[id] = { pts: 0 }; continue; }
    const km = distanceKm(g, answer);
    scores[id] = { lat: g.lat, lng: g.lng, km, pts: score(km) };
  }
  await fb.update(at(session.code), {
    [`results/${key}`]: { round, answer, scores },
    state: { phase: "reveal", key, round, total },
  });
});

const next = guard(async () => {
  if (state.phase !== "reveal") return;
  if (state.round < state.total) await startRound(state.round + 1);
  else await fb.set(at(`${session.code}/state`), { phase: "final" });
});

const again = guard(async () => {
  await fb.set(at(`${session.code}/state`), { phase: "lobby" });
});

const kick = (id) => {
  if (confirm(`Remove ${players[id].name} from the game?`)) fb.remove(at(`${session.code}/players/${id}`)).catch(fail);
};

setInterval(() => {
  if (state?.phase !== "round" || view !== "round") return;
  const t = now();
  const el = $("#clock");
  if (el) el.textContent = t < state.startsAt ? "Get ready" : state.endsAt ? clock(state.endsAt - t) : "No limit";
  if (state.endsAt && t > state.endsAt + GRACE_MS) finishRound();
  else checkAllIn();
}, 250);

function checkAllIn() {
  const ids = Object.keys(players);
  if (state?.phase === "round" && ids.length && ids.every((id) => guesses[id]?.final)) finishRound();
}

/* ---------- Host screens ---------- */
function render() {
  if (state.phase !== "round") { unwatchGuesses?.(); unwatchGuesses = null; }
  ({ lobby, round: roundView, reveal, final }[state.phase])();
}
// Player list changes without a change of phase
function refresh() {
  if (!state) return;
  if (view === "lobby") fillLobby();
  if (view === "round") { fillRound(); checkAllIn(); }
}

function lobby() {
  view = "lobby";
  const qr = qrcode(0, "M");
  qr.addData(joinUrl());
  qr.make();
  const max = located().length;
  opts.rounds = Math.min(opts.rounds, max);
  const pick = (label, key, choices) => h("label", {}, label,
    h("select", { onchange: (e) => (opts[key] = +e.target.value) },
      choices.map(([v, t]) => h("option", { value: v, selected: opts[key] === v }, t))));
  const fresh = located().filter((p) => !p.played).length;
  show(h("main", { className: "sheet wide lobby" },
    h("section", { className: "invite" },
      h("h1", {}, "Join the game"),
      h("img", { className: "qr", src: qr.createDataURL(8, 16), alt: "QR code to join" }),
      h("p", { className: "code", "aria-label": "Room code" }, session.code),
      h("p", { className: "small url" }, joinUrl())),
    h("section", {},
      h("h2", { id: "count" }), h("ul", { id: "people", className: "people" }),
      h("div", { className: "row" },
        pick("Rounds", "rounds", Array.from({ length: max }, (_, i) => [i + 1, String(i + 1)])),
        pick("Time per round", "limit", [[30, "30 seconds"], [60, "1 minute"], [90, "1½ minutes"], [120, "2 minutes"], [180, "3 minutes"], [300, "5 minutes"], [0, "No limit"]])),
      h("p", { className: "small" }, `${fresh} of ${max} photos not played yet. Those come up first.`),
      h("div", { className: "row" },
        h("button", { id: "start", className: "big", onclick: startGame }, "Start the game"),
        h("button", { className: "quiet", onclick: () => { leaveSubs(); library(); } }, "Edit photos")),
      h("button", { className: "link", onclick: closeRoom }, "Close this room"))));
  fillLobby();
}
function fillLobby() {
  const ids = Object.keys(players);
  $("#count").textContent = ids.length ? `${ids.length} ${ids.length === 1 ? "player" : "players"} in` : "Waiting for players";
  $("#start").disabled = !ids.length;
  $("#people").replaceChildren(...ids.map((id) => h("li", {},
    h("button", { title: `Remove ${players[id].name}`, onclick: () => kick(id) }, bauble(players[id].name, colorOf(players, id)), players[id].name))));
}

function roundView() {
  view = "round";
  guesses = {};
  const p = photos.find((x) => x.id === session.order[state.round - 1]);
  const photo = h("div", { className: "photo" });
  show(h("main", { className: "stage" }, photo,
    h("div", { className: "hud" }, h("span", {}, `Round ${state.round} of ${state.total}`), h("b", { id: "clock" })),
    h("aside", { className: "side" }, h("h2", { id: "count" }), h("ul", { id: "people", className: "people" }),
      h("button", { className: "quiet", onclick: finishRound }, "End round now"))));
  if (p) photoViewer(photo, p.data, "Photo to locate");
  fillRound();
  unwatchGuesses?.();
  unwatchGuesses = fb.onValue(at(`${session.code}/guesses/${state.key}`), (s) => {
    guesses = s.val() || {};
    fillRound();
    checkAllIn();
  });
}
function fillRound() {
  const ids = Object.keys(players);
  $("#count").textContent = `${ids.filter((id) => guesses[id]?.final).length} of ${ids.length} guessed`;
  $("#people").replaceChildren(...ids.map((id) => h("li", { className: guesses[id]?.final ? "in" : "" },
    h("button", { title: `Remove ${players[id].name}`, onclick: () => kick(id) }, bauble(players[id].name, colorOf(players, id)), players[id].name))));
}

function reveal() {
  const r = results[state.key];
  if (!r) return; // its listener renders this again
  view = "reveal";
  const mapEl = h("div", { className: "map" });
  const p = photos.find((x) => x.id === session.order[state.round - 1]);
  const last = state.round === state.total;
  const photo = h("div", { className: "photo" });
  const size = h("button", { className: "quiet size", onclick: () => {
    size.textContent = views.classList.toggle("full") ? "Show the map" : "Enlarge photo";
  } }, "Enlarge photo");
  const views = h("div", { className: "views" }, p && h("div", { className: "frame" }, photo, size), mapEl);
  show(h("main", { className: "stage reveal" }, views,
    h("aside", { className: "side" },
      h("h2", {}, r.answer.caption || `Round ${state.round} of ${state.total}`),
      board(standings(players, results), players, { result: r }),
      h("button", { className: "big", onclick: next }, last ? "Show the winner" : "Next round"))));
  if (p) {
    // Wide photos sit above the map, tall ones beside it.
    const img = new Image();
    img.onload = () => {
      views.classList.toggle("tall", img.naturalHeight > img.naturalWidth);
      photoViewer(photo, p.data, "The photo from this round");
      drawReveal(worldMap(mapEl), r, players);
    };
    img.src = p.data;
  } else drawReveal(worldMap(mapEl), r, players);
}

function final() {
  view = "final";
  const rows = standings(players, results);
  show(h("main", { className: "sheet final" },
    h("h1", {}, finale(rows)), board(rows, players),
    h("div", { className: "row" },
      h("button", { className: "big", onclick: again }, "Play again"),
      h("button", { className: "quiet", onclick: closeRoom }, "Close this room"))));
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
