"""``session-notes publish <session>``: hand the notes to the bridge (recap lane, D-087).

The bridge keeps them in its vault and puts them into a GM-only Foundry journal by itself as soon
as a GM's Foundry client is connected with writes and the session-notes switch on. This step:

1. builds the three pages from ``notes/notes.json`` as plain HTML (``h2``, ``h3``, ``p``, ``ul``,
   ``li``, ``em``, ``strong``; the bridge sanitizes again): Recap, GM summary, Scenes, each with
   Danish first and English under an ``English`` heading. The transcript stays on the PC, and
   the citation links into it are left out.
2. stages them over the bridge's control port (``session_notes``, JSON lines;
   ``FOUNDRY_AI_CONTROL_PORT``, default 31414, the test bridge is 31514; the host is
   ``MCP_CONTROL_HOST``, default 127.0.0.1, the Pi's Tailscale name once the bridge runs there),
   once per session.
3. asks for the status and, when the GM approved the notes (revealed the Recap, or "Approve
   without revealing"), writes ``notes/approved.json`` (the audio is kept, D-097).

Exit codes: 0 done, 1 error, 3 the bridge cannot take it now (not running, or Foundry closed and
no ``FVTT_WORLD`` set); the next pass tries again.
"""

from __future__ import annotations

import html
import json
import os
import re
import socket
import uuid
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

from .npcs import name as npc_name
from .retention import APPROVED, approve

DEFAULT_PORT = 31414
EXIT_LATER = 3
PUBLISHED = "published.json"
SESSION_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$")
DATE_PREFIX = re.compile(r"^(\d{4}-\d{2}-\d{2})")

PAGE_TITLES = {"recap": "Recap", "summary": "GM summary", "scenes": "Scenes"}
SECTION_TITLES = {
    "da": {
        "changed": "Hvad ændrede sig",
        "events": "Hændelser",
        "decisions": "Beslutninger",
        "npcs": "NPC'er",
        "loot": "Fund og tab",
        "threads": "Åbne tråde",
        "dice": "Terninger",
        "quotes": "Citater",
        "gm_only": "Kun for GM",
    },
    "en": {
        "changed": "What changed",
        "events": "Events",
        "decisions": "Decisions",
        "npcs": "NPCs",
        "loot": "Loot and losses",
        "threads": "Open threads",
        "dice": "Dice",
        "quotes": "Quotes",
        "gm_only": "GM only",
    },
}
SCENE_SECTIONS = ("events", "decisions", "npcs", "loot", "threads", "dice", "quotes", "gm_only")


class BridgeError(Exception):
    """The bridge refused (``code`` set) or could not be reached (``code`` None)."""

    def __init__(self, message: str, code: str | None = None) -> None:
        super().__init__(message)
        self.code = code


# ---------------------------------------------------------------------------
# Markdown-ish text to HTML
# ---------------------------------------------------------------------------


def inline(text: str) -> str:
    """Escape, then ``**strong**`` and ``*em*`` (the only inline Markdown the notes use)."""
    out = html.escape(text, quote=False)
    out = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", out)
    out = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", out)
    return out


def blocks(text: str) -> str:
    """Paragraphs split on blank lines; a block of ``- `` lines becomes a list."""
    out: list[str] = []
    for block in re.split(r"\n\s*\n", (text or "").strip()):
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        if not lines:
            continue
        if all(ln.startswith(("- ", "* ")) for ln in lines):
            out.append("<ul>" + "".join(f"<li>{inline(ln[2:])}</li>" for ln in lines) + "</ul>")
        else:
            out.append(f"<p>{inline(' '.join(lines))}</p>")
    return "".join(out)


def bullets(items: list[str]) -> str:
    items = [i for i in items if i and i.strip()]
    return "<ul>" + "".join(f"<li>{inline(i.strip())}</li>" for i in items) + "</ul>" if items else ""


def clock(seconds: float) -> str:
    s = int(seconds)
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


# ---------------------------------------------------------------------------
# Pages
# ---------------------------------------------------------------------------


def both(render: Any) -> str:
    """Danish first, then English under an ``English`` heading (one page, D-087)."""
    return render("da") + "<h2>English</h2>" + render("en")


