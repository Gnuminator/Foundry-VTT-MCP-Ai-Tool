"""The player recap as a DM to the GM, with two buttons (I-224).

``session-notes gm-recap send <session>`` sends the Danish recap the user has approved in the outbox
(``outbox approve ... recap-da``; run the secrets check before that OK) to the GM's Discord account:
an intro, the recap, then "Må den deles med spillerne?" with the buttons. The bot on the Pi handles
the press and writes ``<recordings>/.recap-answers/<session>.<rev>.json``. ``publish`` reads it (over
SSH when ``FVTT_PI_HOST`` is set) and marks the session approved on a yes. The yes covers the exact
text he was sent: a recap changed afterwards has to be sent again.

``--plain`` sends the same without buttons and asks him to write "ok": for while the Pi's bot has
no button handling. The bot token comes from ``discord-bot.env`` and is never printed.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import urllib.error
import urllib.request
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

from . import outbox
from .retention import APPROVED, approve

API = "https://discord.com/api/v10"
SENT = "gm-recap.json"
APPROVED_BY = "GM (Discord)"
ANSWERS_DIR = ".recap-answers"
PI_RECORDINGS = "/var/lib/foundry-ai-tool/recordings"
NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$")
REV = re.compile(r"^[a-z0-9]{1,16}$")
USER_ID = re.compile(r"^\d{5,25}$")
WEEKDAYS = ("mandag", "tirsdag", "onsdag", "torsdag", "fredag", "lørdag", "søndag")
QUESTION = "Må den deles med spillerne?"
PLAIN_QUESTION = "Må den deles med spillerne? Skriv ok, eller skriv hvad der er forkert."
YES_LABEL = "Ja, den må deles"
WRONG_LABEL = "Noget er forkert"
REPLACED = "Erstattet af en ny recap."


class GmRecapError(Exception):
    """Nothing was sent; the message says why."""


def intro(session: Path) -> str:
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", session.name)
    when = ""
    if m:
        when = f" fra {WEEKDAYS[date(int(m[1]), int(m[2]), int(m[3])).weekday()]}"
    return f"Hej Danni. Her er recap til spillerne{when}."


def buttons(session_name: str, rev: str, user_id: str) -> list[dict[str, Any]]:
    def button(answer: str, label: str, style: int) -> dict[str, Any]:
        return {"type": 2, "style": style, "label": label, "custom_id": f"rc:{answer}:{session_name}:{rev}:{user_id}"}

    return [{"type": 1, "components": [button("y", YES_LABEL, 3), button("w", WRONG_LABEL, 2)]}]


def bot_token() -> str:
    token = os.environ.get("DISCORD_TOKEN", "")
    if not token:
        app = os.environ.get("APPDATA") or str(Path.home() / ".config")
        env = Path(app) / "foundry-ai-tool" / "discord-bot.env"
        try:
            lines = env.read_text(encoding="utf-8-sig").splitlines()
        except OSError:
            lines = []
        for line in lines:
            key, sep, value = line.strip().partition("=")
            if sep and key.strip() == "DISCORD_TOKEN":
                token = value.strip().strip("\"'")
    if not re.match(r"^[\w.-]+$", token):
        raise GmRecapError("no usable bot token (DISCORD_TOKEN in discord-bot.env); nothing sent")
    return token


def discord(token: str, method: str, path: str, body: dict[str, Any]) -> dict[str, Any]:
    """One authorised call; errors never carry the token or a user id."""
    base = os.environ.get("DISCORD_API_BASE", API).rstrip("/")
    request = urllib.request.Request(
        base + path,
        data=json.dumps(body).encode("utf-8"),
        method=method,
        headers={
            "Authorization": f"Bot {token}",
            "Content-Type": "application/json",
            "User-Agent": "DiscordBot (foundry-ai-tool session-notes, 1)",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            raw = response.read()
    except urllib.error.HTTPError as exc:
        raise GmRecapError(f"Discord answered {exc.code} for {re.sub(r'[0-9]{6,}', '#', path)}") from None
    except OSError as exc:
        raise GmRecapError(f"Discord is not reachable: {exc}") from None
    return json.loads(raw) if raw else {}


def recap_item(session: Path) -> dict[str, Any]:
    data = outbox.load(session)
    if not data:
        raise GmRecapError("there is no outbox yet: run `outbox build`, then approve recap-da")
    item = next((i for i in data["items"] if i["id"] == "recap-da"), None)
    if item is None:
        raise GmRecapError("the outbox has no recap-da")
    if item["status"] != "approved":
        raise GmRecapError("recap-da is not approved: the user OKs the exact text first (`outbox approve`)")
    return item


def read_sent(session: Path) -> dict[str, Any] | None:
    try:
        data = json.loads((session / "notes" / SENT).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def text_hash(item: dict[str, Any]) -> str:
    """What the GM is shown; the dashboard computes the same (previously-on-route.ts)."""
    parts = [str(item.get("text", "")), *(str(p) for p in item.get("discord", []))]
    return hashlib.sha256("\0".join(parts).encode("utf-8")).hexdigest()


def sent_matches(session: Path) -> bool:
    """True when the outbox's approved recap-da is still the text in the newest message."""
    try:
        item = recap_item(session)
    except (GmRecapError, OSError, ValueError, KeyError, TypeError):
        return False
    return (read_sent(session) or {}).get("textHash") == text_hash(item)


