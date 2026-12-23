// Tarokka (I-108): the five positions of the current reading, from the bridge vault (never Foundry
// world data). Roll and Choose replace the reading and a link pick links a card; all three
// are ordinary writes, applied in one click with an Undo toast. A reveal publishes text to the
// players, so it goes through the confirm window. GM only, and spoiler safe: with "Show cards"
// off the card names and GM notes are not on the page at all, only a blurred placeholder.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react';

import { Drawer, DrawerClose } from '../components/Drawer';
import { useToast } from '../components/Toasts';
import { callTool, errorText } from '../lib/api';
import { useGuardedChange } from '../lib/guarded';
import { TAROKKA_KEY, useObsidianFileUrl } from '../lib/stream';
import { usage } from '../lib/usage';
import { Button, EmptyState, ErrorState, LoadingState } from '../ui';

/** One position of the reading (tarokka/service.ts PositionView on the bridge); fields used. */
interface TarokkaPosition {
  position: string;
  label: string;
  cardId: string;
  cardName: string;
  gmNote: string | null;
  /** journalPageUuid, sceneUuid and actorUuid, each when linked. */
  links?: Record<string, string | undefined>;
  revealed: boolean;
  revealPageUuid: string | null;
}

/** What get-tarokka-reading answers (TarokkaView); the fields used here. */
interface TarokkaView {
  available: boolean;
  reading?: {
    source: string;
    readAt: string;
    positions: TarokkaPosition[];
  };
  archivedReadings: number;
}

/** A document suggest-tarokka-links found (foundry-module tarokka.ts LinkCandidate). */
interface LinkCandidate {
  uuid: string;
  documentName: string;
  name: string;
  parentName?: string;
}

/** What a link search shows: the matches, or why there are none to show. */
type SearchResult = { candidates: LinkCandidate[] } | { error: string };

/**
 * Runs a guarded change, then the reload after it. Resolves once both are over, to whether the
 * change went in; to false at once when another change in the drawer is still running.
 */
type RunChange = (planTool: string, args: Record<string, unknown>) => Promise<boolean>;

/**
 * The reveal text typed per position and card, kept while the page is open: closing the drawer
 * unmounts the positions. A reveal that went in removes its entry.
 */
type RevealDrafts = Map<string, { title: string; text: string }>;

const LINK_LABELS: Record<string, string> = {
  journalPageUuid: 'Journal',
  sceneUuid: 'Scene',
  actorUuid: 'Actor',
};

/**
 * The link field for a found document. The bridge has no field of its own for a whole journal,
 * so a JournalEntry goes under journalPageUuid with the pages; it opens the
 * same way.
 */
function linkField(documentName: string): string {
  if (documentName === 'Scene') return 'sceneUuid';
  if (documentName === 'Actor') return 'actorUuid';
  return 'journalPageUuid';
}

const loadReading = async (): Promise<TarokkaView> =>
  (await callTool<TarokkaView | null>('get-tarokka-reading', {})) ?? {
    available: false,
    archivedReadings: 0,
  };

/** The bridge refuses shorter searches; asking first would only show its error. */
const MIN_QUERY = 2;

