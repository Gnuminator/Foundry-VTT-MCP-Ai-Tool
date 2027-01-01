from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest

from session_notes import gm_recap, outbox
from session_notes.cli import main
from session_notes.report import build_report

GM = "111111111111111111"
NOW = datetime(2027, 1, 4, 19, 0, tzinfo=timezone.utc)
NAME = "2027-01-03_1930-discord"


@pytest.fixture
def session(tmp_path: Path) -> Path:
    folder = tmp_path / NAME
    notes = folder / "notes"
    notes.mkdir(parents=True)
    (notes / "notes.json").write_text("{}", encoding="utf-8")
    (notes / "recap.player.da.md").write_text("# Recap\nUkontrolleret fil.", encoding="utf-8")
    (notes / "recap.player.en.md").write_text("# Recap\nUnchecked file.", encoding="utf-8")
    outbox.write(
        folder,
        {
            "session": NAME,
            "items": [
                {"id": "recap-da", "kind": "recap", "lang": "da", "status": "approved",
                 "text": "Godkendt tekst.", "discord": ["Godkendt tekst."], "sent": {}, "warnings": []}
            ],
        },
    )
    return folder


class Discord:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str, dict[str, Any]]] = []

    def __call__(self, token: str, method: str, path: str, body: dict[str, Any]) -> dict[str, Any]:
        self.calls.append((method, path, body))
        return {"id": f"m{len(self.calls)}"}


@pytest.fixture
def discord(monkeypatch: pytest.MonkeyPatch) -> Discord:
    fake = Discord()
    monkeypatch.setattr(gm_recap, "discord", fake)
    monkeypatch.setenv("DISCORD_TOKEN", "aaa.bbb.ccc")
    monkeypatch.delenv("FVTT_PI_HOST", raising=False)
    return fake


def answer(session: Path, rev: str, what: str) -> None:
    folder = session.parent / gm_recap.ANSWERS_DIR
    folder.mkdir(exist_ok=True)
    (folder / f"{NAME}.{rev}.json").write_text(
        json.dumps({"rev": rev, "answer": what, "at": "2027-01-04T20:05:00.000Z", "userId": GM}),
        encoding="utf-8",
    )


def test_sends_intro_recap_and_question_with_two_buttons(session: Path, discord: Discord) -> None:
    gm_recap.send(session, to=GM, now=NOW)
    posts = [b for m, p, b in discord.calls if p.endswith("/messages")]
    assert [b["content"] for b in posts] == [
        "Hej Danni. Her er recap til spillerne fra søndag.",
        "Godkendt tekst.",
        gm_recap.QUESTION,
    ]
    assert all(b["allowed_mentions"] == {"parse": []} for b in posts)
    assert "components" not in posts[0]
    ids = [c["custom_id"] for c in posts[-1]["components"][0]["components"]]
    rev = gm_recap.read_sent(session)["rev"]  # type: ignore[index]
    assert ids == [f"rc:y:{NAME}:{rev}:{GM}", f"rc:w:{NAME}:{rev}:{GM}"]
    assert all(len(i) <= 100 for i in ids)


def test_plain_has_no_buttons_and_asks_for_text(session: Path, discord: Discord) -> None:
    gm_recap.send(session, to=GM, plain=True, now=NOW)
    last = discord.calls[-1][2]
    assert last["content"] == gm_recap.PLAIN_QUESTION and "components" not in last
    assert gm_recap.read_answer(session) is None


def test_refuses_an_unapproved_recap(session: Path, discord: Discord) -> None:
    data = outbox.load(session)
    data["items"][0]["status"] = "draft"  # type: ignore[index]
    outbox.write(session, data)  # type: ignore[arg-type]
    with pytest.raises(gm_recap.GmRecapError, match="not approved"):
        gm_recap.send(session, to=GM)
    assert not discord.calls


