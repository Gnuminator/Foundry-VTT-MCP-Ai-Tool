"""Which uncertain words the names page asks about (I-227). All names here are made up."""

from __future__ import annotations

import json
from pathlib import Path

from session_notes import check, noise

Words = list[tuple[str, float]]


def _recording(folder: Path, rows: list[Words], speakers: dict | None = None) -> Path:
    tl = folder / "timeline"
    tl.mkdir(parents=True)
    with (tl / "timeline.jsonl").open("w", encoding="utf-8") as fh:
        for i, words in enumerate(rows):
            fh.write(
                json.dumps(
                    {
                        "start": i * 10.0,
                        "end": i * 10.0 + 5,
                        "speaker": "table",
                        "player": "table",
                        "text": " ".join(w for w, _ in words),
                        "words": [
                            {"start": i * 10.0 + k, "end": i * 10.0 + k + 1, "word": w, "probability": p}
                            for k, (w, p) in enumerate(words)
                        ],
                    }
                )
                + "\n"
            )
    if speakers:
        (folder / "speakers.json").write_text(json.dumps(speakers), encoding="utf-8")
    return folder


PARTY = {"a": {"player": "Qorvax (Pernille)"}, "b": {"player": "GM (Mette)"}}

# "Zzyl" is in no word list; said clearly in lowercase twice it counts as ordinary speech.
# "Qorvaz" is close to the character Qorvax; "Plombeth" is like nothing; "Claudia" is a first name.
ROWS = [
    [("Vi", 0.9), ("så", 0.9), ("Zzyl", 0.2), ("der", 0.9)],
    [("men", 0.9), ("zzyl", 0.9), ("og", 0.9), ("zzyl", 0.9), ("igen", 0.9)],
    [("Og", 0.9), ("så", 0.9), ("Qorvaz", 0.3), ("kom", 0.9)],
    [("Og", 0.9), ("så", 0.9), ("Plombeth", 0.3), ("kom", 0.9)],
    [("Og", 0.9), ("så", 0.9), ("Claudia", 0.3), ("kom", 0.9)],
    [("Og", 0.9), ("så", 0.9), ("Claudia", 0.3), ("igen", 0.9)],
    [("Og", 0.9), ("så", 0.9), ("Den", 0.3), ("kom", 0.9)],
]


def _session(tmp_path: Path) -> Path:
    session = _recording(tmp_path / "2027-05-05_1900-table", ROWS)
    _recording(tmp_path / "2027-05-01_1900-discord", [[("hej", 0.9)]], PARTY)
    (session / "names.txt").write_text("Den Vintergaard\n", encoding="utf-8")
    return session


def _page(session: Path, lang: str = "en") -> str:
    return check.page_path(session, lang).read_text(encoding="utf-8")


def _split(page: str) -> tuple[str, str]:
    main, _, fold = page.split("<!-- facts -->")[0].partition("> [!question]-")
    return main, fold


def test_ordinary_words_are_left_out_and_named_with_counts_on_the_last_line(tmp_path: Path) -> None:
    session = _session(tmp_path)
    report = check.sync(session)
    page = _page(session)
    assert "### Zzyl" not in page and "### Den" not in page  # "Den" inside a longer name does not count
    last = page.strip().splitlines()[-1]
    assert last.startswith("**Left out as ordinary words:**") and "Zzyl 1" in last and "Den 1" in last
    assert report.left_out >= 2
    assert "Udeladt som almindelige ord" in _page(session, "da")


def test_party_words_stay_and_unlikely_and_common_names_are_folded(tmp_path: Path) -> None:
    session = _session(tmp_path)
    report = check.sync(session)
    main, fold = _split(_page(session))
    assert "### Qorvaz" in main  # close to a character taken from the earlier recording
    assert "### Plombeth" in fold and "### Claudia" in fold  # heard twice, still a first name
    assert report.folded == 2
    assert "Probably nothing (2, click to open)" in _page(session)


