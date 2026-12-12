// Map interaction: selection, floating toolbar, route drawing (waypoints, range split), hotkeys, context menu, tooltip.
import * as R from './render.js';
import * as O from './orders.js';
import * as Chat from './chat.js';
import { api } from './api.js';
import { neighbours, key } from './hex.js';
import { $, esc, same, ctx, rules, P, tokenAt, passable, armyAt, unitsAt, ownUnitsAt, isEnemyAt, blocksEndAt, ownCapitalAt, nName, pName, fieldName,
  isFleet, isSea, isOwnPort, nextToOwnPort, canStep } from './ctx.js';

let hooks = { toast() {}, onEscape() {} };
let sel = null;            // { f: field, n: count, id: selected own unit on f (a sea field may hold a fleet and an army) }
let wps = [];              // fixed waypoints of the route being drawn (the last leg follows the mouse)
let reach = null;          // { kind: Map(key -> 'go'|'attack') } fields reachable this turn (informational overlay)
let hoverF = null, mouse = null;
let pv = new Map(), pvTimer = null, digitAt = 0;

export function init(h) {
  hooks = h;
  R.init($('map'), { onField, onHover, onMarker: i => O.removeAt(i), onLink: linkClick, onContext, onStep: step });
  R.onViewChange(() => hideMenu());
  $('toolbar').onclick = e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) act(b.dataset.act); };
  $('ctxmenu').onclick = e => {
    const w = e.target.closest('[data-msg]');
    if (w) { hideMenu(); Chat.openChannel(w.dataset.msg, w.dataset.f.split(',').map(Number)); return; }
    const s = e.target.closest('[data-sell]');
    if (s) {   // sell: price from the number field in the menu, buyer from the button
      const price = Math.floor(+$('sell-price').value);
      if (!(price >= 1)) { hooks.toast('Bitte einen Preis eingeben.'); return; }
      O.add({ type: 'offer_sale', province: s.dataset.prov, to: s.dataset.sell, price }); hideMenu(); return;
    }
    const b = e.target.closest('[data-to]'); if (!b) return;
    O.add({ type: 'give_province', province: b.dataset.prov, to: b.dataset.to }); hideMenu();
  };
  document.addEventListener('click', e => {   // composedPath: the target may already be gone after a re-render
    const ids = (e.composedPath ? e.composedPath() : []).map(n => n.id);
    if (!ids.includes('ctxmenu')) hideMenu();
    if (sel && !['map', 'toolbar', 'chat', 'ctxmenu'].some(i => ids.includes(i))) select(null);   // click outside = deselect
  });
  document.addEventListener('keydown', onKey);
}

// ---------- selection ----------
const selArmy = () => {
  if (!sel) return null;
  const own = ownUnitsAt(sel.f);
  return own.find(a => a.id === sel.id) || own[0] || null;
};
const canRecruitHere = () => !!sel && !!ownCapitalAt(sel.f) && !blocksEndAt(sel.f);   // recruiting only in own cities (4.0), not under foreign troops
const canBuildHere = () => !!sel && nextToOwnPort(sel.f) && !isEnemyAt(sel.f);
const canDisband = a => !a.virtual && (isFleet(a) ? nextToOwnPort(a.field) : !!ownCapitalAt(a.field));   // ships only next to an own port
const otherHere = a => a.virtual ? null : ownUnitsAt(a.field).find(u => u.id !== a.id && !u.virtual && isFleet(u) !== isFleet(a)) || null;
const canLink = a => isSea(a.field) && !!otherHere(a);
const unitWord = a => isFleet(a) ? ['Schiff', 'Schiffe'] : ['Division', 'Divisionen'];
const selectable = f => ownUnitsAt(f).length > 0 || !!ownCapitalAt(f) || nextToOwnPort(f);
const defaultN = () => { const a = selArmy(); return a ? Math.max(1, O.movableLeft(a)) : 1; };
function nMax() {
  const a = selArmy();
  return Math.max(1, a ? O.movableLeft(a) : 0, canRecruitHere() ? O.budget().canRecruit : 0,
    canBuildHere() ? O.budget().canBuild : 0);
}
const clampN = () => { if (sel) sel.n = Math.max(1, Math.min(sel.n, nMax())); };

