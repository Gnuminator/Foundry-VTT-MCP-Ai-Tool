export interface ConfirmFlags {
  confirm?: boolean;
  confirmDestructive?: boolean;
  /** Set by the transport, never by a tool argument: the apply comes from Claude (a connector). */
  viaConnector?: boolean;
}

/**
 * A speed bump, not proof of a human yes (D-065): Claude cannot apply a destructive plan sooner than
 * this after it was made, so a delete planned and applied in the same breath on "go ahead" is
 * refused. The dashboard and the Foundry windows are not held back.
 */
const MIN_DESTRUCTIVE_AGE_MS = 10 * 1000;

/** Throws when Claude applies a destructive plan that is too young; nothing has been changed then. */
export function assertNotTooFresh(
  plan: { risk: string; createdMs: number },
  flags: ConfirmFlags,
  nowMs: number
): void {
  if (plan.risk !== 'destructive' || flags.viaConnector !== true) return;
  if (nowMs - plan.createdMs >= MIN_DESTRUCTIVE_AGE_MS) return;
  throw new Error(
    'This destructive plan was made seconds ago. Show it to the GM and apply it only after the GM answers in a new message; nothing was changed'
  );
}