def test_resend_removes_the_old_buttons(session: Path, discord: Discord) -> None:
    gm_recap.send(session, to=GM, now=NOW)
    old = gm_recap.read_sent(session)
    gm_recap.send(session, to=GM, now=datetime(2027, 1, 5, tzinfo=timezone.utc))
    method, path, body = discord.calls[-1]
    assert method == "PATCH" and path.endswith(old["message"])  # type: ignore[index]
    assert body["components"] == []
    assert gm_recap.read_sent(session)["rev"] != old["rev"]  # type: ignore[index]


def test_yes_marks_the_session_approved_and_reports_the_approved_text_only(
    session: Path, discord: Discord
) -> None:
    gm_recap.send(session, to=GM, now=NOW)
    assert gm_recap.sync(session) == ""
    rev = gm_recap.read_sent(session)["rev"]  # type: ignore[index]
    answer(session, "other", "yes")  # an old message's answer does not count
    assert gm_recap.sync(session) == ""
    answer(session, rev, "yes")
    assert "approved" in gm_recap.sync(session)
    saved = json.loads((session / "notes" / "approved.json").read_text(encoding="utf-8"))
    assert saved["by"] == gm_recap.APPROVED_BY and saved["approved_at"].startswith("2027-01-04T20:05")
    recap = build_report(session.parent)["recap"]
    assert recap == {"session": NAME, "text": {"da": "Godkendt tekst."}}


def test_wrong_does_not_approve(session: Path, discord: Discord) -> None:
    gm_recap.send(session, to=GM, now=NOW)
    answer(session, gm_recap.read_sent(session)["rev"], "wrong")  # type: ignore[index]
    assert "wrong" in gm_recap.sync(session)
    assert not (session / "notes" / "approved.json").exists()


def test_reads_the_answer_over_ssh_when_the_bot_is_on_the_pi(
    session: Path, discord: Discord, monkeypatch: pytest.MonkeyPatch
) -> None:
    gm_recap.send(session, to=GM, now=NOW)
    rev = gm_recap.read_sent(session)["rev"]  # type: ignore[index]
    monkeypatch.setenv("FVTT_PI_HOST", "pi.test")
    seen: list[list[str]] = []

    class Done:
        returncode = 0
        stdout = json.dumps({"rev": rev, "answer": "yes", "at": "2027-01-04T20:05:00Z"})

    def run(cmd: list[str], **_: Any) -> Done:
        seen.append(cmd)
        return Done()

    monkeypatch.setattr(gm_recap.subprocess, "run", run)
    assert gm_recap.read_answer(session)["answer"] == "yes"  # type: ignore[index]
    assert f"{gm_recap.PI_RECORDINGS}/{gm_recap.ANSWERS_DIR}/{NAME}.{rev}.json" in seen[0][-1]


def test_preview_sends_nothing(session: Path, discord: Discord, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["gm-recap", "preview", str(session)]) == 0
    assert "Godkendt tekst." in capsys.readouterr().out
    assert not discord.calls


def edit_recap(session: Path, text: str) -> None:
    data = outbox.load(session)
    data["items"][0].update(text=text, discord=[text])  # type: ignore[index]
    outbox.write(session, data)  # type: ignore[arg-type]


def test_a_recap_changed_after_it_was_sent_is_not_approved(session: Path, discord: Discord) -> None:
    gm_recap.send(session, to=GM, now=NOW)
    edit_recap(session, "Ny tekst.")
    answer(session, gm_recap.read_sent(session)["rev"], "yes")  # type: ignore[index]
    assert "send it again" in gm_recap.sync(session)
    assert not (session / "notes" / "approved.json").exists()


def test_an_edit_after_the_yes_is_not_reported_and_a_resend_reopens_the_approval(
    session: Path, discord: Discord
) -> None:
    gm_recap.send(session, to=GM, now=NOW)
    answer(session, gm_recap.read_sent(session)["rev"], "yes")  # type: ignore[index]
    gm_recap.sync(session)
    edit_recap(session, "Ny tekst.")
    assert build_report(session.parent)["recap"] is None
    gm_recap.send(session, to=GM, now=datetime(2027, 1, 5, tzinfo=timezone.utc))
    assert not (session / "notes" / "approved.json").exists()
