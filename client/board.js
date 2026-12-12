// Replay board bookkeeping (no DOM): keeps the replay's own copy of the armies in step with the events of one order group.
// Linked fleet + army are one joint icon (render.js), so every change of a unit also has to redraw its partner.
// Each function mutates the armies map A ({id: unit}) and returns the unit ids whose icons must be redrawn.
const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
const unitOf = (a, def) => a.unit || def;

// End the link of a unit and its partner (engine: state.unlink).
export function detach(A, id) {
  const u = A[id];
  if (!u || !u.linked) return [];
  const p = A[u.linked];
  delete u.linked;
  if (p) delete p.linked;
  return p ? [id, p.id] : [id];
}
// 'link' event.
export function link(A, fleetId, armyId) {
  const f = A[fleetId], a = A[armyId];
  if (!f || !a) return [];
  const out = [...detach(A, fleetId), ...detach(A, armyId)];
  f.linked = armyId; a.linked = fleetId;
  return [...out, fleetId, armyId];
}
// The unit a split-off part comes from: same owner, field and unit type (a fleet and an army may share the field).
// The engine names it (e.split_from); older recorded turns do not: then the best guess is an unlinked unit that has enough divisions.
export function pickSource(A, e, def) {
  if (e.split_from && A[e.split_from]) return A[e.split_from];
  const c = Object.values(A).filter(a => a.id !== e.army && a.owner === e.player && same(a.field, e.from) && unitOf(a, def) === e.unit);
  return c.find(a => !a.linked && a.divisions > e.count) || c.find(a => !a.linked) || c[0] || null;
}
// Before a 'move' is animated: a unit that moves alone leaves its link, a partial move splits a new unit off (engine: split_off, which
// ends the link). Returns { touched: ids to redraw first, whole: the unit moves as a whole }.
export function prepareMove(A, e, def) {
  const touched = [];
  if (!e.with && A[e.army] && A[e.army].linked) touched.push(...detach(A, e.army));
  const whole = !!A[e.army] && same(A[e.army].field, e.from);
  if (!whole) {
    const src = pickSource(A, e, def);
    A[e.army] = { ...(src || { owner: e.player, forced_march: false, unit: e.unit }), id: e.army, field: [...e.from], divisions: e.count, fresh: 0 };
    delete A[e.army].linked;
    if (src) {
      touched.push(...detach(A, src.id));
      src.divisions -= e.count; src.fresh = Math.min(src.fresh || 0, src.divisions);
      touched.push(src.id);
    }
  }
  return { touched, whole };
}
// After the animation: mover and the partner that sailed along stand on the target field.
export function finishMove(A, e) {
  if (A[e.army]) A[e.army].field = [...e.to];
  if (e.with && A[e.with]) A[e.with].field = [...e.to];
}
// ---- duel: in the summary fighting units share the field side by side (a transient `duel` -1 / 1 on a unit = left / right half) ----
// The 'fight' event of the field e.to that follows move e (before the next move), or null.
export function fightAfter(events, e) {
  for (let i = events.indexOf(e) + 1; i > 0 && i < events.length; i++) {
    const x = events[i];
    if (x.kind === 'fight' && same(x.field, e.to)) return x;
    if (x.kind === 'move') return null;
  }
  return null;
}
// Who fights in fight event f after move e: unit ids on the board. Older recorded turns have no attacker_units / defender_units.
export function duelUnits(A, e, f) {
  const ids = Object.keys(f.losses || {}).filter(i => A[i]), rec = l => (l || []).map(u => u.army);
  const atk = new Set(f.attacker_units ? rec(f.attacker_units) : ids.filter(i => A[i].owner === f.attacker));
  atk.add(e.army); if (e.with) atk.add(e.with);
  const def = new Set(f.defender_units ? rec(f.defender_units) : ids);
  return { atk: [...atk].filter(i => A[i]), def: [...def].filter(i => A[i] && !atk.has(i) && same(A[i].field, f.field)) };
}
// After the fight: does the surviving attacker keep the field? Only if it won and nobody else holds it (else it goes back, G59).
// The group's snap tells the truth; a conquest (attempt) on the field means it stayed.
export function attackerStays(A, g, f, id) {
  if (f.winner !== f.attacker) return false;
  if (g.events.some(x => (x.kind === 'conquest' || x.kind === 'conquest_failed') && x.player === f.attacker && same(x.field, f.field))) return true;
  const s = g.snap && g.snap.armies[id];
  if (s) return same(s.field, f.field);
  return !Object.values(A).some(u => u.owner !== f.attacker && same(u.field, f.field));
}
export const clearDuel = A => { for (const u of Object.values(A)) delete u.duel; };
// After a unit's number changed: what to draw / remove. A unit without divisions is gone and frees its partner (engine: lose_divisions).
export function settle(A, id) {
  const u = A[id];
  if (u && u.divisions > 0) return { draw: u.linked && A[u.linked] ? [id, u.linked] : [id], gone: [] };
  const draw = [];
  if (u) { draw.push(...detach(A, id).filter(x => x !== id)); delete A[id]; }
  return { draw, gone: [id] };
}
// 'merge' event: unit e.army joins e.into; its partner (if any) is linked to the survivor unless that one has a partner already.
export function merge(A, e) {
  const m = A[e.army], into = A[e.into];
  if (!m || !into) return { draw: [], gone: [] };
  const partner = m.linked && A[m.linked] ? A[m.linked] : null;
  into.divisions += m.divisions;
  detach(A, m.id); delete A[e.army];
  const draw = [e.into];
  if (partner) { draw.push(partner.id); if (!into.linked) { into.linked = partner.id; partner.linked = into.id; } }
  return { draw, gone: [e.army] };
}
