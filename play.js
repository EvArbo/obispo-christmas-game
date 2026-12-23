import { $, h, fb, at, byJoin, now, connect, configured, setupNotice, pts, dist, nth, range, showClock, colorOf, pinIcon,
  worldMap, gallery, drawReveal, board, finale,
  setTeams, teamNames, teamBoard, lobbyList, modChips } from "./common.js";
import { standings, teamStandings, streakOf, streakMult } from "./scoring.js";

const app = $("#app");
const show = (...kids) => app.replaceChildren(...kids);
let uid, code = "", me = null, state = null, players = {}, results = {}, photo = null, subs = [], view = "";
let pin = null, locked = false, lockRound = null;
let shown = ""; // the phase and round on screen

const clean = (s) => s.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

/* ---------- Joining ---------- */
function joinScreen(note = "") {
  view = "join";
  const wanted = clean(new URLSearchParams(location.search).get("room") || "");
  const room = h("input", { type: "text", value: wanted, maxLength: 4, autocomplete: "off", autocapitalize: "characters", required: true, className: "code" });
  const name = h("input", { type: "text", value: localStorage.getItem("name") || "", maxLength: 20, autocomplete: "given-name", required: true });
  const msg = h("p", { role: "alert", className: "note" }, note);
  const go = h("button", { className: "big" }, "Join");
  show(h("main", { className: "sheet join" },
    h("h1", {}, "Where in the world was this photo taken?"),
    h("p", {}, "Look at a family photo, drop your pin on the map, and get up to 5,000 points for being close. The first ten to guess get a bonus."),
    h("form", { onsubmit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      msg.textContent = "";
      try { await join(clean(room.value), name.value.trim().replace(/\s+/g, " ")); }
      catch (err) { msg.textContent = err.friendly || "Couldn't join. Check your connection and try again."; if (!err.friendly) console.error(err); }
      go.disabled = false;
    } },
      h("label", {}, "Room code", room), h("label", {}, "Your name", name), msg, go),
    h("p", { className: "small" }, "Running the game? ", h("a", { href: "host.html" + (location.search.includes("emu") ? "?emu=1" : "") }, "Open the host page"))));
  (wanted ? name : room).focus();
}

const oops = (friendly) => Object.assign(new Error(friendly), { friendly });

async function join(room, name) {
  if (room.length !== 4) throw oops("The room code is 4 letters.");
  if (!name) throw oops("Enter your name.");
  if (!(await fb.get(at(`${room}/host`))).exists()) throw oops("No game with that code. Check the host's screen.");
  const there = (await fb.get(at(`${room}/players`))).val() || {};
  if (Object.entries(there).some(([id, p]) => id !== uid && p.name.toLowerCase() === name.toLowerCase()))
    throw oops("Someone already has that name. Pick another.");
  await fb.set(at(`${room}/players/${uid}`), { name, joinedAt: there[uid]?.joinedAt || fb.serverTimestamp() });
  localStorage.setItem("name", name);
  enter(room);
}

function enter(room) {
  code = room;
  localStorage.setItem("room", room);
  state = null;
  view = shown = "";
  keepAwake();
  subs = [
    fb.onValue(at(`${code}/players`), (s) => {
      players = byJoin(s.val());
      me = players[uid];
      if (!me) return leave();
      if (view === "lobby") fillLobby();
      else if (!view && state) render();
    }),
    fb.onValue(at(`${code}/results`), (s) => {
      results = s.val() || {};
      if (state?.phase === "reveal" && view !== "reveal") render();
    }),
    fb.onValue(at(`${code}/photo`), (s) => { photo = s.val(); showPhoto(); }),
    fb.onValue(at(`${code}/state`), (s) => { state = s.val(); if (state && me) render(); }),
  ];
}

function leave() {
  subs.forEach((f) => f());
  subs = [];
  state = me = null;
  localStorage.removeItem("room");
  joinScreen("You're no longer in that game. Enter a code to join again.");
}

/* ---------- Screens ---------- */
function render() {
  setTeams(state.teams);
  // Someone joining or changing team shouldn't restart the round for everyone else.
  const want = state.phase + (state.key || "");
  if (shown === want) { if (view === "lobby") fillLobby(); return; }
  ({ lobby, round, reveal, final }[state.phase])();
  if (view === state.phase) shown = want;
}
const myTeam = (t = state.teams) => (t?.n ? t.of?.[uid] : null);

