from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from session_notes import found
from session_notes.publish import EXIT_LATER, BridgeError, build, publish

from test_publish import SCENES, SESSION, FakeBridge, item

SHEETS = {
    "a1": {"name": "Gideon", "items": [{"name": "Diamond", "type": "loot", "quantity": 1}, {"name": "Bless", "type": "spell"}]},
}


def make_session(root: Path, name: str) -> Path:
    s = root / name
    (s / "notes").mkdir(parents=True)
    scenes = [{**SCENES[0], "loot": [{"en": "Gideon finds a key", "cites": ["u000001"]}]}]
    (s / "notes" / "notes.json").write_text(
        json.dumps({"roster": {}, "names": {}, "scenes": scenes, "session": SESSION}), encoding="utf-8"
    )
    return s


def entry(**over: Any) -> dict[str, Any]:
    base = {
        "ref": "",
        "who": "Gideon",
        "what_en": "library key",
        "what_da": "biblioteksnøgle",
        "status": "missing",
        "match": "",
        "question_en": "",
        "question_da": "",
        "cites": [],
    }
    base.update(over)
    return base


class Claude:
    def __init__(self, *items: dict[str, Any]) -> None:
        self.items = list(items)
        self.prompts: list[str] = []

    def __call__(self, prompt: str, schema: dict[str, Any], model: str, effort: str = "low") -> dict[str, Any]:
        self.prompts.append(prompt)
        return {"items": self.items}


def bridge(result: Any = None) -> FakeBridge:
    def handler(p: dict[str, Any]) -> dict[str, Any]:
        if "action" in p:
            if p["action"] == "status":
                return {"error": {"message": "No session notes", "code": "not-found"}}
            return {"result": item()}
        if result is not None:
            return {"result": result}
        data = {"characters": [{"id": "a1", "name": "Gideon"}]} if p["name"] == "list-characters" else SHEETS["a1"]
        return {"result": {"content": [{"type": "text", "text": json.dumps(data)}]}}

    return FakeBridge(handler)


def test_inventories_drop_spells(tmp_path: Path) -> None:
    b = bridge()
    try:
        assert found.inventories(b.port) == {"Gideon": ["Diamond"]}
    finally:
        b.close()


def test_missing_item_reaches_the_gm_summary_only(tmp_path: Path) -> None:
    s = make_session(tmp_path, "2026-10-03_0913-a")
    claude = Claude(entry(), entry(what_en="rope", status="there"), entry(what_en="drawing", status="unclear", question_en="Taken?", question_da="Taget?"))
    b = bridge()
    try:
        outcome = publish(s, port=b.port, runner=claude)
    finally:
        b.close()
    assert outcome.code == 0
    assert '"Diamond"' in claude.prompts[0]
    staged = next(r for r in b.requests if r["params"].get("action") == "stage")
    pages = {p["key"]: p["html"] for p in staged["params"]["pages"]}
    assert "Found, not on a character" in pages["summary"]
    assert "Gideon: library key (2026-10-03)" in pages["summary"]
    assert "Taken?" in pages["summary"] and "rope" not in pages["summary"]
    assert "library key" not in pages["recap"] and "library key" not in pages["scenes"]


def test_publish_waits_when_foundry_is_closed(tmp_path: Path) -> None:
    s = make_session(tmp_path, "2026-10-03_0913-a")
    closed = {"content": [{"type": "text", "text": "Error: Foundry VTT module not connected."}], "isError": True}
    b = bridge(closed)
    try:
        assert publish(s, port=b.port, runner=Claude()).code == EXIT_LATER
    finally:
        b.close()
    assert not any(r["params"].get("action") == "stage" for r in b.requests)


def test_open_items_carry_over_until_added_or_dropped(tmp_path: Path) -> None:
    first = make_session(tmp_path, "2026-10-03_0913-a")
    found.find(first, Claude(entry()), {"Gideon": []})
    key = found.open_items(found.load(first))[0]["id"]

    second = make_session(tmp_path, "2026-10-10_0913-b")
    silent = Claude()  # Claude forgets the earlier item: it stays open, with its first date
    found.find(second, silent, {"Gideon": []})
    assert key in silent.prompts[0]
    assert found.open_items(found.load(second))[0]["when"] == "2026-10-03"

    third = make_session(tmp_path, "2026-10-17_0913-c")
    found.find(third, Claude(entry(ref=key, status="there")), {"Gideon": ["Key"]})
    assert found.open_items(found.load(third)) == []

    found.drop(second, key)
    fourth = make_session(tmp_path, "2026-10-12_0913-d")
    assert found.earlier_open(fourth) == []
    with pytest.raises(ValueError):
        found.drop(second, "nope")


def test_rerun_keeps_drops_and_other_world_waits(tmp_path: Path) -> None:
    s = make_session(tmp_path, "2026-10-03_0913-a")
    later = make_session(tmp_path, "2026-10-10_0913-b")
    found.find(s, Claude(entry()), {"Gideon": []})
    key = found.open_items(found.load(s))[0]["id"]
    found.find(later, Claude(), {"Gideon": []})
    found.drop(s, key)
    assert found.open_items(found.load(later)) == []
    found.find(s, Claude(), {"Gideon": []})  # a rerun that says nothing keeps the drop
    assert [i["dropped"] for i in found.load(s)["items"]] == [True]
    b = bridge()
    try:
        with pytest.raises(BridgeError) as err:
            found.inventories(b.port, "curse-of-strahd")
    finally:
        b.close()
    assert err.value.code == "not-connected"


def test_no_list_no_section(tmp_path: Path) -> None:
    s = make_session(tmp_path, "2026-10-03_0913-a")
    assert "Found, not on a character" not in build(s).pages[1]["html"]
    assert found.message(None, "en") == ""
