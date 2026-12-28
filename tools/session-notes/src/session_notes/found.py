"""Items the characters found but that are on nobody's sheet: a GM reminder.

``session-notes found <session>`` reads the scene notes of the session and the player
characters' inventories in Foundry (bag contents included: the sheet lists them flat), and asks
Claude once which finds are missing. It writes ``notes/found-items.json``. Open finds from the
earlier sessions are checked again, so a key that was never added stays on the list until it is
on a sheet or the GM drops it (``found <session> --drop <id>``).

A reminder only: nothing is created. An unclear find is listed as a question. The list goes to
the GM summary page (``publish``), to a note to the GM (``outbox``, sent only after approval) and
so into the prep ritual, which reads the GM summary. It never goes to anything players see.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .claude_runner import Runner
from .extras import MAX_CHUNK_CHARS, part_note
from .model import Line, clock, load_roster, load_timeline
from .prompts import PRONOUN_RULE, _IDS, _STR, _list, _obj, roster_block
from .publish import BridgeError, call_tool

FOUND_FILE = "found-items.json"
STATUSES = ("missing", "unclear", "there")
DATE_PREFIX = re.compile(r"^(\d{4}-\d{2}-\d{2})")
SCENE_KEYS = ("events", "decisions", "loot", "table", "gm_only")

ENTRY = _obj(
    ref=_STR,
    who=_STR,
    what_en=_STR,
    what_da=_STR,
    status=_STR,
    match=_STR,
    question_en=_STR,
    question_da=_STR,
    cites=_IDS,
)
SCHEMA = _obj(items=_list(ENTRY))

RULES = """\
You get the scene notes of one Dungeons & Dragons session, the inventory of every player
character in the game, and possibly items from earlier sessions that were still not on a sheet.
Find the physical things the characters found and kept, and check each against the inventories.
Produce the JSON described by the schema.

- items: one per thing found, picked up, received, taken or made and kept: keys, letters,
  drawings, books, jewellery, coins worth noting, trinkets, remains carried along, and the like.
  Also one for every entry under "Earlier open items" (copy its `ref`; leave `ref` empty for a
  new find).
- Skip things that were only looked at or talked about, things left behind, used up, sold,
  turned into gold or given away, scenery, meals and drinks, spell effects and summoned things,
  temporary makeshift gear, and coins with no story (the GM tracks gold by hand).
- A key or tool that was used to open or do something is NOT used up: list it unless the notes
  say it stayed in the lock or was left behind. Also list a thing the notes show a character has
  but that was found in an earlier session (for example a key used now).
- An inventory item that is the valuable part of a find (the gem out of a necklace) counts as
  "there".
- who: the character who has it, or "Party" for a shared thing (for example in the Bag of
  Holding). Use the character names from the inventories.
- status: "there" when any character's inventory has it, under any name or language (compare the
  meaning, not the spelling; a letter may be filed under another title); "missing" when no
  inventory has it and it is clear they kept it; "unclear" when you cannot tell whether they took
  it, or whether an inventory item is this thing.
