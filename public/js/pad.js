// 描く画面のキャンバス。指・ペン・マウスのどれでも描ける。
import { SIZE, COLORS, ERASER, addPoint, drawAll, drawStroke, hasInk, validOps } from "./strokes.js";

const SCALE = 2; // 絵は 600 四方の座標で持ち、画面には 1200 四方で描く（高精細の画面でもぼやけない）

export class Pad {
  constructor(canvas, { key, onChange }) {
    this.canvas = canvas;
    this.key = key; // 自動保存の名前
    this.onChange = onChange;
    this.ops = [];
    this.redoOps = [];
    this.color = COLORS[0].hex;
    this.width = 9;
    this.erasing = false;
    this.current = null;
    this.pointer = null;
    this.penAt = 0;
    canvas.width = canvas.height = SIZE * SCALE;
    this.ctx = canvas.getContext("2d");
    this.ctx.scale(SCALE, SCALE);
    this.load();
    this.redraw();

    canvas.addEventListener("pointerdown", (e) => this.down(e));
    canvas.addEventListener("pointermove", (e) => this.move(e));
    canvas.addEventListener("pointerup", (e) => this.up(e));
    canvas.addEventListener("pointercancel", (e) => this.up(e));
    // iPhone の Safari で、描いている間に画面が動いたり拡大されたりしないように
    for (const t of ["touchstart", "touchmove"]) canvas.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE];
  }

  down(e) {
    if (this.pointer !== null || e.button > 0) return; // 2本目の指・右クリックは無視
    if (e.pointerType === "pen") this.penAt = Date.now();
    // ペンを使っているときは、画面についた手のひらで描かない
    else if (e.pointerType === "touch" && Date.now() - this.penAt < 3000) return;
    e.preventDefault();
    this.pointer = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {}
    this.current = { c: this.erasing ? ERASER : this.color, w: this.width, p: [] };
    addPoint(this.current, ...this.pos(e));
    drawStroke(this.ctx, this.current);
  }

  move(e) {
    if (e.pointerId !== this.pointer) return;
    if (e.pointerType === "pen") this.penAt = Date.now();
    // 速く動かしても角ばらないよう、間引かれた点もひろう
    const events = e.getCoalescedEvents?.() || [];
    let added = false;
    for (const ev of events.length ? events : [e]) added = addPoint(this.current, ...this.pos(ev)) || added;
    if (added) drawStroke(this.ctx, this.current);
  }

  up(e) {
    if (e.pointerId !== this.pointer) return;
    this.pointer = null;
    this.ops.push(this.current);
    this.current = null;
    this.redoOps = [];
    this.redraw(); // 重ね描きのふちをきれいにする
    this.changed();
  }

  undo() {
    if (this.current || !this.ops.length) return;
    this.redoOps.push(this.ops.pop());
    this.redraw();
    this.changed();
  }

  redo() {
    if (this.current || !this.redoOps.length) return;
    this.ops.push(this.redoOps.pop());
    this.redraw();
    this.changed();
  }

  // 全部消す（「もどす」で元に戻せる）
  clear() {
    if (this.current || !hasInk(this.ops)) return;
    this.ops.push({ clear: true });
    this.redoOps = [];
    this.redraw();
    this.changed();
  }

  redraw() {
    drawAll(this.ctx, this.ops);
  }

  changed() {
    this.save();
    this.onChange?.();
  }

  // 1本描くたびに端末へ保存。閉じても、ログインから戻ってきても消えない
  save() {
    try {
      localStorage.setItem(this.key, JSON.stringify(this.ops));
    } catch {}
  }

  load() {
    try {
      const ops = JSON.parse(localStorage.getItem(this.key));
      if (validOps(ops)) this.ops = ops;
    } catch {}
  }
}
