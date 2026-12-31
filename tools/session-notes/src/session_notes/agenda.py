"""The short table note that carries over (backlog items ``table-agenda``, ``five-minute-agenda``).

Every "Proposed, not settled" and "Open at the table" line of a session's Table page becomes an item
in one file for the whole campaign, ``table-agenda.json`` in the sessions folder, with a status
(open, settled, dropped), the session it came from and a ``kind``:

- ``rules``: a question for the books or sheets. The Claude session looks it up, writes a short answer
  in its own words with the book's name, and the user approves it (``approve``). Approved answers make
  the "Rules we looked up" part of that session, which everyone sees with the recap. A table house rule
  beats the book.
- ``gm``: for the GM to decide. The "For <GM> to decide" part, for the GM only. A line that is not
  raised again in two later sessions drops off.
- ``unclear``: a rules question the books do not settle; it joins the GM's part.
- ``trouble`` (tool, Foundry or tech) and ``chatter``: dropped, but kept in the file so a mistake can
  be found. Trouble belongs on the trouble list, not here.

The scene notes call sorts new lines; the Claude session re-sorts with ``session-notes agenda --apply``.
The program itself makes no Claude call.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

from .fmt import NONE
from .model import clock, is_gm
from . import roster

AGENDA_FILE = "table-agenda.json"
OPEN_TOPICS = ("proposed", "open")
STATUSES = ("open", "settled", "dropped")
KINDS = ("rules", "gm", "trouble", "chatter", "unclear")
GM_KINDS = ("gm", "unclear")
DROP_KINDS = ("trouble", "chatter")
LANGS = ("da", "en")
MIN_SHARED = 2  # content words two lines must share
MIN_RATIO = 0.4  # ... and that share of the shorter line's words
EXPIRE_AFTER = 2  # later sessions without the line being raised again
HOUSE_BOOK = {"en": "house rule", "da": "husregel"}

STOP = frozenset(
    "the and for that this with from have has had are was were will would should could not but "
    "you your they them their there then than into about what when who which can all any out "
    "rule rules house regel regler husregel husregler one two use used also just only more some very over under each every "
    "der det den dem de en et og at er som til for med har har var vil skal kan ikke men "
    "der hvis så på af om vi os jer du dig".split()
)

HEAD = {
    "da": {
        "title": "Bordets noter",
        "rules": "Regler vi har slået op",
        "gm": "{gm} afgør",
        "lookup": "Regler der venter på opslag",
        "approve": "Regler der venter på OK",
        "unsorted": "Ikke sorteret endnu",
        "settled": "Afgjort",
        "dropped": "Droppet",
        "from": "fra",
        "by": "afgjort",
        "unclear": "ikke klart, {gm} afgør",
        "house": "husregel",
        "thegm": "GM",
    },
    "en": {
        "title": "Table notes",
        "rules": "Rules we looked up",
        "gm": "For {gm} to decide",
        "lookup": "Rules waiting for a lookup",
        "approve": "Rules waiting for your OK",
        "unsorted": "Not sorted yet",
        "settled": "Settled",
        "dropped": "Dropped",
        "from": "from",
        "by": "settled",
        "unclear": "not clear, {gm} decides",
        "house": "house rule",
        "thegm": "the GM",
    },
}


def agenda_path(sessions_root: Path) -> Path:
    return sessions_root / AGENDA_FILE


def item_id(session: str, topic: str, en: str, da: str) -> str:
    """Stable per session and wording, so a re-run keeps the status of an item."""
    key = f"{session}|{topic}|{(en or da).casefold().strip()}"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:10]


def words(text: str) -> set[str]:
    return {w for w in re.findall(r"\w+", text.casefold()) if len(w) >= 4 and w not in STOP}


def matches(item: str, other: str) -> bool:
    """``other`` is about the same thing as ``item``: at least two content words of both languages
    shared, and that share is at least MIN_RATIO of the item's own words (a one-word item never
    matches by itself; it stays open until settled or dropped by hand)."""
    wa, wb = words(item), words(other)
    shared = len(wa & wb)
    return shared >= MIN_SHARED and shared / len(wa) >= MIN_RATIO


def _both(en: Any, da: Any) -> str:
    return f"{en or ''} {da or ''}"


def _same(a: dict[str, Any], b: dict[str, Any]) -> bool:
    return matches(_both(a.get("en"), a.get("da")), _both(b.get("en"), b.get("da")))


def _gm_name(sessions_root: Path, agenda: dict[str, Any]) -> str:
    """The GM's name for the heading: what an earlier run stored, else the roster, else empty."""
    if agenda.get("gm"):
        return str(agenda["gm"])
    try:
        for entry in roster.load(sessions_root).values():
            if is_gm(entry.get("character", "")):
                return entry.get("name", "")
    except ValueError:
        pass
    return ""