- match: the inventory item name for "there" or a possible match for "unclear", else empty.
- question_en / question_da: for "unclear" one short question to the GM, else empty.
- what_en / what_da: a short name of the thing with what tells it apart ("the key from the
  library desk"). Danish in `what_da`; game terms stay English.
- cites: 1 to 3 line ids from the notes where it was found, never made up; empty for an earlier
  item with nothing new.
- Use only the notes. Never invent an item.
"""


def path(session: Path) -> Path:
    return session / "notes" / FOUND_FILE


def load(session: Path) -> dict[str, Any] | None:
    try:
        return json.loads(path(session).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def save(session: Path, data: dict[str, Any]) -> None:
    path(session).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def open_items(data: dict[str, Any] | None) -> list[dict[str, Any]]:
    """What still needs the GM: missing or unclear, and not dropped."""
    return [
        i
        for i in (data or {}).get("items", [])
        if i.get("status") in ("missing", "unclear") and not i.get("dropped")
    ]


def earlier_open(session: Path) -> list[dict[str, Any]]:
    """Open items of the newest earlier session folder that has a list (it carries the older ones)."""
    if not session.parent.is_dir():
        return []
    earlier = sorted(
        (p for p in session.parent.iterdir() if p.is_dir() and p.name < session.name), reverse=True
    )
    for folder in earlier:
        data = load(folder)
        if data is not None:
            return open_items(data)
    return []


def inventories(port: int, world: str | None = None) -> dict[str, list[str]]:
    """``character name -> item names`` for every player character, read through the bridge."""
    if world:
        info = call_tool(port, "get-world-info", {})
        if info.get("id") != world:
            raise BridgeError(
                f"Foundry is on world {info.get('id')!r}, not {world!r}", "not-connected"
            )
    listed = call_tool(port, "list-characters", {"type": "character"})
    out: dict[str, list[str]] = {}
    for entry in listed.get("characters", []):
        sheet = call_tool(port, "get-character", {"actor": entry["id"]})
        out[str(sheet.get("name") or entry.get("name"))] = [
            f"{i['name']} x{i['quantity']}" if (i.get("quantity") or 1) > 1 else str(i["name"])
            for i in sheet.get("items", [])
            if i.get("type") not in ("spell", "feat", "class", "subclass", "race", "background")
        ]
    if not out:
        raise BridgeError("Foundry has no player characters", "not-connected")
    return out


def _slim(scene: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {"scene": scene.get("index"), "summary": scene.get("summary_en")}
    for key in SCENE_KEYS:
        if scene.get(key):
            out[key] = [
                {k: v for k, v in e.items() if k in ("name", "en", "cites")} for e in scene[key]
            ]
    return out


def _chunks(scenes: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    out: list[list[dict[str, Any]]] = []
    size = 0
    for scene in scenes:
        n = len(json.dumps(_slim(scene), ensure_ascii=False))
        if not out or size + n > MAX_CHUNK_CHARS:
            out.append([])
            size = 0
        out[-1].append(scene)
        size += n
    return out


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:60] or "item"


def _stamp(session: str, cites: list[str], starts: dict[str, float]) -> str:
    m = DATE_PREFIX.match(session)
    date = m.group(1) if m else session
    times = [starts[c] for c in cites if c in starts]
    return f"{date}, {clock(min(times))} into the recording" if times else date


def find(
    session: Path,
    runner: Runner,
    inventory: dict[str, list[str]],
    model: str = "sonnet",
    effort: str = "medium",
) -> dict[str, Any]:
    """Ask Claude, keep the ids of carried items and their drops, write ``found-items.json``."""
    notes = json.loads((session / "notes" / "notes.json").read_text(encoding="utf-8"))
    lines: list[Line] = []
    timeline = session / "timeline" / "timeline.jsonl"
    if timeline.exists():
        lines = load_timeline(timeline)
    starts = {ln.id: ln.start for ln in lines}
    roster = load_roster(session, lines)
    # Earlier open items plus this session's own list (with its drops), so a rerun loses nothing.
    known = {i["id"]: i for i in earlier_open(session)}
    known.update({i["id"]: i for i in (load(session) or {}).get("items", [])})
    carried = list(known.values())
    chunks = _chunks([s for s in notes.get("scenes") or [] if not s.get("fallback")]) or [[]]
    carried_block = json.dumps(
        [{"ref": i["id"], "who": i["who"], "what_en": i["what_en"]} for i in carried],
        ensure_ascii=False,
    )
    entries: list[dict[str, Any]] = []
    for n, chunk in enumerate(chunks, 1):
        prompt = (
            f"{RULES}\n{roster_block(roster)}\n{PRONOUN_RULE}\n{part_note(n, len(chunks))}"
            f"Inventories (JSON):\n{json.dumps(inventory, ensure_ascii=False, indent=1)}\n\n"
            f"Earlier open items (JSON):\n{carried_block}\n\n"
            f"Scene notes (JSON):\n{json.dumps([_slim(s) for s in chunk], ensure_ascii=False, indent=1)}"
        )
        entries += runner(prompt, SCHEMA, model, effort).get("items") or []

    old = known
    items: dict[str, dict[str, Any]] = {}
    answered: set[str] = set()
    for e in entries:
        status = str(e.get("status", "")).strip().lower()
        if not str(e.get("what_en", "")).strip() or status not in STATUSES:
            continue
        was = old.get(str(e.get("ref", "")))
        cites = [c for c in e.get("cites") or [] if c in starts]
        item_id = was["id"] if was else f"{session.name}-{_slug(e['what_en'])}"
        if item_id in answered and not was:
            continue  # the same thing from another chunk; the entry with a ref wins
        prior = was or old.get(item_id) or {}
        answered.add(item_id)
        items[item_id] = {
            "id": item_id,
            "who": str(e.get("who") or "Party").strip(),
            "what_en": str(e["what_en"]).strip(),
            "what_da": str(e.get("what_da") or e["what_en"]).strip(),
            "status": status,
            "match": str(e.get("match", "")).strip(),
            "question_en": str(e.get("question_en", "")).strip(),
            "question_da": str(e.get("question_da", "")).strip(),
            "when": prior.get("when") or _stamp(session.name, cites, starts),
            "dropped": bool(prior.get("dropped")),
        }
    for item in carried:  # an earlier item Claude left out stays open rather than vanish
        if item["id"] not in answered:
            items[item["id"]] = item
    data = {
        "session": session.name,
        "checkedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "items": list(items.values()),
    }
    save(session, data)
    return data


def drop(session: Path, item_id: str) -> dict[str, Any]:
    if load(session) is None:
        raise FileNotFoundError(f"No found-items list in {session / 'notes'}; run found first.")
    hit: dict[str, Any] | None = None
    # this session and every later one that already carried the item
    folders = [session] + sorted(
        p for p in session.parent.iterdir() if p.is_dir() and p.name > session.name
    )
    for folder in folders:
        data = load(folder)
        for item in (data or {}).get("items", []):
            if item["id"] == item_id:
                item["dropped"] = True
                hit = item
                save(folder, data)
    if hit is None:
        raise ValueError(f"No item {item_id!r} in the list")
    return hit


# ---------------------------------------------------------------------------
# Text
HEADINGS = {
    "da": ("Fundet, men ikke på en karakter", "Tjek ved bordet", "Intet bliver oprettet af sig selv."),
    "en": ("Found, not on a character", "Check with the table", "Nothing is created by itself."),
}


def lines_for(data: dict[str, Any] | None, lang: str) -> tuple[list[str], list[str]]:
    """``(missing, unclear)`` lines of one language: who, what, when."""
    missing: list[str] = []
    unclear: list[str] = []
    for i in open_items(data):
        text = f"{i['who']}: {i['what_' + lang]} ({i['when']})"
        if i["status"] == "missing":
            missing.append(text)
        else:
            question = i.get(f"question_{lang}")
            unclear.append(f"{text}. {question}" if question else text)
    return missing, unclear


def message(data: dict[str, Any] | None, lang: str) -> str:
    """The note to the GM as Markdown, empty when nothing is open."""
    missing, unclear = lines_for(data, lang)
    if not missing and not unclear:
        return ""
    head, check, note = HEADINGS[lang]
    out = [f"# {head}", ""]
    out += [f"- {m}" for m in missing]
    if unclear:
        out += ["", f"## {check}", ""] + [f"- {u}" for u in unclear]
    return "\n".join(out + ["", note])
