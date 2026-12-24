// GeoGuessr's world-map curve, as worked out by its community:
// 5000 points at the spot, falling off exponentially with distance.
// halfKm is the distance that earns half the points; GeoGuessr's own is about 1,034 km (642 miles).
const WORLD_MAP_KM = 14916.862;

export const score = (km, halfKm = DEFAULTS.halfKm) => Math.round(5000 * Math.exp((-Math.LN2 * km) / halfKm));

// What the host can change under "Settings": the distance for half points, how close counts for a hot streak, the most points for being
// first to guess, the seconds the other teams get once a whole team has guessed (0 = no countdown), and the
// seconds per round (0 = no limit).
export const DEFAULTS = { halfKm: (WORLD_MAP_KM / 10) * Math.LN2, streakKm: 50 * 1.609344, speed: 250, rush: 30, limit: 60 };

// Extra for pressing "Guess" early: up to max for the first player, 10% of max less for each place after, none
// from the eleventh. It shrinks along with the round score, so a wild guess earns next to nothing for being quick.
export const speedBonus = (place, pts, max = DEFAULTS.speed) =>
  (place ? Math.round((max * Math.max(0, 11 - place) * pts) / 50000) : 0);
// "Speed is key" makes it 1,000, or double the usual bonus if that's more.
export const speedIsKey = (usual) => Math.max(1000, 2 * usual);
// How much closer a slower player must be to beat the first one
export const speedWorthKm = (max, halfKm = DEFAULTS.halfKm) => halfKm * Math.log2(1 + max / 5000);

// Hot streaks: each round in a row within range adds 10% to the next score, up to 50%.
export const streakMult = (n) => 1 + Math.min(n || 0, 5) / 10;

const byRound = (results) => Object.values(results || {}).sort((a, b) => a.round - b.round);
// Streak going into the next round: of a team if there are teams, otherwise of a player
export function streakOf(results, uid, team) {
  const last = byRound(results).at(-1);
  return (team == null ? last?.scores?.[uid]?.streak : last?.teamScores?.[team]?.streak) || 0;
}

// Points for one round. teams is null or { n, of: { uid: team number } }.
// Everyone gets their own score; a team gets the score of its best member.
export function scoreRound({ answer, guesses, players, places, mods = {}, teams, results }) {
  const scores = {}, teamScores = [];
  const { halfKm = DEFAULTS.halfKm, streakKm = DEFAULTS.streakKm, speed = DEFAULTS.speed } = mods;
  const before = (uid) => (mods.streak ? streakOf(results, uid, teams?.of[uid]) : 0);
  for (const uid of Object.keys(players)) {
    const g = guesses[uid];
    if (!g) { scores[uid] = { pts: 0, total: 0, streak: 0 }; continue; }
    const km = distanceKm(g, answer), pts = score(km, halfKm), place = places[uid] || 0; // 0: never pressed "Guess"
    const bonus = speedBonus(place, pts, speed);
    const mult = Math.round((mods.double ? 2 : 1) * streakMult(before(uid)) * 100) / 100;
    scores[uid] = { lat: g.lat, lng: g.lng, km, pts, place, bonus, mult, total: Math.round((pts + bonus) * mult),
      streak: mods.streak && km <= streakKm ? before(uid) + 1 : 0 };
  }
  for (let t = 0; t < (teams?.n || 0); t++) {
    const mine = Object.keys(players).filter((uid) => teams.of[uid] === t);
    const best = mine.filter((uid) => scores[uid].km != null).sort((a, b) => scores[b].total - scores[a].total || scores[a].km - scores[b].km)[0];
    const hot = mods.streak && mine.some((uid) => scores[uid].km <= streakKm);
    teamScores.push({ total: best ? scores[best].total : 0, best: best || "", streak: hot ? streakOf(results, "", t) + 1 : 0 });
  }
  return { scores, teamScores };
}

export function distanceKm(a, b) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Sum every finished round. Equal scores share a rank.
export function standings(players, results) {
  const rounds = byRound(results);
  const rows = Object.entries(players || {}).map(([uid, p]) => ({
    uid,
    name: p.name,
    rounds: rounds.map((r) => r.scores?.[uid]?.total || 0),
  }));
  return ranked(rows);
}
export function teamStandings(names, results) {
  return ranked(names.map((name, team) => ({ team, name, rounds: byRound(results).map((r) => r.teamScores?.[team]?.total || 0) })));
}
function ranked(rows) {
  for (const r of rows) r.total = r.rounds.reduce((a, b) => a + b, 0);
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  rows.forEach((r, i) => (r.rank = i && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1));
  return rows;
}