function lobby() {
  view = "lobby";
  show(h("main", { className: "sheet center" }, h("h1", {}, `You're in, ${me.name}`),
    h("p", { id: "side" }), h("div", { id: "people" })));
  fillLobby();
}
function fillLobby() {
  const t = myTeam();
  $("#side").textContent = (t != null ? `You're on team ${teamNames(state.teams)[t]}. Everyone guesses, and your team's best guess counts. ` : "") + "The host will start the game soon.";
  $("#people").replaceChildren(lobbyList(players, (id) =>
    h("li", {}, !state.teams && h("span", { className: "dot", style: `background:${colorOf(players, id)}` }), players[id].name)));
}

async function round() {
  view = "round";
  pin = null;
  locked = false;
  const { key } = state;
  let marker = null;
  const hot = streakMult(streakOf(results, uid, myTeam()));
  const mapEl = h("div", { className: "map" });
  const btn = h("button", { className: "big", disabled: true, onclick: () => lock() }, "Place your pin on the map");
  const dock = h("div", { className: "dock" }, mapEl, btn);
  const stage = h("main", { className: "stage play" },
    h("div", { className: "photo", id: "photo" }, h("p", {}, "Loading photo…")),
    h("div", { className: "hud" }, h("span", {}, `Round ${state.round} of ${state.total}`), h("b", { id: "clock" }), h("p", { id: "rush", role: "status" }),
      modChips(state.mods, hot > 1 && `${myTeam() != null ? "Team" : "Your"} streak ×${hot}`)),
    dock);
  show(stage);
  showPhoto();

  const map = worldMap(mapEl);
  const mine = (final) => fb.set(at(`${code}/guesses/${key}/${uid}`), { ...pin, final });
  // Zoomed out, the world repeats sideways. Show the pin on the copy that was clicked.
  const place = (ll, shownLng = ll.lng) => {
    pin = ll;
    const shown = [ll.lat, shownLng];
    // Not interactive, so clicks on the pin itself reach the map and can nudge it.
    marker ? marker.setLatLng(shown) : (marker = L.marker(shown, { interactive: false, icon: pinIcon(me.name, colorOf(players, uid)) }).addTo(map));
    if (!locked) { btn.disabled = false; btn.textContent = "Guess"; }
  };
  const lockUi = () => { locked = true; btn.disabled = true; btn.textContent = "Guess locked in. Waiting for the others"; };
  // The pin is saved each time it moves, so it still counts if time runs out before "Guess" is pressed.
  map.on("click", (e) => {
    if (locked || state?.key !== key) return;
    const w = e.latlng.wrap();
    place({ lat: Math.max(-85, Math.min(85, w.lat)), lng: w.lng }, e.latlng.lng);
    mine(false).catch(console.error);
  });
  map.on("moveend", () => {
    if (pin) marker.setLatLng([pin.lat, pin.lng + 360 * Math.round((map.getCenter().lng - pin.lng) / 360)]);
  });
  const lock = async () => {
    if (!pin || locked) return;
    lockUi();
    try { await mine(true); }
    catch (e) {
      console.error(e);
      if (state?.key === key && state.phase === "round") { locked = false; btn.disabled = false; btn.textContent = "Didn't send. Try again"; }
    }
  };
  lockRound = () => { if (!locked) { locked = true; btn.disabled = true; btn.textContent = pin ? "Time's up. Your pin counts" : "Time's up"; } };

  // On laptops the map grows while it's in use, as in GeoGuessr.
  let shrink;
  dock.addEventListener("pointerenter", () => { clearTimeout(shrink); dock.classList.add("open"); });
  dock.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") shrink = setTimeout(() => dock.classList.remove("open"), 1000); });

  // Restore the pin after a page reload.
  const old = (await fb.get(at(`${code}/guesses/${key}/${uid}`)).catch(() => null))?.val();
  if (old && !pin && state?.key === key && view === "round") {
    place({ lat: old.lat, lng: old.lng });
    if (old.final) lockUi();
  }
}

