// Diplomacy chat (IMPLEMENTATION.md 3.4): one window per channel, docked along the bottom edge of the map like web chats.
// A window is a minimized tab (default) or open; several can be open at once; the tabs can be reordered by drag and drop,
// the public channel stays leftmost. Order and open state are remembered per viewer (localStorage).
// Marks are drawn through render.js showMarks(); state comes from ctx.G.chat (server view).
import * as R from './render.js';
import * as O from './orders.js';
import { api } from './api.js';
import { $, esc, same, ctx, P, pName, fieldName } from './ctx.js';

let hooks = { toast() {}, poll() {} };
let cur = 'all', pin = false, lastId = null;           // cur = the channel whose composer is active (marks, pin mode)
let order = ['all'], open = new Set();                 // dock order (public channel first) and channels whose window is open
const drafts = {};                                     // channel -> { marks } (the text lives in the window's textarea)
const wins = new Map();                                // channel -> window parts
let dock = null, hoverId = null, flashT = null, toastT = null, dragCh = null;

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
};
const seenKey = () => 'dipl-chat-seen-' + ctx.gid;
const uiKey = () => 'dipl-chat-ui-' + ctx.gid;
const seen = () => store.get(seenKey(), {});
const msgs = () => (ctx.G && ctx.G.chat) || [];
const others = () => ctx.G.me ? Object.keys(ctx.G.players).filter(p => p !== ctx.G.me) : [];   // spectators read the public channel only
const chanOf = m => m.to == null ? 'all' : (m.from === ctx.G.me ? m.to : m.from);
const inChan = ch => msgs().filter(m => chanOf(m) === ch);
const draft = ch => drafts[ch] || (drafts[ch] = { marks: [] });
const chName = ch => ch === 'all' ? 'Alle' : pName(ch);
const unread = ch => { const s = seen()[ch] || 0; return inChan(ch).filter(m => m.from !== ctx.G.me && m.id > s).length; };
const isField = (m, f) => m.kind === 'field' && same(m.f, f);
const saveUi = () => store.set(uiKey(), { order, open: [...open] });

export function init(h) {
  hooks = h;
  dock = $('chat');
  const u = store.get(uiKey(), {});
  order = Array.isArray(u.order) ? u.order : ['all'];
  open = new Set(Array.isArray(u.open) ? u.open : []);
  dock.addEventListener('dragover', e => { if (dragCh && !e.target.closest('.cwin')) e.preventDefault(); });
  dock.addEventListener('drop', e => { if (dragCh && !e.target.closest('.cwin')) { e.preventDefault(); moveChan(dragCh, null); } });
  document.addEventListener('click', e => { if (!e.target.closest('.chat-pop,.cshare')) for (const w of wins.values()) w.pop.hidden = true; });
}

