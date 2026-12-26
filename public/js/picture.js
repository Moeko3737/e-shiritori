// レイヤーを重ねて1枚の絵にして見せる。レイヤーごとに見えないキャンバスを持つ
import { SIZE, LAYERS, PAPER, drawStroke, layerOf } from "./strokes.js";
import { floodFill } from "./fill.js";

export const PX = SIZE * 2; // 絵は 600 四方の座標で持ち、画面には 1200 四方で描く（高精細の画面でもぼやけない）

export class Picture {
  constructor(canvas, px = PX) {
    this.order = Array.from({ length: LAYERS }, (_, i) => i); // 下から順のレイヤー番号
    this.ctx = canvas.getContext("2d");
    canvas.width = canvas.height = px;
    this.layers = Array.from({ length: LAYERS }, () => {
      const c = document.createElement("canvas");
      c.width = c.height = px;
      const ctx = c.getContext("2d");
      ctx.scale(px / SIZE, px / SIZE);
      return ctx;
    });
  }

  // 線を1本足す（points を渡すと途中まで）
  add(stroke, points) {
    drawStroke(this.layers[layerOf(stroke)], stroke, points);
  }

  wipe(layer) {
    this.layers[layer].clearRect(0, 0, SIZE, SIZE);
  }

  // strokes で描き直す。layer を渡すとその1枚だけ
  reset(strokes, layer) {
    for (let l = 0; l < LAYERS; l++) if (layer === undefined || l === layer) this.wipe(l);
    for (const s of strokes) if (layer === undefined || layerOf(s) === layer) this.add(s);
  }

  // 紙の上に、下のレイヤーから順に重ねる
  show(hidden = []) {
    const { ctx } = this;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    for (const l of this.order) if (!hidden.includes(l)) ctx.drawImage(this.layers[l].canvas, 0, 0);
  }

  // まだ決まっていない線を、上に仮で見せる（レイヤーには描かない）
  preview(stroke) {
    this.ctx.save();
    this.ctx.scale(this.ctx.canvas.width / SIZE, this.ctx.canvas.width / SIZE);
    drawStroke(this.ctx, stroke);
    this.ctx.restore();
  }

  // (x, y) から塗りつぶす範囲を、見えている絵をもとに決める
  fill(layer, x, y, hidden) {
    const c = document.createElement("canvas");
    c.width = c.height = SIZE;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const read = (layers, paper) => {
      ctx.clearRect(0, 0, SIZE, SIZE);
      ctx.fillStyle = PAPER;
      if (paper) ctx.fillRect(0, 0, SIZE, SIZE);
      for (const l of layers) if (!hidden.includes(l)) ctx.drawImage(this.layers[l].canvas, 0, 0, SIZE, SIZE);
      return ctx.getImageData(0, 0, SIZE, SIZE).data;
    };
    const below = this.order.slice(0, this.order.indexOf(layer));
    return floodFill(read(this.order, true), read([layer]), read(below, true), x, y);
  }

  // レイヤー1枚だけの小さな見本
  thumb(layer, canvas) {
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(this.layers[layer].canvas, 0, 0, canvas.width, canvas.height);
  }
}

// 見るだけの絵。大きさに合わせて描いたら、下書き用のキャンバスはすぐ手放す
export function drawPicture(canvas, strokes, px) {
  const pic = new Picture(canvas, px);
  pic.reset(strokes);
  pic.show();
  for (const l of pic.layers) l.canvas.width = 0;
}

// 描いた過程を早送りで見せる。止める関数を返す
export function replay(pic, strokes, { ms: fixed, done: finished } = {}) {
  let raf = 0;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    pic.reset(strokes);
    pic.show();
    finished?.();
    return () => {};
  }
  const total = strokes.reduce((n, s) => n + s.p.length / 2, 0);
  const ms = fixed || Math.min(4000, 800 + total * 6);
  const start = performance.now();
  let at = 0; // 描き終わった線の数
  let done = 0; // 描き終わった点の数
  pic.reset([]);
  const step = (now) => {
    const goal = Math.ceil(Math.max(0, Math.min(1, (now - start) / ms)) * total);
    while (at < strokes.length && done < goal) {
      const n = strokes[at].p.length / 2;
      pic.add(strokes[at], goal - done);
      if (done + n > goal) break;
      done += n;
      at++;
    }
    pic.show();
    if (now - start < ms) return void (raf = requestAnimationFrame(step));
    pic.reset(strokes); // 最後にきれいに描き直す
    pic.show();
    finished?.();
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