function select(f, id) {
  const own = f ? ownUnitsAt(f) : [];
  sel = f ? { f, n: 1, auto: true, id: id || (own.find(a => !isFleet(a) && !a.ghost) || own.find(a => !a.ghost) || own[0] || {}).id } : null; wps = [];   // auto: n follows "all available" until the player picks a number
  if (sel) sel.n = defaultN();
  R.clearHighlight('sel'); if (sel) R.highlight([f], 'sel');
  update();
}
export const hasSelection = () => !!sel;
export function reset() { sel = null; wps = []; pv.clear(); hideMenu(); R.clearHighlight('sel'); update(); }

// Called after new server state or a changed order list.
export function update() {
  if (sel && !selectable(sel.f)) { sel = null; R.clearHighlight('sel'); }
  if (!sel || !selArmy() || O.movableLeft(selArmy()) < 1) wps = [];
  if (sel && sel.auto && selArmy()) sel.n = defaultN();
  clampN(); computeReach(); renderToolbar(); hint();
  R.emphasizeArmy(selArmy() && !sel.done ? selArmy().id : null);
  if (hoverF) onHover(hoverF, null); else hideTip();
}
export const clearPreviews = () => pv.clear();

function cycle(dir) {
  const own = Object.values(ctx.G.armies).filter(a => a.owner === ctx.G.me).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  if (!own.length) return;
  const i = sel ? own.findIndex(a => a.id === (selArmy() || {}).id) : -1;
  const next = own[(i + dir + own.length) % own.length];
  select(next.field, next.id);
}

// ---------- reach (informational overlay) ----------
function computeReach() {
  reach = null;
  const a = selArmy();
  if (a && O.movableLeft(a) > 0) {
    const origin = a.field, group = O.groupMove(a, isFleet(a) ? [] : [a.field]), maxD = O.rangeOf(a, group);
    const dist = new Map([[key(origin), 0]]), kind = new Map();
    let q = [origin];
    for (let d = 0; d < maxD; d++) {
      const nq = [];
      for (const f of q) for (const n of neighbours(f[0], f[1])) {
        const k = key(n);
        if (dist.has(k) || !canStep(a, f, n, group)) continue;
        dist.set(k, d + 1);
        if (isEnemyAt(n)) kind.set(k, 'attack');                                   // hostile units stop movement
        else {
          if (!blocksEndAt(n)) kind.set(k, 'go');                                  // friendly units: pass through, no end point
          if (isSea(n) === isSea(origin)) nq.push(n);                              // putting to sea / landing too
        }
      }
      q = nq;
    }
    kind.delete(key(a.field));
    reach = { kind };
  }
  R.setReach(reach ? [...reach.kind].map(([k, v]) => [k.split(',').map(Number), v]) : []);
}

