/* The FPS counter over the view, top right under the fullscreen button (Layers popover, "Viewer": FPS counter - off by
 * default, remembered: app/defaults.js). Ported from the CoD2 viewer (js/app/fps.js there). Loaded by main.js only when it
 * is switched on (not part of the page's start).
 * It reads what the active view counts (Replay.countFrame: the frames actually drawn - view2d.js draw, the 3D view's loop when
 * renderFrame drew; a paused view that draws nothing: "idle"), over windows of WINDOW_MS, and writes the frames per second,
 * the mean time between them and the longest gap between two frames drawn in a row (a stutter shows there; a pause between
 * frames that were not drawn in a row - the view had nothing to draw - is not one) twice a second, only when the text
 * changed: no page update per frame, nothing read from the layout. While the page is hidden nothing is drawn and nothing
 * is counted: the timer stops, and the first window after the page comes back starts then (not at the last tick before it
 * was hidden, which read low). A page element over the canvas - never in a video export (the exports draw their own
 * canvas, and their frames are not counted). */
const WINDOW_MS = 500;

export class FpsMeter {
  /** stage: the element it shows in; read: () => {frames (a counter that only grows, or starts again with another
   *  demo), max (the longest gap between frames drawn in a row since the last read, ms; read resets it)} */
  constructor(stage, read) {
    this.node = document.createElement('div');
    this.node.className = 'fps';
    this.node.hidden = true;
    this.node.setAttribute('aria-hidden', 'true');
    this.node.title = 'Frames the view draws per second · the mean time between them · the longest gap between two frames in a row (Layers: FPS counter)';
    stage.append(this.node);
    this.stage = stage;
    this.read = read;
    this.timer = 0;
    this.text = '';
    this.run = false;
    this.onVisibility = () => this.sync();
    document.addEventListener('visibilitychange', this.onVisibility);
  }
  /** shown and counting, or not */
  set(run) {
    this.run = run;
    this.node.hidden = !run;
    this.stage.classList.toggle('fps-on', run);
    this.sync();
  }
  /** the timer runs while shown on a visible page; a new window starts whenever it starts */
  sync() {
    const go = this.run && !document.hidden;
    if (go && !this.timer) {
      this.t0 = performance.now();
      this.n0 = this.read().frames;              // (and the max so far dropped)
      if (!this.text || this.text === 'idle') this.write('… FPS');
      this.timer = setInterval(() => this.tick(), WINDOW_MS);
    } else if (!go && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
  }
  tick() {
    const now = performance.now(), dt = now - this.t0, r = this.read(), c = r.frames;
    const n = c >= this.n0 ? c - this.n0 : c;          // (another demo: its counter started again)
    this.t0 = now;
    this.n0 = c;
    this.write(n ? Math.round(n * 1000 / dt) + ' FPS · ' + (dt / n).toFixed(1) + ' ms' + (r.max > 0 ? ' · max ' + Math.round(r.max) + ' ms' : '') : 'idle');
  }
  write(s) {
    if (s === this.text) return;
    this.text = s;
    this.node.textContent = s;
  }
  destroy() {
    this.set(false);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.node.remove();
  }
}