def test_a_name_that_is_also_ordinary_stays_when_it_is_a_campaign_word(tmp_path: Path) -> None:
    parts = noise.name_parts(["Thorn and Rose", "Herr Vintergaard"], frozenset({"rose", "herr", "and"}))
    assert "rose" in parts and "thorn" in parts and "herr" not in parts and "and" not in parts


def test_an_answer_typed_in_the_fold_is_read_like_any_other(tmp_path: Path) -> None:
    session = _session(tmp_path)
    check.sync(session)
    path = check.page_path(session, "en")
    lines = _page(session).splitlines()
    at = lines.index("> ### Plombeth")
    answer = next(i for i in range(at, len(lines)) if lines[i] == "> Answer:")
    lines[answer] = "> Answer: Plombert"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    report = check.sync(session)
    assert report.new_answers == 1
    main, fold = _split(_page(session))
    assert "### Plombeth" in main and "### Plombeth" not in fold  # answered: back in the main list
    assert "Status: applied in the notes" in main


def test_an_untouched_folded_word_stores_nothing(tmp_path: Path) -> None:
    session = _session(tmp_path)
    check.sync(session)
    check.sync(session)
    assert not (session / check.ANSWERS_FILE).exists()
    assert "### Plombeth" in _split(_page(session))[1]


def test_an_answered_word_that_is_now_ordinary_keeps_its_answer(tmp_path: Path) -> None:
    session = _session(tmp_path)
    page = session / "notes" / f"{check.PAGE}.en.md"
    page.parent.mkdir(parents=True)
    page.write_text("## Names\n### Zzyl\nAnswer: not a name\n", encoding="utf-8")
    report = check.sync(session)
    assert report.new_answers == 1 and not report.unknown
    text = _page(session)
    assert "### Zzyl" in _split(text)[0] and "marked as not a name" in text
    assert "Zzyl" not in text.strip().splitlines()[-1]
    check.sync(session)
    assert "### Zzyl" in _page(session)


def test_party_comes_from_the_session_itself_before_any_other_recording(tmp_path: Path) -> None:
    session = _session(tmp_path)
    (session / "speakers.json").write_text(json.dumps({"a": {"player": "Brindle (Ole)"}}), encoding="utf-8")
    table = noise.read_table(session, [])
    assert table.party == {"brindle"} and table.players == {"ole"}


def test_party_is_read_from_separate_player_and_character_fields(tmp_path: Path) -> None:
    session = _session(tmp_path)
    (session / "speakers.json").write_text(
        json.dumps({"a": {"player": "Pernille", "character": "Qorvax"}, "b": {"player": "Mette", "character": "GM"}}),
        encoding="utf-8",
    )
    table = noise.read_table(session, [])
    assert table.party == {"qorvax"} and table.players == {"pernille", "mette"}


def test_a_damaged_neighbouring_recording_does_not_stop_the_check(tmp_path: Path) -> None:
    session = _session(tmp_path)
    broken = tmp_path / "2027-05-02_1900-discord" / "timeline"
    broken.mkdir(parents=True)
    (broken / "timeline.jsonl").write_text('{"words": [{"word": "x", "probability": null}]}\n{"wor', encoding="utf-8")
    assert check.sync(session).entries > 0


def test_a_new_answer_covers_the_spellings_the_page_listed(tmp_path: Path) -> None:
    session = _session(tmp_path)
    page = session / "notes" / f"{check.PAGE}.en.md"
    page.parent.mkdir(parents=True)
    page.write_text("## Names\n### Plombeth\nHeard 2 time(s), also as: Plombet\nAnswer: Plombert\n", encoding="utf-8")
    check.sync(session)
    rules = json.loads((session / "rules.json").read_text(encoding="utf-8"))
    assert set(rules["Plombert"]) == {"Plombeth", "Plombet"}


def test_test_runs_do_not_count_as_recordings(tmp_path: Path) -> None:
    session = _session(tmp_path)
    _recording(tmp_path / "2027-05-03_1900-discord-test", [[("vrrm", 0.9), ("vrrm", 0.9)]])
    assert "vrrm" not in noise.read_table(session, []).lowercase
    assert "zzyl" in noise.read_table(session, []).lowercase
