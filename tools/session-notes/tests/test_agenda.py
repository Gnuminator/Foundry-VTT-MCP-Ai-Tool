"""The table agenda: open questions carry over and later House rules settle them."""

from __future__ import annotations

import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from session_notes import agenda, cli


def line(i: str, start: float) -> SimpleNamespace:
    return SimpleNamespace(id=i, start=start)


def scene(*items: tuple[str, str, str]) -> dict:
    return {
        "table": [
            {"topic": topic, "en": en, "da": da, "cites": ["u000001"]} for topic, en, da in items
        ]
    }


S0, S1 = "2026-11-22_1906-discord", "2026-12-06_1900-discord"


def test_proposed_and_open_items_become_agenda_items(tmp_path: Path) -> None:
    notes = [
        scene(
            ("proposed", "Use the 2024 rules or house rules", "2024-regler eller husregler"),
            ("open", "Who brings snacks", "Hvem tager snacks med"),
            ("house_rules", "No permadeath", "Ingen permadeath"),
        )
    ]
    result = agenda.update(tmp_path, S0, notes, [line("u000001", 518.0)])
    assert [i["status"] for i in result["items"]] == ["open", "open"]
    assert {i["topic"] for i in result["items"]} == {"proposed", "open"}
    assert result["items"][0]["source"]["time"] == "00:08:38"
    assert json.loads((tmp_path / agenda.AGENDA_FILE).read_text(encoding="utf-8"))["items"]


def test_later_house_rule_settles_with_link(tmp_path: Path) -> None:
    s0 = [
        scene(
            ("proposed", "Fumble rule on a natural one", "Fumble-regel ved en 1'er"),
            ("proposed", "Potion cost in gold", "Pris på potions"),
            ("proposed", "Help action rule", "Help-regel"),
        )
    ]
    agenda.update(tmp_path, S0, s0, [line("u000001", 10.0)])
    s1 = [scene(("house_rules", "Fumble rule: a natural one fumbles", "Fumble-regel: en 1'er fumbler"))]
    result = agenda.update(tmp_path, S1, s1, [line("u000001", 125.0)])
    by_en = {i["en"]: i for i in result["items"]}
    settled = by_en["Fumble rule on a natural one"]
    assert settled["status"] == "settled"
    assert settled["settledBy"]["session"] == S1
    assert settled["settledBy"]["time"] == "00:02:05"
    assert len(agenda.open_items(result)) == 2


def test_same_session_house_rule_does_not_settle(tmp_path: Path) -> None:
    notes = [scene(("proposed", "Fumble rule", "x"), ("house_rules", "Fumble rule agreed", "y"))]
    result = agenda.update(tmp_path, S0, notes, [line("u000001", 1.0)])
    assert result["items"][0]["status"] == "open"


def test_rerun_keeps_hand_status_and_manual_settle(tmp_path: Path) -> None:
    notes = [scene(("open", "Who brings snacks", "snacks"))]
    result = agenda.update(tmp_path, S0, notes, [line("u000001", 1.0)])
    iid = result["items"][0]["id"]
    agenda.set_status(tmp_path, iid[:4], "dropped")
    again = agenda.update(tmp_path, S0, notes, [line("u000001", 1.0)])
    assert again["items"][0]["status"] == "dropped"
    with pytest.raises(ValueError):
        agenda.set_status(tmp_path, "zzzz", "settled")


def test_full_list_shows_unsorted_lines_in_both_languages(tmp_path: Path) -> None:
    notes = [scene(("proposed", "Fumble rule", "Fumble-regel"))]
    result = agenda.update(tmp_path, S0, notes, [line("u000001", 3.0)])
    assert "## Not sorted yet\n\n- Fumble rule" in agenda.render(result, "en")
    assert "## Ikke sorteret endnu" in agenda.render(result, "da")
    assert "## Settled\n\nNone" in agenda.render(result, "en")