// ---------- route ----------
// Shortest passable leg (no range limit); enemy armies are only entered when they are the goal, if there is a way around.
function leg(a, from, to) {
  const group = O.groupMove(a, isFleet(a) ? [] : [to]);
  for (const avoid of [true, false]) {
    const prev = new Map([[key(from), null]]);
    let q = [from];
    while (q.length && !prev.has(key(to))) {
      const nq = [];
      for (const f of q) for (const n of neighbours(f[0], f[1])) {
        const k = key(n);
        if (prev.has(k) || !canStep(a, f, n, group) || (avoid && isEnemyAt(n) && !same(n, to))) continue;
        prev.set(k, f); nq.push(n);
      }
      q = nq;
    }
    if (prev.has(key(to))) {
      const out = []; let c = to;
      while (c && !same(c, from)) { out.unshift(c); c = prev.get(key(c)); }
      return out;
    }
  }
  return null;
}
// Route from the army over the fixed waypoints to the cursor; near = the part reachable this turn.
function buildRoute(cursor) {
  const a = selArmy(); if (!a) return null;
  const pts = [a.field, ...wps];
  if (cursor && !same(cursor, pts[pts.length - 1])) pts.push(cursor);
  const full = [];
  for (let i = 1; i < pts.length; i++) { const l = leg(a, pts[i - 1], pts[i]); if (!l) return null; full.push(...l); }
  if (!full.length) return null;
  let stop = O.thisTurn(a, full), attack = false;
  for (let i = 0; i < stop; i++) if (isEnemyAt(full[i])) { stop = i + 1; attack = true; break; }
  if (!attack) while (stop > 0 && blocksEndAt(full[stop - 1])) stop--;   // the move ends on the last free field (RULES.md 11.1)
  return { a, full, near: full.slice(0, stop), far: stop > 0 ? full.slice(stop - 1) : [a.field, ...full], attack };
}
function drawRoute(rt) {
  if (!rt) { R.showRoute(null); return; }
  R.showRoute([rt.a.field, ...rt.near], rt.far.length > 1 ? rt.far : [], wps, rt.near[rt.near.length - 1], rt.attack);
}
const routing = () => { const a = selArmy(); return !!a && O.movableLeft(a) > 0; };
function addWp(f) {
  if (same(f, selArmy().field)) return;
  if (!buildRoute(f)) { hooks.toast('Kein Weg dorthin.'); return; }
  wps.push(f); update();
}
// The ONE place that turns a drawn route into a move order: the full route (standing march, G58);
// the server executes one turn's part per turn and keeps the rest.
function routeToOrder(a, count, rt) {
  return { type: 'move', army: a.id, count, path: rt.full };
}
function confirmRoute(cursor) {
  const a = selArmy(), rt = a && buildRoute(cursor);
  if (!rt) { if (cursor) hooks.toast('Kein Weg dorthin.'); return; }
  const group = O.groupMove(a, rt.full);
  const k = group ? a.divisions : Math.min(sel.n, O.movableLeft(a));   // a linked pair moves whole
  if (k < 1) { hooks.toast('Alle Divisionen dieser Armee haben schon einen Zugbefehl.'); return; }
  const o = routeToOrder(a, k, rt);
  if (rt.near.length < rt.full.length) {
    hooks.toast(`Marsch nach ${fieldName(rt.full[rt.full.length - 1])}: ca. ${Math.ceil(rt.full.length / O.rangeOf(a, group))} Runden`);
  }
  wps = []; R.showRoute(null);
  O.add(o);                       // a further move splits the army more (G56)
  sel.auto = true;                // the next route sends the rest
  sel.done = true;                // the finished arrow is greyed out (until this unit is selected again)
  update();
}

