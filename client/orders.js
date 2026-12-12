// Own order list: budget, validation helpers, undo stack and saving. The server stays the judge:
// after every PUT an order that just got an error is taken out again and the German text is shown.
import { api } from './api.js';
import { ctx, rules, P, tokenAt, movable, pName, isFleet, isSea, unitsAt } from './ctx.js';
import { key } from './hex.js';

export const book = { list: [], errors: [], breakdown: null };   // breakdown: gold ledger of the list (server: engine.gold_breakdown)
let undo = [], inflight = 0, seq = 0, check = null;
let hooks = { onChange() {}, toast() {} };

export const init = h => { hooks = h; };
export function fromServer(list, errors, breakdown) { if (!inflight) { book.list = list; book.errors = errors; book.breakdown = breakdown || null; } }
export function newTurn() { undo = []; check = null; }

// ---------- derived numbers (everything from state.rules / my_gold; there is no recruitment limit) ----------
export function budget() {
  const r = rules(), G = ctx.G, debt = r.allow_spending_into_debt;
  let recruits = 0, ships = 0, sent = 0;
  for (const o of book.list) {
    if (o.type === 'recruit') recruits += o.count; else if (o.type === 'build_ship') ships += o.count; else if (o.type === 'send_gold') sent += o.amount;
    else if (o.type === 'buy') sent += (offerFor(o.province) || { price: 0 }).price;   // bought provinces are paid like sent gold
  }
  const gold = G.my_gold - recruits * r.division_cost - ships * r.ship_cost - sent;
  return {
    gold, recruits: recruits + ships,
    canRecruit: debt ? Infinity : Math.floor(Math.max(0, gold) / r.division_cost),
    canBuild: debt ? Infinity : Math.floor(Math.max(0, gold) / r.ship_cost),
    canSend: debt ? Infinity : Math.floor(Math.max(0, gold)),
  };
}
const sum = (type, army, f = 'count') => book.list.reduce((s, o) => s + (o.type === type && o.army === army ? o[f] : 0), 0);
// Observers read foreign order lists: withList(list, fn) makes the helpers below (moveOf, fmOn, partnerOf, halted, marching,
// rangeOf, describe ...) look at that list instead of the own one while fn runs.
let scope = null;
const cur = () => scope || book.list;
export function withList(list, fn) { scope = list; try { return fn(); } finally { scope = null; } }
export const moveOf = id => cur().find(o => o.type === 'move' && o.army === id);
export const fmOn = a => { let on = a.forced_march; for (const o of cur()) if (o.type === 'forced_march' && o.army === a.id) on = o.on; return on; };
// linked partner after this turn's link / unlink orders
export function partnerOf(a) {
  let id = a.linked || null;
  for (const o of cur()) {
    if (o.type === 'link') { if (o.fleet === a.id) id = o.army; else if (o.army === a.id) id = o.fleet; else if (id === o.fleet || id === o.army) id = null; }
    if (o.type === 'unlink' && (o.army === a.id || o.army === id)) id = null;
  }
  return id ? ctx.G.armies[id] || null : null;
}
// a linked pair moves together; only an army that lands moves alone (engine: moves_as_group)
export const groupMove = (a, path) => !!partnerOf(a) && (isFleet(a) || (path && path.length > 0 && isSea(path[0])));
// fields per turn where the unit stands (engine: turn_range)
export function rangeOf(a, group = false) {
  const r = rules();
  if (group) return r.fleet_linked_move_range;
  if (isFleet(a)) return r.fleet_move_range;
  if (isSea(a.field)) return r.transport_move_range;
  return fmOn(a) ? r.forced_march_range : r.move_range;
}
// path steps done this turn: range, and putting to sea or landing ends the move (engine: this_turn)
export function thisTurn(a, path) {
  const sea = isSea(a.field), n = Math.min(path.length, rangeOf(a, groupMove(a, path)));
  for (let i = 0; i < n; i++) if (isSea(path[i]) !== sea) return i + 1;
  return n;
}
// several moves may split one army (G56); together they use at most its movable divisions
// a linked pair moves as one: a group move order of either unit (the fleet's, or the army's when it stays at sea) uses up both
const groupMoved = a => { const p = partnerOf(a); return !!p && book.list.some(o => o.type === 'move' && (o.army === a.id || o.army === p.id) && ctx.G.armies[o.army] && groupMove(ctx.G.armies[o.army], o.path)); };
export const movableLeft = a => a.ghost || groupMoved(a) ? 0 : Math.max(0, movable(a) + incoming(a) - sum('disband', a.id) - sum('move', a.id));
export const disbandMax = a => a.virtual ? 0 : Math.max(0, a.divisions - sum('disband', a.id) - sum('move', a.id));
// units of this unit on the field that this turn's valid recruit / build orders add (they may move at once: recruits_can_move_same_turn)
export function incoming(a) {
  if (!rules().recruits_can_move_same_turn || a.virtual) return 0;
  return pendingNew(a.field, isFleet(a) ? 'build_ship' : 'recruit');
}
const pendingNew = (f, type) => book.list.reduce((n, o, i) => n + (o.type === type && o.field[0] === f[0] && o.field[1] === f[1] && !(book.errors[i] || []).length ? o.count : 0), 0);
export const totalOf = a => a.divisions + incoming(a);
// Units that will exist after the recruit / build orders and have no unit of their type on the field yet: stand-ins in the
// field index so they can be selected and ordered to move (their id is '@c,r', which the server accepts in move orders).
export function syncVirtual() {
  for (const list of ctx.armyIdx.values()) for (let i = list.length - 1; i >= 0; i--) if (list[i].virtual) list.splice(i, 1);
  if (!ctx.G || !ctx.G.me || !rules().recruits_can_move_same_turn) return;
  const fields = new Map();
  book.list.forEach((o, i) => {
    if ((o.type === 'recruit' || o.type === 'build_ship') && !(book.errors[i] || []).length) fields.set(`${o.type}|${key(o.field)}`, [o.type, o.field]);
  });
  for (const [type, f] of fields.values()) {
    const fleet = type === 'build_ship', unit = rules()[fleet ? 'sea_unit' : 'land_unit'];
    if (unitsAt(f).some(u => u.owner === ctx.G.me && (u.unit || rules().land_unit) === unit)) continue;   // a real unit takes them (incoming)
    const n = pendingNew(f, type), k = key(f);
    if (!ctx.armyIdx.has(k)) ctx.armyIdx.set(k, []);
    ctx.armyIdx.get(k).push({ id: `@${f[0]},${f[1]}`, owner: ctx.G.me, field: [f[0], f[1]], divisions: n, fresh: n, forced_march: false, unit, virtual: true });
    ctx.armyIdx.get(k).sort((x, y) => isFleet(y) - isFleet(x));
  }
}
export const halted = a => cur().some(o => o.type === 'halt' && o.army === a.id);
// standing march (army.route from the server) still in force next turn: not replaced by a new move, not halted
export const marching = a => !!(a.route && a.route.length) && !moveOf(a.id) && !halted(a);
export const roundsLeft = a => Math.ceil(a.route.length / rangeOf(a));
export const hasOrder = a => book.list.some(o => o.army === a.id);
export const gifted = prov => book.list.some(o => o.type === 'give_province' && o.province === prov);
export const offered = prov => book.list.some(o => o.type === 'offer_sale' && o.province === prov);
// diplomacy: the offer / invitation made to me last turn (server view), and my pending order of a kind
export const offerFor = prov => ((ctx.G.offers || {}).incoming || []).find(o => o.province === prov) || null;
export const pendingOrder = (type, pred = () => true) => book.list.find(o => o.type === type && pred(o)) || null;
const SINGLE = { no_attack: o => o.to, invite: o => o.to, accept: () => '', leave: () => '', offer_sale: o => o.province, buy: o => o.province };