def sorted_scene(*items: tuple[str, str]) -> dict:
    """(kind, en) pairs as proposed lines."""
    return {
        "table": [
            {"topic": "open", "kind": kind, "en": en, "da": en, "cites": ["u000001"]} for kind, en in items
        ]
    }


S2, S3 = "2026-12-13_1900-discord", "2026-12-20_1900-discord"
ONE = [line("u000001", 1.0)]


def by_en(result: dict) -> dict:
    return {i["en"]: i for i in result["items"]}


def test_note_has_gm_lines_only_and_trouble_and_chatter_are_kept_as_dropped(tmp_path: Path) -> None:
    notes = [
        sorted_scene(
            ("gm", "Will damage reduction be said aloud"),
            ("rules", "How long is a short rest"),
            ("trouble", "The image did not show"),
            ("chatter", "Loose tiles at home"),
        )
    ]
    result = agenda.update(tmp_path, S0, notes, ONE)
    note = agenda.render_note(result, "en", S0)
    assert "**For the GM to decide**\n\n- Will damage reduction be said aloud" in note
    assert "image" not in note and "tiles" not in note and "short rest" not in note
    assert "Rules we looked up" not in note
    items = by_en(result)
    assert items["The image did not show"]["status"] == items["Loose tiles at home"]["status"] == "dropped"
    assert "The image did not show" in agenda.render(result, "en")


def test_gm_name_comes_from_the_transcript(tmp_path: Path) -> None:
    gm = SimpleNamespace(id="u000001", start=1.0, player="Robin", character="GM")
    result = agenda.update(tmp_path, S0, [sorted_scene(("gm", "Weekday instead of Sunday"))], [gm])
    assert "**For Robin to decide**" in agenda.render_note(result, "en", S0)
    assert "**Robin afgør**" in agenda.render_note(result, "da", S0)


def test_rules_answer_goes_out_only_after_approval(tmp_path: Path) -> None:
    result = agenda.update(tmp_path, S0, [sorted_scene(("rules", "How long is a short rest"))], ONE)
    iid = result["items"][0]["id"]
    (tmp_path / S0 / "notes").mkdir(parents=True)
    with pytest.raises(ValueError):
        agenda.approve(tmp_path, [iid])
    agenda.apply_sorting(
        tmp_path,
        [{"id": iid[:4], "kind": "rules", "en": "Short rest: 1 hour.", "da": "Short rest: 1 time.", "book": "Player's Handbook"}],
    )
    agenda.write_session_pages(tmp_path, S0)
    assert not (tmp_path / S0 / "notes" / "rules.en.md").exists()
    assert "Short rest: 1 hour" not in agenda.render_note(agenda.load(tmp_path), "en", S0)
    agenda.approve(tmp_path, [iid])
    agenda.write_session_pages(tmp_path, S0)
    rules = (tmp_path / S0 / "notes" / "rules.en.md").read_text(encoding="utf-8")
    assert "**Rules we looked up**\n\n- Short rest: 1 hour. (Player's Handbook)" in rules
    assert "Short rest: 1 time." in (tmp_path / S0 / "notes" / "rules.da.md").read_text(encoding="utf-8")
    # a later session does not repeat it, and a re-run keeps the OK
    later = agenda.update(tmp_path, S1, [sorted_scene(("gm", "Something new entirely"))], ONE)
    assert "Short rest" not in agenda.render_note(later, "en", S1)
    again = agenda.update(tmp_path, S0, [sorted_scene(("rules", "How long is a short rest"))], ONE)
    assert by_en(again)["How long is a short rest"]["approved"] is True


def approved_rule(root: Path, question: str = "How long is a short rest") -> str:
    result = agenda.update(root, S0, [sorted_scene(("rules", question))], ONE)
    iid = result["items"][0]["id"]
    agenda.apply_sorting(root, [{"id": iid, "kind": "rules", "en": "An hour.", "book": "Player's Handbook"}])
    agenda.approve(root, [iid])
    return iid


