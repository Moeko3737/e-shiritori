// レイヤーを重ねて1枚の絵にして見せる。レイヤーごとに見えないキャンバスを持つ
import { SIZE, LAYERS, PAPER, drawStroke, layerOf } from "./strokes.js";

const SCALE = 2; // 絵は 600 四方の座標で持ち、画面には 1200 四方で描く（高精細の画面でもぼやけない）

export class Picture {
  constructor(canvas) {
    this.ctx = canvas.getContext("2d");
    canvas.width = canvas.height = SIZE * SCALE;
    this.layers = Array.from({ length: LAYERS }, () => {
      const c = document.createElement("canvas");
      c.width = c.height = SIZE * SCALE;
      const ctx = c.getContext("2d");
      ctx.scale(SCALE, SCALE);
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
    this.layers.forEach((l, i) => !hidden.includes(i) && ctx.drawImage(l.canvas, 0, 0));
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
