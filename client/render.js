// The ONLY module that knows about SVG and colours (IMPLEMENTATION 4.2).
// Colours come from state.theme (theme.json) and CSS variables/classes in style.css.
import { neighbours, parseGrid } from './hex.js';
import { mix, multiply } from './texture.js';
import { lookGeometry, bakeLook, natPath } from './look.js';

const S = 20, SQ3 = Math.sqrt(3), NS = 'http://www.w3.org/2000/svg';
let svg, L = {}, H = {}, theme = {}, mapKey = null, polys = {}, vb, full, down = null, hoverKey = null, rows = [], viewHooks = [], curMap = null;

const mk = (tag, attrs, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
};
const txt = (parent, x, y, s, cls) => {
  const t = mk('text', { x, y, 'text-anchor': 'middle', 'dominant-baseline': 'central', class: cls || '' }, parent);
  t.textContent = s;
  return t;
};
export const centre = f => ({ x: f[0] * 1.5 * S + S, y: (f[1] + (f[0] % 2 ? 0 : 0.5)) * SQ3 * S + S });
const corner = (x, y, i) => [x + S * Math.cos(i * Math.PI / 3), y + S * Math.sin(i * Math.PI / 3)];
const hexPts = (x, y) => [0, 1, 2, 3, 4, 5].map(i => corner(x, y, i).map(v => v.toFixed(1)).join(',')).join(' ');
const colorIn = (th, pid) => (th.nation_colors || {})[pid] || th.neutral_color || '#888';
export const colorOf = pid => colorIn(theme, pid);

export function init(svgEl, handlers) {
  svg = svgEl; H = handlers; svg.innerHTML = '';
  const defs = mk('defs', {}, svg);
  for (const err of [false, true]) {
    const m = mk('marker', { id: 'ah' + (err ? 'e' : ''), viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto' }, defs);
    mk('path', { d: 'M0 0L10 5L0 10z', class: 'arrowhead' + (err ? ' err' : '') }, m);
  }
  const mc = mk('marker', { id: 'ahc', viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto' }, defs);
  mk('path', { d: 'M0 0L10 5L0 10z', class: 'arrowhead chat' }, mc);
  for (const n of ['base', 'reach', 'hi', 'marks', 'armies', 'routes', 'orders', 'draft']) L[n] = mk('g', { id: 'l-' + n }, svg);
  svg.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, moved: false }; });
  svg.addEventListener('pointermove', e => {
    if (down && e.buttons) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) down.moved = true;
      if (down.moved) {
        const k = svg.getScreenCTM().a;
        vb.x -= (e.clientX - down.x) / k; vb.y -= (e.clientY - down.y) / k;
        down.x = e.clientX; down.y = e.clientY; applyVb();
      }
      return;
    }
    const f = fieldAt(e.clientX, e.clientY);
    hoverKey = f ? f.join() : null;
    if (H.onHover) H.onHover(f, e);
  });
  svg.addEventListener('pointerleave', () => { hoverKey = null; if (H.onHover) H.onHover(null); });
  svg.addEventListener('click', e => {
    if (down && down.moved) { down = null; return; }
    const lk = e.target.closest && e.target.closest('[data-lk]');
    if (lk) { if (H.onLink) H.onLink(lk.dataset.lk, lk.dataset.lkfleet, lk.dataset.lkarmy); return; }
    const m = e.target.closest && e.target.closest('[data-idx]');
    if (m) { if (H.onMarker) H.onMarker(+m.dataset.idx); return; }
    if (e.target.closest && e.target.closest('.mk')) return;   // the order badge itself does nothing, only its x
    const f = fieldAt(e.clientX, e.clientY);
    if (f && H.onField) H.onField(f, e);
  });
  svg.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (down && down.moved) return;
    if (H.onContext) H.onContext(fieldAt(e.clientX, e.clientY), e);
  });
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    const d = e.deltaY || e.deltaX;   // while a unit is selected the wheel sets the number of divisions; Ctrl + wheel always zooms
    if (!e.ctrlKey && d && H.onStep && H.onStep(d < 0 ? 1 : -1, e.shiftKey)) return;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const nw = Math.min(full.w, Math.max(full.w / 10, vb.w * (e.deltaY < 0 ? 0.85 : 1 / 0.85)));
    const f = nw / vb.w;
    vb.x = p.x - (p.x - vb.x) * f; vb.y = p.y - (p.y - vb.y) * f; vb.h *= f; vb.w = nw; applyVb();
  }, { passive: false });
}
// Field under a screen position: nearest hex centre (independent of what element is on top).
function fieldAt(cx, cy) {
  const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy;
  const p = pt.matrixTransform(svg.getScreenCTM().inverse());
  const c0 = Math.round((p.x - S) / (1.5 * S)), r0 = Math.floor(p.y / (SQ3 * S));
  let best = null, bd = (S * 1.01) ** 2;
  for (let c = c0 - 1; c <= c0 + 1; c++) for (let r = r0 - 1; r <= r0 + 1; r++) {
    if (!rows[r] || !rows[r][c] || rows[r][c] === '..') continue;
    const q = centre([c, r]), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < bd) { bd = d; best = [c, r]; }
  }
  return best;
}
// Position of a field's centre in pixels relative to the map element, and the hex radius in pixels.
export function fieldToScreen(f) {
  const { x, y } = centre(f), m = svg.getScreenCTM(), b = svg.getBoundingClientRect();
  return { x: m.a * x + m.e - b.left, y: m.d * y + m.f - b.top, r: m.a * S };
}
export const onViewChange = fn => { viewHooks.push(fn); };
const applyVb = () => { svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); viewHooks.forEach(fn => fn()); };
const clear = g => { while (g.firstChild) g.removeChild(g.firstChild); };

// Symbols (colours from theme.json): castle icon. The sea/land textures are patterns added per map in buildBase().
function buildDefs() {
  const defs = svg.querySelector('defs');
  defs.querySelectorAll('.themed').forEach(e => e.remove());
  const ink = theme.ink || theme.hex_outline || '#222';
  const sym = mk('symbol', { id: 'castle', class: 'themed', viewBox: '0 0 24 24' }, defs);
  mk('path', { d: 'M3 21V9h3V6h2v3h2V6h4v3h2V6h2v3h3v12z M10 21v-5a2 2 0 0 1 4 0v5z', fill: '#efe0b4', stroke: ink, 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'fill-rule': 'evenodd' }, sym);
  mk('path', { d: 'M12 6V1.5l4 1.5-4 1.5', fill: '#8c2a1e', stroke: ink, 'stroke-width': 1, 'stroke-linejoin': 'round' }, sym);
}