def recap_html(session: dict[str, Any]) -> str:
    return both(lambda lang: blocks(session.get(f"recap_player_{lang}", "")))


EXTRA_TITLES = {
    "da": {
        "characters": "Personer",
        "remember": "Værd at huske",
        "revealed": "Afslørede om sig selv",
        "choices": "Valg",
        "ties": "Bånd til andre",
        "hooks": "Åbne personlige hooks",
    },
    "en": {
        "characters": "Characters",
        "remember": "Worth remembering",
        "revealed": "Revealed about themselves",
        "choices": "Choices",
        "ties": "Ties to others",
        "hooks": "Open personal hooks",
    },
}
KIND_ORDER = ("fact", "name", "place", "promise", "hook", "agreement")


def extras_html(lang: str, characters: dict[str, Any] | None, remember: dict[str, Any] | None) -> str:
    """GM-only character and worth-remembering sections for the GM summary page (the recap and
    the player-facing pages never get them); citation links are left out like in the scenes."""
    titles = EXTRA_TITLES[lang]
    out: list[str] = []
    chars = (characters or {}).get("characters") or []
    if chars:
        out.append(f"<h3>{titles['characters']}</h3>")
        for c in chars:
            out.append(f"<p><strong>{inline(str(c.get('name', '')))}</strong></p>")
            for key in ("revealed", "choices", "ties", "hooks"):
                listed = bullets([p.get(lang) or "" for p in c.get(key) or []])
                if listed:
                    out.append(f"<p><em>{titles[key]}</em></p>{listed}")
    items = (remember or {}).get("items") or []
    if items:
        out.append(f"<h3>{titles['remember']}</h3>")
        out.append(bullets([i.get(lang) or "" for k in KIND_ORDER for i in items if i.get("kind") == k]
                           + [i.get(lang) or "" for i in items if i.get("kind") not in KIND_ORDER]))
    return "".join(out)


def found_html(lang: str, found: dict[str, Any] | None) -> str:
    """Found-but-not-on-a-character list (GM summary page only)."""
    from .found import HEADINGS, lines_for

    missing, unclear = lines_for(found, lang)
    if not missing and not unclear:
        return ""
    head, check, note = HEADINGS[lang]
    out = f"<h3>{head}</h3>{bullets(missing)}"
    if unclear:
        out += f"<h3>{check}</h3>{bullets(unclear)}"
    return out + f"<p><em>{note}</em></p>"


def summary_html(
    session: dict[str, Any],
    characters: dict[str, Any] | None = None,
    remember: dict[str, Any] | None = None,
    found: dict[str, Any] | None = None,
) -> str:
    def render(lang: str) -> str:
        changed = bullets(list(session.get(f"changed_{lang}") or []))
        head = f"<h3>{SECTION_TITLES[lang]['changed']}</h3>" if changed else ""
        return (
            blocks(session.get(f"summary_{lang}", ""))
            + head
            + changed
            + found_html(lang, found)
            + extras_html(lang, characters, remember)
        )

    return both(render)


def scenes_html(scenes: list[dict[str, Any]]) -> str:
    def render(lang: str) -> str:
        out: list[str] = []
        titles = SECTION_TITLES[lang]
        for scene in scenes:
            title = scene.get(f"title_{lang}") or ""
            out.append(f"<h2>{scene.get('index', '')}. {inline(title)}</h2>")
            if "start" in scene and "end" in scene:
                out.append(f"<p><em>{clock(scene['start'])} to {clock(scene['end'])}</em></p>")
            out.append(blocks(scene.get(f"summary_{lang}") or ""))
            for key in SCENE_SECTIONS:
                entries = scene.get(key) or []
                items: list[str] = []
                for e in entries:
                    text = e.get(lang) or e.get("en") or ""
                    if key == "npcs":
                        items.append(f"**{npc_name(e, lang)}**: {text}")
                    elif key == "quotes":
                        spoken = e.get("spoken") or text
                        said_da = (e.get("spoken_lang") or "da") == "da"
                        extra = f" ({text})" if lang == "en" and "spoken" in e and said_da and text != spoken else ""
                        items.append(f'"{spoken}"{extra}')
                    else:
                        items.append(text)
                listed = bullets(items)
                if listed:
                    out.append(f"<h3>{titles[key]}</h3>{listed}")
        return "".join(out)

    return both(render)