// ---------- clicks ----------
// Link icon on the map: join an own fleet and army on a sea field / separate a joint pair. A second click takes a pending order back.
function linkClick(kind, fleetId, armyId) {
  const fleet = ctx.G.armies[fleetId];
  if (!ctx.G.me || !fleet || fleet.owner !== ctx.G.me) return;
  const i = O.book.list.findIndex(o => kind === 'link' ? o.type === 'link' && o.fleet === fleetId && o.army === armyId : o.type === 'unlink' && (o.army === armyId || o.army === fleetId));
  if (i >= 0) { O.removeAt(i); return; }
  O.add(kind === 'link' ? { type: 'link', fleet: fleetId, army: armyId } : { type: 'unlink', army: armyId });
}
function onField(f, e) {
  hideMenu();
  if (!ctx.G.me) return;
  if ((e && e.altKey) || Chat.pinning()) { Chat.toggleMark(f); return; }   // chat reference instead of orders
  // plain click on a target = the route ends there (move order); Shift + click = fixed waypoint, the route goes on
  const target = f => (e && e.shiftKey) ? addWp(f) : confirmRoute(f);
  if (routing() && wps.length) {            // a route is under construction
    if (passable(f)) target(f); else hooks.toast('Nicht passierbar.');
    return;
  }
  const a = selArmy();
  // a field the selected unit can reach this turn is a move target even if an own unit stands there (the units merge);
  // clicking the unit's own field or an own unit out of reach selects that unit instead
  if (routing() && !same(f, sel.f) && ownUnitsAt(f).length && reach && reach.kind.has(key(f))) { target(f); return; }
  if (routing() && isSea(f) && !same(f, sel.f) && !ownUnitsAt(f).some(u => isFleet(u) === isFleet(a))) { target(f); return; }   // put to sea / sail there
  if (sel && same(sel.f, f) && canRecruitHere()) { recruitOne(); return; }   // click on the selected city: +1 unit
  if (selectable(f)) {
    const own = ownUnitsAt(f);
    if (!sel || !same(sel.f, f)) select(f);
    else if (own.length > 1) { const i = own.findIndex(a => a.id === sel.id); select(f, own[(i + 1) % own.length].id); }   // second click: the other unit
    return;
  }
  if (routing() && passable(f)) { target(f); return; }
  if (!sel && nextToOwnPort(f)) { select(f); return; }
  if (sel && passable(f) && selArmy()) { hooks.toast('Alle Divisionen dieser Armee haben schon einen Zugbefehl.'); return; }
  select(null);
}
function onContext(f) {
  hideMenu();
  if (!ctx.G.me) return;   // spectators and observers only watch
  if (wps.length) { wps.pop(); update(); return; }   // right-click takes the last waypoint back
  if (f && sel && same(sel.f, f) && selArmy() && O.removeLastMove(selArmy())) return;   // right-click on the selected unit: take its last move order back
  if (f && sel && same(sel.f, f) && canRecruitHere() && O.removeOne('recruit', f)) return;   // right-click on the selected city: -1 recruit
  const tok = f && tokenAt(f), prov = tok && P()[tok], others = Object.keys(ctx.G.players).filter(p => p !== ctx.G.me);
  const own = prov && ctx.G.owners[tok] === ctx.G.me && others.length, give = own && !O.gifted(tok), sell = own && !O.offered(tok);
  const a = f && armyAt(f), talk = f ? [...new Set([prov && ctx.G.owners[tok], a && a.owner])].filter(p => p && p !== ctx.G.me && ctx.G.players[p]) : [];
  if (give || sell || talk.length) {
    const m = $('ctxmenu');
    m.innerHTML = (give ? `<div>Provinz ${esc(prov.name)} verschenken an:</div>` +
      others.map(p => `<button data-prov="${esc(tok)}" data-to="${esc(p)}">${esc(pName(p))}</button>`).join('') : '') +
      (sell ? `<div>Provinz ${esc(prov.name)} verkaufen für <input id="sell-price" type="number" min="1" value="1" style="width:4.5em"> Gold an:</div>` +
      others.map(p => `<button data-prov="${esc(tok)}" data-sell="${esc(p)}">${esc(pName(p))}</button>`).join('') : '') +
      talk.map(p => `<button data-msg="${esc(p)}" data-f="${f[0]},${f[1]}">✉ Nachricht an ${esc(pName(p))}</button>`).join('');
    const s = R.fieldToScreen(f);
    m.style.left = s.x + 'px'; m.style.top = s.y + 'px'; m.hidden = false;
  } else if (sel) select(null);
}
const hideMenu = () => { $('ctxmenu').hidden = true; };

