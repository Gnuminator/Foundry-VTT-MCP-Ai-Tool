import { lazy, Suspense, useCallback, useEffect, useState, type JSX, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { AdvancedItem, AdvancedLabel, AdvancedMenu } from './components/AdvancedMenu';
import { LiveViewsMenu } from './components/LiveViewsMenu';
import { ConfirmProvider } from './components/ConfirmDialog';
import { PlanLink } from './components/PlanLink';
import {
  DuringBar,
  DuringMenuItems,
  LayoutTourGuide,
  LayoutTrialCard,
  useDuringLayout,
} from './components/During';
import {
  DockContext,
  DrawerBackdrop,
  isDocked,
  raiseDrawer,
  showDocked,
} from './components/Drawer';
import { FoldScope } from './components/Folds';
import { GmActionsButton } from './components/GmActionsSwitch';
import { StripBoundary } from './components/StripBoundary';
import { SessionMarker } from './components/SessionMarker';
import { ThemePicker } from './components/ThemePicker';
import { HealthLine } from './components/HealthLine';
import { StreamState } from './components/StreamState';
import { HelpProvider } from './components/Help';
import { useHelp } from './components/HelpButton';
import {
  DOCKS,
  MomentTabs,
  MomentViews,
  useDocks,
  useFocusAfterMoment,
  useMoment,
  type DockName,
  type DrawerDockName,
  type Moment,
} from './components/Moments';
import { RoleNotice } from './components/RoleNotice';
import { panelChunk, LazyPanel, usePreloadPanels } from './components/LazyPanel';
import { usage } from './lib/usage';
import { PreflightButton, VersionBanner, usePreflightOnReconnect } from './panels/Preflight';
import type { ToolRequest } from './panels/Tools';
import { appVersionLabel } from './lib/app-version';
import { GmActionsGateContext } from './lib/guarded';
import { showsSampleFight } from './lib/during-trial';
import { optInScreen } from './lib/live-screen';
import { useDashboardStream } from './lib/stream';
import { useWorldTheme } from './lib/world-theme';
import { Button } from './ui';

/** The README brand's mark (docs/images/brand/logo.svg), coloured by themes/brand.css. */
function BrandMark(): JSX.Element {
  return (
    <svg className="brand-mark" viewBox="0 0 100 100">
      <circle className="mark-glow" cx="50" cy="31" r="16" />
      <polygon className="mark-hex" points="90,50 70,84.64 30,84.64 10,50 30,15.36 70,15.36" />
      <line className="mark-edge" x1="34" y1="63" x2="50" y2="31" />
      <line className="mark-edge" x1="34" y1="63" x2="66" y2="63" />
      <line className="mark-spark" x1="50" y1="31" x2="66" y2="63" />
      <circle className="mark-ring" cx="34" cy="63" r="4" />
      <circle className="mark-ring" cx="66" cy="63" r="4" />
      <circle className="mark-node" cx="50" cy="31" r="5.5" />
    </svg>
  );
}

// Panels that load from their own chunk (the first load budget); they download once the page is idle.
const handoutsChunk = panelChunk(() =>
  import('./panels/Handouts').then(m => ({ default: m.HandoutsDrawer }))
);
const prepChunk = panelChunk(() => import('./panels/Prep').then(m => ({ default: m.PrepDrawer })));
const tarokkaChunk = panelChunk(() =>
  import('./panels/Tarokka').then(m => ({ default: m.TarokkaDrawer }))
);
const toolsChunk = panelChunk(() =>
  import('./panels/Tools').then(m => ({ default: m.ToolsDrawer }))
);
const linksChunk = panelChunk(() =>
  import('./panels/PlayerLinks').then(m => ({ default: m.PlayerLinksPane }))
);
const diagChunk = panelChunk(() =>
  import('./panels/ModuleDiagnostics').then(m => ({ default: m.ModuleDiagnosticsPane }))
);
const permsChunk = panelChunk(() =>
  import('./panels/ToolPermissions').then(m => ({ default: m.ToolPermissionsPane }))
);
const versionsChunk = panelChunk(() =>
  import('./panels/Versions').then(m => ({ default: m.VersionsPane }))
);
const partyChunk = panelChunk(() =>
  import('./panels/Party').then(m => ({ default: m.PartyDrawer }))
);
const twinChunk = panelChunk(() =>
  import('./panels/StatblockTwin').then(m => ({ default: m.StatblockTwinDrawer }))
);
const readAloudChunk = panelChunk(() =>
  import('./panels/ReadAloud').then(m => ({ default: m.ReadAloudDrawer }))
);
const paperChunk = panelChunk(() =>
  import('./panels/PaperSync').then(m => ({ default: m.PaperSyncDrawer }))
);
const preflightChunk = panelChunk(() =>
  import('./panels/PreflightDrawer').then(m => ({ default: m.PreflightDrawer }))
);
const changesChunk = panelChunk(() => import('./panels/RecentChanges'));
const afterChunk = panelChunk(() => import('./panels/After'));
// The ones that dock into a view load at once; the floating ones when the browser is idle.
const DOCKED_CHUNKS = [partyChunk, prepChunk, handoutsChunk, changesChunk, preflightChunk];
const FLOATING_CHUNKS = [
  afterChunk,
  paperChunk,
  readAloudChunk,
  twinChunk,
  tarokkaChunk,
  toolsChunk,
  linksChunk,
  diagChunk,
  versionsChunk,
];

/**
 * The dashboard (D-109): the page at / (D-126). The old vanilla page is gone; /legacy/ redirects here.
 */
const appVersion = appVersionLabel();

export function App(): JSX.Element {
  // The opt-in screens (the GM page /gm, the strip alone ?strip=1, the Live view ?live=1) are
  // chunks of their own; the entry only picks one (components/OptInScreen.tsx).
  const screen = optInScreen(window.location.pathname, window.location.search);
  return (
    <HelpProvider>
      <ConfirmProvider>
        {screen ? (
          <Suspense fallback={null}>
            <OptInScreen name={screen} />
          </Suspense>
        ) : (
          <Dashboard />
        )}
      </ConfirmProvider>
    </HelpProvider>
  );
}

// The combat strip is its own chunk (the first load budget); it downloads right after the first
// render, so it is on the page almost at once.
const loadCombatStrip = (): Promise<{
  default: typeof import('./components/CombatStrip').CombatStrip;
}> => import('./components/CombatStrip').then(m => ({ default: m.CombatStrip }));
const CombatStrip = lazy(loadCombatStrip);

// The outdated-client banner pulls in the shared texts, so it stays out of the first load.
const ClientNotice = lazy(() =>
  import('./components/ClientNotice').then(m => ({ default: m.ClientNotice }))
);

// The opt-in screens (live screen A, the strip page, the GM page) share one chunk, picked by name.
const OptInScreen = lazy(() =>
  import('./components/OptInScreen').then(m => ({ default: m.OptInScreen }))
);

/** The drawers this page has so far; each one's open state. */
type DrawerName =
  | 'preflight'
  | 'prep'
  | 'party'
  | 'handouts'
  | 'paper'
  | 'twin'
  | 'readaloud'
  | 'tarokka'
  | 'tools';
const NO_DRAWERS: Record<DrawerName, boolean> = {
  preflight: false,
  prep: false,
  party: false,
  handouts: false,
  paper: false,
  twin: false,
  readaloud: false,
  tarokka: false,
  tools: false,
};

/** Each drawer's element id (Drawer `id`), for raiseDrawer. */
const DRAWER_IDS: Record<DrawerName, string> = {
  preflight: 'preflight-drawer',
  prep: 'prep-drawer',
  party: 'party-drawer',
  handouts: 'handouts-drawer',
  paper: 'paper-drawer',
  twin: 'twin-drawer',
  readaloud: 'readaloud-drawer',
  tarokka: 'tarokka-drawer',
  tools: 'tools-drawer',
};

/** A drawer open over the page is closed when its moment docks it: it sits in the page now. */
function undock(drawers: Record<DrawerName, boolean>, moment: Moment): Record<DrawerName, boolean> {
  const docked = DOCKS[moment].filter(
    (name): name is DrawerDockName => name !== 'changes' && drawers[name]
  );
  if (docked.length === 0) return drawers;
  return { ...drawers, ...Object.fromEntries(docked.map(name => [name, false])) };
}

function Dashboard(): JSX.Element {
  useWorldTheme();
  useDashboardStream();
  usePreflightOnReconnect();
  usePreloadPanels(DOCKED_CHUNKS, FLOATING_CHUNKS);
  useEffect(() => {
    void loadCombatStrip().catch(() => undefined);
  }, []);
  const { moment, pick } = useMoment();
  const during = useDuringLayout(moment, () => pick('during'));
  const { slotRefs, dockOf: slotOf } = useDocks(moment);
  // A card whose slot the layout hides (Simple view has no Party) opens over the page instead.
  const [floated, setFloated] = useState<Partial<Record<DockName, boolean>>>({});
  const dockOf = (name: DockName): HTMLElement | null =>
    floated[name] && drawers[name as DrawerName] ? null : slotOf(name);
  const [drawers, setDrawers] = useState(NO_DRAWERS);
  const [seenMoment, setSeenMoment] = useState(moment);
  if (moment !== seenMoment) {
    setSeenMoment(moment);
    if (moment) setDrawers(d => undock(d, moment));
  }
  useFocusAfterMoment(moment);
  const docked = (name: DrawerName): boolean =>
    name !== 'tarokka' &&
    name !== 'tools' &&
    name !== 'paper' &&
    name !== 'twin' &&
    name !== 'readaloud' &&
    dockOf(name) !== null;
  // Party and Handouts docked side by side are one look, counted once (I-214). Simple view hides
  // the Party slot: nobody sees it there, so it counts nothing until opened over the page.
  const partyHidden = during.screen.view === 'simple' && docked('party');
  const sidePair = !partyHidden && docked('party') && docked('handouts');
  useEffect(() => {
    if (!sidePair) return;
    usage().trackView('dash.during.view');
    return (): void => usage().endView('dash.during.view');
  }, [sidePair]);
  const setDrawer = (name: DrawerName, open: boolean): void => {
    if (!open) setFloated(f => (f[name as DockName] ? { ...f, [name]: false } : f));
    setDrawers(d => ({ ...d, [name]: open }));
  };
  // The Advanced menu opens a drawer; one already open comes to the top and
  // takes the focus (the menu keeps its own close from moving it, and nothing opens to take it).
  // A docked one is already on screen: it scrolls into view and takes the focus instead.
  const openDrawer = (name: DrawerName): void => {
    const slot =
      name === 'tarokka' ||
      name === 'tools' ||
      name === 'paper' ||
      name === 'twin' ||
      name === 'readaloud'
        ? null
        : dockOf(name);
    if (slot?.getClientRects().length === 0) {
      setFloated(f => ({ ...f, [name]: true }));
      setDrawers(d => ({ ...d, [name]: true }));
      return;
    }
    // A folded During card opens first (and shows its body) so there is something to focus.
    if (moment === 'during' && (name === 'party' || name === 'handouts') && docked(name))
      flushSync(() => during.folds.open(name));
    if (showDocked(DRAWER_IDS[name])) return;
    setDrawer(name, true);
    raiseDrawer(DRAWER_IDS[name]);
    if (drawers[name]) document.getElementById(DRAWER_IDS[name])?.focus();
  };
  // A panel's `open`: docked counts as open, so it loads and counts its view while on screen.
  const shown = (name: DrawerName): boolean => drawers[name] || docked(name);
  const dock = (name: DockName, panel: ReactNode): JSX.Element => (
    <DockContext.Provider value={dockOf(name)}>
      {name === 'party' || name === 'handouts' || name === 'changes' ? (
        <FoldScope card={name} folds={during.folds} active={moment === 'during'}>
          {panel}
        </FoldScope>
      ) : (
        panel
      )}
    </DockContext.Provider>
  );
  const openHelp = useHelp();
  const [linksOpen, setLinksOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [permsOpen, setPermsOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const versionTrackerOn = during.prefs?.versionTracker === true;
  // Switching the tracker off closes its panel for good: it does not come back when it is on again.
  useEffect(() => {
    if (!versionTrackerOn && during.prefs) setVersionsOpen(false);
  }, [versionTrackerOn, during.prefs]);
  // Tarokka's Show cards, here so Pre-flight can warn while it is on (both drawers can be open).
  const [tarokkaShown, setTarokkaShown] = useState(false);
  // A guarded change refused for GM Actions opens Pre-flight, whose Turn on for tonight turns them
  // on (the Tool Runner points at its own gate bar).
  // Already open under another drawer, it comes to the top.
  // Docked in Before, the drawers over the page close so it shows, and it takes the focus once
  // they are gone.
  const [showPreflight, setShowPreflight] = useState(0);
  useEffect(() => {
    if (showPreflight > 0) showDocked(DRAWER_IDS.preflight);
  }, [showPreflight]);
  const openGmActionsGate = useCallback(() => {
    if (isDocked(DRAWER_IDS.preflight)) {
      setDrawers(NO_DRAWERS);
      setShowPreflight(n => n + 1);
      return;
    }
    setDrawers(d => ({ ...d, preflight: true }));
    raiseDrawer(DRAWER_IDS.preflight);
  }, []);
  // Prep's "Open Pre-flight": Prep closes when it floats, and Pre-flight opens. In Before both
  // sit in the page: Pre-flight scrolls into view and takes the focus.
  const openPreflightFromPrep = (): void => {
    if (showDocked(DRAWER_IDS.preflight)) {
      setDrawer('prep', false);
      return;
    }
    setDrawers(d => ({ ...d, prep: false, preflight: true }));
  };
  // Another panel opens the Tool Runner on a tool with its form filled in.
  const [toolRequest, setToolRequest] = useState<ToolRequest | null>(null);

  return (
    <GmActionsGateContext.Provider value={openGmActionsGate}>
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">
            <BrandMark />
          </span>
          <div>
            <h1>
              Foundry <span className="wordmark-ai">AI</span> Tool
            </h1>
            <div className="subtitle-row">
              <p className="subtitle">Live AI dungeon master&apos;s assistant</p>
              {appVersion ? (
                <span className="app-version" id="app-version" title="The running tool version">
                  {appVersion}
                </span>
              ) : null}
            </div>
          </div>
        </div>
        <MomentTabs moment={moment} onPick={pick} />
        <div className="controls">
          <SessionMarker />
          <GmActionsButton />
          <ThemePicker />
          <StreamState />
          <HealthLine />
          <PreflightButton
            open={shown('preflight')}
            onToggle={() => {
              if (!showDocked(DRAWER_IDS.preflight)) setDrawer('preflight', !drawers.preflight);
            }}
          />
          <AdvancedMenu>
            <AdvancedItem onSelect={() => openHelp('README')}>
              <Button id="btn-guides" data-track="dash.header.guides">
                📖 GM guides
              </Button>
            </AdvancedItem>
            <AdvancedLabel>Panels</AdvancedLabel>
            <AdvancedItem onSelect={() => openDrawer('prep')}>
              <Button
                id="btn-prep"
                data-track="dash.header.prep"
                title="Session prep: last session, open threads, next session notes (GM only)"
              >
                📋 Prep
              </Button>
            </AdvancedItem>
            <AdvancedItem onSelect={() => openDrawer('party')}>
              <Button
                id="btn-party"
                data-track="dash.header.party"
                title="The party: members at a glance, travel pace, combat and rests (GM only)"
              >
                🛡 Party
              </Button>
            </AdvancedItem>
            <AdvancedItem onSelect={() => openDrawer('handouts')}>
              <Button
                id="btn-handouts"
                data-track="dash.header.handouts"
                title="Handout queue and who has seen what (GM only)"
              >
                📜 Handouts
              </Button>
            </AdvancedItem>
            <AdvancedItem onSelect={() => openDrawer('tarokka')}>
              <Button
                id="btn-tarokka"
                data-track="dash.header.tarokka"
                title="Tarokka reading (GM only)"
              >
                🃏 Tarokka
              </Button>
            </AdvancedItem>
            <AdvancedItem onSelect={() => openDrawer('paper')}>
              <Button
                id="btn-paper"
                data-track="dash.header.paper"
                title="After a paper night: type the numbers from the paper sheets back into Foundry (GM only)"
              >
                📝 After a paper night
              </Button>
            </AdvancedItem>
            <AdvancedItem onSelect={() => openDrawer('readaloud')}>
              <Button
                id="btn-readaloud"
                data-track="dash.header.readaloud"
                title="The boxed read-aloud text of the pages this scene links (GM only)"
              >
                📖 Read-aloud
              </Button>
            </AdvancedItem>
            <AdvancedItem onSelect={() => openDrawer('twin')}>
              <Button
                id="btn-twin"
                data-track="dash.header.twin"
                title="See the 2024 SRD version of a monster beside the 2014 one, and pick which to run (GM only)"
              >
                🧛 2024 twin of a monster
              </Button>
            </AdvancedItem>
            <DuringMenuItems during={during} />
            <AdvancedLabel>Tools</AdvancedLabel>
            <AdvancedItem onSelect={() => openDrawer('tools')}>
              <Button
                id="btn-tools"
                data-track="dash.header.tools"
                title="Open the Tool Runner (run any bridge tool)"
              >
                🛠 Tool Runner
              </Button>
            </AdvancedItem>
            <AdvancedItem
              onSelect={() => {
                setDiagOpen(!diagOpen);
                return !diagOpen;
              }}
            >
              <Button
                id="btn-show-diag"
                data-track="dash.header.show-diagnostics"
                title="Errors and warnings from Foundry modules"
              >
                🩺 Module diagnostics
              </Button>
            </AdvancedItem>
            <AdvancedItem
              onSelect={() => {
                setPermsOpen(!permsOpen);
                return !permsOpen;
              }}
            >
              <Button
                id="btn-show-perms"
                data-track="dash.header.tool-permissions"
                title="Choose which tools Claude may use: allow, ask first or deny"
              >
                🔒 Tool permissions
              </Button>
            </AdvancedItem>
            <AdvancedItem
              onSelect={() => {
                setLinksOpen(!linksOpen);
                return !linksOpen;
              }}
            >
              <Button
                id="btn-show-links"
                data-track="dash.header.player-links"
                title="Each player's private link to their own character sheet (GM only)"
              >
                🔗 Player links
              </Button>
            </AdvancedItem>
            {versionTrackerOn ? (
              <AdvancedItem
                onSelect={() => {
                  setVersionsOpen(!versionsOpen);
                  return !versionsOpen;
                }}
              >
                <Button
                  id="btn-show-versions"
                  data-track="dash.header.show-versions"
                  title="Installed against newest: Foundry, dnd5e, modules and the last test (GM only)"
                >
                  📦 Versions
                </Button>
              </AdvancedItem>
            ) : null}
            <AdvancedItem
              disabled={!during.prefs}
              onSelect={() => {
                during.actions.toggleVersionTracker();
                return false;
              }}
            >
              <Button
                id="btn-version-tracker"
                className={versionTrackerOn ? 'on' : undefined}
                data-track="dash.header.version-tracker"
                disabled={!during.prefs}
                title="Show a Versions panel with what is installed against the newest releases. On by default."
              >
                {`Version tracker: ${versionTrackerOn ? 'on' : 'off'}`}
              </Button>
            </AdvancedItem>
          </AdvancedMenu>
          <LiveViewsMenu />
        </div>
      </header>
      <PlanLink />
      <RoleNotice />
      <VersionBanner />
      <Suspense fallback={null}>
        <ClientNotice />
      </Suspense>
      <MomentViews
        moment={moment}
        slotRefs={slotRefs}
        duringScreen={during.screen}
        duringBar={<DuringBar during={during} />}
        duringFolds={during.folds}
        afterTop={
          <LazyPanel
            chunk={afterChunk}
            show={moment === 'after'}
            active={moment === 'after'}
            onOpenPaperSync={() => openDrawer('paper')}
          />
        }
        beforeTop={<LayoutTrialCard during={during} />}
        duringStrip={
          // A chunk that fails to load (a stale tab after a redeploy) shows a Reload button in the
          // strip's place instead of blanking the page.
          <StripBoundary>
            <Suspense fallback={null}>
              <CombatStrip sample={showsSampleFight(during.trial)} />
            </Suspense>
          </StripBoundary>
        }
      />
      <LayoutTourGuide during={during} />
      <LazyPanel chunk={linksChunk} show={linksOpen} open={linksOpen} onOpenChange={setLinksOpen} />
      <LazyPanel chunk={diagChunk} show={diagOpen} open={diagOpen} onOpenChange={setDiagOpen} />
      <LazyPanel chunk={permsChunk} show={permsOpen} open={permsOpen} onOpenChange={setPermsOpen} />
      <LazyPanel
        chunk={versionsChunk}
        show={versionsOpen && versionTrackerOn}
        open={versionsOpen}
        onOpenChange={setVersionsOpen}
      />
      <DrawerBackdrop
        shown={(Object.keys(drawers) as DrawerName[]).some(n => drawers[n] && !docked(n))}
        onClose={() => setDrawers(NO_DRAWERS)}
      />
      {dock(
        'preflight',
        <LazyPanel
          chunk={preflightChunk}
          shell={{ id: 'preflight-drawer', title: '✈ Pre-flight' }}
          show={shown('preflight')}
          open={shown('preflight')}
          onOpenChange={open => setDrawer('preflight', open)}
          tarokkaShown={tarokkaShown}
          onHideTarokka={() => setTarokkaShown(false)}
        />
      )}
      {dock(
        'prep',
        <LazyPanel
          chunk={prepChunk}
          shell={{ id: 'prep-drawer', title: '📋 Prep' }}
          show={shown('prep')}
          open={shown('prep')}
          onOpenChange={open => setDrawer('prep', open)}
          onOpenPreflight={openPreflightFromPrep}
        />
      )}
      {dock(
        'party',
        <LazyPanel
          chunk={partyChunk}
          shell={{ id: 'party-drawer', title: '🛡 Party' }}
          show={shown('party')}
          open={shown('party')}
          countView={!sidePair && !partyHidden}
          onOpenChange={open => setDrawer('party', open)}
        />
      )}
      {dock(
        'handouts',
        <LazyPanel
          chunk={handoutsChunk}
          shell={{ id: 'handouts-drawer', title: '📜 Handouts' }}
          show={shown('handouts')}
          open={shown('handouts')}
          countView={!sidePair}
          onOpenChange={open => setDrawer('handouts', open)}
          onQueuePage={sceneId => {
            setToolRequest(r => ({
              name: 'plan-page-reveal',
              prefill: { action: 'queue', ...(sceneId ? { sceneId } : {}) },
              seq: (r?.seq ?? 0) + 1,
            }));
            setDrawers(d => ({ ...d, handouts: false, tools: true }));
          }}
        />
      )}
      {dock(
        'changes',
        <LazyPanel
          chunk={changesChunk}
          shell={{ id: 'pane-changes', title: 'Recent Changes', pane: true }}
          show={dockOf('changes') !== null}
        />
      )}
      <LazyPanel
        chunk={paperChunk}
        shell={{ id: 'paper-drawer', title: '📝 After a paper night' }}
        show={drawers.paper}
        open={drawers.paper}
        onOpenChange={open => setDrawer('paper', open)}
      />
      <LazyPanel
        chunk={readAloudChunk}
        shell={{ id: 'readaloud-drawer', title: '📖 Read-aloud' }}
        show={drawers.readaloud}
        open={drawers.readaloud}
        onOpenChange={open => setDrawer('readaloud', open)}
      />
      <LazyPanel
        chunk={twinChunk}
        shell={{ id: 'twin-drawer', title: '🧛 2024 twin' }}
        show={drawers.twin}
        open={drawers.twin}
        onOpenChange={open => setDrawer('twin', open)}
      />
      <LazyPanel
        chunk={tarokkaChunk}
        shell={{ id: 'tarokka-drawer', title: '🃏 Tarokka' }}
        show={drawers.tarokka}
        open={drawers.tarokka}
        onOpenChange={open => setDrawer('tarokka', open)}
        showCards={tarokkaShown}
        onShowCardsChange={setTarokkaShown}
      />
      <LazyPanel
        chunk={toolsChunk}
        shell={{ id: 'tools-drawer', title: '🛠 Tool Runner' }}
        show={drawers.tools}
        open={drawers.tools}
        onOpenChange={open => setDrawer('tools', open)}
        request={toolRequest}
      />
    </GmActionsGateContext.Provider>
  );
}
