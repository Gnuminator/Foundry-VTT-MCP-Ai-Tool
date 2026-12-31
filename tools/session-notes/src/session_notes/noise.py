"""Which uncertain words are worth asking about on the names check page (I-227).

Three rules, applied by ``check.sync``:

1. An ordinary word (in the pipeline's word lists, or heard clearly in lowercase at least twice
   across the recordings) is left out, unless it is close to a party character or almost the same
   as another known name.
2. A word heard once that looks like no known name is folded away as "Probably nothing".
3. So is a common first name or a brand, unless it is close to a party character or a player, or
   almost the same as a known name.

Nothing is stored for a folded word that nobody answers, so it can come up again another night.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from pathlib import Path

from .model import UNCERTAIN_BELOW, Line, apply_speakers, is_gm, load_timeline

# Ordinary words that are also part of a campaign name, so they still count inside one.
KEEP_IN_NAMES = frozenset({"rose", "thorn", "mad", "death", "rage"})
NEAR_PARTY = 0.75  # "Jord" for "Jorr"
ALMOST = 0.86  # nearly the same spelling as a known name
FOLD_UNDER = 0.6  # like no known name
LOWERCASE_HEARD = 2
_DATED = re.compile(r"^\d{4}-\d{2}-\d{2}")
_LABEL = re.compile(r"^\s*([^()]*?)\s*\(([^()]*)\)\s*$")
_WORD = re.compile(r"\w+")
_EDGE = re.compile(r"^[^\w]+|[^\w]+$", re.UNICODE)


def like(word: str, parts: set[str]) -> float:
    """The closest match of ``word`` among the name parts, 0 to 1."""
    low = word.casefold()
    return max((SequenceMatcher(None, low, p).ratio() for p in parts if len(p) >= 3), default=0.0)


def name_parts(names: list[str], ordinary: frozenset[str]) -> dict[str, str]:
    """``{part: name}``: every known name and its words, where an ordinary word inside a longer
    name ("Herr" in "Herr Durst") does not count."""
    out: dict[str, str] = {}
    for name in names:
        out.setdefault(name.casefold(), name)
        words = _WORD.findall(name)
        for word in words:
            low = word.casefold()
            if len(low) < 3 or (len(words) > 1 and low in ordinary and low not in KEEP_IN_NAMES):
                continue
            out.setdefault(low, name)
    return out


def recordings(session: Path) -> list[Path]:
    """This session and the other recordings beside it: dated folders, test runs left out."""
    others = []
    try:
        for p in sorted(session.parent.iterdir()):
            if p != session and _DATED.match(p.name) and "test" not in p.name.lower():
                others.append(p)
    except OSError:
        pass
    return [p for p in [session, *others] if (p / "timeline" / "timeline.jsonl").exists()]


@dataclass
class Table:
    """What the recordings say about who plays and which words are ordinary speech."""

    lowercase: frozenset[str] = frozenset()
    party: set[str] = field(default_factory=set)  # words of the player characters' names
    players: set[str] = field(default_factory=set)


def _words(text: str) -> set[str]:
    return {w.casefold() for w in _WORD.findall(text) if len(w) >= 3}


def _add_speaker(player: str, character: str, table: Table) -> None:
    """One speaker: ``"Jorr (Ask)"`` in either field, or the character and the player apart. A
    table microphone (``table``/``table``) says nothing."""
    labelled = False
    for label in (character, player):
        m = _LABEL.match(label)
        if m:
            labelled = True
            if not is_gm(m.group(1)):
                table.party.update(_words(m.group(1)))
            table.players.update(_words(m.group(2)))
    if labelled or not character or character == player:
        return
    if not is_gm(character):
        table.party.update(_words(character))
    table.players.update(_words(player))


def _speakers(folder: Path, lines: list[Line]) -> Table:
    """The party and players one recording names (its lines, and ``speakers.json``)."""
    table = Table()
    for line in lines:
        _add_speaker(line.player, line.character, table)
    path = folder / "speakers.json"
    if path.exists():
        try:
            entries = json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            entries = {}
        for entry in entries.values() if isinstance(entries, dict) else []:
            if isinstance(entry, dict):
                _add_speaker(str(entry.get("player") or ""), str(entry.get("character") or ""), table)
    return table


def _borrowed(session: Path) -> Table:
    """A table recording has one speaker for everyone: take the speakers of the latest earlier
    recording that names a party, or else of the first later one."""
    others = recordings(session)[1:]
    earlier = [p for p in others if p.name < session.name]
    for folder in [*reversed(earlier), *(p for p in others if p.name > session.name)]:
        try:
            lines = apply_speakers(load_timeline(folder / "timeline" / "timeline.jsonl"), folder)
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            continue  # another night's damaged file does not stop this one
        table = _speakers(folder, lines)
        if table.party:
            return table
    return Table()


def _lowercase_words(folder: Path) -> list[str]:
    """Words heard clearly in lowercase; an unreadable file or line adds nothing."""
    out = []
    try:
        rows = (folder / "timeline" / "timeline.jsonl").read_text(encoding="utf-8-sig").splitlines()
    except (OSError, ValueError):
        return out
    for raw in rows:
        try:
            words = json.loads(raw).get("words") or []
            for w in words:
                core = _EDGE.sub("", str(w.get("word", "")).strip())
                if len(core) >= 3 and core.islower() and w.get("probability", 1.0) >= UNCERTAIN_BELOW:
                    out.append(core.casefold())
        except (ValueError, TypeError, AttributeError):
            continue
    return out


def read_table(session: Path, lines: list[Line]) -> Table:
    table = _speakers(session, lines)
    if not table.party:
        table = _borrowed(session)
    lower: Counter[str] = Counter()
    for folder in recordings(session):
        lower.update(_lowercase_words(folder))
    table.lowercase = frozenset(w for w, n in lower.items() if n >= LOWERCASE_HEARD)
    return table


def is_left_out(word: str, ordinary: frozenset[str], known: set[str], party: set[str]) -> bool:
    """Rule 1: an ordinary word that is not close enough to any name to be a mishearing of it."""
    if word.casefold() not in ordinary:
        return False
    return like(word, known) < ALMOST and like(word, party) < NEAR_PARTY


def is_folded(
    variants: list[str], count: int, common: frozenset[str], known: set[str], party: set[str], players: set[str]
) -> bool:
    """Rules 2 and 3, for an entry after its spellings are merged."""
    close = any(like(v, party) >= NEAR_PARTY or like(v, known) >= ALMOST for v in variants)
    if close:
        return False
    if any(v.casefold() in common for v in variants) and not any(like(v, players) >= NEAR_PARTY for v in variants):
        return True
    return count == 1 and all(like(v, known | party) < FOLD_UNDER for v in variants)