def messages(session: Path, item: dict[str, Any], plain: bool) -> list[str]:
    return [intro(session), *item["discord"], PLAIN_QUESTION if plain else QUESTION]


def send(session: Path, to: str | None = None, plain: bool = False, now: datetime | None = None) -> str:
    """Send the approved recap; an earlier message's buttons are removed. Returns one line."""
    if not NAME.match(session.name):
        raise GmRecapError(f"the folder name {session.name!r} does not fit in a button id (max 60 characters)")
    item = recap_item(session)
    user_id = to or outbox._discord_ids(session).get("danni")
    if not user_id or not USER_ID.match(user_id):
        raise GmRecapError("no Discord id for Danni in this recording (pass --to <id>)")
    token = bot_token()
    at = now or datetime.now(timezone.utc)
    rev = _base36(int(at.timestamp()))
    channel = discord(token, "POST", "/users/@me/channels", {"recipient_id": user_id}).get("id")
    if not channel:
        raise GmRecapError("Discord gave no DM channel")
    old = read_sent(session)
    # A message answered with yes has no buttons left and keeps its "you said yes" line.
    old_answered = (read_answer(session) or {}).get("answer") == "yes"
    parts = messages(session, item, plain)
    last_id = ""
    for n, text in enumerate(parts):
        body: dict[str, Any] = {"content": text, "allowed_mentions": {"parse": []}}
        if n == len(parts) - 1 and not plain:
            body["components"] = buttons(session.name, rev, user_id)
        last_id = str(discord(token, "POST", f"/channels/{channel}/messages", body).get("id", ""))
    record = {
        "rev": rev,
        "buttons": not plain,
        "channel": channel,
        "message": last_id,
        "textHash": text_hash(item),
        "sentAt": at.isoformat(timespec="seconds"),
    }
    (session / "notes" / SENT).write_text(json.dumps(record) + "\n", encoding="utf-8")
    # An earlier yes was for the earlier message: this one needs its own.
    approved = session / "notes" / APPROVED
    if approved_by(session) == APPROVED_BY:
        approved.unlink()
    note = ""
    if old and old.get("buttons") and old.get("message") and not old_answered:
        try:
            discord(
                token,
                "PATCH",
                f"/channels/{old['channel']}/messages/{old['message']}",
                {"content": f"{QUESTION}\n\n{REPLACED}", "components": []},
            )
        except GmRecapError as exc:
            # The bot also refuses a press on a message with newer buttons below it.
            note = f" The old message's buttons could not be removed: {exc}"
    outbox.mark_sent(session, item["id"], "gm-recap", rev)
    if plain:
        note += (
            " The bot running on the Pi today drops a typed answer from an account listed in"
            " DISCORD_MEMO_USER_IDS; check that the GM is not listed there."
        )
    return f"Sent {len(parts)} message(s) to the GM{' without buttons' if plain else ''}.{note}"


def preview(session: Path, plain: bool = False) -> str:
    item = recap_item(session)
    lines = [f"Dry run, nothing sent. {session.name}:"]
    for text in messages(session, item, plain):
        lines += ["---", text]
    if not plain:
        lines += ["---", f"[{YES_LABEL}]  [{WRONG_LABEL}]"]
    return "\n".join(lines)


def _base36(n: int) -> str:
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    out = ""
    while n:
        n, r = divmod(n, 36)
        out = digits[r] + out
    return out or "0"


def read_answer(session: Path) -> dict[str, Any] | None:
    """The bot's saved answer for the newest message, or None (no answer yet, or the Pi is off)."""
    sent = read_sent(session)
    if not sent or not sent.get("buttons") or not NAME.match(session.name):
        return None
    rev = str(sent.get("rev", ""))
    if not REV.match(rev):
        return None
    name = f"{session.name}.{rev}.json"
    host = os.environ.get("FVTT_PI_HOST")
    try:
        if host:
            proc = subprocess.run(
                ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", host,
                 f"cat '{PI_RECORDINGS}/{ANSWERS_DIR}/{name}'"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=30,
            )
            if proc.returncode != 0:
                return None
            raw = proc.stdout
        else:
            raw = (session.parent / ANSWERS_DIR / name).read_text(encoding="utf-8")
        answer = json.loads(raw)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    if not isinstance(answer, dict) or answer.get("answer") not in ("yes", "wrong") or answer.get("rev") != rev:
        return None
    return answer


def approved_by(session: Path) -> str:
    try:
        data = json.loads((session / "notes" / APPROVED).read_text(encoding="utf-8-sig"))
        return str(data.get("by", ""))
    except (OSError, ValueError, AttributeError):
        return ""


def sync(session: Path) -> str:
    """Mark the session approved when the GM said yes; returns a note (empty when nothing)."""
    if (session / "notes" / APPROVED).exists():
        return ""
    answer = read_answer(session)
    if not answer:
        return ""
    if answer["answer"] == "wrong":
        return " The GM says something is wrong in the recap; fix it and send it again."
    if not sent_matches(session):
        return " The recap was changed after it was sent to the GM; send it again."
    try:
        when = datetime.fromisoformat(str(answer.get("at", "")).replace("Z", "+00:00"))
    except ValueError:
        when = None
    approve(session, by=APPROVED_BY, now=when)
    return " The GM said yes in Discord: the session is approved."
