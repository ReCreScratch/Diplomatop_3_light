// The look of the board (sea, land, coast, borders), baked once into two bitmaps so panning and zooming only scale pictures.
// "under" = sea + shadow + terrain, "over" = parchment grain + burnt coast + hex grid + borders (transparent, drawn above the owner colours).
// Pure drawing code: colours from theme.json, shapes from the grid. No game logic. Textures come from texture.js.
import { neighbours } from './hex.js';
import { seaPaper, landPaper, seaSpots, mix, luminance } from './texture.js';

const hashN = (x, y, s = 0) => {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653) | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
};
const fmt = ([x, y]) => x.toFixed(1) + ' ' + y.toFixed(1);

// Shapes of a map: ragged hexes per cell, coast and province lines, sea depth (distance from the coast in fields).
export function lookGeometry(grid, P, S, centre) {
  const corner = (x, y, i) => [x + S * Math.cos(i * Math.PI / 3), y + S * Math.sin(i * Math.PI / 3)];
  // Jagged line from corner k to k+1 of a hex. The same edge gives the same line from both neighbours, so shapes fit together.
  const rough = (x, y, k, amp = 3.4) => {
    let A = corner(x, y, k), B = corner(x, y, k + 1);
    const rev = A[0] > B[0] || (A[0] === B[0] && A[1] > B[1]);
    if (rev) [A, B] = [B, A];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]), nx = -(B[1] - A[1]) / L, ny = (B[0] - A[0]) / L, pts = [A];
    for (let i = 1; i < 7; i++) {
      const t = i / 7, j = (hashN(Math.round(A[0] * 7 + B[0] * 3), Math.round(A[1] * 7 + B[1] * 3), i) - 0.5) * amp;
      pts.push([A[0] + (B[0] - A[0]) * t + nx * j, A[1] + (B[1] - A[1]) * t + ny * j]);
    }
    pts.push(B);
    if (rev) pts.reverse();
    return pts.map(fmt).join('L');
  };
  const roughHex = (x, y) => { let d = ''; for (let k = 0; k < 6; k++) d += (k ? 'L' : 'M') + rough(x, y, k); return d + 'Z'; };
  const edgeIndex = (x, y, q) => ((Math.round((Math.atan2(q.y - y, q.x - x) * 180 / Math.PI - 30) / 60) % 6) + 6) % 6;
  const at = (c, r) => (grid[r] || [])[c];
  const g = { cells: [], land: '', terr: {}, coast: '', prov: '', natStatic: '', pairs: [], hexAll: '', hexLand: '', hexSea: '', sea: new Map() };
  grid.forEach((row, r) => row.forEach((tok, c) => {
    if (tok === '..') return;
    const { x, y } = centre([c, r]), hex = `M${[0, 1, 2, 3, 4, 5].map(i => fmt(corner(x, y, i))).join('L')}Z`;
    g.hexAll += hex;
    const cell = { c, r, tok, x, y };
    g.cells.push(cell);
    if (tok === '~~') { g.hexSea += hex; g.sea.set(c + ',' + r, cell); return; }
    cell.d = roughHex(x, y);
    if (P[tok]) { g.land += cell.d; g.hexLand += hex; } else g.terr[tok] = (g.terr[tok] || '') + cell.d;
    for (const n of neighbours(c, r)) {
      const o = at(n[0], n[1]);
      if (!o || o === '..' || o === '~~') g.coast += 'M' + rough(x, y, edgeIndex(x, y, centre(n)));
      else if (P[tok] && o !== tok && (!P[o] || o > tok)) {
        const e = 'M' + rough(x, y, edgeIndex(x, y, centre(n)));
        g.prov += e;
        if (!P[o]) g.natStatic += e;                    // land/terrain border: always a country border
        else g.pairs.push({ a: tok, b: o, d: e });      // province pair: a country border only while the owners differ
      }
    }
  }));
  const queue = [];
  for (const z of g.sea.values()) if (neighbours(z.c, z.r).some(n => { const o = at(n[0], n[1]); return o && o !== '~~' && o !== '..'; })) { z.dep = 0; queue.push(z); }
  for (let i = 0; i < queue.length; i++) for (const n of neighbours(queue[i].c, queue[i].r)) {
    const z = g.sea.get(n.join());
    if (z && z.dep == null) { z.dep = queue[i].dep + 1; queue.push(z); }
  }
  return g;
}

// Country borders from the current owners: land/terrain borders plus every province pair with different owners.
export const natPath = (geo, owners) => geo.natStatic + geo.pairs.filter(p => (owners[p.a] || null) !== (owners[p.b] || null)).map(p => p.d).join('');

