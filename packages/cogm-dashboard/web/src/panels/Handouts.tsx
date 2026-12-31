// Handouts (I-039): the reveal queue and who has seen what, from the bridge's list-revealed-pages.
// "Reveal next" is a guarded reveal of the next queued page for the active scene, applied after
// the confirm window (reveals are destructive: players see them at once). Remove takes a page off
// the queue, a plain call that changes nothing in Foundry, so it needs no GM Actions. GM only, and
// spoiler safe: titles and player names only, never a page's text.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type JSX } from 'react';

import { Drawer, DrawerClose } from '../components/Drawer';
import { useToast } from '../components/Toasts';
import { TurnOnNote } from '../components/TurnOnNote';
import { api, callTool, errorText } from '../lib/api';
import { failCode, useGuardedTools } from '../lib/guarded';
import { canMoveTo, moveTarget } from '../lib/handout-queue';
import { useLivePlay } from '../lib/live-play';
import { HANDOUT_NEEDS, offReason } from '../lib/live-switches';
import { HANDOUTS_KEY } from '../lib/stream';
import { handoutsSwitchOff, type FeatureList } from '../lib/switch-off';
import { usage } from '../lib/usage';
import { Button, QueryState } from '../ui';

/** A player's first open of a handout (handouts/queue.ts SeenEntry on the bridge). */
interface SeenEntry {
  userId: string;
  name: string;
  at: string;
}

/** A revealed page (handouts/service.ts RevealedPageView); the fields shown here. */
interface RevealedPage {
  uuid: string;
  title: string | null;
  exists: boolean;
  observable: boolean;
  feature: string;
  copiedFrom?: string;
  /** Foundry user ids; absent means every player. */
  players?: string[];
  seenBy?: SeenEntry[];
}

/** A queued page (handouts/service.ts QueuedPageView). */
export interface QueuedPage {
  entryId: string;
  uuid: string;
  title: string | null;
  exists: boolean;
  sceneId: string | null;
  players?: string[];
}

/** One player's display name (GET /api/player/names). */
export interface PlayerName {
  userId: string;
  name: string;
}

export interface Scene {
  id: string;
  name: string;
  active?: boolean;
}

export interface HandoutsState {
  pages: RevealedPage[];
  queue: QueuedPage[];
  sceneNames: Record<string, string>;
  activeSceneId: string | null;
  players: PlayerName[];
  /** The sentence to show when "AI Tool: Handouts (writes)" or "Allow Write Operations" is off. */
  switchOff: string | null;
}

/** The unqueue answer (QueueChangeView): no plan, nothing to apply. */
interface QueueChange {
  note?: string;
}

const list = <T,>(x: T[] | null | undefined): T[] => (Array.isArray(x) ? x : []);

/**
 * Loads the drawer: the queue and the seen log, the scenes (for the scene names and which one is
 * active) and the player names. Only list-revealed-pages failing fails the load; without scenes
 * "Reveal next" takes a page queued for any scene, and without names the ticks show user ids.
 */
export async function loadHandouts(): Promise<HandoutsState> {
  const [view, scenes, players, features] = await Promise.all([
    callTool<{ pages?: RevealedPage[]; queue?: QueuedPage[] } | null>('list-revealed-pages', {}),
    callTool<Scene[] | { scenes?: Scene[] } | null>('list-scenes', {}).catch(() => []),
    api<PlayerName[]>('/api/player/names').catch((): PlayerName[] => []),
    api<FeatureList>('/api/features').catch((): FeatureList | null => null),
  ]);
  const sceneList = Array.isArray(scenes) ? scenes : list(scenes?.scenes);
  return {
    pages: list(view?.pages),
    queue: list(view?.queue),
    sceneNames: Object.fromEntries(sceneList.map(s => [s.id, s.name])),
    activeSceneId: sceneList.find(s => s.active)?.id ?? null,
    players: list(players),
    switchOff: handoutsSwitchOff(features),
  };
}

/** The queue entry "Reveal next" takes: the oldest for the active scene or for any scene. */
export function nextQueued(s: HandoutsState): QueuedPage | null {
  return (
    s.queue.find(
      q => q.sceneId === null || s.activeSceneId === null || q.sceneId === s.activeSceneId
    ) ?? null
  );
}

/** Opened 19:05: the time only, 24-hour. */
const openedAt = (iso: string): string =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