// ---------- actions ----------
function doRecruit() {
  if (!canRecruitHere()) return;
  const b = O.budget(), k = Math.min(sel.n, b.canRecruit);
  if (k < 1) { hooks.toast(recruitReason(b)); return; }
  O.add({ type: 'recruit', field: sel.f, count: k });
}
function recruitOne() {
  if (O.budget().canRecruit < 1) { hooks.toast(recruitReason()); return; }
  O.add({ type: 'recruit', field: sel.f, count: 1 });
}
function doBuild() {
  if (!canBuildHere()) return;
  const b = O.budget(), k = Math.min(sel.n, b.canBuild);
  if (k < 1) { hooks.toast('Kein Gold mehr.'); return; }
  O.add({ type: 'build_ship', field: sel.f, count: k });
}
// ---------- hotkeys R / D / B: the field under the cursor is the target, no selection needed ----------
// A city (R) or a sea field next to an own port (R / B) takes ships or divisions; D disbands from an own unit that may disband.
// A plain press changes by 1, Shift by 5 (hotStep). Without a target under the cursor they use the selection like the buttons.
const hotStep = e => e.shiftKey ? 5 : 1;
const freeSeaNextTo = port => {
  const seas = neighbours(port[0], port[1]).filter(n => isSea(n) && !isEnemyAt(n) && !blocksEndAt(n));
  return seas.find(n => ownUnitsAt(n).some(isFleet)) || seas[0] || null;
};
function hotBuild(f, n) {   // f: a sea field next to an own port, or the own port itself
  const at = isOwnPort(f) ? freeSeaNextTo(f) : f;
  if (!at || !nextToOwnPort(at) || isEnemyAt(at) || blocksEndAt(at)) return false;
  const b = O.budget(), k = Math.min(n, b.canBuild);
  if (k < 1) hooks.toast('Kein Gold mehr.'); else O.add({ type: 'build_ship', field: at, count: k });
  return true;
}
function hotRecruit(n) {
  const f = hoverF;
  if (!f) return false;
  if (ownCapitalAt(f) && !blocksEndAt(f) && !isEnemyAt(f)) {
    const b = O.budget(), k = Math.min(n, b.canRecruit);
    if (k < 1) hooks.toast(recruitReason(b)); else O.add({ type: 'recruit', field: f, count: k });
    return true;
  }
  return (nextToOwnPort(f) || isOwnPort(f)) && hotBuild(f, n);
}
function hotDisband(n) {
  const f = hoverF;
  if (!f) return false;
  const here = ownUnitsAt(f).filter(canDisband);
  const near = !here.length && isOwnPort(f) ? neighbours(f[0], f[1]).flatMap(q => ownUnitsAt(q).filter(u => isFleet(u) && canDisband(u))) : [];
  const a = here[0] || near.find(u => O.disbandMax(u) > 0) || near[0];
  if (!a) return false;
  const k = Math.min(n, O.disbandMax(a));
  if (k < 1) hooks.toast(disbandReason(a)); else O.add({ type: 'disband', army: a.id, count: k });
  return true;
}
function doLink() {
  const a = selArmy(); if (!a || !canLink(a)) return;
  const p = O.partnerOf(a), other = otherHere(a);
  if (p) O.add({ type: 'unlink', army: a.id });
  else O.add({ type: 'link', fleet: isFleet(a) ? a.id : other.id, army: isFleet(a) ? other.id : a.id });
}
function doDisband() {
  const a = selArmy(); if (!a) return;
  const k = canDisband(a) ? Math.min(sel.n, O.disbandMax(a)) : 0;
  if (k < 1) { hooks.toast(disbandReason(a)); return; }
  O.add({ type: 'disband', army: a.id, count: k });
}
function doForcedMarch() {
  const a = selArmy(); if (!a || a.virtual || isFleet(a)) return;
  O.setForcedMarch(a, !O.fmOn(a));
}
function doHalt() {
  const a = selArmy();
  if (a && O.marching(a)) O.add({ type: 'halt', army: a.id });
}
const baseN = () => { const a = selArmy(); return a ? Math.max(1, O.movableLeft(a)) : nMax(); };
const act = name => ({ dec: () => setN(sel.n - 1), inc: () => setN(sel.n + 1), q1: () => setN(1), qh: () => setN(Math.max(1, Math.floor(baseN() / 2))), qa: () => setN(baseN()), rec: doRecruit, ship: doBuild, link: doLink, dis: doDisband, fm: doForcedMarch, halt: doHalt,
  swap: () => { const a = selArmy(), o = a && otherHere(a); if (o) select(o.field, o.id); } })[name]();