const seaColours = base => ({
  ink: luminance(base) > 0.3 ? mix(base, 0.78, '#06141c') : mix(base, 0.78, '#ffffff'),
  halo: mix(base, 0.64, '#e8f4e8'), accent: mix(mix(base, 0.78, '#06141c'), 0.5, '#8a8a8a'), edge: mix(base, 0.82, '#02101a'),
});
// Two resolutions: a quick, small bitmap first (the map shows within a fraction of a second), then a sharper one swapped in when idle.
const PASSES = [{ scale: 1, maxPx: 2200, maxPxOver: 2200 }, { scale: 2, maxPx: 3400, maxPxOver: 4400 }];   // the grain layer (over) is the finest, so it gets more pixels

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const tick = () => new Promise(r => setTimeout(r, 0));   // lets the page breathe between the heavy drawing steps
// PNG: encoding is about 15x faster than WebP for noisy paper textures (WebP took half a second per layer).
const toBlobUrl = c => new Promise(res => c.toBlob(b => res(URL.createObjectURL(b)), 'image/png'));

// Draws both layers at one resolution (pass 0 = quick, 1 = sharp); resolves {under, over} as object URLs.
// owners = {province: owner} decides where the country borders (grain) are; only: 'over' redraws just the grain layer (after ownership changes).
export async function bakeLook(geo, theme, full, pass = 0, owners = {}, only = null) {
  const ps = PASSES[pass], big = Math.max(full.w, full.h), k = Math.min(ps.scale, ps.maxPx / big), W = Math.ceil(full.w * k), H = Math.ceil(full.h * k);
  const kO = Math.min(ps.scale * 1.25, ps.maxPxOver / big), WO = Math.ceil(full.w * kO), HO = Math.ceil(full.h * kO);
  const baseSea = ((theme.terrain || {})['~~'] || {}).fill || '#7ea09b', sc = seaColours(baseSea);
  const pat = (ctx, tile, units) => { const p = ctx.createPattern(tile, 'repeat'); p.setTransform(new DOMMatrix().scale(units / tile.width)); return p; };
  const P2 = d => new Path2D(d);
  const stroke = (ctx, path, colour, w, alpha) => {
    ctx.save(); ctx.globalAlpha = alpha; ctx.strokeStyle = colour; ctx.lineWidth = w; ctx.lineJoin = ctx.lineCap = 'round'; ctx.stroke(path); ctx.restore();
  };
  // Soft effects (halo, shadow, burnt edge) are smooth, so they are drawn on a small canvas and scaled up: much cheaper than wide strokes at full size.
  const soft = (scale, draw) => {
    const c = canvas(Math.ceil(full.w * scale), Math.ceil(full.h * scale)), x = c.getContext('2d');
    x.scale(scale, scale); draw(x); return c;
  };
  const paste = (ctx, c) => { ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(c, 0, 0, full.w, full.h); ctx.restore(); };
  const coast = P2(geo.coast), terrD = Object.values(geo.terr).join(''), allLand = P2(geo.land + terrD);

  const spotCols = (theme.sea_spots || []).filter(Boolean);
  const [seaTile, landTile, ...spotTiles] = await Promise.all([seaPaper(), landPaper(), ...spotCols.map((col, i) => seaSpots(col, i, theme.sea_spot_amount ?? 0.6))]);

  // ---- under: sea + shadow + terrain
  let u = null;
  if (only !== 'over') {
  u = canvas(W, H); const cu = u.getContext('2d');
  cu.scale(k, k);
  cu.save();
  cu.clip(P2(geo.hexAll));
  cu.fillStyle = baseSea; cu.fillRect(0, 0, full.w, full.h);
  paste(cu, soft(0.25, x => { for (const [w, o] of [[75, 0.055], [62, 0.07], [51, 0.08], [41, 0.1], [32, 0.115], [24, 0.14], [17, 0.17], [11, 0.2]]) stroke(x, coast, sc.halo, w, o); }));
  await tick();
  spotCols.forEach((col, i) => {
    cu.fillStyle = pat(cu, spotTiles[i], 900); cu.fillRect(0, 0, full.w, full.h);
  });
  cu.fillStyle = pat(cu, seaTile, 420); cu.fillRect(0, 0, full.w, full.h);
  stroke(cu, coast, sc.edge, 7, 0.3);
  await tick();
  const cells = [...geo.sea.values()], deep = cells.filter(z => z.dep >= 3), pool = deep.length ? deep : cells.filter(z => z.dep >= 1);
  const home = { x: full.w * 0.1, y: full.h * 0.18 };
  const rose = pool.reduce((b, z) => (!b || Math.hypot(z.x - home.x, z.y - home.y) < Math.hypot(b.x - home.x, b.y - home.y) ? z : b), null);
  if (rose) {
    let a = '', b = '';
    for (let i = 0; i < 32; i++) {
      const t = i * Math.PI / 16, l = `M${rose.x} ${rose.y}L${rose.x + 2600 * Math.cos(t)} ${rose.y + 2600 * Math.sin(t)}`;
      if (i % 2) a += l; else b += l;
    }
    stroke(cu, P2(a), sc.ink, 0.6, 0.26); stroke(cu, P2(b), sc.ink, 0.6, 0.26);
  }
  let waves = '';
  for (const z of cells) if (z.dep >= 2 && hashN(z.c, z.r, 7) < 0.26) {
    const x = z.x - 8 + hashN(z.c, z.r, 1) * 6, y = z.y - 5 + hashN(z.c, z.r, 2) * 8;
    waves += `M${x} ${y}q3 -4 6 0t6 0t6 0M${x + 5} ${y + 4.5}q2.5 -3 5 0t5 0`;
  }
  stroke(cu, P2(waves), sc.ink, 0.9, 0.5);
  stroke(cu, P2(geo.hexSea), sc.ink, 0.5, 0.2);
  if (rose) {
    cu.save(); cu.translate(rose.x, rose.y); cu.globalAlpha = 0.38;   // faint, so it reads as printed into the paper, not stamped on
    for (const [r, w] of [[25, 0.8], [22, 0.5]]) { cu.beginPath(); cu.arc(0, 0, r, 0, Math.PI * 2); cu.lineWidth = w; cu.strokeStyle = sc.ink; cu.stroke(); }
    for (let i = 0; i < 16; i++) {
      const len = i % 4 === 0 ? 40 : i % 2 === 0 ? 27 : 18, w = i % 4 === 0 ? 6 : 4.5;
      cu.save(); cu.rotate(i * Math.PI / 8);
      cu.beginPath(); cu.moveTo(0, -len); cu.lineTo(w, -w * 1.2); cu.lineTo(0, 0); cu.closePath(); cu.fillStyle = i % 4 ? sc.ink : sc.accent; cu.fill();
      cu.beginPath(); cu.moveTo(0, -len); cu.lineTo(-w, -w * 1.2); cu.lineTo(0, 0); cu.closePath(); cu.fillStyle = mix(baseSea, 0.6, '#e2e1db'); cu.fill(); cu.lineWidth = 0.5; cu.strokeStyle = sc.ink; cu.stroke();
      cu.restore();
    }
    cu.restore();
  }
  cu.restore();
  // shadow of the land on the sea
  paste(cu, soft(0.5, x => {
    x.translate(2, 3);
    for (const [w, o] of [[6, 0.12], [3.5, 0.18], [1.5, 0.3]]) { x.globalAlpha = o; x.fillStyle = '#04101a'; x.fill(allLand); stroke(x, allLand, '#04101a', w, o); }
  }));
  await tick();
  for (const tok in geo.terr) {
    const f = ((theme.terrain || {})[tok] || {}).fill || '#8a7653', p = P2(geo.terr[tok]);
    cu.fillStyle = f; cu.fill(p); stroke(cu, p, f, 0.8, 1);
  }
  }

  // ---- over: parchment grain, burnt coast, hex grid, province borders, coast line
  const o = canvas(WO, HO), co = o.getContext('2d');
  co.scale(kO, kO);
  // parchment grain: strong at country borders and coasts, fading to nothing towards the middle of a country
  const prov = P2(geo.prov), nat = P2(natPath(geo, owners)), g = canvas(WO, HO), cg = g.getContext('2d');
  cg.scale(kO, kO);
  const edgeMask = soft(0.25, x => { for (const [w, a] of [[22, 0.2], [15, 0.3], [9, 0.4], [4, 0.5]]) { stroke(x, nat, '#000', w, a); stroke(x, coast, '#000', w, a); } });
  const grain = pat(cg, landTile, 520), STRIPS = 4;
  for (let i = 0; i < STRIPS; i++) {   // in strips with a pause between them, so the page never stalls for long
    const y0 = full.h * i / STRIPS, h = full.h / STRIPS;
    cg.save(); cg.beginPath(); cg.rect(0, y0, full.w, h + 0.5); cg.clip();
    cg.fillStyle = grain; cg.fill(allLand);
    cg.globalCompositeOperation = 'destination-in'; paste(cg, edgeMask);
    cg.restore();
    await tick();
    co.drawImage(g, 0, y0 * kO, WO, h * kO + 1, 0, y0, full.w, h + 1 / kO);
    await tick();
  }
  await tick();
  paste(co, soft(0.5, x => {   // burnt edge, only inside the land
    x.clip(allLand);
    for (const [w, a] of [[30, 0.1], [18, 0.15], [9, 0.24], [4, 0.35]]) stroke(x, coast, '#4a2408', w, a);
  }));
  await tick();
  stroke(co, P2(geo.hexLand), '#3b2008', 0.5, 0.27);
  stroke(co, prov, theme.province_border || '#2b1a10', 2, 0.9);
  stroke(co, coast, '#2b1608', 1.3, 0.9);

  const [under, over] = await Promise.all([u ? toBlobUrl(u) : null, toBlobUrl(o)]);
  return { under, over };
}