@dataclass
class Staged:
    session_id: str
    date: str
    title: str
    pages: list[dict[str, str]]


def build(session: Path) -> Staged:
    """The stage request for one session folder (notes must be written)."""
    path = session / "notes" / "notes.json"
    if not path.exists():
        raise FileNotFoundError(f"No notes in {path.parent}; run session-notes run first.")
    data = json.loads(path.read_text(encoding="utf-8"))
    s = data.get("session")
    if not s:
        raise FileNotFoundError(f"The notes in {path.parent} are not finished (no session part).")
    session_id = session_id_for(session)
    m = DATE_PREFIX.match(session.name)
    date = m.group(1) if m else datetime.fromtimestamp(path.stat().st_mtime).strftime("%Y-%m-%d")
    title = (s.get("title_da") or s.get("title_en") or session.name).strip()
    from .found import load as load_found

    summary = summary_html(s, data.get("characters"), data.get("remember"), load_found(session))
    pages = [
        {"key": "recap", "title": PAGE_TITLES["recap"], "html": recap_html(s)},
        {"key": "summary", "title": PAGE_TITLES["summary"], "html": summary},
    ]
    scenes = data.get("scenes") or []
    if scenes:
        pages.append({"key": "scenes", "title": PAGE_TITLES["scenes"], "html": scenes_html(scenes)})
    return Staged(session_id, date, title, pages)


def session_id_for(session: Path) -> str:
    sid = re.sub(r"[^A-Za-z0-9_-]+", "-", session.name).strip("-_")[:80]
    if not SESSION_ID.match(sid):
        raise ValueError(f"Cannot make a session id from the folder name {session.name!r}")
    return sid


# ---------------------------------------------------------------------------
# Bridge
# ---------------------------------------------------------------------------


def control_port() -> int:
    raw = os.environ.get("FOUNDRY_AI_CONTROL_PORT") or os.environ.get("MCP_CONTROL_PORT")
    return int(raw) if raw else DEFAULT_PORT


def control_host() -> str:
    return os.environ.get("FOUNDRY_AI_CONTROL_HOST") or os.environ.get("MCP_CONTROL_HOST") or "127.0.0.1"


def call(
    port: int,
    params: dict[str, Any],
    timeout: float = 60.0,
    host: str | None = None,
    method: str = "session_notes",
) -> Any:
    """One request on the control port (``session_notes`` unless ``method``); raises BridgeError."""
    host = host or control_host()
    request = {"id": uuid.uuid4().hex, "method": method, "params": params}
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            sock.sendall((json.dumps(request, ensure_ascii=False) + "\n").encode("utf-8"))
            buf = b""
            while b"\n" not in buf:
                chunk = sock.recv(65536)
                if not chunk:
                    break
                buf += chunk
    except OSError as exc:
        raise BridgeError(f"The bridge on {host}:{port} is not reachable: {exc}") from exc
    if not buf.strip():
        raise BridgeError(f"The bridge on port {port} closed without an answer")
    answer = json.loads(buf.split(b"\n", 1)[0].decode("utf-8"))
    error = answer.get("error")
    if error:
        raise BridgeError(error.get("message", "refused"), error.get("code"))
    return answer.get("result")


def call_tool(port: int, name: str, args: dict[str, Any], host: str | None = None) -> Any:
    """Run one of the bridge's read tools and return its JSON; raises BridgeError."""
    result = call(
        port, {"name": name, "args": args, "requestedBy": "session-notes"}, host=host, method="call_tool"
    )
    text = "".join(c.get("text", "") for c in (result or {}).get("content", [])[:1])
    if (result or {}).get("isError"):
        code = "not-connected" if re.search(r"not connected|no .*connection", text, re.I) else "tool"
        raise BridgeError(f"{name} failed: {text}", code)
    try:
        return json.loads(text)
    except ValueError:
        raise BridgeError(f"{name} did not answer with JSON: {text[:200]}", "tool") from None


@dataclass
class Outcome:
    code: int
    message: str
    item: dict[str, Any] | None = None


