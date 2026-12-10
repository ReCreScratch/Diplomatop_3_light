"""Build docs/Regeln.html from RULES.md: every open default gets a checkbox and a comment field.

Run again after changing RULES.md: python tools/make_rules_html.py
Answers live in the reader's browser, keyed by the rule's text: a reworded rule counts as open again.
"""
import hashlib
import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "Regeln.html"

TAG = re.compile(r"\*\[([^\]]+)\]\*")
DEFAULT = re.compile(r"\*\[[^\]]*\bdefault\b[^\]]*\]\*")
LIST = re.compile(r"^( *)(-|\d+\.) (.*)")
# Section 14 entries that are settled or already asked where the rule itself stands.
SKIP_14 = ("First income", "Recruit limit", "Forced march", "`survivor_rounding`", "A blocked move", "Saves from",
           "Unpicked nations", "Pause:", "The reveal", "If everybody", "M7", "G62")

toc, seen, current = [], set(), {"h2": "", "where": ""}


def inline(s):
    codes = []

    def keep(m):
        codes.append(m.group(1))
        return f"\0{len(codes) - 1}\0"

    def tag(m):
        kind = " def" if DEFAULT.match(m.group(0)) else ""
        return f'<span class="tag{kind}">{m.group(1)}</span>'

    s = html.escape(re.sub(r"`([^`]+)`", keep, s), quote=False)
    s = TAG.sub(tag, s)
    s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="../\2">\1</a>', s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"\*([^*\s][^*]*?)\*", r"<i>\1</i>", s)
    return re.sub(r"\0(\d+)\0", lambda m: f"<code>{html.escape(codes[int(m.group(1))])}</code>", s)


def plain(s):
    s = re.sub(r"\s+", " ", re.sub(r"[`*]", "", TAG.sub("", s)))
    return re.sub(r" ([.,;:)])", r"\1", s).strip(" :")


def asks(text):
    """The default statements in one block of rules text: one entry per marker."""
    if not current["h2"]:
        return []
    if current["h2"].startswith("14"):
        row = plain(text)
        return [] if text.startswith(SKIP_14) or "resolved" in text else [row]
    out, pos = [], 0
    for m in DEFAULT.finditer(text):
        before = plain(text[pos:m.start()])
        # the sentence the marker stands in; a marker right after a heading word covers the whole block
        sentence = re.split(r"(?<=[.!?)]) (?=[A-Z])", before)[-1]
        rest = plain(text[m.end():])
        if re.match(r"\)?:", text[m.end():]):   # "Defaults for the details *[default]*: ..." covers what follows
            out.append(f"{sentence}: {rest.lstrip('): ')}")
        else:
            out.append(sentence if len(sentence) > 32 or not rest else plain(text))
        pos = m.end()
    return out


def controls(text):
    out = []
    items = asks(text)
    for label in items:
        key = hashlib.sha1(label.encode()).hexdigest()[:10]
        if key in seen:
            continue
        seen.add(key)
        quote = f"<q>{html.escape(label)}</q>" if len(items) > 1 else ""
        out.append(
            f'<div class="ask" id="d-{key}" data-key="{key}" data-where="{html.escape(current["where"])}" '
            f'data-label="{html.escape(label)}">{quote}<label class="ok"><input type="checkbox"> Passt so</label>'
            f'<textarea rows="1" placeholder="Oder Kommentar: Was soll anders sein?" aria-label="Kommentar"></textarea></div>')
    return "".join(out)


def render_list(items):
    """items: [(indent, ordered, text)] -> nested html list."""
    base, ordered = items[0][0], items[0][1]
    out, i = [], 0
    while i < len(items):
        _, _, text = items[i]
        j = i + 1
        while j < len(items) and items[j][0] > base:
            j += 1
        body = inline(text)
        ask = controls(" ".join([text, *(t for *_, t in items[i + 1:j])]) if text.endswith(":") and DEFAULT.search(text) else text)
        sub = render_list(items[i + 1:j]) if j > i + 1 else ""
        out.append(f"<li>{body}{sub}{ask}</li>")
        i = j
    kind = "ol" if ordered else "ul"
    return f"<{kind}>{''.join(out)}</{kind}>"


