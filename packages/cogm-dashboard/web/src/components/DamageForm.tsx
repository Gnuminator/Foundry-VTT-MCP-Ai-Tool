// The Damage / Heal form on the combat strip (item damage-form-simple): one amount, damage type
// chips, a damage or heal toggle, and one button that says what it does. It plans and applies in
// the same click through plan-actor-change (dnd5e works out resistances), so there is no separate
// roll-then-apply; the toast has Undo and Recent Changes keeps the change. Several targets (an
// area effect) take the same amount each. Condition has its own picker (ConditionForm).
import { useEffect, useRef, useState, type JSX, type KeyboardEvent } from 'react';

import {
  DAMAGE_TYPES,
  EMPTY_DRAFT,
  amountOf,
  applyLabel,
  damageArgs,
  type DamageDraft,
  type DamageMode,
  type DamageType,
} from '../lib/damage-form';
import { useGuardedTools } from '../lib/guarded';
import { Button } from '../ui';
import styles from './DamageForm.module.css';

const TYPE_KEY = 'cogm_damage_type';

function readType(): DamageType {
  try {
    const v = localStorage.getItem(TYPE_KEY);
    return DAMAGE_TYPES.find(t => t === v) ?? 'none';
  } catch {
    return 'none';
  }
}

function writeType(type: DamageType): void {
  try {
    localStorage.setItem(TYPE_KEY, type);
  } catch {
    // Storage is blocked: the chip lasts for this page load.
  }
}

export function DamageForm({
  targets,
  names,
  stale,
  locked = false,
  once,
  autoFocus = true,
  onClose,
  onTyped,
}: {
  /** What the plan targets (token ids). */
  targets: string[];
  /** What the button calls them. */
  names: string[];
  stale: boolean;
  /** The strip runs another write; Apply waits (the strip's one lock, not a second one). */
  locked?: boolean;
  /** The strip's one-write-at-a-time lock. */
  once?: (work: () => Promise<void>) => Promise<void>;
  /**
   * Put the cursor in the amount box when the form opens. Off when the pick came from a token
   * selected in Foundry: the keyboard stays with Foundry (arrow keys, numbers, T).
   */
  autoFocus?: boolean;
  onClose: () => void;
  /** Told whether the amount box holds anything: the strip keeps the form while it does. */
  onTyped?: (typed: boolean) => void;
}): JSX.Element {
  const { plan } = useGuardedTools();
  const [draft, setDraft] = useState<DamageDraft>(() => ({ ...EMPTY_DRAFT, type: readType() }));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  // Narrow views only (the CSS shows the button there): the type chips start folded.
  const [typesOpen, setTypesOpen] = useState(false);
  const ownLock = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) amountRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the form opens
  }, []);

  const typed = draft.amount !== '';
  useEffect(() => {
    onTyped?.(typed);
  }, [onTyped, typed]);

  const args = damageArgs(draft, targets);
  const label = applyLabel(draft, names);
  const heal = draft.mode === 'healing';

  const setMode = (mode: DamageMode): void => setDraft(d => ({ ...d, mode }));
  const setType = (type: DamageType): void => {
    writeType(type);
    setDraft(d => ({ ...d, type }));
  };

  const submit = (): void => {
    if (locked || stale || !args) return;
    // Without the strip's lock (the combat strip) the form keeps its own.
    const run =
      once ??
      (async (work: () => Promise<void>): Promise<void> => {
        if (ownLock.current) return;
        ownLock.current = true;
        try {
          await work();
        } finally {
          ownLock.current = false;
        }
      });
    void run(async () => {
      setBusy(true);
      let closed = false;
      try {
        const outcome = await plan('plan-actor-change', args);
        if (outcome.status === 'done') {
          closed = true;
          onClose();
        }
        // The hit may have landed: a second press must not apply it again, so the amount is
        // cleared and the GM checks Recent Changes (the toast says so).
        else if (outcome.status === 'failed' && outcome.mayHaveApplied) {
          setDraft(d => ({ ...d, amount: '' }));
          setNote('It may have landed. Check Recent Changes before you apply again.');
        }
      } finally {
        setBusy(false);
        // The disabled Apply button drops keyboard focus; hand it back to the amount (unless the
        // form just closed and the strip took focus to the pick bar).
        if (!closed) amountRef.current?.focus();
      }
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div
      className={styles['form']}
      id="damage-form"
      role="group"
      aria-label="Damage or heal"
      onKeyDown={onKeyDown}
    >
      <div className={styles['row']}>
        <div className={styles['toggle']} role="group" aria-label="Damage or heal">
          <button
            type="button"
            className={styles['mode']}
            data-track="dash.damage.mode-damage"
            aria-pressed={!heal}
            onClick={() => setMode('damage')}
          >
            Damage
          </button>
          <button
            type="button"
            className={styles['mode']}
            data-track="dash.damage.mode-heal"
            aria-pressed={heal}
            onClick={() => setMode('healing')}
          >
            Heal
          </button>
        </div>
        <label className={styles['amount']}>
          <span className="visually-hidden">Amount</span>
          <input
            ref={amountRef}
            id="damage-amount"
            type="text"
            inputMode="numeric"
            maxLength={4}
            placeholder="Amount"
            data-track="dash.damage.amount"
            value={draft.amount}
            onChange={e => {
              setNote('');
              setDraft(d => ({ ...d, amount: e.target.value.replace(/\D/g, '') }));
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
          />
        </label>
        {!heal && (
          <button
            type="button"
            className={`${styles['mode']} ${styles['fold']}`}
            id="damage-type-fold"
            data-track="dash.damage.types-fold"
            aria-expanded={typesOpen}
            aria-controls="damage-types"
            onClick={() => setTypesOpen(open => !open)}
          >
            Type: {draft.type}
          </button>
        )}
      </div>
      {!heal && (
        <div
          className={styles['chips']}
          id="damage-types"
          role="group"
          aria-label="Damage type"
          data-open={typesOpen}
        >
          {(['none', ...DAMAGE_TYPES] as const).map(t => (
            <button
              key={t}
              type="button"
              className={styles['chip']}
              data-track="dash.damage.type"
              aria-pressed={draft.type === t}
              onClick={() => {
                setType(t);
                if (typesOpen) {
                  setTypesOpen(false);
                  amountRef.current?.focus();
                }
              }}
            >
              {t === 'none' ? 'No type' : t}
            </button>
          ))}
        </div>
      )}
      <p role="status" className={styles['note']}>
        {note}
      </p>
      <div className={`${styles['row']} ${styles['applyRow']}`}>
        <Button
          type="button"
          variant="primary"
          id="damage-apply"
          data-track="dash.damage.apply"
          aria-disabled={args && !stale && !locked ? undefined : 'true'}
          title={stale ? 'The bridge is away' : undefined}
          busy={busy}
          busyLabel="Applying..."
          onClick={submit}
        >
          {amountOf(draft) === null ? 'Type an amount' : label}
        </Button>
        <Button type="button" data-track="dash.damage.cancel" onClick={onClose}>
          Cancel
        </Button>
      </div>
      <p className={`${styles['note']} ${styles['applyNote']}`}>
        Applies to the {names.length === 1 ? 'token' : 'tokens'} in Foundry as soon as you press the
        button. Each takes the full amount; resistances count. Undo is on the toast and in Recent
        Changes.
      </p>
    </div>
  );
}
