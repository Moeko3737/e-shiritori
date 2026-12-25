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