// ---------- windows ----------
function makeWin(ch) {
  const root = document.createElement('section');
  root.className = 'cwin' + (ch === 'all' ? ' all' : '');
  root.dataset.ch = ch;
  root.innerHTML =
    `<div class="chead" role="button" tabindex="0"${ch === 'all' ? '' : ' draggable="true" title="Klicken zum Öffnen/Schließen · ziehen zum Umsortieren"'}>` +
    `<span class="cname"></span><b class="cbadge" hidden></b><span class="cclose" title="Minimieren">▾</span></div>` +
    `<div class="cbody"><div class="cmsgs"></div><div class="ccomp"><div class="cmarks"></div>` +
    `<div class="chat-ac" hidden></div>` +
    `<textarea class="ctext" rows="2" placeholder="Nachricht … (# = Provinz, Alt+Klick = Feld markieren)"></textarea>` +
    `<div class="chat-row"><button type="button" class="cpin" title="Felder auf der Karte markieren (Alt+Klick)">📍</button>` +
    `<button type="button" class="cshare">Zug teilen</button><span class="chat-sp"></span>` +
    `<button type="button" class="csend primary">Senden</button></div>` +
    `<div class="chat-pop" hidden></div></div></div>`;
  const q = s => root.querySelector(s);
  const w = { ch, root, head: q('.chead'), name: q('.cname'), badge: q('.cbadge'), msgs: q('.cmsgs'), comp: q('.ccomp'),
    marks: q('.cmarks'), ac: q('.chat-ac'), text: q('.ctext'), pin: q('.cpin'), share: q('.cshare'), send: q('.csend'),
    pop: q('.chat-pop'), sig: '', acList: [], acIdx: 0 };

  w.head.onclick = () => toggleWin(ch);
  w.head.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === w.head) { e.preventDefault(); toggleWin(ch); } };
  root.addEventListener('focusin', () => setActive(ch));
  root.addEventListener('mousedown', () => setActive(ch));
  // drag & drop: the public window never moves and nothing can be dropped in front of it
  w.head.addEventListener('dragstart', e => {
    dragCh = ch; e.dataTransfer.setData('text/plain', ch); e.dataTransfer.effectAllowed = 'move'; root.classList.add('dragging');
  });
  w.head.addEventListener('dragend', () => { dragCh = null; root.classList.remove('dragging'); clearDrops(); });
  root.addEventListener('dragover', e => {
    if (!dragCh || dragCh === ch) return;
    e.preventDefault();
    const r = root.getBoundingClientRect(), after = ch === 'all' || e.clientX > r.left + r.width / 2;
    clearDrops(); root.classList.add(after ? 'drop-after' : 'drop-before');
  });
  root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop-before', 'drop-after'); });
  root.addEventListener('drop', e => {
    if (!dragCh || dragCh === ch) return;
    e.preventDefault();
    moveChan(dragCh, ch, root.classList.contains('drop-after'));
    clearDrops();
  });

  w.msgs.onmouseover = e => {
    const m = e.target.closest('.cm'), id = m ? +m.dataset.id : null;
    if (id === hoverId) return;
    hoverId = id; R.showMarks(id == null ? [] : (msgs().find(x => x.id === id) || {}).marks, 'chat');
  };
  w.msgs.onmouseleave = () => { hoverId = null; R.showMarks([], 'chat'); };
  w.msgs.onclick = e => {
    const c = e.target.closest('[data-mi]'); if (!c) return;
    const m = msgs().find(x => x.id === +c.dataset.id), mk = m && m.marks[+c.dataset.mi];
    if (!mk) return;
    R.panTo(mk.kind === 'field' ? mk.f : mk.path[mk.path.length - 1]);
    flash([mk], 2000);
  };
  w.marks.onclick = e => { const a = e.target.closest('[data-rm]'); if (a) { draft(ch).marks.splice(+a.dataset.rm, 1); drawDraft(ch); } };
  w.pin.onclick = () => { setActive(ch); setPin(!pin); };
  w.share.onclick = () => toggleShare(w);
  w.pop.onclick = e => onPop(w, e);
  w.send.onclick = () => send(w);
  w.text.oninput = () => onInput(w);
  w.text.onkeydown = e => onKeyDown(w, e);
  w.ac.onmousedown = e => { const b = e.target.closest('[data-tok]'); if (b) { e.preventDefault(); pickProvince(w, b.dataset.tok); } };
  return w;
}

function clearDrops() { for (const w of wins.values()) w.root.classList.remove('drop-before', 'drop-after'); }

// Move channel `src` before/after `target` (null = to the end). Position 0 belongs to the public channel.
function moveChan(src, target, after = true) {
  if (src === 'all') return;
  order = order.filter(c => c !== src);
  let i = target == null ? order.length : order.indexOf(target) + (after ? 1 : 0);
  i = Math.max(1, i);
  order.splice(i, 0, src);
  saveUi(); syncDom();
}

// Channels follow the players: public first, then the saved order, newcomers at the end; windows are created lazily.
function syncChannels() {
  const chans = ['all', ...others()];
  order = ['all', ...order.filter(c => c !== 'all' && chans.includes(c)), ...chans.filter(c => c !== 'all' && !order.includes(c))];
  for (const c of [...open]) if (!chans.includes(c)) open.delete(c);
  for (const [c, w] of wins) if (!chans.includes(c)) { w.root.remove(); wins.delete(c); }
  for (const c of chans) if (!wins.has(c)) wins.set(c, makeWin(c));
  if (!chans.includes(cur)) cur = 'all';
  syncDom();
}
function syncDom() {
  const want = order.map(c => wins.get(c).root), have = [...dock.children].filter(n => n.classList.contains('cwin'));
  if (want.length === have.length && want.every((n, i) => n === have[i])) return;
  want.forEach(n => dock.appendChild(n));
}

function toggleWin(ch) {
  if (open.has(ch)) {
    open.delete(ch); saveUi();
    if (cur === ch) { setPin(false); R.showMarks([], 'chat-draft'); }
    renderAll();
  } else openChannel(ch);
}

function setActive(ch) {
  if (cur === ch) return;
  const wasPinning = pin;
  cur = ch;
  if (wasPinning) setPin(false);   // pin mode belongs to one composer
  R.showMarks(open.has(cur) ? draft(cur).marks : [], 'chat-draft');
}

