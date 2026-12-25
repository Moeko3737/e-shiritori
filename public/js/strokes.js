// 絵のデータ。画像ではなく「線の集まり」として持つ（軽い・どの大きさでもきれい・あとから描く過程を再生できる）。
//   線 = { c: 色 "#rrggbb"（消しゴムは ""）, w: 太さ, p: [x, y, x, y, ...] }   座標は 0〜SIZE の整数
//   全消し = { clear: true }

export const SIZE = 600;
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
export const ERASER = ""; // 消しゴム＝紙の色で塗る
const HEX = /^#[0-9a-f]{6}$/;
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

// 点と点の中間を曲線でつないで、なめらかに描く
export function drawStroke(ctx, s, points = Infinity) {
  const p = s.p;
  const n = Math.min(p.length / 2, points);
  if (n < 1) return;
  const color = s.c === ERASER ? PAPER : s.c;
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

export function paper(ctx) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SIZE, SIZE);
}

export function drawAll(ctx, ops) {
  paper(ctx);
  for (const o of ops) o.clear ? paper(ctx) : drawStroke(ctx, o);
}

// 投稿するとき：最後の「全消し」より前はいらない
export function finalStrokes(ops) {
  const at = ops.findLastIndex((o) => o.clear);
  return ops.slice(at + 1);
}

// 何か描いてあるか（消しゴムと白だけなら白紙あつかい）
export function hasInk(ops) {
  return finalStrokes(ops).some((s) => s.c !== ERASER && s.c !== PAPER);
}

// 保存してあったデータが壊れていないか
export function validOps(ops) {
  return (
    Array.isArray(ops) &&
    ops.every(
      (o) =>
        o &&
        (o.clear === true ||
          ((o.c === ERASER || HEX.test(o.c)) &&
            WIDTHS.includes(o.w) &&
            Array.isArray(o.p) &&
            o.p.length >= 2 &&
            o.p.length % 2 === 0 &&
            o.p.every((n) => Number.isInteger(n) && n >= 0 && n <= SIZE)))
    )
  );
}
