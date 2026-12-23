// Music and sound effects for the host's page, played by the browser itself. No audio files.
// The tunes are traditional carols that are out of copyright.
const saved = JSON.parse(localStorage.getItem("host-sound") || "{}");
export const sound = { music: 0.4, effects: 0.7, muted: false, ...saved };

// "note:beats", with chords underneath as "root:beats" (m for minor)
const TUNES = [
  { bpm: 176, tune: `E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4
      F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 E5:1 D5:1 D5:1 E5:1 D5:2 G5:2
      E5:1 E5:1 E5:2 E5:1 E5:1 E5:2 E5:1 G5:1 C5:1.5 D5:.5 E5:4
      F5:1 F5:1 F5:1.5 F5:.5 F5:1 E5:1 E5:1 E5:.5 E5:.5 G5:1 G5:1 F5:1 D5:1 C5:4`,
    chords: "C:4 C:4 C:4 C:4 F:4 C:4 G:4 G:4 C:4 C:4 C:4 C:4 F:4 C:4 G:4 C:4" }, // Jingle Bells
  { bpm: 96, tune: `G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3
      A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3
      D5:2 D5:1 F5:1.5 D5:.5 B4:1 C5:3 E5:3 C5:1.5 G4:.5 E4:1 G4:1.5 F4:.5 D4:1 C4:6`,
    chords: "C:3 C:3 C:3 C:3 G:3 G:3 C:3 C:3 F:3 F:3 C:3 C:3 F:3 F:3 C:3 C:3 G:3 G:3 C:3 C:3 C:3 G:3 C:3 C:3" }, // Silent Night
  { bpm: 152, tune: `G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2
      G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 D5:.5 E5:.5 F5:.5 D5:.5 E5:1.5 D5:.5 C5:1 B4:1 C5:2
      D5:1.5 E5:.5 F5:1 D5:1 E5:1.5 F5:.5 G5:1 D5:1 E5:.5 F#5:.5 G5:1 A5:.5 B5:.5 C6:1 B5:1 A5:1 G5:2
      G5:1.5 F5:.5 E5:1 D5:1 C5:1 D5:1 E5:1 C5:1 A5:.5 A5:.5 A5:.5 A5:.5 G5:1.5 F5:.5 E5:1 D5:1 C5:2`,
    chords: "C:4 C:4 G:2 C:2 G:2 C:2 C:4 C:4 G:2 C:2 G:2 C:2 G:4 C:4 C:2 Am:2 D:2 G:2 C:4 C:4 F:2 C:2 G:2 C:2" }, // Deck the Halls
  { bpm: 150, tune: `G4:1 C5:1 C5:.5 D5:.5 C5:.5 B4:.5 A4:1 A4:1 A4:1 D5:1 D5:.5 E5:.5 D5:.5 C5:.5 B4:1 G4:1 G4:1
      E5:1 E5:.5 F5:.5 E5:.5 D5:.5 C5:1 A4:1 G4:.5 G4:.5 A4:1 D5:1 B4:1 C5:2
      G4:1 C5:1 C5:1 C5:1 B4:2 B4:1 C5:1 B4:1 A4:1 G4:2 D5:1 E5:1 D5:1 C5:1 G5:1 G4:1 G4:.5 G4:.5 A4:1 D5:1 B4:1 C5:2`,
    chords: "-:1 C:3 F:3 D:3 G:3 E:3 Am:3 F:1 G:2 C:3 C:3 G:3 Am:3 G:3 C:3 C:3 F:1 G:2 C:2" }, // We Wish You a Merry Christmas
];
const STEP = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const midi = (n) => STEP[n[0]] + (n[1] === "#" ? 1 : 0) + 12 * (+n.at(-1) + 1);
const pairs = (s) => s.trim().split(/\s+/).map((x) => { const [n, b] = x.split(":"); return [n, +b]; });

// Every note of a tune in playing order: [beat, midi, length in beats, loudness]
function score({ tune, chords }) {
  const out = [];
  let at = 0;
  for (const [n, b] of pairs(tune)) { out.push([at, midi(n), b, 0.5]); at += b; }
  const end = at;
  at = 0;
  for (const [n, b] of pairs(chords)) {
    if (n !== "-") {
      const root = 48 + STEP[n[0]], third = n.endsWith("m") ? 3 : 4;
      out.push([at, root - (root > 53 ? 12 : 0), b, 0.42]);
      for (let k = 1; k < b; k++) out.push([at + k, root + [7, third, 12][(k - 1) % 3], 1, 0.16]);
    }
    at += b;
  }
  if (end !== at) console.warn("Tune and chords differ in length", end, at);
  return { notes: out.sort((a, b) => a[0] - b[0]), end };
}
export const songs = TUNES.map((t) => ({ bpm: t.bpm, ...score(t) }));

