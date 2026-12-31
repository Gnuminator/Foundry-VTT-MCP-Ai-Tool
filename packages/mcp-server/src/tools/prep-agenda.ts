/**
 * The table note for `get-prep-digest`: the open lines for the GM to decide, carried over from earlier
 * sessions. The voice pipeline (tools/session-notes agenda.py) keeps them, sorted by `kind`, in
 * `table-agenda.json` in the sessions folder. Only that one file is read, never a transcript. Rules
 * questions, unsorted lines, and settled and dropped items are only counted.
 */
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { PREP_AGENDA_MAX_ITEMS, type PrepAgenda, type PrepAgendaItem } from '@gnuminator/shared';

const AGENDA_FILE = 'table-agenda.json';
const MAX_BYTES = 1024 * 1024;
const BOM = String.fromCharCode(0xfeff);

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Never throws. */
export async function readAgenda(sessionsDir: string): Promise<PrepAgenda> {
  const file = join(sessionsDir, AGENDA_FILE);
  let raw: string;
  try {
    if ((await stat(file)).size > MAX_BYTES) {
      return { status: 'unreachable', note: `The table agenda ${file} is too large to read.` };
    }
    raw = await readFile(file, 'utf-8');
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === 'ENOENT') {
      return {
        status: 'none',
        note: 'No table agenda yet: it is written when session notes are made for a session.',
      };
    }
    return { status: 'unreachable', note: `The table agenda ${file} could not be read.` };
  }
  let data: unknown;
  try {
    data = JSON.parse(raw.startsWith(BOM) ? raw.slice(1) : raw);
  } catch {
    return { status: 'unreachable', note: `The table agenda ${file} is not valid JSON.` };
  }
  const rows = (data as { items?: unknown } | null)?.items;
  if (!Array.isArray(rows)) {
    return { status: 'unreachable', note: `The table agenda ${file} has no item list.` };
  }
  const open: PrepAgendaItem[] = [];
  let settled = 0;
  let dropped = 0;
  let rules = 0;
  let unsorted = 0;
  for (const row of rows as Array<Record<string, unknown>>) {
    if (!row || typeof row !== 'object') continue;
    if (row.status === 'settled') settled++;
    else if (row.status === 'dropped') dropped++;
    else if (row.status === 'open') {
      const ask = row.ask as { en?: unknown } | undefined; // the GM line reworded as a question
      const text = str(ask?.en) || str(row.en) || str(row.da);
      if (!text) continue;
      if (row.kind === 'rules') rules++;
      else if (row.kind !== 'gm' && row.kind !== 'unclear') unsorted++;
      if (row.kind !== 'gm' && row.kind !== 'unclear') continue;
      const time = str((row.source as { time?: unknown } | undefined)?.time);
      open.push({
        id: str(row.id),
        session: str(row.session),
        topic: row.topic === 'open' ? 'open' : 'proposed',
        text,
        ...(time ? { time } : {}),
        ...(row.kind === 'unclear' ? { unclear: true } : {}),
      });
    }
  }
  const items = open.slice(0, PREP_AGENDA_MAX_ITEMS);
  const waiting = [
    ...(rules ? [`${rules} rules question(s) wait for a lookup and your OK.`] : []),
    ...(unsorted ? [`${unsorted} line(s) are not sorted yet (the session-notes skill).`] : []),
  ].join(' ');
  return {
    status: 'found',
    items,
    omitted: open.length - items.length,
    settled,
    dropped,
    rules,
    unsorted,
    note: [
      open.length === 0
        ? 'Nothing waits for the GM to decide.'
        : `${open.length} line(s) for the GM to decide (settle or drop one with "session-notes agenda --settle <id>" or "--drop <id>").`,
      waiting,
    ]
      .filter(Boolean)
      .join(' '),
  };
}