def render_table(rows):
    cells = [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows if not re.match(r"^\|[-| ]+\|$", r)]
    out = ['<div class="scroll"><table><thead><tr>', *(f"<th>{inline(c)}</th>" for c in cells[0]), "</tr></thead><tbody>"]
    for row in cells[1:]:
        ask = controls(" – ".join(row))
        out.append(f"<tr>{''.join(f'<td>{inline(c)}</td>' for c in row)}</tr>")
        if ask:
            out.append(f'<tr class="askrow"><td colspan="{len(row)}">{ask}</td></tr>')
    return "".join(out) + "</tbody></table></div>"


def render(md):
    lines, out, i = md.splitlines(), [], 0
    while i < len(lines):
        line = lines[i]
        head = re.match(r"^(#+) (.*)", line)
        if head:
            level, title = len(head.group(1)), head.group(2)
            current["where"] = plain(title)
            if level == 2:
                current["h2"] = title
                toc.append((f"s{len(toc)}", plain(title)))
                out.append(f'<h2 id="{toc[-1][0]}">{inline(title)}</h2>')
            elif level > 2:
                out.append(f"<h{level}>{inline(title)}</h{level}>")
            i += 1
        elif line.startswith("|"):
            j = i
            while j < len(lines) and lines[j].startswith("|"):
                j += 1
            out.append(render_table(lines[i:j]))
            i = j
        elif LIST.match(line):
            items = []
            while i < len(lines) and lines[i].strip():
                m = LIST.match(lines[i])
                if m:
                    items.append([len(m.group(1)), m.group(2) != "-", m.group(3)])
                elif lines[i].startswith(" "):
                    items[-1][2] += " " + lines[i].strip()
                else:
                    break
                i += 1
            out.append(render_list(items))
        elif not line.strip() or line.startswith("---"):
            i += 1
        else:
            text = []
            while i < len(lines) and lines[i].strip() and not re.match(r"^(#|\||---)", lines[i]) and not LIST.match(lines[i]):
                text.append(lines[i])
                i += 1
            text = " ".join(text)
            body, ask = inline(text), "" if current["h2"].startswith("14") else controls(text)
            out.append(f"<p>{body}</p>{ask}")
    return "\n".join(out)