export function TarokkaDrawer({
  open,
  onOpenChange,
  showCards,
  onShowCardsChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Show cards lives in App, so Pre-flight (open over this drawer) can warn while it is on.
   * Never stored, and off again whenever this drawer closes: the cards show only while the GM
   * looks at them on purpose.
   */
  showCards: boolean;
  onShowCardsChange: (shown: boolean) => void;
}): JSX.Element {
  const toast = useToast();
  const runChange = useGuardedChange();
  // Loads on every opening (stale at once), after a change or undo while open (GAME_STATE_KEY),
  // and on Refresh. No stream event is about Tarokka.
  const tarokka = useQuery({
    queryKey: TAROKKA_KEY,
    queryFn: loadReading,
    enabled: open,
    staleTime: 0,
    retry: false,
  });
  const obsidianUrl = useObsidianFileUrl('AI Tool/Tarokka/Current reading');
  // One change at a time in the whole drawer, the reload after it included. A reveal planned for
  // one card must not land on the card a New reading deals while its confirm window is open: the
  // bridge's check would pass, as a new card is unrevealed too. The ref also catches a double
  // click before the re-render.
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  // This component stays mounted while the drawer is closed (LazyPanel).
  const [drafts] = useState<RevealDrafts>(() => new Map());

  useEffect(() => {
    if (!open) return;
    usage().trackView('dash.tarokka.view');
    return (): void => {
      usage().endView('dash.tarokka.view');
      onShowCardsChange(false);
      setChoosing(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [open]);

  // Reloads after every attempt, as Handouts does: a cancelled or failed change may still mean
  // the reading moved (another tab, Claude). An apply already started a reload (GAME_STATE_KEY);
  // this joins it. Every change button stays disabled until the reload is in.
  const change: RunChange = async (planTool, args) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      const done = await runChange(planTool, args);
      await tarokka.refetch({ cancelRefetch: false });
      return done;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const rollReading = (): void => {
    void change('plan-tarokka-import', { source: 'builtin-roll' });
  };

  // The GM's own five cards (a reading read by hand): stored as a reading, nothing is dealt.
  const [choosing, setChoosing] = useState(false);
  const chooseToggleRef = useRef<HTMLButtonElement>(null);
  const [refocusToggle, setRefocusToggle] = useState(false);
  const chooseCards = (cards: Record<string, string>): void => {
    // The tool takes the cards under the position names.
    void change('plan-tarokka-import', cards).then(done => {
      if (!done) return;
      setChoosing(false);
      // The form (and the focused Store button) is gone, no confirm window hands focus back.
      // The toggle is still disabled until the change settles, so focus follows in an effect.
      setRefocusToggle(true);
    });
  };
  useEffect(() => {
    if (!refocusToggle || busy) return;
    setRefocusToggle(false);
    // After the reload and the toast have settled, so nothing takes focus back.
    window.setTimeout(() => chooseToggleRef.current?.focus(), 50);
  }, [refocusToggle, busy]);

  // Opens the document on the GM's own Foundry screen; nothing changes, so no reload.
  const openDocument = (uuid: string): void => {
    callTool('open-in-foundry', { uuid }).then(
      () => toast('Opened in Foundry', 'ok'),
      (err: unknown) => toast(`✗ Open in Foundry: ${errorText(err)}`, 'err')
    );
  };

  // A failed reload keeps the last reading under the error, and its subtitle with it.
  const view = tarokka.data;
  const reading = view?.available ? view.reading : undefined;
  const sub = !view
    ? 'GM only. Stored in the bridge vault.'
    : !reading
      ? 'GM only. No reading stored yet.'
      : `GM only · ${reading.source} · ${new Date(reading.readAt).toLocaleString()} · ${view.archivedReadings} archived`;

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      id="tarokka-drawer"
      title="🃏 Tarokka"
      sub={<span id="tarokka-sub">{sub}</span>}
      help="dashboard#the-tarokka-drawer--tarokka"
      close={<DrawerClose id="tarokka-close" data-track="dash.tarokka.close" />}
      onEscape={() => usage().track('shortcut', 'dash.shortcut.escape-tarokka')}
      actions={
        <>
          <Button
            id="tarokka-refresh"
            data-track="dash.tarokka.refresh"
            disabled={tarokka.isFetching}
            onClick={() => void tarokka.refetch()}
          >
            ↻ Refresh
          </Button>
          <Button
            id="tarokka-roll"
            data-track="dash.tarokka.roll"
            disabled={busy}
            onClick={rollReading}
          >
            New reading (built-in roll)
          </Button>
          <Button
            id="tarokka-choose"
            data-track="dash.tarokka.choose"
            ref={chooseToggleRef}
            aria-expanded={choosing && showCards}
            disabled={busy || !showCards}
            title={showCards ? undefined : 'Tick “Show cards” first: the picks are on screen'}
            onClick={() => setChoosing(c => !c)}
          >
            Choose the cards
          </Button>
          {obsidianUrl && (
            <a
              id="tarokka-obsidian"
              className="link-btn"
              data-track="dash.tarokka.open-obsidian"
              href={obsidianUrl}
              target="_blank"
              rel="noopener"
              title="Open the current reading in Obsidian"
            >
              📓 Obsidian
            </a>
          )}
          <label className="tarokka-show">
            <input
              type="checkbox"
              id="tarokka-show"
              data-track="dash.tarokka.show-cards"
              checked={showCards}
              onChange={e => onShowCardsChange(e.target.checked)}
            />{' '}
            Show cards
          </label>
        </>
      }
    >
      <div id="tarokka-body">
        {choosing && showCards && <ChooseCards busy={busy} onPlan={chooseCards} />}
        {tarokka.isError && (
          <ErrorState error={tarokka.error}>Couldn&apos;t load the reading</ErrorState>
        )}
        {!view ? (
          !tarokka.isError && <LoadingState />
        ) : !reading ? (
          <EmptyState>No reading in the vault. Choose the cards or deal a new one.</EmptyState>
        ) : (
          reading.positions.map(p => (
            // Keyed by the card too: an open form stays across reloads, but not onto another card.
            <PositionCard
              key={`${p.position}:${p.cardId}`}
              drafts={drafts}
              p={p}
              showCards={showCards}
              busy={busy}
              change={change}
              openDocument={openDocument}
            />
          ))
        )}
      </div>
    </Drawer>
  );
}

/** The positions in reading order, with their labels and the plan-tarokka-import argument each fills. */
const CHOOSE_POSITIONS = [
  ['tome', 'Tome'],
  ['holySymbol', 'Holy symbol'],
  ['sunsword', 'Sunsword'],
  ['ally', 'Ally'],
  ['strahdLocation', "Strahd's location"],
] as const;

interface CardChoice {
  id: string;
  name: string;
}

/**
 * Five pickers, one per position, for a reading the GM drew by hand. The lists come from the
 * bridge (list-ref-choices, per position, so each shows its own deck). The cards are chosen on
 * purpose, so the form exists only while "Show cards" is ticked (Pre-flight warns about that
 * switch, and unticking it hides the form).
 */
function ChooseCards({
  busy,
  onPlan,
}: {
  busy: boolean;
  onPlan: (cards: Record<string, string>) => void;
}): JSX.Element {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const decks = useQuery({
    queryKey: ['tarokka-card-choices'],
    queryFn: async (): Promise<Record<string, CardChoice[]>> => {
      const entries = await Promise.all(
        CHOOSE_POSITIONS.map(async ([position]) => {
          const r = await callTool<{ choices?: CardChoice[] } | null>('list-ref-choices', {
            kind: 'tarokka-card',
            parent: position,
            limit: 200,
          });
          return [position, r?.choices ?? []] as const;
        })
      );
      return Object.fromEntries(entries);
    },
    staleTime: Infinity,
    retry: false,
  });
  const chosen = CHOOSE_POSITIONS.map(([position]) => picked[position] ?? '');
  const complete = chosen.every(Boolean);
  const repeated = new Set(chosen.filter(Boolean)).size < chosen.filter(Boolean).length;
  return (
    <form
      id="tarokka-choose-form"
      className="tarokka-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (complete && !repeated) onPlan(picked);
      }}
    >
      {decks.isError && <ErrorState error={decks.error}>Couldn&apos;t list the cards</ErrorState>}
      {decks.isLoading && <LoadingState />}
      {decks.data &&
        CHOOSE_POSITIONS.map(([position, label]) => (
          <label key={position} className="tarokka-choose-row">
            {label}{' '}
            <select
              className="field-control"
              data-position={position}
              value={picked[position] ?? ''}
              onChange={e => setPicked(p => ({ ...p, [position]: e.target.value }))}
            >
              <option value="">Pick a card…</option>
              {(decks.data[position] ?? []).map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      {repeated && <ErrorState>Each card can be in the reading once.</ErrorState>}
      <Button
        type="submit"
        size="sm"
        data-track="dash.tarokka.choose-save"
        disabled={busy || !complete || repeated}
      >
        Store this reading
      </Button>
    </form>
  );
}

/** One position: its card (veiled unless shown), links, reveal state and its two forms. */
function PositionCard({
  p,
  showCards,
  busy,
  change,
  openDocument,
  drafts,
}: {
  drafts: RevealDrafts;
  p: TarokkaPosition;
  showCards: boolean;
  /** A change in the drawer is running: every change button waits for it. */
  busy: boolean;
  change: RunChange;
  openDocument: (uuid: string) => void;
}): JSX.Element {
  const toast = useToast();
  // One form at a time per position. Both drafts live here, so switching
  // forms, a reload or a failed or cancelled change keeps what was typed; Add a link or Reveal to players again
  // closes the form. A reveal that went in closes it and clears the draft.
  const [form, setForm] = useState<'link' | 'reveal' | null>(null);
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<SearchResult | null>(null);
  const searchSeq = useRef(0);
  const draftKey = `${p.position}:${p.cardId}`;
  const [title, setTitle] = useState(() => drafts.get(draftKey)?.title ?? '');
  const [text, setText] = useState(() => drafts.get(draftKey)?.text ?? '');
  useEffect(() => {
    if (title || text) drafts.set(draftKey, { title, text });
    else drafts.delete(draftKey);
  }, [drafts, draftKey, title, text]);
  // "Show it now" is off unless ticked for this reveal, and goes back to off after every attempt.
  const [showNow, setShowNow] = useState(false);

  const queryRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const revealToggleRef = useRef<HTMLButtonElement>(null);
  const revealFormRef = useRef<HTMLDivElement>(null);

  // A form takes focus when it opens.
  useEffect(() => {
    if (form === 'link') queryRef.current?.focus();
    if (form === 'reveal') textRef.current?.focus();
  }, [form]);

  const toggleForm = (next: 'link' | 'reveal'): void => setForm(f => (f === next ? null : next));

  const search = (e: FormEvent): void => {
    e.preventDefault();
    const q = query.trim();
    const seq = ++searchSeq.current;
    if (q.length < MIN_QUERY) {
      setResult({ error: `Type at least ${MIN_QUERY} characters.` });
      return;
    }
    callTool<{ candidates?: LinkCandidate[] } | null>('suggest-tarokka-links', {
      query: q,
      limit: 20,
    }).then(
      found => {
        // A slower earlier search never overwrites a newer one.
        if (seq !== searchSeq.current) return;
        const candidates = Array.isArray(found?.candidates) ? found.candidates : [];
        setResult({ candidates });
      },
      (err: unknown) => {
        if (seq !== searchSeq.current) return;
        setResult({ error: `Couldn't search: ${errorText(err)}` });
      }
    );
  };

  const pick = (c: LinkCandidate): void => {
    // The form and its results stay, also after a link went in: a scene and an actor can be
    // linked from one search, and a second pick is an ordinary write with its own Undo.
    void change('plan-tarokka-links', {
      position: p.position,
      [linkField(c.documentName)]: c.uuid,
    });
  };

  const planReveal = (): void => {
    const body = text.trim();
    const pageTitle = title.trim();
    if (!body) {
      toast('Write the text the players will read first.', 'warn');
      return;
    }
    void change('plan-tarokka-reveal', {
      position: p.position,
      text: body,
      ...(pageTitle ? { title: pageTitle } : {}),
      ...(showNow ? { showNow: true } : {}),
    }).then(done => {
      setShowNow(false);
      if (!done) return;
      // The text is on the players' page now. Kept in the form, one more click would plan it
      // again as an update of that page.
      drafts.delete(draftKey);
      setForm(null);
      setTitle('');
      setText('');
      // Plan reveal goes with the form, so focus moves to Reveal to players when it was in the form or
      // parked on the drawer or the page (the confirm window does that while the button is
      // disabled), and stays where the GM moved it otherwise.
      const toggle = revealToggleRef.current;
      const active = document.activeElement;
      const parked = !active || active.contains(toggle) || revealFormRef.current?.contains(active);
      if (toggle && parked) toggle.focus();
    });
  };

  const links = Object.entries(p.links ?? {}).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''
  );

  return (
    <div className="tarokka-pos" data-position={p.position}>
      <div className="tarokka-pos-head">
        <span className="tarokka-label">{p.label}</span>
        {showCards ? (
          <span className="tarokka-card">
            {p.cardName} <code>{p.cardId}</code>
          </span>
        ) : (
          // The look of a blurred name, but a fixed placeholder: neither the
          // name nor its length is on the page while the cards are hidden.
          <span className="tarokka-card veiled" title="Tick “Show cards” to see it">
            Hidden card <code>·····</code>
          </span>
        )}
      </div>
      {showCards && p.gmNote && <div className="tarokka-note">{p.gmNote}</div>}
      <div className="tarokka-row">
        {links.length > 0 ? (
          links.map(([key, uuid]) => (
            <Button
              key={key}
              type="button"
              size="sm"
              data-track="dash.tarokka.open-document"
              onClick={() => openDocument(uuid)}
            >
              Open {LINK_LABELS[key] ?? key}
            </Button>
          ))
        ) : (
          <span className="tarokka-badge warn">not linked</span>
        )}{' '}
        {p.revealed ? (
          <>
            <span className="tarokka-badge revealed">revealed</span>
            {p.revealPageUuid && (
              <Button
                type="button"
                size="sm"
                data-track="dash.tarokka.open-document"
                onClick={() => openDocument(p.revealPageUuid ?? '')}
              >
                Open page
              </Button>
            )}
          </>
        ) : (
          <span className="tarokka-badge">hidden from players</span>
        )}
      </div>
      <div className="tarokka-row">
        <Button
          type="button"
          size="sm"
          data-track="dash.tarokka.link"
          aria-expanded={form === 'link'}
          onClick={() => toggleForm('link')}
        >
          Add a link
        </Button>
        <Button
          type="button"
          size="sm"
          data-track="dash.tarokka.reveal"
          ref={revealToggleRef}
          aria-expanded={form === 'reveal'}
          onClick={() => toggleForm('reveal')}
        >
          Reveal to players
        </Button>
      </div>
      {form === 'link' && (
        <form className="tarokka-form" data-form={p.position} onSubmit={search}>
          <input
            className="field-control"
            type="text"
            placeholder="Search journals, pages, scenes, actors…"
            aria-label={`Find a document to link to ${p.label}`}
            ref={queryRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <Button type="submit" size="sm" data-track="dash.tarokka.link-search">
            Search
          </Button>
          <div className="tarokka-candidates">
            {result === null ? null : 'error' in result ? (
              <ErrorState>{result.error}</ErrorState>
            ) : result.candidates.length === 0 ? (
              <EmptyState>No matches.</EmptyState>
            ) : (
              result.candidates.map(c => (
                <div className="tarokka-candidate" key={c.uuid}>
                  <span>
                    {c.documentName}: {c.name}
                    {c.parentName && (
                      <>
                        {' '}
                        <em>({c.parentName})</em>
                      </>
                    )}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    data-track="dash.tarokka.link-pick"
                    disabled={busy}
                    onClick={() => pick(c)}
                  >
                    Link
                  </Button>
                </div>
              ))
            )}
          </div>
        </form>
      )}
      {form === 'reveal' && (
        <div className="tarokka-form" data-form={p.position} ref={revealFormRef}>
          <input
            className="field-control"
            type="text"
            placeholder="Page title (optional)"
            aria-label={`Page title for ${p.label}`}
            value={title}
            onChange={e => setTitle(e.target.value)}
          />
          <textarea
            className="field-control"
            rows={4}
            placeholder="Exactly what the players may read"
            aria-label={`What the players may read about ${p.label}`}
            ref={textRef}
            value={text}
            onChange={e => setText(e.target.value)}
          />
          <label className="show-now" title="Undo does not close a popup the players already saw.">
            <input
              type="checkbox"
              data-track="dash.tarokka.show-now"
              checked={showNow}
              onChange={e => setShowNow(e.target.checked)}
            />{' '}
            Show it now
          </label>
          <Button
            type="button"
            size="sm"
            data-track="dash.tarokka.plan-reveal"
            disabled={busy}
            onClick={planReveal}
          >
            Plan reveal
          </Button>
        </div>
      )}
    </div>
  );
}