// Border path, province-area bounds and grid extent of a map (shared by the live map and the static renderer).
function layoutOf(grid, P) {
  let d = '', maxc = 0, maxr = 0;
  const pb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  grid.forEach((row, r) => row.forEach((tok, c) => {
    if (tok === '..') return;
    maxc = Math.max(maxc, c); maxr = Math.max(maxr, r);
    if (!P[tok]) return;
    const { x, y } = centre([c, r]);
    pb.x0 = Math.min(pb.x0, x); pb.y0 = Math.min(pb.y0, y); pb.x1 = Math.max(pb.x1, x); pb.y1 = Math.max(pb.y1, y);
    for (const n of neighbours(c, r)) {
      const o = (grid[n[1]] || [])[n[0]];
      if (!P[o] || o <= tok) continue;
      const q = centre(n), a = Math.atan2(q.y - y, q.x - x) * 180 / Math.PI;
      const k = ((Math.round((a - 30) / 60) % 6) + 6) % 6;
      const p1 = corner(x, y, k), p2 = corner(x, y, k + 1);
      d += `M${p1[0].toFixed(1)} ${p1[1].toFixed(1)}L${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
  }));
  const full = { x: 0, y: 0, w: (maxc * 1.5 + 2) * S, h: (maxr + 1.5) * SQ3 * S + S };
  const m = 2 * S;   // province area + a margin
  const view = pb.x0 < Infinity ? { x: pb.x0 - m, y: pb.y0 - m, w: pb.x1 - pb.x0 + 2 * m, h: pb.y1 - pb.y0 + 2 * m } : { ...full };
  return { d, full, view };
}

// ---- Look: paper-textured sea and parchment land. look.js bakes the static parts into two bitmaps (under/over the owner colours). ----
const PAPER = '#e6d09a';
const landTint = col => mix(PAPER, 0.72, mix(col, 0.35, multiply(col, PAPER)));
const landFillIn = (th, owner) => landTint(colorIn(th, owner));   // no owner: the neutral colour
const landFill = owner => landFillIn(theme, owner);
let bakeId = 0, bakeUrls = [], curOwners = {}, grainKey = '', grainTimer = 0, bakeCtx = null;
// Country borders move when provinces change hands. The grain layer is redrawn in the background (debounced, only when the borders really
// changed) and swapped in when ready, so the old picture stays until then and nothing flickers.
function refreshGrain() {
  if (!bakeCtx) return;
  clearTimeout(grainTimer);
  grainTimer = setTimeout(async () => {
    const c = bakeCtx; if (!c) return;
    const key = natPath(c.geo, curOwners);
    if (key === grainKey) return;
    grainKey = key;
    const urls = await bakeLook(c.geo, theme, c.full, 1, curOwners, 'over');
    if (bakeCtx !== c || natPath(c.geo, curOwners) !== key) { URL.revokeObjectURL(urls.over); if (bakeCtx === c) refreshGrain(); return; }
    URL.revokeObjectURL(c.over.getAttribute('href')); c.over.setAttribute('href', urls.over); bakeUrls[1] = urls.over;
  }, 600);
}

function buildBase(state) {
  buildDefs();
  clear(L.base); polys = {};
  const grid = rows = parseGrid(state.map.grid), P = state.map.provinces, lay = layoutOf(grid, P);
  const geo = lookGeometry(grid, P, S, centre);
  const layer = () => mk('image', { x: 0, y: 0, width: lay.full.w, height: lay.full.h, preserveAspectRatio: 'none', 'pointer-events': 'none' }, L.base);
  const under = layer();   // sea, shadow, terrain
  for (const cell of geo.cells) if (P[cell.tok]) (polys[cell.tok] = polys[cell.tok] || []).push(mk('path', { d: cell.d, class: 'land', 'stroke-width': 0.6 }, L.base));
  const over = layer();    // parchment grain, burnt coast, grid, borders
  const id = ++bakeId;
  bakeCtx = { geo, full: lay.full, over };
  grainKey = natPath(geo, curOwners);   // the first bake already uses these owners
  const bake = pass => {
    const owners = { ...curOwners };
    return bakeLook(geo, theme, lay.full, pass, owners).then(urls => {
      if (id !== bakeId) { Object.values(urls).forEach(u => URL.revokeObjectURL(u)); return; }
      bakeUrls.forEach(u => URL.revokeObjectURL(u)); bakeUrls = [urls.under, urls.over];
      under.setAttribute('href', urls.under); over.setAttribute('href', urls.over);
      grainKey = natPath(geo, owners); refreshGrain();   // owners may have changed while baking
      if (pass === 0) (window.requestIdleCallback || setTimeout)(() => { if (id === bakeId) bake(1); });   // sharper bitmap when idle
    });
  };
  bake(0);

  for (const p of Object.values(P)) for (const f of p.ports || []) {   // ports: a small anchor at the field's sea-side edge
    const { x, y } = centre(f), t = txt(L.base, x + S * 0.5, y + S * 0.45, theme.port_icon || '⚓', 'port');
    const ti = mk('title', {}, t); ti.textContent = 'Hafen von ' + p.name;
  }
  for (const p of Object.values(P)) {
    const { x, y } = centre(p.capital);
    let t;
    if (theme.capital_icon === 'castle') t = mk('use', { href: '#castle', x: x - 8, y: y - S * 0.3 - 10, width: 16, height: 16, class: 'cap' }, L.base);
    else t = txt(L.base, x, y - S * 0.3, theme.capital_icon || '*', 'cap');
    const ti = mk('title', {}, t); ti.textContent = p.capital_name;
  }
  for (const l of state.map.labels || []) {   // titles of test scenarios (API.md section 10)
    const { x, y } = centre(l.field), t = txt(L.base, x - S, y - S * 0.7, l.text, 'map-label');
    lay.view.w = Math.max(lay.view.w, x + l.text.length * 6.5 - lay.view.x);   // the start view shows the whole title
    if (l.hint) { const ti = mk('title', {}, t); ti.textContent = l.hint; }
  }
  full = lay.full;
  vb = { ...lay.view };   // start zoomed to the province area (+ a margin), the wheel still zooms out to the full map
  applyVb();
}

// Editor preview: force a rebuild on the next drawMap (the map name does not change while editing), keep or restore the camera.
export const resetLook = () => { mapKey = null; };
export const getView = () => (vb ? { ...vb } : null);
export const setView = v => { if (v) { vb = { ...v }; applyVb(); } };
// Redraw the unit shields from a list (own pending recruits included, see game.js refresh).
export const drawUnits = list => drawArmies(list);
export function drawMap(state) {
  meId = state.me || null;
  theme = state.theme || {};
  svg.style.background = theme.background || '#000';
  curOwners = { ...state.owners };
  if (mapKey !== state.map.name) { mapKey = state.map.name; buildBase(state); }
  curMap = state.map; curRules = state.rules || curRules;
  paintOwners(state.owners);
  drawArmies(Object.values(state.armies));
}
function paintOwners(owners) {
  curOwners = { ...owners }; refreshGrain();
  for (const tok in polys) {
    const o = owners[tok];
    for (const p of polys[tok]) { p.setAttribute('fill', landFill(o)); p.setAttribute('stroke', landFill(o)); }
  }
}
let meId = null;   // own nation: only own fleet + army pairs get a link icon
function drawArmies(list) {
  clear(L.armies);
  const caps = new Set(Object.values(curMap.provinces).map(p => p.capital.join()));
  list.forEach(a => armyToken(a, caps, list));
  // an own fleet and army on the same sea field that are not linked: a faint link icon, click = link
  for (const f of list) {
    if (f.owner !== meId || !isFleet(f) || f.linked || !(rows[f.field[1]] && rows[f.field[1]][f.field[0]] === '~~')) continue;
    const a = list.find(b => b.owner === f.owner && !isFleet(b) && !b.linked && b.field.join() === f.field.join());
    if (!a) continue;
    const p = tokenPoint(f, list), c = centre(f.field);   // the fleet and the army sit side by side: the icon goes between them
    linkIcon(c.x, p.y - 22, 'link', f.id, a.id, g0());
  }
}
const g0 = () => L.armies;
// Small link icon: kind 'unlink' (shown on a joint icon, turns into scissors on hover, click = separate) or 'link' (faint, click = join).
function linkIcon(x, y, kind, fleetId, armyId, parent) {
  const g = mk('g', { class: 'lk ' + kind, 'data-lk': kind, 'data-lkfleet': fleetId, 'data-lkarmy': armyId }, parent);
  mk('circle', { cx: x, cy: y, r: 6, class: 'lk-hit' }, g);
  txt(g, x, y, '⛓', 'linkflag lk-a');
  if (kind === 'unlink') txt(g, x, y, '✂', 'linkflag lk-b');
  const ti = mk('title', {}, g); ti.textContent = kind === 'link' ? 'Flotte und Armee verbinden' : 'Verbindung lösen';
  return g;
}
// Unit types are data: a unit whose type has terrain 'sea' is a fleet.
const isFleet = a => ((curRules.unit_types || {})[a.unit || curRules.land_unit] || {}).terrain === 'sea';
let curRules = {};
// A linked fleet + army on one field are drawn as ONE joint icon (the fleet's ship carries the army's number), also in the replay.
const partnerOf = (a, list) => (a.linked && (list || []).find(b => b.id === a.linked && b.field.join() === a.field.join())) || null;
// Shield offset: a fleet and an army sharing a sea field sit side by side.
// Replay only: a unit with `duel` (-1 left / 1 right) fights on that half of the hex; only units of the same half count as mates.
const shareOffset = (a, list) => {
  const d = (a.duel || 0) * S * 0.65;
  if (partnerOf(a, list)) return d;
  const k = a.field.join(), mates = (list || []).filter(b => b.field.join() === k && b.duel === a.duel);
  return d + (mates.length < 2 ? 0 : (isFleet(a) ? -S * 0.55 : S * 0.55));
};
// Centre of a unit's shield (shared fields: side by side; cities: shifted down).
const tokenPoint = (a, list) => { const c = centre(a.field); return { x: c.x + shareOffset(a, list), y: c.y + (capKeys().has(a.field.join()) ? S * 0.35 : 0) }; };
// One unit shield in L.armies (returns its <g>); also used by the replay block at the end of this file.
function armyToken(a, caps, list) {
  const capSet = caps || new Set(Object.values(curMap.provinces).map(p => p.capital.join()));
  {
    const partner = partnerOf(a, list);
    if (partner && !isFleet(a)) return null;   // the fleet's icon stands for both
    const c = centre(a.field), x = c.x + shareOffset(a, list), y = c.y, yy = y + (capSet.has(a.field.join()) ? S * 0.35 : 0);
    const fresh = a.fresh || 0, label = String(a.divisions - fresh) + (fresh ? '+' + fresh : '');
    // light parchment shield with a band in the owner's colour, so it stands out on its own land
    const plabel = partner ? String(partner.divisions) : '', w = Math.max(24, Math.max(label.length, plabel.length) * 9 + 12), l = x - w / 2, r = x + w / 2, t0 = yy - 13;
    const sh = `M${l} ${t0}H${r}V${yy + 3}Q${r} ${yy + 9} ${x} ${yy + 13}Q${l} ${yy + 9} ${l} ${yy + 3}Z`;
    const fleet = isFleet(a);
    const g = mk('g', { class: 'army' + (fleet ? ' fleet' : '') + (fresh ? ' has-fresh' : '') + (a.ghost ? ' ghost' : ''), 'data-army': a.id }, L.armies);
    // fleets: a ship seen from the front: neutral hull, one sail in the owner's colour carrying the number
    const hull = `M${l + 3} ${yy - 3}H${r - 3}L${r - 8} ${yy + 12}H${l + 8}Z`;
    // linked pair: the hull is a squat army shield (wider than high) carrying the divisions
    const hullShield = `M${l - 3} ${yy - 3}H${r + 3}V${yy + 3}Q${r + 3} ${yy + 8} ${x} ${yy + 13}Q${l - 3} ${yy + 8} ${l - 3} ${yy + 3}Z`;
    if (fleet) {
      mk('path', { d: `M${x} ${yy - 30}V${yy - 3}`, class: 'mast' }, g);
      mk('path', { d: `M${l} ${yy - 27}H${r}V${yy - 7}Q${x} ${yy - 2} ${l} ${yy - 7}Z`, class: 'sail', fill: colorOf(a.owner) }, g);
    }
    const body = fleet ? (partner ? hullShield : hull) : sh;
    mk('path', { d: body, class: 'badge-rim' }, g);
    mk('path', { d: body, class: 'badge' }, g);
    if (partner) mk('rect', { x: l - 3, y: yy - 3, width: w + 6, height: 4, fill: colorOf(a.owner), class: 'badge-chief' }, g);
    if (!fleet) mk('rect', { x: l, y: t0, width: w, height: 6, fill: colorOf(a.owner), class: 'badge-chief' }, g);
    const t = txt(g, x, fleet ? yy - 15 : yy + 2, '', 'divs');
    const s1 = mk('tspan', {}, t); s1.textContent = String(a.divisions - fresh);
    if (fresh) { const s2 = mk('tspan', { class: 'fresh' }, t); s2.textContent = '+' + fresh; }
    if (partner) { const t2 = txt(g, x, yy + 8, '', 'divs2'); t2.textContent = plabel; }   // the army's divisions on the hull
    if (partner) linkIcon(r + 3, yy - 24, 'unlink', a.id, partner.id, g);   // top right at the sail
    else if (a.linked) txt(g, r + 3, t0 + 2, '⛓', 'linkflag');
    if (a.forced_march && !fleet && !(rows[a.field[1]] && rows[a.field[1]][a.field[0]] === '~~')) {
      mk('circle', { cx: l - 1, cy: t0 + 3, r: 6, class: 'fmseal' }, g);
      txt(g, l - 1, t0 + 3, '»', 'fmflag');
    }
    return g;
  }
}

// Orders as arrows/markers. errors[i] = list of German strings for orders[i]. Click -> handlers.onMarker(i).
// Own list: showArrows. Observers: showAllArrows draws the lists of several nations at once (colour = nation, no delete icons,
// markers and arrows are keyed 'NATION:i' so they never collide; the order list hovers by the same key).
export function showArrows(orders, errors, state) {
  clear(L.orders);
  addArrows(orders, errors, state, {}, {});
}
// groups = [{owner, label, orders, errors}]
export function showAllArrows(groups, state) {
  clear(L.orders);
  const stack = {};
  for (const g of groups) addArrows(g.orders, g.errors, state, { owner: g.owner, label: g.label }, stack);
}
// An arrowhead in a nation's colour (created on demand next to the shared ones).
function headFor(owner, err) {
  if (err || !owner) return `url(#ah${err ? 'e' : ''})`;
  const id = 'ah-' + owner, defs = svg.querySelector('defs');
  let m = defs.querySelector('#' + CSS.escape(id));
  if (!m) {
    m = mk('marker', { id, viewBox: '0 0 10 10', refX: 7, refY: 5, markerWidth: 4, markerHeight: 4, orient: 'auto' }, defs);
    mk('path', { d: 'M0 0L10 5L0 10z', class: 'arrowhead' }, m);
  }
  m.firstChild.style.fill = colorOf(owner);   // inline: the .arrowhead class sets a fill too
  return `url(#${id})`;
}
function addArrows(orders, errors, state, opts, stack) {
  const owner = opts.owner || null, ro = !!owner, color = owner ? colorOf(owner) : null;
  const ord = i => ro ? owner + ':' + i : i;   // key of order i on the map
  const marker = (idx, x, y, s, errs, title, bare, armyId) => {
    const g = mk('g', { class: 'mk' + (bare ? ' bare' : '') + (ro ? ' obs' : '') + (errs.length ? ' err' : ''), 'data-ord': ord(idx), 'data-army': armyId || '' }, L.orders);
    if (!ro) g.setAttribute('data-idx', idx);
    g.onmouseenter = () => focusOrder(ord(idx)); g.onmouseleave = () => focusOrder(null);
    const w = Math.max(16, s.length * 6.5 + 9), l = x - w / 2;   // the label; a small red x sticks out of its top right corner and removes the order
    const rect = mk('rect', { x: l, y: y - 8, width: w, height: 16, rx: 8, class: bare ? 'hit' : '' }, g);   // bare: no visible badge, only a hover area
    if (ro && !bare && !errs.length) rect.style.stroke = color;
    txt(g, x, y, s, '');
    const ti = mk('title', {}, g);
    ti.textContent = (ro && opts.label ? opts.label + ': ' : '') + (title || '') + (errs.length ? '\n' + errs.join('\n') : '') + (ro ? '' : '\n(×: Befehl löschen)');
    if (ro) return;   // observers cannot delete
    const xb = mk('g', { class: 'mkx', 'data-idx': idx }, g);
    mk('circle', { cx: l + w - 1, cy: y - 8, r: 5 }, xb);
    txt(xb, l + w - 1, y - 8, '×', '');
  };
  const slot = (k, x, y) => { stack[k] = (stack[k] || 0) + 1; return { x: x + (stack[k] - 1) * 4, y: y + (stack[k] - 1) * 12 }; };
  orders.forEach((o, i) => {
    const errs = (errors && errors[i]) || [];
    const ref = /^@(\d+),(\d+)$/.exec(o.army || '');   // '@c,r': units recruited / built there this turn
    const army = o.army && (state.armies[o.army] || (ref && { field: [+ref[1], +ref[2]] }));
    if (o.type === 'move' && army) {
      const own = state.armies[o.army], pts = [army.field, ...o.path].map(centre);
      if (own) pts[0] = tokenPoint(own, Object.values(state.armies));   // the arrow starts at the unit's shield (fleet and army side by side)
      const ps = pts.map(p => p.x + ',' + p.y).join(' ');
      const pl = mk('polyline', { points: ps, class: 'ord-move' + (errs.length ? ' err' : '') + (ro ? ' obs' : ''), 'data-ord': ord(i), 'data-army': o.army, 'marker-end': headFor(owner, errs.length) }, L.orders);
      if (ro && !errs.length) pl.style.stroke = color;
      const m = (pts.length - 1) / 2, p0 = pts[Math.floor(m)], p1 = pts[Math.ceil(m)];   // middle of the route
      marker(i, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2, String(o.count), errs, `Zug: ${o.count} Div.`, true, o.army);
    } else if (o.type === 'recruit' || o.type === 'build_ship') {
      const c = centre(o.field), p = slot('r' + o.field, c.x + 9, c.y - 11);
      marker(i, p.x, p.y, '+' + o.count, errs, o.type === 'recruit' ? 'Rekrutieren' : 'Schiffe bauen');
    } else if ((o.type === 'link' || o.type === 'unlink') && state.armies[o.fleet || o.army]) {
      const c = centre(state.armies[o.fleet || o.army].field);
      marker(i, c.x, c.y + 15, o.type === 'link' ? '⛓' : '⛓×', errs, o.type === 'link' ? 'Verbinden' : 'Trennen');
    } else if (o.type === 'disband' && army) {
      const c = centre(army.field), p = slot('d' + army.field, c.x + 9, c.y + 11);
      marker(i, p.x, p.y, '−' + o.count, errs, 'Abrüsten');
    } else if (o.type === 'forced_march' && army) {
      const c = centre(army.field);
      marker(i, c.x - 12, c.y + 11, o.on ? '»' : '»×', errs, o.on ? 'Gewaltmarsch an' : 'Gewaltmarsch aus');
    }
  });
}

// Standing marches: faint dotted line with a small destination flag. routes = [[start, ...fields]]; observers pass
// [{pts: [start, ...fields], owner}] to get the nation's colour.
export function showStanding(routes) {
  clear(L.routes);
  for (const item of routes) {
    const r = Array.isArray(item) ? item : item.pts, color = Array.isArray(item) || !item.owner ? null : colorOf(item.owner);
    if (r.length < 2) continue;
    const pl = mk('polyline', { points: r.map(centre).map(p => p.x + ',' + p.y).join(' '), class: 'standing' }, L.routes);
    if (color) pl.style.stroke = color;
    const c = centre(r[r.length - 1]);
    const fl = mk('path', { d: `M${c.x - 2} ${c.y + 6}V${c.y - 9}L${c.x + 7} ${c.y - 5}L${c.x - 2} ${c.y - 1}`, class: 'standing-flag' }, L.routes);
    if (color) fl.style.fill = color;
  }
}

// Reachable fields as a subtle overlay. cells = [[field, kind]], kind 'go' | 'attack'. Empty/null clears it.
export function setReach(cells) {
  clear(L.reach);
  svg.classList.toggle('picking', !!(cells && cells.length));
  for (const [f, kind] of cells || []) {
    const { x, y } = centre(f);
    mk('polygon', { points: hexPts(x, y), class: 'reach ' + kind }, L.reach);
  }
}
// Moves of the selected army stay fully visible (the others are greyed out until hovered).
export function emphasizeArmy(id) {
  L.orders.querySelectorAll('.sel').forEach(e => e.classList.remove('sel'));
  if (id) L.orders.querySelectorAll('[data-army]').forEach(e => { if (e.dataset.army === id) e.classList.add('sel'); });
}
// Emphasise the map elements of order i (order list hover); an index, a list of indices or null (= none).
export function focusOrder(i) {
  L.orders.querySelectorAll('.focus').forEach(e => e.classList.remove('focus'));
  for (const n of i == null ? [] : [].concat(i)) L.orders.querySelectorAll(`[data-ord="${n}"]`).forEach(e => e.classList.add('focus'));
}

// Path preview under the cursor / while collecting waypoints. fields = [start, ...path] or null; ok=false draws red.
export function showDraft(fields, ok = true, waypoints = []) {
  clear(L.draft);
  if (!fields || fields.length < 2) return;
  const pts = fields.map(centre);
  mk('polyline', { points: pts.map(p => p.x + ',' + p.y).join(' '), class: 'draft' + (ok ? '' : ' bad'), 'marker-end': `url(#ah${ok ? '' : 'e'})` }, L.draft);
  for (const w of waypoints) { const c = centre(w); mk('circle', { cx: c.x, cy: c.y, r: 4, class: 'wp' }, L.draft); }
}

// Outline fields; kind is free text used for CSS ("sel", "rp-from" ...).
export function highlight(fields, kind = 'sel') {
  for (const f of fields) {
    const { x, y } = centre(f);
    mk('polygon', { points: hexPts(x, y), class: 'hx', 'data-kind': kind }, L.hi);
  }
}
export function clearHighlight(prefix = '') {
  [...L.hi.children].forEach(e => { if (e.dataset.kind.startsWith(prefix)) e.remove(); });
}

// Chat references on the map. marks = [{kind: 'field', f} | {kind: 'arrow', path: [f, ...]}];
// cls is a CSS class for the look (e.g. 'chat', 'chat-flash'). Empty/null clears that class.
export function showMarks(marks, cls = 'chat') {
  [...L.marks.children].forEach(e => { if (e.dataset.cls === cls) e.remove(); });
  for (const m of marks || []) {
    if (m.kind === 'field') {
      const { x, y } = centre(m.f);
      mk('polygon', { points: hexPts(x, y), class: 'mark ' + cls, 'data-cls': cls }, L.marks);
    } else if (m.kind === 'arrow' && m.path && m.path.length > 1) {
      const ps = m.path.map(centre).map(p => p.x + ',' + p.y).join(' ');
      mk('polyline', { points: ps, class: 'mark-arrow ' + cls, 'data-cls': cls, 'marker-end': 'url(#ahc)' }, L.marks);
    }
  }
}
// Centre the view on a field (zoom unchanged).
export function panTo(f) {
  const { x, y } = centre(f);
  vb.x = x - vb.w / 2; vb.y = y - vb.h / 2; applyVb();
}

// ======================= replay (replay.js) =======================
// Everything below serves the animated turn replay. Looks come from replay.css (.fx-*) and theme colours.
const capKeys = () => new Set(Object.values(curMap.provinces).map(p => p.capital.join()));
const tokenPos = (f, caps) => { const c = centre(f); return { x: c.x, y: c.y + (caps.has(f.join()) ? S * 0.35 : 0) }; };
const fxLayer = () => L.fx || (L.fx = mk('g', { id: 'l-fx' }, svg));
const ease = 'cubic-bezier(.4,0,.2,1)';

// Replay mode: hides order arrows and selection overlays, blocks nothing else (input is ignored by the caller).
export function setReplayMode(on) {
  svg.classList.toggle('replaying', !!on);
  for (const n of ['orders', 'draft', 'reach', 'hi']) L[n].style.display = on ? 'none' : '';
  if (!on) clear(fxLayer());
}
// Draw a whole board: armies = {id: army}, owners = {province: owner}. Instant.
export function drawBoard(armies, owners) {
  paintOwners(owners);
  drawArmies(Object.values(armies));
}
// Add or replace the shield of one army (e.g. after a split changed its number); returns the <g>.
export function putToken(a, list) {
  tokenEl(a.id)?.remove();
  return armyToken(a, undefined, list);
}
export const tokenEl = id => L.armies.querySelector(`[data-army="${id}"]`);
export const removeToken = id => tokenEl(id)?.remove();
export const shieldPoint = tokenPoint;   // where a unit's shield stands (side-by-side offsets included)
// Slide a token along fields [from, ...path]; ms per hex. Resolves when done. Honors prefers-reduced-motion by jumping.
// from / to (optional shield points): the last frame ends exactly at `to` (the token stood at `from`), e.g. on a half of the hex.
export function animateToken(g, fields, msPerHex, from, to) {
  if (!g || fields.length < 2) return Promise.resolve();
  const caps = capKeys(), pts = fields.map(f => tokenPos(f, caps)), p0 = pts[0];
  g.classList.add('moving');
  g.parentNode.appendChild(g); // on top
  const frames = pts.map(p => ({ transform: `translate(${p.x - p0.x}px,${p.y - p0.y}px)` }));
  if (from && to) frames[frames.length - 1] = { transform: `translate(${to.x - from.x}px,${to.y - from.y}px)` };
  const dur = msPerHex * (pts.length - 1);
  const anim = g.animate(frames, { duration: dur, easing: 'linear', fill: 'forwards' });
  return anim.finished.then(() => { g.classList.remove('moving'); }, () => {});
}
// A token that is drawn at shield point `to` glides in from point `from` (ms, after delay ms).
export function glide(g, from, to, ms, delay = 0) {
  if (!g) return Promise.resolve();
  g.classList.add('moving');
  g.parentNode.appendChild(g);
  const t = p => ({ transform: `translate(${p.x - to.x}px,${p.y - to.y}px)` });
  const anim = g.animate([t(from), t(to)], { duration: ms, delay, easing: ease, fill: 'both' });
  return anim.finished.then(() => { g.classList.remove('moving'); }, () => {});
}
// Change a province's colour smoothly (the base fill already switches, the animation fades from the old one).
export function setProvinceFill(code, owner, ms) {
  const to = landFill(owner);
  curOwners[code] = owner || null; refreshGrain();
  const jobs = [];
  for (const p of polys[code] || []) {
    const from = p.getAttribute('fill');
    p.setAttribute('fill', to); p.setAttribute('stroke', to);
    if (ms > 0) jobs.push(p.animate([{ fill: from }, { fill: to }], { duration: ms, easing: ease }).finished.catch(() => {}));
  }
  return Promise.all(jobs);
}
// Flash the hexes of a province (all its fields) once.
export function flashProvince(code, ms, cls = 'fx-prov') {
  const jobs = [];
  for (const p of polys[code] || []) {
    const c = mk('path', { d: p.getAttribute('d'), class: cls }, fxLayer());
    jobs.push(c.animate([{ opacity: 0 }, { opacity: 0.85 }, { opacity: 0 }], { duration: ms }).finished.catch(() => {}).then(() => c.remove()));
  }
  return Promise.all(jobs);
}
// Short effect on a field. kind: 'fight' | 'conquest' | 'fail' | 'recruit' | 'disband' | 'merge' | 'gift' | 'march'.
// text: string, or for 'fight' [attackerText, defenderText]. Resolves after ms.
export function effect(field, kind, text, ms = 1000) {
  const { x, y } = centre(field), k = Math.min(3, Math.max(1, 0.9 / svg.getScreenCTM().a));  // keep effects readable when zoomed out
  const g = mk('g', { class: 'fx fx-' + kind, transform: `translate(${x} ${y}) scale(${k.toFixed(2)})` }, fxLayer());
  const run = (el, frames, o = {}) => el.animate(frames, { duration: ms, easing: ease, fill: 'forwards', ...o }).finished.catch(() => {});
  const jobs = [];
  const float = (s, dx, cls, delay = 0) => {
    const t = txt(g, dx, -4, s, 'fxt ' + cls);
    jobs.push(run(t, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(-6px)', offset: 0.2 },
      { opacity: 1, transform: 'translateY(-18px)', offset: 0.75 }, { opacity: 0, transform: 'translateY(-26px)' }], { delay }));
  };
  if (kind === 'fight') {
    mk('polygon', { points: hexPts(0, 0), class: 'fx-flash' }, g);
    jobs.push(run(g.firstChild, [{ opacity: 0 }, { opacity: 0.7, offset: 0.2 }, { opacity: 0 }]));
    const sw = mk('g', { class: 'fx-swords' }, g);
    mk('path', { d: 'M-10 -10L9 9M-10 10L9 -9M-12 -6L-6 -12M-12 6L-6 12M12 -6L6 -12M12 6L6 12' }, sw);
    jobs.push(run(sw, [{ transform: 'scale(.3) rotate(-30deg)', opacity: 0 }, { transform: 'scale(1.25) rotate(0deg)', opacity: 1, offset: 0.25 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1, offset: 0.7 }, { transform: 'scale(1.1)', opacity: 0 }]));
    if (Array.isArray(text)) { float(text[0], -S * 0.8, 'fx-neg'); float(text[1], S * 0.8, 'fx-neg', 120); }
  } else if (kind === 'conquest' || kind === 'fail') {
    const ring = mk('polygon', { points: hexPts(0, 0), class: 'fx-ring' }, g);
    jobs.push(run(ring, [{ transform: 'scale(.6)', opacity: 0.9 }, { transform: 'scale(1.9)', opacity: 0 }]));
    if (text) float(text, 0, kind === 'fail' ? 'fx-dim' : 'fx-gold');
  } else {
    float(text || '', 0, kind === 'recruit' ? 'fx-pos' : kind === 'disband' ? 'fx-neg' : 'fx-gold');
    if (kind === 'recruit' || kind === 'gift' || kind === 'merge') {
      const ring = mk('polygon', { points: hexPts(0, 0), class: 'fx-ring soft' }, g);
      jobs.push(run(ring, [{ transform: 'scale(.7)', opacity: 0.7 }, { transform: 'scale(1.3)', opacity: 0 }]));
    }
  }
  return Promise.all(jobs).then(() => g.remove());
}
export const clearFx = () => { if (L.fx) clear(L.fx); };

// Camera: is the field comfortably inside the current view? / smoothly centre on a field (zoom unchanged).
export function isVisible(f, margin = 0.12) {
  const { x, y } = centre(f);
  return x > vb.x + vb.w * margin && x < vb.x + vb.w * (1 - margin) && y > vb.y + vb.h * margin && y < vb.y + vb.h * (1 - margin);
}
let panId = 0;
export const viewCentre = () => ({ x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 });
export function panSmooth(pt, ms) {
  const lim = (v, lo, hi) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));  // stay inside the map
  const x0 = vb.x, y0 = vb.y, t0 = performance.now();
  const x1 = lim(pt.x - vb.w / 2, full.x, full.x + full.w - vb.w), y1 = lim(pt.y - vb.h / 2, full.y, full.y + full.h - vb.h);
  const id = ++panId;  // a newer pan (or an instant one) cancels this one
  if (!(ms > 0)) { vb.x = x1; vb.y = y1; applyVb(); return Promise.resolve(); }
  return new Promise(res => {
    const step = now => {
      if (id !== panId) { res(); return; }
      const k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      vb.x = x0 + (x1 - x0) * e; vb.y = y0 + (y1 - y0) * e; applyVb();
      if (k < 1) requestAnimationFrame(step); else res();
    };
    requestAnimationFrame(step);
  });
}

// ---------- route drawing (input.js) ----------
// solid = [start, ...fields] reachable this turn, faint = [stop, ...rest] beyond range, waypoints = fields, stop = end of this turn's march.
export function showRoute(solid, faint = [], waypoints = [], stop = null, attack = false) {
  clear(L.draft);
  if (!solid || solid.length < 2) return;
  const line = (fields, cls, end) => mk('polyline', { points: fields.map(centre).map(p => p.x + ',' + p.y).join(' '), class: cls, ...(end ? { 'marker-end': `url(#ah${attack ? 'e' : ''})` } : {}) }, L.draft);
  if (faint && faint.length > 1) line(faint, 'route-far');
  line(solid, 'route-near' + (attack ? ' attack' : ''), !(faint && faint.length > 1));
  for (const w of waypoints) { const c = centre(w); mk('circle', { cx: c.x, cy: c.y, r: 4.5, class: 'wp' }, L.draft); }
  if (stop) {
    const c = centre(stop);
    mk('circle', { cx: c.x, cy: c.y, r: S * 0.62, class: 'route-stop' + (attack ? ' attack' : '') }, L.draft);
    if (!attack) mk('path', { d: `M${c.x + 3} ${c.y + 4}V${c.y - 11}L${c.x + 12} ${c.y - 7}L${c.x + 3} ${c.y - 3}`, class: 'route-flag' }, L.draft);
  }
}

// ======================= static rendering (statistics map, video frames) =======================
// boardSvg() returns SVG markup with every style inline (no CSS classes, no external fonts), so it works as innerHTML
// and as the source of an <img> (the video). Colours come from theme.json; theme.stats may override the fallbacks below.
const XFONT = "'Palatino Linotype','Book Antiqua',Georgia,serif";
const xe = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const statsTheme = th => ({ heat: '#e0482b', heat_min_opacity: 0.18, heat_max_opacity: 0.9, veil_opacity: 0.5,
  panel: '#2b1a10', panel_opacity: 0.8, text: '#fbf3dc', ...((th || {}).stats || {}) });
// Heat colour and opacity for a value between 0 and 1 (also used by the legend).
export const heatStyle = (th, t) => {
  const st = statsTheme(th);
  return { fill: st.heat, opacity: +(st.heat_min_opacity + (st.heat_max_opacity - st.heat_min_opacity) * Math.max(0, Math.min(1, t))).toFixed(3) };
};
let geoCache = {};
// Everything about a map that does not depend on the board: sea and terrain hexes, land hex outlines, borders, ports, capitals.
function geometry(map, th) {
  if (geoCache.map === map && geoCache.th === th) return geoCache.geo;
  const grid = parseGrid(map.grid), P = map.provinces, ink = th.ink || th.hex_outline || '#222', sea = ((th.terrain || {})['~~'] || {}).fill || '#356';
  const lay = layoutOf(grid, P), pts = {};
  let seaS = '', terr = '', ports = '', caps = '';
  const land = [];
  grid.forEach((row, r) => row.forEach((tok, c) => {
    if (tok === '..') return;
    const { x, y } = centre([c, r]), hp = hexPts(x, y);
    pts[c + ',' + r] = hp;
    if (P[tok]) land.push([tok, hp]);
    else if (tok === '~~') seaS += `<polygon points="${hp}" fill="url(#stx-sea)" stroke="${xe(th.hex_outline || '#000')}" stroke-width="0.5" stroke-opacity="0.08"/>`;
    else terr += `<polygon points="${hp}" fill="${xe(((th.terrain || {})[tok] || {}).fill || '#444')}" stroke="${xe(th.hex_outline || '#000')}" stroke-width="0.5" stroke-opacity="0.08"/>`;
  }));
  for (const p of Object.values(P)) {
    for (const f of p.ports || []) { const { x, y } = centre(f); ports += `<text x="${x + S * 0.5}" y="${y + S * 0.45}" font-size="9" opacity="0.75" text-anchor="middle" style="fill:#1d1008;stroke:none">${xe(th.port_icon || '⚓')}</text>`; }
    const { x, y } = centre(p.capital);
    caps += th.capital_icon === 'castle' ? `<use href="#stx-castle" x="${x - 8}" y="${y - S * 0.3 - 10}" width="16" height="16"/>`
      : `<text x="${x}" y="${y - S * 0.3}" font-size="12" text-anchor="middle" style="fill:#fbf3dc;stroke:none">${xe(th.capital_icon || '*')}</text>`;
  }
  const defs = `<defs><pattern id="stx-sea" width="24" height="14" patternUnits="userSpaceOnUse"><rect width="24" height="14" fill="${xe(sea)}"/>`
    + `<path d="M1 4Q4 1 7 4T13 4T19 4M13 11Q16 8 19 11T25 11M-5 11Q-2 8 1 11T7 11" fill="none" stroke="${xe(th.sea_wave || '#fff')}" stroke-width="0.9" stroke-opacity="0.4" stroke-linecap="round"/></pattern>`
    + `<symbol id="stx-castle" viewBox="0 0 24 24"><path d="M3 21V9h3V6h2v3h2V6h4v3h2V6h2v3h3v12z M10 21v-5a2 2 0 0 1 4 0v5z" fill="#efe0b4" stroke="${xe(ink)}" stroke-width="1.6" stroke-linejoin="round" fill-rule="evenodd"/>`
    + `<path d="M12 6V1.5l4 1.5-4 1.5" fill="#8c2a1e" stroke="${xe(ink)}" stroke-width="1" stroke-linejoin="round"/></symbol></defs>`;
  const geo = { grid, pts, land, seaS, terr, ports, caps, defs, full: lay.full, view: lay.view, border: lay.d };
  geoCache = { map, th, geo };
  return geo;
}
// A unit shield like the live map's armyToken (same shapes and colours, but every style inline). yy = shield centre y;
// partner: the army linked to a fleet on the same field (drawn as ONE joint icon, the army's number on the hull).
function shieldSvg(a, x, yy, fleet, th, partner) {
  const own = xe(colorIn(th, a.owner)), fresh = a.fresh || 0, label = String(a.divisions - fresh), plabel = partner ? String(partner.divisions) : '';
  const w = Math.max(24, Math.max(label.length + (fresh ? fresh.toString().length + 1 : 0), plabel.length) * 9 + 12), l = x - w / 2, r = x + w / 2, t0 = yy - 13;
  const sh = `M${l} ${t0}H${r}V${yy + 3}Q${r} ${yy + 9} ${x} ${yy + 13}Q${l} ${yy + 9} ${l} ${yy + 3}Z`;
  const hull = `M${l + 3} ${yy - 3}H${r - 3}L${r - 8} ${yy + 12}H${l + 8}Z`;
  const hullShield = `M${l - 3} ${yy - 3}H${r + 3}V${yy + 3}Q${r + 3} ${yy + 8} ${x} ${yy + 13}Q${l - 3} ${yy + 8} ${l - 3} ${yy + 3}Z`;
  const d = fleet ? (partner ? hullShield : hull) : sh, ink = '#1d1008';
  let out = '';
  if (fleet) {
    out += `<path d="M${x} ${yy - 30}V${yy - 3}" fill="none" stroke="${ink}" stroke-width="2"/>`
      + `<path d="M${l} ${yy - 27}H${r}V${yy - 7}Q${x} ${yy - 2} ${l} ${yy - 7}Z" fill="${own}" stroke="${ink}" stroke-width="1.3" stroke-linejoin="round"/>`;
  }
  out += `<path d="${d}" fill="none" stroke="${ink}" stroke-width="3.4" stroke-linejoin="round"/>`
    + `<path d="${d}" fill="${fleet ? '#d6c192' : '#f4e6c2'}" stroke="${fresh ? '#ffe48a' : '#d9b25a'}" stroke-width="1.3"/>`;
  if (partner) out += `<rect x="${l - 3}" y="${yy - 3}" width="${w + 6}" height="4" fill="${own}" stroke="${ink}" stroke-width="0.8"/>`;
  if (!fleet) out += `<rect x="${l}" y="${t0}" width="${w}" height="6" fill="${own}" stroke="${ink}" stroke-width="0.8"/>`;
  const num = `<tspan>${xe(label)}</tspan>${fresh ? `<tspan style="fill:#a35c00">+${fresh}</tspan>` : ''}`;
  out += fleet
    ? `<text x="${x}" y="${yy - 15}" font-size="15" font-weight="700" text-anchor="middle" dominant-baseline="central" style="fill:#fbf3dc;stroke:#2b1a10;stroke-width:2.6px;paint-order:stroke;stroke-linejoin:round">${num}</text>`
    : `<text x="${x}" y="${yy + 2}" font-size="15" font-weight="700" text-anchor="middle" dominant-baseline="central" style="fill:#2b1a10;stroke:none">${num}</text>`;
  if (partner) out += `<text x="${x}" y="${yy + 8}" font-size="11" font-weight="700" text-anchor="middle" dominant-baseline="central" style="fill:#2b1a10;stroke:none">${xe(plabel)}</text>`;
  return out;
}
// board = {armies, owners} (a replay snapshot or the end board). opts:
//   width (px, default 1000), height (px; default follows the map's shape; if set the map is centred in it),
//   view: 'province' (default, the province area) or 'full'; armies: false hides the unit shields;
//   heat: {"c,r": value} + heatMax -> heatmap over a veil; titleOf(fieldKey, value) -> tooltip text;
//   label: {title, sub} panel at the top left; bar: [{color, share, label}] land-share bar at the bottom;
//   base: false = only the overlay (ports, capitals, units, label, bar) on a transparent background (boardPainter draws the map itself).
// The visible part of the map (province area or full) fitted into the width x height frame, centred.
function fitView(base, W, H) {
  if (!H) return { view: base, H: Math.round(W * base.h / base.w) };
  let { x, y, w, h } = base; const aspect = W / H;
  if (w / h < aspect) { const nw = h * aspect; x -= (nw - w) / 2; w = nw; } else { const nh = w / aspect; y -= (nh - h) / 2; h = nh; }
  return { view: { x, y, w, h }, H };
}
export function boardSvg(map, th, rules, board, opts = {}) {
  th = th || {};
  const geo = geometry(map, th), st = statsTheme(th), owners = board.owners || {};
  const W = opts.width || 1000, base = opts.base !== false;
  const { view, H } = fitView(opts.view === 'full' ? geo.full : geo.view, W, opts.height);
  const neutral = th.neutral_color || '#888', bg = th.background || '#000';
  let out = `<svg xmlns="${NS}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${XFONT}">`
    + (base ? `<rect width="${W}" height="${H}" fill="${xe(bg)}"/>` : '')
    + `<svg x="0" y="0" width="${W}" height="${H}" viewBox="${view.x} ${view.y} ${view.w} ${view.h}">${geo.defs}${base ? geo.seaS + geo.terr : ''}`;
  if (base) {
    for (const [tok, hp] of geo.land) out += `<polygon points="${hp}" fill="${xe(owners[tok] ? colorIn(th, owners[tok]) : neutral)}" stroke="${xe(th.hex_outline || '#000')}" stroke-width="0.5" stroke-opacity="0.22"/>`;
    out += `<path d="${geo.border}" fill="none" stroke="${xe(th.province_border || '#fff')}" stroke-width="2.4" stroke-opacity="0.85" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  out += geo.ports + geo.caps;
  if (opts.heat) {
    out += `<rect x="${view.x}" y="${view.y}" width="${view.w}" height="${view.h}" fill="${xe(bg)}" fill-opacity="${st.veil_opacity}"/>`;
    const max = opts.heatMax || Math.max(1, ...Object.values(opts.heat));
    for (const key in opts.heat) {
      const v = opts.heat[key], hp = geo.pts[key];
      if (!hp || !(v > 0)) continue;
      const h = heatStyle(th, v / max);
      out += `<polygon points="${hp}" fill="${xe(h.fill)}" fill-opacity="${h.opacity}" stroke="${xe(st.text)}" stroke-width="0.6" stroke-opacity="0.35">${opts.titleOf ? `<title>${xe(opts.titleOf(key, v))}</title>` : ''}</polygon>`;
    }
  }
  if (opts.armies !== false) {
    const caps = new Set(Object.values(map.provinces).map(p => p.capital.join())), list = Object.values(board.armies || {});
    const isF = a => ((rules.unit_types || {})[a.unit || rules.land_unit] || {}).terrain === 'sea';
    for (const a of list) {   // like the live map: a linked fleet + army on one field are ONE joint icon, other units sharing a field sit side by side
      const c = centre(a.field), fleet = isF(a), k = a.field.join(), mates = list.filter(b => b.field.join() === k).length;
      const partner = a.linked && list.find(b => b.id === a.linked && b.field.join() === k) || null;
      if (partner && !fleet) continue;
      const dx = partner || mates < 2 ? 0 : fleet ? -S * 0.55 : S * 0.55;
      out += shieldSvg(a, c.x + dx, c.y + (caps.has(k) ? S * 0.35 : 0), fleet, th, partner);
    }
  }
  out += '</svg>';
  const panel = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${xe(st.panel)}" fill-opacity="${st.panel_opacity}"/>`;
  if (opts.label) {
    const sub = opts.label.sub ? String(opts.label.sub) : '', w = Math.max(190, 30 + Math.max(String(opts.label.title).length * 22, sub.length * 11));
    out += panel(16, 16, w, sub ? 84 : 56) + `<text x="30" y="${sub ? 54 : 52}" font-size="34" font-weight="700" style="fill:${xe(st.text)};stroke:none">${xe(opts.label.title)}</text>`;
    if (sub) out += `<text x="30" y="84" font-size="18" style="fill:${xe(st.text)};fill-opacity:0.85;stroke:none">${xe(sub)}</text>`;
  }
  if (opts.bar && opts.bar.length) {
    const bw = W - 32, y = H - 46;
    let x = 16, used = 0;
    out += panel(10, y - 8, W - 20, 40);
    for (const seg of opts.bar) {
      const w = bw * seg.share;
      if (!(w > 0)) continue;
      used += seg.share;
      out += `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="24" fill="${xe(seg.color)}"/>`;
      if (w > 64) out += `<text x="${(x + w / 2).toFixed(1)}" y="${y + 12}" font-size="15" font-weight="700" text-anchor="middle" dominant-baseline="central" style="fill:#fff;stroke:#000;stroke-width:2.5px;paint-order:stroke">${xe(seg.label)}</text>`;
      x += w;
    }
    if (used < 1) out += `<rect x="${x.toFixed(1)}" y="${y}" width="${(bw * (1 - used)).toFixed(1)}" height="24" fill="${xe(neutral)}"/>`;
  }
  return out + '</svg>';
}

// SVG text -> image (all styles are inline, so it renders without the page's CSS).
async function svgImage(svg) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try { return await loadImage(url, true); } finally { URL.revokeObjectURL(url); }
}
const loadImage = (url, keep) => new Promise((ok, fail) => {
  const img = new Image();
  img.onload = () => { if (!keep) URL.revokeObjectURL(url); ok(img); };
  img.onerror = () => { if (!keep) URL.revokeObjectURL(url); fail(new Error('Ein Bild des Videos konnte nicht erzeugt werden.')); };
  img.src = url;
});

// Video frames in the live look: the parchment map of look.js (sea/terrain bitmap, owner-tinted land, grain/border bitmap for the owners of
// that frame) with the static overlay of boardSvg(base: false) on top. Returns {frame(board, extra) -> Promise<canvas>}; opts: width, height, view.
// The "under" bitmap is baked once; the "over" bitmap once per distinct set of country borders (the last few are kept).
const KEEP_OVERS = 4;
export function boardPainter(map, th, rules, opts = {}) {
  th = th || {};
  const grid = parseGrid(map.grid), P = map.provinces, lay = layoutOf(grid, P), geo = lookGeometry(grid, P, S, centre);
  const W = opts.width || 1000, { view, H } = fitView(opts.view === 'full' ? lay.full : lay.view, W, opts.height);
  const cells = geo.cells.filter(c => P[c.tok]).map(c => ({ tok: c.tok, path: new Path2D(c.d) }));
  const overs = new Map();   // natPath key -> Promise<Image>
  let underP = null;
  const layers = owners => {
    const key = natPath(geo, owners);
    if (!underP) {   // the first frame: one bake gives both bitmaps
      const both = bakeLook(geo, th, lay.full, 0, owners);
      underP = both.then(u => loadImage(u.under));
      overs.set(key, both.then(u => loadImage(u.over)));
    }
    if (!overs.has(key)) {
      overs.set(key, bakeLook(geo, th, lay.full, 0, owners, 'over').then(u => loadImage(u.over)));
      if (overs.size > KEEP_OVERS) overs.delete(overs.keys().next().value);
    }
    const over = overs.get(key);
    over.catch(() => overs.delete(key));
    return Promise.all([underP, over]);
  };
  return {
    async frame(board, extra = {}) {
      const owners = board.owners || {};
      const [under, over] = await layers(owners);
      const overlay = await svgImage(boardSvg(map, th, rules, board, { ...opts, ...extra, width: W, height: H, base: false }));
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'), k = W / view.w;
      g.fillStyle = th.background || '#000'; g.fillRect(0, 0, W, H);
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
      g.drawImage(under, 0, 0, lay.full.w, lay.full.h);
      const fills = {};
      g.lineWidth = 0.6;
      for (const cell of cells) {
        const o = owners[cell.tok] || '', f = fills[o] || (fills[o] = landFillIn(th, o || null));
        g.fillStyle = g.strokeStyle = f; g.fill(cell.path); g.stroke(cell.path);
      }
      g.drawImage(over, 0, 0, lay.full.w, lay.full.h);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(overlay, 0, 0, W, H);
      return c;
    },
  };
}