function setN(v) { if (sel) { sel.n = Math.max(1, Math.min(nMax(), v)); sel.auto = sel.n >= baseN(); renderToolbar(); if (hoverF) onHover(hoverF, null); } }
function step(d, shift) {   // mouse wheel / buttons; returns true when the wheel was used (else the map zooms)
  if (!sel || !(routing() || shift)) return false;
  setN(sel.n + d); return true;
}
const recruitReason = () => 'Kein Gold mehr.';
const disbandReason = a => !canDisband(a) ? (isFleet(a) ? 'Schiffe werden nur neben einem eigenen Hafen abgerüstet.' : 'Abrüsten geht nur in eigenen Städten.') : O.moveOf(a.id) ? 'Alle übrigen Divisionen haben einen Zugbefehl.' : 'Keine Division zum Abrüsten.';

// ---------- keyboard ----------
function onKey(e) {
  if (!ctx.G || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const k = e.key;
  if (!ctx.G.me) { if (k === 'Escape') hooks.onEscape(); return; }   // spectators and observers: no orders, no hotkeys
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { e.preventDefault(); if (!O.undoLast()) hooks.toast('Nichts rückgängig zu machen.'); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (k === 'Tab') { e.preventDefault(); cycle(e.shiftKey ? -1 : 1); }
  else if (k === 'Escape') {
    if (Chat.cancelPin()) { /* pin mode off */ } else if (wps.length) { wps = []; update(); } else if (sel) select(null); else hooks.onEscape();
    hideMenu();
  } else if (k === 'Enter' && !sel && e.target === document.body) { e.preventDefault(); Chat.focusInput(); }
  else if (k === 'r' || k === 'R') { if (!hotRecruit(hotStep(e))) doRecruit(); }
  else if (k === 'd' || k === 'D') { if (!hotDisband(hotStep(e))) doDisband(); }
  else if (k === 'b' || k === 'B') { if (!(hoverF && (nextToOwnPort(hoverF) || isOwnPort(hoverF)) && hotBuild(hoverF, hotStep(e)))) doBuild(); }
  else if (!sel) return;
  else if (k === 'Backspace') { if (wps.length) { e.preventDefault(); wps.pop(); update(); } }
  else if (k === 'Enter') { if (routing() && e.target.tagName !== 'BUTTON') { e.preventDefault(); confirmRoute(hoverF && passable(hoverF) ? hoverF : null); } }
  else if (k === '+' || k === '=') setN(sel.n + 1);
  else if (k === '-') setN(sel.n - 1);
  else if (/^[0-9]$/.test(k)) {   // a second digit within 0.7 s makes a two-digit number
    const now = Date.now(), v = now - digitAt < 700 && sel.n < 10 ? sel.n * 10 + +k : +k;
    digitAt = now; setN(v || 1);
  }
  else if (k === 'g' || k === 'G') doForcedMarch();
  else if (k === 'v' || k === 'V') doLink();
  else if (k === 'w' || k === 'W') act('swap');
  else if (k === 'h' || k === 'H') doHalt();
}

// ---------- toolbar ----------
function renderToolbar() {
  const tb = $('toolbar');
  if (!sel) { tb.hidden = true; tb.innerHTML = ''; return; }
  const a = selArmy(), b = O.budget(), mx = nMax(), base = baseN(), left = a ? O.movableLeft(a) : 0;
  const btn = (name, label, hot, ok, why) => `<button data-act="${name}" ${ok ? '' : 'disabled'} title="${esc(ok ? '' : why)}">${label} <kbd>${hot}</kbd></button>`;
  let h = '';
  if (a) {
    const other = otherHere(a), p = O.partnerOf(a);
    const tot = O.totalOf(a), neu = a.virtual ? 0 : tot - a.divisions;
    if (a.ghost) h += `<div class="tb-row"><span class="tb-info">Geplanter Zug: ${a.divisions} ${isFleet(a) ? 'Schiffe' : 'Div.'} · Rechtsklick nimmt den Befehl zurück</span>` +
      `${other ? `<button data-act="swap">Andere Einheit <kbd>W</kbd></button>` : ''}</div>`;
    else h += `<div class="tb-row"><span class="tb-info">${a.virtual ? (isFleet(a) ? 'Neue Flotte' : 'Neue Armee') : `${isFleet(a) ? 'Flotte' : 'Armee'} ${esc(a.id)}`}: ${tot} ${isFleet(a) ? 'Schiffe' : 'Div.'}${a.virtual ? ' (rekrutiert)' : neu ? ` (${neu} neu)` : ''}` +
      `${p ? ' · verbunden' : ''}${a.route ? ` · unterwegs nach ${esc(fieldName(a.route[a.route.length - 1]))}` : ''}</span>` +
      `${other ? `<button data-act="swap" title="Andere Einheit auf diesem Feld wählen">${isFleet(other) ? 'Zur Flotte' : 'Zur Armee'} <kbd>W</kbd></button>` : ''}</div>`;
  }
  h += `<div class="tb-row"><span class="tb-step"><button data-act="dec" ${sel.n > 1 ? '' : 'disabled'}>−</button><b>${sel.n}</b>` +
    `<button data-act="inc" ${sel.n < mx ? '' : 'disabled'}>+</button></span><span class="tb-von">von ${base}${a && left ? ` · danach ${Math.max(0, left - sel.n)} übrig` : ''}</span>` +
    `<button data-act="q1" title="Eine Division">1</button><button data-act="qh" title="Die Hälfte">½</button><button data-act="qa" title="Alle">Alle</button></div>`;
  if (a) h += `<div class="tb-row tb-rest ${left ? '' : 'done'}">Ohne Befehl: <b>${left}</b> von ${O.totalOf(a)} ${isFleet(a) ? 'Schiffen' : 'Div.'}</div>`;
  let row = '';
  if (canRecruitHere()) row += btn('rec', `Rekrutieren +${Math.max(1, Math.min(sel.n, b.canRecruit))}`, 'R', b.canRecruit > 0, recruitReason(b));
  if (canBuildHere()) row += btn('ship', `Schiff bauen +${Math.max(1, Math.min(sel.n, b.canBuild))}`, 'B', b.canBuild > 0, recruitReason());
  if (a) {
    const dm = O.disbandMax(a);
    row += btn('dis', `Abrüsten ${Math.max(1, Math.min(sel.n, dm))}`, 'D', dm > 0 && canDisband(a), disbandReason(a));
    if (!a.virtual && !isFleet(a) && !isSea(a.field)) row += btn('fm', `Gewaltmarsch ${O.fmOn(a) ? 'aus' : 'an'}`, 'G', true, '');
    if (canLink(a)) row += btn('link', O.partnerOf(a) ? 'Trennen' : 'Verbinden', 'V', true, '');
    if (O.marching(a)) row += btn('halt', 'Halt', 'H', true, '');
  }
  if (row) h += `<div class="tb-row">${row}</div>`;
  tb.innerHTML = h; tb.hidden = false;
}


// ---------- hover, tooltip, hint ----------
function hideTip() {
  $('tip').hidden = true;
  drawRoute(routing() && wps.length ? buildRoute(null) : null);
}
function onHover(f, e) {
  hoverF = f;
  // hovering any field of a planned march highlights its arrow (the arrows themselves ignore the mouse so clicks pass through)
  const on = f ? O.book.list.flatMap((o, i) => o.type === 'move' && o.path.some(p => same(p, f)) ? [i] : []) : [];
  R.focusOrder(on.length ? on : null);
  if (e) mouse = { x: e.clientX, y: e.clientY };
  const info = f ? fieldInfo(f) : '';
  $('ib-hover').textContent = info; $('ib-hover').title = info;
  const rt = f && routing() && passable(f) ? buildRoute(f) : null;
  if (!rt) { hideTip(); return; }
  drawRoute(rt);
  const a = rt.a, n = Math.min(sel.n, O.movableLeft(a)), path = rt.near, fm = O.fmOn(a);
  const k = JSON.stringify([a.id, n, path, fm]), cnt = x => `${x} ${x === 1 ? 'Feld' : 'Felder'}`;
  const left = O.movableLeft(a);
  const base = `${n} von ${left} ${isFleet(a) ? 'Schiffen' : 'Div.'} (${left - n} übrig) · ` + cnt(rt.full.length) +
    (path.length < rt.full.length ? ` (diese Runde ${path.length})` : '');
  moveTip(base, '');
  if (!path.length) { moveTip(base + ' · Feld von fremden Truppen besetzt, die Armee bleibt stehen', ''); return; }
  if (pv.has(k)) { showPreview(pv.get(k), base); return; }
  clearTimeout(pvTimer);
  pvTimer = setTimeout(async () => {
    try {
      const r = await api.preview(ctx.gid, ctx.token, { army: a.id, count: n, path, forced_march: fm });
      pv.set(k, r);
      const cur = hoverF && routing() && passable(hoverF) ? buildRoute(hoverF) : null;
      if (cur && JSON.stringify([a.id, n, cur.near, fm]) === k) showPreview(r, base);
    } catch (err) { /* tooltip only */ }
  }, 250);
}
function showPreview(r, base) { moveTip(base + ' · ' + (r.valid ? r.text || '' : (r.errors || []).join(' ')), r.valid ? '' : 'bad'); }
function moveTip(text, cls) {
  const t = $('tip'), b = $('map').getBoundingClientRect();
  t.textContent = text; t.className = cls; t.hidden = false;
  if (!mouse) return;
  let x = mouse.x - b.left + 16;
  if (x + t.offsetWidth > b.width) x = mouse.x - b.left - 16 - t.offsetWidth;
  t.style.left = Math.max(0, x) + 'px'; t.style.top = (mouse.y - b.top + 16) + 'px';
}
function hint() {
  const a = sel && selArmy();
  const t = hintText(a);
  $('ib-hint').textContent = t; $('ib-hint').title = t;
}
function hintText(a) {
  const rec = canRecruitHere() ? 'Klick auf die Stadt: +1 rekrutieren, Rechtsklick: −1 · ' : '';
  return !ctx.G.me ? '' : !sel ? 'Eigene Armee anklicken · über Stadt/Hafen: R rekrutieren, D abrüsten (Umschalt = 5) · Tab: nächste Armee · Strg+Z: rückgängig'
    : a ? (reach ? (wps.length ? 'Klick: Ziel, Marsch beginnt · Umschalt+Klick: weiterer Wegpunkt · Rechtsklick/Rücktaste: Wegpunkt zurück · Mausrad: Anzahl · Esc: verwerfen'
        : `${rec}Klick: Ziel · Umschalt+Klick: Wegpunkt · Mausrad: Anzahl (Strg+Rad: Zoom) · ${isFleet(a) || isSea(a.field) ? 'V verbinden/trennen · W andere Einheit' : 'G Gewaltmarsch'} · Esc`) : `${rec}Keine beweglichen Divisionen · R rekrutieren · D abrüsten · Esc`)
      : canBuildHere() ? 'B Schiff bauen · +/− Anzahl · Esc' : `${rec}R rekrutieren · +/− Anzahl · Esc`;
}
function fieldInfo(f) {
  const tok = tokenAt(f), prov = P()[tok];
  let s;
  if (prov) {
    const o = ctx.G.owners[tok];
    s = `${prov.name} (${o ? nName(o) : 'neutral'}) · Hauptstadt ${prov.capital_name} · Einkommen ${prov.income} · Eroberung kostet ${prov.income * rules().conquest_cost_factor} Div.`;
    if ((prov.ports || []).some(q => same(q, f))) s += ' · Hafen';
  } else s = isSea(f) ? 'Meer' : 'Nicht passierbar';
  for (const a of unitsAt(f).filter(u => !u.virtual)) {
    s += isFleet(a) ? ` · Flotte ${a.id} (${nName(a.owner)}): ${a.divisions} Schiffe`
      : ` · Armee ${a.id} (${nName(a.owner)}): ${a.divisions} Div.${a.forced_march && !isSea(f) ? ', Gewaltmarsch' : ''}`;
    if (a.linked) s += ', verbunden';
  }
  return s;
}
