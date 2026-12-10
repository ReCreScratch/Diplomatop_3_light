// Procedural paper textures and colour helpers for the map look (render layer only: no game logic, no map data).
// Every texture is a seamless tile drawn once on a canvas (cached) and used as a repeating canvas pattern by look.js.

const hash = (x, y, s = 0) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
// Value noise that repeats every p cells, and fractal sums of it.
const vn = (x, y, p, s) => {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  const m = a => ((a % p) + p) % p, h = (a, b) => hash(m(a), m(b), s);
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
};
const fbm = (x, y, p, o, s) => {
  let a = 0.5, t = 0, n = 0;
  for (let k = 0; k < o; k++) { t += a * vn(x * p, y * p, p, s + k); n += a; a *= 0.5; p *= 2; }
  return t / n;
};
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// Signed value -> RGBA: negative darkens with `dark`, positive lightens with `light`.
const tone = (v, amt, dark, light) => v < 0 ? [...dark, Math.min(255, -v * amt)] : [...light, Math.min(255, v * amt)];

// Tiles are expensive to compute (a few hundred ms), so each one is computed once, stored as PNG in IndexedDB and decoded from there next time.
// Bump TEX_VERSION whenever a texture function below changes, so old stored tiles are dropped.
const TEX_VERSION = 'v2';
const cache = {};
const idb = (() => {
  let db;
  const open = () => db || (db = new Promise((res, rej) => {
    const r = indexedDB.open('diplomatio-textures', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('tiles');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = (mode, f) => open().then(d => new Promise((res, rej) => { const q = f(d.transaction('tiles', mode).objectStore('tiles')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
  return { get: k => run('readonly', s => s.get(k)).catch(() => null), put: (k, v) => run('readwrite', s => s.put(v, k)).catch(() => {}) };
})();
const newCanvas = n => { const c = document.createElement('canvas'); c.width = c.height = n; return c; };
async function tile(key, n, fn, persist = true) {
  if (cache[key]) return cache[key];
  return cache[key] = (async () => {
    const full = `${TEX_VERSION}|${n}|${key}`, blob = persist ? await idb.get(full) : null;
    if (blob) {
      try { const c = newCanvas(n); c.getContext('2d').drawImage(await createImageBitmap(blob), 0, 0); return c; } catch { /* fall through: recompute */ }
    }
    const c = newCanvas(n), g = c.getContext('2d'), im = g.createImageData(n, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const q = fn(x / n, y / n, n), k = (y * n + x) * 4;
      im.data[k] = q[0]; im.data[k + 1] = q[1]; im.data[k + 2] = q[2]; im.data[k + 3] = q[3];
    }
    g.putImageData(im, 0, 0);
    if (persist) c.toBlob(b => b && idb.put(full, b), 'image/png');
    return c;
  })();
}

// Water: soft clouds and grain, brown/cream overlay (works on any base colour). Tile size in map units: 420.
export const seaPaper = () => tile('sea', 512, (x, y, n) => {
  const b = fbm(x, y, 4, 5, 1) - 0.5, g = hash(x * n | 0, y * n | 0, 5) - 0.5, st = Math.max(0, 0.36 - fbm(x, y, 6, 3, 40)) * 0.35;
  return tone(b * 0.6 + g * 0.16 - st, 250, [58, 32, 10], [255, 248, 220]);
});
// Land: warm grain, only darkens a little, no marbling. Tile size in map units: 520.
export const landPaper = () => tile('land', 1024, (x, y, n) => {
  const g = hash(x * n | 0, y * n | 0, 5) - 0.5, g2 = hash((x * n / 2) | 0, (y * n / 2) | 0, 8) - 0.5, b = fbm(x, y, 4, 4, 3) - 0.5, f = vn(x * 16, y * 128, 128, 9) - 0.5;
  const v = b * 0.55 + g * 0.5 + g2 * 0.3 + f * 0.12;
  return tone(v < 0 ? v * 1.8 : Math.min(0.08, v), 255, [66, 36, 10], [255, 246, 212]);   // darker than before, still only slightly lightening
});
// Water spots: large soft patches of one colour. `amount` 0..1 = how much of the sea they cover. Tile size: 900. `index` makes each colour's patches differ.
export function seaSpots(color, index, amount) {
  const [r, g, b] = rgb(color), cut = 0.56 - 0.16 * amount, alpha = 0.45 + 0.3 * amount, s = 300 + index * 17;
  return tile(`spot|${color}|${index}|${amount}`, 512, (x, y) => {
    const w = 0.06 * fbm(x, y, 3, 3, s + 1), a = fbm(x + w, y + w, 3, 4, s + 11), d = fbm(x, y, 7, 3, s + 21);
    const m = smooth(cut, cut + 0.16, a + 0.07 * (d - 0.5)), edge = Math.max(0, 1 - Math.abs(a - cut - 0.09) * 26) * 0.18;
    return [r, g, b, Math.min(255, (m * alpha + edge * m) * 255)];
  }, false);   // not stored: colour and amount change freely in the editor
}

// ---------- colour helpers ----------
export const rgb = h => {
  const s = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h || '') ? h.slice(1) : '888888', f = s.length === 3 ? s.replace(/./g, '$&$&') : s;
  return [0, 2, 4].map(i => parseInt(f.substr(i, 2), 16));
};
export const hex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, k, b) => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => v + (q[i] - v) * k)); };
export const multiply = (a, b) => { const p = rgb(a), q = rgb(b); return hex(p.map((v, i) => v * q[i] / 255)); };
export const luminance = h => { const [r, g, b] = rgb(h); return (0.299 * r + 0.587 * g + 0.114 * b) / 255; };