export function HandoutsDrawer({
  open,
  onOpenChange,
  onQueuePage,
  countView = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** "+ Queue a page": the Tool Runner on plan-page-reveal, queue, for the active scene if known. */
  onQueuePage: (sceneId: string | null) => void;
  /** False when the caller counts the look (Party and Handouts side by side are one look). */
  countView?: boolean;
}): JSX.Element {
  const toast = useToast();
  const live = useLivePlay();
  const liveOff = live.off(HANDOUT_NEEDS);
  const { plan } = useGuardedTools();
  // Loads on every opening (stale at once), after a change or undo while open, and when the
  // stream says a player opened a handout (handouts-seen).
  const handouts = useQuery({
    queryKey: HANDOUTS_KEY,
    queryFn: loadHandouts,
    enabled: open,
    staleTime: 0,
    retry: false,
  });
  // "Show it now" is off unless ticked for this reveal, and goes back to off after every attempt.
  const [showNow, setShowNow] = useState(false);
  // One reveal at a time; the ref also catches a double click before the re-render.
  const [revealing, setRevealing] = useState(false);
  const revealingRef = useRef(false);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    return (): void => setShowNow(false);
  }, [open]);
  useEffect(() => {
    if (!open || !countView) return;
    usage().trackView('dash.handouts.view');
    return (): void => usage().endView('dash.handouts.view');
  }, [open, countView]);

  // A failed reload keeps the last rows and says so in the queue.
  const s = handouts.data;
  const next = s ? nextQueued(s) : null;
  const nameOf = (userId: string): string =>
    s?.players.find(p => p.userId === userId)?.name ?? userId;
  const audienceText = (players: string[] | undefined): string =>
    Array.isArray(players) && players.length > 0
      ? `for ${players.map(nameOf).join(', ')}`
      : 'for every player';

  const revealNext = (): void => {
    if (revealingRef.current || !s) return;
    revealingRef.current = true;
    setRevealing(true);
    const args = {
      action: 'reveal-next',
      ...(s.activeSceneId ? { sceneId: s.activeSceneId } : {}),
      ...(showNow ? { showNow: true } : {}),
    };
    // Reloads after every attempt: a cancelled or failed reveal may still
    // have changed the queue. An apply already started a reload (GAME_STATE_KEY); this joins it.
    // The button waits for the reload, so it never offers the page just revealed a second time.
    const who = next?.players?.length ? next.players.map(nameOf).join(', ') : 'every player';
    // One line, no tick: a reveal has a working Undo (it is a write, not a destructive change).
    const confirmLine = {
      title: 'Show page to players',
      question: `Show "${next?.title || 'Untitled'}" to ${who}${showNow ? ' now (Undo cannot close the popup)' : ''}?`,
      confirmLabel: 'Show page to players',
      pageUuid: next?.uuid,
    };
    void plan('plan-page-reveal', args, { confirmLine }).finally(() => {
      setShowNow(false);
      void handouts.refetch({ cancelRefetch: false }).finally(() => {
        revealingRef.current = false;
        setRevealing(false);
        setRefocus(true);
      });
    });
  };

  // The confirm window parks focus on the drawer while Reveal next is disabled and gives it back
  // when the button is enabled again. A reveal that never opened the window (a failed plan) leaves
  // focus on the page body, where the disabled button dropped it. Either way, once the reveal is
  // over and the queue reloaded, the button takes focus if there is a next page, else the drawer
  // does (never the page body). Focus the GM moved elsewhere meanwhile stays put.
  const [refocus, setRefocus] = useState(false);
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!refocus) return;
    setRefocus(false);
    const button = nextRef.current;
    if (!button) return;
    const drawer = button.closest<HTMLElement>('[role="dialog"]');
    const active = document.activeElement;
    if (active !== document.body && active !== drawer && active !== button) return;
    if (button.disabled) drawer?.focus();
    else button.focus();
  }, [refocus]);

  // Not a guarded change: no plan to apply and nothing changes in Foundry, so no GM Actions gate.
  // The toast says the row went on purpose, as
  // a guarded change reports its result.
  const unqueue = (uuid: string): void => {
    setRemoving(uuid);
    callTool<QueueChange | null>('plan-page-reveal', { action: 'unqueue', pageUuid: uuid })
      .then(
        result => {
          usage().trackTool('plan-page-reveal', 'ok');
          toast(typeof result?.note === 'string' ? `✓ ${result.note}` : '✓ Page reveal done', 'ok');
        },
        (err: unknown) => {
          usage().trackTool('plan-page-reveal', 'error', failCode(err));
          toast(`✗ Page reveal: ${errorText(err)}`, 'err');
        }
      )
      .finally(() => {
        setRemoving(null);
        void handouts.refetch();
      });
  };

  // Moves a row one place with the bridge's `move` action: one write, so a failure leaves the queue
  // as it was. A plain call like Remove; the queue reloads after, also on a failure. The arrows are
  // disabled during the move, which drops keyboard focus, so it goes back to the moved row's arrow
  // (the other one when the row reached an end of the queue) once the queue has reloaded.
  const [moving, setMoving] = useState(false);
  const movingRef = useRef(false);
  const queueRef = useRef<HTMLUListElement>(null);
  const [refocusMove, setRefocusMove] = useState<{
    entryId: string;
    direction: 'up' | 'down';
  } | null>(null);
  const move = (index: number, direction: 'up' | 'down'): void => {
    const row = s?.queue[index];
    const to = moveTarget(index, direction);
    if (!s || !row || !canMoveTo(s.queue.length, index, to)) return;
    if (movingRef.current || revealingRef.current) return;
    movingRef.current = true;
    setMoving(true);
    void callTool('plan-page-reveal', { action: 'move', pageUuid: row.uuid, position: to })
      .then(
        () => usage().trackTool('plan-page-reveal', 'ok'),
        (err: unknown) => {
          usage().trackTool('plan-page-reveal', 'error', failCode(err));
          toast(`✗ Page reveal: ${errorText(err)}`, 'err');
        }
      )
      .finally(() => {
        void handouts.refetch({ cancelRefetch: false }).finally(() => {
          movingRef.current = false;
          setMoving(false);
          setRefocusMove({ entryId: row.entryId, direction });
        });
      });
  };
  useEffect(() => {
    if (!refocusMove || moving) return;
    setRefocusMove(null);
    const list = queueRef.current;
    const active = document.activeElement;
    // Focus the GM moved elsewhere meanwhile stays put.
    const parked =
      active === document.body ||
      list?.contains(active) ||
      active?.getAttribute('role') === 'dialog';
    if (!list || !parked) return;
    const li = [...list.querySelectorAll<HTMLElement>('[data-entry-id]')].find(
      el => el.dataset['entryId'] === refocusMove.entryId
    );
    const other = refocusMove.direction === 'up' ? 'down' : 'up';
    const want = li?.querySelector<HTMLButtonElement>(`[data-move="${refocusMove.direction}"]`);
    const alt = li?.querySelector<HTMLButtonElement>(`[data-move="${other}"]`);
    (want && !want.disabled ? want : alt && !alt.disabled ? alt : want)?.focus();
  }, [refocusMove, moving]);

  const queueBlock = (
    <QueryState
      query={handouts}
      as="li"
      errorLabel="Couldn't load the handouts"
      isEmpty={d => d.queue.length === 0}
      empty="Nothing queued. Only queued or revealed pages show here, so a new journal does not appear on its own: press + Queue a page to add one, then reveal it in one click."
    >
      {data =>
        data.queue.map((q, i) => (
          <li
            key={q.entryId}
            data-entry-id={q.entryId}
            className={`preflight-item${next?.entryId === q.entryId ? ' pf-info' : ''}`}
          >
            <span className="pf-text">
              <span className="pf-label">
                {q.title || 'Untitled'}
                {!q.exists && (
                  <>
                    {' '}
                    <span className="pf-detail">(page deleted)</span>
                  </>
                )}
              </span>
              <span className="pf-detail">
                {q.sceneId ? (data.sceneNames[q.sceneId] ?? 'another scene') : 'any scene'} ·{' '}
                {audienceText(q.players)}
              </span>
            </span>
            <Button
              type="button"
              size="sm"
              data-track="dash.handouts.move-up"
              data-move="up"
              aria-label={`Move ${q.title || 'Untitled'} up`}
              title="Move up"
              disabled={
                moving || revealing || removing !== null || !canMoveTo(data.queue.length, i, i - 1)
              }
              onClick={() => move(i, 'up')}
            >
              ↑
            </Button>
            <Button
              type="button"
              size="sm"
              data-track="dash.handouts.move-down"
              data-move="down"
              aria-label={`Move ${q.title || 'Untitled'} down`}
              title="Move down"
              disabled={
                moving || revealing || removing !== null || !canMoveTo(data.queue.length, i, i + 1)
              }
              onClick={() => move(i, 'down')}
            >
              ↓
            </Button>
            <Button
              type="button"
              size="sm"
              data-track="dash.handouts.unqueue"
              disabled={removing === q.uuid || moving}
              onClick={() => unqueue(q.uuid)}
            >
              Remove
            </Button>
          </li>
        ))
      }
    </QueryState>
  );

  const shown = list(s?.pages).filter(p => p.feature === 'handouts' || p.copiedFrom);
  const revealedBlock = !s ? null : shown.length === 0 ? (
    <li className="empty">No handout revealed yet.</li>
  ) : (
    shown.map(p => {
      // The ticks follow the audience: everyone known when the page is for every player.
      const audience =
        Array.isArray(p.players) && p.players.length > 0 ? p.players : s.players.map(n => n.userId);
      const seen = new Map(list(p.seenBy).map(e => [e.userId, e]));
      return (
        <li key={p.uuid} className="preflight-item">
          <span className="pf-text">
            <span className="pf-label">{p.exists ? p.title || 'Untitled' : '(page deleted)'}</span>
            <span className="pf-detail">
              {audienceText(p.players)}
              {p.observable ? '' : ' · not visible in Foundry'}
            </span>
            <span className="seen-row">
              {audience.length === 0 ? (
                <span className="pf-detail">No players known yet.</span>
              ) : (
                audience.map(id => {
                  const e = seen.get(id);
                  return (
                    <span
                      key={id}
                      className={`seen-tick${e ? ' seen' : ''}`}
                      title={
                        e
                          ? `Opened on the player page ${openedAt(e.at)}`
                          : 'Not opened on the player page'
                      }
                    >
                      {`${e ? '✓' : '·'} ${nameOf(id)}`}
                    </span>
                  );
                })
              )}
            </span>
          </span>
        </li>
      );
    })
  );

  return (
    <Drawer
      open={open}
      onOpenChange={onOpenChange}
      id="handouts-drawer"
      title="📜 Handouts"
      sub="GM only. Queue pages, reveal the next in one click."
      help="dashboard#the-handout-drawer--handouts"
      close={<DrawerClose id="handouts-close" data-track="dash.handouts.close" />}
      onEscape={() => usage().track('shortcut', 'dash.shortcut.escape-handouts')}
      actions={
        <>
          <Button
            variant="primary"
            id="handouts-next"
            ref={nextRef}
            data-track="dash.handouts.reveal-next"
            disabled={!next || revealing || moving}
            aria-disabled={liveOff.length > 0 ? 'true' : undefined}
            title={liveOff.length > 0 ? offReason(liveOff) : undefined}
            onClick={() => {
              if (liveOff.length === 0) revealNext();
            }}
          >
            {revealing
              ? 'Revealing...'
              : next
                ? `Reveal next: ${next.title || 'Untitled'}`
                : 'Reveal next'}
          </Button>
          <TurnOnNote live={live} off={liveOff} />
          <label className="show-now" htmlFor="handouts-show-now">
            <input
              type="checkbox"
              id="handouts-show-now"
              data-track="dash.handouts.show-now"
              checked={showNow}
              onChange={e => setShowNow(e.target.checked)}
            />{' '}
            Show it now
          </label>
          {/* Opens the Tool Runner with the form filled in; the GM picks the page and runs it. */}
          <Button
            id="handouts-add"
            data-track="dash.handouts.queue-page"
            title="Queue a page for later: opens the Tool Runner on plan-page-reveal"
            onClick={() => onQueuePage(s?.activeSceneId ?? null)}
          >
            + Queue a page
          </Button>
          <Button
            id="handouts-refresh"
            data-track="dash.handouts.refresh"
            disabled={handouts.isFetching}
            onClick={() => void handouts.refetch()}
          >
            ↻ Refresh
          </Button>
        </>
      }
    >
      {s?.switchOff && (
        <p className="preflight-summary pf-warn" id="handouts-switch-off" role="status">
          {s.switchOff}
        </p>
      )}
      <h3 className="preflight-h">Queue</h3>
      <ul className="preflight-list" id="handouts-queue" aria-label="Queue" ref={queueRef}>
        {queueBlock}
      </ul>
      <h3 className="preflight-h">Revealed</h3>
      <p className="pf-detail">
        A tick means the player opened it on the player page. Reading it in Foundry is not counted.
      </p>
      <ul className="preflight-list" id="handouts-revealed" aria-label="Revealed">
        {revealedBlock}
      </ul>
    </Drawer>
  );
}
