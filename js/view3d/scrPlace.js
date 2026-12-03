/* The engine's screen placement (client/screen_placement.cpp, KisakCOD): how a HUD item's place in the 640 x 480 virtual screen
 * becomes device pixels - one placement for every part of the first-person HUD (hud.js), the kill feed (killfeed.js) and the
 * video exports, so they line up as in the game.
 *
 *   ScrPlace_SetupFloatViewport (screen_placement.cpp:36): for a viewport W x H device pixels
 *     scaleVirtualToReal = (min(H x 4 / 3, W) / 640, H / 480)   - square on any screen at least as wide as 4:3; narrower,
 *                                                                  x by the width (the HUD squeezed, as the game's)
 *     scaleVirtualToFull = (W / 640, H / 480)                    - HORIZONTAL / VERTICAL_ALIGN_FULLSCREEN
 *     subScreenLeft      = (W - min(H x 4 / 3, W)) / 2           - the centred 4:3 frame of SUBLEFT
 *   ScrPlace_CalcSafeAreaOffsets: realViewableMin / Max - the safe area. 1.0 on PC (the whole viewport); here the viewer's own
 *     controls take that part: the HUD keeps its size (the scale is the whole view's), and the items anchored left / top / right /
 *     bottom (and CENTER_SAFEAREA) move inward to stay clear of them. The video export has no controls: the game's layout.
 *   ScrPlace_ApplyX / ApplyY / ApplyRect (screen_placement.cpp:295 / 351 / 407), the alignments (menudef.h):
 *     0 SUBLEFT / SUBTOP   x sx + subScreenLeft        y sy
 *     1 LEFT / TOP         x sx + realViewableMin.x    y sy + realViewableMin.y
 *     2 CENTER             x sx + W / 2                y sy + H / 2
 *     3 RIGHT / BOTTOM     x sx + realViewableMax.x    y sy + realViewableMax.y
 *     4 FULLSCREEN         x W / 640                   y H / 480
 *     5 NOSCALE            x                           y
 *     6 TO640 / TO480      x 640 / min(H x 4 / 3, W)   y 480 / H     (scaleRealToVirtual)
 *     7 CENTER_SAFEAREA    x sx + the safe area's centre
 *   A width / height scales with its axis' factor of the same alignment (FULLSCREEN: the full scale, NOSCALE: none).
 * Wide screens: the HUD stays square at any width (the game's windowed mode; the viewer does not copy the stock game's stretched
 * 21:9 fullscreen, nor CoD4X's snapped aspects). The field of view plays no part. */

export class ScrPlace {
  /** W x H: the view (device pixels); safe: the viewer's controls' insets {l, t, r, b} (device pixels; none: the whole view) */
  constructor(W, H, safe = null) {
    const ins = safe || { l: 0, t: 0, r: 0, b: 0 };
    const adjW = Math.min(H * 4 / 3, W);
    this.W = W; this.H = H;
    this.sx = adjW / 640; this.sy = H / 480;                 // scaleVirtualToReal
    this.fx = W / 640; this.fy = H / 480;                    // scaleVirtualToFull
    this.rx = 640 / Math.max(1, adjW); this.ry = 480 / Math.max(1, H);   // scaleRealToVirtual
    this.subLeft = (W - adjW) / 2;                           // subScreenLeft
    this.minX = ins.l; this.minY = ins.t; this.maxX = W - ins.r; this.maxY = H - ins.b;   // realViewableMin / Max
  }
  /** ScrPlace_ApplyX: a virtual x by the horizontal alignment -> device x */
  x(x, a) {
    switch (a) {
      case 1: return x * this.sx + this.minX;
      case 2: return x * this.sx + this.W * 0.5;
      case 3: return x * this.sx + this.maxX;
      case 4: return x * this.fx;
      case 5: return x;
      case 6: return x * this.rx;
      case 7: return x * this.sx + (this.minX + this.maxX) * 0.5;
      default: return x * this.sx + this.subLeft;
    }
  }
  /** ScrPlace_ApplyY */
  y(y, a) {
    switch (a) {
      case 1: return y * this.sy + this.minY;
      case 2: return y * this.sy + this.H * 0.5;
      case 3: return y * this.sy + this.maxY;
      case 4: return y * this.fy;
      case 5: return y;
      case 6: return y * this.ry;
      case 7: return y * this.sy + (this.minY + this.maxY) * 0.5;
      default: return y * this.sy;
    }
  }
  /** a width / height by its alignment's factor (ScrPlace_ApplyRect) */
  w(w, a) { return a === 4 ? w * this.fx : a === 5 ? w : a === 6 ? w * this.rx : w * this.sx; }
  h(h, a) { return a === 4 ? h * this.fy : a === 5 ? h : a === 6 ? h * this.ry : h * this.sy; }
  /** ScrPlace_ApplyRect: [x, y, w, h, horzAlign, vertAlign] (a menu rect) -> {x, y, w, h} device pixels */
  rect(r) { return { x: this.x(r[0], r[4]), y: this.y(r[1], r[5]), w: this.w(r[2], r[4]), h: this.h(r[3], r[5]) }; }
}
