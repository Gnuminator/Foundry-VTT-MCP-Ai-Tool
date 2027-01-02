---
name: session-notes
description: Notes for a recorded play session (transcript, summary, recap), campaign pages, recap DMs and the #session-notes post, pasted Discord text, trouble and prove lists. Use after a recording or real game, before a game to check fixes are live, or to clean up a transcript.
---

# Session notes (manual run)

Manual for now: the hourly task (`register-auto.ps1`) stays unregistered until one recording has gone
through `session.ps1` from start to end (the user, 2027-01-02). One entry point does the whole chain for one named
session: pull from the Pi (when `FVTT_PI_HOST` is set), consent check, names, transcribe (takes the
GPU lock itself), `run --layers`, publish. Nothing happens for a session unless every speaker has a
recorded yes (`python -m session_notes consent check <session>`; `consent set <id> yes` records one).

## Steps

1. Find the session folder name: the newest `*-discord` folder under `FVTT_SESSIONS_DIR` (default
   `FoundrySessions` in `FVTT_DATA_DIR`, else `%USERPROFILE%\Documents\FoundrySessions`), or on the
   Pi under `/var/lib/foundry-ai-tool/recordings`, unless the user names one.
2. Run, in the background (it takes a long time: transcription is on the GPU, each scene 2 to 4 minutes):
   `pwsh tools/session-notes/session.ps1 <session>`. It publishes to the **test** bridge (31514)
   unless `-Real` is given; use `-Real` only on the user's word. `-DryRun` shows the plan. The
   output goes to the console and `<sessions>\auto.log`; a final line gives the state from
   `notes\status.json`. Exit 0 means published; anything else: run the same command again (the
   finished steps are kept). The steps below are the pieces, for when one of them needs a look.
3. Pieces. If `timeline/timeline.jsonl` is missing, transcribe first (GPU, takes minutes; run it in the
   background):
   `pwsh scripts/voice-stack.ps1 names <session>` (names list from Foundry, if the test bridge
   or the campaign bridge is reachable), then `pwsh scripts/voice-stack.ps1 transcribe <session>`.
4. Show the scene split: `python -m session_notes scenes <session>` from `tools/session-notes`
   (with `PYTHONPATH=src` when the package is not installed). It makes no Claude calls.
5. Run the writer **in the background** (each scene takes 2 to 4 minutes):
   `python -m session_notes run <session>`. Tell the user it is running and how many scenes there are.
6. When it ends:
   - exit 0: report where the notes are (`<session>/notes/`), how many scenes kept raw text
     (`audit.jsonl`: `scene_fallback`), and show the first lines of `summary.en.md`.
   - exit 75: paused, either the subscription usage limit was reached or `claude` is logged out.
     Nothing is lost; for the limit say when to run the same command again (the message says when
     it resets); for a logout ask the user to log in to `claude`, then run it again.
   - exit 76: some scenes are still raw text. Run the same command again to finish them.
   - exit 78: the scene notes are done but the session summary failed. Run the same command again; after three failed runs it retries only when the notes change.
   - exit 1: show the error from the output and `notes/audit.jsonl`.

## The rest (read the file before doing the job)

| Job                                                                                  | File                              |
| ------------------------------------------------------------------------------------ | --------------------------------- |
| Names check artifact (step 7), campaign pages (step 8), pasted Discord text (step 9) | `reference/names-and-campaign.md` |
| Player recap draft (step 10), personal recap DMs and the `#session-notes` post       | `reference/recaps.md`             |
| Ripple note: Danni's prepared pages against what happened                            | `reference/ripple-note.md`        |
| Short table note: rules looked up, questions for the GM                              | `reference/table-note.md`         |
| Trouble list, prove list (also before a game), tool test cases                       | `reference/trouble-and-prove.md`  |

Due by themselves: after **every notes run** the campaign pages (step 8) and the short table note; after
notes for a **real game** also the ripple note; after **every real game** the trouble list and prove list.

## Rules

- Never use `python3` on Windows (it is the Store stub and hangs); use `python`.
- Audio, transcripts and notes stay on the PC: never commit them, never paste player speech into
  the repo, an issue or a PR. Recap drafts with their quotes may also go in the private vault.
- Do not change the real campaign in Foundry from this skill; publishing to the real bridge
  (`session.ps1 -Real`) only on the user's word.
