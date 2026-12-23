// The host's photos and their locations. Kept in this browser (IndexedDB), never uploaded as a set.
const open = new Promise((ok, no) => {
  const r = indexedDB.open("photo-guesser", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("photos", { keyPath: "id" });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function tx(mode, fn) {
  const t = (await open).transaction("photos", mode);
  const req = fn(t.objectStore("photos"));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(req.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
export const allPhotos = async () => (await tx("readonly", (s) => s.getAll())).sort((a, b) => a.added - b.added);
export const savePhoto = (p) => tx("readwrite", (s) => s.put(p));
export const removePhoto = (id) => tx("readwrite", (s) => s.delete(id));

// Every photo of one location, the main one first
export const shots = (p) => [p.data, ...(p.more || [])];
export const newPhoto = (data, extra) => ({
  id: crypto.randomUUID(), added: Date.now() + performance.now() / 1e6, data, more: [],
  lat: null, lng: null, caption: "", played: false, ...extra,
});

const loadImage = (blob) => new Promise((ok, no) => {
  const img = new Image();
  img.onload = () => ok(img);
  img.onerror = () => no(new Error("unreadable"));
  img.src = URL.createObjectURL(blob);
});

async function decode(file) {
  try {
    return await loadImage(file);
  } catch {
    // Chrome and Firefox can't open iPhone HEIC files on their own.
    const { heicTo } = await import("https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/heic-to.min.js");
    return loadImage(await heicTo({ blob: file, type: "image/jpeg", quality: 0.9 }));
  }
}

// Shrinks the photo and drops its metadata, so the location can't be read out of the image itself.
export async function readPhoto(file) {
  let gps = null;
  try {
    const exifr = await import("https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/full.esm.mjs");
    gps = await exifr.gps(file);
  } catch { /* no readable location */ }
  const img = await decode(file);
  const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  const ok = gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude) && (gps.latitude || gps.longitude);
  return newPhoto(c.toDataURL("image/jpeg", 0.82), ok && { lat: gps.latitude, lng: gps.longitude });
}

// "48.85, 2.29", "48.85° N, 2.29° W" or a full Google Maps link
export function parseCoords(text) {
  const m =
    text.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) ||
    text.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  let lat, lng;
  if (m) [lat, lng] = [+m[1], +m[2]];
  else {
    const n = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?$/i);
    if (!n) return null;
    lat = +n[1] * (/s/i.test(n[2]) ? -1 : 1);
    lng = +n[3] * (/w/i.test(n[4]) ? -1 : 1);
  }
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export async function searchPlace(q) {
  const r = await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=en&q=" + encodeURIComponent(q));
  if (!r.ok) throw new Error("search failed");
  return (await r.json()).map((x) => ({ name: x.display_name, lat: +x.lat, lng: +x.lon }));
}
