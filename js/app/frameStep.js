/* Frame stepping held down (keys , / . - one snapshot - and Shift + , / . - CFG.STEP_BIG_MS; Replay.stepFrame): a press steps
 * once at once; held, it steps again after STEP_REPEAT.delayMs, then rate steps per second (Shift: bigRate) - in time with
 * the animation frames, at most one step per frame. The browser's own key repeat is not used: no steps pile up behind a
 * slow frame (the ones it missed are dropped), and the steps stop the moment the key is let go or the window loses the
 * focus. */
const CFG = window.C4.mapConfig;

export class FrameStepper {
  /** replay(): the Replay now (or null); onStep(): after each step that moved the time (main.js: the fullscreen bar) */
  constructor(replay, onStep) {
    this.replay = replay;
    this.onStep = onStep;
    this.code = null;
    this.raf = 0;
    this.tick = this.tick.bind(this);
  }
  /** a key went down: code (Comma / Period), dir -1 / 1, big (Shift) - the key already held is ignored */
  start(code, dir, big) {
    if (this.code === code) return;
    this.code = code; this.dir = dir; this.big = big;
    this.t0 = performance.now(); this.done = 0;
    this.step();
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }
  /** the key code went up (null: any - the window lost the focus, the demo changed) */
  stop(code = null) {
    if (code != null && code !== this.code) return;
    this.code = null;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
  step() {
    const R = this.replay();
    if (!R) { this.stop(); return; }
    if (R.stepFrame(this.dir, this.big) && this.onStep) this.onStep();
  }
  tick(now) {
    this.raf = 0;
    if (!this.code) return;
    const P = CFG.STEP_REPEAT, held = now - this.t0 - P.delayMs;
    if (held >= 0) {
      const due = Math.floor(held * (this.big ? P.bigRate : P.rate) / 1000) + 1;
      if (due > this.done) { this.done = due; this.step(); }
    }
    if (this.code) this.raf = requestAnimationFrame(this.tick);
  }
}