def _write(sessions_root: Path, agenda: dict[str, Any]) -> None:
    """Atomic: a crash mid-write never leaves a half file; the readable pages follow."""
    sessions_root.mkdir(parents=True, exist_ok=True)
    agenda["gm"] = _gm_name(sessions_root, agenda)
    path = agenda_path(sessions_root)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(agenda, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    os.replace(tmp, path)
    for lang in LANGS:
        (sessions_root / f"table-agenda.{lang}.md").write_text(
            render(agenda, lang), encoding="utf-8", newline="\n"
        )


def load(sessions_root: Path) -> dict[str, Any]:
    path = agenda_path(sessions_root)
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        return {"schema": 1, "items": []}
    except (OSError, ValueError):
        data = None
    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        # never lose the decisions to a bad file: keep it aside and say so
        try:
            os.replace(path, path.with_name(path.name + ".bak"))
            print(f"table agenda: {path} could not be read; kept as {path.name}.bak", file=sys.stderr)
        except OSError:
            pass
        return {"schema": 1, "items": []}
    data["items"] = [i for i in data["items"] if isinstance(i, dict) and i.get("session") and i.get("id")]
    return data


def _sessions(agenda: dict[str, Any]) -> list[str]:
    """The sessions folded in so far, oldest first; test recordings do not count towards expiry."""
    seen = set(agenda.get("sessions") or []) | {i["session"] for i in agenda.get("items", [])}
    return sorted(s for s in seen if not s.endswith("-test"))


def latest_session(agenda: dict[str, Any]) -> str:
    known = _sessions(agenda)
    return known[-1] if known else ""


def _expire(agenda: dict[str, Any]) -> None:
    """Drop the GM lines that two later sessions did not raise again; take that back if they did."""
    sessions = _sessions(agenda)
    for item in agenda["items"]:
        if item.get("hand") or item.get("kind") not in GM_KINDS:
            continue
        last = item.get("raised") or item["session"]
        stale = sum(1 for s in sessions if s > last) >= EXPIRE_AFTER
        if stale and item["status"] == "open":
            item["status"], item["expired"] = "dropped", True
        elif not stale and item.get("expired"):
            item["status"] = "open"
            del item["expired"]


def _starts(lines: list[Any]) -> dict[str, float]:
    return {ln.id: ln.start for ln in lines}


def _link(session: str, lang: str, ids: list[str], starts: dict[str, float]) -> dict[str, str] | None:
    known = [i for i in ids if i in starts]
    if not known:
        return None
    first = min(known, key=lambda i: starts[i])
    return {"session": session, "ref": f"transcript.{lang}#^{first}", "time": clock(starts[first])}


def _table_items(notes: list[dict[str, Any]], topics: tuple[str, ...]) -> list[dict[str, Any]]:
    seen: set[tuple[str, str]] = set()
    out: list[dict[str, Any]] = []
    for scene in notes:
        for item in scene.get("table") or []:
            topic = item.get("topic")
            text = str(item.get("en") or item.get("da") or "").strip().casefold()
            if topic not in topics or not text or (topic, text) in seen:
                continue
            seen.add((topic, text))
            out.append(item)
    return out


_KEPT = (
    "source", "settledBy", "hand", "kind", "ask", "answer", "approved", "approvedWith", "raised", "expired",
)


def update(
    sessions_root: Path, session: str, notes: list[dict[str, Any]], lines: list[Any]
) -> dict[str, Any]:
    """Fold one finished session into the agenda and write the file. Returns the agenda."""
    agenda = load(sessions_root)
    starts = _starts(lines)
    gm = next((ln.player for ln in lines if is_gm(getattr(ln, "character", ""))), "")
    if gm:
        agenda["gm"] = gm
    mine = [i for i in agenda["items"] if i["session"] == session]
    old = {i["id"]: i for i in mine}
    # this session's items are rebuilt from its notes; what the user or an earlier run gave stays
    items = [i for i in agenda["items"] if i["session"] != session]
    for item in items:  # this session's raise marks are recomputed below
        if item.get("raised") == session:
            del item["raised"]
    for raw in _table_items(notes, OPEN_TOPICS):
        en, da = str(raw.get("en", "")).strip(), str(raw.get("da", "")).strip()
        iid = item_id(session, raw["topic"], en, da)
        prev = old.pop(iid, None)
        if prev is None:  # the notes were reworded on a re-run: the same question keeps its status
            same = next(
                (
                    o
                    for o in old.values()
                    if o.get("topic") == raw["topic"] and matches(_both(o.get("en"), o.get("da")), _both(en, da))
                ),
                None,
            )
            if same is not None:
                prev = old.pop(same["id"])
        prev = prev or {}
        new: dict[str, Any] = {
            "id": iid,
            "session": session,
            "topic": raw["topic"],
            "en": en,
            "da": da,
            "status": prev.get("status", "open"),
        }
        link = _link(session, "en", list(raw.get("cites", [])), starts)
        if link:
            new["source"] = link
        new.update({k: prev[k] for k in _KEPT if k in prev and k != "source"})
        if "kind" not in new and raw.get("kind") in KINDS:
            new["kind"] = raw["kind"]
        if not new.get("hand") and new.get("kind") in DROP_KINDS:
            new["status"] = "dropped"
        if not prev and new.get("kind") in GM_KINDS:
            earlier = next(
                (
                    i
                    for i in items
                    if i["session"] < session
                    and i.get("kind") in GM_KINDS
                    and (i["status"] == "open" or i.get("expired"))
                    and _same(i, new)
                ),
                None,
            )
            if earlier is not None:  # raised again: the older line lives on, no second copy
                earlier["raised"] = session
                continue
        items.append(new)
    # a line the notes no longer hold stays when the user OK'd it (it may be sent) or set it by hand
    items += [o for o in old.values() if o.get("approved") or o.get("hand")]
    # A re-run recomputes what this session settled: an automatic settle that no longer matches reopens
    for item in items:
        by = item.get("settledBy")
        if item["status"] == "settled" and not item.get("hand") and by and by.get("session") == session:
            item["status"] = "open"
            item.pop("settledBy", None)
    # House rules of this session settle open items of earlier sessions (folder names start with the date)
    housed: dict[str, dict[str, str]] = {}  # rules item id -> this session's house rule (last one wins)
    for raw in _table_items(notes, ("house_rules",)):
        link = _link(session, "en", list(raw.get("cites", [])), starts)
        for item in items:
            if item.get("kind") in DROP_KINDS:
                continue
            if item.get("kind") == "rules":  # a table house rule wins over the book, same session too
                if item["session"] <= session and _same(item, raw):
                    housed[item["id"]] = {
                        "en": str(raw.get("en", "")).strip(),
                        "da": str(raw.get("da", "")).strip(),
                        "book": "house rule",
                        "house": session,
                    }
                continue
            if item.get("hand") or item["status"] != "open" or item["session"] >= session:
                continue
            if not _same(item, raw):
                continue
            item["status"] = "settled"
            item["settledBy"] = {
                "session": session,
                "en": str(raw.get("en", "")).strip(),
                "da": str(raw.get("da", "")).strip(),
                **({"ref": link["ref"], "time": link["time"]} if link else {}),
            }
    for item in items:
        answer = housed.get(item["id"])
        current = item.get("answer") or {}
        if answer:
            # a newer session's house rule stays, and a re-run keeps what the user OK'd
            if current.get("house", "") > session or current == answer:
                continue
            item["answer"] = answer
            item.pop("approved", None)
            item.pop("approvedWith", None)
            if not item.get("hand"):
                item["status"] = "open"  # the user OKs it before it goes out
        elif current.get("house") == session:  # the house rule left these notes, so does its answer
            for key in ("answer", "approved", "approvedWith"):
                item.pop(key, None)
            if not item.get("hand"):
                item["status"] = "open"
    items.sort(key=lambda i: (i["session"], i["id"]))
    agenda["items"] = items
    agenda["sessions"] = sorted(set(agenda.get("sessions") or []) | {session})
    _expire(agenda)
    _write(sessions_root, agenda)
    return agenda


def _find(agenda: dict[str, Any], item: str) -> dict[str, Any]:
    hits = [i for i in agenda["items"] if str(i.get("id", "")).startswith(item)]
    if len(hits) != 1:
        raise ValueError(f"{len(hits)} agenda items match {item!r}; give more of the id")
    return hits[0]


def set_status(sessions_root: Path, item: str, status: str) -> dict[str, Any]:
    """Settle, drop or reopen an item by hand (an id prefix is enough)."""
    if status not in STATUSES:
        raise ValueError(f"status must be one of {', '.join(STATUSES)}")
    agenda = load(sessions_root)
    hit = _find(agenda, item)
    hit["status"] = status
    hit["hand"] = True  # a hand status is never taken back by a re-run of the notes
    hit.pop("expired", None)
    if status != "settled":
        for key in ("settledBy", "approved", "approvedWith"):
            hit.pop(key, None)
    _write(sessions_root, agenda)
    return hit


def apply_sorting(sessions_root: Path, ops: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Sort items: ``[{"id", "kind", "en", "da", "book"}]``. For a rules line, ``en``/``da``/``book``
    are the answer (a new answer needs a new OK); for a GM or unclear line, ``en``/``da`` reword the
    question. Nothing is changed unless every entry is valid."""
    agenda = load(sessions_root)
    if not isinstance(ops, list):
        raise ValueError("the sorting file must be a JSON list")
    todo: list[tuple[dict[str, Any], str, dict[str, str] | None]] = []
    for op in ops:
        if not isinstance(op, dict) or op.get("kind") not in KINDS:
            raise ValueError(f"every entry needs an id and a kind of {', '.join(KINDS)}: {op!r}")
        text = None
        if any(op.get(k) for k in ("en", "da", "book")):
            if op["kind"] == "rules":
                text = {k: str(op.get(k, "")).strip() for k in ("en", "da", "book")}
                if not (text["en"] and text["book"]):
                    raise ValueError(f"a rules answer needs en and book: {op.get('id')}")
            elif op["kind"] in GM_KINDS and not op.get("book"):
                text = {k: str(op.get(k, "")).strip() for k in ("en", "da")}
            else:
                raise ValueError(f"only a rules or GM line takes a text: {op.get('id')}")
        hit = _find(agenda, str(op.get("id") or ""))
        house = (hit.get("answer") or {}).get("book") == "house rule"
        if house and text and op["kind"] == "rules" and text["book"] != "house rule":
            raise ValueError(f"{hit['id']} has a table house rule, which wins over the book")
        todo.append((hit, op["kind"], text))
    for item, kind, text in todo:
        item["kind"] = kind
        item.pop("expired", None)
        if kind != "rules":  # a retracted answer must not stay in the part everyone sees
            for key in ("answer", "approved", "approvedWith"):
                item.pop(key, None)
        answer = text if kind == "rules" else None
        if text and kind in GM_KINDS:
            item["ask"] = text
        if answer:
            item["answer"] = answer
            item.pop("approved", None)
            item.pop("approvedWith", None)
        if not item.get("hand"):
            item["status"] = "dropped" if kind in DROP_KINDS else "open"
            item.pop("settledBy", None)
            if item.get("approved") and kind == "rules":
                item["status"] = "settled"
    _expire(agenda)
    _write(sessions_root, agenda)
    return [item for item, _, _ in todo]


def approve(sessions_root: Path, ids: list[str], session: str = "") -> list[dict[str, Any]]:
    """The user OKs rules answers: they go out with ``session`` (default the newest one)."""
    agenda = load(sessions_root)
    session = session or latest_session(agenda)
    if session not in _sessions(agenda) and not (sessions_root / session / "notes").is_dir():
        raise ValueError(f"no session {session!r} to send the answers with")
    hits = [_find(agenda, i) for i in ids]
    for item in hits:
        if item.get("kind") != "rules" or not item.get("answer"):
            raise ValueError(f"{item['id']} has no rules answer to approve")
    for item in hits:
        item["approved"] = True
        item["approvedWith"] = session
        item["status"] = "settled"
    _write(sessions_root, agenda)
    return hits


def set_gm(sessions_root: Path, name: str) -> None:
    agenda = load(sessions_root)
    agenda["gm"] = name.strip()
    _write(sessions_root, agenda)


def open_items(agenda: dict[str, Any]) -> list[dict[str, Any]]:
    return [i for i in agenda.get("items", []) if i.get("status") == "open"]


def _text(item: dict[str, Any], lang: str) -> str:
    return item.get(lang) or item.get("en") or item.get("da") or ""


def _answer_line(item: dict[str, Any], lang: str, h: dict[str, str]) -> str:
    answer = item["answer"]
    book = HOUSE_BOOK[lang] if answer.get("book") == "house rule" else answer.get("book", "")
    return f"- {answer.get(lang) or answer.get('en', '')} ({book})"


def _gm_text(item: dict[str, Any], lang: str, h: dict[str, str], gm: str) -> str:
    text = _text({**item, **(item.get("ask") or {})}, lang)
    if item.get("kind") == "unclear":
        text += f": {h['unclear'].format(gm=gm)}"
    return text


def _rules_part(agenda: dict[str, Any], lang: str, session: str) -> list[str]:
    h = HEAD[lang]
    rows = [
        _answer_line(i, lang, h)
        for i in agenda.get("items", [])
        if i.get("kind") == "rules" and i.get("approved") and i.get("answer") and i.get("approvedWith") == session
    ]
    return [f"**{h['rules']}**", "", *rows, ""] if rows else []


def render_rules(agenda: dict[str, Any], lang: str, session: str) -> str:
    """"Rules we looked up" of one session, the part everyone sees. Empty when there is none."""
    part = _rules_part(agenda, lang, session)
    return "\n".join(part) if part else ""


def render_note(agenda: dict[str, Any], lang: str, session: str) -> str:
    """The short note of one session, for the GM: the looked up rules and what is theirs to decide."""
    h = HEAD[lang]
    gm = agenda.get("gm") or h["thegm"]
    out = [f"# {h['title']}", ""] + _rules_part(agenda, lang, session)
    rows = [
        f"- {_gm_text(i, lang, h, gm)}"
        for i in agenda.get("items", [])
        if i.get("status") == "open" and i.get("kind") in GM_KINDS
    ]
    if rows:
        out += [f"**{h['gm'].format(gm=gm)}**", "", *rows, ""]
    return "\n".join(out if len(out) > 2 else out + [NONE[lang], ""])


def _line(item: dict[str, Any], lang: str, h: dict[str, str], gm: str) -> str:
    text = _gm_text(item, lang, h, gm)
    src = item.get("source")
    out = f"- {text}{_stamp(item['session'], src, lang)} ({h['from']} {item['session']}, `{item['id']}`)"
    answer = item.get("answer")
    if answer:
        out += f"; {_answer_line(item, lang, h)[2:]}"
    by = item.get("settledBy")
    if by:
        out += (
            f"; {h['by']} {by['session']}{_stamp(by['session'], by, lang)}: "
            f"{by.get(lang) or by.get('en') or by.get('da') or ''}"
        )
    if item.get("status") == "dropped" and item.get("kind") in DROP_KINDS:
        out += f" [{item['kind']}]"
    return out


def _stamp(session: str, src: dict[str, Any] | None, lang: str) -> str:
    """A link to the transcript line, qualified by the session folder (every session has a transcript)."""
    if not src or not src.get("ref") or not src.get("time"):
        return ""
    anchor = str(src["ref"]).split("#", 1)[-1]
    return f" ([[{session}/notes/transcript.{lang}#{anchor}|{src['time']}]])"


def render(agenda: dict[str, Any], lang: str) -> str:
    """The whole list, with ids, for the user (the file next to the session folders and the CLI)."""
    h = HEAD[lang]
    gm = agenda.get("gm") or h["thegm"]
    items = agenda.get("items", [])
    open_ = [i for i in items if i.get("status") == "open"]
    sections = (
        (h["gm"].format(gm=gm), [i for i in open_ if i.get("kind") in GM_KINDS]),
        (h["lookup"], [i for i in open_ if i.get("kind") == "rules" and not i.get("answer")]),
        (h["approve"], [i for i in open_ if i.get("kind") == "rules" and i.get("answer")]),
        (h["unsorted"], [i for i in open_ if i.get("kind") not in KINDS]),
        (h["settled"], [i for i in items if i.get("status") == "settled"]),
        (h["dropped"], [i for i in items if i.get("status") == "dropped"]),
    )
    out = [f"# {h['title']}", ""]
    for heading, rows in sections:
        out += [f"## {heading}", ""]
        out += ([_line(i, lang, h, gm) for i in rows] + [""]) if rows else [NONE[lang], ""]
    return "\n".join(out)


def session_pages(agenda: dict[str, Any], session: str) -> dict[str, str]:
    """File name -> text for one session's notes folder. An empty rules page is not written."""
    pages = {f"agenda.{lang}.md": render_note(agenda, lang, session) for lang in LANGS}
    pages |= {f"rules.{lang}.md": render_rules(agenda, lang, session) for lang in LANGS}
    return pages


def write_session_pages(sessions_root: Path, session: str) -> list[Path]:
    """Rewrite a session's note after a sort or an approval. Does nothing without a notes folder."""
    notes_dir = sessions_root / session / "notes"
    if not session or not notes_dir.is_dir():
        return []
    written: list[Path] = []
    for name, text in session_pages(load(sessions_root), session).items():
        path = notes_dir / name
        if text:
            path.write_text(text, encoding="utf-8", newline="\n")
            written.append(path)
        else:
            path.unlink(missing_ok=True)
    return written
