/**
 * The nap (item dashboard-sleeps): one rule that every timer asks before it questions Foundry.
 *
 * **Awake**, with exactly the normal timers, while a page is open, a person (not the bridge's own
 * user) is in the world, or a play session is running, and for 10 minutes after the last of those.
 * **Asleep**, each timer runs at most once per its own slow interval, plus one light check a minute
 * (new events, and who is in the world). If it cannot tell who is in the world, it stays awake.
 */

/** Who is in the world, as far as the last read can tell. */
type Presence = 'someone' | 'nobody' | 'unknown';

/** How long it stays awake after the last reason to be awake. */
export const NAP_HOLD_MS = 10 * 60_000;
/** How often the light check reads who is in the world, and how old that read may get. */
export const LIGHT_CHECK_MS = 60_000;
/** A read older than this cannot say anything, so it counts as unknown. */
const PRESENCE_STALE_MS = 3 * LIGHT_CHECK_MS;
/** A timer firing a little early still counts as due. */
const TIMER_SLACK_MS = 1000;

interface NapOptions {
  /** A dashboard, live window or player page holds a stream open. */
  pageOpen(): boolean;
  /** A play session is running (false while unknown). */
  sessionOpen(): boolean;
  /** `get-world-info`, as the bridge answers it. */
  readWorld(): Promise<unknown>;
  /** The user the bridge itself runs as (the Pi's headless GM): not a person. */
  bridgeUser: string;
  /** Called once, each time it goes from asleep to awake. */
  onWake(): void;
  now?: (() => number) | undefined;
}

/** Who `get-world-info` says is in the world, leaving out the bridge's own user. */
export function presenceOf(raw: unknown, bridgeUser: string): Presence {
  const users =
    raw !== null && typeof raw === 'object' ? (raw as { activeUsers?: unknown }).activeUsers : null;
  // The bridge's own user is always online, so an empty list cannot be a real answer.
  if (!Array.isArray(users) || users.length === 0) return 'unknown';
  const self = bridgeUser.trim().toLowerCase();
  const person = users.some(u => {
    const name = (u as { name?: unknown } | null)?.name;
    return typeof name !== 'string' || name.trim().toLowerCase() !== self;
  });
  return person ? 'someone' : 'nobody';
}

export class Nap {
  private readonly now: () => number;
  private lastUseAt: number;
  private presence: Presence = 'unknown';
  private presenceAt = 0;
  private sleeping = false;
  private readonly lastRun = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;
  private checking = false;

  constructor(private readonly options: NapOptions) {
    this.now = options.now ?? Date.now;
    this.lastUseAt = this.now();
  }

  /** A page asked for something: wakes it at once. */
  use(): void {
    this.lastUseAt = this.now();
    this.evaluate();
  }

  /** True while asleep (evaluated now). */
  asleep(): boolean {
    this.evaluate();
    return this.sleeping;
  }

  /**
   * May this timer run now? Always while awake; asleep only once per `sleepingEveryMs`. Records the
   * run when it answers yes.
   */
  due(key: string, sleepingEveryMs: number): boolean {
    const asleep = this.asleep();
    const now = this.now();
    if (asleep && now - (this.lastRun.get(key) ?? 0) < sleepingEveryMs - TIMER_SLACK_MS) {
      return false;
    }
    this.lastRun.set(key, now);
    return true;
  }

  /** The light check: read who is in the world (skipped while a page is open anyway). */
  async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      if (!this.options.pageOpen()) {
        const raw = await this.options.readWorld().catch(() => null);
        this.presence = presenceOf(raw, this.options.bridgeUser);
        this.presenceAt = this.now();
      }
      this.evaluate();
    } finally {
      this.checking = false;
    }
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.check(), LIGHT_CHECK_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private evaluate(): void {
    const now = this.now();
    const presence = now - this.presenceAt > PRESENCE_STALE_MS ? 'unknown' : this.presence;
    if (this.options.pageOpen() || this.options.sessionOpen() || presence !== 'nobody') {
      this.lastUseAt = now;
    }
    const sleeping = now - this.lastUseAt >= NAP_HOLD_MS;
    if (sleeping === this.sleeping) return;
    this.sleeping = sleeping;
    if (!sleeping) this.options.onWake();
  }
}
