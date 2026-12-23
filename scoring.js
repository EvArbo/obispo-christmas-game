// GeoGuessr's world-map curve, as worked out by its community:
// 5000 points at the spot, falling off exponentially with distance.
const WORLD_MAP_KM = 14916.862;

export const score = (km) => Math.round(5000 * Math.exp((-10 * km) / WORLD_MAP_KM));

// Small extra for pressing "Guess" early: up to 50 for the first player, then 45, 40 and so on down to 5 for the tenth.
// It shrinks along with the round score, so a wild guess earns next to nothing for being quick. That also means
// being first is worth the same everywhere: about 15 km (9 mi). Anyone closer by more than that still wins the round.
export const speedBonus = (place, pts) => (place ? Math.round((Math.max(0, 55 - 5 * place) * pts) / 5000) : 0);

export function distanceKm(a, b) {
  const r = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * r) / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Sum every finished round. Equal scores share a rank.
export function standings(players, results) {
  const rounds = Object.values(results || {}).sort((a, b) => a.round - b.round);
  const rows = Object.entries(players || {}).map(([uid, p]) => ({
    uid,
    name: p.name,
    rounds: rounds.map((r) => (r.scores?.[uid]?.pts || 0) + (r.scores?.[uid]?.bonus || 0)),
  }));
  for (const r of rows) r.total = r.rounds.reduce((a, b) => a + b, 0);
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  rows.forEach((r, i) => (r.rank = i && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1));
  return rows;
}