// ---------- hooks used by game.js / input.js ----------
export const pinning = () => pin;
export function cancelPin() { if (!pin) return false; setPin(false); return true; }
export function toggleMark(f) {
  if (!ctx.G || !ctx.G.me || !dock) return;
  if (!open.has(cur)) { open.add(cur); saveUi(); markSeen(cur); renderAll(); }
  const d = draft(cur), i = d.marks.findIndex(m => isField(m, f));
  if (i >= 0) d.marks.splice(i, 1); else d.marks.push({ kind: 'field', f: [f[0], f[1]] });
  drawDraft(cur);
}
export function openChannel(ch, field) {
  if (!dock || !ctx.G) return;
  if (ch !== 'all' && !(ctx.G.players[ch] && ch !== ctx.G.me)) ch = 'all';
  syncChannels();
  open.add(ch); saveUi();
  setActive(ch);
  if (field && !draft(ch).marks.some(m => isField(m, field))) draft(ch).marks.push({ kind: 'field', f: [field[0], field[1]] });
  markSeen(ch); renderAll(); drawDraft(ch);
  const w = wins.get(ch);
  if (w && !w.comp.hidden) w.text.focus();
}
export function focusInput() { openChannel(cur); }

// ---------- state update (called after every new server state) ----------
export function update() {
  if (!dock) return;
  const G = ctx.G, L = msgs(), top = L.length ? L[L.length - 1].id : 0;
  syncChannels();
  if (lastId === null) lastId = top;    // everything present at page load counts as already seen
  else if (top > lastId) {
    const fresh = L.filter(m => m.id > lastId && m.from !== G.me);
    lastId = top;
    const marks = fresh.flatMap(m => m.marks);
    if (marks.length) flash(marks, 4000);
    const closed = fresh.filter(m => !open.has(chanOf(m)));
    if (closed.length) notify(closed[closed.length - 1]);
  }
  for (const ch of open) markSeen(ch);
  renderAll();
}
function markSeen(ch) {
  if (!ctx.G || !open.has(ch)) return;
  const L = inChan(ch); if (!L.length) return;
  const s = seen();
  if ((s[ch] || 0) < L[L.length - 1].id) { s[ch] = L[L.length - 1].id; store.set(seenKey(), s); }
}
function flash(marks, ms) {
  R.showMarks(marks, 'chat-flash');
  clearTimeout(flashT); flashT = setTimeout(() => R.showMarks([], 'chat-flash'), ms);
}
function notify(m) {
  let t = $('chat-toast');
  if (!t) { t = document.createElement('div'); t.id = 'chat-toast'; document.body.appendChild(t); }
  const ch = chanOf(m);
  t.textContent = '✉ Nachricht von ' + pName(m.from) + (ch === 'all' ? ' (Alle)' : ''); t.hidden = false;
  t.onclick = () => { t.hidden = true; openChannel(ch); };
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 6000);
}

// ---------- rendering ----------
function renderAll() { for (const w of wins.values()) renderWin(w); }
function renderWin(w) {
  const G = ctx.G, ch = w.ch, isOpen = open.has(ch), n = unread(ch);
  w.root.classList.toggle('open', isOpen);
  w.root.classList.toggle('unread', !isOpen && n > 0);
  w.head.setAttribute('aria-expanded', String(isOpen));
  w.name.innerHTML = (ch === 'all' ? '' : `<i class="cdot" style="background:${R.colorOf(ch)}"></i>`) + esc(chName(ch));
  w.badge.textContent = n; w.badge.hidden = isOpen || !n;
  w.comp.hidden = !G.me;
  w.pin.classList.toggle('on', pin && ch === cur);
  if (!isOpen) return;
  const L = inChan(ch), s = ch + ':' + L.length + ':' + (L.length ? L[L.length - 1].id : 0) + ':' + G.me;
  if (s === w.sig) return;
  const box = w.msgs, atEnd = !w.sig || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  w.sig = s;
  box.innerHTML = L.length ? L.map(msgHtml).join('')
    : `<p class="cempty">${ch === 'all' ? 'Öffentlicher Kanal – alle lesen mit.' : 'Privat zwischen dir und ' + esc(pName(ch)) + '.'}</p>`;
  if (atEnd) box.scrollTop = box.scrollHeight;
}
function markLabel(mk) {
  if (mk.kind === 'field') return '📍 ' + fieldName(mk.f);
  const p = mk.path; return '➜ ' + fieldName(p[0]) + ' → ' + fieldName(p[p.length - 1]);
}
function msgHtml(m) {
  const me = m.from === ctx.G.me;
  return `<div class="cm${me ? ' me' : ''}" data-id="${m.id}"><div class="ch"><b style="color:${R.colorOf(m.from)}">${me ? 'Du' : esc(pName(m.from))}</b> <small>R${m.turn}</small></div>` +
    (m.text ? `<div class="ct">${esc(m.text)}</div>` : '') +
    (m.marks.length ? `<div class="cchips">${m.marks.map((mk, i) => `<span class="cchip" data-id="${m.id}" data-mi="${i}">${esc(markLabel(mk))}</span>`).join('')}</div>` : '') + '</div>';
}
function drawDraft(ch) {
  const w = wins.get(ch); if (!w) return;
  const d = draft(ch);
  w.marks.innerHTML = d.marks.map((mk, i) => `<span class="cchip">${esc(markLabel(mk))} <a data-rm="${i}" title="Entfernen">✕</a></span>`).join('');
  if (ch === cur) R.showMarks(open.has(ch) ? d.marks : [], 'chat-draft');
}
function setPin(on) {
  pin = on; $('map').classList.toggle('picking', on);
  if (on && !open.has(cur)) { open.add(cur); saveUi(); markSeen(cur); renderAll(); }
  for (const w of wins.values()) w.pin.classList.toggle('on', on && w.ch === cur);
}