def _found_items(session: Path, port: int, world: str | None, runner: Any, restage: bool) -> str:
    """Make the found-items list before the first staging (the pages cannot change later).
    Raises when it should be tried again later; returns a warning when the notes go without it."""
    from . import found
    from .claude_runner import ClaudeError, UsageLimitError

    if runner is None or (found.load(session) is not None and not restage):
        return ""
    try:
        found.find(session, runner, found.inventories(port, world))
    except BridgeError as exc:
        passing = re.search(r"timed? ?out|closed|not connected|reset", str(exc), re.I)
        if exc.code in (None, "no-world", "not-connected") or passing:
            raise BridgeError(str(exc), "not-connected") from exc
        return _without(session, exc)
    except UsageLimitError as exc:
        raise BridgeError(f"the found-items check hit a usage limit: {exc}") from exc
    except ClaudeError as exc:
        return _without(session, exc)
    return ""


def _without(session: Path, exc: Exception) -> str:
    from . import found

    if found.load(session) is not None:
        return f" The found-items check failed, so the earlier list is used: {exc}"
    return f" The list of found items was left out: {exc}"


def publish(
    session: Path,
    port: int | None = None,
    world: str | None = None,
    restage: bool = False,
    runner: Any = None,
) -> Outcome:
    """Stage once, then follow the status; writes ``approved.json`` once the GM approved.
    With a ``runner`` (Claude) the found items missing from the sheets are listed first."""
    port = port or control_port()
    world = world or os.environ.get("FVTT_WORLD") or None
    staged = build(session)
    marker = session / "notes" / PUBLISHED
    item: dict[str, Any] | None = None
    warning = ""
    try:
        if not restage:
            try:
                params: dict[str, Any] = {"action": "status", "sessionId": staged.session_id}
                if world:
                    params["world"] = world
                item = call(port, params)
            except BridgeError as exc:
                if exc.code != "not-found":
                    raise
        if item is None:
            warning = _found_items(session, port, world, runner, restage)
            staged = build(session)
            params = {
                "action": "stage",
                "sessionId": staged.session_id,
                "date": staged.date,
                "title": staged.title,
                "languages": ["da", "en"],
                "pages": staged.pages,
            }
            if world:
                params["world"] = world
            item = call(port, params)
            marker.write_text(
                json.dumps(
                    {"sessionId": staged.session_id, "stagedAt": item.get("stagedAt"), "port": port}
                )
                + "\n",
                encoding="utf-8",
            )
    except BridgeError as exc:
        if exc.code in (None, "no-world", "not-connected"):
            return Outcome(EXIT_LATER, f"Not published yet: {exc}")
        return Outcome(1, f"The bridge refused: {exc} ({exc.code})")

    # The GM's yes on the Discord buttons (I-224). Only now that the notes are in: approved.json
    # ends the publish passes (auto.ps1), so writing it with the bridge away would leave them out.
    from .gm_recap import sync as sync_gm_recap

    gm_note = sync_gm_recap(session)

    approved = item.get("approvedAt")
    if approved and not (session / "notes" / APPROVED).exists():
        when = datetime.fromisoformat(approved.replace("Z", "+00:00"))
        approve(session, by=f"{item.get('approvedBy') or 'GM'} (Foundry)", now=when)
    return Outcome(0, describe(item) + warning + gm_note, item)


def describe(item: dict[str, Any]) -> str:
    status = item.get("status")
    if status == "approved":
        how = "the Recap was revealed" if item.get("approvedBy") == "reveal" else "approved"
        return f"{item['sessionId']}: approved in Foundry ({how})"
    if status == "in-foundry":
        return f"{item['sessionId']}: in Foundry, waiting for the GM to reveal or approve the Recap"
    waiting = item.get("waitingFor") or []
    if not item.get("autoPut"):
        return f"{item['sessionId']}: staged; the GM took it back (Undo), it waits for a manual put"
    if waiting:
        reasons = {
            "foundry": "Foundry to be open",
            "writes-off": '"Allow Write Operations"',
            "feature-off": 'the "Session notes" switch',
        }
        return f"{item['sessionId']}: staged, waiting for " + ", ".join(reasons.get(w, w) for w in waiting)
    return f"{item['sessionId']}: staged, going into Foundry now"
