// 絵のデータ。画像ではなく「線の集まり」として持つ（軽い・どの大きさでもきれい・あとから描く過程を再生できる）。
//   線 = { c: 色 "#rrggbb"（消しゴムは ""）, w: 太さ, l: レイヤー 0〜2, p: [x, y, x, y, ...] }   座標は 0〜SIZE の整数

import { SIZE } from "./size.js";
import { paintRuns, validRuns } from "./fill.js";

export { SIZE };
export const PAPER = "#ffffff";
// いつも出ている色
export const COLORS = [
  { name: "くろ", hex: "#22263a" },
  { name: "はいいろ", hex: "#9aa1b2" },
  { name: "あか", hex: "#e5383b" },
  { name: "だいだい", hex: "#ff8c2b" },
  { name: "きいろ", hex: "#ffd021" },
  { name: "きみどり", hex: "#8fce3f" },
  { name: "みどり", hex: "#24945a" },
  { name: "みずいろ", hex: "#62c6f2" },
  { name: "あお", hex: "#2b62d9" },
  { name: "むらさき", hex: "#8a4fd0" },
  { name: "ももいろ", hex: "#ff8fb4" },
  { name: "はだいろ", hex: "#ffd9b8" },
  { name: "ちゃいろ", hex: "#8b5733" },
];
export const ERASER = ""; // 消しゴム＝そのレイヤーだけ透明にもどす
const HEX = /^#[0-9a-f]{6}$/;
export const LAYERS = 3; // 0がいちばん下
export const layerOf = (s) => s.l || 0;
export const WIDTHS = [4, 9, 18, 40];

const clamp = (n) => Math.max(0, Math.min(SIZE, Math.round(n)));

// 近すぎる点は捨てる（データを軽く、線をなめらかに）。足したら true
export function addPoint(stroke, x, y, min = 2) {
  const p = stroke.p;
  const nx = clamp(x);
  const ny = clamp(y);
  if (p.length >= 2 && Math.hypot(nx - p[p.length - 2], ny - p[p.length - 1]) < min) return false;
  p.push(nx, ny);
  return true;
}

function drawFill(ctx, s) {
  ctx.fillStyle = s.c;
  ctx.globalCompositeOperation = "destination-over";
  paintRuns(ctx, s.u);
  ctx.globalCompositeOperation = "source-over";
  paintRuns(ctx, s.o);
}

// 点と点の中間を曲線でつないで、なめらかに描く
export function drawStroke(ctx, s, points = Infinity) {
  if (s.u !== undefined) return drawFill(ctx, s);
  const p = s.p;
  const n = Math.min(p.length / 2, points);
  if (n < 1) return;
  const color = s.c === ERASER ? "#000000" : s.c;
  ctx.globalCompositeOperation = s.c === ERASER ? "destination-out" : "source-over";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = s.w;
  ctx.strokeStyle = color;
  if (n === 1) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p[0], p[1], s.w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 1; i < n - 1; i++) {
    const x = p[i * 2];
    const y = p[i * 2 + 1];
    ctx.quadraticCurveTo(x, y, (x + p[i * 2 + 2]) / 2, (y + p[i * 2 + 3]) / 2);
  }
  ctx.lineTo(p[(n - 1) * 2], p[(n - 1) * 2 + 1]);
  ctx.stroke();
}

// 投稿・再生に使う線だけを取り出す：全消しより前と、かくしたレイヤーはいらない
//   全消し = { clear: true }   1枚だけ消す = { clear: true, l: レイヤー }
export function finalStrokes(ops, hidden = []) {
  let out = [];
  for (const o of ops) {
    if (!o.clear) out.push(o);
    else out = o.l === undefined ? [] : out.filter((s) => layerOf(s) !== o.l);
  }
  return out.filter((s) => !hidden.includes(layerOf(s)));
}

// 何か描いてあるか（消しゴムと白だけなら白紙あつかい）
export function hasInk(strokes) {
  return strokes.some((s) => s.c !== ERASER && s.c !== PAPER);
}

// 保存してあったデータが壊れていないか
export function validOps(ops) {
  return (
    Array.isArray(ops) &&
    ops.every(
      (o) =>
        o &&
        (o.l === undefined || (Number.isInteger(o.l) && o.l >= 0 && o.l < LAYERS)) &&
        (o.clear === true ||
          ((o.u === undefined
            ? (o.c === ERASER || HEX.test(o.c)) && WIDTHS.includes(o.w)
            : HEX.test(o.c) && validRuns(o.u) && validRuns(o.o)) &&
            Array.isArray(o.p) &&
            o.p.length >= 2 &&
            o.p.length % 2 === 0 &&
            o.p.every((n) => Number.isInteger(n) && n >= 0 && n <= SIZE)))
    )
  );
}