// ---------- changing the list ----------
function commit(mutate) {   // mutate() may return the order the server should vet
  undo.push(JSON.stringify(book.list)); if (undo.length > 50) undo.shift();
  check = mutate() || null;
  hooks.onChange(); save();
}
export function add(o) {
  const L = book.list;
  const merge = (type, same) => L.find(x => x.type === type && same(x));
  commit(() => {
    if (SINGLE[o.type]) book.list = book.list.filter(x => !(x.type === o.type && SINGLE[o.type](x) === SINGLE[o.type](o)));   // a new one replaces the old
    const m = o.type === 'move' ? merge('move', x => x.army === o.army && JSON.stringify(x.path) === JSON.stringify(o.path))
      : o.type === 'recruit' || o.type === 'build_ship' ? merge(o.type, x => x.field[0] === o.field[0] && x.field[1] === o.field[1])
      : o.type === 'disband' ? merge('disband', x => x.army === o.army)
      : o.type === 'send_gold' ? merge('send_gold', x => x.to === o.to) : null;
    if (m) { if (o.type === 'send_gold') m.amount += o.amount; else m.count += o.count; return m; }
    if (o.type === 'link' || o.type === 'unlink') {
      // linking or unlinking cancels every active march of both units (this turn's moves and standing routes) and a pending
      // opposite order of the pair; if that brings the pair back to its real state, no order is needed at all
      const self = ctx.G.armies[o.type === 'link' ? o.fleet : o.army], p = o.type === 'unlink' && self ? partnerOf(self) : null;
      const ids = o.type === 'link' ? [o.fleet, o.army] : [o.army, p && p.id].filter(Boolean);
      book.list = book.list.filter(x => !((x.type === 'link' || x.type === 'unlink') && [x.fleet, x.army].some(id => ids.includes(id))));
      for (const id of ids) dropMarches(id);
      const real = self && (o.type === 'link' ? self.linked === o.army : !self.linked);
      if (real) return null;
    }
    book.list.push(o);
    return o;
  });
}
// Takes one unit back from the recruit / build order on a field (the order goes when it reaches 0). Returns false if there is none.
export function removeOne(type, field) {
  const o = book.list.find(x => x.type === type && x.field[0] === field[0] && x.field[1] === field[1]);
  if (!o) return false;
  commit(() => { if (o.count > 1) o.count -= 1; else book.list.splice(book.list.indexOf(o), 1); });
  return true;
}
// Takes back the last move order of a unit (or of its linked partner, which moves with it). Returns false if there is none.
export function removeLastMove(a) {
  if (a.ghost) {   // the split-off part of a planned move: takes back that move
    const o = a.orders[a.orders.length - 1], i = book.list.indexOf(o);
    if (i < 0) return false;
    commit(() => { book.list.splice(i, 1); }); return true;
  }
  const p = partnerOf(a), ids = [a.id, p && p.id];
  for (let i = book.list.length - 1; i >= 0; i--) {
    if (book.list[i].type === 'move' && ids.includes(book.list[i].army)) { commit(() => { book.list.splice(i, 1); }); return true; }
  }
  return false;
}
export function removeAt(i) {
  if (!(i >= 0 && i < book.list.length)) return;
  commit(() => {
    const [o] = book.list.splice(i, 1);
    if (o.type !== 'link' && o.type !== 'unlink') return;
    // taking a link / unlink order back changes the pair again: their marches go too (like when it was added)
    const self = ctx.G.armies[o.type === 'link' ? o.fleet : o.army], p = self && o.type === 'unlink' ? ctx.G.armies[self.linked] : null;
    for (const id of o.type === 'link' ? [o.fleet, o.army] : [o.army, p && p.id].filter(Boolean)) dropMarches(id);
  });
}
// every active march of a unit goes: this turn's move orders, and a standing route gets a halt
function dropMarches(id) {
  book.list = book.list.filter(x => !(x.type === 'move' && x.army === id));
  const u = ctx.G.armies[id];
  if (u && u.route && u.route.length && !halted(u)) book.list.push({ type: 'halt', army: id });
}
export function setForcedMarch(a, on) {
  let dropped = 0;
  commit(() => {
    book.list = book.list.filter(o => !(o.type === 'forced_march' && o.army === a.id));
    if (on !== a.forced_march) book.list.push({ type: 'forced_march', army: a.id, on });
    const r = on ? rules().forced_march_range : rules().move_range;
    if (!rules().standing_marches) book.list = book.list.filter(o => !(o.type === 'move' && o.army === a.id && o.path.length > r && ++dropped));
  });
  if (dropped) hooks.toast('Der Zugbefehl war für diese Reichweite zu lang und wurde entfernt.');
}
export function undoLast() {
  if (!undo.length) return false;
  book.list = JSON.parse(undo.pop()); check = null;
  hooks.onChange(); save();
  return true;
}