def test_a_retracted_answer_leaves_the_part_everyone_sees(tmp_path: Path) -> None:
    iid = approved_rule(tmp_path)
    for kind in ("unclear", "gm", "trouble"):
        agenda.apply_sorting(tmp_path, [{"id": iid, "kind": kind}])
        assert agenda.render_rules(agenda.load(tmp_path), "en", S0) == ""
    assert "answer" not in agenda.load(tmp_path)["items"][0]


def test_cli_drop_clears_the_page_of_an_older_session(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("FVTT_SESSIONS_DIR", str(tmp_path))
    (tmp_path / S0 / "notes").mkdir(parents=True)
    iid = approved_rule(tmp_path)
    agenda.write_session_pages(tmp_path, S0)
    (tmp_path / S1 / "notes").mkdir(parents=True)
    agenda.update(tmp_path, S1, [], ONE)
    assert cli.main(["agenda", "--drop", iid]) == 0
    assert not (tmp_path / S0 / "notes" / "rules.en.md").exists()
    assert cli.main(["agenda", "--approve", iid, "--session", "2027-09-09_0000-discord"]) == 1


def test_rerun_of_an_old_session_keeps_the_raise_mark(tmp_path: Path) -> None:
    first = [sorted_scene(("gm", "Damage reduction said aloud"))]
    agenda.update(tmp_path, S0, first, ONE)
    agenda.update(tmp_path, S1, [], ONE)
    agenda.update(tmp_path, S2, [sorted_scene(("gm", "Damage reduction said aloud again"))], ONE)
    again = agenda.update(tmp_path, S0, first, ONE)
    assert by_en(again)["Damage reduction said aloud"]["status"] == "open"


def test_two_house_rules_on_one_question_keep_the_ok(tmp_path: Path) -> None:
    result = agenda.update(tmp_path, S0, [sorted_scene(("rules", "Potion drinking action cost"))], ONE)
    iid = result["items"][0]["id"]
    house = [
        scene(
            ("house_rules", "Potion drinking costs a bonus action", "x"),
            ("house_rules", "Potion drinking costs no action for allies", "y"),
        )
    ]
    agenda.update(tmp_path, S1, house, ONE)
    agenda.approve(tmp_path, [iid])
    again = agenda.update(tmp_path, S1, house, ONE)
    assert again["items"][0]["approved"] is True
    with pytest.raises(ValueError):  # a book answer never replaces the house rule
        agenda.apply_sorting(tmp_path, [{"id": iid, "kind": "rules", "en": "An action.", "book": "PHB"}])
    older = agenda.update(tmp_path, S0, [sorted_scene(("rules", "Potion drinking action cost"))], ONE)
    assert older["items"][0]["answer"]["house"] == S1


def test_approved_answer_survives_notes_that_no_longer_hold_the_line(tmp_path: Path) -> None:
    approved_rule(tmp_path)
    after = agenda.update(tmp_path, S0, [sorted_scene(("gm", "Something else entirely"))], ONE)
    assert "An hour." in agenda.render_rules(after, "en", S0)


def test_apply_sorting_changes_nothing_when_one_entry_is_bad(tmp_path: Path) -> None:
    result = agenda.update(tmp_path, S0, [scene(("open", "Who brings snacks", "x"))], ONE)
    iid = result["items"][0]["id"]
    for bad in (
        [{"id": iid, "kind": "trouble"}, {"id": "zzzz", "kind": "gm"}],
        [{"id": iid, "kind": "nonsense"}],
        [{"id": iid, "kind": "gm", "en": "no book for a GM line", "book": "x"}],
        [{"id": iid, "kind": "trouble", "en": "no text for trouble"}],
        [{"id": iid, "kind": "rules", "en": "no book"}],
    ):
        with pytest.raises(ValueError):
            agenda.apply_sorting(tmp_path, bad)
    assert "kind" not in agenda.load(tmp_path)["items"][0]


def test_gm_line_can_be_reworded_and_the_wording_survives_a_rerun(tmp_path: Path) -> None:
    notes = [sorted_scene(("gm", "The table wants damage reduction announced"))]
    result = agenda.update(tmp_path, S0, notes, ONE)
    agenda.apply_sorting(
        tmp_path,
        [{"id": result["items"][0]["id"], "kind": "gm", "en": "Will you say reductions aloud?", "da": "Siger du det højt?"}],
    )
    again = agenda.update(tmp_path, S0, notes, ONE)
    assert "- Will you say reductions aloud?" in agenda.render_note(again, "en", S0)
    assert "- Siger du det højt?" in agenda.render_note(again, "da", S0)


def test_unclear_rule_goes_to_the_gm(tmp_path: Path) -> None:
    result = agenda.update(tmp_path, S0, [sorted_scene(("rules", "Cover through allies"))], ONE)
    agenda.apply_sorting(tmp_path, [{"id": result["items"][0]["id"], "kind": "unclear"}])
    note = agenda.render_note(agenda.load(tmp_path), "en", S0)
    assert "- Cover through allies: not clear, the GM decides" in note


def test_house_rule_wins_over_the_book_and_needs_a_new_ok(tmp_path: Path) -> None:
    result = agenda.update(tmp_path, S0, [sorted_scene(("rules", "Potion drinking action cost"))], ONE)
    iid = result["items"][0]["id"]
    agenda.apply_sorting(tmp_path, [{"id": iid, "kind": "rules", "en": "An action.", "book": "Player's Handbook"}])
    agenda.approve(tmp_path, [iid])
    house = [scene(("house_rules", "Potion drinking costs a bonus action", "x"))]
    after = agenda.update(tmp_path, S1, house, ONE)
    item = after["items"][0]
    assert item["answer"]["book"] == "house rule" and item["status"] == "open" and "approved" not in item
    agenda.approve(tmp_path, [iid])
    final = agenda.update(tmp_path, S1, house, ONE)  # a re-run keeps the OK
    assert final["items"][0]["approved"] is True
    assert "- Potion drinking costs a bonus action (house rule)" in agenda.render_note(final, "en", S1)
    gone = agenda.update(tmp_path, S1, [scene(("open", "Something else", "x"))], ONE)
    assert "answer" not in next(i for i in gone["items"] if i["id"] == iid)


def test_gm_line_not_raised_for_two_sessions_drops_off(tmp_path: Path) -> None:
    first = [sorted_scene(("gm", "Weekday instead of Sunday"), ("gm", "Damage reduction said aloud"))]
    agenda.update(tmp_path, S0, first, ONE)
    agenda.update(tmp_path, S1, [sorted_scene(("gm", "Damage reduction said aloud again"))], ONE)
    second = agenda.update(tmp_path, S2, [], ONE)
    items = by_en(second)
    assert items["Weekday instead of Sunday"]["status"] == "dropped"
    assert items["Weekday instead of Sunday"]["expired"] is True
    # raised again in the second session: no second copy, and it lives on
    assert items["Damage reduction said aloud"]["status"] == "open"
    assert "Damage reduction said aloud again" not in items
    third = agenda.update(tmp_path, S3, [], ONE)
    assert by_en(third)["Damage reduction said aloud"]["status"] == "dropped"
    # a test recording never ages the lines
    agenda.update(tmp_path, "2027-01-01_1000-discord-test", [], ONE)
    fresh = tmp_path / "fresh"
    agenda.update(fresh, S0, first, ONE)
    agenda.update(fresh, "2026-11-23_1000-discord-test", [], ONE)
    tested = agenda.update(fresh, S1, [], ONE)
    assert by_en(tested)["Weekday instead of Sunday"]["status"] == "open"


def test_reworded_rerun_keeps_status_and_single_word_never_auto_settles(tmp_path: Path) -> None:
    first = [scene(("proposed", "Fumble rule on a natural one", "x"), ("proposed", "Snacks", "snacks"))]
    result = agenda.update(tmp_path, S0, first, [line("u000001", 1.0)])
    fumble = next(i for i in result["items"] if i["en"].startswith("Fumble"))
    agenda.set_status(tmp_path, fumble["id"], "dropped")
    reworded = [scene(("proposed", "A fumble rule for a natural one", "x"), ("proposed", "Snacks", "snacks"))]
    again = agenda.update(tmp_path, S0, reworded, [line("u000001", 1.0)])
    assert {i["en"]: i["status"] for i in again["items"]}["A fumble rule for a natural one"] == "dropped"
    later = agenda.update(tmp_path, S1, [scene(("house_rules", "Snacks are free", "snacks"))], [line("u000001", 1.0)])
    assert any(i["en"] == "Snacks" and i["status"] == "open" for i in later["items"])


def test_corrupt_file_is_kept_aside_and_pages_follow_hand_changes(tmp_path: Path) -> None:
    (tmp_path / agenda.AGENDA_FILE).write_text("{nope", encoding="utf-8")
    result = agenda.update(tmp_path, S0, [scene(("open", "Who brings snacks", "snacks"))], [line("u000001", 1.0)])
    assert (tmp_path / "table-agenda.json.bak").read_text(encoding="utf-8") == "{nope"
    agenda.set_status(tmp_path, result["items"][0]["id"], "dropped")
    assert "## Dropped\n\n- Who brings snacks" in (tmp_path / "table-agenda.en.md").read_text(encoding="utf-8")


def test_cli_applies_approves_and_writes_the_note(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    result = agenda.update(tmp_path, S0, [sorted_scene(("rules", "How long is a short rest"))], ONE)
    iid = result["items"][0]["id"]
    (tmp_path / S0 / "notes").mkdir(parents=True)
    ops = tmp_path / "sort.json"
    ops.write_text(json.dumps([{"id": iid, "kind": "rules", "en": "1 hour.", "book": "Player's Handbook"}]))
    monkeypatch.setenv("FVTT_SESSIONS_DIR", str(tmp_path))
    assert cli.main(["agenda", "--apply", str(ops), "--gm", "Robin"]) == 0
    assert cli.main(["agenda", "--approve", iid]) == 0
    assert "1 hour. (Player's Handbook)" in (tmp_path / S0 / "notes" / "agenda.en.md").read_text(encoding="utf-8")
    assert cli.main(["agenda", "--approve", "zzzz"]) == 1


def test_hand_reopen_sticks_and_stale_auto_settle_reverts(tmp_path: Path) -> None:
    s0 = [scene(("proposed", "Fumble rule on a natural one", "Fumble-regel ved en 1'er"))]
    agenda.update(tmp_path, S0, s0, [line("u000001", 10.0)])
    s1 = [scene(("house_rules", "Fumble rule: a natural one fumbles", "Fumble-regel: en 1'er fumbler"))]
    settled = agenda.update(tmp_path, S1, s1, [line("u000001", 5.0)])
    iid = settled["items"][0]["id"]
    assert settled["items"][0]["status"] == "settled"
    # the notes of S1 are re-run without the rule line: the automatic settle goes back
    reverted = agenda.update(tmp_path, S1, [scene(("open", "Something else", "x"))], [line("u000001", 5.0)])
    assert reverted["items"][0]["status"] == "open" and "settledBy" not in reverted["items"][0]
    # settle again, then Danni reopens by hand: a re-run of S1 leaves it open
    agenda.update(tmp_path, S1, s1, [line("u000001", 5.0)])
    agenda.set_status(tmp_path, iid[:4], "open")
    again = agenda.update(tmp_path, S1, s1, [line("u000001", 5.0)])
    assert next(i for i in again["items"] if i["id"] == iid)["status"] == "open"
