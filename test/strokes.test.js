import { SHAPES, shapePoints } from "../public/js/shapes.js";
import { encodeRuns, decodeRuns, validRuns, floodFill } from "../public/js/fill.js";
import test from "node:test";
import assert from "node:assert/strict";
import { addPoint, finalStrokes, hasInk, validOps, ERASER } from "../public/js/strokes.js";
import { MORE } from "../public/js/palette.js";
import { HINTS } from "../public/js/hints.js";

test("点は整数にまるめ、紙の外にはみ出さず、近すぎる点は捨てる", () => {
  const s = { c: "#22263a", w: 9, p: [] };
  assert.equal(addPoint(s, 10.4, 20.6), true);
  assert.equal(addPoint(s, 11, 21), false);
  addPoint(s, 9999, -50);
  assert.deepEqual(s.p, [10, 21, 600, 0]);
});

test("全消しより前の線は投稿に入れない。消しゴムだけなら白紙", () => {
  const a = { c: "#22263a", w: 9, p: [1, 1] };
  const e = { c: ERASER, w: 9, p: [2, 2] };
  assert.deepEqual(finalStrokes([a, { clear: true }, e]), [e]);
  assert.equal(hasInk(finalStrokes([a, { clear: true }, e])), false);
  assert.equal(hasInk([a, e]), true);
  assert.equal(hasInk([{ c: "#ffffff", w: 9, p: [1, 1] }]), false);
});

test("壊れた保存データは読まない", () => {
  assert.equal(validOps([{ c: "#22263a", w: 9, p: [1, 1] }, { clear: true }]), true);
  for (const bad of [null, [null], [{ c: "red", w: 9, p: [1, 1] }], [{ c: "#22263a", w: 7, p: [1, 1] }], [{ c: "#22263a", w: 9, p: [1] }], [{ c: "#22263a", w: 9, p: [1, 601] }]])
    assert.equal(validOps(bad), false);
});

test("お題のヒントに「ん」で終わるものがない", () => {
  assert.deepEqual(HINTS.filter((h) => /[んン]$/.test(h)), []);
});

test("「もっと色」は重複のない正しい色コードだけ", () => {
  assert.equal(MORE.length, 84);
  assert.equal(new Set(MORE).size, 84);
  assert.ok(MORE.every((c) => /^#[0-9a-f]{6}$/.test(c)));
});

test("レイヤー：1枚だけ消す・かくす。消した・かくした絵は投稿に入らない", () => {
  const s = (l) => ({ c: "#22263a", w: 9, l, p: [1, 1] });
  const [a, b, c] = [s(0), s(1), s(2)];
  assert.deepEqual(finalStrokes([a, b, c, { clear: true, l: 0 }]), [b, c]);
  assert.deepEqual(finalStrokes([a, b, c], [1]), [a, c]);
  assert.deepEqual(finalStrokes([a, { clear: true, l: 0 }, a]), [a]);
  assert.equal(validOps([a, b, c, { clear: true, l: 2 }]), true);
  assert.equal(validOps([s(3)]), false);
});

test("塗りつぶし：囲まれた中だけを塗り、線の下にもぐりこみ、外にはもれない", () => {
  const S = 600;
  const seen = new Uint8ClampedArray(S * S * 4).fill(255);
  const own = new Uint8ClampedArray(S * S * 4);
  const below = new Uint8ClampedArray(S * S * 4).fill(255);
  for (let i = 0; i < S * S; i++) {
    const d = Math.max(Math.abs((i % S) - 300), Math.abs(Math.floor(i / S) - 300));
    if (d >= 100 && d < 108) {
      seen.set([0, 0, 0, 255], i * 4);
      own.set([0, 0, 0, 255], i * 4);
    }
  }
  const count = (s) => decodeRuns(s).reduce((n, v, i) => n + (i % 2 ? v : 0), 0);
  const f = floodFill(seen, own, below, 300, 300);
  assert.equal(count(f.u), 199 * 199 + 4 * 199 + 4 * 199 + 4); // 中＋まわり2マス（角は斜めに広げない）
  assert.equal(count(f.o), 0);
  assert.equal(validOps([{ c: "#22263a", l: 0, p: [300, 300], ...f }]), true);
});

test("塗りの形は文字にしても元に戻る。壊れた形は読まない", () => {
  const mask = Uint8Array.from({ length: 360000 }, (_, i) => (i > 40 && i % 977 < 500 ? 1 : 0));
  const back = new Uint8Array(360000);
  let at = 0;
  decodeRuns(encodeRuns(mask)).forEach((n, i) => {
    if (i % 2) back.fill(1, at, at + n);
    at += n;
  });
  assert.deepEqual(back, mask);
  assert.equal(validRuns(encodeRuns(mask)), true);
  assert.equal(validRuns(""), true);
  for (const bad of [null, "!!", "g", "____f"]) assert.equal(validRuns(bad), false);
});

test("図形：どの向きに動かしても紙の中におさまり、ふつうの線として保存できる", () => {
  for (const { id } of SHAPES)
    for (const to of [[590, 500], [5, 20], [560, 10], [0, 600]])
      for (const even of [true, false]) {
        const p = shapePoints(id, 300, 200, ...to, even);
        assert.equal(validOps([{ c: "#22263a", w: 9, l: 0, p }]), true);
      }
  assert.equal(shapePoints("circle", 10, 10, 12, 12), null); // 押しただけ
  assert.deepEqual(shapePoints("rect", 100, 100, 300, 180, true), [100, 100, 300, 100, 300, 100, 300, 300, 300, 300, 100, 300, 100, 300, 100, 100]);
  assert.deepEqual(shapePoints("line", 100, 100, 300, 110, true), [100, 100, 300, 100]);
});
