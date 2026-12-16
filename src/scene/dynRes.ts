// Dynamic resolution: when the frames take longer than the budget (60 a second), the hall is
// drawn with fewer pixels (the pixel ratio times `scale`, down to three quarters) and the
// picture stretched to the screen; when they are well within it again, back up.
//
// Only the time between frames is known (the graphics card's own time is not, in most
// browsers), and with the screen's refresh that time sits at the budget whenever the work
// fits. So stepping down is quick (a few frames well over), stepping up is a try after a
// while of frames on time; a try that turns out too slow is undone at once and the next try
// waits twice as long. Every change waits a moment before the next: changing the size
// re-allocates every buffer of the post-processing, a hitch of its own.
//
// Pure (no DOM): `main.ts` feeds it the time of every drawn frame and resizes when it says so.

/** The steps of the scale, from full down. */
export const DYN_STEPS = [1, 0.875, 0.75] as const;

export class DynRes {
  /** Current step in `DYN_STEPS`. */
  private step = 0;
  /** Smoothed frame time (s); 0: start afresh (from the budget) at the next frame. */
  private avg = 0;
  /** Seconds before another change may be made. */
  private hold = 1;
  /** Seconds of frames on time so far. */
  private good = 0;
  /** Seconds of frames on time before a step up is tried; doubles after a failed try. */
  private upWait = 4;
  /** Seconds since the last change was a step up (Infinity: it was not). */
  private sinceUp = Infinity;

  constructor(
    /** Frame time to keep to (s). */
    private budget = 1 / 60,
  ) {}

  get scale(): number {
    return DYN_STEPS[this.step]!;
  }

  /** Back to full size and forget the past (quality changed, switched off). */
  reset(): void {
    this.step = 0;
    this.avg = 0;
    this.hold = 1;
    this.good = 0;
    this.upWait = 4;
    this.sinceUp = Infinity;
  }

  /** One drawn frame took `dt` seconds (from the last drawn frame). Returns true when `scale` changed. */
  frame(dt: number): boolean {
    // (Hidden tabs, pauses, the hitch of a resize or a shader compile: not the frame rate.)
    if (!(dt > 0) || dt > 0.25) return false;
    // (A single long frame counts as no worse than two budgets: one hitch is not a trend.)
    const t = Math.min(dt, this.budget * 2);
    this.avg = this.avg === 0 ? this.budget : this.avg + (t - this.avg) * 0.06;
    this.sinceUp += dt;
    this.hold -= dt;
    if (this.hold > 0) return false;
    const over = this.avg > this.budget * 1.12;
    const onTime = this.avg < this.budget * 1.04;
    if (over && this.step < DYN_STEPS.length - 1) {
      // A step up that did not hold: wait longer before the next try.
      if (this.sinceUp < 4) this.upWait = Math.min(64, this.upWait * 2);
      this.step++;
      this.sinceUp = Infinity;
      this.changed();
      return true;
    }
    if (!onTime) {
      this.good = 0;
      return false;
    }
    this.good += dt;
    // (A step up that has held for a while: tries may come sooner again.)
    if (this.sinceUp > 20 && this.sinceUp < Infinity && this.upWait > 4) this.upWait = Math.max(4, this.upWait / 2);
    if (this.step > 0 && this.good >= this.upWait) {
      this.step--;
      this.sinceUp = 0;
      this.changed();
      return true;
    }
    return false;
  }

  private changed(): void {
    this.hold = 1.5;
    this.good = 0;
    // Measure afresh at the new size.
    this.avg = 0;
  }
}