function showPhoto() {
  const el = $("#photo");
  if (view !== "round" || !el || el.dataset.key || photo?.key !== state?.key) return;
  el.dataset.key = photo.key;
  gallery(el, photo.photos, "Photo to locate");
}

function reveal() {
  const r = results[state.key];
  if (!r) return; // its listener renders this again
  view = "reveal";
  setTeams(r.teams);
  const s = r.scores?.[uid], t = myTeam(r.teams), side = r.teamScores?.[t];
  const best = side?.best;
  const mapEl = h("div", { className: "map" });
  show(h("main", { className: "stage reveal" }, mapEl,
    h("aside", { className: "side" },
      h("p", { className: "score" }, h("b", {}, pts(s?.total || 0)), " points"),
      h("div", { className: "meter" }, h("span", { style: `width:${(s?.pts || 0) / 50}%` })),
      h("p", {}, s?.km != null ? `Your pin was ${dist(s.km)} away.` : "You didn't place a pin this round.",
        s?.bonus > 0 && ` You were ${nth(s.place)} to guess, for a ${pts(s.bonus)}-point speed bonus.`,
        s?.pts > 0 && r.mods?.double && " Double points!",
        s?.pts > 0 && s.mult > (r.mods?.double ? 2 : 1) && ` ${t != null ? "Your team's" : "Your"} streak added ${Math.round((s.mult / (r.mods?.double ? 2 : 1) - 1) * 100)}%.`,
        (side || s)?.streak > 0 && ` ${side ? "Your team has" : "You have"} ${(side || s).streak} in a row within ${range(r.mods.streakKm)}, for ${Math.round((streakMult((side || s).streak) - 1) * 100)}% extra next round while streaks are on.`),
      best && players[best] && h("p", {}, h("b", {}, best === uid ? `Your guess counted for team ${teamNames(r.teams)[t]}!` : `${players[best].name}'s guess counted for team ${teamNames(r.teams)[t]}.`)),
      r.answer.caption && h("h2", {}, r.answer.caption),
      r.teams ? teamBoard(teamStandings(teamNames(r.teams), results), players, { me: uid, result: r })
        : board(standings(players, results), players, { me: uid, result: r }),
      h("p", { className: "small" }, "The host will continue."))));
  drawReveal(worldMap(mapEl), r, players, uid);
}

function final() {
  view = "final";
  const rows = standings(players, results);
  const mine = rows.find((r) => r.uid === uid);
  const sides = state.teams && teamStandings(teamNames(state.teams), results);
  show(h("main", { className: "sheet final" }, h("h1", {}, sides ? finale(sides, true) : finale(rows)),
    h("p", { className: "small" }, "Playing again? Stay on this page. The host will start the next game."),
    sides && teamBoard(sides, players, { me: uid }), sides && h("h2", {}, "Player by player"),
    mine && h("p", {}, `You scored ${pts(mine.total)} points in ${mine.rounds.length} ${mine.rounds.length === 1 ? "round" : "rounds"}.`),
    board(rows, players, { me: uid }),
    h("button", { className: "link", onclick: () => { if (confirm("Leave this game?")) fb.remove(at(`${code}/players/${uid}`)).catch(console.error); } }, "Leave the game")));
}

setInterval(() => {
  if (view !== "round" || state?.phase !== "round") return;
  showClock(state);
  if (state.endsAt && now() >= state.endsAt) lockRound?.();
}, 200);

// Stop phones from dimming mid-game
async function keepAwake() {
  try { if (code && document.visibilityState === "visible") await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
}
document.addEventListener("visibilitychange", keepAwake);

/* ---------- Start ---------- */
if (!configured) show(setupNotice());
else {
  try {
    uid = await connect();
    const last = localStorage.getItem("room");
    const wanted = clean(new URLSearchParams(location.search).get("room") || "");
    const back = last && (!wanted || wanted === last) && (await fb.get(at(`${last}/players/${uid}`))).exists();
    back ? enter(last) : joinScreen();
  } catch (e) {
    console.error(e);
    show(h("main", { className: "sheet" }, h("h1", {}, "Can't connect"), h("p", {}, "Check your internet connection, then reload the page.")));
  }
}
