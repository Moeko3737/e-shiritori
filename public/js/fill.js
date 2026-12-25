// 塗りつぶし。塗る範囲はその場で計算して、結果の形を保存する。
// （押した場所だけ保存して毎回計算し直すと、端末のわずかな違いで色がもれることがあるため）
//   塗り = { c: 色, l: レイヤー, p: [押した x, y], u: すき間に下から敷く形, o: 上から塗りかえる形 }
import { SIZE } from "./size.js";

const TOTAL = SIZE * SIZE;
const TOLERANCE = 48; // 線のふちの、うすくにじんだところまで塗る
const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

// 「何マス飛ばす・何マス塗る」のくり返しを短い文字にする（1文字に5ビットずつ）
export function encodeRuns(mask) {
  let out = "";
  const put = (n) => {
    for (; n > 31; n >>= 5) out += ABC[32 | (n & 31)];
    out += ABC[n];
  };
  let on = 0;
  let from = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === on) continue;
    put(i - from);
    from = i;
    on ^= 1;
  }
  if (on) put(mask.length - from);
  return out;
}

export function decodeRuns(str) {
  const runs = [];
  let n = 0;
  let shift = 0;
  for (const ch of str) {
    const v = ABC.indexOf(ch);
    n += (v & 31) * 2 ** shift;
    shift += 5;
    if (v & 32) continue;
    runs.push(n);
    n = shift = 0;
  }
  return runs;
}

export function validRuns(str) {
  if (typeof str !== "string" || str.length > 300000 || !/^([g-z0-9_-]{0,3}[A-Za-f])*$/.test(str)) return false;
  return decodeRuns(str).reduce((a, b) => a + b, 0) <= TOTAL;
}

// 等倍の紙に塗ってから、まとめて拡大・縮小する（1行ずつ縮小すると、うすい縞が出るため）
let sheet = null;
export function paintRuns(ctx, str) {
  if (!str) return;
  sheet ||= Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE }).getContext("2d");
  sheet.clearRect(0, 0, SIZE, SIZE);
  sheet.fillStyle = ctx.fillStyle;
  fillRuns(sheet, str);
  ctx.imageSmoothingEnabled = !Number.isInteger(ctx.canvas.width / SIZE);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sheet.canvas, 0, 0, SIZE, SIZE);
}

function fillRuns(ctx, str) {
  let at = 0;
  decodeRuns(str).forEach((n, i) => {
    const end = at + n;
    if (i % 2 === 0) return void (at = end);
    // 横1行ずつの四角にして塗る
    while (at < end) {
      const x = at % SIZE;
      const y = (at - x) / SIZE;
      const w = Math.min(SIZE - x, end - at);
      ctx.fillRect(x, y, w, 1);
      at += w;
    }
  });
}

function near(px, a, b) {
  return Math.max(Math.abs(px[a] - px[b]), Math.abs(px[a + 1] - px[b + 1]), Math.abs(px[a + 2] - px[b + 2])) <= TOLERANCE;
}

const grow = (mask, allow) => {
  const out = mask.slice();
  for (let i = 0; i < TOTAL; i++) {
    if (mask[i] || !allow(i)) continue;
    const x = i % SIZE;
    if ((x > 0 && mask[i - 1]) || (x < SIZE - 1 && mask[i + 1]) || mask[i - SIZE] || mask[i + SIZE]) out[i] = 1;
  }
  return out;
};

// seen: 見えている絵、own: 塗るレイヤーだけ、below: それより下（どれも SIZE 四方の画素）
export function floodFill(seen, own, below, x, y) {
  const seed = y * SIZE + x;
  const area = new Uint8Array(TOTAL);
  const stack = new Int32Array(TOTAL);
  let n = 0;
  const visit = (i) => {
    if (area[i] || !near(seen, i * 4, seed * 4)) return;
    area[i] = 1;
    stack[n++] = i;
  };
  visit(seed);
  while (n) {
    const i = stack[--n];
    const cx = i % SIZE;
    if (cx > 0) visit(i - 1);
    if (cx < SIZE - 1) visit(i + 1);
    if (i >= SIZE) visit(i - SIZE);
    if (i < TOTAL - SIZE) visit(i + SIZE);
  }
  const solid = (i) => own[i * 4 + 3] > 230;
  // 線との間に白いすき間が残らないよう、少しだけ線の下にもぐりこませる
  const under = grow(grow(area, () => true), (i) => near(below, i * 4, seed * 4));
  // もう色が付いているところは、上から塗りかえる
  const over = grow(area.map((v, i) => (v && solid(i) ? 1 : 0)), solid);
  return { u: encodeRuns(under), o: encodeRuns(over) };
}
