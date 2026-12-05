// Camera: fits the level (pieces + hole) into the screen, leaving room for the HUD.
// Like the legacy InputState.setCamera, a level wider than tall is turned 90° on a
// portrait screen, so it fills a phone held upright.
//
// Screen space: CSS pixels, y down. World: y up.

export class Camera {
  /** bounds: {x,y,width,height} world; view: {width,height} px; insets: {top,bottom,left,right} px */
  constructor(bounds, view, insets = { top: 0, bottom: 0, left: 0, right: 0 }, { pad = 0.6, rotate = 'auto', maxPx = Infinity } = {}) {
    const availW = Math.max(1, view.width - insets.left - insets.right);
    const availH = Math.max(1, view.height - insets.top - insets.bottom);
    const bw = bounds.width + 2 * pad, bh = bounds.height + 2 * pad;
    this.rotated = rotate === 'auto' ? bw > bh * 1.05 && availH > availW * 1.05 : !!rotate;
    const fitW = this.rotated ? bh : bw, fitH = this.rotated ? bw : bh;
    // (maxPx: on a big screen a small level stays at a hand-sized scale, not blown up)
    this.pxPerWorld = Math.min(availW / fitW, availH / fitH, maxPx);
    this.center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    this.screenCenter = { x: insets.left + availW / 2, y: insets.top + availH / 2 };
    this.view = view;
  }

  /** world -> CSS px */
  toScreen(p) {
    let dx = (p.x - this.center.x) * this.pxPerWorld, dy = (p.y - this.center.y) * this.pxPerWorld;
    if (this.rotated) [dx, dy] = [-dy, dx]; // world +x points up the screen
    return { x: this.screenCenter.x + dx, y: this.screenCenter.y - dy };
  }

  /** CSS px -> world */
  toWorld(s) {
    let dx = s.x - this.screenCenter.x, dy = -(s.y - this.screenCenter.y);
    if (this.rotated) [dx, dy] = [dy, -dx];
    return { x: this.center.x + dx / this.pxPerWorld, y: this.center.y + dy / this.pxPerWorld };
  }

  /** world units covering `px` CSS pixels */
  worldLen(px) { return px / this.pxPerWorld; }

  /** column-major 3x3: world -> clip space */
  clipMatrix() {
    const k = this.pxPerWorld, W = this.view.width, H = this.view.height;
    // screen = S + R*(w - c)*k (y flipped); clip = (screen / size)*2 - 1, y flipped.
    const sx = 2 / W, sy = 2 / H;
    // clip.x = sx*(S.x + dx) - 1 ; clip.y = 1 - sy*(S.y - dy) = sy*dy + 1 - sy*S.y
    // non-rotated: dx = k*(wx-cx), dy = k*(wy-cy); rotated: dx = -k*(wy-cy), dy = k*(wx-cx)
    const cx = this.center.x, cy = this.center.y;
    const ox = sx * this.screenCenter.x - 1, oy = 1 - sy * this.screenCenter.y;
    if (!this.rotated) {
      return [sx * k, 0, 0, 0, sy * k, 0, ox - sx * k * cx, oy - sy * k * cy, 1];
    }
    return [0, sy * k, 0, -sx * k, 0, 0, ox + sx * k * cy, oy - sy * k * cx, 1];
  }
}
