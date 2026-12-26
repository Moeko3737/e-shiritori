// 描く画面のキャンバス。指・ペン・マウスのどれでも描ける。
import { SIZE, LAYERS, COLORS, ERASER, addPoint, finalStrokes, layerOf, validOps } from "./strokes.js";
import { Picture } from "./picture.js";
import { shapePoints } from "./shapes.js";

export class Pad {
  constructor(canvas, { key, onChange }) {
    this.canvas = canvas;
    this.key = key; // 自動保存の名前
    this.onChange = onChange;
    this.ops = [];
    this.redoOps = [];
    this.color = COLORS[0].hex;
    this.width = 9;
    this.tool = "pen"; // pen / eraser / fill / shape
    this.shape = "circle";
    this.from = null; // 図形を描き始めた場所
    this.layer = 0;
    this.hidden = []; // かくしているレイヤー
    this.current = null;
    this.pointer = null;
    this.penAt = 0;
    this.picture = new Picture(canvas);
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
    this.setHidden(this.layer, false); // かくしたまま描いて「描けない」とならないように
    if (this.tool === "fill") return this.fill(...this.pos(e));
    this.pointer = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {}
    this.current = { c: this.tool === "eraser" ? ERASER : this.color, w: this.width, l: this.layer, p: [] };
    this.from = this.tool === "shape" ? this.pos(e) : null;
    if (this.from) return;
    addPoint(this.current, ...this.pos(e));
    this.picture.add(this.current);
    this.picture.show(this.hidden);
  }

  move(e) {
    if (e.pointerId !== this.pointer) return;
    if (e.pointerType === "pen") this.penAt = Date.now();
    if (this.from) {
      this.current.p = shapePoints(this.shape, ...this.from, ...this.pos(e), e.shiftKey) || [];
      this.picture.show(this.hidden);
      if (this.current.p.length) this.picture.preview(this.current);
      return;
    }
    // 速く動かしても角ばらないよう、間引かれた点もひろう
    const events = e.getCoalescedEvents?.() || [];
    let added = false;
    for (const ev of events.length ? events : [e]) added = addPoint(this.current, ...this.pos(ev)) || added;
    if (!added) return;
    this.picture.add(this.current);
    this.picture.show(this.hidden);
  }

  up(e) {
    if (e.pointerId !== this.pointer) return;
    this.pointer = null;
    if (!this.current.p.length) {
      // 図形のつもりで押しただけ
      this.current = null;
      return this.picture.show(this.hidden);
    }
    this.ops.push(this.current);
    this.current = null;
    this.redoOps = [];
    this.redraw(this.layer); // 重ね描きのふちをきれいにする
    this.changed();
  }

  fill(px, py) {
    const [x, y] = [px, py].map((n) => Math.max(0, Math.min(SIZE - 1, Math.floor(n))));
    this.ops.push({ c: this.color, l: this.layer, p: [x, y], ...this.picture.fill(this.layer, x, y, this.hidden) });
    this.redoOps = [];
    this.picture.add(this.ops.at(-1));
    this.picture.show(this.hidden);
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

  // 全部消す。layer を渡すとその1枚だけ（どちらも「もどす」で元に戻せる）
  clear(layer) {
    if (this.current || this.isEmpty(layer)) return;
    this.ops.push(layer === undefined ? { clear: true } : { clear: true, l: layer });
    this.redoOps = [];
    this.redraw();
    this.changed();
  }

  // まっさらな紙に取りかえる（「もどす」でも戻らない）
  fresh() {
    this.ops = [];
    this.redoOps = [];
    this.hidden = [];
    this.layer = 0;
    this.picture.order = this.picture.order.toSorted();
    this.redraw();
    this.changed();
  }

  isEmpty(layer) {
    return !finalStrokes(this.ops).some((s) => layer === undefined || layerOf(s) === layer);
  }

  // 見えている絵（投稿されるのはこれ）
  strokes() {
    const { order } = this.picture;
    // レイヤー番号を「下から何枚目か」に付けかえて、並びの情報がなくても同じ絵になるように
    return finalStrokes(this.ops, this.hidden).map((s) => ({ ...s, l: order.indexOf(layerOf(s)) }));
  }

  // 重なりの順番を1つ動かす（step: 1 = 手前へ、-1 = 奥へ）
  moveLayer(layer, step) {
    const { order } = this.picture;
    const at = order.indexOf(layer);
    const to = at + step;
    if (to < 0 || to >= LAYERS) return;
    [order[at], order[to]] = [order[to], order[at]];
    this.picture.show(this.hidden);
    this.changed();
  }

  setHidden(layer, hide) {
    if (this.hidden.includes(layer) === hide) return;
    this.hidden = hide ? [...this.hidden, layer] : this.hidden.filter((l) => l !== layer);
    this.picture.show(this.hidden);
    this.changed();
  }

  redraw(layer) {
    this.picture.reset(finalStrokes(this.ops), layer);
    this.picture.show(this.hidden);
  }

  changed() {
    this.save();
    this.onChange?.();
  }

  // 1本描くたびに端末へ保存。閉じても、ログインから戻ってきても消えない
  save() {
    try {
      localStorage.setItem(this.key, JSON.stringify({ ops: this.ops, hidden: this.hidden, order: this.picture.order }));
    } catch {}
  }

  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.key));
      const ops = Array.isArray(saved) ? saved : saved?.ops; // レイヤーを付ける前の保存は線だけの並び
      if (!validOps(ops)) return;
      this.ops = ops;
      const order = saved.order;
      if (Array.isArray(order) && order.length === LAYERS && this.picture.order.every((l) => order.includes(l))) this.picture.order = order;
      this.hidden = (saved.hidden || []).filter((l) => Number.isInteger(l) && l >= 0 && l < LAYERS);
    } catch {}
  }
}
