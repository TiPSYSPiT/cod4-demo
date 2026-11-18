/* The HUD canvas is drawn only when its picture changes. The HUD and the kill feed draw every frame into a stand-in for
 * the canvas' 2D context that only notes the calls (methods with their arguments, properties set); at the end of the frame
 * the notes are compared with those of the picture the canvas holds. The same calls with the same arguments, from the same
 * state of the context, give the same pixels - then the canvas is left alone (nothing cleared, nothing drawn: the browser
 * has no new picture to bring to the screen). Otherwise the notes are played into the real context, in their order.
 *
 * Left alone only when that is certain; whatever is not certain is drawn as before:
 *  - only calls that draw or set the state and return nothing are noted, with arguments that cannot change afterwards:
 *    numbers, strings, booleans, and as the image of drawImage an <img> that is loaded, an ImageBitmap, or a canvas its
 *    maker marked with hudStatic = true once it was finished (hudtext.js: a text run, a tinted material);
 *  - at anything else - another object as an argument (a canvas that is drawn on again, a path, a gradient), a number that is
 *    not a number, a text drawn in a font (it may still be loading), a value read from the context, a method this file
 *    does not know - the notes so far are played and the rest of the frame goes to the context directly, in the frame's
 *    order; the next frame is drawn in any case;
 *  - the next frame is also drawn in any case when this one changed the context's state outside save() / restore(), did
 *    not close every save() or used the current path before its own beginPath() (it started from, or leaves, another
 *    state), and when the canvas lost its picture (its size was set: reset(); a lost context). */

// the methods that only draw or change the state, and return nothing
const DRAW = ['clearRect', 'fillRect', 'strokeRect', 'drawImage', 'fill', 'stroke',
  'beginPath', 'closePath', 'moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect'];
const STATE = ['scale', 'rotate', 'translate', 'transform', 'setTransform', 'resetTransform', 'clip'];
// the calls that go by the current path - which save() / restore() do not keep: certain only after the frame's own beginPath()
const PATH = ['fill', 'stroke', 'clip', 'closePath', 'moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'arc', 'arcTo', 'ellipse', 'rect', 'roundRect'];
const PROP = -1;                       // an entry's argument count: a property set

const keepsPixels = o => (typeof HTMLImageElement !== 'undefined' && o instanceof HTMLImageElement && o.complete)
  || (typeof ImageBitmap !== 'undefined' && o instanceof ImageBitmap) || o.hudStatic === true;
/** a value that is the same whenever it is used again */
const fixed = x => (typeof x === 'number' ? x === x : typeof x === 'string' || typeof x === 'boolean' || x === undefined || x === null);

export class HudFrame {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.ops = [];                     // this frame: name, argument count (PROP: a property), the arguments ...
    this.shown = null;                 // the notes of the picture on the canvas (null: unknown - draw)
    this.depth = 0; this.sure = true; this.direct = false;
    this.skipped = 0; this.drawn = 0;  // (frames left alone / drawn: for the checks)
    this.g = this.standIn();
    canvas.addEventListener('contextlost', () => { this.shown = null; });
    canvas.addEventListener('contextrestored', () => { this.shown = null; });
  }

  /** the stand-in: every method and property of the 2D context */
  standIn() {
    const self = this, ctx = this.ctx, g = {};
    const note = (name, a) => {
      if (!self.direct) {
        let ok = true;
        for (let i = 0; ok && i < a.length; i++) ok = fixed(a[i]) || (i === 0 && name === 'drawImage' && typeof a[0] === 'object' && keepsPixels(a[0]));
        if (ok) { const ops = self.ops; ops.push(name, a.length); for (let i = 0; i < a.length; i++) ops.push(a[i]); return undefined; }
        self.toContext();
      }
      return ctx[name](...a);
    };
    for (const name of DRAW) g[name] = (...a) => note(name, a);
    for (const name of STATE) g[name] = (...a) => { if (self.depth === 0) self.sure = false; return note(name, a); };
    for (const name of PATH) { const f = g[name]; g[name] = (...a) => { if (!self.path) self.sure = false; return f(...a); }; }
    g.beginPath = () => { self.path = true; return note('beginPath', []); };
    g.save = () => { self.depth++; return note('save', []); };
    g.restore = () => { if (self.depth > 0) self.depth--; else self.sure = false; return note('restore', []); };
    // everything else of the context: on the real one, after what was noted so far is on it
    for (let p = Object.getPrototypeOf(ctx); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
      for (const key of Object.getOwnPropertyNames(p)) {
        if (key === 'constructor' || Object.prototype.hasOwnProperty.call(g, key)) continue;
        const d = Object.getOwnPropertyDescriptor(p, key);
        if (typeof d.value === 'function') { g[key] = (...a) => { self.toContext(); return ctx[key](...a); }; continue; }
        if (key === 'canvas') { Object.defineProperty(g, key, { get: () => self.canvas }); continue; }
        Object.defineProperty(g, key, {
          get() { self.toContext(); return ctx[key]; },
          set: d.set ? v => {
            if (!self.direct) {
              if (fixed(v)) { if (self.depth === 0) self.sure = false; self.ops.push(key, PROP, v); return; }
              self.toContext();
            }
            ctx[key] = v;
          } : undefined
        });
      }
    }
    return g;
  }

  /** the rest of this frame directly on the context: what was noted is played first */
  toContext() {
    if (this.direct) return;
    this.play(this.ops);
    this.direct = true; this.sure = false;
  }

  play(ops) {
    const ctx = this.ctx;
    for (let i = 0; i < ops.length;) {
      const name = ops[i], n = ops[i + 1];
      if (n === PROP) { ctx[name] = ops[i + 2]; i += 3; continue; }
      switch (n) {
        case 0: ctx[name](); break;
        case 1: ctx[name](ops[i + 2]); break;
        case 2: ctx[name](ops[i + 2], ops[i + 3]); break;
        case 3: ctx[name](ops[i + 2], ops[i + 3], ops[i + 4]); break;
        case 4: ctx[name](ops[i + 2], ops[i + 3], ops[i + 4], ops[i + 5]); break;
        case 5: ctx[name](ops[i + 2], ops[i + 3], ops[i + 4], ops[i + 5], ops[i + 6]); break;
        case 6: ctx[name](ops[i + 2], ops[i + 3], ops[i + 4], ops[i + 5], ops[i + 6], ops[i + 7]); break;
        case 9: ctx[name](ops[i + 2], ops[i + 3], ops[i + 4], ops[i + 5], ops[i + 6], ops[i + 7], ops[i + 8], ops[i + 9], ops[i + 10]); break;
        default: ctx[name](...ops.slice(i + 2, i + 2 + n));
      }
      i += 2 + n;
    }
  }

  /** a frame begins -> the context to draw it into */
  begin() {
    this.ops = []; this.depth = 0; this.sure = true; this.direct = false; this.path = false;
    return this.g;
  }

  /** the frame is complete: on the canvas, unless the canvas holds exactly this picture -> true when it was drawn */
  end() {
    const ops = this.ops, shown = this.shown;
    const sure = this.sure && this.depth === 0;
    if (!this.direct) {
      let same = sure && shown !== null && shown.length === ops.length;
      for (let i = 0; same && i < ops.length; i++) if (ops[i] !== shown[i]) same = false;
      if (same) { this.skipped++; return false; }
      this.play(ops);
    }
    this.shown = sure ? ops : null;
    this.drawn++;
    return true;
  }

  /** the canvas was cleared from outside (its size set): the next frame is drawn */
  reset() { this.shown = null; }
}
