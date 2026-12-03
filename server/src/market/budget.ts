/**
 * Twelve Data free plan: 8 credits per minute, 800 per UTC day (ADR-28). `take` refuses instead of
 * letting the provider reject us. The day counter is persisted so restarts can't reset it.
 */
export class CreditBudget {
  private minute: { t: number; n: number }[] = [];
  private day: string;
  private usedToday: number;

  constructor(
    private perMinute = 8,
    private perDay = 800,
    state?: { day: string; used: number },
    now = Date.now(),
  ) {
    this.day = utcDay(now);
    this.usedToday = state && state.day === this.day ? state.used : 0;
  }

  take(n: number, now = Date.now()): boolean {
    this.roll(now);
    const lastMinute = this.minute.reduce((s, e) => s + e.n, 0);
    if (lastMinute + n > this.perMinute || this.usedToday + n > this.perDay) return false;
    this.minute.push({ t: now, n });
    this.usedToday += n;
    return true;
  }

  /** The provider said we're out (429): stop for the rest of this minute. */
  exhaustMinute(now = Date.now()) {
    this.roll(now);
    this.minute.push({ t: now, n: this.perMinute });
  }

  state(now = Date.now()) {
    this.roll(now);
    return { day: this.day, used: this.usedToday };
  }

  private roll(now: number) {
    this.minute = this.minute.filter((e) => now - e.t < 60_000);
    const today = utcDay(now);
    if (today !== this.day) {
      this.day = today;
      this.usedToday = 0;
    }
  }
}

const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);