// ---------- share own moves ----------
function toggleShare(w) {
  if (!w.pop.hidden) { w.pop.hidden = true; return; }
  const moves = O.book.list.filter(o => o.type === 'move'), armies = Object.values(ctx.G.armies);
  w.pop.innerHTML = moves.length
    ? `<button type="button" data-all="1">Alle ${moves.length} Züge</button>` + moves.map((o, i) => {
      const a = armies.find(x => x.id === o.army);
      return a ? `<button type="button" data-mv="${i}">${esc(o.army)}: ${esc(fieldName(a.field))} → ${esc(fieldName(o.path[o.path.length - 1]))} <small>(${o.count} Div.)</small></button>` : '';
    }).join('')
    : '<span class="cempty">Keine Zugbefehle vorhanden.</span>';
  w.pop.hidden = false;
}
function onPop(w, e) {
  const b = e.target.closest('button'); if (!b) return;
  const moves = O.book.list.filter(o => o.type === 'move'), armies = Object.values(ctx.G.armies);
  for (const o of b.dataset.all ? moves : [moves[+b.dataset.mv]]) {
    const a = o && armies.find(x => x.id === o.army);
    if (a && o.path && o.path.length) draft(w.ch).marks.push({ kind: 'arrow', path: [[...a.field], ...o.path.map(f => [...f])] });
  }
  w.pop.hidden = true; drawDraft(w.ch);
}

// ---------- composer ----------
function onInput(w) {
  const t = w.text, before = t.value.slice(0, t.selectionStart), m = /#([\p{L}\-]*)$/u.exec(before);
  if (!m) { closeAc(w); return; }
  const q = m[1].toLowerCase(), st = p => p.name.toLowerCase().startsWith(q) ? 0 : 1;
  w.acList = Object.entries(P()).filter(([, p]) => p.name.toLowerCase().includes(q))
    .sort((a, b) => st(a[1]) - st(b[1]) || a[1].name.localeCompare(b[1].name))
    .slice(0, 6).map(([tok, p]) => ({ tok, name: p.name }));
  w.acIdx = 0; renderAc(w);
}
function renderAc(w) {
  w.ac.hidden = !w.acList.length;
  w.ac.innerHTML = w.acList.map((a, i) => `<button type="button" class="${i === w.acIdx ? 'on' : ''}" data-tok="${esc(a.tok)}">#${esc(a.name)}</button>`).join('');
}
const closeAc = w => { w.acList = []; w.ac.hidden = true; };
function pickProvince(w, tok) {
  const p = P()[tok], t = w.text, pos = t.selectionStart;
  const before = t.value.slice(0, pos).replace(/#[\p{L}\-]*$/u, ''), after = t.value.slice(pos);
  t.value = before + p.name + ' ' + after; t.selectionStart = t.selectionEnd = before.length + p.name.length + 1;
  const d = draft(w.ch);
  if (p.capital && !d.marks.some(m => isField(m, p.capital))) d.marks.push({ kind: 'field', f: [...p.capital] });
  closeAc(w); drawDraft(w.ch); t.focus();
}
function onKeyDown(w, e) {
  if (!w.ac.hidden) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); w.acIdx = (w.acIdx + (e.key === 'ArrowDown' ? 1 : w.acList.length - 1)) % w.acList.length; renderAc(w); return; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickProvince(w, w.acList[w.acIdx].tok); return; }
    if (e.key === 'Escape') { e.preventDefault(); closeAc(w); return; }
  }
  if (e.key === 'Escape') { if (pin) setPin(false); else w.text.blur(); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(w); }
}
async function send(w) {
  const ch = w.ch, d = draft(ch), text = w.text.value.trim();
  if (!text && !d.marks.length) return;
  w.send.disabled = true;
  try {
    const r = await api.chat(ctx.gid, ctx.token, { to: ch === 'all' ? null : ch, text, marks: d.marks });
    if (!ctx.G.chat.some(m => m.id === r.message.id)) ctx.G.chat.push(r.message);
    lastId = Math.max(lastId || 0, r.message.id);
    drafts[ch] = { marks: [] };
    w.text.value = ''; drawDraft(ch);
    markSeen(ch); renderAll(); hooks.poll();
  } catch (e) { hooks.toast(e.message); }
  w.send.disabled = false;
}