PAGE = r"""<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Diplomatio Regeln</title>
<!-- Erzeugt von tools/make_rules_html.py aus RULES.md, nicht von Hand ändern. -->
<style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0c1a26);--ink:light-dark(#13222e,#e8eff4);--soft:light-dark(#4c5f6d,#a3b5c2);--line:light-dark(#d3dde4,#2a3f50);--tint:light-dark(#eaf2f8,#142a3b);--sea:#0b4f86;--deep:#083a64;--gold:#f5cd5f;--link:light-dark(#0b4f86,#8cc4f0);--good:light-dark(#2c7a3f,#7fd095)}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:84px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,sans-serif}
h1,h2,h3{font-family:Bahnschrift,"DIN Alternate","Segoe UI",sans-serif;line-height:1.1;text-wrap:balance}
h1{font-size:clamp(34px,5vw,50px);margin:0 0 12px}
h2{font-size:30px;margin:56px 0 12px;padding-top:20px;border-top:1px solid var(--line)}
h3{font-size:20px;margin:28px 0 8px}
p{margin:0 0 12px;max-width:76ch}
a{color:var(--link)}
code{font:.88em Consolas,ui-monospace,monospace;background:var(--tint);padding:1px 4px;border-radius:3px;overflow-wrap:anywhere}
.wrap{max-width:1180px;margin:auto;padding-inline:max(4vw,16px)}
header{background:var(--sea);color:#fff;padding-block:36px}
header p{font-size:18px;margin:0}
.bar{position:sticky;top:0;z-index:2;background:var(--deep);color:#fff}
.bar .wrap{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;padding-block:10px}
.bar progress{flex:1 1 120px;height:10px;accent-color:var(--gold)}
#count{font-variant-numeric:tabular-nums;white-space:nowrap}
button{font:inherit;min-height:40px;padding:0 14px;border:1px solid #ffffff80;border-radius:4px;background:none;color:#fff;cursor:pointer}
button:hover{background:var(--sea)}
button[aria-pressed=true],button.main{background:var(--gold);border-color:var(--gold);color:#2b1a10}
:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
.cols{display:grid;grid-template-columns:210px minmax(0,1fr);gap:48px}
.toc{position:sticky;top:64px;align-self:start;max-height:calc(100vh - 64px);overflow:auto;padding-block:28px;font-size:14px}
.toc a{display:flex;justify-content:space-between;gap:8px;padding:5px 0;text-decoration:none}
.toc a:hover{text-decoration:underline}
.toc b{font-variant-numeric:tabular-nums;color:var(--ink);background:var(--gold);color:#2b1a10;border-radius:9px;padding:0 7px;align-self:start}
main{padding-block:28px 72px}
main ul,main ol{margin:0 0 12px;padding-left:22px}
main li{margin-bottom:8px}
main li>ul,main li>ol{margin-top:8px}
li{max-width:80ch}
.tag{font-size:12px;color:var(--soft);border:1px solid var(--line);border-radius:3px;padding:0 5px}
.tag.def{background:var(--gold);border-color:var(--gold);color:#2b1a10}
.scroll{overflow-x:auto;margin-bottom:16px}
table{border-collapse:collapse;width:100%;font-size:15px}
th,td{text-align:left;padding:8px 14px 8px 0;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:14px;color:var(--soft)}
.askrow td{padding-top:0}
.ask{display:grid;grid-template-columns:auto minmax(0,1fr);gap:8px 16px;align-items:start;max-width:80ch;margin:10px 0 16px;padding:10px 12px;background:var(--tint);border-radius:6px}
.ask q{grid-column:1/-1;font-size:14px;color:var(--soft)}
.ok{display:flex;align-items:center;gap:8px;min-height:40px;cursor:pointer;white-space:nowrap}
.ok input{width:22px;height:22px;margin:0;accent-color:var(--good)}
.ask.agreed .ok{color:var(--good);font-weight:600}
textarea{font:inherit;width:100%;min-height:40px;padding:7px 10px;border:1px solid var(--soft);border-radius:4px;background:var(--bg);color:var(--ink);resize:vertical;field-sizing:content}
.ask.objection textarea{border:2px solid var(--gold)}
#list{display:none}
body.only main>:not(#list),body.only .toc{display:none}
body.only #list{display:block}
body.only .cols{grid-template-columns:minmax(0,1fr)}
#list h3 a{font:400 14px "Segoe UI",sans-serif;margin-left:8px}
#list .rule{margin:18px 0 0}
dialog{width:min(720px,92vw);border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);padding:22px}
dialog textarea{height:50vh;font:14px/1.45 Consolas,monospace}
dialog button{color:inherit;border-color:var(--soft);margin-top:10px}
dialog button.main{color:#2b1a10;border-color:var(--gold)}
@media(max-width:860px){.cols{grid-template-columns:minmax(0,1fr)}.toc{display:none}}
@media(max-width:560px){.ask{grid-template-columns:minmax(0,1fr)}}
</style>
</head>
<body>
<header><div class="wrap">
  <h1>Diplomatio: die Regeln</h1>
  <p>Gelb markierte Regeln sind nur Vorschläge. Hak ab, was passt, oder schreib dazu, was anders sein soll.</p>
</div></header>
<div class="bar"><div class="wrap">
  <span id="count" role="status"></span><progress id="prog" value="0" max="1" aria-label="Geklärte Vorschläge"></progress>
  <button id="only" aria-pressed="false">Nur offene Vorschläge</button>
  <button id="export" class="main">Ergebnis kopieren</button>
</div></div>
<div class="wrap cols">
<nav class="toc" aria-label="Inhalt">__TOC__</nav>
<main><div id="list"></div>
__BODY__
</main>
</div>
<dialog id="dlg"><p id="dlgmsg"></p><textarea id="dlgtext" readonly aria-label="Ergebnis"></textarea>
<button id="dlgclose" class="main">Schließen</button></dialog>
<script>
const KEY = 'diplomatio-regeln', $ = (id) => document.getElementById(id);
const asks = [...document.querySelectorAll('.ask')];
let state = {}, canSave = true;
try { state = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { canSave = false; }

const status = (el) => { const s = state[el.dataset.key] || {}; return s.ok ? 'agreed' : (s.note || '').trim() ? 'objection' : 'open'; };

function paint() {
  const perSection = {};
  let done = 0;
  for (const el of asks) {
    const st = status(el);
    el.classList.toggle('agreed', st === 'agreed');
    el.classList.toggle('objection', st === 'objection');
    if (st !== 'open') done++;
    else perSection[el.section] = (perSection[el.section] || 0) + 1;
  }
  $('count').textContent = `${done} von ${asks.length} geklärt`;
  $('prog').max = asks.length; $('prog').value = done;
  for (const a of document.querySelectorAll('.toc a')) {
    const n = perSection[a.hash.slice(1)];
    let b = a.querySelector('b');
    if (n && !b) { b = document.createElement('b'); a.append(b); }
    if (b) { if (n) { b.textContent = n; b.title = `${n} offen`; } else b.remove(); }
  }
}

function save(el) {
  const ok = el.querySelector('input').checked, note = el.querySelector('textarea').value;
  if (ok || note) state[el.dataset.key] = { ok, note }; else delete state[el.dataset.key];
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { canSave = false; }
  paint();
}

let section = '';
for (const el of document.querySelectorAll('main h2, .ask')) {
  if (el.tagName === 'H2') { section = el.id; continue; }
  el.section = section;
  const box = el.querySelector('input'), note = el.querySelector('textarea'), s = state[el.dataset.key];
  if (s) { box.checked = s.ok; note.value = s.note; }
  box.addEventListener('change', () => save(el));
  note.addEventListener('input', () => { box.checked = false; save(el); });   // a comment replaces the tick; it can be set again
}

// "Nur offene": moves the open controls into one list and puts them back afterwards
const home = new Map();
function toggleOnly() {
  const on = document.body.classList.toggle('only');
  $('only').setAttribute('aria-pressed', on);
  $('only').textContent = on ? 'Alle Regeln zeigen' : 'Nur offene Vorschläge';
  const list = $('list');
  if (!on) {
    for (const [el, mark] of home) mark.replaceWith(el);
    home.clear(); list.replaceChildren();
    return;
  }
  let where = '';
  for (const el of asks.filter((e) => status(e) === 'open')) {
    if (el.dataset.where !== where) {
      const h = document.createElement('h3'); h.textContent = where = el.dataset.where; list.append(h);
    }
    const mark = document.createComment(''); el.before(mark); home.set(el, mark);
    const p = document.createElement('p'); p.className = 'rule'; p.textContent = el.dataset.label;
    list.append(p, el);
  }
  if (!home.size) list.textContent = 'Alles geklärt.';
  scrollTo(0, 0);
}
$('only').onclick = toggleOnly;

function report() {
  const line = (el) => {
    const note = ((state[el.dataset.key] || {}).note || '').trim().replace(/\s*\n\s*/g, ' / ');
    return `- [${el.dataset.where}] ${el.dataset.label}` + (note ? `\n  Kommentar: ${note}` : '');
  };
  const part = (title, st) => {
    const els = asks.filter((e) => status(e) === st);
    return els.length ? `## ${title} (${els.length})\n${els.map(line).join('\n')}\n` : '';
  };
  return ['# Diplomatio: Rückmeldung zu den Regeln\n', part('Anders gewünscht', 'objection'), part('Passt so', 'agreed'), part('Noch offen', 'open')]
    .filter(Boolean).join('\n');
}
$('export').onclick = async () => {
  const text = report();
  let msg = 'Kopiert. Du kannst es jetzt in den Chat einfügen.';
  try { await navigator.clipboard.writeText(text); } catch { msg = 'Automatisches Kopieren ging nicht. Markier den Text und kopier ihn mit Strg+C.'; }
  if (!canSave) msg += ' Achtung: Dieser Browser speichert deine Antworten nicht.';
  $('dlgmsg').textContent = msg; $('dlgtext').value = text;
  $('dlg').showModal(); $('dlgtext').select();
};
$('dlgclose').onclick = () => $('dlg').close();
paint();
</script>
</body>
</html>
"""

if __name__ == "__main__":
    body = render((ROOT / "RULES.md").read_text(encoding="utf-8"))
    nav = "".join(f'<a href="#{i}"><span>{html.escape(t)}</span></a>' for i, t in toc)
    OUT.write_text(PAGE.replace("__TOC__", nav).replace("__BODY__", body), encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {len(seen)} defaults")
