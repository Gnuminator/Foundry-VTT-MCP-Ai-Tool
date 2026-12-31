/**
 * A roll asked for with `configure: false` can still open its dialog: Automated Conditions 5e does
 * that for attacks and saves when it has a choice to offer ("Cannot See Target", "Dodge", "Out of
 * Range"). The roll then waits for a button press, so a tool call must answer before the bridge
 * gives up, and leave the dialog open: the choice is the GM's.
 */

/** The parts of an open dnd5e roll or activity-use dialog that say whose roll it is. */
interface OpenDialog {
  title?: string;
  config?: { subject?: DialogSubject | null } | null;
  activity?: DialogSubject | null;
}

interface DialogSubject {
  uuid?: string;
  actor?: { uuid?: string } | null;
}

/** Say this to the tool caller while a dialog waits for the GM. */
export const WAITING_ON_DIALOG =
  'A roll dialog is waiting in the Foundry window of the GM (Automated Conditions 5e has a choice to offer). Press a button there and the roll appears in chat. Do not call this again.';

const DIALOG_CLASSES = new Set(['RollConfigurationDialog', 'ActivityUsageDialog']);

function isRollDialog(app: object): boolean {
  for (let proto: object | null = app; proto; proto = Object.getPrototypeOf(proto) as object) {
    if (DIALOG_CLASSES.has(proto.constructor?.name ?? '')) return true;
  }
  return false;
}

function openDialogsFor(actorUuid: string | undefined): OpenDialog[] {
  const instances = (
    globalThis as {
      foundry?: { applications?: { instances?: { values(): Iterable<object> } } };
    }
  ).foundry?.applications?.instances;
  if (!instances || !actorUuid) return [];
  return Array.from(instances.values()).filter((app): app is OpenDialog => {
    if (!isRollDialog(app)) return false;
    const dialog = app as OpenDialog;
    const subject = dialog.config?.subject ?? dialog.activity;
    return subject?.uuid === actorUuid || subject?.actor?.uuid === actorUuid;
  });
}

type RollWait<T> =
  | { state: 'done'; value: T }
  /** A dialog opened for this actor and the roll is still pending; `rest` settles after it. */
  | { state: 'waiting'; rest: Promise<T> }
  /** Only with `maxMs`: still pending, no dialog seen. */
  | { state: 'slow'; rest: Promise<T> };

/**
 * Wait for `roll`, but return as soon as a new roll dialog for this actor keeps it pending.
 * Dialogs already open before the call are ignored.
 */
export async function untilDialog<T>(
  roll: Promise<T>,
  actorUuid: string | undefined,
  { maxMs, pollMs = 100, graceMs = 700 }: { maxMs?: number; pollMs?: number; graceMs?: number } = {}
): Promise<RollWait<T>> {
  const before = new Set<OpenDialog>(openDialogsFor(actorUuid));
  let settled = false;
  const done = roll.then(
    value => {
      settled = true;
      return { state: 'done' as const, value };
    },
    (error: unknown) => {
      settled = true;
      throw error;
    }
  );
  const started = Date.now();
  let seenAt: number | undefined;
  for (;;) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), pollMs);
    });
    const first = await Promise.race([done, tick]).finally(() => clearTimeout(timer));
    if (first) return first;
    if (settled) return done;
    if (openDialogsFor(actorUuid).some(d => !before.has(d))) {
      seenAt ??= Date.now();
      if (Date.now() - seenAt >= graceMs) return { state: 'waiting', rest: roll };
    } else {
      seenAt = undefined;
    }
    if (maxMs !== undefined && Date.now() - started >= maxMs) return { state: 'slow', rest: roll };
  }
}