async function save() {
  const n = ++seq; inflight++;
  try {
    const r = await api.putOrders(ctx.gid, ctx.token, book.list);
    if (n !== seq) return;
    book.errors = r.errors || [];
    if (r.gold_breakdown) book.breakdown = r.gold_breakdown;
    const chk = check; check = null;
    const i = chk ? book.list.indexOf(chk) : -1;
    if (i >= 0 && (book.errors[i] || []).length) {
      hooks.toast(book.errors[i].join(' '));
      book.list = JSON.parse(undo.pop()); book.errors = [];
      hooks.onChange(); save();
      return;
    }
    hooks.onChange();
  } catch (e) { hooks.toast('Befehle nicht gespeichert: ' + e.message); }
  finally { inflight--; }
}

// ---------- German one-liner per order (order list) ----------
export function describe(o) {
  const army = o.army && ctx.G.armies[o.army];
  const pn = f => { const p = P()[tokenAt(f)]; return p ? p.name : isSea(f) ? 'Meer' : 'Feld'; };
  switch (o.type) {
    case 'move': {
      const ref = /^@(\d+),(\d+)$/.exec(o.army || '');
      if (ref && !army) {   // units that are recruited / built this turn
        const f = [+ref[1], +ref[2]];
        return `Zug: ${o.count} ${isSea(f) ? 'Schiffe' : 'Div.'} von ${pn(f)} nach ${pn(o.path[o.path.length - 1] || f)} (neu)`;
      }
      if (!army) return 'Zug';
      const r = rangeOf(army, groupMove(army, o.path)), what = isFleet(army) ? 'Schiffe' : 'Div.';
      return `Zug: ${o.count} ${what} von ${pn(army.field)} nach ${pn(o.path[o.path.length - 1] || army.field)}${o.path.length > r ? ` (ca. ${Math.ceil(o.path.length / r)} Runden)` : ''}`;
    }
    case 'build_ship': return `Schiffe bauen: +${o.count} bei ${pn(o.field)}`;
    case 'link': return `Flotte und Armee bei ${army ? pn(army.field) : pn((ctx.G.armies[o.fleet] || {}).field || [0, 0])} verbinden`;
    case 'unlink': return `Verbindung bei ${army ? pn(army.field) : o.army} lösen`;
    case 'halt': return `Halt: Armee in ${army ? pn(army.field) : o.army} bleibt stehen`;
    case 'recruit': return `Rekrutieren: +${o.count} in ${pn(o.field)}`;
    case 'disband': return `Abrüsten: −${o.count} in ${army ? pn(army.field) : o.army}`;
    case 'forced_march': return `Gewaltmarsch ${o.on ? 'an' : 'aus'} (${army ? pn(army.field) : o.army})`;
    case 'send_gold': return `${o.amount} Gold an ${pName(o.to)}`;
    case 'give_province': return `Provinz ${(P()[o.province] || {}).name || o.province} an ${pName(o.to)}`;
    case 'no_attack': return o.on ? `Nicht angreifen: ${pName(o.to)}` : `Angriffsverzicht gegenüber ${pName(o.to)} zurücknehmen`;
    case 'invite': return `Bündnis anbieten: ${pName(o.to)}`;
    case 'accept': return `Bündnis annehmen: ${pName(o.from)}`;
    case 'leave': return 'Aus dem Bündnis austreten';
    case 'offer_sale': return `Provinz ${(P()[o.province] || {}).name || o.province} verkaufen an ${pName(o.to)} für ${o.price} Gold`;
    case 'buy': { const sale = offerFor(o.province); return `Provinz ${(P()[o.province] || {}).name || o.province} kaufen${sale ? ` von ${pName(sale.from)} für ${sale.price} Gold` : ''}`; }
  }
  return o.type;
}