let ctx, musicOut, effectsOut, timer = null, wanted = false, level = 1, tempo = 1;
let song = 0, next = 0, clockAt = 0, beatAt = 0;

function levels() {
  if (!ctx) return;
  const t = ctx.currentTime;
  musicOut.gain.setTargetAtTime(sound.muted ? 0 : sound.music * level * 0.5, t, 0.15);
  effectsOut.gain.setTargetAtTime(sound.muted ? 0 : sound.effects * 0.8, t, 0.02);
}
export function setSound(change) {
  Object.assign(sound, change);
  localStorage.setItem("host-sound", JSON.stringify(sound));
  levels();
}

// Browsers only allow sound after a click or key press on the page.
function wake() {
  if (!ctx) {
    ctx = new AudioContext();
    const out = ctx.createDynamicsCompressor();
    out.connect(ctx.destination);
    musicOut = ctx.createGain();
    effectsOut = ctx.createGain();
    musicOut.gain.value = effectsOut.gain.value = 0;
    musicOut.connect(out);
    effectsOut.connect(out);
    levels();
  }
  if (ctx.state !== "running") ctx.resume().catch(() => {});
}
for (const e of ["pointerdown", "keydown"]) document.addEventListener(e, wake, { capture: true });

// A music-box note: a soft tone with a quieter one an octave up
function note(out, when, m, length, loud, type = "sine") {
  const g = ctx.createGain();
  const fade = Math.max(0.12, Math.min(2.2, length * 1.6));
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(loud, when + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0008, when + fade);
  g.connect(out);
  for (const [mult, amount] of [[1, 0.8], [2, 0.2]]) {
    const o = ctx.createOscillator(), a = ctx.createGain();
    o.type = type;
    o.frequency.value = hz(m) * mult;
    a.gain.value = amount;
    o.connect(a).connect(g);
    o.start(when);
    o.stop(when + fade + 0.05);
    if (mult === 1) o.onended = () => g.disconnect();
  }
}

// Hands the browser the next second of music, a little at a time.
function play() {
  if (!wanted || ctx?.state !== "running") return;
  if (clockAt < ctx.currentTime) clockAt = ctx.currentTime + 0.1; // starting, or back from a pause
  while (clockAt < ctx.currentTime + 1.1) {
    const { notes, end, bpm } = songs[song];
    const beat = 60 / (bpm * tempo);
    if (next < notes.length) {
      const [at, m, b, loud] = notes[next++];
      clockAt += (at - beatAt) * beat;
      beatAt = at;
      note(musicOut, clockAt, m, b * beat, loud);
    } else {
      clockAt += (end - beatAt) * beat + 1.5;
      song = (song + 1) % songs.length;
      next = beatAt = 0;
    }
  }
}
// quiet: under a round. hurry: faster while a team's countdown runs.
export function music(on, { quiet = false, hurry = false } = {}) {
  wanted = on;
  level = on ? (quiet ? 0.55 : 1) : 0;
  tempo = hurry ? 1.3 : 1;
  levels();
  if (on && !timer) timer = setInterval(play, 200);
  if (!on) { clearInterval(timer); timer = null; }
}

// [seconds, midi, length, loudness, wave]
const EFFECTS = {
  start: [[0, 67, 0.3, 0.5], [0.12, 72, 0.3, 0.5], [0.24, 76, 0.3, 0.5], [0.36, 79, 0.9, 0.6]],
  guess: [[0, 84, 0.25, 0.4], [0.07, 91, 0.35, 0.3]],
  team: [0, 0.32, 0.64].flatMap((t) => [[t, 79, 0.14, 0.45, "triangle"], [t + 0.14, 84, 0.16, 0.5, "triangle"]]),
  tick: [[0, 76, 0.05, 0.5, "triangle"]],
  reveal: [[0, 60, 0.9, 0.4], [0, 64, 0.9, 0.35], [0, 67, 0.9, 0.35], [0.18, 72, 1.2, 0.5], [0.18, 76, 1.2, 0.4]],
  winner: [[0, 67, 0.2, 0.5], [0.16, 67, 0.2, 0.5], [0.32, 67, 0.2, 0.5], [0.48, 72, 0.5, 0.6], [0.48, 64, 0.5, 0.4], [0.86, 69, 0.3, 0.5],
    [1.04, 71, 0.3, 0.5], [1.22, 72, 1.4, 0.6], [1.22, 76, 1.4, 0.5], [1.22, 79, 1.4, 0.5], [1.22, 48, 1.4, 0.5]],
};
export const played = []; // the latest effects, for checking
export function effect(name) {
  if (ctx?.state !== "running") return;
  played.push(name);
  if (played.length > 60) played.shift();
  for (const [t, m, length, loud, wave] of EFFECTS[name]) note(effectsOut, ctx.currentTime + 0.02 + t, m, length, loud, wave);
}
